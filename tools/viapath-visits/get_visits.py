"""
ViaPath Visits -- pulls today's Visitation Activity Report and saves it where Post Monitor
reads it (Deputy APP\\Housing - Diet - Visits).

This runs on the post PC, on a schedule, as its own program. It is NOT part of Post Monitor:
the app stays offline and only ever reads the PDF this leaves in the folder.

How it works:
  * Drives Microsoft Edge (already on the PC) with Playwright, in its own Edge profile kept in
    the edge-profile folder next to this file -- so it never touches your normal Edge windows.
    If ViaPath keeps you signed in, that sticks between runs like any browser.
  * When ViaPath asks for a login, it uses the username in settings.ini and the password saved
    in Windows Credential Manager (3-save-password.bat). The password is never in a file.
  * The ViaPath-specific clicks -- where the report is, how the date is set, which button
    exports the PDF -- live in viapath_steps.py, recorded once with 2-record.bat.
  * Saves as Visits_YYYY-MM-DD.pdf, written under a temporary name and then renamed, so Post
    Monitor never reads half a file. Keeps a week of them and deletes its own older ones.
  * Everything it does goes in get_visits.log. A failed run also leaves last_error.png (the
    screen it got stuck on), last_error.txt (every box and button on it) and last_error.html.

Usage:
  get_visits.py              pull today's report (what the scheduled task runs)
  get_visits.py --show       the same, with the Edge window visible
  get_visits.py --record     open ViaPath with the recorder, to set up viapath_steps.py
  get_visits.py --password   save the ViaPath password in Windows Credential Manager
  get_visits.py --inspect    sign in, open the report screens, and write down what is on them
"""

import argparse
import configparser
import datetime as dt
import getpass
import importlib
import os
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG_FILE = HERE / 'settings.ini'
PROFILE_DIR = HERE / 'edge-profile'
LOG_FILE = HERE / 'get_visits.log'
ERROR_SHOT = HERE / 'last_error.png'
KEYRING_SERVICE = 'ViaPath Visits'
FILE_PREFIX = 'Visits_'
LOG_KEEP_LINES = 1000


class Problem(Exception):
    """A failure with a plain-English reason, logged as-is without a traceback."""


# ---- Log -------------------------------------------------------------------------------------

def log(msg):
    line = f'{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {msg}'
    print(line)
    try:
        old = LOG_FILE.read_text(encoding='utf-8').splitlines() if LOG_FILE.exists() else []
        old.append(line)
        LOG_FILE.write_text('\n'.join(old[-LOG_KEEP_LINES:]) + '\n', encoding='utf-8')
    except OSError:
        pass


# ---- Settings --------------------------------------------------------------------------------

class Settings:
    def __init__(self):
        # No interpolation: ViaPath's address carries %3A and %2F, which would otherwise be
        # read as settings references and stop the script before it starts.
        cp = configparser.ConfigParser(interpolation=None)
        if not CONFIG_FILE.exists():
            raise Problem(f'settings.ini is missing -- it should be next to this script in {HERE}')
        cp.read(CONFIG_FILE, encoding='utf-8')
        get = lambda sec, key, default='': cp.get(sec, key, fallback=default).strip()
        self.report_url = get('viapath', 'report_url')
        self.username = get('viapath', 'username')
        self.folder = Path(get('output', 'folder'))
        self.keep_days = int(get('output', 'keep_days', '7') or 7)
        self.browser = get('browser', 'channel', 'msedge') or 'msedge'
        self.browser_path = get('browser', 'path')
        if not self.report_url or 'PASTE' in self.report_url:
            raise Problem('settings.ini has no report_url yet -- paste the address of the ViaPath '
                          'report page (the one your Visits bookmark opens) after report_url =')
        if not str(self.folder).strip():
            raise Problem('settings.ini has no output folder')


# ---- Password (Windows Credential Manager) ---------------------------------------------------

def get_password(username):
    if not username:
        return None
    try:
        import keyring
        return keyring.get_password(KEYRING_SERVICE, username)
    except Exception:
        return None


def save_password():
    s = Settings()
    if not s.username:
        raise Problem('Put your ViaPath username in settings.ini (username =) first.')
    import keyring
    for _ in range(3):
        a = getpass.getpass(f'ViaPath password for {s.username} (typing is hidden): ')
        b = getpass.getpass('Type it again: ')
        if a and a == b:
            keyring.set_password(KEYRING_SERVICE, s.username, a)
            print('Saved in Windows Credential Manager. It is only readable by this Windows login.')
            return
        print('They did not match, or it was empty. Try again.\n')
    raise Problem('Password not saved.')


