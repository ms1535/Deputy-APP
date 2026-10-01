"""
Checks post_monitor_server.py: it serves the one Post Monitor file, read fresh each time (so a
new build on G: is what opens), nothing else, only on 127.0.0.1, and says plainly when G: is
not there. Also that pull_roster finds it running by its answer, not just an open port.

Run:  python3 test_post_monitor_server.py
"""

import http.client
import socket
import sys
import tempfile
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import post_monitor_server as pms  # noqa: E402
import pull_roster as pr  # noqa: E402

failures = []


def check(name, got, want):
    if got != want:
        failures.append(f'{name}: got {got!r}, want {want!r}')


def free_port():
    with socket.socket() as so:
        so.bind(('127.0.0.1', 0))
        return so.getsockname()[1]


def get(port, path):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    c.request('GET', path)
    r = c.getresponse()
    return r.status, r.read(), r.getheader('Cache-Control')


with tempfile.TemporaryDirectory() as d:
    app = Path(d) / 'post_monitor.html'
    (Path(d) / 'secret.txt').write_text('not for serving')
    app.write_text('<html><head><title>Corrections Post Monitor</title></head> Build 2026-09-27.26')
    port = free_port()
    threading.Thread(target=pms.serve, args=(app, port), daemon=True).start()
    for _ in range(50):
        if pr.server_alive(port):
            break
        time.sleep(0.1)

    check('alive: our server is recognised', pr.server_alive(port), True)
    code, body, cache = get(port, '/post_monitor.html')
    check('serves the app', (code, b'Build 2026-09-27.26' in body), (200, True))
    check('never cached, so a reload gets a new build', cache, 'no-store')
    check('/ is the app too', get(port, '/')[0], 200)

    app.write_text('<html><head><title>Corrections Post Monitor</title></head> Build 2026-09-28.27')
    check('read fresh: a new build on G: is what the next load gets',
          b'2026-09-28.27' in get(port, '/post_monitor.html')[1], True)

    # The icon: linked into the page as served, the file itself untouched.
    code, body, _ = get(port, '/post_monitor.html')
    check('the page links the icon and the app manifest', (b'rel="manifest"' in body, b'favicon.ico' in body), (True, True))
    check('the file on G: is not changed', b'rel="manifest"' in app.read_bytes(), False)
    check('the icon is served', get(port, '/icon-192.png')[0], 200)
    check('the favicon is served', get(port, '/favicon.ico')[0], 200)
    code, body, _ = get(port, '/manifest.webmanifest')
    check('the manifest names it and points at the icons', (code, b'"Post Monitor"' in body, b'icon-512.png' in body), (200, True, True))
    check('linked once only', pms.with_icon(pms.with_icon(b'<head><title>x</title>')).count(b'rel="manifest"'), 1)

    # Kept in memory: a second load with the file unchanged reads nothing from disk.
    import os
    reads = []
    real = Path.read_bytes
    Path.read_bytes = lambda self: (reads.append(str(self)), real(self))[1]
    try:
        get(port, '/post_monitor.html'); reads.clear()
        get(port, '/post_monitor.html')
        check('an unchanged file is not read again', [r for r in reads if r.endswith('post_monitor.html')], [])
        time.sleep(0.01)
        app.write_text(app.read_text() + ' ')
        os.utime(app, None)
        get(port, '/post_monitor.html')
        check('a changed file is read again', any(r.endswith('post_monitor.html') for r in reads), True)
    finally:
        Path.read_bytes = real

    # The startup timer: in the copy handed out, once, before </body>; the file itself untouched.
    body = get(port, '/post_monitor.html')[1]
    check('the served page carries the startup timer', body.count(b'/__timing'), 1)
    check('twice-wrapped is still once', pms.with_timer(pms.with_timer(b'<body></body>')).count(b'/__timing'), 1)
    check('the file on G: has no timer', b'/__timing' in app.read_bytes(), False)
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    c.request('POST', '/__timing', body=b'{"request":5,"arrived":200,"parsed":300,"ready":1100,"overlay":true}')
    check('the page can report its timings', c.getresponse().status, 204)
    line = pms.timing_line({'request': 5, 'arrived': 200, 'parsed': 300, 'ready': 1100, 'overlay': True}, None)
    check('and they read plainly', 'ready to use at 1100 ms' in line and 'Edge itself' in line, True)

    # Versions: this copy says which it is, and can be asked to stop by a newer one.
    check('it answers with its version', pms.running_version(port), pms.SERVER_VERSION)
    check('and counts as current', pr.server_alive(port, current=True), True)

    check('nothing else in the folder is served', get(port, '/secret.txt')[0], 404)
    check('no climbing out of the folder', get(port, '/../secret.txt')[0], 404)

    # The unit keeps a copy in the handoff folder too -- where E5 runs it from. Newer wins.
    hand = Path(d) / 'Post Monitor Backup-Handoff Folder'
    hand.mkdir()
    (hand / 'post_monitor.html').write_text('<title>Corrections Post Monitor</title> Build 2026-09-28.30')
    check('a newer build in the handoff folder is the one served',
          b'2026-09-28.30' in get(port, '/post_monitor.html')[1], True)
    (hand / 'post_monitor.html').write_text('<title>Corrections Post Monitor</title> Build 2026-09-28.9')
    check('numbers compared as numbers: .27 beats .9', b'2026-09-28.27' in get(port, '/')[1], True)
    (hand / 'post_monitor.html').write_text('<title>Corrections Post Monitor</title> Build 2026-09-20.25')
    check('an older copy in the handoff folder is not served', b'2026-09-28.27' in get(port, '/')[1], True)
    (hand / 'post_monitor.html').unlink()

    app.unlink()
    code, body, _ = get(port, '/post_monitor.html')
    check('G: not there: 503 and a plain message', (code, b'Check the G: drive' in body), (503, True))

    other = free_port()
    with socket.socket() as busy:            # something else on a port is not "our server"
        busy.bind(('127.0.0.1', other))
        busy.listen(1)
        check('alive: some other program on the port is not taken for ours', pr.server_alive(other), False)

    check('alive: nothing on the port', pr.server_alive(free_port()), False)

    try:
        pms.serve(app, port)
        failures.append('a second server on the same port started')
    except OSError:
        pass

