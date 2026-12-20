// Date-level completion checks on Week and Month. Day rows stay per workout.
// node tests/programs-checks.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';

const SELF = 'allow-test';
const TRAINER = 'trainer-1';
const MASTER = 'master-1';
const MIA = 'fc-mia';
const LEO = 'fc-leo';
const NINA = 'en-nina';
const OWEN = 'en-owen';

const GREEN = 'rgb(5, 150, 105)';
const AMBER = 'rgb(217, 119, 6)';

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
}

function entry(id, ownerId, wo, day, start, end) {
  return {
    id: id, ownerId: ownerId, workoutId: wo.id, workoutName: wo.name,
    items: wo.items, date: day, presence: 'solo', start: start, end: end,
    updatedAt: 1, dateSetAt: 1
  };
}

function session(id, ownerId, wo, programId, day) {
  return {
    id: id, clientId: ownerId, workoutId: wo.id, workoutName: wo.name,
    programId: programId || '', localDate: day, startedAt: 1, endedAt: 2,
    results: [{ logged: true, name: 'Press' }]
  };
}

function selfData(owner) {
  const morning = workout('Morning lift');
  const easy = workout('Easy day');
  const midday = workout('Midday core');
  const evening = workout('Evening extra');
  const night = workout('Night extra');
  const data = M.emptyData();
  data.workouts.push(morning, easy, midday, evening, night);
  data.programs = [
    entry('mon-a', owner, morning, 'MON', '07:00', '08:00'),
    entry('mon-b', owner, easy, 'MON', '09:00', '10:00'),
    entry('mon-c', owner, midday, 'MON', '11:00', '12:00'),
    entry('tue-a', owner, morning, 'TUE', '07:00', '08:00'),
    entry('tue-c', owner, midday, 'TUE', '11:00', '12:00'),
    entry('wed-c', owner, midday, 'WED', '11:00', '12:00')
  ];
  data.sessions = [
    session('s-mon-a', owner, morning, 'mon-a', 'MON'),
    session('s-mon-b', owner, easy, 'mon-b', 'MON'),
    session('s-mon-e', owner, evening, '', 'MON'),
    session('s-mon-n', owner, night, '', 'MON'),
    session('s-tue-a', owner, morning, 'tue-a', 'TUE'),
    session('s-wed-e', owner, evening, '', 'WED'),
    session('s-wed-n', owner, night, '', 'WED')
  ];
  return data;
}

function rosterData(owner) {
  const data = selfData(owner);
  const miaDone = workout('Mia legs');
  const miaOpen = workout('Mia core');
  const miaExtra = workout('Mia extra');
  const leoOpen = workout('Leo push');
  const ninaDone = workout('Nina flow');
  const ninaExtra = workout('Nina extra');
  const owenDone = workout('Owen secret');
  const owenExtra = workout('Owen extra');
  data.workouts.push(miaDone, miaOpen, miaExtra, leoOpen, ninaDone, ninaExtra, owenDone, owenExtra);
  data.programs = data.programs.concat([
    entry('mia-a', MIA, miaDone, 'MON', '09:00', '10:00'),
    entry('mia-b', MIA, miaDone, 'MON', '15:00', '16:00'),
    entry('mia-c', MIA, miaOpen, 'MON', '17:00', '18:00'),
    entry('mia-tue', MIA, miaDone, 'TUE', '09:00', '10:00'),
    entry('mia-tue-open', MIA, miaOpen, 'TUE', '11:00', '12:00'),
    entry('mia-wed', MIA, miaOpen, 'WED', '09:00', '10:00'),
    entry('leo-a', LEO, leoOpen, 'MON', '12:00', '13:00'),
    entry('nina-a', NINA, ninaDone, 'MON', '13:00', '14:00'),
    entry('owen-a', OWEN, owenDone, 'MON', '14:00', '15:00')
  ]);
  data.sessions = data.sessions.concat([
    session('s-mia-a', MIA, miaDone, 'mia-a', 'MON'),
    session('s-mia-b', MIA, miaDone, 'mia-b', 'MON'),
    session('s-mia-x', MIA, miaExtra, '', 'MON'),
    session('s-mia-tue', MIA, miaDone, 'mia-tue', 'TUE'),
    session('s-mia-wed', MIA, miaExtra, '', 'WED'),
    session('s-nina-a', NINA, ninaDone, 'nina-a', 'MON'),
    session('s-nina-x', NINA, ninaExtra, '', 'MON'),
    session('s-owen-a', OWEN, owenDone, 'owen-a', 'MON'),
    session('s-owen-x', OWEN, owenExtra, '', 'MON')
  ]);
  return data;
}