# ---- Browser ---------------------------------------------------------------------------------

def launch(p, s, headless):
    opts = dict(headless=headless, accept_downloads=True, viewport={'width': 1400, 'height': 900},
                # Without these the page can tell it is being driven ("Edge is being controlled
                # by automated test software"), and a login page may refuse to sign in.
                ignore_default_args=['--enable-automation'],
                args=['--disable-blink-features=AutomationControlled'],
                # Playwright turns Edge's sandbox off by default, and Edge shows a warning bar
                # about it. On Windows there is no reason to -- keep Edge's protection on.
                chromium_sandbox=(os.name == 'nt'))
    if s.browser_path:
        opts['executable_path'] = s.browser_path
    else:
        opts['channel'] = s.browser
    return p.chromium.launch_persistent_context(str(PROFILE_DIR), **opts)


def fetch_pdf(ctx, url, timeout_s=60):
    """Downloads `url` again with the browser's own login cookies. Returns the bytes if they
    are a PDF, else None. Never waits on the page's PDF viewer."""
    if not url or not url.lower().startswith('http'):
        return None
    try:
        body = ctx.request.get(url, timeout=timeout_s * 1000).body()
    except Exception:
        return None
    return body if body[:5] == b'%PDF-' else None


def blob_pdf(pg):
    """A tab showing a PDF made in the page's memory (blob: address) -- read it from inside."""
    try:
        import base64
        b64 = pg.evaluate("""async (u) => {
            const buf = await (await fetch(u)).arrayBuffer();
            let s = ''; const a = new Uint8Array(buf);
            for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
            return btoa(s);
        }""", pg.url)
        body = base64.b64decode(b64)
        return body if body[:5] == b'%PDF-' else None
    except Exception:
        return None


def grab_pdf(page, action, timeout_s=90):
    """Runs `action` -- the click that exports the report -- and returns the PDF's bytes,
    whichever way ViaPath hands it over: a download, a new tab, or the same tab.

    A PDF shown in a tab belongs to Edge's viewer, and asking Playwright for that response's
    body can wait forever -- the first real run sat on the open report and never saved. So the
    body is never asked for: the PDF is fetched again from its address, with the same login."""
    ctx = page.context
    got = {'urls': []}

    def on_download(d):
        got.setdefault('download', d)

    def on_response(r):
        try:
            ctype = (r.headers.get('content-type') or '').lower()
            disp = (r.headers.get('content-disposition') or '').lower()
            if 'pdf' in ctype or '.pdf' in disp:
                got['urls'].append(r.url)
        except Exception:
            pass

    def on_page(pg):
        got.setdefault('page', pg)
        pg.on('download', on_download)

    for pg in ctx.pages:
        pg.on('download', on_download)
    ctx.on('page', on_page)
    ctx.on('response', on_response)
    tried = set()
    try:
        action()
        deadline = time.time() + timeout_s
        while time.time() < deadline:
            if 'download' in got:
                return Path(got['download'].path()).read_bytes()
            for url in list(got['urls']):
                if url not in tried:
                    tried.add(url)
                    body = fetch_pdf(ctx, url)
                    if body:
                        return body
            newpg = got.get('page')
            if newpg is not None:
                u = newpg.url or ''
                if u.startswith('blob:') and u not in tried:
                    tried.add(u)
                    body = blob_pdf(newpg)
                    if body:
                        return body
                elif u.startswith('http') and u not in tried and newpg.url != 'about:blank':
                    # Whatever the tab landed on: if it is the PDF itself, this gets it.
                    tried.add(u)
                    body = fetch_pdf(ctx, u)
                    if body:
                        return body
            page.wait_for_timeout(500)
        where = got.get('page').url if got.get('page') is not None else page.url
        raise Problem(f'Pressed export, but no PDF came back within {timeout_s} seconds '
                      f'(the report tab was at {where}).')
    finally:
        try:
            ctx.remove_listener('page', on_page)
            ctx.remove_listener('response', on_response)
        except Exception:
            pass


# ---- Saving ----------------------------------------------------------------------------------

def save_report(pdf, s, day):
    if pdf[:5] != b'%PDF-':
        raise Problem('What came back is not a PDF -- ViaPath may have shown an error page instead.')
    if not s.folder.is_dir():
        raise Problem(f'Cannot reach the folder {s.folder} -- is the G: drive connected?')
    final = s.folder / f'{FILE_PREFIX}{day:%Y-%m-%d}.pdf'
    part = s.folder / (final.name + '.part')
    part.write_bytes(pdf)
    os.replace(part, final)
    return final


