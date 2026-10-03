"""
IMACS Roster -- prints the E5 Pod Worksheet out of IMACS V and saves it as a PDF where Post
Monitor's "Upload PDF Roster" can pick it up (Deputy APP\\Housing - Diet - Visits).

This runs on the post PC as its own program. It is NOT part of Post Monitor: the app stays
offline and only ever reads the PDF this leaves in the folder.

How it works (the same clicks a deputy makes):
  1. Finds the open IMACS V window. IMACS has to be open and signed in already.
  2. Reports -> Inmate Housing -> Pod WorkSheet (or you open that yourself: --from-dialog).
  3. Sets Facility / Building / Floor / Pod from settings.ini, checks each one took, and
     presses Print. IMACS shows the report on screen.
  4. Prints that report to "Microsoft Print to PDF", saves it on this PC first, then copies
     it to the share as Housing_YYYY-MM-DD.pdf -- written under a temporary name and renamed,
     so Post Monitor never reads half a file.

Why it is built this way -- the first version (written elsewhere) went wrong in these ways:
  * IMACS said "There is no menu", so it fell back to guessing with Alt keys and typed into
    Corrections Post Monitor in Edge instead. Here every window it touches must belong to the
    IMACS program (same process), and before any keystroke it checks the window in front is
    still IMACS. If not, it stops.
  * After Print, IMACS opens the report as a SECOND window that is also titled "IMACS V". The
    old script skipped every window called "IMACS V", so it never found the report. Here it
    remembers which IMACS window was the main one before starting; the report is the new one.
  * It filled the dropdowns by position and never checked them. Here it matches each dropdown
    to its label where it can, and reads every value back -- a wrong pod stops the run rather
    than saving the wrong roster under today's name.
  * IMACS is a Microsoft Access program: its forms and reports can open INSIDE the main
    window (class OForm / OReport under the MDIClient "Workspace") rather than as windows of
    their own. Both places are searched.
  * The Windows Print box comes in two kinds (an old one with a printer dropdown and OK, a
    newer one with a printer list and a Print button). Both are handled.

When something is not found it stops, and writes:
  imacs_roster.log   what it did; the last line says why it stopped, in plain words
  last_error.png     a picture of the screen
  last_error.txt     every box and button on the IMACS window it was working on

Usage:
  pull_roster.py                 do the whole thing (open the menu, fill, print, save)
  pull_roster.py --from-dialog   you already opened the Pod WorkSheet box; start from there
  pull_roster.py --at-signin     what the sign-in task runs: wait for IMACS to finish opening,
                                 pull the roster, then open Post Monitor in Edge
  pull_roster.py --open          open Post Monitor (what the desktop shortcut runs)
  pull_roster.py --dump          write down every IMACS window and what is on it
                                 (run it with the report on screen) -> screen_dump.txt
"""

import argparse
import configparser
import datetime as dt
import os
import re
import shutil
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG_FILE = HERE / 'settings.ini'
LOG_FILE = HERE / 'imacs_roster.log'
ERROR_SHOT = HERE / 'last_error.png'
ERROR_TEXT = HERE / 'last_error.txt'
DUMP_FILE = HERE / 'screen_dump.txt'
# Printed here on this PC first: the PDF printer's Save box is happier with a local path, and
# the share only ever sees a finished file.
LOCAL_PDF = HERE / 'printing.pdf'
LOG_KEEP_LINES = 1000

# Belt and braces on top of the same-process rule: never touch a window with these in its title.
BLOCKED_TITLE_BITS = ('post monitor', 'corrections post', 'edge', 'chrome', 'grok')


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
        cp = configparser.ConfigParser(interpolation=None)
        if not CONFIG_FILE.exists():
            raise Problem(f'settings.ini is missing -- it should be next to this script in {HERE}')
        cp.read(CONFIG_FILE, encoding='utf-8')
        get = lambda sec, key, default='': cp.get(sec, key, fallback=default).strip()
        self.window_title = get('imacs', 'window_title', 'IMACS V') or 'IMACS V'
        # The menu item is "Pod WorkSheet" -- not "Post Worksheet", which is what it was first
        # guessed to be. Kept in settings so a renamed menu is a Notepad fix.
        path = get('imacs', 'menu_path', 'Reports > Inmate Housing > Pod WorkSheet')
        self.menu_path = [p.strip() for p in path.split('>') if p.strip()]
        self.fields = [(name, get('imacs', name.lower())) for name in ('Facility', 'Building', 'Floor', 'Pod')]
        # Housing, not IMACS's own default (Inmate Name): the roster is read cell by cell.
        self.sort_by = get('imacs', 'sort_by', 'Housing') or 'Housing'
        self.folder = Path(get('output', 'folder'))
        self.prefix = get('output', 'filename_prefix', 'Housing') or 'Housing'
        self.keep_days = int(get('output', 'keep_days', '7') or 7)
        self.printer = get('output', 'printer', 'Microsoft Print to PDF') or 'Microsoft Print to PDF'
        self.pause = float(get('timing', 'pause_seconds', '1.2') or 1.2)
        self.report_wait = float(get('timing', 'report_wait_seconds', '60') or 60)
        self.wait_minutes = float(get('signin', 'wait_for_imacs_minutes', '20') or 20)
        self.settle = float(get('signin', 'settle_seconds', '15') or 15)
        # How long to keep trying when the PC is in use or locked, and how long the keyboard
        # and mouse must have been still before a click is made.
        self.retry_minutes = float(get('signin', 'retry_minutes', '30') or 30)
        self.quiet_seconds = float(get('signin', 'quiet_seconds', '8') or 8)
        self.post_monitor = get('signin', 'post_monitor')
        # localhost: Post Monitor opens at http://127.0.0.1:<port>/ (post_monitor_server.py),
        # where Edge can keep "Allow on every visit". file: opened as a file, as before.
        self.open_as = (get('signin', 'open_as', 'localhost') or 'localhost').lower()
        self.port = int(get('signin', 'port', '8765') or 8765)
        self.window = (get('signin', 'window', 'app') or 'app').lower()
        self.use_installed_app = get('signin', 'use_installed_app', 'no').lower() in ('yes', 'true', '1')
        self.close_report = get('imacs', 'close_report_when_done', 'yes').lower() in ('yes', 'true', '1')
        missing = [name for name, value in self.fields if not value]
        if missing:
            raise Problem('settings.ini has no value for ' + ', '.join(missing) + ' under [imacs]')
        if not str(self.folder).strip():
            raise Problem('settings.ini has no output folder')


