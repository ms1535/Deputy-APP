"""
Checks get_ars.py against a stand-in PowerDMS on localhost: a login page, a folder whose list is
drawn by script and loads more as you scroll, a sub-folder, and documents that come four ways --
a PDF in a frame, a Word file the viewer fetches, a Download button, and plain text on screen.

Not the real PowerDMS (nobody here can see it); this proves the parts that are ours: walking the
folders, saving each document whole under its name and number, mirroring the folders on disk,
not fetching twice, carrying on past a document that fails, and stopping plainly on sign-out.

Run:  xvfb-run -a python3 test_get_ars.py   (needs: pip install playwright; a Chromium to drive
      -- set CHROME to its path, default /opt/pw-browsers/chromium-1194/chrome-linux/chrome)
"""

import http.server
import os
import shutil
import sys
import tempfile
import threading
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import get_ars  # noqa: E402

CHROME = os.environ.get('CHROME', '/opt/pw-browsers/chromium-1194/chrome-linux/chrome')
PDF = b'%PDF-1.4\n% AR 101 Use of Force\n' + b'x' * 4096 + b'\n%%EOF\n'
DOCX = b'PK\x03\x04 stand-in word file ' + b'y' * 4096
DL = b'%PDF-1.4\n% AR 300 from the download button\n' + b'z' * 4096 + b'\n%%EOF\n'
DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

TOP = [(101, 'AR 101 Use of Force'), (102, 'AR 102: Searches / Shakedowns')] + \
      [(200 + i, f'AR 2{i:02d} Filler') for i in range(30)]           # enough to need scrolling
