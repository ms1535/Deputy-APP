"""
PowerDMS ARs -- saves a copy of every document in a PowerDMS folder (and the folders inside
it) to a folder on this PC, so the ARs can be read without opening PowerDMS one at a time.

This is its own program. It is NOT part of Post Monitor.

How it works:
  * Opens PowerDMS in Microsoft Edge (already on the PC), in its own Edge profile kept in the
    edge-profile folder next to this file -- your normal Edge windows are left alone.
  * YOU log in, by hand, in that window. The script never sees or keeps your password, so
    county sign-in, two-step codes and all, works the way it always does.
  * You open the folder that holds the ARs and press Enter in the black window. From there it
    reads every document link in that folder and every folder inside it, and saves each one:
      - if PowerDMS hands over a file (PDF, Word), that file as it is;
      - otherwise, if the document has a Download button, what that button gives;
      - otherwise, a PDF printout of the document as it shows on screen.
  * Folders on PowerDMS become folders on disk. Each file is named after the document, with
    its PowerDMS number in [brackets] so two documents with the same name never collide.
  * saved.json in the output folder remembers what is done. Run it again and it only fetches
    documents it has not saved yet -- stop it any time and pick up where it left off.
    --again fetches everything fresh (e.g. after ARs are revised).
  * Everything it does goes in get_ars.log. Documents it could not save are listed at the end.

Usage:
  get_ars.py             log in, then save every document not saved yet
  get_ars.py --again     the same, but fetch everything again
  get_ars.py --inspect   log in, then write down what is on the folder and document screens
                         (screen_*.txt / .png / .html, network.txt) -- for fixing the script
                         if PowerDMS's screens do not match what it expects
"""

import argparse
import configparser
import datetime as dt
import json
import os
import re
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import urljoin, urldefrag

HERE = Path(__file__).resolve().parent
CONFIG_FILE = HERE / 'settings.ini'
PROFILE_DIR = HERE / 'edge-profile'
LOG_FILE = HERE / 'get_ars.log'
LOGIN_URL = 'https://powerdms.com/ui/login.aspx?SiteID=FranklinCSD'
# Printed in the log at every start, so a log sent in shows which copy of the script ran.
VERSION = '2026-09-28.1'
MANIFEST_NAME = 'saved.json'
LOG_KEEP_LINES = 3000
MAX_FOLDERS = 500          # a runaway guard, far above any real AR tree

FILE_TYPES = {             # what PowerDMS may hand over, by the start of the Content-Type
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.ms-excel': '.xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
    'application/vnd.ms-powerpoint': '.ppt',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
    'application/rtf': '.rtf',
}


class Problem(Exception):
    """A failure with a plain-English reason, logged as-is without a traceback."""


# ---- Log -------------------------------------------------------------------------------------

def log(msg):
    line = f'{dt.datetime.now():%Y-%m-%d %H:%M:%S}  {msg}'
    print(line, flush=True)
    try:
        old = LOG_FILE.read_text(encoding='utf-8').splitlines() if LOG_FILE.exists() else []
        old.append(line)
        LOG_FILE.write_text('\n'.join(old[-LOG_KEEP_LINES:]) + '\n', encoding='utf-8')
    except OSError:
        pass


# ---- Settings --------------------------------------------------------------------------------

class Settings:
    def __init__(self, path=CONFIG_FILE):
        # No interpolation: PowerDMS addresses can carry %2F and the like.
        cp = configparser.ConfigParser(interpolation=None)
        if not path.exists():
            raise Problem(f'settings.ini is missing -- it should be next to this script in {HERE}')
        cp.read(path, encoding='utf-8')
        get = lambda sec, key, default='': cp.get(sec, key, fallback=default).strip()
        self.login_url = get('powerdms', 'login_url', LOGIN_URL) or LOGIN_URL
        self.folder_url = get('powerdms', 'folder_url')
        self.folder = Path(get('output', 'folder'))
        self.document_link = re.compile(get('links', 'document', r'/(?:documents?|docs?)/(\d+)'), re.I)
        self.folder_link = re.compile(get('links', 'folder', r'/folders?/(\d+)'), re.I)
        self.pause = float(get('links', 'pause_seconds', '2') or 2)
        self.browser = get('browser', 'channel', 'msedge') or 'msedge'
        self.browser_path = get('browser', 'path')
        if not str(self.folder).strip() or str(self.folder) == '.':
            raise Problem('settings.ini has no output folder (folder = under [output])')