# ---- Plain logic (no Windows needed -- test_pull_roster.py checks these) ---------------------

def clean(text):
    """'&Print' / 'Facility:' / ' Pod ' -> 'print' / 'facility' / 'pod'."""
    return re.sub(r'[\s:&]+', ' ', text or '').strip().lower()


def title_blocked(title):
    t = (title or '').lower()
    return any(bit in t for bit in BLOCKED_TITLE_BITS)


def area(rect):
    left, top, right, bottom = rect
    return max(0, right - left) * max(0, bottom - top)


def pick_main(windows, title):
    """The IMACS main window among top-level windows [{handle,pid,title,visible,rect,owner}].

    More than one window can carry the exact title -- the report IMACS opens is also called
    "IMACS V". The main one has no owner window; among those, the biggest.
    """
    hits = [w for w in windows
            if w['visible'] and (w['title'] or '').strip() == title and not title_blocked(w['title'])]
    if not hits:
        return None
    hits.sort(key=lambda w: (1 if w.get('owner') else 0, -area(w['rect'])))
    return hits[0]


def is_print_dialog(w):
    return w.get('cls') == '#32770' and clean(w['title']) == 'print'


def pick_report(windows, pid, known_handles, dialog_handle):
    """The report IMACS opened after Print: a visible IMACS window that was not there before.

    Only ever the same program as IMACS, never a window we already knew (so never the main
    IMACS window), never the Pod WorkSheet box and never the Windows Print box.
    """
    fresh = [w for w in windows
             if w['pid'] == pid and w['visible'] and w['handle'] not in known_handles
             and w['handle'] != dialog_handle and not is_print_dialog(w)
             and not title_blocked(w['title']) and w.get('cls') != '#32768'     # #32768 = a menu
             and area(w['rect']) >= 200 * 150]                                # not a tooltip
    fresh.sort(key=lambda w: -area(w['rect']))
    return fresh[0] if fresh else None


def match_fields_to_combos(labels, combos, wanted):
    """Pair each wanted field ('Facility', ...) with its dropdown by where its label sits.

    labels: [(text, rect)], combos: [rect] in the order IMACS lists them, wanted: [name].
    A label's dropdown is the nearest one to its right on the same line, else the nearest one
    below it. Returns [combo index per wanted name], or None if any label is missing or two
    labels land on the same dropdown -- then the caller falls back to IMACS's own order.
    """
    picks = []
    for name in wanted:
        lab = next((r for t, r in labels if clean(t) == clean(name)), None)
        if lab is None:
            return None
        l_left, l_top, l_right, l_bottom = lab
        l_mid = (l_top + l_bottom) / 2
        best = None
        for i, (c_left, c_top, c_right, c_bottom) in enumerate(combos):
            if c_top <= l_mid <= c_bottom and c_left >= l_left:        # same line, to the right
                score = (0, c_left - l_right, 0)
            elif c_top >= l_top and c_right >= l_left:                          # below
                score = (1, c_top - l_bottom, abs(c_left - l_left))
            else:
                continue
            if best is None or score < best[0]:
                best = (score, i)
        if best is None:
            return None
        picks.append(best[1])
    if len(set(picks)) != len(picks):
        return None
    return picks


def send_keys_text(text):
    """Text for send_keys, with its special characters (+ ^ % ~ ( ) { } [ ]) taken literally."""
    return re.sub(r'([+^%~(){}\[\]])', r'{\1}', text)


def missing_choice(value, items, combo_name):
    """If a dropdown's list is known and `value` is not in it, the real choices; else None.

    Access fills a dropdown's list only once the one above it is set. Until then its list
    holds just a placeholder named after the control ("cboPod"), which says nothing.
    """
    real = [i.strip() for i in items if i.strip() and clean(i) != clean(combo_name)]
    if not real or any(clean(i) == clean(value) for i in real):
        return None
    return real


def judge_readback(want, got):
    """'ok', 'empty' (nothing selected), 'wrong', or 'unknown' (IMACS gave a number, not text).

    Access dropdowns report "-1" when nothing is picked, and may report a list position or
    record number instead of the text on screen once something is -- so any other number
    cannot be judged either way (for Building "1" vs "0" could be either).
    """
    g = (got or '').strip()
    if clean(g) == clean(want):
        return 'ok'
    if g in ('', '-1'):
        return 'empty'
    if re.fullmatch(r'\d+', g):
        return 'unknown'                  # a list position or record number, not the text
    return 'wrong'


