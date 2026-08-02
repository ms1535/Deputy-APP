'use strict';
// A restore has to wipe before it writes, or two shifts end up in storage at once. If a write
// then fails -- browser storage full -- the old code left neither the old workspace nor the
// new one, at the exact moment somebody reached for a restore because something had already
// gone wrong. replaceAppStorage() holds the current contents in memory and puts them all back
// if any write fails.
//
// This has been reverted once by an outside edit. It is the most expensive thing in the app
// to get wrong: it costs a deputy their shift.

const { withApp, autoAnswer } = require('../lib');

const SHIFT = {
  jail_universal_roster: JSON.stringify([{ cell: '1A', name: 'TODAYS REAL ROSTER' }]),
  jail_timer_profile: JSON.stringify({ officerName: 'Deputy Simms #1535' }),
  jail_passdown_out: '2C waiting on a call back.',
  jail_timer_state_final: '{"intervalMinutes":52}',
};

const INCOMING = {
  jail_universal_roster: JSON.stringify([{ cell: '9Z', name: 'FROM THE BACKUP FILE' }]),
  jail_timer_profile: JSON.stringify({ officerName: 'SOMEBODY ELSE' }),
  jail_passdown_out: 'from the backup',
  jail_timer_state_final: '{}',
};

// Makes the Nth app-key write throw the way a full browser does.
const quotaAfter = (n) => `
  const real = Storage.prototype.setItem;
  let seen = 0;
  Storage.prototype.setItem = function (k, v) {
    if (String(k).startsWith('jail_') && ++seen === ${n}) {
      const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e;
    }
    return real.call(this, k, v);
  };
`;

async function read(page) {
  return page.evaluate(() => ({
    roster: localStorage.getItem('jail_universal_roster'),
    profile: localStorage.getItem('jail_timer_profile'),
    passdown: localStorage.getItem('jail_passdown_out'),
  }));
}

exports.name = 'restore rolls back whole when storage fills up';

exports.run = async (base, t) => {
  // ---- the backup-file path -----------------------------------------------------------
  await withApp(base, { init: autoAnswer('ok') }, async (page) => {
    await page.evaluate((shift) => {
      localStorage.clear();
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
    }, SHIFT);

    await page.evaluate(async ({ incoming, quota }) => {
      eval(quota);
      const payload = { format: 2, exportDate: new Date().toISOString(), data: incoming };
      const dt = new DataTransfer();
      dt.items.add(new File([JSON.stringify(payload)], 'backup.json', { type: 'application/json' }));
      const input = document.getElementById('backupFileInput');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 2500));
    }, { incoming: INCOMING, quota: quotaAfter(3) }).catch(() => {});

    const after = await read(page);
    t.soft(after.roster === SHIFT.jail_universal_roster, 'backup restore: roster untouched',
      `got ${after.roster}`);
    t.soft(after.profile === SHIFT.jail_timer_profile, 'backup restore: officer untouched',
      `got ${after.profile}`);
    t.soft(after.passdown === SHIFT.jail_passdown_out, 'backup restore: pass-down untouched',
      `got ${after.passdown}`);
  });

  // ---- the handoff path, which wipes the same way -------------------------------------
  await withApp(base, { init: autoAnswer('ok') }, async (page) => {
    await page.evaluate((shift) => {
      localStorage.clear();
      Object.entries(shift).forEach(([k, v]) => localStorage.setItem(k, v));
      localStorage.setItem('jail_instance_id', 'this-machine');
    }, SHIFT);

    await page.evaluate(async ({ incoming, quota }) => {
      eval(quota);
      await applyHandoffPayload({
        handoff: { savedAt: new Date().toISOString(), savedBy: 'Deputy Other' },
        data: incoming,
      });
      await new Promise((r) => setTimeout(r, 800));
    }, { incoming: INCOMING, quota: quotaAfter(3) }).catch(() => {});

    const after = await read(page);
    const id = await page.evaluate(() => localStorage.getItem('jail_instance_id'));
    t.soft(after.roster === SHIFT.jail_universal_roster, 'handoff: roster untouched', `got ${after.roster}`);
    t.soft(after.passdown === SHIFT.jail_passdown_out, 'handoff: pass-down untouched', `got ${after.passdown}`);
    t.soft(id === 'this-machine', 'handoff: this machine keeps its own identity', `got ${id}`);
  });

  // ---- and a restore that fits still has to go through --------------------------------
  await withApp(base, { init: autoAnswer('ok') }, async (page) => {
    const out = await page.evaluate((incoming) => {
      localStorage.clear();
      localStorage.setItem('jail_universal_roster', '[{"cell":"1A"}]');
      localStorage.setItem('jail_stale_key', 'should go');
      const failed = replaceAppStorage(Object.entries(incoming), { jail_instance_id: 'keep-me' });
      return {
        failed,
        roster: localStorage.getItem('jail_universal_roster'),
        stale: localStorage.getItem('jail_stale_key'),
        id: localStorage.getItem('jail_instance_id'),
      };
    }, INCOMING);
    t.soft(out.failed === null, 'clean restore reports no failure', `got ${out.failed}`);
    t.soft(out.roster === INCOMING.jail_universal_roster, 'clean restore writes the incoming roster');
    t.soft(out.stale === null, 'clean restore clears keys the file does not have');
    t.soft(out.id === 'keep-me', 'clean restore keeps the machine identity');
  });
};
