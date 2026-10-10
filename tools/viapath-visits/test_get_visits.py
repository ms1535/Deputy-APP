"""
Checks get_visits.py against a stand-in ViaPath on localhost: a login form, a report page with
a date box, and an export that hands back a PDF -- as a download, or in a new tab.

Not the real ViaPath (nobody here can see it); this proves the parts that are ours: logging in
with the saved password, staying logged in between runs, catching the PDF whichever way it
comes, saving it whole under Visits_YYYY-MM-DD.pdf, tidying old ones, and failing with a plain
reason and no pointless retry when something needs a person.

Run:  python3 test_get_visits.py      (needs: pip install playwright; a Chromium to drive --
      set CHROME to its path, default /opt/pw-browsers/chromium-1194/chrome-linux/chrome)
"""

import datetime as dt
import http.server
import importlib
import os
import shutil
import sys
import tempfile
import threading
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
CHROME = os.environ.get('CHROME', '/opt/pw-browsers/chromium-1194/chrome-linux/chrome')
PDF = b'%PDF-1.4\n% stand-in visitation report\n' + b'x' * 2048 + b'\n%%EOF\n'
USER, PASSWORD = 'msimms', 'correct horse'

state = {'mode': 'download', 'logins': 0, 'exported_for': None, 'remember': True}


class Site(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype='text/html', headers=None):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body if isinstance(body, bytes) else body.encode())

    def signed_in(self):
        return 'sess=ok' in (self.headers.get('Cookie') or '')

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == '/report':
            if not self.signed_in():
                bad = '<div>Invalid credentials</div>' if 'err=1' in u.query else ''
                # Like ViaPath's: only the Log in button signs in -- Enter in a box does nothing.
                return self.send(200, '<form method=post action=/login onsubmit="return window.__viaButton === true">'
                                      '<label>Username: <input name=u type=text></label>'
                                      '<label>Password: <input name=p type=password></label>'
                                      '<button type=submit onclick="window.__viaButton = true">Log in</button></form>' + bad)
            target = ' target=_blank' if state['mode'] in ('tab', 'blob', 'embed', 'oneshot') else ''
            return self.send(200, '<h1>Visitation Activity Report</h1>'
                                  f'<form action=/export{target}><label>Date <input id=d name=d></label>'
                                  '<button id=pdf>PDF</button></form>')
        if u.path == '/export':
            if not self.signed_in():
                return self.send(403, 'no')
            state['exported_for'] = urllib.parse.parse_qs(u.query).get('d', [''])[0]
            if state['mode'] == 'oneshot':
                # Like ViaPath's TYPE=PDF&UID=...: the address works once. Asked again, an error page.
                uid = urllib.parse.parse_qs(u.query).get('d', [''])[0]
                if uid in state.setdefault('used', set()):
                    return self.send(200, '<h1>This report link has expired</h1>')
                state['used'].add(uid)
                return self.send(200, PDF, 'application/pdf', {'Content-Disposition': 'inline'})
            if state['mode'] == 'blob':
                # The tab builds the PDF in memory and shows it from a blob: address.
                return self.send(200, '<script>fetch("/raw").then(r => r.blob()).then(b => '
                                      '{ location.href = URL.createObjectURL(new Blob([b], {type: "application/pdf"})); });</script>')
            if state['mode'] == 'embed':
                # A web page with the PDF inside it.
                return self.send(200, '<h1>Report</h1><iframe src="/raw" width=600 height=400></iframe>')
            disp = 'attachment; filename="VisitationActivityReport.pdf"' if state['mode'] == 'download' else 'inline'
            return self.send(200, PDF, 'application/pdf', {'Content-Disposition': disp})
        if u.path == '/raw' and self.signed_in():
            return self.send(200, PDF, 'application/pdf', {'Content-Disposition': 'inline'})
        self.send(404, 'not found')

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        f = urllib.parse.parse_qs(self.rfile.read(n).decode())
        if f.get('u') == [USER] and f.get('p') == [PASSWORD]:
            state['logins'] += 1
            # "Keep me signed in" when the flag is on; otherwise a cookie that dies with the browser.
            keep = '; Max-Age=86400' if state['remember'] else ''
            return self.send(303, '', headers={'Set-Cookie': 'sess=ok; Path=/' + keep, 'Location': '/report'})
        self.send(303, '', headers={'Location': '/report?err=1'})