const roster = {
  role: 'trainer',
  clients: [
    { id: MIA, display_name: 'Mia Chen', name: 'Mia Chen', plan: 'Free Client', membership: 'free_client' },
    { id: LEO, display_name: 'Leo Brooks', name: 'Leo Brooks', plan: 'Free Client', membership: 'free_client' },
    { id: NINA, display_name: 'Nina Shah', name: 'Nina Shah', plan: 'Enthusiast', membership: 'enthusiast' },
    { id: OWEN, display_name: 'Owen Blake', name: 'Owen Blake', plan: 'Enthusiast', membership: 'enthusiast' }
  ]
};
const status = {
  [MIA]: { shared: false, enthusiast: false, linked: true },
  [LEO]: { shared: false, enthusiast: false, linked: true },
  [NINA]: { shared: true, enthusiast: true, linked: true },
  [OWEN]: { shared: false, enthusiast: true, linked: true }
};

async function stub(page, profile, sessionUser, pageRoster) {
  await require('./allow.js').stubAuth(page, { profile: profile, session: sessionUser });
  await page.evaluateOnNewDocument(function (pack) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.shareSetting = function () { return Promise.resolve(pack.share); };
        value.roster = function () { return Promise.resolve(pack.roster); };
        value.clientStatus = function (id) { return Promise.resolve(pack.status[id] || { shared: false, enthusiast: false, linked: false }); };
        value.programEntries = function () { return Promise.resolve([]); };
        value.programEntriesFor = function () { return Promise.resolve([]); };
        value.saveProgramEntry = function () { return Promise.resolve(true); };
        value.calendarSessions = function () { return Promise.resolve([]); };
      }
    });
  }, {
    share: { on: true, enthusiast: true, linked: true },
    roster: pageRoster || { role: null, clients: [] },
    status: status
  });
}

async function stamp(page, data) {
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  return page.evaluate(function (key, value) {
    var stored = JSON.parse(value);
    var now = new Date();
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    function iso(offset) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    var days = { MON: iso(0), TUE: iso(1), WED: iso(2), THU: iso(3) };
    function place(token) { return days[token] || token; }
    (stored.programs || []).forEach(function (row) { row.date = place(row.date); });
    (stored.sessions || []).forEach(function (row) {
      row.localDate = place(row.localDate);
      row.endedAt = Date.now();
      row.startedAt = Date.now() - 1000;
    });
    localStorage.setItem(key, JSON.stringify(stored));
    return days;
  }, M.STORAGE_KEY, JSON.stringify(data));
}

async function openCalendar(page) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForFunction(function () {
    var root = document.getElementById('pv-root');
    return root && !document.getElementById('pv-loading') && document.querySelector('.pv-day');
  });
}

function kindsOf(marks) {
  return marks.map(function (mark) { return mark.extra ? 'amber' : 'green'; });
}

async function headerMarks(page, date) {
  return page.$eval('.pv-day[data-date="' + date + '"] .pv-day-h', function (root) {
    var box = root.querySelector('.pv-date-checks');
    var nodes = box ? box.querySelectorAll('.pv-check') : [];
    return Array.prototype.map.call(nodes, function (el) {
      var style = getComputedStyle(el);
      return {
        extra: el.classList.contains('is-extra'),
        label: el.getAttribute('aria-label'),
        color: style.color,
        size: style.fontSize
      };
    });
  });
}

async function monthMarks(page, date) {
  return page.$eval('.pv-cell[data-date="' + date + '"]', function (cell) {
    var row = cell.querySelector('.pv-date-row');
    var box = row ? row.querySelector('.pv-date-checks') : null;
    var nodes = box ? box.querySelectorAll('.pv-check') : [];
    return {
      marks: Array.prototype.map.call(nodes, function (el) {
        var style = getComputedStyle(el);
        return {
          extra: el.classList.contains('is-extra'),
          label: el.getAttribute('aria-label'),
          color: style.color,
          size: style.fontSize
        };
      }),
      extras: cell.querySelectorAll('.pv-extra').length,
      aria: cell.getAttribute('aria-label') || ''
    };
  });
}

