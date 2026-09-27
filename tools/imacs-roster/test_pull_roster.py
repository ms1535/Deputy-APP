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

# ---- clean / blocked -------------------------------------------------------------------------

check('clean: & and colon', pr.clean('&Print:'), 'print')
check('blocked: Post Monitor', pr.title_blocked('Corrections Post Monitor'), True)
check('blocked: IMACS', pr.title_blocked('IMACS V'), False)

# ---- target_path / tidy ----------------------------------------------------------------------

day = dt.date(2026, 9, 27)
check('path', pr.target_path('X', 'Housing', day).name, 'Housing_2026-09-27.pdf')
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
check('settings: fields', s.fields, [('Facility', 'JAK'), ('Building', '1'), ('Floor', '2'), ('Pod', 'E5')])
check('settings: menu path', s.menu_path, ['Reports', 'Inmate Housing', 'Pod WorkSheet'])
check('settings: folder', str(s.folder).replace('/', '\\'), r'G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits')

if failures:
    print('FAILED:\n  ' + '\n  '.join(failures))
    sys.exit(1)
print('All pull_roster checks passed.')
