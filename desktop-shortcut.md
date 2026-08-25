# Running the post monitor in its own window

A shortcut that opens `post_monitor.html` in a bare browser window instead of a tab. Takes
about two minutes, changes nothing, and can be undone by deleting it.

## What it does

- Own window: no tab strip, no address bar, no bookmarks bar.
- Own taskbar button, separate from whatever else the browser has open. It is no longer tab
  14 of 20 that somebody closes reaching for something else.
- No "restore pages?" prompt at the next launch.

## What it does not do

- It does not install anything, copy the app anywhere, or change a line of it.
- It does not stop somebody closing the window on purpose.
- It is still the same browser underneath, so the unit folder, the handoff, the round timer
  and the alarm all work exactly as they do now.

---

## 1. Find the app's real path

Do not type this from memory — get it from the file itself.

1. Find `post_monitor.html` where you normally open it.
2. Hold **Shift**, right-click it, choose **Copy as path**.

You now have something like `"G:\SHRFCORR\JAK E5\Deputy APP\post_monitor.html"` on the
clipboard, quotes included.

Turn it into a file URL:

- Replace every `\` with `/`
- Put `file:///` on the front
- Replace every space with `%20`

So this:

```
G:\SHRFCORR\JAK E5\Deputy APP\post_monitor.html
```

becomes this:

```
file:///G:/SHRFCORR/JAK%20E5/Deputy%20APP/post_monitor.html
```

## 2. Make the shortcut

Right-click the desktop → **New** → **Shortcut**. For the location, paste one of these, with
your own file URL from step 1:

**Edge**

```
"C:\Program Files (x86)\Microsoft Edge\Application\msedge.exe" --app="file:///G:/SHRFCORR/JAK%20E5/Deputy%20APP/post_monitor.html"
```

**Chrome**

```
"C:\Program Files\Google\Chrome\Application\chrome.exe" --app="file:///G:/SHRFCORR/JAK%20E5/Deputy%20APP/post_monitor.html"
```

Name it something the next deputy will recognise — **Post Monitor**, not "shortcut (2)".

If Windows says the location doesn't exist, the browser is installed somewhere else. Find it
with Start → type the browser name → right-click → **Open file location**, then Shift +
right-click the real `.exe` → **Copy as path**.

## 3. Pin it

Right-click the shortcut → **Pin to taskbar**.

To give it its own icon rather than the browser's: right-click → **Properties** →
**Change Icon**.

## 4. Optional — open it at login

Press **Win + R**, type `shell:startup`, Enter. Drop a copy of the shortcut in that folder and
it opens when the deputy logs in.

Only worth doing if `G:` is mapped by the time they log in. If the drive maps late, the window
opens on an error page — annoying, and it looks like the app is broken when it isn't.

---

## Check these once, on the post computer

The shortcut uses the same browser profile and the same `file://` location, so the linked
folder and the shift data should carry straight over. Should — check it before a shift, not
during one.

1. **The unit folder is still linked.** Post Settings shows the folder name. If it shows
   `[ FOLDER NOT LINKED ]` or asks you to RECONNECT, press RECONNECT once — that is the
   browser asking for permission again, not lost data.
2. **Your shift data is there.** Roster, log, supervisor list. If the window opens empty and
   the folder has a shift in it, the app offers you the folder copy — take it. It will not
   overwrite a good folder copy with an empty app.
3. **The handoff is still saving.** Open the unit folder in Explorer and watch
   `PostMonitor_Handoff.json`. Its modified time should move within about twenty seconds
   while the app is running.
4. **The timer keeps running when the window is not on top.** Minimise it for a couple of
   minutes, bring it back, confirm the clock did not stall.
5. **The overdue alarm still fires with the window behind something else.** This is the one
   worth being fussy about — it is the whole reason for the window.
6. **The Windows alert still appears** — the **WINDOWS ALERTS** switch in Post Settings. If it
   reads `WINDOWS ALERTS NOT AVAILABLE`, the browser refused the permission; that is a browser
   setting, not the shortcut.
7. **Printing still works.** Print one form and confirm the dialog opens.

## If something is wrong

Nothing here is one-way. Close the window, open `post_monitor.html` the way you always have,
and you are exactly where you were — same profile, same data, same folder.

Delete the shortcut and there is no trace of it.

## Why this and not an installed app

The app leans on the browser's File System Access API for the unit folder — the handoff
autosave, the post lease and the startup pickup all ride on it. A desktop shell that supplies
its own browser engine (Electron) keeps that working untouched; one that uses the system
webview (Tauri) does not have that API at all, and the handoff would have to be rebuilt on top
of something else first.

This shortcut gets the part you actually wanted — a window that is hard to lose — without
touching any of that. If it turns out a real installer is worth having later, Electron is the
route that leaves the app alone.
