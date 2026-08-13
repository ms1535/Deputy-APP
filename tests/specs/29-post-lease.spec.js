'use strict';
// A review of .154 found the post lease can claim success when the write actually failed:
//
//   async function claimPost() {
//     await writeLease();          // returns false if it couldn't write
//     postRole = 'holder';         // ...and we become holder regardless
//
// So: the share drops, the lease never lands, and the app declares itself the holder anyway.
// It then runs a shift believing it owns the post, writing nothing to the folder, while
// another computer is free to believe exactly the same thing.
//
// The second half is a race. evaluatePost() reads the lease, decides it is stale, and claims
// -- and two computers doing that at the same moment both write, both declare themselves
// holder, and the loser does not find out until its next heartbeat up to 45 seconds later.
//
// A file on an SMB share has no compare-and-swap, so this cannot be made atomic and the spec
// does not pretend otherwise. What it holds is: a claim that could not be written is not a
// claim, a claim that was overwritten before it settled is not a claim, and a deputy whose app
// is not holding the post is told so rather than left to find out at the end of the shift.

const { withApp } = require('../lib');

// A share whose lease file can be made to fail, or to be overwritten by "the other computer"
// in the gap between our write and our read-back.
const LEASE_SHARE = () => {
  const files = {};
  const state = { failWrites: false, stealOnRead: null, reads: 0, writes: 0 };
  const mk = (name) => ({
    name, kind: 'directory',
    queryPermission: async () => 'granted',
    requestPermission: async () => 'granted',
    entries: async function* () {},
    getDirectoryHandle: async (n, o) => (o && o.create ? mk(n) : (() => {
      const e = new Error('nf'); e.name = 'NotFoundError'; throw e;
    })()),
    getFileHandle: async (n, o) => {
      if (!(n in files) && !(o && o.create)) { const e = new Error('nf'); e.name = 'NotFoundError'; throw e; }
      return {
        name: n,
        getFile: async () => ({
          text: async () => {
            state.reads++;
            // Stands in for the other computer's write landing after ours.
            if (state.stealOnRead && n === 'PostMonitor_Post.json') {
              const v = state.stealOnRead; state.stealOnRead = null;
              files[n] = JSON.stringify(v);
            }
            return files[n] || '';
          },
          arrayBuffer: async () => new ArrayBuffer(0),
        }),
        createWritable: async () => ({
          write: async (d) => {
            if (state.failWrites) throw new Error('share gone');
            state.writes++; files[n] = String(d);
          },
          close: async () => {},
        }),
      };
    },
  });
  const root = mk('Deputy APP');
  window.__share = root;
  window.__lease = state;
  window.__leaseFiles = files;
  window.showDirectoryPicker = async () => root;
};

const LINK = async (page) => page.evaluate(async () => {
  handoffDirHandle = window.__share;
  outDirHandle = window.__share;
});

const role = (page) => page.evaluate(() => ({
  role: postRole,
  held: heldBy ? heldBy.holder : null,
  barShown: document.getElementById('postLockBar').style.display === 'block',
  barText: document.getElementById('postLockText').textContent.replace(/\s+/g, ' ').trim(),
  lease: window.__leaseFiles['PostMonitor_Post.json']
    ? JSON.parse(window.__leaseFiles['PostMonitor_Post.json']).holder : null,
}));

exports.name = 'the post lease does not claim a post it failed to take';

