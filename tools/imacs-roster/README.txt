IMACS ROSTER -- prints the E5 Pod Worksheet out of IMACS V into the Housing folder as a PDF
========================================================================================

What it does
  With IMACS V open and signed in, it does the clicks a deputy does:
    Reports -> Inmate Housing -> Pod WorkSheet, Facility JK / Building 1 / Floor 2 / Pod E5,
    Print, then prints the report to "Microsoft Print to PDF"
  and saves it as
      G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits - Deputies\Housing_YYYY-MM-DD.pdf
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
  Double-click 5-schedule.bat once. It sets up two Windows tasks. "Post Monitor Server" keeps
  Post Monitor's local address answering from sign-in on, for the shortcut and taskbar button;
  if the server stops (ended in Task Manager, say), it is started again within 5 minutes.
  "127.0.0.1 refused to connect" means it isn't running: double-click 5-schedule.bat to
  start it now, then press Refresh.
  A new post_monitor_server.py takes over from the one already running by itself (from
  version 2 on). ONCE, to clear a copy from before that: Task Manager > end every pythonw.exe,
  then double-click 5-schedule.bat. imacs_roster.log says "An older Post Monitor server is
  still running" when this is needed.
  "IMACS Roster":
    1. At sign-in it waits for IMACS (started by its own task) to finish opening -- up to
       20 minutes, until IMACS shows its Control Panel.
    2. Pulls the roster into Housing - Diet - Visits - Deputies.
    3. Opens Post Monitor in Edge (at its local address, below), which loads the roster.
       If Post Monitor is already open, it leaves it be; that copy picks the roster up
       within ten minutes.
  It waits until the keyboard and mouse have been still for a few seconds before it clicks, and
  if you are using the PC (or it is locked) it keeps trying for 30 minutes (settings.ini
  retry_minutes). Post Monitor opens either way.
  "IMACS Roster (unlock)": the same pull whenever the PC is unlocked, but only if today's
  Housing_YYYY-MM-DD.pdf is not in Housing - Diet - Visits - Deputies yet. That covers a PC that sat locked
  through the sign-in run. Run 5-schedule.bat again to add it.
  Check settings.ini [signin] post_monitor = points at the Post Monitor file you normally open
  -- a different copy of the file opens without your data.
  Turn it off: Start > Task Scheduler > Task Scheduler Library > IMACS Roster > Disable.

