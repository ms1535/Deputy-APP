'use strict';
// A design review asked for "one glanceable line" under the timer -- unit, rounds owed, who is
// off the floor, what is still to do, whether the folder is getting any of it. The data all
// existed; it was spread across four panels, so answering "where are we" meant opening all of
// them and adding up.
//
// The two rules that make a strip like this worth having, and that a later change would quietly
// undo:
//
//   it stays grey when everything is ordinary -- a line that is always lit is not read;
//   it says nothing at all rather than saying nought of something.
//
// And what is deliberately NOT on it: dead phones and open work orders. Both run for days, both
// already carry a count on their own header, and both are named in the handoff list. This strip
// is about the next hour.

const { withApp } = require('../lib');

const SET = (o) => {
  document.getElementById('postInput').value = o.unit || '';
  currentRoster = Array.from({ length: o.roster || 0 },
    (_, i) => ({ id: String(i), cell: (i + 1) + 'A', name: 'NAME, A' + i, tags: [] }));
  activeEscorts = (o.away || []).map((n, i) => ({
    name: 'NAME, A' + i, cell: (i + 1) + 'A', destination: 'Court', startTime: Date.now() - 60000 }));
  activeRec = Array.from({ length: o.rec || 0 },
    (_, i) => ({ name: 'REC, R' + i, cell: 'R' + i, startTime: Date.now() - 60000 }));
  asks = (o.asks || []).map((mins, i) => ({ id: i, cell: '1A', what: 'a thing', atMs: Date.now() - mins * 60000 }));
  viapathIssues = o.phones ? [{ id: 1, cell: '9A', place: '', item: 'PHONE', fault: 'dead', atMs: Date.now(), ticket: '' }] : [];
  archibusJobs = o.wo ? [{ id: 1, wo: 'WO-1', what: 'dryer', cell: '', place: 'LAUNDRY', atMs: Date.now(), note: '' }] : [];
  handoffDirHandle = o.folder === false ? null : { name: 'Deputy APP' };
  handoffNeedsReallow = !!o.locked;
  leaseUnwritable = !!o.unwritable;
  postRole = o.role || 'holder';
  if (o.endsInMins != null) {
    const end = new Date(Date.now() + o.endsInMins * 60000);
    const start = new Date(end.getTime() - 8 * 3600000);
    document.getElementById('shiftStartInput').value =
      String(start.getHours()).padStart(2, '0') + ':' + String(start.getMinutes()).padStart(2, '0');
    document.getElementById('shiftEndInput').value =
      String(end.getHours()).padStart(2, '0') + ':' + String(end.getMinutes()).padStart(2, '0');
    intervalMinutes = 52;
    isOnRound = false;
    lastRoundCompleteTime = new Date(Date.now() - 10 * 60000);
    deadline = lastRoundCompleteTime.getTime() + 52 * 60000;
    heldOverShiftMs = null;
  }
  renderPostStrip();
};

const strip = (page, opts) => page.evaluate((o) => {
  eval('(' + o.fn + ')')(o.opts);
  const el = document.getElementById('postStrip');
  return {
    text: el.textContent.replace(/\s+/g, ' ').trim(),
    parts: Array.from(el.querySelectorAll('.ps')).map((s) => ({
      t: s.textContent.trim(),
      cls: s.className.replace('ps', '').trim(),
    })).filter((p) => p.t !== '·'),
  };
}, { fn: SET.toString(), opts });

exports.name = 'the one line under the clock';

