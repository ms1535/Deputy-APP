// Runs before any of post_monitor.html's own scripts, injected by the wrapper.
//
// The point of it is that post_monitor.html is not edited to run in a desktop window. It
// stays one file that works in a browser with the network unplugged; anything the webview
// is missing gets filled in from out here.
//
// There is one thing worth filling in, and one worth being loud about:
//
//   Notification  -- the webview has no Web Notification API. The overdue alarm is the only
//                    thing telling a lone deputy a round is late, so it is mapped onto
//                    Tauri's notification plugin below.
//   showDirectoryPicker -- the File System Access API is also absent. It is NOT shimmed
//                    here: the app already detects it (HANDOFF_SUPPORTED) and falls back to
//                    the Backup and Restore buttons, so the failure is visible and safe
//                    rather than silent. Linking the unit folder is the piece that would
//                    have to be rebuilt on Tauri's fs plugin to get it back.
(function () {
  'use strict';

  function tauri(ns) {
    var t = window.__TAURI__;
    return t && t[ns] ? t[ns] : null;
  }

  // ---------------------------------------------------------------- notifications
  if (typeof window.Notification !== 'function') {
    var permission = 'default';

    var Shim = function (title, opts) {
      opts = opts || {};
      this.title = title;
      this.body = opts.body || '';
      this.tag = opts.tag || '';
      this.onclick = null;
      var api = tauri('notification');
      if (api && permission === 'granted') {
        try {
          api.sendNotification({ title: String(title), body: String(this.body) });
        } catch (e) {
          // Never let a notification stop a shift. The in-page beep and the red
          // clock are the alarm that matters; this is the one that reaches the
          // taskbar when the window is behind something else.
        }
      }
    };

    // The plugin sends and forgets. There is no handle to close and `tag` cannot
    // replace a previous alert, so these are no-ops. The app already rate-limits
    // itself to one notification every five minutes, so nothing stacks up.
    Shim.prototype.close = function () {};
    Shim.prototype.addEventListener = function () {};
    Shim.prototype.removeEventListener = function () {};

    Object.defineProperty(Shim, 'permission', {
      get: function () { return permission; },
    });

    Shim.requestPermission = function () {
      var api = tauri('notification');
      if (!api) {
        permission = 'denied';
        return Promise.resolve(permission);
      }
      return Promise.resolve()
        .then(function () { return api.isPermissionGranted(); })
        .then(function (granted) { return granted ? 'granted' : api.requestPermission(); })
        .then(function (res) {
          permission = (res === 'granted' || res === true) ? 'granted' : 'denied';
          return permission;
        })
        .catch(function () { permission = 'denied'; return permission; });
    };

    window.Notification = Shim;

    // Settle the permission early. post_monitor.html reads Notification.permission
    // synchronously when it draws the alerts switch, and a 'default' there turns the
    // switch off and tells the deputy Windows refused -- which would be a lie.
    Shim.requestPermission();
  }

  // ---------------------------------------------------------------- what this webview can do
  // Somewhere to look on the jail machine itself, rather than guessing from here which
  // APIs a given WebView2 build actually ships. Read it in the console, or from the
  // wrapper's own diagnostics later.
  window.__postMonitorEnv = {
    wrapper: 'tauri',
    notification: typeof window.Notification === 'function',
    notificationIsShim: typeof window.Notification === 'function'
      && window.Notification.toString().indexOf('native code') === -1,
    fileSystemAccess: typeof window.showDirectoryPicker === 'function',
    clipboard: !!(navigator.clipboard && navigator.clipboard.writeText),
    indexedDB: typeof indexedDB !== 'undefined',
    print: typeof window.print === 'function',
  };
  try {
    console.info('[post-monitor wrapper]', JSON.stringify(window.__postMonitorEnv));
  } catch (e) { /* a console that will not take an object is not worth failing over */ }
})();