# ---- Browser ---------------------------------------------------------------------------------

def launch(p, s, profile=PROFILE_DIR):
    opts = dict(headless=False, accept_downloads=True, viewport={'width': 1400, 'height': 900},
                # Without these the page can tell it is being driven, and a county sign-in
                # page may refuse to log in.
                ignore_default_args=['--enable-automation'],
                args=['--disable-blink-features=AutomationControlled'],
                chromium_sandbox=(os.name == 'nt'))
    if s.browser_path:
        opts['executable_path'] = s.browser_path
    else:
        opts['channel'] = s.browser
    ctx = p.chromium.launch_persistent_context(str(profile), **opts)
    NETWORK.clear()

    def note(resp):
        try:
            if resp.request.resource_type in ('document', 'xhr', 'fetch', 'other'):
                ctype = (resp.headers.get('content-type') or '').split(';')[0]
                # Addresses only -- no bodies, no cookies, no query strings (they can carry a
                # sign-in token).
                NETWORK.append(f'{resp.request.method} {resp.status} {ctype}  {resp.url.split("?")[0].split("#")[0]}')
                del NETWORK[:-3000]
        except Exception:
            pass
    ctx.on('response', note)
    return ctx


NETWORK = []


def write_network():
    (HERE / 'network.txt').write_text('\n'.join(NETWORK) + '\n', encoding='utf-8')


def settle(page, timeout=20000):
    """Waits for PowerDMS to finish loading. It is a single-page app that keeps a connection
    open, so 'nothing more on the wire' may never come -- a timeout here is not a failure."""
    try:
        page.wait_for_load_state('networkidle', timeout=timeout)
    except Exception:
        pass


SIGN_IN_HOSTS = ('signin.powerdms.com', 'accounts.powerdms.com')


def looks_signed_out(page):
    return looks_signed_out_url(live_url(page))


def looks_signed_out_url(u):
    """On a PowerDMS sign-in screen. Judged by the address alone: the county sign-in asks for
    the username first and the password on a later screen, so 'is there a password box'
    missed it and a first run read the sign-in page as the AR folder."""
    u = (u or '').lower()
    host = u.split('://', 1)[-1].split('/', 1)[0]
    return host in SIGN_IN_HOSTS or 'login.aspx' in u or '/login' in u or 'eid-callback' in u


# ---- Reading a folder ------------------------------------------------------------------------

# Every link on the page with its text, after scrolling every scrollable box to the bottom so a
# list that loads more as you scroll has loaded all of it.
LINKS_JS = r'''async () => {
  const pause = (ms) => new Promise(r => setTimeout(r, ms));
  const count = () => document.querySelectorAll('a[href]').length;
  for (let round = 0; round < 40; round++) {
    const before = count();
    window.scrollTo(0, document.body.scrollHeight);
    document.querySelectorAll('*').forEach((el) => {
      if (el.scrollHeight > el.clientHeight + 20) {
        const oy = getComputedStyle(el).overflowY;
        if (oy === 'auto' || oy === 'scroll') el.scrollTop = el.scrollHeight;
      }
    });
    await pause(400);
    if (count() === before) break;
  }
  const clip = (t) => (t || '').replace(/\s+/g, ' ').trim();
  // PowerDMS keeps a folder tree down the left side and a breadcrumb trail along the top, and
  // both link to folders OUTSIDE the one being read (every top-level folder; the parent). Follow
  // those and one AR folder turns into all of PowerDMS. Only the folder's own list counts.
  const outside = '[role=tree], [role=treeitem], [role=navigation], nav, aside, header, ' +
    '[class*="tree" i], [class*="sidebar" i], [class*="breadcrumb" i], [aria-label*="breadcrumb" i]';
  return [...document.querySelectorAll('a[href]')].map((a) => ({
    href: a.href,
    text: clip(a.innerText) || clip(a.getAttribute('title')) || clip(a.getAttribute('aria-label')),
    outside: !!a.closest(outside),
  }));
}'''