# ---- An older copy on the port -------------------------------------------------------------------
import http.server as hs  # noqa: E402


class OldStyle(hs.BaseHTTPRequestHandler):
    # How every copy before version 2 answered: the bare name, and no way to ask it to stop.
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'post monitor server')


old_port = free_port()
old = hs.HTTPServer(('127.0.0.1', old_port), OldStyle)
threading.Thread(target=old.serve_forever, daemon=True).start()
check('a pre-version copy is recognised as ours, version 0', pms.running_version(old_port), 0)
check('it is ours, but not current', (pr.server_alive(old_port), pr.server_alive(old_port, current=True)), (True, False))
old.shutdown()

with tempfile.TemporaryDirectory() as d:
    app = Path(d) / 'post_monitor.html'
    app.write_text('<html><head></head><body>Build 2026-09-30.30</body></html>')
    port = free_port()
    t1 = threading.Thread(target=pms.serve, args=(app, port), daemon=True)
    t1.start()
    for _ in range(50):
        if pms.running_version(port) is not None:
            break
        time.sleep(0.1)
    check('a running copy can be asked to stop, and the port comes free', pms.ask_to_quit(port), True)
    t1.join(5)
    check('its thread has ended', t1.is_alive(), False)
    t2 = threading.Thread(target=pms.serve, args=(app, port), daemon=True)
    t2.start()
    for _ in range(50):
        if pms.running_version(port) is not None:
            break
        time.sleep(0.1)
    check('and a new copy takes the same port', pms.running_version(port), pms.SERVER_VERSION)

# ---- Printing the saved file itself -----------------------------------------------------------
# "It prints a PDF version, which is not what I wanted." The app hands the server the .xlsx or
# .docx it just saved; the server asks Windows to print it (right-click > Print). Only this page
# can ask, and only for the paperwork file types. os.startfile is Windows-only, so a stand-in
# records what would have been printed.
import os as _os
printed = []
_os.startfile = lambda path, verb='open': printed.append((path, verb, Path(path).read_bytes()))

def post(port, path, body, headers):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    c.request('POST', path, body=body, headers=headers)
    r = c.getresponse()
    return r.status, r.read()

with tempfile.TemporaryDirectory() as d:
    pms.PRINT_DIR = Path(d) / 'print'
    app = Path(d) / 'post_monitor.html'
    app.write_text('<html><head></head><body>Build 2026-10-01.33</body></html>')
    port = free_port()
    threading.Thread(target=pms.serve, args=(app, port), daemon=True).start()
    for _ in range(50):
        if pms.running_version(port) is not None:
            break
        time.sleep(0.1)
    body = get(port, '/post_monitor.html')[1]
    check('the page is handed the print helper, once', body.count(b'postMonitorPrintFile=function'), 1)
    check('the file on G: is not changed', b'postMonitorPrintFile' in app.read_bytes(), False)

    XLSX = b'PK\x03\x04 a workbook'
    ok_headers = {'X-Post-Monitor': 'print', 'X-File-Name': 'Floorboard_E5_2026-10-01.xlsx',
                  'Origin': f'http://127.0.0.1:{port}'}
    code, out = post(port, '/__print', XLSX, ok_headers)
    check('a saved floorboard is printed', code, 200)
    check('by Windows print, the file itself, under its own name',
          [(Path(p).name, v, b) for p, v, b in printed],
          [('Floorboard_E5_2026-10-01.xlsx', 'print', XLSX)])
    check('and the app is told it went to Excel', b'Excel' in out, True)

    printed.clear()
    code, _ = post(port, '/__print', b'PK docx', dict(ok_headers, **{'X-File-Name': 'Movement_Sheet_E5.docx'}))
    check('a movement sheet goes to Word', (code, printed[0][0].endswith('Movement_Sheet_E5.docx')), (200, True))

    printed.clear()
    code, _ = post(port, '/__print', XLSX, {'X-File-Name': 'x.xlsx'})
    check('without the Post Monitor header: refused, nothing printed', (code, printed), (400, []))
    code, _ = post(port, '/__print', XLSX, dict(ok_headers, Origin='https://example.com'))
    check('from another web site: refused, nothing printed', (code, printed), (400, []))
    code, _ = post(port, '/__print', b'MZ', dict(ok_headers, **{'X-File-Name': 'run.exe'}))
    check('only .xlsx and .docx', (code, printed), (400, []))
    code, _ = post(port, '/__print', XLSX, dict(ok_headers, **{'X-File-Name': '..%5C..%5Cx.xlsx'}))
    check('a name cannot climb out of the print folder',
          (code, Path(printed[0][0]).parent == pms.PRINT_DIR, Path(printed[0][0]).name), (200, True, 'x.xlsx'))

if failures:
    print('FAILED:\n  ' + '\n  '.join(failures))
    sys.exit(1)
print('All post_monitor_server checks passed.')
