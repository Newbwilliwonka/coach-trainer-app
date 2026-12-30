// Enthusiast held uploads must not re-save a trainer session or circuit.
// Stubbed auth. No live database.
// node tests/speed-skills-held-upload.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const SITE = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const DAY = '2026-12-29';

(async () => {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(function (user, day) {
    var current;
    function patch(api) {
      if (!api || api.__held) return api;
      api.__held = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve({ user: { id: user, email: 'fan@example.com' } }); };
      api.freshSession = api.session;
      api.profile = function () {
        return Promise.resolve({
          id: user, email: 'fan@example.com', membership: 'enthusiast',
          intended_plan: 'enthusiast', display_name: 'Fan', access_approved: true
        });
      };
      api.accountPull = function () { return Promise.resolve({ workouts: [], drops: [] }); };
      api.accountImport = function () { return Promise.resolve({ workouts: [] }); };
      api.accountPush = function () { return Promise.resolve({ ok: true }); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.drillSessions = function () { return Promise.resolve([]); };
      api.drillSessionCopies = function () { return Promise.resolve([]); };
      api.programEntries = function () {
        return Promise.resolve([{
          local_id: 'sess1', owner_id: user, workout_local_id: 'sess-src', workout_name: 'Speed day',
          items: [{ source: 'drill_session', sessionId: 'sess-src', drills: [] }],
          day: day, starts_at: '09:00', ends_at: '10:00', presence: 'trainer',
          updated_at: '2026-12-20T12:00:00Z'
        }]);
      };
      api.saveProgramEntry = function (row) {
        window.__saved = (window.__saved || []).concat([row && row.id]);
        return Promise.resolve(true);
      };
      api.deleteProgramEntry = function (owner, id) {
        window.__deleted = (window.__deleted || []).concat([id]);
        return Promise.resolve(true);
      };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () { return Promise.resolve({ connected: false }); };
      api.shareSetting = function () { return Promise.resolve({ on: true, enthusiast: true, linked: true }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, USER, DAY);

  await page.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.evaluate(function (user, day) {
    var pending = {
      id: 'sess1', ownerId: user, workoutId: 'sess-src', workoutName: 'Speed day',
      items: [{ source: 'drill_session', sessionId: 'sess-src', drills: [] }],
      date: day, start: '11:00', end: '12:00', presence: 'trainer',
      updatedAt: Date.now(), pending: true, synced: true
    };
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    data.programs = [pending];
    data.programDrops = { gone1: { at: Date.now(), ownerId: user } };
    localStorage.setItem('wb.data.v1', JSON.stringify(data));
    var hold = {};
    hold[user] = {
      userId: user,
      workouts: [],
      programs: [pending],
      programDrops: { gone1: { at: Date.now(), ownerId: user } },
      sessions: [],
      queue: []
    };
    localStorage.setItem('wb.signOutHold.v1', JSON.stringify(hold));
    window.__saved = [];
    window.__deleted = [];
  }, USER, DAY);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#calendar-open');
  await page.waitForFunction(function () { return (window.__deleted || []).indexOf('gone1') !== -1; });
  await page.click('#calendar-open');
  await page.waitForSelector('#pv-root');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Speed day') !== -1; });
  const result = await page.evaluate(function () {
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    var row = (data.programs || []).filter(function (item) { return item && item.id === 'sess1'; })[0] || null;
    return {
      saved: window.__saved || [],
      deleted: window.__deleted || [],
      start: row && row.start,
      pending: !!(row && row.pending),
      text: document.body.innerText
    };
  });
  assert.deepStrictEqual(result.saved, []);
  assert.ok(result.deleted.indexOf('gone1') !== -1);
  assert.strictEqual(result.start, '09:00');
  assert.strictEqual(result.pending, false);
  assert.ok(result.text.indexOf('9–10 AM') !== -1 || result.text.indexOf('9-10 AM') !== -1 || result.text.indexOf('09:00') !== -1);
  await page.close();

  const master = await browser.newPage();
  await master.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await master.evaluateOnNewDocument(function (user, day) {
    var current;
    window.__profileWait = new Promise(function (resolve) { window.__releaseProfile = resolve; });
    function patch(api) {
      if (!api || api.__held) return api;
      api.__held = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve({ user: { id: user, email: 'coach@example.com' } }); };
      api.freshSession = api.session;
      api.profile = function () {
        return window.__profileWait.then(function () {
          return {
            id: user, email: 'coach@example.com', membership: 'master_trainer',
            intended_plan: 'master_trainer', display_name: 'Coach Lee', access_approved: true
          };
        });
      };
      api.accountPull = function () { return Promise.resolve({ workouts: [], drops: [] }); };
      api.accountImport = function () { return Promise.resolve({ workouts: [] }); };
      api.accountPush = function () { return Promise.resolve({ ok: true }); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.drillSessions = function () { return Promise.resolve([]); };
      api.drillSessionCopies = function () { return Promise.resolve([]); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.saveProgramEntry = function (row) {
        window.__saved = (window.__saved || []).concat([row && row.id]);
        return Promise.resolve(true);
      };
      api.deleteProgramEntry = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () { return Promise.resolve({ connected: false }); };
      api.roster = function () { return Promise.resolve({ role: 'trainer', clients: [] }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, USER, DAY);
  await master.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await master.evaluate(function (user, day) {
    var pending = {
      id: 'sess1', ownerId: user, workoutId: 'sess-src', workoutName: 'Speed day',
      items: [{ source: 'drill_session', sessionId: 'sess-src', drills: [] }],
      date: day, start: '11:00', end: '12:00', presence: 'trainer',
      updatedAt: Date.now(), pending: true, synced: true
    };
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    data.programs = [pending];
    localStorage.setItem('wb.data.v1', JSON.stringify(data));
    var hold = {};
    hold[user] = { userId: user, workouts: [], programs: [pending], programDrops: {}, sessions: [], queue: [] };
    localStorage.setItem('wb.signOutHold.v1', JSON.stringify(hold));
    window.__saved = [];
  }, USER, DAY);
  await master.reload({ waitUntil: 'domcontentloaded' });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  const held = await master.evaluate(function () {
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    var row = (data.programs || []).filter(function (item) { return item && item.id === 'sess1'; })[0] || null;
    return { saved: window.__saved || [], pending: !!(row && row.pending), start: row && row.start };
  });
  assert.deepStrictEqual(held.saved, []);
  assert.strictEqual(held.pending, true);
  assert.strictEqual(held.start, '11:00');
  await master.evaluate(function () { window.__releaseProfile(); });
  await master.waitForSelector('#calendar-open');
  await master.click('#calendar-open');
  await master.waitForFunction(function () { return (window.__saved || []).indexOf('sess1') !== -1; });
  await master.close();
  await browser.close();
  console.log('SPEED SKILLS HELD UPLOAD OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