STEPS = '''
def is_login_page(page):
    return page.locator('input[type="password"]').count() > 0

from viapath_steps_default import log_in

INSPECT_STEPS = [('type a date', lambda page: page.fill('#d', '01/02/2026'))]

def export_report(page, day, grab_pdf):
    page.fill('#d', day.strftime('%m/%d/%Y'))
    return grab_pdf(page, lambda: page.click('#pdf'))
'''


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_address[1]}'

    work = Path(tempfile.mkdtemp(prefix='viapath-test-'))
    out = work / 'Housing - Diet - Visits - Deputies'
    out.mkdir()
    shutil.copy(HERE / 'get_visits.py', work)
    shutil.copy(HERE / 'viapath_steps.py', work / 'viapath_steps_default.py')
    (work / 'viapath_steps.py').write_text(STEPS)
    (work / 'settings.ini').write_text(
        f'[viapath]\nreport_url = {base}/report?back_url=https%3A%2F%2Fexample%2Fapp\nusername = {USER}\n'
        f'[output]\nfolder = {out}\nkeep_days = 7\n[browser]\npath = {CHROME}\n')
    sys.path.insert(0, str(work))
    gv = importlib.import_module('get_visits')

    fails = []
    def check(ok, what, detail=''):
        print(('ok    ' if ok else 'FAIL  ') + what + (f'  -- {detail}' if detail and not ok else ''))
        if not ok:
            fails.append(what)

    slept = []
    gv.time.sleep = lambda s: slept.append(s)
    today = dt.date.today()
    target = out / f'Visits_{today:%Y-%m-%d}.pdf'
    log_tail = lambda: gv.LOG_FILE.read_text().splitlines()[-1] if gv.LOG_FILE.exists() else ''

    # 1. Login wanted, no password saved: stops with the reason, does not retry.
    gv.get_password = lambda u: None
    code = gv.main([])
    check(code == 2 and 'no password is saved' in log_tail() and not slept,
          'no saved password: a plain reason, exit 2, no waiting to retry', f'{code} {log_tail()} {slept}')
    check(not target.exists(), 'and nothing is saved')

    # 1b. The wrong password: ViaPath's own message, passed on; no retry.
    gv.get_password = lambda u: 'wrong one'
    slept.clear()
    code = gv.main([])
    check(code == 2 and 'Invalid credentials' in log_tail() and not slept,
          'a wrong password: says ViaPath rejected it, exit 2, no retry', f'{code} {log_tail()}')

    # 2. With the password: logs in, exports today, saves it whole.
    gv.get_password = lambda u: PASSWORD if u == USER else None
    code = gv.main([])
    check(code == 0, 'with the password saved, the run succeeds', log_tail())
    check(target.exists() and target.read_bytes() == PDF, 'the report lands as Visits_<today>.pdf, byte for byte')
    check(not list(out.glob('*.part')), 'no half-written .part file is left behind')
    check(state['logins'] == 1, 'it logged in once')
    check(state['exported_for'] == today.strftime('%m/%d/%Y'), "it asked ViaPath for today's date", state['exported_for'])

    # 3. Next run: the Edge profile is still signed in, so no second login.
    target.unlink()
    code = gv.main([])
    check(code == 0 and state['logins'] == 1 and target.exists(), 'the next run is still signed in -- no second login')

    # 3b. A site that signs you out when the browser closes: it just logs in again.
    state['remember'] = False
    gv.PROFILE_DIR = work / 'edge-profile-2'
    gv.main([]); target.unlink()
    code = gv.main([])
    check(code == 0 and state['logins'] == 3 and target.exists(),
          'signed out between runs: logs in again with the saved password every time', str(state['logins']))

    # 4. ViaPath opens the PDF in a new tab instead of downloading it.
    state['mode'] = 'tab'
    target.unlink()
    code = gv.main([])
    check(code == 0 and target.exists() and target.read_bytes() == PDF, 'a PDF that opens in a new tab is caught too', log_tail())
    # 4b. The tab builds the PDF in memory (a blob: address), and 4c. a page with the PDF inside.
    for mode, what in (('oneshot', 'a one-time report link (like ViaPath\'s UID=) is caught on its only use'),
                       ('blob', 'a PDF made in the tab\'s memory (blob:) is caught'),
                       ('embed', 'a PDF shown inside a web page is caught')):
        state['mode'] = mode
        if target.exists():
            target.unlink()
        code = gv.main([])
        check(code == 0 and target.exists() and target.read_bytes() == PDF, what, log_tail())
    state['mode'] = 'download'

    # 5. Tidying: only its own files, only past keep_days.
    old = out / f'Visits_{today - dt.timedelta(days=10):%Y-%m-%d}.pdf'
    recent = out / f'Visits_{today - dt.timedelta(days=3):%Y-%m-%d}.pdf'
    someone_elses = out / 'VisitationActivityReport (1).pdf'
    for f in (old, recent, someone_elses):
        f.write_bytes(PDF)
    gv.main([])
    check(not old.exists() and recent.exists() and someone_elses.exists(),
          'old Visits_ files are deleted; recent ones and files it did not make are left alone')

    # 6. Steps never recorded: says so, exit 2, no retry.
    (work / 'viapath_steps.py').write_text(STEPS.replace(
        "def export_report(page, day, grab_pdf):",
        "class NotSetUp(Exception):\n    pass\n\ndef export_report(page, day, grab_pdf):\n"
        "    raise NotSetUp('The ViaPath report steps have not been recorded yet.')\n\ndef _unused(page, day, grab_pdf):"))
    sys.modules.pop('viapath_steps', None)
    slept.clear()
    code = gv.main([])
    check(code == 2 and 'not been recorded' in log_tail() and not slept,
          'with the report steps not recorded yet: says so, exit 2, no retry', f'{code} {log_tail()}')
    (work / 'viapath_steps.py').write_text(STEPS)
    sys.modules.pop('viapath_steps', None)

    # 7. The share is down: says which folder, and tries once more after a wait.
    shutil.rmtree(out)
    slept.clear()
    code = gv.main([])
    check(code == 1 and 'Cannot reach the folder' in log_tail() and slept == [120],
          'folder unreachable: names it, waits two minutes, tries again, then gives up', f'{code} {log_tail()} {slept}')

    check((work / 'last_error.txt').exists() and (work / 'last_error.png').exists(),
          'a failed run leaves last_error.png and last_error.txt')

    # 7b. Inspect: signs in and writes down every box on each screen, by name and label.
    out.mkdir()
    gv.inspect_screens(show=False)
    home = (work / 'screen_0_home.txt').read_text() if (work / 'screen_0_home.txt').exists() else ''
    after = (work / 'screen_1.txt').read_text() if (work / 'screen_1.txt').exists() else ''
    check('id="d"' in home and 'label="Date"' in home and 'text="PDF"' in home,
          'inspect lists the boxes and buttons with their labels', home[-400:])
    check('value="01/02/2026"' in after and (work / 'screen_1.png').exists(),
          'and writes the screen again after each step', after[-300:])

    # 8. Settings not filled in.
    (work / 'settings.ini').write_text('[viapath]\nreport_url = PASTE-THE-REPORT-PAGE-ADDRESS-HERE\n[output]\nfolder = x\n')
    code = gv.main([])
    check(code == 2 and 'report_url' in log_tail(), 'settings.ini not filled in: says which line', log_tail())

    srv.shutdown()
    shutil.rmtree(work, ignore_errors=True)
    print(f'\n{"ALL PASSED" if not fails else str(len(fails)) + " FAILED"}')
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
