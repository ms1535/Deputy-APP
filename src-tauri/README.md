# Desktop wrapper

Puts `post_monitor.html` in its own window instead of a browser tab.

**It does not change the app.** `post_monitor.html` stays one offline file at the repo root
that you can still double-click, and nothing in here edits it. `build.rs` copies it into
`dist/` on the way past; that copy is throwaway and gitignored. Everything the webview is
missing is filled in from `src/shim.js`, which is injected before the app's own scripts run.

## Why bother

The round timer and the overdue alarm depend on the page staying open. In a browser they are
one accidental tab-close, one "restore session?" prompt, or one browser update away from
being gone, and on a locked-down jail machine you may not get to choose the browser at all.
A window with its own icon in the taskbar is harder to lose.

## Building

Windows is the target — that is where it runs.

Prerequisites on the build machine:

- Rust (<https://rustup.rs>)
- [Microsoft C++ Build Tools][msvc] with the Windows SDK
- WebView2 runtime (already present on Windows 10 1803+ and Windows 11)
- The Tauri CLI: `cargo install tauri-cli --version "^2"`

```powershell
cd src-tauri
cargo tauri dev          # run it
cargo tauri build        # installers in target/release/bundle/
```

`cargo tauri build` produces an `.msi` and an NSIS `.exe`. The NSIS one installs per-user
(`installMode: currentUser`), so it does not need an administrator on the post computer.

[msvc]: https://visualstudio.microsoft.com/visual-cpp-build-tools/

Building on Linux additionally needs `libwebkit2gtk-4.1-dev`, `librsvg2-dev`,
`libayatana-appindicator3-dev` and `build-essential`. That path is only useful for checking
that it compiles; the deputy's machine is Windows.

## What the webview does not have

Two browser APIs the app uses are absent from the Tauri webview. They are handled very
differently on purpose.

### Notifications — shimmed

The webview has no Web Notification API. `post_monitor.html` uses it for the overdue-round
alert, which AGENTS.md calls the only thing telling a lone deputy a round is late, so
`src/shim.js` maps `window.Notification` onto Tauri's notification plugin.

Two things are lost in the mapping, both harmless: `notification.close()` is a no-op, and
`tag` no longer replaces the previous alert. The app already limits itself to one
notification every five minutes, so nothing stacks up.

The in-page alarm — the beep, the red clock, the title bar — never went through this API and
is unaffected.

### Linking the unit folder — **not** shimmed, and this is the open question

The File System Access API (`showDirectoryPicker`, `createWritable`) is not available either.
That is what backs:

- linking the unit folder on the share
- the automatic backup after each round
- writing completed forms into `Completed Forms`, sheets into `Sheets/<month>`, and the
  handoff file into the backup folder

The app already detects this. `HANDOFF_SUPPORTED` is checked before every one of those paths,
and where it is false the deputy is told *"This browser can't link a folder. Use the Backup
and Restore buttons instead."* So under the wrapper, **nothing breaks and nothing goes
missing silently — but the unit folder stops being automatic and becomes a manual
Backup/Restore each shift.**

That is a real downgrade, and it is the thing to decide before anyone installs this. Three
ways out, roughly in order of effort:

1. **Leave it.** Manual backup each shift. Least work, most reliance on remembering.
2. **Rebuild those paths on Tauri's `fs` + `dialog` plugins** and shim `showDirectoryPicker`
   in `shim.js` so the app cannot tell the difference. This is the honest fix and keeps
   `post_monitor.html` untouched, but the shim has to cover directory handles, nested
   `getDirectoryHandle`, `createWritable`, and permission persistence across restarts. It is
   a real piece of work, not an afternoon.
3. **Check first whether it is even a problem.** Some WebView2 builds may expose more than
   expected. `window.__postMonitorEnv` is set at startup and reports what this particular
   webview actually has:

   ```
   {"wrapper":"tauri","notification":true,"notificationIsShim":true,
    "fileSystemAccess":false,"clipboard":true,"indexedDB":true,"print":true}
   ```

   Run it once on the post computer and read that before committing to (1) or (2).

## Don't tighten the CSP without reading this

`app.security.csp` in `tauri.conf.json` allows `blob:` under `script-src`, `worker-src` and
`child-src`. That is not slack — the tick watchdog in `startTickWatchdog` (search
`post_monitor.html` for it; line numbers move) is an inline Worker built from a Blob, because a
plain `new Worker('worker.js')` cannot load a sibling file from a `file://` page. It is what
drives a tick by hand when the browser throttles the timer, which is to say it is part of the
overdue alarm.

A CSP without `blob:` blocks it. The app catches that and carries on — *"if the worker cannot
be created at all the app is exactly where it was"* — so nothing appears wrong, the timer just
quietly loses its backstop. Check `startTickWatchdog` still runs before changing that line.

`'unsafe-eval'` is there for the bundled PDF library, and `'unsafe-inline'` because the whole
app is one inline script by design.

## One more thing worth knowing before installing

The wrapper's webview is a **different origin** from the browser. `localStorage` is
per-origin, so an installed wrapper starts empty — it will not see the shift data, saved
supervisors, diets, or linked folder that the browser copy has.

Move it across with the app's own Backup button in the browser, then Restore inside the
wrapper. Do that before a shift, not during one.