exports.run = async (base, t) => {
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page, pageErrors) => {
    // ---- An ordinary post, nothing wrong -----------------------------------------------------
    const calm = await strip(page, { unit: 'E5', roster: 29, endsInMins: 120 });
    t.soft(/^E5/.test(calm.text), 'the unit leads, because two posts look identical otherwise', calm.text);
    t.soft(/rounds left/.test(calm.text), 'with the rounds still owed', calm.text);
    t.soft(/share ✓/.test(calm.text), 'and whether the folder is getting this shift', calm.text);

    // The whole point of the muted default -- and this check used to count only warn and bad,
    // which is how a permanently-green "share ✓" got past the rule it was breaking. A loophole
    // in a spec is worse than no spec: it reads as enforcement.
    const lit = calm.parts.filter((p) => p.cls !== '' && p.cls !== 'unit');
    t.eq(lit.length, 0,
      `NOTHING is coloured on a quiet post, green included -- got ${JSON.stringify(lit)}`);
    const share = calm.parts.find((p) => /share/.test(p.t));
    t.soft(share && share.cls === '',
      'a working share is grey: it is true on every healthy shift, so it is never news',
      JSON.stringify(share));

    // Saying "0 off unit · 0 at rec · 0 requests" is how a line stops being read.
    t.soft(!/\b0 /.test(calm.text), 'and nothing on it counts to nought', calm.text);
    t.soft(!/off unit|at rec|request/.test(calm.text),
      'the quiet things are simply absent rather than reported as empty', calm.text);

    // ---- Things happening ---------------------------------------------------------------------
    const busy = await strip(page, {
      unit: 'E5', roster: 29, endsInMins: 120, away: ['one'], rec: 3, asks: [51, 4] });
    t.soft(/1 off unit/.test(busy.text), 'somebody off the floor is named', busy.text);
    t.soft(/3 at rec/.test(busy.text), 'and rec is counted separately -- they are different questions',
      busy.text);
    t.soft(/2 requests \(51m\)/.test(busy.text),
      'requests carry the age of the oldest, which is the one that gets forgotten', busy.text);

    const ask = busy.parts.find((p) => /request/.test(p.t));
    t.soft(ask && ask.cls === 'bad', 'an hour-old request is the strongest thing on the line',
      JSON.stringify(ask));
    const off = busy.parts.find((p) => /off unit/.test(p.t));
    t.soft(off && off.cls === 'warn', 'somebody off the unit is worth a colour but not alarm',
      JSON.stringify(off));

    // A young request is a note, not an alarm.
    const fresh = await strip(page, { unit: 'E5', roster: 29, endsInMins: 120, asks: [3] });
    const young = fresh.parts.find((p) => /request/.test(p.t));
    t.soft(young && young.cls === 'warn', 'a request made three minutes ago is not urgent',
      JSON.stringify(young));
    t.soft(!/\(3m\)/.test(fresh.text), 'and is not aged at the deputy while it is still fresh',
      fresh.text);

    // ---- Rounds done ---------------------------------------------------------------------------
    // The one thing that keeps a colour while nothing is wrong, and deliberately so: it is not
    // a steady state but a change, and one that changes what the deputy does next.
    const done = await strip(page, { unit: 'E5', roster: 29, endsInMins: 20 });
    t.soft(/rounds done/.test(done.text), 'a finished set of rounds says so', done.text);
    const d = done.parts.find((p) => /rounds done/.test(p.t));
    t.soft(d && d.cls === 'good', 'as good news, not as a fault', JSON.stringify(d));
    const greens = done.parts.filter((p) => p.cls === 'good');
    t.eq(greens.length, 1,
      `and it is the ONLY green on the strip, so green means one thing -- got ${JSON.stringify(greens)}`);

    // ---- The folder, which is the one thing on here about the app ------------------------------
    for (const [opts, want, why] of [
      [{ folder: false }, 'no folder', 'an unlinked folder is called out'],
      [{ locked: true }, 'folder locked', 'so is one waiting to be re-allowed'],
      [{ unwritable: true }, 'folder not writable', 'so is one that will not take a write'],
      [{ role: 'viewer' }, 'view only', 'and so is another app holding the post'],
    ]) {
      const v = await strip(page, Object.assign({ unit: 'E5', roster: 29, endsInMins: 120 }, opts));
      t.soft(new RegExp(want).test(v.text), why, v.text);
      const p = v.parts.find((x) => new RegExp(want).test(x.t));
      t.soft(p && p.cls === 'bad', `${want} is red, because a shift not reaching the folder is the worst of these`,
        JSON.stringify(p));
    }

    // ---- What is deliberately left off -----------------------------------------------------------
    const carried = await strip(page, {
      unit: 'E5', roster: 29, endsInMins: 120, phones: true, wo: true, asks: [51] });
    t.soft(!/phone|screen|work order|WO-/i.test(carried.text),
      'a dead phone and an open work order stay off the strip -- they run for days and are on ' +
      'their own headers', carried.text);
    t.soft(/request/.test(carried.text),
      'so the thing that has been waiting an hour is not pushed onto a second line', carried.text);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Utility controls recede without becoming unreadable --------------------------------
  // Export CSV was as green as a completed round, and Reset Shift as red as an overdue one. A
  // screen that spends its brightest colours on things which are never urgent is a screen where
  // the urgent ones do not stand out. So the utility class is muted at rest and comes up on
  // hover -- but muted is not the same as dim, and this app has always chosen readability over
  // composition. Every one of them still has to be legible at 10px on the panel background.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const seen = await page.evaluate(() => {
      const lin = (c) => { c /= 255; return c > 0.03928 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92; };
      const lum = (rgb) => {
        const [r, g, b] = rgb.match(/\d+/g).map(Number);
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      };
      const bgLum = lum(getComputedStyle(document.body).backgroundColor.match(/\d+/) 
        ? getComputedStyle(document.body).backgroundColor : 'rgb(18,22,26)');
      document.getElementById('handoffSaveBtn').style.display = 'inline';
      return Array.from(document.querySelectorAll('.util-link')).map((b) => {
        const col = getComputedStyle(b).color;
        const l = lum(col);
        const hi = Math.max(l, bgLum), lo = Math.min(l, bgLum);
        return { text: b.textContent.trim().slice(0, 28), col,
                 ratio: +(((hi + 0.05) / (lo + 0.05)).toFixed(2)),
                 handoff: b.id === 'handoffSaveBtn' };
      });
    });

    t.soft(seen.length >= 5, 'the utility controls are found', String(seen.length));
    const unreadable = seen.filter((b) => b.ratio < 4.5);
    t.eq(unreadable.length, 0,
      `every utility control clears 4.5:1 on the page background -- ${JSON.stringify(unreadable)}`);

    // Save Handoff sits in that row but is not a utility: it is pressed at relief, every shift.
    const handoff = seen.find((b) => b.handoff);
    const others = seen.filter((b) => !b.handoff && !/backup|restore|another device/i.test(b.text));
    t.soft(handoff && others.length &&
      others.every((o) => o.col !== handoff.col),
      'and Save Handoff does not recede with them, because it is a shift action',
      JSON.stringify({ handoff: handoff && handoff.col, others: others.map((o) => o.col) }));
  });

  // ---- It does not churn the DOM once a second -------------------------------------------------
  // The strip is rendered off tick(). A review has already pulled this app up for rebuilding
  // panels every second, and this one sits at the top of the screen where a repaint is visible.
  await withApp(base, { init: `localStorage.setItem('jail_inventory_done','skip');` }, async (page) => {
    const churn = await page.evaluate(async (fn) => {
      eval('(' + fn + ')')({ unit: 'E5', roster: 29, endsInMins: 120 });
      let writes = 0;
      const el = document.getElementById('postStrip');
      const obs = new MutationObserver(() => { writes++; });
      obs.observe(el, { childList: true, subtree: true, characterData: true });
      for (let i = 0; i < 30; i++) renderPostStrip();
      await new Promise((r) => setTimeout(r, 50));
      obs.disconnect();
      return writes;
    }, SET.toString());
    t.eq(churn, 0, `an unchanged line is not rewritten -- got ${churn} DOM writes in 30 renders`);
  });
};
