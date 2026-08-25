'use strict';
// One known period-ending Sunday fixes the whole calendar, forwards and backwards. Everything
// else in the app -- which fortnight a shift falls in, which stub matches which estimate, when
// leave accrues -- reads off periodEndFor(), so if this is wrong nothing else can be right.
//
// The backwards case is the one that has to be checked deliberately: a date before the anchor
// gives a negative day count, and the obvious integer division truncates towards zero rather
// than down, which silently files the last fortnight of last year under the wrong period.

const { withApp, seed, checkFor } = require('../lib');

exports.name = 'a pay period is fourteen days ending on a Sunday, counted off one anchor';

exports.run = async (base, t) => {
  await withApp(base, { init: seed({ anchorPeriodEnd: '2026-08-09' }) }, async (page, pageErrors) => {
    const pe = (d) => page.evaluate((x) => periodEndFor(x), d);

    // The anchor day itself belongs to the period it ends.
    t.softEq(await pe('2026-08-09'), '2026-08-09', 'the period-ending Sunday is in its own period');
    t.softEq(await pe('2026-08-08'), '2026-08-09', 'the Saturday before it is too');
    t.softEq(await pe('2026-07-27'), '2026-08-09', 'so is the Monday the period starts on');
    t.softEq(await pe('2026-07-26'), '2026-07-26', 'the day before that is the period before');

    // Forwards.
    t.softEq(await pe('2026-08-10'), '2026-08-23', 'the Monday after starts the next period');
    t.softEq(await pe('2026-08-23'), '2026-08-23', 'which ends a fortnight later');

    // Backwards, across the turn of the year, which is where truncation towards zero bites.
    t.softEq(await pe('2026-06-14'), '2026-06-14', 'a period end two months back is its own period end');
    t.softEq(await pe('2026-06-01'), '2026-06-14', 'and the Monday that period started on lands in it');
    t.softEq(await pe('2025-12-28'), '2025-12-28', 'a Sunday in the year before still lands on a boundary');
    t.softEq(await pe('2025-12-29'), '2026-01-11', 'and the day after it starts the next one');

    // The advice comes twelve days after the period ends, which is the Friday.
    const c = await checkFor(page, '2026-08-09');
    t.softEq(c.start, '2026-07-27', 'a period starts fourteen days before it ends');
    t.softEq(c.adviceDate, '2026-08-21', 'and is paid twelve days after it ends');
    t.soft(new Date(c.adviceDate + 'T12:00:00Z').getUTCDay() === 5, 'payday is a Friday');

    t.soft(pageErrors.length === 0, 'nothing threw', pageErrors[0]);
  });
};
