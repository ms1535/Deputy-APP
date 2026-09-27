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
import json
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


def powerdms_page(current):
    """A folder screen built the way the real one is (seen Sept 2026): a Kendo grid with NO links,
    10 to a page here, drawn a moment after the page loads; and a folder tree down the left that
    holds the real links but only draws the rows in view, expanded down to the open folder."""
    tree = [(0, 'Document', '/docs/555', 'AR 101 Use of Force'),        # same name, elsewhere
            (0, 'DocumentContainer', '/folders/0/view', 'Documents'),
            (1, 'Folder', '/folders/1/view', 'Administrative Regulations'),
            (2, 'Folder', '/folders/2/view', 'Jail Ops')]
    if current == 2:
        tree += [(3, 'Document', f'/docs/{i}', t) for i, t in SUB]
    tree += [(2, 'Document', f'/docs/{i}', t) for i, t in TOP]
    tree += [(1, 'Folder', '/folders/3/view', 'Forms'), (1, 'Document', '/docs/777', 'Records Retention 2026'),
             (0, 'Binder', '/binders/9/view', 'Standards Manuals')]
    grid = [t for _, t in SUB] if current == 2 else ['Jail Ops'] + [t for _, t in TOP]
    return '''<div style="display:flex">
      <div role=tree id=main class="tree-viewport-container" style="width:300px">
        <div class="cdk-virtual-scroll-viewport" id=vp style="height:300px;overflow-y:auto;position:relative">
          <div id=spacer></div></div></div>
      <div><div class="breadcrumb"><a class="navigatable-breadcrumb-link">Documents</a></div>
        <kendo-grid><table><tbody id=rows></tbody></table>
        <div>Showing <span id=range></span> of %d items
          <button aria-label="Go to the first page" id=first>First</button>
          <button aria-label="Go to the next page" id=next>Next</button></div></kendo-grid></div></div>
      <script>
      const T = %s, G = %s, H = 28, tree = document.getElementById('vp');   // the box that scrolls is INSIDE the tree, as on the real one
      document.getElementById('spacer').style.height = (T.length * H) + 'px';
      function drawTree() {
        tree.querySelectorAll('[role=treeitem]').forEach(n => n.remove());
        const from = Math.floor(tree.scrollTop / H);
        T.slice(from, from + 12).forEach(([lvl, type, href, name], k) => {
          const d = document.createElement('div');
          d.setAttribute('role', 'treeitem');
          d.style = `position:absolute;top:${(from + k) * H}px;left:${lvl * 16}px;height:${H}px`;
          d.innerHTML = `<div class="defaultDmsObjectTreeItem" data-object-type="${type}"><a class="defaultDmsObjectTreeItem_link"></a></div>`;
          const a = d.querySelector('a'); a.href = href; a.textContent = name;
          tree.appendChild(d);
        });
      }
      tree.addEventListener('scroll', () => requestAnimationFrame(drawTree));
      drawTree();
      let pg = 0;
      function drawGrid() {
        const rows = G.slice(pg * 10, pg * 10 + 10);
        document.getElementById('rows').innerHTML = '';
        rows.forEach((name) => {
          const tr = document.createElement('tr'); tr.className = 'k-master-row k-table-row';
          tr.onclick = () => {};
          tr.innerHTML = '<td data-kendo-grid-column-index="0"></td><td data-kendo-grid-column-index="1">05/01/2026</td>';
          tr.firstChild.textContent = name;
          document.getElementById('rows').appendChild(tr);
        });
        document.getElementById('range').textContent = (pg * 10 + 1) + '-' + (pg * 10 + rows.length);
        document.getElementById('next').disabled = (pg + 1) * 10 >= G.length;
        document.getElementById('first').disabled = pg === 0;
      }
      document.getElementById('next').onclick = () => { pg++; setTimeout(drawGrid, 200); };
      document.getElementById('first').onclick = () => { pg = 0; setTimeout(drawGrid, 200); };
      setTimeout(drawGrid, 1500);     // drawn after the page has loaded, like the real one
      </script>''' % (len(grid), json.dumps(tree), json.dumps(grid))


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
        if u.path in ('/folders/0/view', '/folders/3/view'):
            state['outside'] = True
            return self.send(200, powerdms_page(0))
        if u.path in ('/folders/1/view', '/folders/2/view'):
            return self.send(200, powerdms_page(int(u.path.split('/')[2])))
        if u.path == '/ui/folders/5':
            # A list the script cannot read: rows with click handlers, no links.
            return self.send(200, chrome + '<table><tr onclick="go(5)"><td>AR 500 Something</td></tr></table>')
        if u.path.startswith('/docs/'):
            did = int(u.path.split('/')[2])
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
        self.send(302, '', headers={'Location': state.get('after_login', '/folders/1/view'), 'Set-Cookie': 'sess=ok; Path=/'})


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_address[1]}'
    tmp = Path(tempfile.mkdtemp())
    out = tmp / 'ARs'
    ini = tmp / 'settings.ini'
    ini.write_text(f'[powerdms]\nlogin_url = {base}/folders/1/view\n[output]\nfolder = {out}\n'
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
            tab.wait_for_url('**/folders/**')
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
            check(not state.get('outside') and 777 not in state['fetches'] and 555 not in state['fetches'],
                  'side folder tree and breadcrumb are not followed out of the AR folder')
            check('folder to save: Jail Ops' in log, 'folders found are listed before saving')
            check('WARNING' not in log, 'every name in the paged list matched a link in the tree')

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