SUB = [(300, 'AR 300 Key Control'), (301, 'AR 301 Count Procedure'), (999, 'AR 999 Broken')]
state = {'signed_out': False, 'fetches': {}}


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

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        signed_in = 'sess=ok' in (self.headers.get('Cookie') or '') and not state['signed_out']
        if u.path == '/login':
            return self.send(200, '<form method=post action=/login><input name=u>'
                                  '<input type=password name=p><button>Log in</button></form>')
        if not signed_in:
            return self.send(302, '', headers={'Location': '/login'})
        chrome = ('<aside class="folder-tree"><ul role=tree><li role=treeitem><a href="/ui/folders/1">Administrative Regulations</a></li>'
                  '<li role=treeitem><a href="/ui/folders/3">Forms</a></li></ul></aside>'
                  '<div class="breadcrumbs"><a href="/ui/folders/0">Documents</a></div>')
        if u.path in ('/ui/folders/0', '/ui/folders/3'):
            state['outside'] = True
            return self.send(200, chrome + '<a href="/ui/documents/777">Some Form</a>')
        if u.path == '/ui/folders/1':
            # Drawn by script, 10 rows at a time as the list box is scrolled -- like an app list.
            items = ''.join(f'<a href="/ui/documents/{i}"><span>{t}</span></a>' for i, t in TOP)
            return self.send(200, chrome + f'''<h1>Policies</h1><a href="/ui/folders/2">Jail Ops</a>
              <div id=list style="height:200px;overflow-y:auto"></div>
              <script>const all = `{items}`.split('</a>').filter(Boolean).map(x => x + '</a>');
              let shown = 0; const list = document.getElementById('list');
              const more = () => {{ all.slice(shown, shown + 10).forEach(h => list.insertAdjacentHTML('beforeend', '<div style="height:40px">' + h + '</div>')); shown += 10; }};
              list.addEventListener('scroll', () => {{ if (list.scrollTop + list.clientHeight >= list.scrollHeight - 5) setTimeout(more, 100); }});
              more();</script>''')
        if u.path == '/ui/folders/2':
            # Like PowerDMS's older screens: the list is in a frame of its own.
            return self.send(200, chrome + '<h1>Jail Ops</h1><iframe src="/list/2" width=800 height=300></iframe>')
        if u.path == '/list/2':
            docs = ''.join(f'<p><a target=_top href="/ui/documents/{i}">{t}</a></p>' for i, t in SUB)
            return self.send(200, f'<a target=_top href="/ui/folders/1">Back up</a>{docs}')
        if u.path == '/ui/folders/5':
            # A list the script cannot read: rows with click handlers, no links.
            return self.send(200, chrome + '<table><tr onclick="go(5)"><td>AR 500 Something</td></tr></table>')
        if u.path.startswith('/ui/documents/'):
            did = int(u.path.rsplit('/', 1)[1])
            state['fetches'][did] = state['fetches'].get(did, 0) + 1
            if did == 101:
                return self.send(200, '<h1>AR 101</h1><iframe src="/files/101.pdf" width=600 height=400></iframe>')
            if did == 102:
                return self.send(200, '<h1>AR 102</h1><div id=v></div><script>fetch("/files/102.docx")'
                                      '.then(r => r.blob()).then(b => v.textContent = "loaded " + b.size)</script>')
            if did == 300:
                return self.send(200, '<h1>AR 300</h1><a href="/files/300.pdf" download>Download</a>')
            if did == 999:
                self.close_connection = True
                return self.send(500, 'boom')
            return self.send(200, f'<h1>AR {did}</h1><p>Text of the AR as PowerDMS shows it.</p>')
        if u.path == '/files/101.pdf':
            return self.send(200, PDF, 'application/pdf')
        if u.path == '/files/102.docx':
            return self.send(200, DOCX, DOCX_TYPE)
        if u.path == '/files/300.pdf':
            return self.send(200, DL, 'application/pdf', {'Content-Disposition': 'attachment; filename="AR300.pdf"'})
        return self.send(404, 'no')

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        state['signed_out'] = False
        self.send(302, '', headers={'Location': state.get('after_login', '/ui/folders/1'), 'Set-Cookie': 'sess=ok; Path=/'})


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    tmp = Path(tempfile.mkdtemp())
    out = tmp / 'ARs'
    ini = tmp / 'settings.ini'
    ini.write_text(f'[powerdms]\nlogin_url = {base}/ui/folders/1\n[output]\nfolder = {out}\n'
                   f'[links]\npause_seconds = 0\n[browser]\npath = {CHROME}\n', encoding='utf-8')
    get_ars.PROFILE_DIR = tmp / 'profile'
    get_ars.LOG_FILE = tmp / 'get_ars.log'
    get_ars.HERE = tmp
    s = get_ars.Settings(ini)

    pages = []
    real_launch = get_ars.launch

    def launch(p, s_, profile=get_ars.PROFILE_DIR):
        ctx = real_launch(p, s_, profile)
        pages.append(ctx.pages[0] if ctx.pages else ctx.new_page())
        return ctx
    get_ars.launch = launch

    presses = {'n': 0}

    def person_logs_in(*_):
        # The first time, Enter is pressed with the script's window still on the sign-in page
        # (the deputy logged in in their usual Edge instead). The script must wait, not stop.
        # Then they log in -- and PowerDMS carries on in a new tab.
        presses['n'] += 1
        pg = pages[-1]
        if '/login' in pg.url and presses['n'] == 1:
            return ''
        if '/login' in pg.url:
            tab = pg.context.new_page()
            tab.goto(pg.url)
            tab.fill('input[name=u]', 'msimms')
            tab.fill('input[type=password]', 'pw')
            tab.click('button')
            tab.wait_for_url('**/ui/folders/*')
        return ''
    get_ars.input = person_logs_in

    fails = []

    def check(ok, what):
        print(('ok    ' if ok else 'FAIL  ') + what)
        if not ok:
            fails.append(what)

    from playwright.sync_api import sync_playwright
    try:
        with sync_playwright() as p:
            # --- First run: everything.
            rc = get_ars.run(s, p=p)
            check(rc == 1, f'first run reports the one broken document (rc={rc})')
            check(presses['n'] >= 3, 'Enter on the sign-in page waits for the login instead of stopping')
            files = {f.relative_to(out).as_posix(): f.read_bytes() for f in out.rglob('*') if f.is_file()}
            check(files.get('AR 101 Use of Force [101].pdf') == PDF, 'PDF in a frame saved as the file itself')
            check(files.get('AR 102 Searches Shakedowns [102].docx') == DOCX,
                  'Word file the viewer fetched saved as .docx, name made safe for Windows')
            check(files.get('Jail Ops/AR 300 Key Control [300].pdf') == DL,
                  'Download-button document saved, inside its folder')
            p301 = files.get('Jail Ops/AR 301 Count Procedure [301].pdf', b'')
            check(p301[:5] == b'%PDF-', 'text-only document saved as a printout PDF')
            check(all(f'AR 2{i:02d} Filler [{200 + i}].pdf' in files for i in range(30)),
                  'every document in a scrolling list was found (32 in the top folder)')
            check(not any(k.endswith('.part') for k in files), 'no half-written files left')
            check(not any('[999]' in k for k in files), 'broken document not saved as junk')
            log = get_ars.LOG_FILE.read_text(encoding='utf-8')
            check('not saved: AR 999 Broken' in log, 'broken document listed at the end of the log')
            check(state['fetches'].get(101) == 1, 'each document opened once')
            check(not state.get('outside') and 777 not in state['fetches'],
                  'side folder tree and breadcrumb are not followed out of the AR folder')
            check('folder to save: Jail Ops' in log, 'folders found are listed before saving')

            # --- Second run: only what is missing.
            state['fetches'].clear()
            get_ars.run(s, p=p)
            check(set(state['fetches']) == {999}, f'second run fetches only the missing one ({sorted(state["fetches"])})')

            # --- --again: everything.
            state['fetches'].clear()
            get_ars.run(s, again=True, p=p)
            check(len(state['fetches']) == 35, f'--again fetches every document ({len(state["fetches"])})')

            # --- Signed out part-way: stops plainly, keeps what it has.
            state['fetches'].clear()
            before = len(get_ars.load_manifest(out))
            (out / 'saved.json').unlink()
            orig = get_ars.fetch_document

            def sign_out_after_three(page, url):
                if len(state['fetches']) >= 3:
                    state['signed_out'] = True
                return orig(page, url)
            get_ars.fetch_document = sign_out_after_three
            try:
                get_ars.run(s, p=p)
                check(False, 'sign-out mid-run stops the run')
            except get_ars.Problem as e:
                check('signed you out' in str(e), 'sign-out mid-run stops with a plain reason')
            finally:
                get_ars.fetch_document = orig
            check(0 < len(get_ars.load_manifest(out)) < before, 'what was saved before the sign-out is kept')

            # --- A folder whose list it cannot read: writes down the screen and says what to send.
            s.folder_url = f'{base}/ui/folders/5'
            state['after_login'] = '/ui/folders/5'
            try:
                get_ars.run(s, p=p)
                check(False, 'unreadable folder stops the run')
            except get_ars.Problem as e:
                check('screen_folder.txt' in str(e), 'unreadable folder: says which files to send')
            txt = (tmp / 'screen_folder.txt').read_text(encoding='utf-8')
            check('onclick="go(5)"' in txt and 'AR 500 Something' in txt,
                  'unreadable folder: rows and their click handlers written down')
            check('IGNORED ' in txt and (tmp / 'network.txt').exists(),
                  'unreadable folder: ignored side-tree links flagged; network.txt written')
    finally:
        srv.shutdown()
        shutil.rmtree(tmp, ignore_errors=True)

    print(f'\n{"ALL PASSED" if not fails else f"{len(fails)} FAILED"}')
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