def judge_sort(states, mine):
    """'ok', 'wrong' or 'unknown' from the Sort By tick boxes' states after clicking ours.

    Access option groups keep the choice on the group, not the boxes: on the post PC Housing
    showed ticked on screen while every box told Windows 0. So all-zero means "Access does
    not say" -- only another box reading ticked is proof the click missed.
    """
    if states[mine] == 1:
        return 'ok'
    if any(st == 1 for i, st in enumerate(states) if i != mine):
        return 'wrong'
    return 'unknown'


def worth_retrying(message, now, deadline):
    """A run that stopped only because something else was in front -- somebody at the PC, or
    the screen locked -- is tried again until the deadline. Anything else is a real failure
    and retrying it would just repeat it."""
    return 'not in front' in str(message) and now < deadline


def target_path(folder, prefix, day):
    return Path(folder) / f'{prefix}_{day:%Y-%m-%d}.pdf'


def tidy(folder, prefix, keep_days, today):
    """Delete our own Housing_YYYY-MM-DD.pdf files older than keep_days. Nothing else."""
    removed = []
    cutoff = today - dt.timedelta(days=keep_days)
    for f in Path(folder).glob(f'{prefix}_*.pdf'):
        try:
            day = dt.datetime.strptime(f.stem[len(prefix) + 1:], '%Y-%m-%d').date()
        except ValueError:
            continue                      # not one of ours -- leave it alone
        if day < cutoff:
            try:
                f.unlink()
                removed.append(f.name)
            except OSError:
                pass
    return removed


# ---- Windows plumbing ------------------------------------------------------------------------

def top_windows():
    """Every top-level window as plain data. Win32 view: it has real handles and owners."""
    import win32con
    import win32gui
    from pywinauto import Desktop
    out = []
    for w in Desktop(backend='win32').windows():
        try:
            r = w.rectangle()
            out.append({
                'handle': int(w.handle), 'pid': int(w.process_id()), 'title': w.window_text() or '',
                'cls': w.class_name() or '', 'visible': bool(w.is_visible()),
                'rect': (r.left, r.top, r.right, r.bottom),
                'owner': int(win32gui.GetWindow(int(w.handle), win32con.GW_OWNER) or 0),
            })
        except Exception:
            continue
    return out


def uia(handle):
    """The UI Automation view of a window -- it sees the dropdowns, list items and toolbars."""
    from pywinauto import Desktop
    return Desktop(backend='uia').window(handle=handle).wrapper_object()


def uia_all(windows):
    out = []
    for w in windows:
        try:
            out.append(uia(w['handle']))
        except Exception:
            continue                      # closed in the meantime
    return out


def name_of(ctrl):
    try:
        return ctrl.element_info.name or ctrl.window_text() or ''
    except Exception:
        return ''


def rect_of(ctrl):
    r = ctrl.rectangle()
    return (r.left, r.top, r.right, r.bottom)


def descendants(win, **criteria):
    try:
        return list(win.descendants(**criteria))
    except Exception:
        return []


def find_control(win, name, control_type=None, contains=False):
    """First control whose name (without & or :) matches. Works on any wrapper."""
    want = clean(name)
    for c in descendants(win, **({'control_type': control_type} if control_type else {})):
        have = clean(name_of(c))
        if have == want or (contains and want in have):
            return c
    return None


class Imacs:
    """The IMACS program: its process and main window. Everything else hangs off these."""

    def __init__(self, s):
        self.s = s
        main = pick_main(top_windows(), s.window_title)
        if main is None:
            raise Problem(f'IMACS is not open -- there is no window called "{s.window_title}". '
                          'Open IMACS V and sign in, then run this again.')
        self.pid = main['pid']
        self.main_handle = main['handle']
        log(f'Found IMACS (program {self.pid}, window {self.main_handle})')

    def windows(self):
        return [w for w in top_windows() if w['pid'] == self.pid]

    def inner_windows(self):
        """Forms and reports open inside the main window (Access's MDIClient "Workspace")."""
        import win32con
        import win32gui
        out = []
        mdi = win32gui.FindWindowEx(self.main_handle, 0, 'MDIClient', None)
        child = win32gui.GetWindow(mdi, win32con.GW_CHILD) if mdi else 0
        while child:
            try:
                out.append({'handle': int(child), 'pid': self.pid, 'title': win32gui.GetWindowText(child),
                            'cls': win32gui.GetClassName(child), 'visible': bool(win32gui.IsWindowVisible(child)),
                            'rect': tuple(win32gui.GetWindowRect(child)), 'owner': 0})
            except Exception:
                pass
            child = win32gui.GetWindow(child, win32con.GW_HWNDNEXT)
        return out

    def all_windows(self):
        return self.windows() + self.inner_windows()

    def handles(self):
        return {w['handle'] for w in self.all_windows()}

    def bring_up(self, handle):
        """Put an IMACS window in front, and prove it is in front before any key or click.

        "In front" means the exact window (or the IMACS window it sits inside) -- not just any
        IMACS window: Ctrl+P meant for the report must not land on the main screen.
        """
        import win32con
        import win32gui
        import win32process
        try:
            uia(handle).set_focus()
        except Exception:
            pass
        time.sleep(0.3)
        front = win32gui.GetForegroundWindow()
        _, front_pid = win32process.GetWindowThreadProcessId(front)
        if front_pid != self.pid or win32gui.GetAncestor(handle, win32con.GA_ROOT) != front:
            raise Problem('Stopped: the IMACS window I was working on is not in front ("'
                          f'{win32gui.GetWindowText(front)}" is). Nothing was typed or clicked. '
                          'Close or move what is covering it and run again.')

    def bring_up_any(self, handle):
        """Same, for the Save box, which may belong to Windows' print helper rather than IMACS."""
        import win32gui
        try:
            uia(handle).set_focus()
        except Exception:
            pass
        time.sleep(0.3)
        front = win32gui.GetForegroundWindow()
        if front != handle:
            raise Problem('Stopped: the Save Print Output As box is not in front ("'
                          f'{win32gui.GetWindowText(front)}" is). Nothing was clicked.')

    def keys(self, handle, keys):
        from pywinauto.keyboard import send_keys
        self.bring_up(handle)
        send_keys(keys, with_spaces=True)

    def click(self, handle, ctrl):
        self.bring_up(handle)
        ctrl.click_input()


