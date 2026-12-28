// Speed Skills View and Run screens. Stubbed auth, no live database.
// node tests/speed-skills-run-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const DRILL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAYA = '22222222-2222-4222-8222-222222222222';
const JORDAN = '33333333-3333-4333-8333-333333333333';

function drillRow() {
  return {
    id: DRILL,
    name: 'Shuttle',
    unit: 'imperial',
    sort_order: 0,
    created_at: '2026-12-01T00:00:00Z',
    data: {
      cones: [{ n: 1, x: 20, y: 20 }, { n: 2, x: 40, y: 20 }, { n: 3, x: 40, y: 35 }],
      segments: [
        { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: 'cut' },
        { from: 2, to: 3, distance: 15, distanceUnit: 'yd', angle: 90, side: 'left', event: '' },
        { from: 3, to: 1, distance: 25, distanceUnit: 'yd', angle: 90, side: 'left', event: '' }
      ],
      start: 'left',
      word: 'lap'
    }
  };
}

async function open(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('request', function (req) {
    if (/supabase\.co/i.test(req.url()) && req.url().indexOf('beta_mode_enabled') === -1) errors.push('live database request ' + req.url());
  });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: 'allow-test',
      email: 'kinisiathletics@gmail.com',
      membership: 'master_trainer',
      intended_plan: 'master_trainer',
      display_name: 'Coach Lee',
      access_approved: true
    }
  });
  await page.evaluateOnNewDocument(function (row, maya, jordan) {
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
        value.drills = function () { return Promise.resolve([row]); };
        value.roster = function () {
          return Promise.resolve({
            clients: [
              { id: maya, name: 'Maya Ruiz' },
              { id: jordan, name: 'Jordan Lee' },
              { id: 'allow-test', name: 'Self' }
            ]
          });
        };
        value.saveDrillRun = function (payload) {
          window.__savedRuns = window.__savedRuns || [];
          window.__savedRuns.push(payload);
          if (window.__failSaveOnce) {
            window.__failSaveOnce = false;
            return Promise.reject(new Error('network'));
          }
          return Promise.resolve('session-1');
        };
        value.loadDrillHistory = function () {
          var saved = (window.__savedRuns || [])[0];
          if (!saved) return Promise.resolve({ sessions: [], drills: [], players: [], tries: [] });
          return Promise.resolve({
            sessions: [{ id: 'session-1', local_date: saved.localDate, trainer_id: 'allow-test' }],
            drills: [{ id: 'drill-1', session_id: 'session-1', drill_name: saved.drills[0].drillName, word: saved.drills[0].word }],
            players: saved.players.map(function (player, i) {
              return { id: 'player-' + (i + 1), session_id: 'session-1', display_name: player.displayName, client_id: player.clientId };
            }),
            tries: saved.tries.map(function (attempt) {
              return {
                session_drill_id: 'drill-1',
                player_id: 'player-' + attempt.lineOrder,
                try_number: attempt.tryNumber,
                total_ms: attempt.totalMs,
                lap_splits_ms: attempt.lapSplitsMs,
                event_results: attempt.eventResults
              };
            })
          });
        };
        value.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
      }
    });
  }, drillRow(), MAYA, JORDAN);
  return page;
}

async function finishTry(page) {
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
}