POST MONITOR AT ITS OWN ADDRESS ON THIS PC (open_as = localhost, the default)
  Why: opened as a file off G:, Edge forgets "Allow on every visit" for the Deputy APP folder
  and asks at every sign-in. Opened at http://127.0.0.1:8765/post_monitor.html it can keep it.
  post_monitor_server.py hands Edge the post_monitor.html on G: -- the same file, the same
  build everyone else uses, read fresh on every load. It serves that one file and nothing
  else, to this PC only. Nothing goes out on the network.

  Printing the real file: opened this way, Print It after saving the floorboard, rec sheet or
  movement sheet prints the saved Excel or Word file itself -- Windows prints it the way
  right-click > Print does, on this PC's default printer, with the file's own page setup.
  The server only takes .xlsx and .docx, only from the Post Monitor page. If it can't, the app
  says why and prints its paper copy instead. Opened as a plain file, there is no server, so
  Print It prints the paper copy as before. The print copies wait in %TEMP%\PostMonitorPrint
  and are cleared after a day.

  What stays shared with everyone opening it from G:: shift handoff, the end-of-shift backups,
  completed forms, the unit sheets, visits and roster, and the one-post-at-a-time lock -- all
  of that goes through the Deputy APP folder, which is the same folder either way.

  What does not carry over by itself: Edge keeps the app's own storage per address, so the
  first time it opens at the new address it is EMPTY. Move it over once:
    1. In Post Monitor as you open it now (from G:): Backup & restore -> "Save a backup file".
       It goes to Downloads. Close that Post Monitor window.
    2. Double-click 6-make-shortcut.bat. A "Post Monitor" shortcut appears on the desktop.
    3. Double-click the shortcut. Post Monitor opens at 127.0.0.1 -- empty, that is expected.
    4. Post Settings -> LINK -> pick the Deputy APP folder on G:. When Edge asks, choose
       "Allow on every visit".
    5. Backup & restore -> "Restore from a backup" -> the file from step 1.
    6. Check the roster, rounds and log look right.
  From then on, on this PC:
    * Open Post Monitor ONLY from the desktop shortcut, never the file on G:. Two windows at
      different addresses can't see each other on the same PC (the folder lock still stops
      both running the post, but don't rely on it).
    * If you have an older Task Scheduler task that opens post_monitor.html at sign-in, turn
      it off -- the IMACS Roster task now opens Post Monitor after the roster is saved.
  To go back: set open_as = file in settings.ini, and open the file from G: as before. Your
  data at the old address is still there as you left it; bring anything newer across with a
  handoff or backup the same way.

  It opens in its own window with no tabs or address bar (window = app in settings.ini).
  The full-screen button at the top right of the app still works as before.

  SPEED: timed on the post PC, the installed app took 10 seconds to open, the plain app window
  from the 6-make-shortcut.bat shortcut 3 seconds. So the plain window is the default now
  (use_installed_app = no); the trade is a separate Edge icon beside the pin while it is open.

  ONE TASKBAR BUTTON, SLOWER (use_installed_app = yes) -- install it as an app (once). With Post Monitor open from the shortcut:
  the ... menu at the top right of its window (in an ordinary Edge tab, the ... on the toolbar)
  > Apps > Install this site as an app > Install. Right-click the installed app's taskbar button
  > Pin to taskbar, and unpin or delete the older shortcut. From then on the sign-in task opens
  the installed app, and the pin and the open window are one button. Without installing, the
  shortcut works but the open window shows as a second Edge icon beside the pin.

  The icon (the badge and "POST MONITOR") is in the icon folder here. The server links it into
  the page as it hands it out -- the file on G: is not changed. An app installed before the icon
  was added keeps Edge's icon: uninstall it (Start > right-click Post Monitor > Uninstall; your
  data stays), install it again, and pin it again.

  Timing a slow start: every open writes two lines to imacs_roster.log -- how long the server
  took, and (from a small timer the server adds to the copy it hands Edge; the file on G: is not
  changed) when Edge asked for the page, when it arrived, and when Post Monitor was ready. Time
  on the clock beyond "ready to use" is Edge itself starting up.

  Which copy it serves: post_monitor.html in Deputy APP, or the one in the Post Monitor
  Backup-Handoff Folder -- whichever has the newer build. An amber bar "There's a newer copy of
  the app in the unit folder" means a newer one is there under another name
  ("post_monitor (1).html"); rename it to post_monitor.html, then close Post Monitor and open it
  from the shortcut again.

  The yellow "The browser is asking you something" note stays until Edge's own Allow question
  is answered. If you can't see the question, press Allow on it via the icon at the left end of
  the address bar (in the app window: the ... menu at the top right, then Site permissions),
  or close Post Monitor and open it from the shortcut again, then click anywhere once.

  If Edge still asks for Allow at every sign-in at the new address, say so -- then this did
  not help and open_as = file is the simpler way.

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
  6-make-shortcut.bat      puts the "Post Monitor" shortcut (Edge, app window) on the desktop
  make_shortcut.ps1        used by 6-make-shortcut.bat
  post_monitor_server.py   serves Post Monitor at http://127.0.0.1:8765/ (this PC only)
  icon\                    Post Monitor's icon, for the installed app and the shortcut
  test_post_monitor_server.py   developer check of the server; not needed on the PC
  test_pull_roster.py      developer check of which window/dropdown it picks; not needed on the PC
