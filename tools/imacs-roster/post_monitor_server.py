"""
Post Monitor on this PC's own address -- http://127.0.0.1:8765/ -- instead of opened as a file.

Why: opened as a file off G:, Edge will not keep "Allow on every visit" for the Deputy APP
folder, so it asked for Allow again at every sign-in. A page with a real address can keep it.

What it serves: ONE file -- post_monitor.html on G: -- read fresh on every load. Not a copy:
whatever build is on G: is what opens, the same one everyone else uses. Nothing else in the
folder is served, and it listens on 127.0.0.1 only, so nothing off this PC can reach it.
Nothing goes out on the network.

Which post_monitor.html: the unit keeps the app in two places -- Deputy APP itself, and the
"Post Monitor Backup-Handoff Folder" inside it, which is where E5 actually runs it from. The
first try served only the one named in settings.ini, an older copy, while the new build sat in
the handoff folder -- and the app's own "newer copy in the unit folder" bar said so. So it
looks in both, the same two places the app checks, and serves the newer build.

The app works exactly as it does from the file. Handoff, backups, forms and the post lock all
go through the Deputy APP folder it links, which is the same folder either way. What is not
shared is Edge's own storage for the page: the address is new to Edge, so the first time it
opens empty and the shift is brought over from a handoff or backup (README.txt).

Usage:
  post_monitor_server.py           run the server (the sign-in task and the shortcut start it)
"""

import http.server
import json
import re
import time
import socketserver
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

HOST = '127.0.0.1'
ALIVE_PATH = '/__post_monitor_server'
ALIVE_TEXT = b'post monitor server'


# The Post Monitor icon, for the installed app, its taskbar button and the tab. Served from
# the icon folder here, and linked into the page as it is handed out -- the file on G: is not
# changed, so nobody else's copy is affected.
ICON_DIR = HERE / 'icon'
ICON_FILES = {'/icon-192.png': ('icon-192.png', 'image/png'),
              '/icon-512.png': ('icon-512.png', 'image/png'),
              '/favicon.ico': ('post_monitor.ico', 'image/x-icon')}
MANIFEST = (b'{"name":"Post Monitor","short_name":"Post Monitor",'
            b'"start_url":"/post_monitor.html","scope":"/","display":"standalone",'
            b'"background_color":"#0b1220","theme_color":"#0b1220","icons":['
            b'{"src":"/icon-192.png","sizes":"192x192","type":"image/png"},'
            b'{"src":"/icon-512.png","sizes":"512x512","type":"image/png"}]}')
HEAD_LINKS = (b'<link rel="icon" href="/favicon.ico">'
              b'<link rel="apple-touch-icon" href="/icon-192.png">'
              b'<link rel="manifest" href="/manifest.webmanifest">')


def with_icon(html):
    """The page with the icon and manifest linked in its <head>, once, if the icon is here."""
    if not (ICON_DIR / 'icon-192.png').is_file() or b'rel="manifest"' in html:
        return html
    return html.replace(b'<head>', b'<head>' + HEAD_LINKS, 1)


# "It happened when we switched the program to run locally." Timed off the PC it opens in about
# a second either way, so the rest is on the post PC -- and only the post PC can say where. The
# copy handed to Edge carries this timer (the file on G: does not): once the app is ready it
# posts its own timings back here, and they go in imacs_roster.log next to the server's line.
# Talks only to this server on 127.0.0.1.
TIMING_PATH = '/__timing'
TIMING_SCRIPT = (b'<script>(function(){var t0=Date.now(),sent=false;function send(){if(sent)return;sent=true;'
                 b'try{var n=performance.getEntriesByType("navigation")[0]||{},o=document.getElementById("loadingOverlay");'
                 b'fetch("/__timing",{method:"POST",body:JSON.stringify({start:Math.round(performance.timeOrigin),'
                 b'request:Math.round(n.requestStart||0),arrived:Math.round(n.responseEnd||0),'
                 b'parsed:Math.round(n.domContentLoadedEventEnd||0),ready:Math.round(performance.now()),'
                 b'overlay:!!(o&&o.style.display==="none")})}).catch(function(){});}catch(e){}}'
                 b'var iv=setInterval(function(){var o=document.getElementById("loadingOverlay");'
                 b'if((o&&o.style.display==="none")||Date.now()-t0>60000){clearInterval(iv);send();}},100);})();</script>')


def with_timer(html):
    """The page with the startup timer added at the very end, once."""
    if b'/__timing' in html:
        return html
    i = html.rfind(b'</body>')
    return html[:i] + TIMING_SCRIPT + html[i:] if i != -1 else html + TIMING_SCRIPT


BUILD_RE = re.compile(rb'Build (\d{4}-\d{2}-\d{2})\.([\d.]+)')
BUILD_HEAD_BYTES = 900000                 # the marker sits ~580KB in, after the PDF libraries


# Kept in memory by (path, size, time saved), so a load reads nothing from G: unless the file
# there has changed -- only a quick look at its size and date. Reading 4MB, plus the head of
# the other copy, off the share on every open is what made startup lag.
_cache = {}


def _stamp(path):
    st = Path(path).stat()
    return (st.st_size, st.st_mtime_ns)


