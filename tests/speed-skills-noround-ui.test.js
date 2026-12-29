// Speed Skills recording drops fractional milliseconds so Run and History agree.
// node tests/speed-skills-noround-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const DRILL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAYA = '22222222-2222-4222-8222-222222222222';

const drill = {
  id: DRILL, name: 'Shuttle', unit: 'imperial', sort_order: 0, created_at: '2026-12-01T00:00:00Z',
  data: {
    cones: [{ n: 1, x: 10, y: 40 }, { n: 2, x: 30, y: 40 }, { n: 3, x: 30, y: 20 }, { n: 4, x: 50, y: 20 }, { n: 5, x: 50, y: 40 }],
    segments: [
      { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: '' },
      { from: 2, to: 3, distance: 20, distanceUnit: 'yd', angle: 90, side: 'left', event: '' },
      { from: 3, to: 4, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '' },
      { from: 4, to: 5, distance: 20, distanceUnit: 'yd', angle: 90, side: 'right', event: '' }
    ],
    start: 'left', word: 'lap'
  }
};

const MAIN_MODEL = execFileSync('git', ['show', 'origin/main:model.js'], {
  cwd: path.join(__dirname, '..'),
  encoding: 'utf8'
});

async function open(browser, mainModel) {
  const page = await browser.newPage();
  if (mainModel) {
    await page.setRequestInterception(true);
    page.on('request', function (req) {
      if (/\/model\.js(?:\?|$)/.test(req.url())) {
        return req.respond({ status: 200, contentType: 'application/javascript', body: MAIN_MODEL });
      }
      req.continue();
    });
  }
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'master_trainer',
      intended_plan: 'master_trainer', display_name: 'Coach Lee', access_approved: true
    }
  });
  await page.evaluateOnNewDocument(function (row, maya) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true, get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.drills = function () { return Promise.resolve([row]); };
        value.roster = function () { return Promise.resolve({ clients: [{ id: maya, name: 'Maya Ruiz' }] }); };
        value.saveDrillRun = function (payload) {
          window.__savedRuns = [payload];
          return Promise.resolve('session-1');
        };
        value.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
        value.loadDrillHistory = function () {
          var saved = (window.__savedRuns || [])[0];
          if (!saved) return Promise.resolve({ sessions: [], drills: [], players: [], tries: [] });
          return Promise.resolve({
            sessions: [{ id: 'session-1', local_date: saved.localDate, trainer_id: 'allow-test' }],
            drills: [{ id: 'drill-1', session_id: 'session-1', drill_name: saved.drills[0].drillName, word: saved.drills[0].word, drill_snapshot: saved.drills[0].drillSnapshot }],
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
      }
    });
    var fake = 0;
    window.__setNow = function (ms) { fake = ms; };
    performance.now = function () { return fake; };
  }, drill, MAYA);
  return page;
}

(async function () {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await open(browser);
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  await page.click('[data-pool="0"]');
  await page.click('#ss-ready');
  await page.waitForSelector('#drill-run[data-screen="run"]');

  await page.evaluate(function () { window.__setNow(0); });
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  await page.evaluate(function () { window.__setNow(2499.6); });
  await page.click('#ss-go');
  await page.evaluate(function () { window.__setNow(4999.2); });
  await page.click('#ss-go');
  await page.evaluate(function () { window.__setNow(7498.8); });
  await page.click('#ss-go');
  await page.evaluate(function () { window.__setNow(9999.6); });
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });

  const finished = await page.evaluate(function () {
    return {
      clock: document.getElementById('ss-clock').textContent,
      laps: Array.prototype.map.call(document.querySelectorAll('.ss-split'), function (el) { return el.textContent; })
    };
  });
  assert.strictEqual(finished.clock, '0:09.99');
  assert.deepStrictEqual(finished.laps, ['2.49', '2.49', '2.49', '2.50']);

  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.querySelector('.ss-try.has-time'); });
  const line = await page.$eval('.ss-try.has-time', function (el) { return el.textContent; });
  assert.strictEqual(line, '9.99');

  await page.click('#ss-complete');
  await page.waitForSelector('#drill-run[data-screen="summary"]');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('saved to history') !== -1; });
  const summary = await page.evaluate(function () {
    return {
      best: document.querySelector('.ss-best-table tbody tr td:last-child').textContent,
      saved: window.__savedRuns[0].tries[0]
    };
  });
  assert.strictEqual(summary.best, '9.99');
  assert.strictEqual(summary.saved.totalMs, 9999);
  assert.deepStrictEqual(summary.saved.lapSplitsMs, [2499, 2499, 2499, 2500]);

  await page.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#history-drills');
  const history = await page.$eval('#history-drills', function (el) { return el.innerText; });
  assert.ok(history.indexOf('Try 1 · 9.99') !== -1, history);
  assert.ok(history.indexOf('10.00') === -1, history);
  assert.ok(history.indexOf('2.49') !== -1, history);
  assert.ok(history.indexOf('2.50') !== -1, history);
  assert.ok(history.indexOf('2.51') === -1, history);
  assert.deepStrictEqual(page.__errors, []);
  await page.close();

  const mixed = await open(browser, true);
  await mixed.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await mixed.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await mixed.evaluate(function () { return typeof WB.formatSpeedSplit; }), 'undefined');
  await mixed.click('[data-pool="0"]');
  await mixed.click('#ss-ready');
  await mixed.waitForSelector('#drill-run[data-screen="run"]');
  await mixed.evaluate(function () { window.__setNow(0); });
  await mixed.click('#ss-go');
  await mixed.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  await mixed.evaluate(function () { window.__setNow(2499.6); });
  await mixed.click('#ss-go');
  await mixed.evaluate(function () { window.__setNow(4999.2); });
  await mixed.click('#ss-go');
  await mixed.evaluate(function () { window.__setNow(7498.8); });
  await mixed.click('#ss-go');
  await mixed.evaluate(function () { window.__setNow(9999.6); });
  await mixed.click('#ss-go');
  await mixed.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
  const mixedRun = await mixed.evaluate(function () {
    return {
      clock: document.getElementById('ss-clock').textContent,
      laps: Array.prototype.map.call(document.querySelectorAll('.ss-split'), function (el) { return el.textContent; })
    };
  });
  assert.strictEqual(mixedRun.clock, '0:09.99');
  assert.deepStrictEqual(mixedRun.laps, ['2.49', '2.49', '2.49', '2.50']);
  await mixed.click('#ss-complete');
  await mixed.waitForSelector('#drill-run[data-screen="summary"]');
  assert.strictEqual(await mixed.$eval('.ss-best-table tbody tr td:last-child', function (el) { return el.textContent; }), '9.99');
  await mixed.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await mixed.waitForSelector('#history-drills');
  const mixedHistory = await mixed.$eval('#history-drills', function (el) { return el.innerText; });
  assert.ok(mixedHistory.indexOf('Try 1 · 9.99') !== -1, mixedHistory);
  assert.deepStrictEqual(mixed.__errors, []);

  await browser.close();
  console.log('SPEED SKILLS NO ROUND UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