def describe(win, path, heading=''):
    """Write every box and button on a window to a text file, for fixing the next step."""
    lines = [heading] if heading else []
    try:
        lines.append(f'WINDOW  "{name_of(win)}"  class={win.element_info.class_name}  rect={rect_of(win)}')
    except Exception:
        pass
    for c in descendants(win):
        try:
            info = c.element_info
            lines.append(f'  {info.control_type:<12} "{name_of(c)}"  id={info.automation_id!r}  '
                         f'class={info.class_name!r}  rect={rect_of(c)}')
        except Exception:
            continue
    try:
        Path(path).write_text('\n'.join(lines) + '\n', encoding='utf-8')
    except OSError:
        pass


def screenshot():
    # The whole screen, not one window: capture_as_image came back empty on IMACS's windows.
    try:
        from PIL import ImageGrab
        ImageGrab.grab(all_screens=True).save(ERROR_SHOT)
    except Exception as e:
        log(f'(Could not save last_error.png: {e} -- run 1-install.bat once to fix)')


# ---- The steps -------------------------------------------------------------------------------

def open_worksheet(im):
    """Reports -> Inmate Housing -> Pod WorkSheet (settings.ini menu_path), by name only.

    No Alt-key guessing. IMACS's menus are Office command bars; UI Automation sees them as
    MenuItems, and each dropped-down level shows up under the main window.
    """
    main = uia(im.main_handle)
    im.bring_up(im.main_handle)
    for step in im.s.menu_path:
        item = None
        deadline = time.time() + 5
        while item is None and time.time() < deadline:
            # A dropped-down menu is its own little window in the IMACS program.
            others = [x for x in im.windows() if x['visible'] and x['handle'] != im.main_handle]
            for w in [main] + uia_all(others):
                item = find_control(w, step, control_type='MenuItem')
                if item:
                    break
            if item is None:
                time.sleep(0.3)
        if item is None:
            describe(main, ERROR_TEXT, f'Looking for the menu item "{step}"')
            raise Problem(f'Could not find "{step}" in the IMACS menus. Check menu_path in settings.ini, '
                          'or open the Pod WorkSheet box yourself and run 3-pull-from-open-box.bat.')
        im.click(im.main_handle, item)
        time.sleep(0.6)
    log('Opened ' + ' -> '.join(im.s.menu_path))


def find_worksheet(im, timeout=20, must=True):
    """The Pod WorkSheet box: an IMACS window with 'Worksheet' in its name and 4+ dropdowns.

    It can be its own window or sit inside the main window, so both are searched. Never the
    main IMACS window itself -- that once matched because the box's dropdowns are inside it.
    """
    deadline = time.time() + timeout
    while time.time() < deadline:
        candidates = uia_all(w for w in im.windows()
                             if w['visible'] and w['handle'] != im.main_handle and not title_blocked(w['title']))
        candidates += descendants(uia(im.main_handle), control_type='Window')
        for c in candidates:
            if 'worksheet' in clean(name_of(c)) and len(descendants(c, control_type='ComboBox')) >= 4:
                log(f'Found the "{name_of(c)}" box')
                return c
        time.sleep(0.5)
    if not must:
        return None
    describe(uia(im.main_handle), ERROR_TEXT, 'Looking for the Pod WorkSheet box')
    raise Problem('The Pod WorkSheet box did not open (or has no Facility/Building/Floor/Pod '
                  'dropdowns). Open it yourself and run 3-pull-from-open-box.bat.')