(async function () {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await open(browser);

  await page.goto(URL + '#/drills/' + DRILL + '/view', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-setup[data-drill-mode="view"] #drill-canvas');
  const view = await page.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      save: !!document.getElementById('drill-save'),
      pencil: !!document.querySelector('.name-pen'),
      fit: !!document.getElementById('drill-fit-apply'),
      rotateL: !!document.getElementById('drill-rotate-left'),
      rotateR: !!document.getElementById('drill-rotate-right'),
      flip: !!document.getElementById('drill-flip'),
      replay: !!document.getElementById('drill-replay'),
      laps: !!document.querySelector('.drill-laps'),
      mode: document.getElementById('drill-setup').getAttribute('data-drill-mode')
    };
  });
  assert.strictEqual(view.mode, 'view');
  assert.strictEqual(view.title, 'Shuttle');
  assert.strictEqual(view.save, false);
  assert.strictEqual(view.pencil, false);
  assert.strictEqual(view.laps, false);
  assert.ok(view.fit && view.rotateL && view.rotateR && view.flip && view.replay);
  await page.click('#drill-fit-apply');
  await page.click('#drill-rotate-right');
  await page.click('#drill-flip');

  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  const ready = await page.evaluate(function () {
    return {
      thumbs: !!document.querySelector('#ss-thumbs .ss-thumb.is-active'),
      readyDisabled: document.getElementById('ss-ready').disabled,
      self: document.body.innerText.indexOf('Self') !== -1,
      late: document.body.innerText.indexOf('Add late arrival') !== -1,
      tries: document.getElementById('ss-tries-n').textContent,
      of: document.querySelector('.ss-of').textContent,
      example: document.body.innerText.indexOf('Example data') !== -1,
      dragNotes: (document.body.innerText.match(/Drag players into the line/g) || []).length,
      face: (function () {
        var el = document.querySelector('.ss-face');
        if (!el) return null;
        var box = el.getBoundingClientRect();
        return { w: Math.round(box.width), h: Math.round(box.height) };
      })(),
      thumbBg: getComputedStyle(document.querySelector('.ss-thumb-svg')).backgroundColor
    };
  });
  assert.strictEqual(ready.thumbs, true);
  assert.strictEqual(ready.readyDisabled, true);
  assert.strictEqual(ready.self, false);
  assert.strictEqual(ready.late, false);
  assert.strictEqual(ready.tries, '3');
  assert.strictEqual(ready.of, '1 of 3');
  assert.strictEqual(ready.example, false);
  assert.strictEqual(ready.dragNotes, 1);
  assert.deepStrictEqual(ready.face, { w: 44, h: 44 });
  assert.strictEqual(ready.thumbBg, 'rgb(255, 255, 255)');
  await page.click('#ss-tries-plus');
  await page.waitForFunction(function () { return document.getElementById('ss-tries-n').textContent === '4'; });
  await page.click('#ss-tries-minus');
  await page.click('#ss-manual');
  await page.type('#ss-manual-name', 'kid@example.com');
  await page.click('#ss-manual-add');
  await page.waitForSelector('#ss-manual-error');
  await page.$eval('#ss-manual-name', function (el) { el.value = ''; });
  await page.type('#ss-manual-name', 'Walk On');
  await page.click('#ss-manual-add');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Walk On') !== -1; });
  await page.click('[data-pool]');
  await page.waitForFunction(function () { return !document.getElementById('ss-ready').disabled; });
  await page.evaluate(function () { window.scrollTo(0, 240); });
  await page.click('#ss-ready');
  await page.waitForSelector('#drill-run[data-screen="run"]');
  const start = await page.evaluate(function () {
    return {
      clock: document.getElementById('ss-clock').textContent,
      go: document.getElementById('ss-go').textContent,
      complete: document.getElementById('ss-complete').textContent,
      tap: document.body.innerText.indexOf('Tap for lap') !== -1,
      nextDrill: document.body.innerText.indexOf('Next drill') !== -1,
      scroll: window.scrollY || window.pageYOffset || 0,
      readyRadius: getComputedStyle(document.getElementById('ss-go')).borderRadius,
      thumbs: !!document.querySelector('#ss-thumbs .ss-thumb.is-active'),
      goH: getComputedStyle(document.getElementById('ss-go')).height,
      idle: document.getElementById('ss-clock').classList.contains('is-idle')
    };
  });
  assert.strictEqual(start.clock, '0:00.00');
  assert.strictEqual(start.go, 'Start');
  assert.strictEqual(start.complete, 'Drill complete');
  assert.strictEqual(start.tap, false);
  assert.strictEqual(start.nextDrill, false);
  assert.ok(start.scroll < 8, 'Start screen scrolls to the top');
  assert.strictEqual(start.readyRadius, '4px');
  assert.strictEqual(start.thumbs, true);
  assert.strictEqual(start.goH, '50px');
  assert.strictEqual(start.idle, true);

  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  const live = await page.evaluate(function () {
    return {
      bold: getComputedStyle(document.querySelector('.ss-lap-name.is-live')).fontWeight,
      lock: document.body.innerText.indexOf('Locked during the try') !== -1,
      lockIcon: !!document.querySelector('.ss-lock svg')
    };
  });
  assert.ok(Number(live.bold) >= 700, live.bold);
  assert.strictEqual(live.lock, true);
  assert.strictEqual(live.lockIcon, true);
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
  await page.click('[data-event="1"][data-mark="pass"]');
  await page.click('#ss-redo');
  await page.waitForFunction(function () { return document.getElementById('ss-clock').textContent === '0:00.00'; });
  await finishTry(page);
  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.querySelector('.ss-watch-name').textContent === 'Maya Ruiz'; });
  await finishTry(page);
  await page.click('#ss-complete');
  await page.waitForSelector('#drill-run[data-screen="summary"]');
  const summary = await page.evaluate(function () {
    return {
      title: document.querySelector('.ss-summary-title').textContent,
      example: document.body.innerText.indexOf('Example data') !== -1,
      note: document.body.innerText.indexOf("Every try and every lap is saved to each player's history.") !== -1,
      history: !!document.getElementById('ss-history'),
      done: !!document.getElementById('ss-done'),
      saved: (window.__savedRuns || []).length
    };
  });
  assert.ok(summary.title.indexOf('1 drill') === 0, summary.title);
  assert.strictEqual(summary.example, false);
  assert.strictEqual(summary.note, true);
  assert.ok(summary.history && summary.done);
  assert.strictEqual(summary.saved, 1);

  await page.evaluate(function () { window.__failSaveOnce = true; window.__savedRuns = []; });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ss-ready');
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.click('#ss-complete');
  await page.waitForSelector('#ss-retry');
  assert.strictEqual(await page.evaluate(function () {
    return document.body.innerText.indexOf("Every try and every lap is saved to each player's history.") !== -1;
  }), false);
  const firstRunId = await page.evaluate(function () { return window.__savedRuns[0].runId; });
  await page.click('#ss-retry');
  await page.waitForFunction(function () { return !document.getElementById('ss-retry'); });
  const retry = await page.evaluate(function () { return window.__savedRuns.map(function (row) { return row.runId; }); });
  assert.strictEqual(retry[0], firstRunId);
  assert.strictEqual(retry[1], firstRunId);

  await page.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#history-drills');
  const history = await page.evaluate(function () {
    return {
      drills: document.getElementById('history-drills').innerText,
      sets: document.body.innerText
    };
  });
  assert.ok(history.drills.indexOf('Shuttle') !== -1);
  assert.ok(history.drills.indexOf('try') !== -1);
  assert.ok(history.sets.indexOf('1 set') === -1);

  assert.deepStrictEqual(page.__errors, []);
  await browser.close();
  console.log('SPEED SKILLS RUN UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
