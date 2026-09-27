IMACS ROSTER -- prints the E5 Pod Worksheet out of IMACS V into the Housing folder as a PDF
========================================================================================

What it does
  With IMACS V open and signed in, it does the clicks a deputy does:
    Reports -> Inmate Housing -> Pod WorkSheet, Facility JK / Building 1 / Floor 2 / Pod E5,
    Print, then prints the report to "Microsoft Print to PDF"
  and saves it as
      G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits\Housing_YYYY-MM-DD.pdf
  Post Monitor loads that file into the roster by itself: when it opens, or within ten
  minutes if it is already open. Once per file -- it won't put the morning's roster back over
  changes made since. On a PC without this program there is no such file and Post Monitor
  works exactly as before (Upload PDF Roster).
  Keeps a week of rosters and deletes only its own older ones.

  This is a separate program on the PC. Post Monitor itself still never goes online.

  It moves the real mouse and presses real keys in IMACS. Hands off the mouse and keyboard
  while it runs (about 30 seconds).

Safety -- what it will and will not touch
  * Only windows that belong to the IMACS program. Never Edge, never Post Monitor.
  * Before every click or key it checks that the exact IMACS window it means is in front.
    If anything else is in front, it stops without typing.
  * It reads each dropdown back after setting it. If IMACS shows a different pod than asked,
    it stops rather than saving the wrong roster under today's name.

Where to put it
  Copy this whole folder to  C:\IMACSRoster  on the post PC (not the G: drive).

ONE-TIME SETUP
  1. Python 3 from python.org, with "Add python.exe to PATH" ticked. (Already done if the
     ViaPath Visits tool is set up.)
  2. Double-click 1-install.bat. It downloads pywinauto and pillow.
  3. Check settings.ini in Notepad. The E5 values are already filled in.

FIRST RUN -- watch it
  1. Open IMACS V and sign in. Leave it on its main screen.
  2. Double-click 2-pull-now.bat. Take your hand off the mouse.
  3. The last lines tell you where it saved, or why it stopped.

  If it says "No module named 'PIL'": run 1-install.bat once -- it adds the screenshot part.

  If it says it could not find something in the menus:
     Open Reports -> Inmate Housing -> Pod WorkSheet yourself, then double-click
     3-pull-from-open-box.bat. It fills the box and does the rest.

  If it stops at the report ("could not open its Print box"):
     Leave the report on screen, double-click 4-write-down-screens.bat, and send over
     screen_dump.txt, last_error.txt and imacs_roster.log.

AT SIGN-IN -- after a hand run has worked
  Double-click 5-schedule.bat once. It sets up the Windows task "IMACS Roster":
    1. At sign-in it waits for IMACS (started by its own task) to finish opening -- up to
       20 minutes, until IMACS shows its Control Panel.
    2. Pulls the roster into Housing - Diet - Visits.
    3. Opens Post Monitor in Edge, which loads the roster. If Post Monitor is already open,
       it leaves it be; that copy picks the roster up within ten minutes.
  Keep off the mouse for the first couple of minutes after signing in while it clicks through
  IMACS. If you grab it, the run stops safely and tries again a minute later (three tries).
  Post Monitor opens either way.
  Check settings.ini [signin] post_monitor = points at the Post Monitor file you normally open
  -- a different copy of the file opens without your data.
  Turn it off: Start > Task Scheduler > Task Scheduler Library > IMACS Roster > Disable.

If it stops working
  * imacs_roster.log -- the last line says why, in plain words.
  * last_error.png   -- a picture of the screen when it stopped.
  * last_error.txt   -- every box and button on the IMACS window it was working on.

Files
  pull_roster.py           the program
  settings.ini             facility/building/floor/pod, output folder, printer
  1-install.bat  2-pull-now.bat  3-pull-from-open-box.bat  4-write-down-screens.bat
  5-schedule.bat           sets up the sign-in task
  schedule.ps1             used by 5-schedule.bat
  test_pull_roster.py      developer check of which window/dropdown it picks; not needed on the PC
