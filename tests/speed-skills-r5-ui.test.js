// Round 5 calendar locks and multi-drill End session.
// Stubbed auth. No live database.
// node tests/speed-skills-r5-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const SITE = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const DAY = (function () {
  var now = new Date();
  var m = now.getMonth() + 1;
  var d = now.getDate();
  return now.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
})();

function drill(id, name) {
  return {
    id: id, name: name, unit: 'imperial', sort_order: 0, created_at: '2026-12-01T00:00:00Z',
    data: {
      cones: [{ n: 1, x: 12, y: 36 }, { n: 2, x: 28, y: 36 }, { n: 3, x: 28, y: 22 }],
      segments: [
        { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: '' },
        { from: 2, to: 3, distance: 20, distanceUnit: 'yd', angle: 90, side: 'left', event: '' }
      ],
      start: 'left', word: 'lap'
    }
  };
}
const DRILLS = [
  drill('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', 'Pro agility'),
  drill('dddddddd-dddd-4ddd-8ddd-ddddddddddd2', 'Shuttle')
];
const SESSION = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  name: 'Speed day',
  sortOrder: 0,
  drillIds: [DRILLS[1].id, DRILLS[0].id],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z'
};

async function open(browser, membership, extra) {
  const page = await browser.newPage();
  page.__errors = [];
  page.on('pageerror', function (err) { page.__errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(function (membership, drills, session, extra) {
    var current;
    function patch(api) {
      if (!api || api.__r5) return api;
      api.__r5 = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve({ user: { id: 'allow-test', email: 'coach@example.com' } }); };
      api.profile = function () {
        return Promise.resolve({
          id: 'allow-test', email: 'coach@example.com', membership: membership,
          intended_plan: membership, display_name: 'Coach Lee', access_approved: true
        });
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () {
        return Promise.resolve(membership === 'master_trainer' ? [{
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Boot Camp',
          data: { stations: [{ id: 'st1' }], order: ['st1'], clients: [], clock: { workSec: 30, moveSec: 10, rounds: 1 } }
        }] : []);
      };
      api.drills = function () { return Promise.resolve(membership === 'master_trainer' ? drills : []); };
      api.drillSessions = function () { return Promise.resolve(membership === 'master_trainer' ? [session] : []); };
      api.drillSessionCopies = function () { return Promise.resolve([]); };
      api.roster = function () { return Promise.resolve({ role: 'trainer', clients: [{ id: 'c1', name: 'Ada Rivera', plan: 'Enthusiast' }] }); };
      api.programEntries = function () { return Promise.resolve(extra && extra.entries ? extra.entries : []); };
      api.saveProgramEntry = function (row) { window.__savedEntries = (window.__savedEntries || []).concat([row]); return Promise.resolve(true); };
      api.deleteProgramEntry = function (owner, id) { window.__deleted = (window.__deleted || []).concat([{ owner: owner, id: id }]); return Promise.resolve(true); };
      api.circuitGuestPlacements = function () {
        return Promise.resolve(extra && extra.guest ? [{
          placement_id: 'boot1', day: extra.day, starts_at: '09:00', ends_at: '10:00',
          circuit_name: 'Boot Camp', trainer_name: 'Coach'
        }] : []);
      };
      api.circuitGuestRemove = function (placement) { window.__left = placement; return Promise.resolve(true); };
      api.circuitGuestView = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () { return Promise.resolve({ connected: false }); };
      api.shareSetting = function () { return Promise.resolve({ on: true, enthusiast: membership === 'enthusiast', linked: membership === 'enthusiast' }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, membership, DRILLS, SESSION, Object.assign({ day: DAY }, extra || {}));
  return page;
}

async function seed(page, programs) {
  await page.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.evaluate(function (programs, drills) {
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    data.workouts = data.workouts || [];
    if (!data.workouts.length) {
      data.workouts.push({ id: 'w1', name: 'Morning lift', items: [{ name: 'Press', sets: 1 }] });
    }
    data.programs = programs;
    localStorage.setItem('wb.data.v1', JSON.stringify(data));
  }, programs);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForSelector('#pv-root');
}

function sessionEntry() {
  return {
    id: 'sess1', ownerId: 'allow-test', workoutId: SESSION.id, workoutName: 'Speed day',
    items: [{ source: 'drill_session', sessionId: SESSION.id, drills: DRILLS }],
    date: DAY, start: '09:00', end: '10:00', presence: 'solo', updatedAt: Date.now()
  };
}
function circuitEntry() {
  return {
    id: 'bootOwn', ownerId: 'allow-test', workoutId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', workoutName: 'Boot Camp',
    items: [{ source: 'circuit', circuitId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }],
    date: DAY, start: '08:00', end: '09:00', presence: 'solo', updatedAt: Date.now()
  };
}

(async () => {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const fan = await open(browser, 'enthusiast', { guest: true, entries: [{
    local_id: 'sess1', owner_id: 'allow-test', workout_local_id: SESSION.id, workout_name: 'Speed day',
    items: sessionEntry().items, day: DAY, starts_at: '09:00', ends_at: '10:00', presence: 'solo'
  }] });
  await seed(fan, [sessionEntry()]);
  await fan.waitForSelector('[data-open-session="sess1"]');
  await fan.click('[data-day="' + DAY + '"]');
  await fan.waitForSelector('[data-open-entry="sess1"]');
  await fan.click('[data-open-entry="sess1"]');
  await fan.waitForSelector('#pv-day-sheet');
  const fanSession = await fan.$eval('#pv-day-sheet', function (el) { return el.innerText; });
  assert.ok(fanSession.indexOf('View') !== -1);
  assert.ok(fanSession.indexOf('Remove') !== -1);
  assert.ok(fanSession.indexOf('Save times') === -1);
  assert.ok(fanSession.indexOf('Solo or Trainer present') === -1);
  assert.ok(fanSession.indexOf('Run') === -1);
  assert.strictEqual(await fan.$('#pv-day-sheet input[type="time"]'), null);
  assert.strictEqual(await fan.$('[data-drag="sess1"]'), null);
  await fan.click('[data-sheet="remove"]');
  await fan.waitForFunction(function () {
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    return !(data.programs || []).some(function (row) { return row && row.id === 'sess1'; });
  });

  await seed(fan, []);
  await fan.waitForFunction(function () { return document.body.innerText.indexOf('Boot Camp') !== -1; });
  await fan.click('[data-day="' + DAY + '"]');
  await fan.waitForSelector('[data-open-entry]');
  await fan.evaluate(function () {
    var row = Array.prototype.find.call(document.querySelectorAll('[data-open-entry]'), function (el) {
      return (el.getAttribute('aria-label') || '').indexOf('Boot Camp') !== -1;
    });
    row.click();
  });
  await fan.waitForSelector('#pv-day-sheet');
  const fanCircuit = await fan.$eval('#pv-day-sheet', function (el) { return el.innerText; });
  assert.ok(fanCircuit.indexOf('View') !== -1);
  assert.ok(fanCircuit.indexOf('Remove') !== -1);
  assert.ok(fanCircuit.indexOf('Save times') === -1);
  assert.strictEqual(await fan.$('#pv-day-sheet input[type="time"]'), null);
  await fan.click('[data-sheet="remove"]');
  await fan.waitForFunction(function () { return window.__left === 'boot1'; });
  await fan.close();

  const master = await open(browser, 'master_trainer', { entries: [
    { local_id: 'sess1', owner_id: 'allow-test', workout_local_id: SESSION.id, workout_name: 'Speed day', items: sessionEntry().items, day: DAY, starts_at: '09:00', ends_at: '10:00', presence: 'solo' },
    { local_id: 'bootOwn', owner_id: 'allow-test', workout_local_id: circuitEntry().workoutId, workout_name: 'Boot Camp', items: circuitEntry().items, day: DAY, starts_at: '08:00', ends_at: '09:00', presence: 'solo' }
  ] });
  await seed(master, [sessionEntry(), circuitEntry()]);
  await master.waitForSelector('[data-open-session="sess1"]');
  const icons = await master.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('.pv-session .pv-ico'), function (el) { return el.className; });
  });
  assert.ok(icons.length >= 2);
  icons.forEach(function (name) { assert.ok(name.indexOf('trainer') !== -1, name); });
  await master.click('[data-day="' + DAY + '"]');
  await master.waitForSelector('[data-open-entry="sess1"]');
  await master.click('[data-open-entry="sess1"]');
  await master.waitForSelector('#pv-day-sheet [data-run]');
  const masterSheet = await master.$eval('#pv-day-sheet', function (el) { return el.innerText; });
  assert.ok(masterSheet.indexOf('View') !== -1);
  assert.ok(masterSheet.indexOf('Run') !== -1);
  assert.ok(masterSheet.indexOf('Solo or Trainer present') === -1);
  await master.click('[data-sheet="cancel"], #pv-sheet');
  await master.evaluate(function () {
    var close = document.querySelector('#pv-sheet');
    if (close) close.click();
  });

  await master.goto(SITE + '#/programs', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#pv-root');
  await master.evaluate(function (day) {
    document.querySelector('[data-day="' + day + '"]').click();
  }, DAY);
  await master.waitForSelector('[data-sheet="add-day"], #pv-day-sheet');
  const addBtn = await master.$('[data-sheet="add-day"]');
  await addBtn.click();
  await master.waitForSelector('[data-pick="' + SESSION.id + '"]');
  assert.ok(await master.$('.pv-presence'));
  await master.click('[data-pick="cccccccc-cccc-4ccc-8ccc-cccccccccccc"]');
  await master.waitForFunction(function () { return !document.querySelector('.pv-presence'); });
  await master.click('[data-pick="' + SESSION.id + '"]');
  await master.waitForFunction(function () { return !document.querySelector('.pv-presence'); });
  await master.click('[data-pick]');
  await master.waitForSelector('.pv-presence');

  await master.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await master.$eval('#ss-complete', function (el) { return el.textContent; }), 'End session');
  assert.ok((await master.evaluate(function () { return document.body.innerText; })).indexOf('Next drill') === -1);
  await master.click('[data-pool="0"]');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  assert.strictEqual(await master.$eval('#ss-complete', function (el) { return el.textContent; }), 'End session');
  const thumbBox = await master.evaluate(function () {
    var svg = document.querySelector('#ss-thumbs .ss-thumb .ss-thumb-svg');
    var btn = document.querySelector('#ss-thumbs button.ss-thumb');
    var box = svg.getBoundingClientRect();
    var btnBox = btn.getBoundingClientRect();
    return {
      w: Math.round(box.width),
      h: Math.round(box.height),
      btnH: Math.round(btnBox.height),
      gap: getComputedStyle(document.getElementById('ss-thumbs')).gap
    };
  });
  assert.deepStrictEqual({ w: thumbBox.w, h: thumbBox.h, gap: thumbBox.gap }, { w: 64, h: 64, gap: '12px' });
  assert.ok(thumbBox.btnH >= 64, 'thumbnail button is not squashed');
  await master.click('[data-drill-thumb="0"]');
  assert.strictEqual(await master.$eval('#drill-run', function (el) { return el.getAttribute('data-screen'); }), 'run');
  await master.click('[data-drill-thumb="1"]');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await master.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'Pro agility');
  assert.strictEqual(await master.evaluate(function () { return window.scrollY || window.pageYOffset || 0; }), 0);
  assert.ok(await master.$('#ss-grid canvas'));
  master.on('dialog', async function (dialog) {
    assert.strictEqual(dialog.message(), 'End session? Logged tries will be saved.');
    await dialog.dismiss();
  });
  await master.click('#ss-complete');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  await master.close();

  const single = await open(browser, 'master_trainer');
  await single.goto(SITE + '#/drills/' + DRILLS[0].id + '/run', { waitUntil: 'domcontentloaded' });
  await single.waitForSelector('#ss-ready');
  await single.click('[data-pool="0"]');
  await single.click('#ss-ready');
  await single.waitForSelector('#ss-complete');
  assert.strictEqual(await single.$eval('#ss-complete', function (el) { return el.textContent; }), 'Drill complete');
  assert.strictEqual(await single.$('[data-drill-thumb]'), null);
  await single.close();

  assert.deepStrictEqual(fan.__errors, []);
  assert.deepStrictEqual(master.__errors, []);
  assert.deepStrictEqual(single.__errors, []);
  await browser.close();
  console.log('SPEED SKILLS R5 UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