def fill_worksheet(im, box, s):
    box_handle = box.handle or im.main_handle
    # Access lists each dropdown twice: the one on screen, and a zero-size copy holding its
    # list. Only the ones on screen count for pairing with labels.
    every_combo = descendants(box, control_type='ComboBox')
    combos = [c for c in every_combo if area(rect_of(c)) > 0]

    def list_items(combo):
        # The list may hang off either copy, so look under both.
        twins = [c for c in every_combo if name_of(c) == name_of(combo)] or [combo]
        return [i for t in twins for i in descendants(t, control_type='ListItem')]

    labels = [(name_of(t), rect_of(t)) for t in descendants(box, control_type='Text')]
    wanted = [name for name, _ in s.fields]
    order = match_fields_to_combos(labels, [rect_of(c) for c in combos], wanted)
    if order is None:
        log('Could not pair dropdowns with their labels; using IMACS order')
        order = list(range(len(wanted)))
    for (name, value), idx in zip(s.fields, order):
        combo = combos[idx]
        items = [name_of(i) for i in list_items(combo)]
        offered = missing_choice(value, items, name_of(combo))
        if offered:
            describe(box, ERROR_TEXT, f'{name}: "{value}" is not one of {offered}')
            raise Problem(f'{name} has no "{value}" in IMACS. It offers: {", ".join(offered)}. '
                          f'Change {name.lower()} = in settings.ini to one of those.')
        # Typed, the way a deputy does it. Picking the item through Windows (select()) reported
        # success but Access never took it -- the box still read "-1", nothing chosen -- and
        # Building's list would not fill either, because Access only runs a dropdown's
        # after-update step on real input. Tab commits it and moves on, like by hand.
        # click() and keys() both check the box is in front first.
        im.click(box_handle, combo)
        im.keys(box_handle, '{HOME}+{END}' + send_keys_text(value) + '{TAB}')
        time.sleep(s.pause)          # Facility refills the Building list, and so on down
        got = read_combo(combo, list_items(combo))
        verdict = judge_readback(value, got)
        if verdict == 'unknown':
            log(f'(IMACS reports {name} as "{got}", not as text -- check the PDF once)')
        elif verdict != 'ok':
            describe(box, ERROR_TEXT, f'{name} should be "{value}" but reads "{got}"')
            shows = 'nothing selected' if verdict == 'empty' else f'"{got}"'
            raise Problem(f'{name} did not take: asked for "{value}", IMACS shows {shows}. '
                          'Stopped before printing the wrong roster. If IMACS has a message box '
                          'open, close it.')
    log('Set ' + ', '.join(f'{n} {v}' for n, v in s.fields))

    # IMACS's Sort By is an Access option group: two tick boxes named "Check21"/"Check23",
    # with "Inmate Name:" and "Housing:" as labels beside them. Pick by the label.
    boxes = [c for c in descendants(box, control_type='CheckBox') if area(rect_of(c)) > 0]
    pick = match_fields_to_combos(labels, [rect_of(c) for c in boxes], [s.sort_by])
    if pick is None:
        describe(box, ERROR_TEXT, f'Looking for the "{s.sort_by}" Sort By box')
        raise Problem(f'Could not find "{s.sort_by}" under Sort By. Stopped rather than print '
                      'the roster in the wrong order.')
    choice = boxes[pick[0]]
    im.click(box_handle, choice)
    time.sleep(0.3)
    states = []
    for c in boxes:
        try:
            states.append(c.get_toggle_state())
        except Exception:
            states.append(None)
    verdict = judge_sort(states, pick[0])
    if verdict == 'wrong':
        describe(box, ERROR_TEXT, f'Sort By "{s.sort_by}" did not tick (states {states})')
        raise Problem(f'Sort By "{s.sort_by}" did not tick -- another option is ticked. Stopped '
                      'rather than print the roster in the wrong order.')
    log(f'Sort by {s.sort_by}' + ('' if verdict == 'ok' else ' (clicked; Access does not report the tick)'))


def read_combo(combo, items):
    """What a dropdown shows: its selected list item, else what it reports as its value."""
    for item in items:
        try:
            if item.is_selected():
                return name_of(item)
        except Exception:
            continue
    try:
        return str(combo.selected_text() or '')
    except Exception:
        return ''


def press_print_on_worksheet(im, box):
    button = find_control(box, 'Print', control_type='Button')
    if button is None:
        describe(box, ERROR_TEXT, 'Looking for Print on the Pod WorkSheet box')
        raise Problem('No Print button on the Pod WorkSheet box.')
    # click_input, not invoke(): invoke waits for the button's work to finish, and here that
    # work opens the report window -- the script would sit there until someone closed it.
    im.click(box.handle or im.main_handle, button)
    log('Pressed Print on the Pod WorkSheet box')


def find_print_dialog(im, timeout):
    deadline = time.time() + timeout
    while time.time() < deadline:
        for w in im.windows():
            if w['visible'] and is_print_dialog(w):
                return w
        time.sleep(0.3)
    return None