exports.run = async (base, t) => {
  // ---- The write fails ---------------------------------------------------------------------
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await LINK(page);
    const ok = await page.evaluate(async () => {
      window.__lease.failWrites = true;
      return await claimPost();
    });
    const v = await role(page);

    t.soft(ok === false, 'claimPost says plainly that it did not get the post', String(ok));
    t.soft(v.role !== 'holder',
      'and the app does not call itself the holder -- this is the bug that was reported', v.role);
    t.soft(v.lease === null, 'nothing was written to the folder, which is why', String(v.lease));

    // Silence here would be the worst outcome: a shift run locally by somebody who believes
    // the folder has it.
    t.soft(v.barShown, 'the deputy is told, rather than finding out at the end of the shift');
    t.soft(/not being saved to the folder|nothing here is being saved/i.test(v.barText),
      'and told the part that matters -- the folder is not getting this shift', v.barText);

    // And nothing schedules folder writes while we are not the holder.
    const wrote = await page.evaluate(async () => {
      const before = window.__lease.writes;
      scheduleStateSave();
      await new Promise((r) => setTimeout(r, 50));
      return window.__lease.writes - before;
    });
    t.eq(wrote, 0, 'and no state is pushed to a folder this app does not hold');

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The same failure reached through evaluatePost, which is how it happens on a real link.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    await page.evaluate(async () => { window.__lease.failWrites = true; await evaluatePost(); });
    t.soft((await role(page)).role !== 'holder',
      'linking a folder that cannot be written does not hand out the post either');
  });

  // ---- Two computers claiming the same stale lease -------------------------------------------
  // Ours lands, then theirs lands on top before we look. The one that reads back somebody
  // else's claim is not the holder, whatever order the writes went in.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await LINK(page);
    const ok = await page.evaluate(async () => {
      window.__lease.stealOnRead = { holder: 'other-computer', claim: 'theirs',
                                     name: 'Dep. Smith #402', browser: 'Edge',
                                     post: 'E5', at: Date.now() };
      return await claimPost();
    });
    const v = await role(page);
    t.soft(ok === false, 'the loser of a simultaneous claim knows it lost', String(ok));
    t.soft(v.role === 'viewer', 'and drops to view only straight away', v.role);
    t.soft(v.held === 'other-computer', 'naming whoever actually holds it', String(v.held));
    t.soft(v.barShown && /view/i.test(v.barText), 'with the view-only bar up', v.barText);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // Nobody else writing: reading back our own claim is what makes us the holder.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    const ok = await page.evaluate(async () => await claimPost());
    const v = await role(page);
    t.soft(ok === true, 'an uncontested claim succeeds', String(ok));
    t.soft(v.role === 'holder', 'and the post is held', v.role);
    t.soft(v.lease && v.lease.length > 0, 'with our own lease on the folder', String(v.lease));
    t.soft(!v.barShown, 'and nothing in the way', v.barText);

    const stamped = await page.evaluate(() =>
      JSON.parse(window.__leaseFiles['PostMonitor_Post.json']));
    t.soft(typeof stamped.claim === 'string' && stamped.claim.length > 4,
      'the lease carries a claim of its own, so a read-back can tell whose it is',
      JSON.stringify(stamped.claim));

    // Two claims in a row must not read as the same claim -- that is what makes the check
    // meaningful rather than decorative.
    const second = await page.evaluate(async () => {
      const first = JSON.parse(window.__leaseFiles['PostMonitor_Post.json']).claim;
      await claimPost();
      return { first, next: JSON.parse(window.__leaseFiles['PostMonitor_Post.json']).claim };
    });
    t.soft(second.first !== second.next, 'and a fresh one every time it is taken',
      JSON.stringify(second));
  });

  // ---- Taking over -----------------------------------------------------------------------------
  // TAKE OVER is pressed when somebody believes the other deputy has finished. If the claim
  // does not land, it must not load their shift and carry on as though it had.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: 'other-computer', claim: 'theirs', name: 'Dep. Smith #402',
        browser: 'Edge', post: 'E5', at: Date.now() });
      await evaluatePost();
      const asViewer = postRole;
      window.__said = '';
      appConfirm = async () => true;
      appAlert = async (m) => { window.__said = m; };
      window.__lease.failWrites = true;
      await takeOverPost();
      return { asViewer, role: postRole, said: window.__said };
    });
    t.soft(out.asViewer === 'viewer', 'a live lease from somebody else makes this app a viewer',
      out.asViewer);
    t.soft(out.role !== 'holder', 'and a take-over that could not be written does not take it',
      out.role);
    t.soft(/could not|couldn't|not been taken|still/i.test(out.said || ''),
      'the deputy is told it did not happen', out.said);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // ---- Two copies under one Windows login --------------------------------------------------
  // The one case where the heartbeat was NOT authoritative. myInstance() is kept in
  // localStorage, and every file:// page shares a single origin -- so two copies of the app
  // open on the same login read the same instance id. Both guards then fail together:
  //
  //   evaluatePost():  lease.holder === myInstance()  -> "that's my lease, it's free"
  //   heartbeat():     lease.holder !== myInstance()  -> never true, so it never steps down
  //
  // Not a fraction of a second. Permanent, and silent. The fix is a per-load token that is
  // NOT persisted, plus a register of which loads are still beating -- kept in the very
  // localStorage that caused the problem, since that is exactly what both copies can see.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      await claimPost();                       // this copy takes the post
      const first = { role: postRole, load: myLoad(), inst: myInstance() };

      // The other copy: same instance id (same login), its own load token, and beating.
      const other = 'L-other-copy';
      const live = JSON.parse(localStorage.getItem('jail_live_copies') || '{}');
      live[other] = Date.now();
      localStorage.setItem('jail_live_copies', JSON.stringify(live));
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: myInstance(), load: other, claim: 'theirs',
        name: 'Dep. Smith #402', browser: 'Chrome', post: 'E5', at: Date.now() });

      await heartbeat();
      const afterBeat = postRole;
      await evaluatePost();
      return { first, afterBeat, afterEval: postRole, sameInstance: true };
    });

    t.soft(out.first.role === 'holder', 'the first copy holds the post', out.first.role);
    t.soft(typeof out.first.load === 'string' && out.first.load !== out.first.inst,
      'a load token exists and is not the stored instance id', JSON.stringify(out.first));
    t.soft(out.afterBeat === 'viewer',
      'a second copy on the same login is seen by the heartbeat, which used to be blind to it',
      out.afterBeat);
    t.soft(out.afterEval === 'viewer',
      'and evaluatePost does not hand the post straight back', out.afterEval);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // The other half of that: reopening the app must still reclaim its own lease immediately.
  // Waiting out the five-minute stale window every morning would be a worse bug than the one
  // being fixed, so the test is that a lease from a load which has STOPPED beating is ours.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      // A lease left by our own previous session, seconds ago, whose load is not beating.
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: myInstance(), load: 'L-last-session', claim: 'old',
        name: 'Dep. Smith #402', browser: 'Chrome', post: 'E5', at: Date.now() - 8000 });
      localStorage.setItem('jail_live_copies', JSON.stringify({}));
      await evaluatePost();
      return postRole;
    });
    t.soft(out === 'holder',
      'reopening picks its own post straight back up rather than waiting out the stale window',
      out);
  });

  // A lease with no load token at all -- written by an older build -- must not lock the app out.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: myInstance(), claim: 'old', name: 'Dep. Smith #402',
        browser: 'Chrome', post: 'E5', at: Date.now() });
      await evaluatePost();
      return postRole;
    });
    t.soft(out === 'holder', 'a lease from a build before load tokens is still our own', out);
  });

  // A copy that stopped beating is gone, whatever it left in the register.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      const stale = {};
      stale['L-crashed-copy'] = Date.now() - 10 * 60000;
      localStorage.setItem('jail_live_copies', JSON.stringify(stale));
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: myInstance(), load: 'L-crashed-copy', claim: 'theirs',
        name: 'Dep. Smith #402', browser: 'Chrome', post: 'E5', at: Date.now() });
      await evaluatePost();
      const role = postRole;
      const register = JSON.parse(localStorage.getItem('jail_live_copies') || '{}');
      return { role, stillListed: Object.keys(register).indexOf('L-crashed-copy') !== -1 };
    });
    t.soft(out.role === 'holder',
      'a copy that stopped beating does not hold the post from beyond the grave', out.role);
    t.soft(!out.stillListed, 'and it is pruned from the register rather than left there forever');
  });

  // ---- Two computers on one unit, which is the real arrangement --------------------------------
  // "In E5 we have two computers, an East and a West side. The other two shifts use the West
  //  side computer, we use the East side one."
  //
  // Both on the same folder on the county share, so every shift change hands the post from one
  // machine to the other. That is what the lease is for -- but a take-over reads very differently
  // depending on what the other app is actually doing, and the same wording for all of it teaches
  // a deputy to press through it.
  const HOLDER = (opts) => {
    window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify(Object.assign({
      holder: 'west-side-computer', load: 'L-west', claim: 'theirs',
      name: 'Dep. Smith #402', browser: 'Edge', post: 'E5', at: Date.now(),
    }, opts));
  };

  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page, pageErrors) => {
    await LINK(page);

    // The ordinary case: their shift finished, ours is starting.
    const routine = await page.evaluate(async (mk) => {
      const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      eval('(' + mk + ')')({ shiftStart: hhmm(new Date(Date.now() - 8 * 3600000)), shiftEnd: hhmm(new Date(Date.now() - 30 * 60000)), onRound: false });
      await evaluatePost();
      window.__asked = '';
      appConfirm = async (m) => { window.__asked = m; return false; };
      appAlert = async () => {};
      await takeOverPost();
      return { role: postRole, asked: window.__asked };
    }, HOLDER.toString());
    t.eq(routine.role, 'viewer', 'the second computer opens as a viewer while the first holds it');
    t.soft(/ordinary handover/.test(routine.asked),
      'and a take-over after their shift ended reads as the routine it is', routine.asked);
    t.soft(/Dep\. Smith #402/.test(routine.asked), 'naming who has it', routine.asked);

    // Their shift is not over. Same button, and it should not read the same.
    const early = await page.evaluate(async (mk) => {
      const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      eval('(' + mk + ')')({ shiftStart: hhmm(new Date(Date.now() - 3 * 3600000)), shiftEnd: hhmm(new Date(Date.now() + 3 * 3600000)), onRound: false });
      await evaluatePost();
      window.__asked = '';
      appConfirm = async (m) => { window.__asked = m; return false; };
      await takeOverPost();
      return window.__asked;
    }, HOLDER.toString());
    t.soft(/does not end until/.test(early),
      'taking it off a shift still running says so', early);
    t.soft(/really finished/.test(early), 'and asks them to check', early);
    t.soft(!/ordinary handover/.test(early), 'and does not call it routine', early);

    // Out on a round is the one worth stopping for: the round is on their machine.
    const walking = await page.evaluate(async (mk) => {
      const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      eval('(' + mk + ')')({ shiftEnd: hhmm(new Date(Date.now() - 30 * 60000)), onRound: true });
      await evaluatePost();
      window.__asked = '';
      appConfirm = async (m) => { window.__asked = m; return false; };
      await takeOverPost();
      return window.__asked;
    }, HOLDER.toString());
    t.soft(/out on a round right now/.test(walking),
      'a holder mid-round is called out, even though their shift has ended', walking);
    t.soft(/leaves the round on their machine/.test(walking),
      'with what is actually lost by not waiting', walking);

    t.soft(pageErrors.length === 0, 'no page errors', pageErrors[0]);
  });

  // A lease written by a build that carried no shift end must not invent one.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    const out = await page.evaluate(async () => {
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: 'other', load: 'L-other', claim: 'x', name: 'Dep. Smith #402',
        browser: 'Edge', post: 'E5', at: Date.now() });
      await evaluatePost();
      window.__asked = '';
      appConfirm = async (m) => { window.__asked = m; return false; };
      await takeOverPost();
      return { asked: window.__asked, shift: holderShiftOver() };
    });
    t.soft(out.shift === null, 'no shift end on the lease means no claim about their shift');
    t.soft(!/ordinary handover|does not end until/.test(out.asked),
      'so the question is asked plainly rather than with a guess in it', out.asked);
  });

  // ---- The heartbeat still converges -----------------------------------------------------------
  // The read-back narrows the window; it does not close it, because a file on a share has no
  // compare-and-swap. The heartbeat is what finally settles a split, and it must keep doing so.
  await withApp(base, { init: `(${LEASE_SHARE.toString()})();` }, async (page) => {
    await LINK(page);
    await page.evaluate(async () => { await claimPost(); });
    t.soft((await role(page)).role === 'holder', 'holding to begin with');

    const after = await page.evaluate(async () => {
      window.__leaseFiles['PostMonitor_Post.json'] = JSON.stringify({
        holder: 'other-computer', claim: 'theirs', name: 'Dep. Smith #402',
        browser: 'Edge', post: 'E5', at: Date.now() });
      await heartbeat();
      return { role: postRole, timer: leaseTimer === null };
    });
    t.soft(after.role === 'viewer',
      'a holder that finds somebody else on the lease steps down at the next beat', after.role);
    t.soft(after.timer, 'and stops beating, so it is not fighting them for the file');
  });
};