def tidy(s, today):
    cutoff = today - dt.timedelta(days=s.keep_days)
    for f in s.folder.glob(f'{FILE_PREFIX}*.pdf'):
        try:
            day = dt.datetime.strptime(f.stem[len(FILE_PREFIX):], '%Y-%m-%d').date()
        except ValueError:
            continue                      # not one of ours -- leave it alone
        if day < cutoff:
            try:
                f.unlink()
                log(f'Removed old report {f.name}')
            except OSError:
                pass


# ---- The run ---------------------------------------------------------------------------------

def load_steps():
    sys.path.insert(0, str(HERE))
    return importlib.import_module('viapath_steps')


def sign_in(page, s, steps):
    page.goto(s.report_url, wait_until='domcontentloaded')
    page.wait_for_load_state('networkidle', timeout=30000)
    if not steps.is_login_page(page):
        return
    password = get_password(s.username)
    if not password:
        raise Problem('ViaPath wants a login and no password is saved. '
                      'Run 3-save-password.bat, or 2-record.bat and log in there.')
    log(f'Logging in to ViaPath as {s.username}')
    steps.log_in(page, s.username, password)
    # Carry on from wherever the login lands. Going back to report_url here would drop
    # ViaPath's session, which it keeps in the address (;jsessionid=...).
    if steps.is_login_page(page):
        if page.get_by_text('Invalid credentials').count():
            raise Problem(f'ViaPath said "Invalid credentials" for {s.username}. '
                          'Check the username in settings.ini and run '
                          '3-save-password.bat again with the password that works.')
        raise Problem('Filled in the ViaPath login, but it stayed on the login page '
                      'with no message. See last_error.png.')


# Lists every visible box, button and link on the page (and in any frames inside it) with the
# names that stay put between visits -- name, label, text, placeholder -- rather than the
# numbered ext-comp ids ViaPath's screens hand out afresh each time.
DESCRIBE_JS = r'''() => {
  const shown = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const clip = (t, n) => (t || '').replace(/\s+/g, ' ').trim().slice(0, n || 70);
  const labelOf = (el) => {
    if (el.labels && el.labels.length) return clip([...el.labels].map(l => l.innerText).join(' '));
    const item = el.closest('.x-form-item');
    const l = item && item.querySelector('label');
    if (l) return clip(l.innerText);
    const td = el.closest('td'), prev = td && td.previousElementSibling;
    return prev ? clip(prev.innerText) : '';
  };
  const rows = [];
  document.querySelectorAll('input, select, textarea, button, a, [role=button], [role=combobox], .x-btn-text, .x-tab-strip-text')
    .forEach((el) => {
      if (!shown(el) || el.type === 'hidden') return;
      const f = [el.tagName.toLowerCase()];
      const add = (k, v) => { if (v) f.push(k + '=' + JSON.stringify(v)); };
      add('id', el.id); add('name', el.getAttribute('name')); add('type', el.getAttribute('type'));
      add('label', labelOf(el)); add('text', clip(el.innerText, 50));
      add('placeholder', el.getAttribute('placeholder')); add('aria', el.getAttribute('aria-label'));
      add('title', el.getAttribute('title'));
      if (el.type !== 'password') add('value', clip(el.value, 40));
      if (el.type === 'checkbox' || el.type === 'radio') add('checked', String(el.checked));
      add('class', clip(el.className && el.className.baseVal === undefined ? el.className : '', 60));
      rows.push(f.join('  '));
    });
  return rows;
}'''


def describe(page, stem):
    """Writes <stem>.png (the screen), <stem>.txt (every box and button) and <stem>.html."""
    # Clear the last set first, so a picture from an earlier run is never mistaken for this one.
    for ext in ('png', 'txt', 'html'):
        try:
            (HERE / f'{stem}.{ext}').unlink()
        except OSError:
            pass
    try:
        page.screenshot(path=str(HERE / f'{stem}.png'), full_page=True)
    except Exception:
        pass
    lines, html = [f'{page.url}', ''], []
    for i, fr in enumerate(page.frames):
        try:
            rows = fr.evaluate(DESCRIBE_JS)
            html.append(f'<!-- ===== frame {i}: {fr.url} ===== -->\n' + fr.content())
        except Exception as e:
            rows = [f'(could not read this frame: {e})']
        lines.append(f'===== frame {i}: {fr.url}')
        lines.extend(rows)
        lines.append('')
    (HERE / f'{stem}.txt').write_text('\n'.join(lines), encoding='utf-8')
    (HERE / f'{stem}.html').write_text('\n'.join(html), encoding='utf-8')