def wait_for_report(im, known, box_handle, timeout):
    """After Print IMACS either shows the report, or goes straight to the Windows Print box."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        windows = im.all_windows()
        pd = next((w for w in windows if w['visible'] and is_print_dialog(w)), None)
        if pd:
            return None, pd
        rep = pick_report(windows, im.pid, known, box_handle)
        if rep:
            time.sleep(1.5)               # let it finish drawing page 1 before pressing things
            return rep, None
        time.sleep(0.5)
    return None, None


def print_report(im, report, s):
    """From the report on screen to the Windows Print box: its Print button, else Ctrl+P."""
    win = uia(report['handle'])
    log(f'Report is on screen ("{report["title"]}", window {report["handle"]})')
    attempts = []
    button = next((b for b in descendants(win, control_type='Button')
                   if clean(name_of(b)) in ('print', 'print report', 'print document')), None)
    if button is not None:
        attempts.append(('its Print button', lambda: im.click(report['handle'], button)))
    attempts.append(('Ctrl+P', lambda: im.keys(report['handle'], '^p')))
    for label, act in attempts:
        act()
        pd = find_print_dialog(im, timeout=8)
        if pd:
            log(f'Opened the Windows Print box with {label}')
            return pd
        log(f'{label} did not open the Windows Print box')
    describe(win, ERROR_TEXT, 'The report window -- how does it print?')
    raise Problem('The report is on screen but I could not open its Print box. last_error.txt '
                  'lists every button on the report window -- send it over with this log.')


def choose_printer_and_print(im, pd, s):
    win = uia(pd['handle'])
    want = clean(s.printer)
    # Newer Print box: a list of printer icons, and a Print button.
    item = next((i for i in descendants(win, control_type='ListItem') if clean(name_of(i)) == want), None)
    if item is not None:
        item.select()
        ok = item.is_selected()
    else:
        # Older Print box: a Name dropdown (control 1139), and OK.
        combos = descendants(win, control_type='ComboBox')
        combo = next((c for c in combos if c.element_info.automation_id == '1139'), combos[0] if combos else None)
        ok = False
        if combo is not None:
            try:
                combo.select(s.printer)
                ok = clean(combo.selected_text()) == want
            except Exception:
                ok = False
    if not ok:
        describe(win, ERROR_TEXT, 'The Windows Print box')
        raise Problem(f'Could not pick the printer "{s.printer}" in the Print box. Is it installed '
                      '(Settings > Printers)? Nothing was printed.')
    log(f'Printer: {s.printer}')
    time.sleep(s.pause)
    go = None
    for label in ('Print', 'OK'):
        go = next((b for b in descendants(win, control_type='Button') if clean(name_of(b)) == clean(label)), None)
        if go:
            break
    if go is None:
        describe(win, ERROR_TEXT, 'The Windows Print box')
        raise Problem('No Print/OK button on the Windows Print box.')
    im.click(pd['handle'], go)


def save_pdf(im, s):
    """Microsoft Print to PDF asks where to save. Answer with the local file, then wait for it."""
    box = None
    deadline = time.time() + 30
    while box is None and time.time() < deadline:
        for w in top_windows():
            # Any program: for a 32-bit IMACS, Windows shows this box from its print helper
            # (splwow64), not from IMACS. The title is specific enough.
            if w['visible'] and w['title'].strip() == 'Save Print Output As':
                box = w
                break
        time.sleep(0.3)
    if box is None:
        raise Problem('The "Save Print Output As" box never came up. Is the printer set to '
                      'Microsoft Print to PDF?')
    if LOCAL_PDF.exists():
        LOCAL_PDF.unlink()                # no "already exists, replace?" question to answer
    win = uia(box['handle'])
    edits = descendants(win, control_type='Edit')
    name_box = next((e for e in edits if e.element_info.automation_id == '1001'), edits[0] if edits else None)
    if name_box is None:
        describe(win, ERROR_TEXT, 'The Save Print Output As box')
        raise Problem('No file name box on the Save Print Output As box.')
    name_box.set_edit_text(str(LOCAL_PDF))
    time.sleep(0.3)
    save = next((b for b in descendants(win, control_type='Button') if clean(name_of(b)) == 'save'), None)
    if save is None:
        raise Problem('No Save button on the Save Print Output As box.')
    im.bring_up_any(box['handle'])
    save.click_input()
    log(f'Saving to {LOCAL_PDF}')
    # Done when it exists, is a PDF, and has stopped growing.
    last, deadline = -1, time.time() + 60
    while time.time() < deadline:
        if LOCAL_PDF.exists():
            size = LOCAL_PDF.stat().st_size
            if size > 1000 and size == last:
                with open(LOCAL_PDF, 'rb') as f:
                    if f.read(5) == b'%PDF-':
                        return size
            last = size
        time.sleep(1)
    raise Problem(f'The PDF never finished saving to {LOCAL_PDF}.')


def copy_to_share(s, day):
    if not s.folder.is_dir():
        raise Problem(f'Cannot reach the folder {s.folder} -- is the G: drive connected? '
                      f'The PDF is still at {LOCAL_PDF}.')
    final = target_path(s.folder, s.prefix, day)
    part = final.with_name(final.name + '.part')
    shutil.copyfile(LOCAL_PDF, part)
    os.replace(part, final)
    return final


def pull(s, from_dialog):
    day = dt.date.today()
    im = Imacs(s)
    # A box left open by a run that stopped part-way is used as it is, rather than opening a
    # second one on top of it.
    box = None if from_dialog else find_worksheet(im, timeout=1, must=False)
    if box is None and not from_dialog:
        open_worksheet(im)
    box = box or find_worksheet(im, timeout=20)
    fill_worksheet(im, box, s)
    known = im.handles()                  # everything IMACS has open before Print
    box_handle = box.handle
    press_print_on_worksheet(im, box)
    report, pd = wait_for_report(im, known, box_handle, s.report_wait)
    if report is None and pd is None:
        dump(im)
        raise Problem('Pressed Print, but no report and no Print box appeared in '
                      f'{int(s.report_wait)} seconds. screen_dump.txt lists what IMACS has open.')
    if pd is None:
        pd = print_report(im, report, s)
    choose_printer_and_print(im, pd, s)
    size = save_pdf(im, s)
    final = copy_to_share(s, day)
    log(f'Saved {final} ({size // 1024} KB)')
    for name in tidy(s.folder, s.prefix, s.keep_days, day):
        log(f'Removed old roster {name}')
    if report is not None and s.close_report:
        try:
            # Only ever the report window this run saw open -- never the main IMACS window.
            if report['handle'] != im.main_handle:
                import win32con
                import win32gui
                win32gui.PostMessage(report['handle'], win32con.WM_CLOSE, 0, 0)
        except Exception:
            pass
    return final


def dump(im=None, s=None):
    """Every IMACS window and every control on it -> screen_dump.txt."""
    im = im or Imacs(s)
    parts = []
    for w in sorted(im.all_windows(), key=lambda w: w['handle'] != im.main_handle):
        if not w['visible']:
            continue
        tmp = HERE / '_one.txt'
        tag = ' (MAIN)' if w['handle'] == im.main_handle else ''
        describe(uia(w['handle']), tmp,
                 f'==== "{w["title"]}"{tag}  window={w["handle"]}  class={w["cls"]}  owner={w["owner"]}')
        parts.append(tmp.read_text(encoding='utf-8'))
        tmp.unlink()
    DUMP_FILE.write_text('\n'.join(parts), encoding='utf-8')
    log(f'Wrote {DUMP_FILE} ({len(parts)} IMACS windows)')


# ---- At Windows sign-in ----------------------------------------------------------------------

def idle_seconds():
    """Seconds since the last key or mouse movement on this PC."""
    import ctypes

    class LASTINPUTINFO(ctypes.Structure):
        _fields_ = [('cbSize', ctypes.c_uint), ('dwTime', ctypes.c_uint)]
    info = LASTINPUTINFO()
    info.cbSize = ctypes.sizeof(info)
    ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info))
    return ((ctypes.windll.kernel32.GetTickCount() - info.dwTime) & 0xFFFFFFFF) / 1000.0


def wait_for_quiet(s, deadline):
    """Until nobody has touched the keyboard or mouse for a few seconds. The pull clicks and
    types into IMACS; doing that under someone's hands is how it lands in the wrong window."""
    said = False
    while idle_seconds() < s.quiet_seconds and time.time() < deadline:
        if not said:
            log('Somebody is using the PC -- waiting for them to stop before clicking.')
            said = True
        time.sleep(2)