def all_links(page):
    """Every link on the page and in every frame inside it -- PowerDMS's older screens put
    the folder list in a frame of its own."""
    out = []
    for frame in page.frames:
        try:
            for link in frame.evaluate(LINKS_JS):
                link['href'] = urldefrag(urljoin(frame.url, link['href']))[0]
                link['frame'] = frame.url
                out.append(link)
        except Exception:
            pass                          # a frame that went away, or one we may not read
    return out


# ---- PowerDMS's own folder screen -------------------------------------------------------------
#
# Seen on the real thing (Franklin County, folders/157980/view, Sept 2026):
#   * The folder's contents are a Kendo grid -- rows with click handlers and NO links -- shown 50
#     to a page with a pager ("Showing 1-50 of 161 items", a "Go to the next page" button).
#   * The folder tree down the left DOES have real links (/docs/877752, /folders/157980/view),
#     each in a node marked data-object-type="Document" / "Folder" / "DocumentContainer". It is
#     expanded down to the open folder, with that folder's contents listed right under it --
#     but it only draws the forty-odd rows in view and swaps them as it scrolls.
# So: page through the grid for the exact names in this folder, scroll the tree top to bottom
# for every link, and take the links whose names are in the grid, starting under the open
# folder. The pager's total is the check that nothing was missed.

# The tree rows drawn right now, each with its place in the whole tree (pixels from the top of
# the scrolled list), plus the box that scrolls. On PowerDMS that box is a
# cdk-virtual-scroll-viewport INSIDE the role=tree element, one row every 28px, and only the
# rows in view (plus a margin) exist in the page at all.
TREE_NOW_JS = r'''() => {
  const clip = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const nodes = [...document.querySelectorAll('[data-object-type]')];
  if (!nodes.length) return null;
  const tree = nodes[0].closest('[role=tree]') || nodes[0].parentElement;
  const scrolls = (el) => el && el.scrollHeight > el.clientHeight + 5 &&
                          /(auto|scroll)/.test(getComputedStyle(el).overflowY);
  let vp = tree.querySelector('cdk-virtual-scroll-viewport, .cdk-virtual-scroll-viewport');
  if (!scrolls(vp)) vp = [tree, ...tree.querySelectorAll('*')].find(scrolls) || null;
  if (!vp) { let el = tree.parentElement; while (el && !scrolls(el)) el = el.parentElement; vp = el; }
  const vr = vp ? vp.getBoundingClientRect() : { top: 0 };
  const items = [];
  nodes.forEach((n) => {
    const a = n.querySelector('a[href]') || n.closest('[role=treeitem]')?.querySelector('a[href]');
    if (!a) return;
    const r = n.getBoundingClientRect();
    items.push({ type: n.getAttribute('data-object-type'), href: a.href,
                 text: clip(a.innerText) || clip(a.getAttribute('title')) || clip(n.innerText),
                 pos: (vp ? vp.scrollTop : 0) + r.top - vr.top });
  });
  window.__treeBox = vp;             // for the scrolling below
  return { items, nodes: nodes.length,
           box: vp ? { top: vp.scrollTop, height: vp.scrollHeight, view: vp.clientHeight,
                       tag: vp.tagName.toLowerCase() } : null };
}'''


def read_tree(page):
    """Every link in PowerDMS's folder tree, top to bottom. The tree only draws the rows in view
    (a run got 46 of 161 reading it where it stood, and a mouse-wheel version 7), so its scroll
    box is moved through the whole list a half-screen at a time, collecting as it goes."""
    now = page.evaluate(TREE_NOW_JS)
    if not now:
        return []
    found = {}

    def grab(n):
        for it in n['items']:
            found.setdefault(it['href'], it)

    grab(now)
    box = now['box']
    if box:
        step = max(56, int(box['view'] * 0.5))
        y, height = 0, box['height']
        while y <= height + step:
            page.evaluate('(y) => { if (window.__treeBox) window.__treeBox.scrollTop = y; }', y)
            page.wait_for_timeout(250)
            n = page.evaluate(TREE_NOW_JS)
            if not n:
                break
            grab(n)
            height = max(height, (n['box'] or {}).get('height', 0))   # it can grow as it loads
            y += step
        page.evaluate('() => { if (window.__treeBox) window.__treeBox.scrollTop = 0; }')
    out = sorted(found.values(), key=lambda it: it['pos'])
    log(f'  folder tree: {now["nodes"]} rows drawn at a time; scroll box '
        f'{box["tag"] + " " + str(box["height"]) + "px tall" if box else "NOT FOUND"}; '
        f'{len(out)} links collected')
    return out


