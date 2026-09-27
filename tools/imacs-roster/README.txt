IMACS ROSTER -- prints the E5 Pod Worksheet out of IMACS V into the Housing folder as a PDF
========================================================================================

What it does
  With IMACS V open and signed in, it does the clicks a deputy does:
    Reports -> Inmate Housing -> Pod WorkSheet, Facility JAK / Building 1 / Floor 2 / Pod E5,
    Print, then prints the report to "Microsoft Print to PDF"
  and saves it as
      G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits\Housing_YYYY-MM-DD.pdf
  Load it in Post Monitor with Universal Inmate Roster -> Upload PDF Roster.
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

  Do not put this on a schedule until a hand run has worked.

If it stops working
  * imacs_roster.log -- the last line says why, in plain words.
  * last_error.png   -- a picture of the screen when it stopped.
  * last_error.txt   -- every box and button on the IMACS window it was working on.

Files
  pull_roster.py           the program
  settings.ini             facility/building/floor/pod, output folder, printer
  1-install.bat  2-pull-now.bat  3-pull-from-open-box.bat  4-write-down-screens.bat
  test_pull_roster.py      developer check of which window/dropdown it picks; not needed on the PC