def pull_with_retries(s):
    """One pull, tried again every 30 seconds for retry_minutes while the only trouble is that
    IMACS was not in front (the PC in use, or locked). A run that quit after three tries a
    minute apart left no roster for the day when the PC sat until someone came to it."""
    deadline = time.time() + s.retry_minutes * 60
    attempt = 0
    while True:
        attempt += 1
        wait_for_quiet(s, deadline)
        try:
            return pull(s, from_dialog=False)
        except Problem as e:
            log(f'FAILED (try {attempt}): {e}')
            screenshot()
            if not worth_retrying(e, time.time(), deadline):
                raise
            time.sleep(30)


def wait_for_imacs(s):
    """Until IMACS is open AND has finished loading: its Control Panel is showing inside it.

    IMACS is started by its own task at sign-in and takes a while; the main window appears
    before it is ready to take menu clicks. The Control Panel is the screen it settles on.
    """
    deadline = time.time() + s.wait_minutes * 60
    said = False
    while time.time() < deadline:
        try:
            im = Imacs(s)
            if any('control panel' in clean(w['title']) and w['visible'] for w in im.inner_windows()):
                time.sleep(s.settle)
                return
        except Problem:
            pass
        if not said:
            log('Waiting for IMACS to finish opening...')
            said = True
        time.sleep(10)
    raise Problem(f'IMACS was not open and ready within {s.wait_minutes} minutes of sign-in.')


def post_monitor_open():
    """Is Post Monitor already open in a browser window? Then leave it -- a second copy of the
    app goes into standby, and the open one picks up the new roster by itself."""
    return any(w['visible'] and 'corrections post monitor' in w['title'].lower() for w in top_windows())


def post_monitor_url(s):
    return f'http://127.0.0.1:{s.port}/{Path(s.post_monitor).name}'


def server_alive(port, current=False):
    """Is OUR server answering on the port? current=True: and is it this version (or newer)?"""
    import post_monitor_server as pms
    v = pms.running_version(port)
    return v is not None and (not current or v >= pms.SERVER_VERSION)


def ensure_server(s):
    """Start post_monitor_server.py in the background unless it is already running."""
    if server_alive(s.port, current=True):
        return True
    # Nothing running, or an older copy: start this one, which takes over from an older copy.
    import subprocess
    exe = Path(sys.executable)
    windowless = exe.with_name('pythonw.exe')
    exe = windowless if windowless.exists() else exe
    flags = getattr(subprocess, 'DETACHED_PROCESS', 0) | getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0)
    subprocess.Popen([str(exe), str(HERE / 'post_monitor_server.py')], cwd=str(HERE),
                     creationflags=flags, close_fds=True)
    for _ in range(20):
        time.sleep(0.5)
        if server_alive(s.port, current=True):
            log(f'Started the Post Monitor server on 127.0.0.1:{s.port}')
            return True
    return False


def installed_app_shortcut(s):
    """The Start menu shortcut Edge made when Post Monitor was installed as an app, if it was.

    Installed ("... > Apps > Install this site as an app"), the app has its own identity in
    Windows: the pinned taskbar button and the open window are ONE button. Opened with
    msedge --app, the window is Edge's and sits beside the pin as a second icon. So when it is
    installed, open it the way the Start menu does -- through Edge's own shortcut for it.
    """
    try:
        import win32com.client
        shell = win32com.client.Dispatch('WScript.Shell')
    except Exception:
        return None
    want = f'127.0.0.1:{s.port}'
    roots = [Path(os.environ.get('APPDATA', '')) / 'Microsoft/Windows/Start Menu/Programs']
    for root in roots:
        if not root.is_dir():
            continue
        for lnk in root.rglob('*.lnk'):
            try:
                sc = shell.CreateShortcut(str(lnk))
                args = sc.Arguments or ''
                if '--app-id=' in args and (want in args or lnk.stem.lower() == 'corrections post monitor'):
                    return lnk
            except Exception:
                continue
    return None