async function openDay(page, date) {
  await page.evaluate(function (day) {
    var el = document.querySelector('.pv-day[data-date="' + day + '"] .pv-day-h');
    if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, date);
  await page.click('.pv-day[data-date="' + date + '"] .pv-day-h');
  await page.waitForSelector('#pv-day-sheet');
}

async function dayRows(page) {
  const empty = await page.$('#pv-empty-day');
  if (empty) return [];
  return page.$$eval('#pv-day-sheet .pv-day-row', function (rows) {
    return rows.map(function (row) {
      var mark = row.querySelector('.pv-check');
      var style = mark ? getComputedStyle(mark) : null;
      return {
        name: row.querySelector('.name').textContent,
        extra: row.classList.contains('is-extra'),
        mark: mark ? (mark.classList.contains('is-extra') ? 'amber' : 'green') : '',
        size: style ? style.fontSize : ''
      };
    });
  });
}

async function closeSheet(page) {
  if (!(await page.$('#pv-sheet'))) return;
  await page.evaluate(function () { return window.WBPreview.back(); });
  await page.waitForFunction(function () { return !document.getElementById('pv-sheet'); });
}

function expectMarks(marks, kinds, size) {
  assert.deepStrictEqual(kindsOf(marks), kinds);
  marks.forEach(function (mark, i) {
    assert.strictEqual(mark.color, mark.extra ? AMBER : GREEN, kinds[i]);
    assert.strictEqual(mark.label, mark.extra ? 'Completed, not scheduled' : 'Completed');
    if (size) assert.strictEqual(mark.size, size);
  });
}

async function showWeek(page) {
  if (await page.$('.pv-week')) return;
  await page.evaluate(function () {
    var el = document.querySelector('[data-cal=week]');
    if (el) el.click();
  });
  await page.waitForSelector('.pv-week');
}

async function showMonth(page) {
  if (await page.$('.pv-month')) return;
  await page.evaluate(function () {
    var el = document.querySelector('[data-cal=month]');
    if (el) el.click();
  });
  await page.waitForSelector('.pv-month');
}

async function assertThreeDays(page, days, sizeWeek, sizeMonth) {
  await showWeek(page);
  expectMarks(await headerMarks(page, days.MON), ['green', 'amber'], sizeWeek);
  expectMarks(await headerMarks(page, days.TUE), ['green'], sizeWeek);
  expectMarks(await headerMarks(page, days.WED), ['amber'], sizeWeek);
  assert.strictEqual(await page.$('.pv-day[data-date="' + days.THU + '"] .pv-date-checks'), null);

  await openDay(page, days.MON);
  const bothRows = await dayRows(page);
  assert.ok(bothRows.filter(function (row) { return row.mark === 'green' && !row.extra; }).length >= 1);
  assert.ok(bothRows.some(function (row) { return row.mark === '' && !row.extra; }));
  assert.strictEqual(bothRows.filter(function (row) { return row.mark === 'amber' && row.extra; }).length, bothRows.filter(function (row) { return row.extra; }).length);
  assert.ok(bothRows.filter(function (row) { return row.extra; }).length >= 1);
  bothRows.forEach(function (row) {
    if (row.mark) assert.strictEqual(row.size, '16px');
  });
  await closeSheet(page);

  await openDay(page, days.TUE);
  const greenRows = await dayRows(page);
  assert.ok(greenRows.some(function (row) { return row.mark === 'green'; }));
  assert.ok(greenRows.some(function (row) { return row.mark === '' && !row.extra; }));
  assert.ok(!greenRows.some(function (row) { return row.extra; }));
  await closeSheet(page);

  await openDay(page, days.WED);
  const amberRows = await dayRows(page);
  assert.ok(amberRows.some(function (row) { return row.mark === '' && !row.extra; }));
  assert.ok(amberRows.filter(function (row) { return row.mark === 'amber'; }).length >= 1);
  assert.ok(!amberRows.some(function (row) { return row.mark === 'green'; }));
  await closeSheet(page);

  await showMonth(page);
  const mon = await monthMarks(page, days.MON);
  const tue = await monthMarks(page, days.TUE);
  const wed = await monthMarks(page, days.WED);
  const thu = await monthMarks(page, days.THU);
  expectMarks(mon.marks, ['green', 'amber'], sizeMonth);
  expectMarks(tue.marks, ['green'], sizeMonth);
  expectMarks(wed.marks, ['amber'], sizeMonth);
  assert.deepStrictEqual(thu.marks, []);
  assert.strictEqual(mon.extras, 0);
  assert.strictEqual(tue.extras, 0);
  assert.strictEqual(wed.extras, 0);
  assert.ok(mon.aria.indexOf('completed') !== -1 && mon.aria.indexOf('not scheduled') !== -1);
  assert.ok(tue.aria.indexOf('completed') !== -1 && tue.aria.indexOf('not scheduled') === -1);
  assert.ok(wed.aria.indexOf('not scheduled') !== -1);
  await showWeek(page);
}

async function layout(page, days, mode) {
  return page.evaluate(function (days, mode) {
    function box(el) { return el ? el.getBoundingClientRect() : null; }
    function inside(inner, outer) {
      if (!inner) return false;
      return inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
    }
    function week(date) {
      var day = document.querySelector('.pv-day[data-date="' + date + '"]');
      var head = day.querySelector('.pv-day-h');
      var line = head.querySelector('.pv-date-line');
      var num = head.querySelector('.pv-num');
      var dow = head.querySelector('.pv-dow');
      var checks = head.querySelector('.pv-date-checks');
      var hb = box(head);
      var nb = box(num);
      var db = box(dow);
      var cb = box(checks);
      var lb = box(line);
      return {
        dow: dow.textContent,
        checksInside: inside(cb, hb),
        lineInside: inside(lb, hb),
        dowInside: inside(db, hb),
        nearDate: Math.abs(cb.top - nb.top) < 6 && cb.left >= nb.right - 1 && cb.left - nb.right < 8,
        oneLine: lb.height < 22 && db.height < 18
      };
    }
    function month(date) {
      var cell = document.querySelector('.pv-cell[data-date="' + date + '"]');
      var row = cell.querySelector('.pv-date-row');
      var num = row.querySelector('.pv-num');
      var checks = row.querySelector('.pv-date-checks');
      var icons = cell.querySelector('.pv-icons');
      var cb = box(cell);
      var rb = box(row);
      var nb = box(num);
      var kb = box(checks);
      var ib = box(icons);
      var iconTops = [];
      if (icons) {
        Array.prototype.forEach.call(icons.children, function (child) {
          iconTops.push(child.getBoundingClientRect().top);
        });
      }
      return {
        height: Math.round(cb.height),
        checksInside: inside(kb, cb) && inside(kb, rb),
        dateLeft: nb.left - rb.left < 2,
        checksRight: rb.right - kb.right < 3,
        iconsBelow: !ib || ib.top >= rb.bottom - 1,
        iconsInside: !ib || (ib.top >= cb.top - 1 && ib.bottom <= cb.bottom + 1 && ib.right <= cb.right + 1),
        oneIconLine: iconTops.every(function (top) { return Math.abs(top - iconTops[0]) < 2; }),
        noExtra: !cell.querySelector('.pv-extra')
      };
    }
    var out = {};
    if (mode !== 'month') out.week = { both: week(days.MON), green: week(days.TUE), amber: week(days.WED) };
    if (mode !== 'week') out.month = { both: month(days.MON), green: month(days.TUE), amber: month(days.WED) };
    return out;
  }, days, mode);
}

async function shotEl(page, sel, file) {
  await page.evaluate(function (selector) {
    var el = document.querySelector(selector);
    if (el) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, sel);
  const el = await page.$(sel);
  await el.screenshot({ path: file });
}

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  const phone = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

  const enthusiast = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(enthusiast);
  enthusiast.on('pageerror', function (err) { errors.push('enthusiast ' + err); });
  await enthusiast.setViewport(phone);
  await stub(enthusiast, {
    id: SELF, email: 'kinisiathletics@gmail.com', membership: 'enthusiast', intended_plan: 'enthusiast', display_name: 'Ada Fan'
  }, { user: { id: SELF, email: 'kinisiathletics@gmail.com' } });
  const days = await stamp(enthusiast, selfData(SELF));
  await openCalendar(enthusiast);
  await assertThreeDays(enthusiast, days, '13px', '11px');
  await openDay(enthusiast, days.MON);
  const selfRows = await dayRows(enthusiast);
  assert.strictEqual(selfRows.filter(function (row) { return row.mark === 'green'; }).length, 2);
  assert.strictEqual(selfRows.filter(function (row) { return row.mark === 'amber'; }).length, 2);
  await closeSheet(enthusiast);

  const legend = await enthusiast.$eval('.pv-legend', function (root) {
    var nodes = root.querySelectorAll('.pv-check');
    return Array.prototype.map.call(nodes, function (el) {
      var style = getComputedStyle(el);
      return { extra: el.classList.contains('is-extra'), color: style.color, size: style.fontSize };
    });
  });
  assert.deepStrictEqual(legend, [
    { extra: false, color: GREEN, size: '16px' },
    { extra: true, color: AMBER, size: '16px' }
  ]);

  await showWeek(enthusiast);
  await enthusiast.evaluate(function () {
    var strip = document.querySelector('.pv-week-scroll');
    if (strip) { strip.scrollLeft = 0; strip.scrollIntoView({ block: 'start' }); }
  });
  const fit = await layout(enthusiast, days, 'week');
  ['both', 'green', 'amber'].forEach(function (key) {
    assert.strictEqual(fit.week[key].checksInside, true, 'week ' + key + ' checks clipped');
    assert.strictEqual(fit.week[key].lineInside, true, 'week ' + key + ' date line clipped');
    assert.strictEqual(fit.week[key].dowInside, true, 'week ' + key + ' weekday clipped');
    assert.strictEqual(fit.week[key].nearDate, true, 'week ' + key + ' checks left the date');
    assert.strictEqual(fit.week[key].oneLine, true, 'week ' + key + ' wrapped');
  });
  await showMonth(enthusiast);
  await enthusiast.evaluate(function () {
    var grid = document.querySelector('.pv-month');
    if (grid) grid.scrollIntoView({ block: 'start' });
  });
  const monthFit = await layout(enthusiast, days, 'month');
  ['both', 'green', 'amber'].forEach(function (key) {
    var cell = monthFit.month[key];
    assert.strictEqual(cell.height, 40, 'month ' + key + ' height');
    assert.strictEqual(cell.checksInside, true, 'month ' + key + ' checks clipped');
    assert.strictEqual(cell.dateLeft, true, 'month ' + key + ' date not left');
    assert.strictEqual(cell.checksRight, true, 'month ' + key + ' checks not right');
    assert.strictEqual(cell.iconsBelow, true, 'month ' + key + ' icons overlap the date');
    assert.strictEqual(cell.iconsInside, true, 'month ' + key + ' icons clipped');
    assert.strictEqual(cell.oneIconLine, true, 'month ' + key + ' icons wrapped');
    assert.strictEqual(cell.noExtra, true, 'month ' + key + ' still has extra marks');
  });

  await showWeek(enthusiast);
  await enthusiast.evaluate(function () {
    var strip = document.querySelector('.pv-week-scroll');
    if (strip) strip.scrollLeft = 0;
    var cal = document.getElementById('pv-cal');
    if (cal) cal.scrollIntoView({ block: 'start' });
  });
  await shotEl(enthusiast, '#pv-cal', path.join(ART, 'checks_week_390.png'));
  await shotEl(enthusiast, '.pv-day[data-date="' + days.TUE + '"] .pv-day-h', path.join(ART, 'checks_week_green_390.png'));
  await shotEl(enthusiast, '.pv-day[data-date="' + days.WED + '"] .pv-day-h', path.join(ART, 'checks_week_amber_390.png'));
  await shotEl(enthusiast, '.pv-day[data-date="' + days.MON + '"] .pv-day-h', path.join(ART, 'checks_week_both_390.png'));

  await showMonth(enthusiast);
  await shotEl(enthusiast, '.pv-cell[data-date="' + days.TUE + '"]', path.join(ART, 'checks_month_green_390.png'));
  await shotEl(enthusiast, '.pv-cell[data-date="' + days.WED + '"]', path.join(ART, 'checks_month_amber_390.png'));
  await shotEl(enthusiast, '.pv-cell[data-date="' + days.MON + '"]', path.join(ART, 'checks_month_both_390.png'));
  const monthPort = await enthusiast.$eval('.pv-month', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.x, y: Math.max(0, r.y), width: r.width, height: Math.min(r.height, 120) };
  });
  await enthusiast.screenshot({ path: path.join(ART, 'checks_month_390.png'), clip: monthPort });

  async function desktopMarks(page) {
    await showWeek(page);
    return page.evaluate(function () {
      function read(day) {
        var head = day.querySelector('.pv-day-h');
        var checks = head.querySelector('.pv-date-checks');
        var today = head.querySelector('.pv-today-label');
        var db = day.getBoundingClientRect();
        var hb = head.getBoundingClientRect();
        var cb = checks ? checks.getBoundingClientRect() : null;
        var tb = today ? today.getBoundingClientRect() : null;
        var next = day.nextElementSibling;
        var nb = next ? next.getBoundingClientRect() : null;
        return {
          hasChecks: !!checks,
          inHeader: !!cb && cb.left >= hb.left - 1 && cb.right <= hb.right + 1 && cb.bottom <= hb.bottom + 1,
          inDay: !!cb && cb.right <= db.right + 1 && hb.right <= db.right + 1,
          clearOfNext: !cb || !nb || cb.right <= nb.left + 1,
          todayOutsideLine: !today || !today.closest('.pv-date-line'),
          todayInHeader: !tb || (tb.right <= hb.right + 1 && tb.bottom <= hb.bottom + 1),
          todayShown: !!(today && getComputedStyle(today).display !== 'none')
        };
      }
      var today = document.querySelector('.pv-day.today');
      var marked = [];
      Array.prototype.forEach.call(document.querySelectorAll('.pv-day .pv-date-checks'), function (box) {
        marked.push(read(box.closest('.pv-day')));
      });
      return { today: read(today), marked: marked };
    });
  }
  for (const width of [860, 1100]) {
    await enthusiast.setViewport({ width: width, height: 900 });
    const desk = await desktopMarks(enthusiast);
    assert.strictEqual(desk.today.todayShown, true, 'Today label at ' + width);
    assert.strictEqual(desk.today.todayOutsideLine, true, 'Today stays off the check line at ' + width);
    assert.strictEqual(desk.today.todayInHeader, true, 'Today label spills at ' + width);
    assert.ok(desk.marked.length >= 3, 'marked days at ' + width);
    desk.marked.forEach(function (row, i) {
      assert.strictEqual(row.inHeader, true, 'checks inside header at ' + width + ' day ' + i);
      assert.strictEqual(row.inDay, true, 'checks inside day at ' + width + ' day ' + i);
      assert.strictEqual(row.clearOfNext, true, 'checks spill at ' + width + ' day ' + i);
    });
    if (desk.today.hasChecks) {
      assert.strictEqual(desk.today.inHeader, true, 'today checks inside header at ' + width);
      assert.strictEqual(desk.today.inDay, true, 'today checks inside day at ' + width);
      assert.strictEqual(desk.today.clearOfNext, true, 'today checks spill at ' + width);
    }
  }
  await enthusiast.setViewport({ width: 860, height: 900 });
  await showWeek(enthusiast);
  await enthusiast.evaluate(function () {
    var day = document.querySelector('.pv-day.today');
    if (day) day.scrollIntoView({ block: 'center', inline: 'center' });
  });
  await shotEl(enthusiast, '.pv-week', path.join(ART, 'checks_week_desktop_860.png'));

  const free = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(free);
  free.on('pageerror', function (err) { errors.push('free ' + err); });
  await free.setViewport(phone);
  await stub(free, {
    id: SELF, email: 'kinisiathletics@gmail.com', membership: 'free_client', intended_plan: 'free_client', display_name: 'Ada Fan'
  }, { user: { id: SELF, email: 'kinisiathletics@gmail.com' } });
  const freeDays = await stamp(free, selfData(SELF));
  await openCalendar(free);
  await assertThreeDays(free, freeDays, '13px', '11px');

  async function bootTrainer(id, membership) {
    const page = await browser.newPage();
    await require('./allow.js').blockLiveSupabase(page);
    page.on('pageerror', function (err) { errors.push(membership + ' ' + err); });
    await page.setViewport(phone);
    await stub(page, {
      id: id, email: 'kinisiathletics@gmail.com', membership: membership, intended_plan: membership, display_name: 'Alex Rivera'
    }, { user: { id: id, email: 'kinisiathletics@gmail.com' } }, roster);
    const trainerDays = await stamp(page, rosterData(id));
    await openCalendar(page);
    await page.waitForFunction(function () {
      var sel = document.getElementById('pv-client');
      return sel && sel.value === 'all' && document.querySelector('.pv-day');
    });
    return { page: page, days: trainerDays };
  }

