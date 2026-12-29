// Speed Skills event names on Run and History. Stubbed auth, no live database.
// node tests/speed-skills-event-name-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const DRILL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAYA = '22222222-2222-4222-8222-222222222222';
const LONG = ('Event name ' + 'x'.repeat(80)).slice(0, 80);
const PLAYERS = [
  { id: MAYA, name: 'Maya Ruiz' },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Jordan Lee' }
];

function drillRow(word, segments) {
  return {
    id: DRILL, name: 'Shuttle', unit: 'imperial', sort_order: 0, created_at: '2026-12-01T00:00:00Z',
    data: {
      cones: [{ n: 1, x: 10, y: 40 }, { n: 2, x: 30, y: 40 }, { n: 3, x: 30, y: 20 }, { n: 4, x: 50, y: 20 }, { n: 5, x: 50, y: 40 }],
      segments: segments,
      start: 'left', word: word
    }
  };
}

const namedSegs = [
  { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: 'Hurdle', eventIcon: 'hurdle', eventSpots: [0.5] },
  { from: 2, to: 3, distance: 20, distanceUnit: 'yd', angle: 90, side: 'left', event: 'Agility ladder (elevated)', eventIcon: 'agility_ladder_elevated' },
  { from: 3, to: 4, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '' },
  { from: 4, to: 5, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '' }
];

function historyPack(snapshot, events) {
  return {
    sessions: [{ id: 'ds1', local_date: '2026-12-28', trainer_id: 'allow-test' }],
    drills: [{ id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap', drill_snapshot: snapshot }],
    players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz', client_id: MAYA }],
    tries: [{ session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: events }]
  };
}

async function open(browser, profile, extras) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('request', function (req) {
    if (/supabase\.co/i.test(req.url()) && req.url().indexOf('beta_mode_enabled') === -1) errors.push('live database request ' + req.url());
  });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: profile.id, email: profile.email } },
    profile: profile
  });
  await page.evaluateOnNewDocument(function (row, extras) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true, get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.drills = function () { return Promise.resolve(row ? [row] : []); };
        value.roster = function () {
          return Promise.resolve({
            role: 'trainer',
            clients: extras.clients || extras.players || []
          });
        };
        value.clientStatus = function () { return Promise.resolve({ shared: true, enthusiast: false, linked: true, plan: 'Free Client' }); };
        value.clientTracking = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
        value.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
        value.loadDrillHistory = function (clientId) {
          window.__drillHistoryClient = clientId || '';
          return Promise.resolve(window.__drillHistoryPack || extras.history);
        };
        value.saveDrillRun = function () { return Promise.resolve('session-1'); };
      }
    });
    window.__drillHistoryPack = extras.history;
  }, extras.drill || null, extras);
  return page;
}

async function namesOnRun(page) {
  return page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('.ss-lap'), function (row) {
      var name = row.querySelector('.ss-event-name');
      var pf = row.querySelector('.ss-passfail:not(.is-empty)');
      return {
        lap: row.querySelector('.ss-lap-name').textContent,
        name: name ? name.textContent : '',
        passfail: !!pf,
        h: Math.round(row.getBoundingClientRect().height)
      };
    });
  });
}