def tell(message):
    """A plain Windows message box -- for the sign-in task, which has no window of its own."""
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, message, 'Post Monitor', 0x40)
    except Exception:
        pass


def open_post_monitor(s):
    if not s.post_monitor:
        return
    open_now = [w for w in top_windows() if w['visible'] and 'corrections post monitor' in w['title'].lower()]
    if open_now:
        log('Post Monitor is already open; it loads the new roster by itself within a few minutes')
        try:
            uia(open_now[0]['handle']).set_focus()
        except Exception:
            pass
        return
    import post_monitor_server
    if post_monitor_server.newest_copy(s.post_monitor) is None:
        log(f'Did not open Post Monitor: {s.post_monitor} is not there. Fix post_monitor = in settings.ini')
        tell(f'Post Monitor was not opened: {s.post_monitor} could not be found. Is the G: drive connected?')
        return
    if s.open_as == 'localhost':
        if not ensure_server(s) and server_alive(s.port):
            # An old copy is still answering and would not stop. It still serves the app, so open
            # it -- slower and without the latest server fixes -- and say how to clear it.
            log('An older Post Monitor server is running. End pythonw.exe in Task Manager, then '
                'run 5-schedule.bat, to start the current one.')
        elif not server_alive(s.port):
            # Not the file instead: from the file Edge keeps different storage, so it would open
            # the app without this PC's shift in it. Better to say so than to show the wrong one.
            log(f'Did not open Post Monitor: its server would not start on port {s.port}')
            tell('Post Monitor\'s local server did not start, so it was not opened.\n\n'
                 'Double-click the Post Monitor shortcut on the desktop to try again.')
            return
        target = post_monitor_url(s)
    else:
        target = s.post_monitor
    import subprocess
    edge = next((p for p in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
                             r'C:\Program Files\Microsoft\Edge\Application\msedge.exe') if Path(p).exists()), None)
    # Edge, not whatever the default browser is: the app keeps its data in the browser it runs
    # in, so opening it in a different one would show an empty app.
    # An app window: no tabs, no address bar -- how the post PC shows it. window = tab in
    # settings.ini for an ordinary tab.
    # Off by default. Timed on the post PC: the installed app took 10 s to open, a plain
    # msedge --app window 3 s, the page itself 1 s -- the difference is Edge's installed-app
    # launcher (msedge_proxy.exe). The price is a second taskbar icon beside a pin.
    app = (installed_app_shortcut(s)
           if s.use_installed_app and s.open_as == 'localhost' and s.window == 'app' else None)
    if app:
        os.startfile(str(app))
        log(f'Opened Post Monitor (installed app: {app.name})')
        return
    if edge and s.window == 'app':
        url = target if target.startswith('http') else Path(target).as_uri()
        subprocess.Popen([edge, f'--app={url}'])
    elif edge:
        subprocess.Popen([edge, target])
    else:
        os.startfile(target)
    log(f'Opened Post Monitor ({target})')


def at_signin(s):
    """What the scheduled task runs: wait for IMACS, pull the roster, open Post Monitor.

    A run that stops because something else was in front (somebody using the PC, or the screen
    locked) waits for the PC to go quiet and tries again, for retry_minutes. Post Monitor is
    opened whether or not the pull worked -- the deputy needs the app either way, and Upload
    PDF Roster is still there.
    """
    # The server first, so the pinned Post Monitor button works while this waits for IMACS.
    if s.post_monitor and s.open_as == 'localhost':
        try:
            ensure_server(s)
        except Exception as e:
            log(f'Could not start the Post Monitor server: {e}')
    try:
        wait_for_imacs(s)
        pull_with_retries(s)
    except Problem as e:
        log(f'FAILED: {e}')
    except Exception as e:
        log(f'FAILED: {e.__class__.__name__}: {e}')
        log(traceback.format_exc().strip().replace('\n', '\n    '))
    open_post_monitor(s)


def main(argv=None):
    ap = argparse.ArgumentParser(description='Print the IMACS Pod Worksheet to a PDF for Post Monitor.')
    ap.add_argument('--from-dialog', action='store_true', help='the Pod WorkSheet box is already open')
    ap.add_argument('--dump', action='store_true', help='write down every IMACS window and control')
    ap.add_argument('--if-missing', action='store_true',
                    help='with --at-signin: do nothing if today\'s roster is already on the share '
                         '(what the unlock task runs)')
    ap.add_argument('--open', action='store_true',
                    help='open Post Monitor (starting its local server if needed) -- the desktop shortcut')
    ap.add_argument('--at-signin', action='store_true',
                    help='wait for IMACS to open, pull the roster, then open Post Monitor')
    a = ap.parse_args(argv)
    try:
        s = Settings()
        if a.dump:
            dump(s=s)
            return 0
        if a.open:
            open_post_monitor(s)
            return 0
        if a.at_signin:
            if a.if_missing and target_path(s.folder, s.prefix, dt.date.today()).exists():
                return 0
            at_signin(s)
            return 0
        pull(s, from_dialog=a.from_dialog)
        return 0
    except Problem as e:
        log(f'FAILED: {e}')
        screenshot()
        return 2
    except Exception as e:
        log(f'FAILED: {e.__class__.__name__}: {e}')
        log(traceback.format_exc().strip().replace('\n', '\n    '))
        screenshot()
        return 1


if __name__ == '__main__':
    sys.exit(main())