GRID_CELLS = 'tr.k-master-row td[data-kendo-grid-column-index="0"]'


def norm(name):
    return re.sub(r'\s+', ' ', name or '').strip().lower()


def grid_names(page):
    """Every name in the open folder's grid, all pages. None if there is no such grid."""
    if not page.locator(GRID_CELLS).count():
        return None if not page.locator('.k-grid-norecords, kendo-grid').count() else []

    def enabled(btn):
        if not btn.count():
            return False
        b = btn.first
        cls = b.get_attribute('class') or ''
        return b.is_enabled() and 'disabled' not in cls and b.get_attribute('aria-disabled') != 'true'

    first_page = page.locator('button[aria-label="Go to the first page"]')
    if enabled(first_page):
        top = page.locator(GRID_CELLS).first.inner_text()
        first_page.first.click()
        wait_for_change(page, top)
    names = []
    for _ in range(200):
        cells = [c.strip() for c in page.locator(GRID_CELLS).all_inner_texts()]
        names += cells
        nxt = page.locator('button[aria-label="Go to the next page"]')
        if not cells or not enabled(nxt):
            break
        nxt.first.click()
        if not wait_for_change(page, cells[0]):
            break
    return names


def wait_for_change(page, old_first, wait_s=15):
    deadline = time.time() + wait_s
    while time.time() < deadline:
        page.wait_for_timeout(300)
        try:
            if page.locator(GRID_CELLS).first.inner_text().strip() != old_first.strip():
                return True
        except Exception:
            pass
    return False


def pager_total(page):
    m = re.search(r'of\s+([\d,]+)\s+items', page.locator('body').inner_text(), re.I)
    return int(m.group(1).replace(',', '')) if m else None


def powerdms_children(page, s):
    """(docs, folders) for the open folder, read PowerDMS's way. None if this is not that screen."""
    names = grid_names(page)
    if names is None:
        return None
    tree = read_tree(page)
    here = s.folder_link.search(live_url(page))
    start = 0
    if here:
        for i, it in enumerate(tree):
            m = s.folder_link.search(it['href'])
            if m and m.group(0) == here.group(0):
                start = i + 1
                break
    wanted = {}
    for n in names:
        wanted[norm(n)] = wanted.get(norm(n), 0) + 1
    docs, folders, seen = [], [], set()
    # Under the open folder first; then the rest of the tree, in case the open folder's node
    # was not found.
    for it in tree[start:] + tree[:start]:
        k = norm(it['text'])
        if not wanted.get(k) or it['href'] in seen:
            continue
        seen.add(it['href'])
        wanted[k] -= 1
        dm, fm = s.document_link.search(it['href']), s.folder_link.search(it['href'])
        if dm:
            docs.append((dm.group(1) if dm.groups() else it['href'], it['href'], it['text']))
        elif fm:
            folders.append((fm.group(1) if fm.groups() else it['href'], it['href'], it['text']))
        else:
            log(f'  skipped (not a document or folder PowerDMS link): {it["text"]}  {it["href"]}')
    missing = [n for n, c in wanted.items() for _ in range(c)]
    total = pager_total(page)
    log(f'  list: {len(names)} names (PowerDMS says {total}); folder tree: {len(tree)} links; '
        f'matched {len(docs)} documents and {len(folders)} folders')
    if missing:
        log(f'  WARNING: {len(missing)} names in the list had no link in the folder tree: '
            + '; '.join(missing[:20]))
    if total is not None and total != len(names):
        log(f'  WARNING: PowerDMS says {total} items; read {len(names)} from its list.')
    return docs, folders


def read_folder_when_drawn(page, s, wait_s=15):
    """read_folder, giving PowerDMS time to draw the list. Its page finishes loading before
    the list is filled in: a real run read the AR folder one second after arriving and found
    nothing."""
    try:
        page.wait_for_selector(f'{GRID_CELLS}, .k-grid-norecords', timeout=wait_s * 1000)
    except Exception:
        pass
    got = powerdms_children(page, s)
    if got is not None:
        return got
    deadline = time.time() + wait_s
    while True:
        docs, folders = read_folder(page, s)
        if docs or folders or time.time() > deadline:
            return docs, folders
        page.wait_for_timeout(1000)


