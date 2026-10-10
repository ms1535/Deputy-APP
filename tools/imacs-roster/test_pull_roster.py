"""
Checks the parts of pull_roster.py that decide WHICH window and WHICH dropdown to touch. Those
are the parts that went wrong before (typing into Post Monitor; skipping the report because it
is also titled "IMACS V"), and they run without Windows, so they are checked here.

The clicking itself needs IMACS on the post PC and is proven there with 2-pull-now.bat.

Run:  python3 test_pull_roster.py
"""

import datetime as dt
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pull_roster as pr  # noqa: E402

failures = []


def check(name, got, want):
    if got != want:
        failures.append(f'{name}: got {got!r}, want {want!r}')


def win(handle, title, pid=100, cls='ThunderRT6FormDC', visible=True, rect=(0, 0, 1200, 800), owner=0):
    return {'handle': handle, 'pid': pid, 'title': title, 'cls': cls, 'visible': visible,
            'rect': rect, 'owner': owner}


# ---- pick_main -------------------------------------------------------------------------------

edge = win(1, 'Corrections Post Monitor - Profile 1 - Microsoft Edge', pid=900, cls='Chrome_WidgetWin_1')
main = win(10, 'IMACS V')
report = win(20, 'IMACS V', rect=(50, 50, 1000, 700), owner=10)      # the report, same title
check('main: ignores Edge, takes IMACS', pr.pick_main([edge, main], 'IMACS V')['handle'], 10)
check('main: unowned window wins over the same-titled report',
      pr.pick_main([report, main], 'IMACS V')['handle'], 10)
check('main: exact title only', pr.pick_main([win(11, 'IMACS V - Reports')], 'IMACS V'), None)
check('main: hidden does not count', pr.pick_main([win(12, 'IMACS V', visible=False)], 'IMACS V'), None)
check('main: nothing open', pr.pick_main([edge], 'IMACS V'), None)

# ---- pick_report -----------------------------------------------------------------------------

box = win(30, 'Pod Worksheet', rect=(100, 100, 500, 400), owner=10)
known = {10, 30}
print_box = win(40, 'Print', cls='#32770', rect=(200, 200, 700, 600), owner=20)
menu = win(41, '', cls='#32768', rect=(0, 0, 300, 400))
tooltip = win(42, '', cls='tooltips_class32', rect=(0, 0, 120, 20))
other_program = win(50, 'Untitled - Notepad', pid=777)
check('report: the new window titled "IMACS V" (the bug that stopped the old script)',
      pr.pick_report([main, box, report], 100, known, 30)['handle'], 20)
check('report: never the main window or the box', pr.pick_report([main, box], 100, known, 30), None)
check('report: not the Windows Print box', pr.pick_report([main, print_box], 100, known, 30), None)
check('report: not a menu or tooltip', pr.pick_report([menu, tooltip], 100, known, 30), None)
check('report: never another program', pr.pick_report([other_program, edge], 100, known, 30), None)
check('report: never Post Monitor even in-process',
      pr.pick_report([win(60, 'Corrections Post Monitor')], 100, known, 30), None)
check('report: box that was not known before is still skipped',
      pr.pick_report([box], 100, {10}, 30), None)

# IMACS is an Access program: the report can open INSIDE the main window, next to the
# Control Panel form that was already there.
panel = win(70, 'Incarceration Management and Cost Recovery System Control Panel', cls='OFormNoClose')
inner_report = win(71, 'Pod WorkSheet', cls='OReport', rect=(46, 92, 1073, 953))
check('report: an Access report inside the main window',
      pr.pick_report([main, panel, box, inner_report], 100, {10, 30, 70}, 30)['handle'], 71)
check('report: the Control Panel that was already open is not it',
      pr.pick_report([main, panel], 100, {10, 30, 70}, 30), None)

# ---- is_print_dialog -------------------------------------------------------------------------

check('print box: #32770 "Print"', pr.is_print_dialog(print_box), True)
check('print box: a report window called Print is not it', pr.is_print_dialog(win(1, 'Print')), False)

# ---- match_fields_to_combos ------------------------------------------------------------------

wanted = ['Facility', 'Building', 'Floor', 'Pod']
# Labels to the left of their dropdowns, one per line -- but IMACS lists the dropdowns in a
# different order than they appear. Pairing by position fixes that.
labels = [('Facility:', (10, 10, 70, 30)), ('Building:', (10, 50, 70, 70)),
          ('Floor:', (10, 90, 70, 110)), ('Pod:', (10, 130, 70, 150)), ('Sort by', (10, 170, 70, 190))]
combos = [(80, 128, 200, 152), (80, 8, 200, 32), (80, 88, 200, 112), (80, 48, 200, 72)]
check('combos: paired by label, not list order', pr.match_fields_to_combos(labels, combos, wanted), [1, 3, 2, 0])

# Labels above their dropdowns, in a 2x2 grid.
labels2 = [('Facility', (10, 10, 70, 25)), ('Building', (220, 10, 290, 25)),
           ('Floor', (10, 60, 70, 75)), ('Pod', (220, 60, 290, 75))]
combos2 = [(10, 30, 200, 50), (220, 30, 410, 50), (10, 80, 200, 100), (220, 80, 410, 100)]
check('combos: labels above, 2x2 grid', pr.match_fields_to_combos(labels2, combos2, wanted), [0, 1, 2, 3])

check('combos: 2x2 grid listed backwards',
      pr.match_fields_to_combos(labels2, combos2[::-1], wanted), [3, 2, 1, 0])
check('combos: a missing label -> fall back', pr.match_fields_to_combos(labels[:3], combos, wanted), None)

