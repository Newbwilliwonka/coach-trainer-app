// Speed Skills Sessions page, access, send, calendar sheet, and client view.
// Stubbed auth. No live database.
// node tests/speed-skills-sessions-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const SITE = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';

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
  drill('dddddddd-dddd-4ddd-8ddd-ddddddddddd2', 'Shuttle'),
  drill('dddddddd-dddd-4ddd-8ddd-ddddddddddd3', 'L drill')
];
const SESSION = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  name: 'Speed day',
  sortOrder: 0,
  drillIds: [DRILLS[1].id, DRILLS[0].id, DRILLS[2].id],
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z'
};
const COPY = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  name: 'Speed day',
  drills: DRILLS.map(function (row) { return { id: row.id, name: row.name, unit: row.unit, data: row.data }; }),
  sourceTrainerId: 'trainer',
  createdAt: '2026-12-02T00:00:00Z'
};

async function open(browser, membership, extra) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(function (membership, drills, session, copy, extra) {
    console.log('stub init');
    var current;
    function patch(api) {
      if (!api || api.__ss) return api;
      api.__ss = true;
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
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve(drills); };
      api.drillSessions = function () { return Promise.resolve(membership === 'master_trainer' ? [session] : []); };
      api.drillSessionCopies = function () { return Promise.resolve(extra && extra.copy ? [copy] : []); };
      api.saveDrillSession = function (row) { window.__savedSession = row; return Promise.resolve(session.id); };
      api.reorderDrillSessions = function () { return Promise.resolve(true); };
      api.deleteDrillSession = function () { return Promise.resolve(true); };
      api.sendDrillSession = function () { return Promise.resolve({ name: 'Speed day', count: 1 }); };
      api.roster = function () {
        return Promise.resolve({ role: 'trainer', clients: [
          { id: 'c1', name: 'Ada Rivera', plan: 'Enthusiast' },
          { id: 'c2', name: 'Sam Pike', plan: 'Free Client' }
        ] });
      };
      api.programEntries = function () {
        return Promise.resolve(extra && extra.scheduled ? [{
          local_id: 'sess1', owner_id: 'allow-test', workout_name: 'Speed day',
          items: [{ source: 'drill_session', sessionId: session.id, drills: copy.drills }]
        }] : []);
      };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () { return Promise.resolve({ connected: false }); };
      api.loadDrillHistory = function () { return Promise.resolve({ sessions: [], drills: [], players: [], tries: [] }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, membership, DRILLS, SESSION, COPY, extra || {});
  return page;
}

(async () => {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const master = await open(browser, 'master_trainer');
  await master.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#speed-skills-open');
  assert.strictEqual(await master.$('#saved-drills-label'), null);
  await master.click('#speed-skills-open');
  await master.waitForSelector('#saved-sessions');
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Speed Skills');
  assert.ok(await master.$('#session-new'));
  assert.ok(await master.$('#drill-new'));
  assert.ok((await master.$eval('#saved-sessions', function (el) { return el.innerText; })).indexOf('Speed day') !== -1);
  assert.ok(await master.$('#saved-drills .drill-row'));
  await master.click('#session-new');
  await master.waitForSelector('#session-save');
  await master.click('#session-save');
  await master.waitForSelector('#session-save-error');
  assert.strictEqual(await master.$eval('#session-save-error', function (el) { return el.textContent; }), 'Name this session.');
  await master.click('#back');
  await master.waitForSelector('#saved-sessions');
  await master.click('[data-a="session-view"]');
  await master.waitForSelector('#session-view');
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Speed day');
  assert.strictEqual(await master.$eval('.ss-of', function (el) { return el.textContent; }), '1 of 3');
  await master.click('#session-next');
  await master.waitForFunction(function () { return document.querySelector('.ss-of') && document.querySelector('.ss-of').textContent === '2 of 3'; });
  await master.click('#back');
  await master.waitForSelector('#saved-sessions');
  await master.click('#session-calendar');
  await master.waitForSelector('#pv-root');
  await master.click('#back');
  await master.waitForSelector('#saved-sessions');
  await master.click('#session-send');
  await master.waitForSelector('#send-go');
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Send sessions');
  assert.strictEqual(await master.$$eval('.pick.on', function (nodes) { return nodes.length; }), 0);
  assert.strictEqual(master.__errors.length, 0, master.__errors.join('\n'));
  await master.close();

  const trainer = await open(browser, 'trainer');
  await trainer.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await trainer.waitForSelector('#speed-skills-open');
  await trainer.click('#speed-skills-open');
  await trainer.waitForSelector('#level-note');
  assert.strictEqual(await trainer.evaluate(function () { return location.hash; }), '#/workouts');
  await trainer.goto(SITE + '#/drills');
  await trainer.waitForSelector('#level-note');
  await trainer.goto(SITE + '#/drills/' + DRILLS[0].id + '/run');
  await trainer.waitForSelector('#level-note');
  await trainer.close();

  const client = await open(browser, 'free_client', { copy: true });
  await client.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await client.waitForSelector('#received-sessions');
  assert.ok((await client.$eval('#received-sessions-label', function (el) { return el.textContent; })).indexOf('Speed Skills from your trainer') !== -1);
  assert.strictEqual(await client.$('#received-sessions [data-a="session-edit"]'), null);
  assert.strictEqual(await client.$('#received-sessions [data-a="session-run"]'), null);
  await client.click('#received-sessions [data-a="session-received"]');
  await client.waitForSelector('#session-view');
  assert.strictEqual(await client.$eval('#title', function (el) { return el.textContent; }), 'Speed day');
  await client.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run');
  await client.waitForSelector('#level-note');
  await client.goto(SITE + '#/drills/new');
  await client.waitForSelector('#level-note');
  await client.goto(SITE + '#/drills/received/cccccccc-cccc-4ccc-8ccc-cccccccccccc/view');
  await client.waitForFunction(function () { return document.body.innerText.indexOf('was not found') !== -1; });
  await client.close();

  const fan = await open(browser, 'enthusiast', { copy: true, scheduled: true });
  await fan.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await fan.waitForSelector('#received-sessions .session-view');
  await fan.goto(SITE + '#/drills/scheduled/allow-test/sess1/view');
  await fan.waitForSelector('#session-view');
  assert.strictEqual(await fan.$('#drill-run'), null);
  await fan.goto(SITE + '#/drills/sessions/new');
  await fan.waitForSelector('#level-note');
  await fan.close();

  await browser.close();
  console.log('SPEED SKILLS SESSIONS UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
