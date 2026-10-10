VIAPATH VISITS -- pulls the Visitation Activity Report into the Visits folder by itself
========================================================================================

What it does
  Every day at 07:30, and when you sign in to Windows, it opens ViaPath in its own hidden Edge
  window, exports today's Visitation Activity Report as a PDF, and saves it as
      G:\SHRFCORR\JAK E5\Deputy APP\Housing - Diet - Visits - Deputies\Visits_YYYY-MM-DD.pdf
  Post Monitor loads today's visits from there on its own (it looks when it opens and once an
  hour). Keeps a week of reports and deletes only its own older ones.

  This is a separate program on the PC. Post Monitor itself still never goes online.

Where to put it
  Copy this whole folder to  C:\ViaPathVisits  on the post PC -- on the PC, NOT the G: drive.
  It keeps a signed-in ViaPath browser profile in here, and that should not sit on a share
  where other people can copy it.

ONE-TIME SETUP (about 15 minutes)
  1. Install Python 3 from python.org. On the first installer screen, tick
     "Add python.exe to PATH". Keep "py launcher" ticked.
  2. Double-click 1-install.bat. It downloads Playwright and keyring (needs pypi.org
     reachable -- if it fails there, IT has to allow it). It uses the Edge already on the PC.
  3. Open settings.ini in Notepad:
       report_url = the address of the ViaPath report page. Open your Visits bookmark,
                    click the address bar, copy, paste it here.
       username   = your ViaPath username.
     Save and close.
  4. Double-click 3-save-password.bat and type your ViaPath password (twice). It goes in
     Windows Credential Manager, readable only by your Windows login. Never in a file.
  5. Double-click 2-record.bat. An Edge window and a "Playwright Inspector" window open.
       a. Log in to ViaPath in that Edge window if it asks.
       b. In the Inspector, press Record.
       c. In Edge: open the Visitation Activity Report, set the date to today, export PDF.
       d. Press Record again to stop. Copy everything in the Inspector, paste it into
          Notepad, save it, and send it over. It gets turned into viapath_steps.py.
     (Until viapath_steps.py is finished, runs stop with "steps have not been recorded".)
  6. Put the finished viapath_steps.py in this folder, then double-click run-now.bat and
     watch it work. The last lines tell you where it saved.
  7. Double-click 4-schedule.bat. It sets up the Windows task "ViaPath Visits":
     07:30 daily and at sign-in, catching up if the PC was off at 07:30.

If it stops working
  * Open get_visits.log in this folder -- the last line says why, in plain words.
  * last_error.png is a picture of the screen it got stuck on; last_error.txt lists every
    box and button on that screen.
  * Changed your ViaPath password?   Run 3-save-password.bat again.
  * ViaPath changed its screens?      Record again with 2-record.bat.
  * Want to watch a run?               run-now.bat.
  * Turn it off: Start > Task Scheduler > Task Scheduler Library > ViaPath Visits > Disable.

Files
  get_visits.py        the program
  viapath_steps.py     the ViaPath clicks (login + report export), from the recording
  settings.ini         report address, username, folder
  1-install.bat  2-record.bat  3-save-password.bat  4-schedule.bat  run-now.bat
  inspect.bat          signs in, opens the report screens, and writes down every box and
                       button on them (screen_*.txt/.png) -- for fixing the steps
  schedule.ps1         used by 4-schedule.bat
  test_get_visits.py   developer check against a stand-in site; not needed on the PC