def read_cached(path):
    """The file's bytes, from memory unless it changed on disk since last read."""
    key = str(path)
    stamp = _stamp(path)
    hit = _cache.get(('bytes', key))
    if hit and hit[0] == stamp:
        return hit[1]
    data = Path(path).read_bytes()
    _cache[('bytes', key)] = (stamp, data)
    return data


def build_of(path):
    """(date, (n, ...)) from a copy's build marker, or None if unreadable or unmarked."""
    try:
        stamp = _stamp(path)
    except OSError:
        return None
    hit = _cache.get(('build', str(path)))
    if hit and hit[0] == stamp:
        return hit[1]
    build = _read_build(path)
    _cache[('build', str(path))] = (stamp, build)
    return build


def _read_build(path):
    try:
        with open(path, 'rb') as f:
            head = f.read(BUILD_HEAD_BYTES)
            m = BUILD_RE.search(head) or BUILD_RE.search(head + f.read())
    except OSError:
        return None
    if not m:
        return None
    return (m.group(1).decode(), tuple(int(n) for n in m.group(2).decode().strip('.').split('.') if n))


def candidates(app_file):
    """The named file, plus the same name in a handoff/backup folder beside it."""
    app_file = Path(app_file)
    out = [app_file]
    try:
        for d in sorted(app_file.parent.iterdir()):
            if d.is_dir() and re.search(r'handoff|backup', d.name, re.I):
                out.append(d / app_file.name)
    except OSError:
        pass
    return out


def newest_copy(app_file):
    """The copy with the newest build; ties and unmarked copies go to the named file first."""
    best, best_build = None, None
    for c in candidates(app_file):
        if not c.is_file():
            continue
        b = build_of(c)
        if best is None or (b is not None and (best_build is None or b > best_build)):
            best, best_build = c, b
    return best


def make_handler(app_file):
    app_file = Path(app_file)

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass                          # it runs windowless; nobody reads a request log

        def send(self, code, body, ctype='text/html; charset=utf-8'):
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            # Never cached: a reload must pick up a new build put on G:, as opening the file did.
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split('?', 1)[0].split('#', 1)[0]
            if path == ALIVE_PATH:
                return self.send(200, ALIVE_TEXT, 'text/plain')
            if path == '/manifest.webmanifest':
                return self.send(200, MANIFEST, 'application/manifest+json')
            if path in ICON_FILES:
                name, ctype = ICON_FILES[path]
                try:
                    return self.send(200, read_cached(ICON_DIR / name), ctype)
                except OSError:
                    return self.send(404, b'')
            if path not in ('/', '/' + app_file.name):
                return self.send(404, b'Not here. Post Monitor is at /' + app_file.name.encode())
            started = time.perf_counter()
            try:
                src = newest_copy(app_file) or app_file
                fresh = ('bytes', str(src)) not in _cache or _cache[('bytes', str(src))][0] != _stamp(src)
                body = read_cached(src)
            except OSError:
                msg = (f'<h2>Cannot reach {app_file}</h2><p>Post Monitor is read from that file. '
                       'Check the G: drive is connected, then reload this page.</p>')
                return self.send(503, msg.encode('utf-8'))
            ready = time.perf_counter()
            self.send(200, with_timer(with_icon(body)))
            self.server.last_served = time.time()
            done = time.perf_counter()
            # One line per open, so a slow start can be pinned on the server or not.
            note(f'Served Post Monitor ({src.parent.name}\\{src.name}, '
                 f'{"read from G:" if fresh else "from memory"}): '
                 f'ready in {int((ready - started) * 1000)} ms, sent in {int((done - ready) * 1000)} ms')

        def do_POST(self):
            if self.path != TIMING_PATH:
                return self.send(404, b'')
            try:
                n = int(self.headers.get('Content-Length') or 0)
                t = json.loads(self.rfile.read(min(n, 4096)) or b'{}')
                note(timing_line(t, getattr(self.server, 'last_served', None)))
            except Exception:
                pass
            self.send(204, b'')

        def do_HEAD(self):
            self.send(405, b'')

    return Handler


def timing_line(t, served_at):
    """One plain line from the page's own timings (milliseconds from when Edge began opening it)."""
    ms = lambda k: int(t.get(k) or 0)
    line = (f'Post Monitor opened: Edge asked for the page at {ms("request")} ms, it arrived at '
            f'{ms("arrived")} ms, was read at {ms("parsed")} ms, and was ready to use at {ms("ready")} ms')
    if not t.get('overlay'):
        line += ' (the loading screen was still up after 60 s)'
    return line + ' -- anything longer than that on the clock is Edge itself starting up'


def note(line):
    try:
        import pull_roster
        pull_roster.log(line)
    except Exception:
        pass


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False           # a second copy must fail to start, not share the port


def serve(app_file, port):
    with Server((HOST, port), make_handler(app_file)) as srv:
        srv.serve_forever()


def main():
    import pull_roster
    s = pull_roster.Settings()
    if not s.post_monitor:
        pull_roster.log('Server not started: settings.ini [signin] post_monitor is blank')
        return 2
    if pull_roster.server_alive(s.port):
        return 0                          # already running (sign-in task and shortcut both start it)
    try:
        serve(s.post_monitor, s.port)
    except OSError as e:
        # Almost always: it is already running. The caller checks before starting one.
        pull_roster.log(f'Server not started on port {s.port}: {e}')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