def read_folder(page, s):
    """The documents and sub-folders linked from the folder page now open:
    ([(id, url, name)], [(id, url, name)])."""
    docs, folders, seen = [], [], set()
    for link in all_links(page):
        if link['outside']:
            continue
        url = link['href']
        name = link['text']
        for pattern, bucket, kind in ((s.document_link, docs, 'd'), (s.folder_link, folders, 'f')):
            m = pattern.search(url)
            if m:
                key = (kind, m.group(1) if m.groups() else url)
                if key not in seen:
                    seen.add(key)
                    bucket.append((key[1], url, name))
                elif name:
                    # The same document is often linked twice (icon and title); keep the name.
                    for i, (k, u, n) in enumerate(bucket):
                        if k == key[1] and not n:
                            bucket[i] = (k, u, name)
                break
    return docs, folders


def walk(page, s, start_url):
    """Every document under start_url: ([(id, url, name, [folder names])], [folder paths])."""
    out, seen_docs, seen_folders, paths = [], set(), set(), []
    m = s.folder_link.search(start_url)
    if m:
        seen_folders.add(m.group(1) if m.groups() else start_url)   # never come back up to it
    queue = [(start_url, [], None)]
    while queue:
        url, path, fid = queue.pop(0)
        if fid is not None:
            if fid in seen_folders:
                continue
            seen_folders.add(fid)
        if len(seen_folders) > MAX_FOLDERS:
            raise Problem(f'Found more than {MAX_FOLDERS} folders -- stopping in case the '
                          'folder link setting is matching things that are not folders.')
        if url != page.url:
            page.goto(url, wait_until='domcontentloaded')
        settle(page)
        if looks_signed_out(page):
            raise Problem('PowerDMS signed you out part-way through. Run it again and log in; '
                          'it will carry on from where it stopped.')
        docs, folders = read_folder_when_drawn(page, s)
        if path:
            paths.append('/'.join(path))
        where = '/'.join(path) or '(top folder)'
        log(f'Folder {where}: {len(docs)} documents, {len(folders)} folders')
        for did, durl, name in docs:
            if did not in seen_docs:
                seen_docs.add(did)
                out.append((did, durl, name, path))
        for fid2, furl, name in folders:
            if fid2 not in seen_folders:
                queue.append((furl, path + [safe_name(name or f'Folder {fid2}')], fid2))
    return out, paths


def confirm(docs, paths):
    """Shows what was found and waits for the deputy to say go, before anything is saved.
    The one check that does not depend on guessing how PowerDMS lays out its screens."""
    print()
    print('=' * 78)
    print(f' Found {len(docs)} documents, in the folder you opened and these {len(paths)} inside it:')
    for p in paths[:60]:
        print(f'   {p}')
    if len(paths) > 60:
        print(f'   ... and {len(paths) - 60} more (all listed in get_ars.log)')
    print()
    print(' Nothing has been saved yet. Press Enter to start saving, or close this window to stop.')
    print('=' * 78)
    for p in paths:
        log(f'  folder to save: {p}')
    input()


# ---- Saving a document -----------------------------------------------------------------------

def safe_name(name, limit=120):
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', ' ', name or '')
    name = re.sub(r'\s+', ' ', name).strip(' .')
    return name[:limit].rstrip(' .') or 'Untitled'


def file_type(resp):
    ctype = (resp.headers.get('content-type') or '').split(';')[0].strip().lower()
    disp = resp.headers.get('content-disposition') or ''
    m = re.search(r'filename\*?=(?:UTF-8\'\')?"?([^";]+)', disp, re.I)
    if ctype in FILE_TYPES:
        return FILE_TYPES[ctype]
    if m and ctype in ('application/octet-stream', 'binary/octet-stream', ''):
        ext = Path(m.group(1)).suffix.lower()
        if ext in FILE_TYPES.values():
            return ext
    return None