def inspect_screens(show=True):
    """Signs in, opens the report screen, and writes down what is on it -- so the steps can be
    written against names that stay put."""
    from playwright.sync_api import sync_playwright
    s = Settings()
    steps = load_steps()
    with sync_playwright() as p:
        ctx = launch(p, s, headless=not show)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        try:
            try:
                sign_in(page, s, steps)
            except Exception:
                describe(page, 'screen_login_failed')
                raise
            describe(page, 'screen_0_home')
            log('Wrote screen_0_home (after sign-in)')
            for n, (label, fn) in enumerate(steps.INSPECT_STEPS, start=1):
                try:
                    fn(page)
                    page.wait_for_load_state('networkidle', timeout=30000)
                    page.wait_for_timeout(2500)
                except Exception as e:
                    log(f'Inspect step "{label}" did not work: {e.__class__.__name__}: {str(e).splitlines()[0]}')
                    describe(page, f'screen_{n}_stuck')
                    break
                describe(page, f'screen_{n}')
                log(f'Wrote screen_{n} (after: {label})')
        finally:
            ctx.close()


def pull(show=False, day=None):
    from playwright.sync_api import sync_playwright
    s = Settings()
    steps = load_steps()
    day = day or dt.date.today()
    with sync_playwright() as p:
        ctx = launch(p, s, headless=not show)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        try:
            sign_in(page, s, steps)
            try:
                pdf = steps.export_report(page, day, grab_pdf)
            except Exception as e:
                if e.__class__.__name__ == 'NotSetUp':
                    raise Problem(str(e))
                raise
            saved = save_report(pdf, s, day)
            log(f'Saved {saved} ({len(pdf) // 1024} KB)')
            tidy(s, day)
            return saved
        except Exception:
            try:
                describe(page, 'last_error')
            except Exception:
                pass
            raise
        finally:
            ctx.close()


def record():
    from playwright.sync_api import sync_playwright
    s = Settings()
    print(__doc__.split('Usage:')[0])
    print('An Edge window and a Playwright Inspector window are opening.\n'
          '  1. Log in to ViaPath in the Edge window, if it asks. (It stays logged in after.)\n'
          '  2. In the Inspector, press Record.\n'
          '  3. In Edge, open the Visitation Activity Report, set the date, and export the PDF.\n'
          '  4. In the Inspector, press Record again to stop, then copy everything it wrote.\n'
          '  5. Paste that into a text file and send it -- it becomes viapath_steps.py.\n'
          '  6. Close the Edge window when done.\n')
    with sync_playwright() as p:
        ctx = launch(p, s, headless=False)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(s.report_url)
        page.pause()
        ctx.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description='Pull the ViaPath Visitation Activity Report for Post Monitor.')
    ap.add_argument('--show', action='store_true', help='show the Edge window while it works')
    ap.add_argument('--record', action='store_true', help='open ViaPath with the recorder')
    ap.add_argument('--password', action='store_true', help='save the ViaPath password')
    ap.add_argument('--inspect', action='store_true', help='write down what is on the report screens')
    ap.add_argument('--tries', type=int, default=2, help='attempts before giving up (default 2)')
    a = ap.parse_args(argv)
    try:
        if a.password:
            save_password()
            return 0
        if a.record:
            record()
            return 0
        if a.inspect:
            try:
                inspect_screens(show=True)
            except Problem as e:
                log(f'FAILED: {e}')
                return 2
            return 0
        for attempt in range(1, max(1, a.tries) + 1):
            try:
                pull(show=a.show)
                return 0
            except Problem as e:
                log(f'FAILED (try {attempt}): {e}')
                if 'settings.ini' in str(e) or 'password' in str(e).lower() or 'not been recorded' in str(e):
                    return 2              # waiting again will not fix these
            except Exception as e:
                log(f'FAILED (try {attempt}): {e.__class__.__name__}: {e}')
                log(traceback.format_exc().strip().replace('\n', '\n    '))
            if attempt < a.tries:
                time.sleep(120)
        return 1
    except Problem as e:
        log(f'FAILED: {e}')
        return 2


if __name__ == '__main__':
    sys.exit(main())
