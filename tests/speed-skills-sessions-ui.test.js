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
const SESSION2 = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  name: 'Ladder session',
  sortOrder: 1,
  drillIds: [DRILLS[2].id],
  createdAt: '2026-12-02T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z'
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
      api.drills = function () { return Promise.resolve(extra && extra.drills ? extra.drills : drills); };
      api.drillSessions = function () { return Promise.resolve(membership === 'master_trainer' ? [session, extra && extra.session2 ? extra.session2 : session] : []); };
      api.drillSessionCopies = function () {
        window.__copyPulls = (window.__copyPulls || 0) + 1;
        var fail = window.__copyFail;
        try { if (sessionStorage.getItem('wb.testCopyFail') === '1') fail = true; } catch (e) {}
        if (fail) return Promise.reject(new Error('Could not load sessions'));
        return Promise.resolve(extra && extra.copy ? [copy] : []);
      };
      api.saveDrillSession = function (row) {
        window.__savedSession = row;
        window.__sessionSaves = (window.__sessionSaves || 0) + 1;
        if (window.__rejectSession) return Promise.reject(new Error('Pick at least one drill.'));
        return Promise.resolve(session.id);
      };
      api.saveDrillRun = function (payload) {
        window.__savedRuns = window.__savedRuns || [];
        window.__savedRuns.push(payload);
        return Promise.resolve('run-1');
      };
      api.reorderDrillSessions = function () {
        if (window.__failReorder) return Promise.reject(new Error('no'));
        return Promise.resolve(true);
      };
      api.deleteDrillSession = function () {
        if (window.__failDelete) return Promise.reject(new Error('no'));
        return Promise.resolve(true);
      };
      api.sendDrillSession = function (deliveries, sessionId) {
        window.__sessionSends = window.__sessionSends || [];
        window.__sessionSends.push({ deliveries: deliveries, sessionId: sessionId });
        var wait = window.__sendWait;
        if (window.__holdSession && String(sessionId) !== String(window.__holdSession)) wait = null;
        var fail = window.__failSession && String(sessionId) === String(window.__failSession);
        if (wait) {
          return wait.then(function () {
            if (window.__failSession && String(sessionId) === String(window.__failSession)) {
              return Promise.reject(new Error('Could not send'));
            }
            return { name: 'Speed day', count: 1 };
          });
        }
        if (fail) return Promise.reject(new Error('Could not send'));
        return Promise.resolve({ name: 'Speed day', count: 1 });
      };
      api.roster = function () {
        return Promise.resolve({ role: 'trainer', clients: [
          { id: 'c1', name: 'Ada Rivera', plan: 'Enthusiast' },
          { id: 'c2', name: 'Sam Pike', plan: 'Free Client' }
        ] });
      };
      api.programEntries = function () {
        try {
          var stored = sessionStorage.getItem('wb.testProgramRows');
          if (stored) return Promise.resolve(JSON.parse(stored));
        } catch (e) {}
        if (window.__programRows) return Promise.resolve(window.__programRows);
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
  }, membership, DRILLS, SESSION, COPY, Object.assign({ session2: SESSION2 }, extra || {}));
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
  assert.strictEqual(await master.evaluate(function () { return document.body.classList.contains('r5-send'); }), true);
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function () {
    window.__sessionSends = [];
    window.__sendWait = new Promise(function (resolve) { window.__releaseSend = resolve; });
  });
  await master.click('#send-go');
  await master.click('#send-go');
  await master.waitForFunction(function () { return (window.__sessionSends || []).length >= 1; });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends.length; }), 1);
  await master.evaluate(function () { window.__releaseSend(); window.__sendWait = null; });
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends.length; }), 2);

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
  }, SESSION2.id);
  await master.click('#send-go');
  await master.waitForSelector('#send-fail');
  assert.strictEqual(await master.$eval('#send-fail', function (el) { return el.textContent; }), 'Sent 1 session. Could not send Ladder session.');
  const firstPass = await master.evaluate(function () { return window.__sessionSends.slice(); });
  assert.strictEqual(firstPass.length, 2);
  await master.evaluate(function () { window.__failSession = ''; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });
  const retry = await master.evaluate(function () { return window.__sessionSends.slice(); });
  assert.strictEqual(retry.length, 3);
  assert.strictEqual(retry[2].sessionId, SESSION2.id);
  assert.deepStrictEqual(retry[2].deliveries.map(function (row) { return row.id; }), firstPass[1].deliveries.map(function (row) { return row.id; }));

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
  }, SESSION2.id);
  await master.click('#send-go');
  await master.waitForSelector('#send-fail');
  const beforeChange = await master.evaluate(function () { return window.__sessionSends.slice(); });
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.evaluate(function () { window.__failSession = ''; window.__sessionSends = []; });
  await master.click('#send-go');
  await new Promise(function (resolve) { setTimeout(resolve, 300); });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends.length; }), 0);
  assert.strictEqual(beforeChange.length, 2);

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
  }, SESSION2.id);
  await master.click('#send-go');
  await master.waitForSelector('#send-fail');
  const beforeAdd = await master.evaluate(function () { return window.__sessionSends.slice(); });
  await master.click('[data-pick-client="c2"]');
  await master.evaluate(function () { window.__failSession = ''; window.__sessionSends = []; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });
  const added = await master.evaluate(function () { return window.__sessionSends.slice(); });
  const speedAdd = added.filter(function (row) { return row.sessionId === SESSION.id; });
  const ladderAdd = added.filter(function (row) { return row.sessionId === SESSION2.id; });
  assert.strictEqual(speedAdd.length, 1);
  assert.deepStrictEqual(speedAdd[0].deliveries.map(function (row) { return row.clientId; }), ['c2']);
  assert.strictEqual(ladderAdd.length, 1);
  assert.deepStrictEqual(ladderAdd[0].deliveries.map(function (row) { return row.clientId; }).sort(), ['c1', 'c2']);
  assert.strictEqual(ladderAdd[0].deliveries.filter(function (row) { return row.clientId === 'c1'; })[0].id, beforeAdd[1].deliveries[0].id);

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function () {
    window.__sessionSends = [];
    window.__failSession = '';
    window.__sendWait = new Promise(function (resolve) { window.__releaseSend = resolve; });
  });
  await master.click('#send-go');
  await master.waitForFunction(function () { return (window.__sessionSends || []).length === 1; });
  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.click('#send-go');
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends.length; }), 1);
  await master.evaluate(function () { window.__releaseSend(); window.__sendWait = null; });
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
  }, SESSION2.id);
  await master.click('#send-go');
  await master.waitForSelector('#send-fail');
  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function () { window.__failSession = ''; window.__sessionSends = []; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return (window.__sessionSends || []).length === 1; });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends[0].sessionId; }), SESSION.id);

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
  }, SESSION2.id);
  await master.click('#send-go');
  await master.waitForSelector('#send-fail');
  const deliveredSession = await master.evaluate(function () { return window.__sessionSends[0].deliveries[0].id; });
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.evaluate(function () { window.__failSession = ''; window.__sessionSends = []; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends.length; }), 1);
  assert.strictEqual(await master.evaluate(function () { return window.__sessionSends[0].sessionId; }), SESSION2.id);
  await master.click('[data-pick-session="' + SESSION2.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.evaluate(function () { window.__sessionSends = []; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return document.getElementById('send-go') && document.getElementById('send-go').textContent === 'Sent'; });
  const resentSession = await master.evaluate(function () { return window.__sessionSends.slice(); });
  assert.ok(resentSession.every(function (row) { return row.deliveries.every(function (item) { return item.id === deliveredSession; }); }));

  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function () {
    window.__sessionSends = [];
    window.__failSession = '';
    window.__sendWait = new Promise(function (resolve) { window.__releaseSend = resolve; });
  });
  await master.click('#send-go');
  await master.waitForFunction(function () { return (window.__sessionSends || []).length === 1; });
  const inflightCopy = await master.evaluate(function () { return window.__sessionSends[0].deliveries[0].id; });
  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#session-send');
  await master.click('#session-send');
  await master.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await master.evaluate(function () { window.__releaseSend(); window.__sendWait = null; });
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  await master.click('[data-pick-session="' + SESSION.id + '"]');
  await master.click('[data-pick-client="c1"]');
  await master.evaluate(function () { window.__sessionSends = []; });
  await master.click('#send-go');
  await master.waitForFunction(function () { return document.getElementById('send-go') && (document.getElementById('send-go').textContent === 'Sent' || (window.__sessionSends || []).length === 1); });
  const afterReturn = await master.evaluate(function () { return window.__sessionSends.slice(); });
  assert.ok(afterReturn.every(function (row) { return row.deliveries.every(function (item) { return item.id === inflightCopy; }); }));
  await master.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#calendar-open');
  await master.click('#calendar-open');
  await master.waitForSelector('#pv-root');
  await master.click('#back');
  await master.waitForSelector('#saved-workouts-label');
  assert.strictEqual(await master.evaluate(function () { return location.hash; }), '#/workouts');

  async function finishTry(page) {
    await page.click('#ss-go');
    await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
  }
  await master.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  await master.click('[data-pool="0"]');
  await master.click('[data-pool="0"]');
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.waitForFunction(function () { return document.getElementById('ss-tries-n').textContent === '1'; });
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForFunction(function () { return document.querySelector('.ss-watch-name') && document.querySelector('.ss-watch-name').textContent === 'Sam Pike'; });
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await master.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'Pro agility');
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await master.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'L drill');
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="summary"]');
  await master.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  const saved = await master.evaluate(function () { return window.__savedRuns[0]; });
  assert.strictEqual(saved.drills.length, 3);
  assert.strictEqual(saved.players.length, 2);
  assert.strictEqual(saved.players[0].displayName, 'Ada Rivera');
  assert.strictEqual(saved.players[0].lineOrder, 1);
  assert.strictEqual(saved.players[1].displayName, 'Sam Pike');
  assert.strictEqual(saved.players[1].lineOrder, 2);
  [1, 2, 3].forEach(function (pos) {
    const tries = saved.tries.filter(function (row) { return row.drillPosition === pos; });
    assert.strictEqual(tries.length, 2, 'drill ' + pos);
    assert.strictEqual(tries[0].lineOrder, 1);
    assert.strictEqual(tries[1].lineOrder, 2);
  });

  await master.evaluate(function () { window.__savedRuns = []; });
  await master.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#saved-sessions');
  await master.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  await master.click('[data-pool="0"]');
  await master.click('[data-pool="0"]');
  await master.click('#ss-manual');
  await master.waitForSelector('#ss-manual-name');
  await master.type('#ss-manual-name', 'Temp Kid');
  await master.click('#ss-manual-add');
  await master.waitForFunction(function () { return document.body.innerText.indexOf('Temp Kid') !== -1; });
  await master.click('[data-drop="2"]');
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  const grip = await master.$eval('#ss-line-edit [data-line="1"] .ss-grip', function (el) {
    var box = el.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  const dest = await master.$eval('#ss-line-edit [data-line="0"]', function (el) {
    var box = el.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await master.mouse.move(grip.x, grip.y);
  await master.mouse.down();
  await new Promise(function (resolve) { setTimeout(resolve, 450); });
  await master.mouse.move(dest.x, dest.y, { steps: 8 });
  await master.mouse.up();
  await master.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#ss-line-edit .ss-line-name'), function (el) { return el.textContent; });
    return names[0] === 'Sam Pike' && names[1] === 'Ada Rivera';
  });
  await master.click('[data-drop="1"]');
  await master.waitForFunction(function () {
    return document.querySelectorAll('#ss-line-edit .ss-line-name').length === 1;
  });
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="ready"]');
  await master.click('#ss-tries-minus');
  await master.click('#ss-tries-minus');
  await master.click('#ss-ready');
  await master.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(master);
  await master.click('#ss-next');
  await master.waitForSelector('#drill-run[data-screen="summary"]');
  await master.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  const swapped = await master.evaluate(function () { return window.__savedRuns[0]; });
  assert.strictEqual(swapped.players.length, 2);
  assert.deepStrictEqual(swapped.players.map(function (row) { return row.lineOrder; }), [1, 2]);
  assert.strictEqual(swapped.players[0].displayName, 'Ada Rivera');
  assert.strictEqual(swapped.players[1].displayName, 'Sam Pike');
  assert.ok(swapped.players.every(function (row) { return row.displayName !== 'Temp Kid'; }));
  swapped.tries.forEach(function (row) {
    assert.ok(row.lineOrder === 1 || row.lineOrder === 2);
  });
  const adaTries = swapped.tries.filter(function (row) { return row.lineOrder === 1; });
  const samTries = swapped.tries.filter(function (row) { return row.lineOrder === 2; });
  assert.strictEqual(adaTries.length, 1);
  assert.strictEqual(adaTries[0].drillPosition, 1);
  assert.strictEqual(samTries.length, 3);
  assert.deepStrictEqual(samTries.map(function (row) { return row.drillPosition; }).sort(), [1, 2, 3]);
  assert.strictEqual(master.__errors.length, 0, master.__errors.join('\n'));
  await master.close();

  const revisit = await open(browser, 'master_trainer');
  await revisit.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await revisit.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await revisit.$('#ss-back'), null);
  assert.strictEqual(await revisit.$eval('#back', function (el) { return el.hidden; }), false);
  await revisit.click('[data-pool="0"]');
  await revisit.click('#ss-tries-minus');
  await revisit.waitForFunction(function () { return document.getElementById('ss-tries-n').textContent === '2'; });
  await revisit.click('#ss-ready');
  await revisit.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(revisit);
  await revisit.click('#ss-next');
  await revisit.waitForFunction(function () { return document.getElementById('ss-go') && document.getElementById('ss-go').textContent === 'Start'; });
  await finishTry(revisit);
  await revisit.click('[data-drill-thumb="1"]');
  await revisit.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await revisit.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'Pro agility');
  assert.strictEqual(await revisit.$('#ss-back'), null);
  assert.strictEqual(await revisit.$eval('#ss-complete', function (el) { return el.textContent; }), 'End session');
  await revisit.click('#ss-tries-minus');
  await revisit.click('#ss-ready');
  await revisit.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(revisit);
  await revisit.click('[data-drill-thumb="0"]');
  await revisit.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await revisit.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'Shuttle');
  assert.strictEqual(await revisit.$('#ss-back'), null);
  assert.strictEqual(await revisit.$eval('#back', function (el) { return el.hidden; }), false);
  const kept = await revisit.$eval('#ss-line', function (el) { return el.innerText; });
  assert.ok(kept.indexOf('Ada Rivera') !== -1);
  assert.ok(/\d\.\d\d/.test(kept), kept);
  assert.strictEqual(await revisit.$eval('#ss-tries-n', function (el) { return el.textContent; }), '2');
  await revisit.click('#ss-tries-minus');
  await revisit.click('#ss-tries-minus');
  assert.strictEqual(await revisit.$eval('#ss-tries-n', function (el) { return el.textContent; }), '2');
  assert.strictEqual(await revisit.$eval('#ss-tries-minus', function (el) { return el.disabled; }), true);
  revisit.on('dialog', async function (dialog) { await dialog.accept(); });
  await revisit.click('#ss-complete');
  await revisit.waitForSelector('#drill-run[data-screen="summary"]');
  await revisit.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  const backSave = await revisit.evaluate(function () { return window.__savedRuns[0]; });
  assert.strictEqual(backSave.tries.length, 3);
  assert.strictEqual(backSave.tries.filter(function (row) { return row.drillPosition === 1; }).length, 2);
  assert.strictEqual(backSave.tries.filter(function (row) { return row.drillPosition === 2; }).length, 1);
  assert.ok(backSave.drills[0].triesPerPlayer >= 2);
  assert.ok(backSave.tries.every(function (row) { return row.tryNumber <= backSave.drills[row.drillPosition - 1].triesPerPlayer; }));
  assert.ok((await revisit.$eval('.ss-summary-sub', function (el) { return el.textContent; })).indexOf('3 tries') !== -1);
  await revisit.close();

  const emptyBack = await open(browser, 'master_trainer');
  await emptyBack.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await emptyBack.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await emptyBack.$('#ss-back'), null);
  assert.strictEqual(await emptyBack.$eval('#back', function (el) { return el.hidden; }), false);
  await emptyBack.evaluate(function () { window.__savedRuns = []; });
  await emptyBack.click('#back');
  await emptyBack.waitForFunction(function () { return location.hash.indexOf('/run') === -1; });
  assert.strictEqual(await emptyBack.evaluate(function () { return (window.__savedRuns || []).length; }), 0);
  await emptyBack.close();

  const arrowSave = await open(browser, 'master_trainer');
  await arrowSave.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await arrowSave.waitForSelector('#drill-run[data-screen="ready"]');
  await arrowSave.click('[data-pool="0"]');
  await arrowSave.click('#ss-ready');
  await arrowSave.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(arrowSave);
  await arrowSave.click('[data-drill-thumb="1"]');
  await arrowSave.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await arrowSave.$eval('.ss-drill-name', function (el) { return el.textContent; }), 'Pro agility');
  assert.strictEqual(await arrowSave.$('#ss-back'), null);
  arrowSave.on('dialog', async function (dialog) {
    arrowSave.__dialog = dialog.message();
    await dialog.dismiss();
  });
  await arrowSave.click('#back');
  await arrowSave.waitForSelector('#drill-run[data-screen="summary"]');
  await arrowSave.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  assert.strictEqual(arrowSave.__dialog, undefined);
  assert.strictEqual(await arrowSave.evaluate(function () { return window.__savedRuns[0].tries.length; }), 1);
  await arrowSave.close();

  const singleReady = await open(browser, 'master_trainer');
  await singleReady.goto(SITE + '#/drills/' + DRILLS[1].id + '/run', { waitUntil: 'domcontentloaded' });
  await singleReady.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await singleReady.$('#ss-back'), null);
  assert.strictEqual(await singleReady.$eval('#back', function (el) { return el.hidden; }), false);
  await singleReady.evaluate(function () { window.__savedRuns = []; });
  await singleReady.click('#back');
  await singleReady.waitForFunction(function () { return location.hash.indexOf('/run') === -1; });
  assert.strictEqual(await singleReady.evaluate(function () { return (window.__savedRuns || []).length; }), 0);
  await singleReady.close();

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

  const summaryTap = await open(browser, 'master_trainer');
  await summaryTap.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await summaryTap.waitForSelector('#drill-run[data-screen="ready"]');
  await summaryTap.click('[data-pool="0"]');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-ready');
  await summaryTap.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(summaryTap);
  await summaryTap.click('#ss-next');
  await summaryTap.waitForSelector('#drill-run[data-screen="ready"]');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-ready');
  await summaryTap.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(summaryTap);
  await summaryTap.click('#ss-next');
  await summaryTap.waitForSelector('#drill-run[data-screen="ready"]');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-tries-minus');
  await summaryTap.click('#ss-ready');
  await summaryTap.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(summaryTap);
  await summaryTap.click('#ss-next');
  await summaryTap.waitForSelector('#drill-run[data-screen="summary"]');
  await summaryTap.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  assert.strictEqual(await summaryTap.$('#ss-thumbs button'), null);
  assert.strictEqual(await summaryTap.$('#ss-thumbs [data-drill-thumb]'), null);
  await summaryTap.click('#ss-thumbs .ss-thumb');
  assert.strictEqual(await summaryTap.$eval('#drill-run', function (el) { return el.getAttribute('data-screen'); }), 'summary');
  assert.strictEqual(await summaryTap.evaluate(function () { return window.__savedRuns.length; }), 1);
  await summaryTap.close();

  const reopenNext = await open(browser, 'master_trainer');
  await reopenNext.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await reopenNext.waitForSelector('#drill-run[data-screen="ready"]');
  await reopenNext.click('[data-pool="0"]');
  await reopenNext.click('[data-pool="0"]');
  await reopenNext.click('#ss-tries-minus');
  await reopenNext.click('#ss-tries-minus');
  await reopenNext.waitForFunction(function () { return document.getElementById('ss-tries-n').textContent === '1'; });
  await reopenNext.click('#ss-ready');
  await reopenNext.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(reopenNext);
  await reopenNext.click('[data-drill-thumb="1"]');
  await reopenNext.waitForSelector('#drill-run[data-screen="ready"]');
  await reopenNext.click('[data-drill-thumb="0"]');
  await reopenNext.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await reopenNext.$eval('#ss-line-edit .ss-tries-n', function (el) { return el.textContent; }), '1 try');
  await reopenNext.click('#ss-ready');
  await reopenNext.waitForSelector('#drill-run[data-screen="run"]');
  assert.strictEqual(await reopenNext.$eval('.ss-watch-name', function (el) { return el.textContent; }), 'Sam Pike');
  await reopenNext.close();

  const startOnce = await open(browser, 'master_trainer');
  await startOnce.goto(SITE + '#/drills/sessions/' + SESSION.id + '/run', { waitUntil: 'domcontentloaded' });
  await startOnce.waitForSelector('#drill-run[data-screen="ready"]');
  await startOnce.click('[data-pool="0"]');
  await startOnce.click('#ss-tries-minus');
  await startOnce.click('#ss-tries-minus');
  const firstReadyAt = Date.now();
  await startOnce.click('#ss-ready');
  await startOnce.waitForSelector('#drill-run[data-screen="run"]');
  const firstReadyDone = Date.now();
  await finishTry(startOnce);
  await startOnce.click('#ss-next');
  await startOnce.waitForSelector('#drill-run[data-screen="ready"]');
  await new Promise(function (resolve) { setTimeout(resolve, 30); });
  await startOnce.click('#ss-tries-minus');
  await startOnce.click('#ss-tries-minus');
  await startOnce.click('#ss-ready');
  await startOnce.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(startOnce);
  await startOnce.click('#ss-next');
  await startOnce.waitForSelector('#drill-run[data-screen="ready"]');
  await startOnce.click('#ss-tries-minus');
  await startOnce.click('#ss-tries-minus');
  await startOnce.click('#ss-ready');
  await startOnce.waitForSelector('#drill-run[data-screen="run"]');
  await finishTry(startOnce);
  await startOnce.click('#ss-next');
  await startOnce.waitForSelector('#drill-run[data-screen="summary"]');
  await startOnce.waitForFunction(function () { return (window.__savedRuns || []).length === 1; });
  const startedAt = Date.parse(await startOnce.evaluate(function () { return window.__savedRuns[0].startedAt; }));
  assert.ok(startedAt >= firstReadyAt - 1000 && startedAt <= firstReadyDone + 1000, 'startedAt ' + startedAt);
  await startOnce.close();

  const scheduledRun = await open(browser, 'master_trainer', { scheduled: true });
  await scheduledRun.goto(SITE + '#/drills/scheduled/allow-test/sess1/run', { waitUntil: 'domcontentloaded' });
  await scheduledRun.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await scheduledRun.$eval('#account-me', function (el) { return el.hidden; }), true);
  assert.strictEqual(await scheduledRun.$eval('#nav-links', function (el) { return el.hidden; }), true);
  await scheduledRun.close();

  const calendarBack = await open(browser, 'master_trainer', { scheduled: true });
  await calendarBack.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await calendarBack.waitForSelector('#session-calendar');
  await calendarBack.click('#session-calendar');
  await calendarBack.waitForSelector('#pv-root');
  await calendarBack.evaluate(function () { sessionStorage.setItem('wb.sessionViewBack', '#/programs'); });
  await calendarBack.goto(SITE + '#/drills/scheduled/allow-test/sess1/view', { waitUntil: 'domcontentloaded' });
  await calendarBack.waitForSelector('#session-view');
  await calendarBack.click('#back');
  await calendarBack.waitForSelector('#pv-root');
  await calendarBack.click('#back');
  await calendarBack.waitForSelector('#saved-sessions');
  assert.strictEqual(await calendarBack.evaluate(function () { return location.hash; }), '#/drills');
  await calendarBack.close();

  const localView = await open(browser, 'master_trainer');
  await localView.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await localView.evaluate(function (session, drills) {
    sessionStorage.setItem('wb.testProgramRows', '[]');
    var data = JSON.parse(localStorage.getItem('wb.data.v1') || '{}');
    data.programs = [{
      id: 'sess1', ownerId: 'allow-test', workoutId: session.id, workoutName: 'Speed day',
      items: [{ source: 'drill_session', sessionId: session.id, drills: drills }],
      date: '2026-12-30', start: '09:00', end: '10:00', presence: 'trainer', pending: true
    }];
    localStorage.setItem('wb.data.v1', JSON.stringify(data));
  }, SESSION, DRILLS);
  await localView.reload({ waitUntil: 'domcontentloaded' });
  await localView.goto(SITE + '#/drills/scheduled/allow-test/sess1/view', { waitUntil: 'domcontentloaded' });
  await localView.waitForSelector('#session-view');
  assert.strictEqual(await localView.$eval('#title', function (el) { return el.textContent; }), 'Speed day');
  await localView.close();

  const sendAgain = await open(browser, 'master_trainer');
  await sendAgain.goto(SITE + '#/drills/send', { waitUntil: 'domcontentloaded' });
  await sendAgain.waitForSelector('#send-go');
  await sendAgain.click('[data-pick-session="' + SESSION.id + '"]');
  await sendAgain.click('[data-pick-client="c1"]');
  await sendAgain.evaluate(function () {
    window.__sessionSends = [];
    window.__sendWait = new Promise(function (resolve) { window.__releaseSend = resolve; });
  });
  await sendAgain.click('#send-go');
  await sendAgain.waitForFunction(function () { return (window.__sessionSends || []).length === 1; });
  const firstCopy = await sendAgain.evaluate(function () { return window.__sessionSends[0].deliveries[0].id; });
  await sendAgain.click('[data-pick-client="c1"]');
  await sendAgain.evaluate(function () { window.__releaseSend(); window.__sendWait = null; });
  await sendAgain.waitForFunction(function () { return !document.getElementById('send-go').disabled || document.getElementById('send-go').textContent !== 'Sent'; });
  await sendAgain.click('[data-pick-client="c1"]');
  await sendAgain.click('#send-go');
  await new Promise(function (resolve) { setTimeout(resolve, 300); });
  await new Promise(function (resolve) { setTimeout(resolve, 300); });
  const resent = await sendAgain.evaluate(function () { return window.__sessionSends.slice(); });
  assert.strictEqual(resent.length, 1);
  assert.strictEqual(resent[0].deliveries[0].id, firstCopy);
  await sendAgain.close();

  const delFail = await open(browser, 'master_trainer');
  delFail.on('dialog', async function (dialog) { await dialog.accept(); });
  await delFail.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await delFail.waitForSelector('[data-a="session-del"]');
  await delFail.evaluate(function () { window.__failDelete = true; });
  await delFail.click('[data-a="session-del"]');
  await delFail.waitForFunction(function () { return document.getElementById('toast') && document.getElementById('toast').textContent === 'Could not delete that session.'; });
  await delFail.waitForFunction(function () { return document.body.innerText.indexOf('Speed day') !== -1 && !document.getElementById('saved-sessions-empty'); });
  await delFail.close();

  const reorderFail = await open(browser, 'master_trainer');
  await reorderFail.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await reorderFail.waitForSelector('[data-a="session-down"]');
  await reorderFail.evaluate(function () { window.__failReorder = true; });
  await reorderFail.click('[data-a="session-down"]');
  await reorderFail.waitForFunction(function () { return document.getElementById('toast') && document.getElementById('toast').textContent === 'Could not reorder sessions.'; });
  await reorderFail.close();

  const emptyEdit = await open(browser, 'master_trainer');
  await emptyEdit.goto(SITE + '#/drills/sessions/' + SESSION.id, { waitUntil: 'domcontentloaded' });
  await emptyEdit.waitForSelector('#session-save');
  await emptyEdit.click('#session-name-btn');
  await emptyEdit.waitForSelector('#session-name-input');
  await emptyEdit.$eval('#session-name-input', function (el) { el.value = ''; });
  await emptyEdit.keyboard.press('Enter');
  while (await emptyEdit.$('.ssn-pick.on')) await emptyEdit.click('.ssn-pick.on');
  await emptyEdit.click('#session-save');
  await emptyEdit.waitForSelector('#session-save-error');
  assert.strictEqual(await emptyEdit.$eval('#session-save-error', function (el) { return el.textContent; }), 'Name this session.');
  assert.strictEqual(await emptyEdit.$$eval('.ssn-pick.on', function (nodes) { return nodes.length; }), 0);
  assert.ok((await emptyEdit.$eval('#title', function (el) { return el.textContent; })).indexOf('Speed day') === -1);
  await emptyEdit.close();

  const many = [];
  for (let i = 0; i < 21; i++) many.push(drill('dddddddd-dddd-4ddd-8ddd-ddddddddd' + String(100 + i), 'Drill ' + (i + 1)));
  const over = await open(browser, 'master_trainer', { drills: many });
  await over.goto(SITE + '#/drills/sessions/new', { waitUntil: 'domcontentloaded' });
  await over.waitForSelector('#session-save');
  await over.click('#session-name-btn');
  await over.waitForSelector('#session-name-input');
  await over.$eval('#session-name-input', function (el) { el.value = 'Long day'; });
  await over.keyboard.press('Enter');
  await over.waitForFunction(function () { return document.getElementById('title') && document.getElementById('title').textContent.indexOf('Long day') !== -1; });
  for (let i = 0; i < 21; i++) await over.click('.ssn-pick:not(.on)');
  await over.evaluate(function () { window.__sessionSaves = 0; });
  await over.click('#session-save');
  await over.waitForSelector('#session-save-error');
  assert.strictEqual(await over.$eval('#session-save-error', function (el) { return el.textContent; }), 'A session can have up to 20 drills.');
  assert.strictEqual(await over.evaluate(function () { return window.__sessionSaves || 0; }), 0);
  await over.close();

  const retryCopies = await open(browser, 'free_client', { copy: true });
  await retryCopies.goto(SITE + '#/workouts', { waitUntil: 'domcontentloaded' });
  await retryCopies.evaluate(function () { sessionStorage.setItem('wb.testCopyFail', '1'); });
  await retryCopies.reload({ waitUntil: 'domcontentloaded' });
  await retryCopies.waitForSelector('#calendar-open');
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  assert.strictEqual(await retryCopies.$('#received-sessions'), null);
  await retryCopies.evaluate(function () { sessionStorage.removeItem('wb.testCopyFail'); });
  await retryCopies.reload({ waitUntil: 'domcontentloaded' });
  await retryCopies.waitForSelector('#received-sessions');
  assert.ok((await retryCopies.$eval('#received-sessions-label', function (el) { return el.textContent; })).indexOf('Speed Skills from your trainer') !== -1);
  await retryCopies.close();

  const partialReopen = await open(browser, 'master_trainer');
  await partialReopen.goto(SITE + '#/drills/send', { waitUntil: 'domcontentloaded' });
  await partialReopen.waitForSelector('[data-pick-client="c1"]');
  await partialReopen.click('[data-pick-session="' + SESSION.id + '"]');
  await partialReopen.click('[data-pick-session="' + SESSION2.id + '"]');
  await partialReopen.click('[data-pick-client="c1"]');
  await partialReopen.evaluate(function (failId) {
    window.__sessionSends = [];
    window.__failSession = failId;
    window.__holdSession = failId;
    window.__sendWait = new Promise(function (resolve) { window.__releaseSend = resolve; });
  }, SESSION2.id);
  await partialReopen.click('#send-go');
  await partialReopen.waitForFunction(function () { return (window.__sessionSends || []).length === 2; });
  const keptCopy = await partialReopen.evaluate(function (sessionId) {
    var row = (window.__sessionSends || []).filter(function (item) { return String(item.sessionId) === String(sessionId); })[0];
    return row && row.deliveries[0].id;
  }, SESSION.id);
  await partialReopen.goto(SITE + '#/drills', { waitUntil: 'domcontentloaded' });
  await partialReopen.waitForSelector('#session-send');
  await partialReopen.click('#session-send');
  await partialReopen.waitForSelector('[data-pick-session="' + SESSION.id + '"]');
  await partialReopen.evaluate(function () { window.__releaseSend(); window.__sendWait = null; });
  await partialReopen.waitForFunction(function () { return (window.__sessionSends || []).length === 2; });
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  await partialReopen.click('[data-pick-session="' + SESSION.id + '"]');
  await partialReopen.click('[data-pick-session="' + SESSION2.id + '"]');
  await partialReopen.click('[data-pick-client="c1"]');
  await partialReopen.evaluate(function () {
    window.__failSession = '';
    window.__holdSession = '';
    window.__sessionSends = [];
  });
  await partialReopen.click('#send-go');
  await partialReopen.waitForFunction(function () { return (window.__sessionSends || []).length >= 1; });
  const partialResend = await partialReopen.evaluate(function () { return window.__sessionSends.slice(); });
  assert.ok(partialResend.every(function (row) {
    return String(row.sessionId) !== String(SESSION.id) || row.deliveries.every(function (item) { return item.id === keptCopy; });
  }));
  assert.ok(keptCopy);
  await partialReopen.close();

  await browser.close();
  console.log('SPEED SKILLS SESSIONS UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