def fetch_document(page, url):
    """Opens a document and returns (bytes, extension, how)."""
    seen = []
    handler = lambda resp: seen.append(resp)
    page.on('response', handler)
    try:
        first = page.goto(url, wait_until='domcontentloaded')
        settle(page)
        # PowerDMS draws its screens after the page has loaded (the folder list did); give the
        # document viewer the same chance to ask for the file before deciding there is none.
        page.wait_for_timeout(2500)
        settle(page, timeout=10000)
    finally:
        page.remove_listener('response', handler)
    if looks_signed_out(page):
        raise Problem('PowerDMS signed you out part-way through. Run it again and log in; '
                      'it will carry on from where it stopped.')
    if first is not None and first.status >= 400:
        # An error page would otherwise be 'saved' as a printout that looks like a document.
        raise RuntimeError(f'PowerDMS answered with error {first.status}')

    # 1. The document's own file, as the viewer loaded it. The biggest one wins -- a page can
    #    load a small PDF icon or a thumbnail alongside the real thing.
    best = None
    for resp in seen:
        ext = file_type(resp)
        if not ext:
            continue
        good = lambda b: len(b) > 1024 and (ext != '.pdf' or b[:5] == b'%PDF-')
        try:
            body = resp.body()
        except Exception:
            body = b''
        if not good(body):
            # A PDF in a frame goes to Edge's own viewer, and Playwright gets the viewer's
            # wrapper (or nothing) back instead of the file. Ask for it again with the same login.
            try:
                again = page.context.request.get(resp.url, timeout=60000)
                body = again.body() if again.ok else b''
            except Exception:
                continue
        if good(body) and (best is None or len(body) > len(best[0])):
            best = (body, ext)
    if best and len(best[0]) > 1024:
        return best[0], best[1], 'file'

    # 2. A Download button.
    for role in ('button', 'link', 'menuitem'):
        btn = page.get_by_role(role, name=re.compile(r'download', re.I))
        if btn.count() and btn.first.is_visible():
            try:
                with page.expect_download(timeout=30000) as dl:
                    btn.first.click()
                d = dl.value
                ext = Path(d.suggested_filename or '').suffix.lower() or '.pdf'
                return Path(d.path()).read_bytes(), ext, 'download button'
            except Exception:
                break

    # 3. A printout of the screen.
    page.emulate_media(media='print')
    try:
        return page.pdf(format='Letter', print_background=True), '.pdf', 'printout'
    finally:
        page.emulate_media(media=None)


def write_file(path, body):
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + '.part')
    part.write_bytes(body)
    os.replace(part, path)