# ---- dropdown choices and read-back (from the real Pod Worksheet box) -----------------------

check('choices: JAK is not offered -> say what is', pr.missing_choice('JAK', ['CC', 'JK', 'MJ'], 'cboFacility'),
      ['CC', 'JK', 'MJ'])
check('choices: JK is offered', pr.missing_choice('JK', ['CC', 'JK', 'MJ'], 'cboFacility'), None)
check('choices: list not filled yet (placeholder only) -> cannot tell, go on',
      pr.missing_choice('E5', ['cboPod'], 'cboPod'), None)
check('choices: no list at all', pr.missing_choice('2', [], 'cboJailFloor'), None)
check('readback: same text', pr.judge_readback('JK', 'JK'), 'ok')
check('readback: -1 means nothing picked', pr.judge_readback('JK', '-1'), 'empty')
check('readback: blank', pr.judge_readback('E5', ''), 'empty')
check('readback: other text is wrong', pr.judge_readback('E5', 'E4'), 'wrong')
check('readback: record number for a text value cannot be checked', pr.judge_readback('E5', '37'), 'unknown')
check('readback: a number for a number cannot be judged (may be a list position)',
      pr.judge_readback('1', '0'), 'unknown')
check('send_keys: plain', pr.send_keys_text('E5'), 'E5')
check('send_keys: specials are literal', pr.send_keys_text('A+B(1)'), 'A{+}B{(}1{)}')

# Sort By: tick boxes named Check21/Check23, found by the label beside them.
sort_labels = [('Inmate Name:', (423, 462, 522, 478)), ('Housing:', (423, 481, 522, 497)),
               ('Sort By:', (423, 441, 490, 457))]
ticks = [(529, 461, 550, 478), (529, 479, 551, 495)]
check('sort: Housing -> Check23', pr.match_fields_to_combos(sort_labels, ticks, ['Housing']), [1])
check('sort: Inmate Name -> Check21', pr.match_fields_to_combos(sort_labels, ticks, ['Inmate Name']), [0])

check('sort tick: ours reads ticked', pr.judge_sort([0, 1], 1), 'ok')
check('sort tick: the other one reads ticked -> missed', pr.judge_sort([1, 0], 1), 'wrong')
check('sort tick: all read 0 (what Access did on the post PC, ticked on screen) -> go on',
      pr.judge_sort([0, 0], 1), 'unknown')
check('sort tick: cannot read at all', pr.judge_sort([None, None], 1), 'unknown')

# The real box: labels left of dropdowns, Facility has a colon, the others don't.
real_labels = [('Facility:', (424, 341, 491, 357)), ('Building', (424, 360, 491, 376)),
               ('Floor', (424, 379, 491, 395)), ('Pod', (424, 398, 491, 414))]
real_combos = [(526, 341, 680, 357), (526, 360, 680, 376), (526, 379, 680, 395), (526, 398, 680, 414)]
check('combos: the real Pod Worksheet box', pr.match_fields_to_combos(real_labels, real_combos, wanted), [0, 1, 2, 3])

# ---- clean / blocked -------------------------------------------------------------------------

check('clean: & and colon', pr.clean('&Print:'), 'print')
check('blocked: Post Monitor', pr.title_blocked('Corrections Post Monitor'), True)
check('blocked: IMACS', pr.title_blocked('IMACS V'), False)

# ---- target_path / tidy ----------------------------------------------------------------------

day = dt.date(2026, 9, 27)
check('path', pr.target_path('X', 'Housing', day).name, 'Housing_2026-09-27.pdf')
# A PC that sat until somebody came to it: only "not in front" is worth another try, and only
# until the deadline.
check('retry: not in front, time left', pr.worth_retrying('Stopped: the IMACS window is not in front', 100, 200), True)
check('retry: not in front, out of time', pr.worth_retrying('Stopped: the IMACS window is not in front', 200, 200), False)
check('retry: a real failure is not retried', pr.worth_retrying('Pressed Print, but no report appeared', 100, 200), False)
with tempfile.TemporaryDirectory() as d:
    d = Path(d)
    for name in ('Housing_2026-09-10.pdf', 'Housing_2026-09-20.pdf', 'Housing_2026-09-27.pdf',
                 'Housing_notes.pdf', 'Visits_2026-09-01.pdf', 'Housing_2026-09-01.txt'):
        (d / name).write_bytes(b'x')
    removed = pr.tidy(d, 'Housing', 7, day)
    check('tidy: only our own old PDFs', sorted(removed), ['Housing_2026-09-10.pdf'])
    check('tidy: everything else stays', sorted(p.name for p in d.iterdir()),
          ['Housing_2026-09-01.txt', 'Housing_2026-09-20.pdf', 'Housing_2026-09-27.pdf',
           'Housing_notes.pdf', 'Visits_2026-09-01.pdf'])

# ---- settings.ini as shipped -----------------------------------------------------------------

s = pr.Settings()
check('settings: fields', s.fields, [('Facility', 'JK'), ('Building', '1'), ('Floor', '2'), ('Pod', 'E5')])
check('settings: sort by Housing', s.sort_by, 'Housing')
check('settings: opens at the local address, in an app window', (s.open_as, s.port, s.window), ('localhost', 8765, 'app'))
check('settings: the plain app window, not the slow installed app', s.use_installed_app, False)
check('settings: menu path', s.menu_path, ['Reports', 'Inmate Housing', 'Pod WorkSheet'])
check('settings: folder', str(s.folder).replace('/', '\\'), r'G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits - Deputies')

if failures:
    print('FAILED:\n  ' + '\n  '.join(failures))
    sys.exit(1)
print('All pull_roster checks passed.')
