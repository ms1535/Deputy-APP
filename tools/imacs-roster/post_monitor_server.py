"""
Post Monitor on this PC's own address -- http://127.0.0.1:8765/ -- instead of opened as a file.

Why: opened as a file off G:, Edge will not keep "Allow on every visit" for the Deputy APP
folder, so it asked for Allow again at every sign-in. A page with a real address can keep it.

What it serves: ONE file -- the post_monitor.html on G: named in settings.ini [signin]
post_monitor -- read fresh on every load. Not a copy: whatever build is on G: is what opens,
the same one everyone else uses. Nothing else in the folder is served, and it listens on
127.0.0.1 only, so nothing off this PC can reach it. Nothing goes out on the network.

The app works exactly as it does from the file. Handoff, backups, forms and the post lock all
go through the Deputy APP folder it links, which is the same folder either way. What is not
shared is Edge's own storage for the page: the address is new to Edge, so the first time it
opens empty and the shift is brought over from a handoff or backup (README.txt).

Usage:
  post_monitor_server.py           run the server (the sign-in task and the shortcut start it)
"""

import http.server
import socketserver
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

HOST = '127.0.0.1'
ALIVE_PATH = '/__post_monitor_server'
ALIVE_TEXT = b'post monitor server'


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
            if path not in ('/', '/' + app_file.name):
                return self.send(404, b'Not here. Post Monitor is at /' + app_file.name.encode())
            try:
                body = app_file.read_bytes()
            except OSError:
                msg = (f'<h2>Cannot reach {app_file}</h2><p>Post Monitor is read from that file. '
                       'Check the G: drive is connected, then reload this page.</p>')
                return self.send(503, msg.encode('utf-8'))
            self.send(200, body)

        def do_HEAD(self):
            self.send(405, b'')

    return Handler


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
    try:
        serve(s.post_monitor, s.port)
    except OSError as e:
        # Almost always: it is already running. The caller checks before starting one.
        pull_roster.log(f'Server not started on port {s.port}: {e}')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