def load_manifest(folder):
    try:
        return json.loads((folder / MANIFEST_NAME).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def save_manifest(folder, manifest):
    write_file(folder / MANIFEST_NAME, json.dumps(manifest, indent=1, sort_keys=True).encode('utf-8'))


# ---- The run ---------------------------------------------------------------------------------

def open_tabs(ctx):
    try:
        return [pg for pg in ctx.pages if not pg.is_closed()]
    except Exception:
        return []


def live_url(pg):
    """The address the tab is really on, asked of the page itself. The sign-in bounces across
    three PowerDMS sites, and after that Playwright's own record of the address was seen stuck
    on the sign-in page while the window plainly showed a folder."""
    try:
        return pg.evaluate('location.href') or pg.url
    except Exception:
        return pg.url or ''


def wait_for_person(ctx, s, need_folder=True):
    """Opens the sign-in page and waits for the deputy to log in and open a folder. Returns
    the tab they left it on -- the sign-in can hand over to a new tab, so it is whichever tab
    is showing a folder, not necessarily the one it opened."""
    first = open_tabs(ctx)
    page = first[0] if first else ctx.new_page()
    page.goto(s.folder_url or s.login_url, wait_until='domcontentloaded')
    print()
    print('=' * 78)
    print(' In the NEW Edge window this just opened (it is showing the PowerDMS sign-in page,')
    print(' with no tabs or favorites of yours -- NOT your usual Edge window):')
    print('   1. Log in to PowerDMS (this script never sees your password).')
    if s.folder_url:
        print('   2. Make sure it is showing the folder you want saved.')
    else:
        print('   2. Open the folder you want saved (e.g. Documents).')
    print('   3. Come back to THIS window and press Enter.')
    print(' Leave the Edge window open the whole time -- closing it stops the script.')
    print('=' * 78)
    while True:
        input()
        tabs = open_tabs(ctx)
        if not tabs:
            raise Problem('The Edge window was closed. Run it again and leave the Edge window '
                          'open -- log in and open the folder in that window.')
        urls = [live_url(pg) for pg in tabs]
        log('Tabs the script can see: ' + ' | '.join(u[:100] for u in urls))
        folders = [pg for pg, u in zip(tabs, urls) if s.folder_link.search(u)]
        page = folders[-1] if folders else tabs[-1]
        if folders and page.url != urls[tabs.index(page)]:
            # Bring Playwright's record up to date by loading the folder the deputy is on.
            page.goto(urls[tabs.index(page)], wait_until='domcontentloaded')
            settle(page)
        if not folders and any(looks_signed_out_url(u) for u in urls):
            print('\n The script\'s Edge window is still on the PowerDMS sign-in page.')
            print(' If you logged in in your usual Edge window, the script cannot see that one --')
            print(' log in in the window the script opened (it has no tabs or favorites of yours),')
            print(' open the folder there, then press Enter here.')
            print(' (The addresses the script can see are listed just above.)')
            continue
        if need_folder and not folders:
            print(f'\n That tab is not a PowerDMS folder -- its address is {urls[-1][:90]}')
            print(' Click into a folder (the address will have /folders/ in it), then press Enter.')
            continue
        page.bring_to_front()
        return page


def run(s, again=False, p=None):
    out_dir = s.folder
    try:
        out_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        raise Problem(f'Cannot make or reach the output folder {out_dir}')
    manifest = {} if again else load_manifest(out_dir)
    ctx = launch(p, s)
    try:
        page = wait_for_person(ctx, s)
        start = live_url(page)
        if not s.folder_url:
            log(f'Starting from {start}  (put this after folder_url = in settings.ini to open it '
                'straight away next time)')
        docs, paths = walk(page, s, start)
        if not docs:
            page.goto(start, wait_until='domcontentloaded')
            settle(page)
            write_screen(page, 'folder')
            write_network()
            raise Problem(f'Found no documents in that folder -- PowerDMS lays out its list in a way '
                          f'the script does not know yet. It has written down how the screen is '
                          f'built. Send these three files from {HERE}: screen_folder.txt, '
                          f'screen_folder.png and network.txt. (screen_folder.html stays here.)')
        confirm(docs, paths)
        todo = [d for d in docs if d[0] not in manifest]
        log(f'{len(docs)} documents found; {len(docs) - len(todo)} already saved; '
            f'{len(todo)} to fetch.')
        failed = []
        for n, (did, url, name, path) in enumerate(todo, 1):
            try:
                body, ext, how = fetch_document(page, url)
                title = name or safe_name(page.title()) or f'Document {did}'
                dest = out_dir.joinpath(*path) / f'{safe_name(title)} [{did}]{ext}'
                write_file(dest, body)
                manifest[did] = {'file': str(dest.relative_to(out_dir)), 'title': title, 'url': url,
                                 'how': how, 'saved': f'{dt.datetime.now():%Y-%m-%d %H:%M}'}
                save_manifest(out_dir, manifest)
                log(f'[{n}/{len(todo)}] saved {dest.relative_to(out_dir)}  ({how})')
            except Problem:
                raise
            except Exception as e:
                failed.append((did, name, url))
                log(f'[{n}/{len(todo)}] COULD NOT SAVE {name or did}: {e.__class__.__name__}: '
                    f'{str(e).splitlines()[0] if str(e) else ""}')
            time.sleep(s.pause)       # one document at a time, at a person's pace
        log(f'Done. {len(todo) - len(failed)} saved to {out_dir}. {len(failed)} could not be saved.')
        for did, name, url in failed:
            log(f'  not saved: {name or did}  {url}')
        return 1 if failed else 0
    finally:
        ctx.close()


# Every visible link and button with the names that stay put, for fixing the link settings.
DESCRIBE_JS = r'''() => {
  const shown = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const clip = (t, n) => (t || '').replace(/\s+/g, ' ').trim().slice(0, n || 80);
  const rows = [];
  document.querySelectorAll('a, button, tr, li, [role], [onclick], [ng-click], [data-ng-click], ' +
      '[ui-sref], [routerlink], [data-id], [data-href], iframe, embed, object')
    .forEach((el) => {
      if (!shown(el) || rows.length > 2500) return;
      const f = [el.tagName.toLowerCase()];
      const add = (k, v) => { if (v) f.push(k + '=' + JSON.stringify(v)); };
      add('href', el.getAttribute('href')); add('src', el.getAttribute('src') || el.getAttribute('data'));
      add('role', el.getAttribute('role'));
      add('text', clip(el.innerText, ['tr', 'li'].includes(el.tagName.toLowerCase()) ? 120 : 80));
      add('aria', el.getAttribute('aria-label')); add('title', el.getAttribute('title'));
      add('id', el.id); add('class', clip(typeof el.className === 'string' ? el.className : '', 60));
      ['onclick', 'ng-click', 'data-ng-click', 'ui-sref', 'routerlink'].forEach(a => add(a, clip(el.getAttribute(a), 120)));
      [...el.attributes].filter(a => a.name.startsWith('data-')).slice(0, 5).forEach(a => add(a.name, clip(a.value, 60)));
      rows.push(f.join(' '));
    });
  return rows.join('\n');
}'''


def write_screen(page, name):
    """What is on the screen, for fixing the script from a distance: every link, row and button
    in the page and its frames (.txt, safe to send), a picture (.png -- look before sending), and
    the page itself (.html -- stays on this PC; it can hold sign-in details)."""
    parts = [f'{live_url(page)}\n{page.title()}\n']
    for frame in page.frames:
        parts.append(f'\n===== frame: {frame.url.split("?")[0]}  (name={frame.name!r})')
        try:
            parts.append(frame.evaluate(DESCRIBE_JS))
        except Exception as e:
            parts.append(f'(could not read: {e.__class__.__name__})')
    parts.append('\n===== every link, and whether the script ignored it as side tree / breadcrumb')
    for link in all_links(page):
        parts.append(f'{"IGNORED " if link["outside"] else "        "}{link["href"][:160]}  {link["text"][:60]!r}')
    (HERE / f'screen_{name}.txt').write_text('\n'.join(parts) + '\n', encoding='utf-8')
    (HERE / f'screen_{name}.html').write_text(page.content(), encoding='utf-8')
    page.screenshot(path=str(HERE / f'screen_{name}.png'), full_page=True)
    log(f'Wrote screen_{name}.txt / .png / .html')


def inspect(s, p):
    ctx = launch(p, s)
    try:
        page = wait_for_person(ctx, s, need_folder=False)
        settle(page)
        write_screen(page, 'folder')
        docs, folders = read_folder_when_drawn(page, s)
        log(f'With the current link settings: {len(docs)} documents, {len(folders)} folders on this screen.')
        if docs:
            page.goto(docs[0][1], wait_until='domcontentloaded')
            settle(page)
            write_screen(page, 'document')
        else:
            print('\nNo document links recognised. Open one AR in the Edge window, wait for it to '
                  'show, then press Enter here.')
            input()
            settle(page)
            write_screen(page, 'document')
        write_network()
        log('Wrote network.txt (addresses PowerDMS loaded; no passwords or contents)')
    finally:
        ctx.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description='Save a copy of every document in a PowerDMS folder.')
    ap.add_argument('--again', action='store_true', help='fetch everything, even ones already saved')
    ap.add_argument('--inspect', action='store_true', help='write down what is on the PowerDMS screens')
    a = ap.parse_args(argv)
    try:
        log(f'PowerDMS ARs version {VERSION}, running from {HERE}')
        s = Settings()
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            if a.inspect:
                inspect(s, p)
                return 0
            return run(s, again=a.again, p=p)
    except Problem as e:
        log(f'STOPPED: {e}')
        return 2
    except KeyboardInterrupt:
        log('Stopped by you. Run it again to carry on -- saved documents are not fetched twice.')
        return 2
    except Exception as e:
        if 'has been closed' in str(e):
            log('STOPPED: the Edge window was closed. Run it again and leave it open while it '
                'works -- documents already saved are not fetched twice.')
            return 2
        log(f'STOPPED: {e.__class__.__name__}: {e}')
        log(traceback.format_exc().strip().replace('\n', '\n    '))
        return 1


if __name__ == '__main__':
    sys.exit(main())