(async function () {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const master = {
    id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'master_trainer',
    intended_plan: 'master_trainer', display_name: 'Coach Lee', access_approved: true
  };

  for (const word of ['lap', 'leg']) {
    const page = await open(browser, master, { drill: drillRow(word, namedSegs), players: PLAYERS, history: historyPack(null, {}) });
    await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#drill-run[data-screen="ready"]');
    await page.click('[data-pool="0"]');
    await page.click('#ss-ready');
    await page.waitForSelector('#drill-run[data-screen="run"]');
    const before = await namesOnRun(page);
    assert.strictEqual(before[0].name, 'Hurdle');
    assert.strictEqual(before[1].name, 'Agility ladder (elevated)');
    assert.strictEqual(before[2].name, '');
    assert.strictEqual(before[2].passfail, false);
    const pf = await page.$eval('.ss-event-stack .ss-passfail', function (el) {
      var box = el.getBoundingClientRect();
      return { w: Math.round(box.width), h: Math.round(box.height) };
    });
    assert.deepStrictEqual(pf, { w: 116, h: 30 });

    await page.click('#ss-go');
    await page.waitForFunction(function () { return document.getElementById('ss-go').textContent !== 'Start'; });
    await page.click('#ss-go');
    await page.click('[data-event="1"][data-mark="pass"]');
    const during = await namesOnRun(page);
    assert.strictEqual(during[0].name, 'Hurdle');
    assert.strictEqual(during[1].name, 'Agility ladder (elevated)');

    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
    await page.click('#ss-redo');
    await page.waitForFunction(function () { return document.getElementById('ss-clock').textContent === '0:00.00'; });
    const afterRedo = await namesOnRun(page);
    assert.strictEqual(afterRedo[0].name, 'Hurdle');
    assert.strictEqual(await page.$eval('[data-event="1"][data-mark="pass"]', function (el) { return el.classList.contains('on'); }), false);

    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.click('#ss-go');
    await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
    await page.click('#ss-next');
    await page.waitForFunction(function () { return document.getElementById('ss-clock').textContent === '0:00.00'; });
    const between = await namesOnRun(page);
    assert.strictEqual(between[0].name, 'Hurdle');
    assert.strictEqual(between[1].name, 'Agility ladder (elevated)');
    assert.deepStrictEqual(page.__errors, []);
    await page.close();
  }

  const edge = await open(browser, master, {
    drill: drillRow('lap', [
      { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: '', eventIcon: 'hurdle', eventSpots: [0.5] },
      { from: 2, to: 3, distance: 20, distanceUnit: 'yd', angle: 90, side: 'left', event: LONG, eventIcon: '' },
      { from: 3, to: 4, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '', eventIcon: 'constructor' },
      { from: 4, to: 5, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '' }
    ]),
    players: PLAYERS,
    history: historyPack(null, {})
  });
  await edge.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await edge.waitForSelector('#ss-ready');
  await edge.click('[data-pool="0"]');
  await edge.click('#ss-ready');
  await edge.waitForSelector('#ss-go');
  const edgeRun = await namesOnRun(edge);
  assert.strictEqual(edgeRun[0].name, 'Hurdle');
  assert.strictEqual(edgeRun[1].name, LONG);
  assert.strictEqual(edgeRun[2].name, '');
  assert.strictEqual(edgeRun[2].passfail, true);
  await edge.close();

  const cases = [
    { membership: 'free_client', hash: '#/tracking' },
    { membership: 'enthusiast', hash: '#/tracking' },
    { membership: 'trainer', hash: '#/tracking' },
    { membership: 'master_trainer', hash: '#/tracking' },
    { membership: 'master_trainer', hash: '#/tracking/client/' + MAYA, coach: true }
  ];
  for (const view of cases) {
    const profile = {
      id: view.coach || view.membership === 'trainer' || view.membership === 'master_trainer' ? 'allow-test' : 'client-1',
      email: view.membership + '@example.com',
      membership: view.membership,
      intended_plan: view.membership,
      display_name: 'Viewer',
      access_approved: true
    };
    const page = await open(browser, profile, {
      clients: [{ id: MAYA, name: 'Maya Ruiz', display_name: 'Maya Ruiz', membership: 'free_client' }],
      history: historyPack({ segments: [{ event: 'Hurdle', eventIcon: 'hurdle' }] }, { 1: 'pass' })
    });
    await page.goto(URL + view.hash, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#history-drills .hx-event-name');
    const text = await page.$eval('#history-drills', function (el) { return el.innerText; });
    assert.ok(text.indexOf('Hurdle') !== -1, view.membership + ' ' + view.hash);
    assert.ok(text.indexOf('Pass') !== -1);
    if (view.coach) assert.strictEqual(await page.evaluate(function () { return window.__drillHistoryClient; }), MAYA);
    await page.close();
  }

  const hist = await open(browser, master, {
    history: {
      sessions: [
        { id: 's1', local_date: '2026-12-28' },
        { id: 's2', local_date: '2026-12-28' },
        { id: 's3', local_date: '2026-12-28' },
        { id: 's4', local_date: '2026-12-28' },
        { id: 's5', local_date: '2026-12-28' },
        { id: 's6', local_date: '2026-12-28' }
      ],
      drills: [
        { id: 'd1', session_id: 's1', drill_name: 'Pro agility', word: 'lap', drill_snapshot: { segments: [{ event: 'Hurdle', eventIcon: 'hurdle' }] } },
        { id: 'd2', session_id: 's2', drill_name: 'Pro agility', word: 'lap', drill_snapshot: { segments: [{ event: '', eventIcon: 'agility_ladder_elevated' }] } },
        { id: 'd3', session_id: 's3', drill_name: 'Pro agility', word: 'lap', drill_snapshot: { segments: [{ event: '', eventIcon: 'constructor' }] } },
        { id: 'd4', session_id: 's4', drill_name: 'Pro agility', word: 'lap' },
        { id: 'd5', session_id: 's5', drill_name: 'Pro agility', word: 'lap', drill_snapshot: { segments: [{ event: 'Hurdle', eventIcon: 'hurdle' }] } },
        { id: 'd6', session_id: 's6', drill_name: 'Pro agility', word: 'lap', drill_snapshot: { segments: [{ event: LONG }] } }
      ],
      players: [1, 2, 3, 4, 5, 6].map(function (n) { return { id: 'p' + n, session_id: 's' + n, display_name: 'Maya Ruiz' }; }),
      tries: [
        { session_drill_id: 'd1', player_id: 'p1', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: { 1: 'pass' } },
        { session_drill_id: 'd2', player_id: 'p2', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: { 1: 'fail' } },
        { session_drill_id: 'd3', player_id: 'p3', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: { 1: 'pass' } },
        { session_drill_id: 'd4', player_id: 'p4', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: { 1: 'fail' } },
        { session_drill_id: 'd5', player_id: 'p5', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: {} },
        { session_drill_id: 'd6', player_id: 'p6', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: { 1: 'pass' } }
      ]
    }
  });
  await hist.goto(URL + '#/tracking', { waitUntil: 'domcontentloaded' });
  await hist.waitForSelector('#history-drills');
  const rows = await hist.$$eval('#history-drills .hx-lap', function (nodes) {
    return nodes.map(function (row) { return row.innerText.replace(/\s+/g, ' ').trim(); });
  });
  assert.ok(rows[0].indexOf('Hurdle') !== -1 && rows[0].indexOf('Pass') !== -1);
  assert.ok(rows[1].indexOf('Agility ladder (elevated)') !== -1 && rows[1].indexOf('Fail') !== -1);
  assert.strictEqual(rows[2], 'Lap 1 9.41 Pass');
  assert.strictEqual(rows[3], 'Lap 1 9.41 Fail');
  assert.strictEqual(rows[4], 'Lap 1 9.41');
  assert.ok(rows[5].indexOf(LONG) !== -1);
  await hist.close();

  await browser.close();
  console.log('SPEED SKILLS EVENT NAME UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
