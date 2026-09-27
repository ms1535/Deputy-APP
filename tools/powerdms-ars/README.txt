POWERDMS ARs -- saves a copy of every AR in PowerDMS to a folder on this PC
============================================================================

What it does
  Opens PowerDMS in its own Edge window. You log in and open the folder that holds the ARs,
  then press Enter. It goes through that folder and every folder inside it and saves each
  document to  C:\PowerDMS ARs  (change it in settings.ini), with the same folder layout:
      C:\PowerDMS ARs\Jail Operations\AR 300 Key Control [123456].pdf
  The number in [brackets] is the document's PowerDMS number.

  Run it again later and it only fetches documents it has not saved yet. Stop it any time
  (close the black window, or Ctrl+C) and it carries on from there next time.

  It reads the folder list PowerDMS shows in the middle of the screen (all pages of it), and
  finds each document's link in the folder tree on the left. Leave the Edge window alone while it
  does -- it scrolls the tree and clicks Next through the list by itself.

  It saves the file PowerDMS holds (PDF or Word) when there is one. When a document is only
  text on screen, it saves a PDF printout of it.

  This is a separate program. It is not part of Post Monitor.

Before you use it
  ARs are agency documents. Check that your agency allows keeping copies before you run it, and
  keep the copies where agency policy says they may be kept.

Where to put it
  Copy this whole folder to  C:\PowerDMSTool  on the PC. It keeps a signed-in PowerDMS browser
  profile in here (edge-profile), so keep it off shared drives.

GETTING A NEW VERSION
  The zip holds a folder called powerdms-ars. Open the zip, open that folder, select everything
  in it, and copy it into C:\PowerDMSTool -- choose "Replace the files in the destination".
  Do not extract the zip into C:\PowerDMSTool as it is: that makes C:\PowerDMSTool\powerdms-ars
  and the old copy keeps running. Leave edge-profile alone so you stay signed in.
  The first line of every run in get_ars.log says which version ran.

ONE-TIME SETUP (about 10 minutes)
  1. Install Python 3 from python.org. On the first installer screen, tick
     "Add python.exe to PATH". Keep "py launcher" ticked.
  2. Double-click 1-install.bat. It downloads Playwright (needs pypi.org reachable -- if it
     fails there, IT has to allow it). It uses the Edge already on the PC.
  3. Open settings.ini in Notepad and check the output folder. Save and close.

EACH TIME
  1. Double-click 2-save-ars.bat. A black window opens, then a NEW Edge window showing the
     PowerDMS sign-in page. This new window is the script's own -- it has none of your tabs or
     favorites. Do everything in THIS window, not your usual Edge. The script cannot see your
     usual Edge window.
  2. In that window: log in to PowerDMS the way you normally do. This script never sees or
     keeps your password. The first time, it will not remember you; after that it may.
  3. In Edge: open the folder you want saved. Everything inside it is included, folders and
     all. Open "Administrative Regulations" for just the ARs, or the top "Documents" folder
     for everything under it. ("Standards Manuals" sits outside Documents -- run it a second
     time from there if you want those too.)
  4. Click the black window and press Enter. It reads the folders first and lists what it
     found. Nothing is saved yet. Press Enter again to start saving. Leave both windows alone
     while it works. It goes one document at a time, with a pause between each.
  5. When it says Done, the last lines list anything it could not save.

  After the first run, get_ars.log shows the folder's address ("Starting from ..."). Paste that
  after  folder_url =  in settings.ini and Edge opens straight to it next time.

  To fetch everything fresh (e.g. after ARs are revised): save-all-again.bat.

IF IT FINDS NO DOCUMENTS
  It writes down how the PowerDMS screen is built, by itself, and says so. Send these three files
  from this folder:
      screen_folder.txt   every link, row and button on the screen (text only)
      screen_folder.png   a picture of the screen -- look at it before sending
      network.txt         the addresses PowerDMS loaded (no passwords, no document contents)
  Keep screen_folder.html here -- it can hold sign-in details.
  inspect.bat does the same on purpose, and also for one open document.

If it stops
  * get_ars.log in this folder -- the last lines say why, in plain words.
  * "signed you out" -- PowerDMS ended the session. Run it again and log in; it carries on.
  * "still on the sign-in page" -- you logged in in your usual Edge. Log in in the window the
    script opened instead, then press Enter again. It waits; no need to start over.
  * "the Edge window was closed" -- leave the script's Edge window open until it says Done.

Files
  get_ars.py          the program
  settings.ini        output folder, PowerDMS addresses, link settings
  1-install.bat  2-save-ars.bat  save-all-again.bat  inspect.bat
  test_get_ars.py     developer check against a stand-in site; not needed on the PC