async function assertTrainer(page, days) {
  await assertThreeDays(page, days, '13px', '11px');
  await openDay(page, days.MON);
  const allRows = await dayRows(page);
  assert.ok(allRows.filter(function (row) { return row.mark === 'green'; }).length >= 4, 'day rows stay per workout');
  assert.ok(allRows.filter(function (row) { return row.mark === 'amber'; }).length >= 3, 'day rows stay per unscheduled workout');
  assert.ok(!allRows.some(function (row) { return row.name.indexOf('Owen') !== -1; }));
  await closeSheet(page);
  await showMonth(page);
  const crowd = await layout(page, days, 'month');
  assert.strictEqual(crowd.month.both.oneIconLine, true);
  assert.strictEqual(crowd.month.both.iconsInside, true);
  assert.strictEqual(crowd.month.both.checksInside, true);
  await showWeek(page);
  const hidden = await page.$eval('#pv-cal', function (el) { return el.textContent; });
  assert.strictEqual(hidden.indexOf('Owen'), -1);
  assert.ok(hidden.indexOf('Mia') !== -1 || hidden.indexOf('Nina') !== -1);

  await page.select('#pv-client', MIA);
  await page.waitForFunction(function (id) {
    var sel = document.getElementById('pv-client');
    var today = document.querySelector('.pv-day');
    return sel && sel.value === id && today && today.textContent.indexOf('Owen') === -1;
  }, {}, MIA);
  await assertThreeDays(page, days, '13px', '11px');
  await openDay(page, days.MON);
  const miaRows = await dayRows(page);
  assert.ok(miaRows.every(function (row) { return row.name.indexOf('Mia') === 0 || row.name.indexOf('Owen') === -1; }));
  assert.ok(!miaRows.some(function (row) { return row.name.indexOf('Owen') !== -1 || row.name.indexOf('Nina') !== -1 || row.name === 'Morning lift'; }));
  assert.strictEqual(miaRows.filter(function (row) { return row.mark === 'green'; }).length, 2);
  assert.strictEqual(miaRows.filter(function (row) { return row.mark === 'amber'; }).length, 1);
  assert.ok(miaRows.some(function (row) { return row.mark === ''; }));
  await closeSheet(page);
  await showMonth(page);
  const miaMonth = await layout(page, days, 'month');
  ['both', 'green', 'amber'].forEach(function (key) {
    assert.strictEqual(miaMonth.month[key].iconsBelow, true, 'single client month ' + key);
    assert.strictEqual(miaMonth.month[key].checksInside, true, 'single client month ' + key);
    assert.strictEqual(miaMonth.month[key].height, 40, 'single client month ' + key);
  });
  await showWeek(page);

  await page.select('#pv-client', '');
  await page.waitForFunction(function () {
    var sel = document.getElementById('pv-client');
    return sel && sel.value === '' && document.querySelector('.pv-day');
  });
  await assertThreeDays(page, days, '13px', '11px');
  const mine = await page.$eval('#pv-cal', function (el) { return el.textContent; });
  assert.strictEqual(mine.indexOf('Mia'), -1);
  assert.strictEqual(mine.indexOf('Owen'), -1);
}

  const trainer = await bootTrainer(TRAINER, 'trainer');
  await assertTrainer(trainer.page, trainer.days);
  const master = await bootTrainer(MASTER, 'master_trainer');
  await assertTrainer(master.page, master.days);

  assert.deepStrictEqual(errors, []);
  console.log('DATE CHECKS OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
