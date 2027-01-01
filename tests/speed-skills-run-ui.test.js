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
        { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: 'cut', eventIcon: 'hurdle', eventSpots: [0.5] },
        { from: 2, to: 3, distance: 15, distanceUnit: 'yd', angle: 90, side: 'left', event: '' },
        { from: 3, to: 1, distance: 25, distanceUnit: 'yd', angle: 90, side: 'left', event: '' }
      ],
      start: 'left',
      word: 'lap'
    }
  };
}

function liveRequest(url) {
  if (!/^https?:/i.test(url)) return false;
  return !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
}

async function waitForMap(page) {
  await page.waitForFunction(function () {
    var snap = window.WBDrills && WBDrills.snapshot && WBDrills.snapshot();
    if (!snap || !(snap.zoom > 0) || !snap.cones || !snap.cones.length) return false;
    return !!WBDrills.yardToClient(snap.cones[0].x, snap.cones[0].y);
  });
}

async function coneOnField(page) {
  return page.evaluate(function () {
    var cone = WBDrills.snapshot().cones[0];
    var point = WBDrills.yardToClient(cone.x, cone.y);
    var canvas = document.getElementById('drill-canvas');
    var rect = canvas.getBoundingClientRect();
    return {
      point: point,
      onField: !!(point && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom)
    };
  });
}

async function open(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    var url = req.url();
    if (/supabase\.co/i.test(url) || liveRequest(url)) {
      errors.push('live database request ' + url);
      console.log('blocked live request ' + url);
      return req.abort('blockedbyclient');
    }
    req.continue();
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
        value.betaPricing = function () { return Promise.resolve(true); };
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
        value.workoutCopies = function () { return Promise.resolve([]); };
        value.shareSetting = function () { return Promise.resolve(null); };
        value.myHistory = function () {
          if (!window.__historyWorkout) return Promise.resolve({ sets: [], sessions: [], exercises: [] });
          return Promise.resolve({
            sessions: [{ id: 'ws1', local_date: '2026-12-20', started_at: '2026-12-20T15:00:00.000Z', workout_name: 'Lower strength', status: 'completed' }],
            sets: [{ session_id: 'ws1', library_exercise_id: '0101', exercise_name: 'Barbell squat', mode: 'reps', set_number: 1, status: 'completed', display_unit: 'lb', actual_reps: 5, actual_weight_kg: 61.23, planned_reps: 5, planned_weight_kg: 61.23, removed: false }],
            exercises: []
          });
        };
        value.loadDrillHistory = function (clientId, opts) {
          opts = opts || {};
          window.__drillHistoryCalls = window.__drillHistoryCalls || [];
          window.__drillHistoryCalls.push({ clientId: clientId || '', cursor: opts.cursor || null });
          if (window.__drillHistoryFail || (window.__drillHistoryFailMore && opts.cursor)) {
            return Promise.resolve({ error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null });
          }
          if (!window.__drillHistoryMany) {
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
          }
          var sessions = [];
          var i;
          for (i = 0; i < 31; i++) sessions.push({ id: 'ds' + i, local_date: '2026-12-28', ended_at: '2026-12-28T12:00:00Z', trainer_id: 'allow-test' });
          var start = 0;
          if (opts.cursor && opts.cursor.id) {
            for (i = 0; i < sessions.length; i++) {
              if (sessions[i].id === opts.cursor.id) { start = i + 1; break; }
            }
          }
          var pageRows = sessions.slice(start, start + 30);
          var last = pageRows.length ? pageRows[pageRows.length - 1] : null;
          return Promise.resolve({
            sessions: pageRows,
            drills: pageRows.map(function (session) { return { id: session.id + '-d', session_id: session.id, drill_name: 'Shuttle', word: 'lap' }; }),
            players: pageRows.map(function (session) { return { id: session.id + '-p', session_id: session.id, display_name: 'Maya Ruiz' }; }),
            tries: pageRows.map(function (session) { return { session_drill_id: session.id + '-d', player_id: session.id + '-p', try_number: 1, total_ms: 9410, lap_splits_ms: [9410], event_results: {} }; }),
            hasMore: start + pageRows.length < sessions.length,
            cursor: last ? { endedAt: last.ended_at, id: last.id } : null
          });
        };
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
      dragNotes: (document.body.innerText.match(/Tap players into the line/g) || []).length,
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
  assert.strictEqual(await page.$eval('#ss-save-error', function (el) { return el.textContent; }), 'Could not save this session.');
  assert.strictEqual(await page.evaluate(function () {
    return document.body.innerText.indexOf("Every try and every lap is saved to each player's history.") !== -1;
  }), false);
  const firstRunId = await page.evaluate(function () { return window.__savedRuns[0].runId; });
  await page.click('#ss-retry');
  await page.waitForFunction(function () { return !document.getElementById('ss-retry'); });
  const retry = await page.evaluate(function () { return window.__savedRuns.map(function (row) { return row.runId; }); });
  assert.strictEqual(retry[0], firstRunId);
  assert.strictEqual(retry[1], firstRunId);

  await page.evaluate(function () {
    window.__savedRuns = [];
    WBAuth.saveDrillRun = function (payload) {
      window.__savedRuns.push(payload);
      var err = new Error('permission denied');
      err.code = '42501';
      return Promise.reject(err);
    };
  });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ss-ready');
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.click('#ss-complete');
  await page.waitForSelector('#ss-retry');
  assert.strictEqual(await page.$eval('#ss-save-error', function (el) { return el.textContent; }), 'Could not save this session.');
  assert.ok(await page.evaluate(function () { return (window.__savedRuns || []).length === 1 && !!window.__savedRuns[0].runId; }));

  await page.evaluate(function () {
    window.__savedRuns = [];
    WBAuth.saveDrillRun = function (payload) {
      window.__savedRuns.push(payload);
      var err = new Error('Speed drills are part of Master Trainer.');
      err.code = '42501';
      return Promise.reject(err);
    };
  });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#ss-ready');
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.click('#ss-complete');
  await page.waitForSelector('#ss-retry');
  assert.strictEqual(await page.$eval('#ss-save-error', function (el) { return el.textContent; }), 'Speed drills are part of Master Trainer.');
  assert.ok(await page.evaluate(function () { return (window.__savedRuns || []).length === 1 && !!window.__savedRuns[0].runId; }));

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

  await page.goto(URL + '#/drills/' + DRILL + '/view', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-setup[data-drill-mode="view"] #drill-canvas');
  await waitForMap(page);
  const viewBefore = await page.evaluate(function () { return WBDrills.snapshot(); });
  const viewHit = await coneOnField(page);
  assert.ok(viewHit.point, 'view map reports the first cone on screen');
  assert.ok(viewHit.onField, 'view drag starts on the field');
  const viewCone = viewHit.point;
  await page.mouse.move(viewCone.x, viewCone.y);
  await page.mouse.down();
  await page.mouse.move(viewCone.x + 36, viewCone.y + 28);
  await page.mouse.up();
  const viewAfter = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.deepStrictEqual(viewAfter.cones, viewBefore.cones);
  assert.deepStrictEqual(viewAfter.segments.map(function (seg) { return seg.eventSpots || []; }), viewBefore.segments.map(function (seg) { return seg.eventSpots || []; }));

  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"] #drill-canvas');
  await waitForMap(page);
  const readyBefore = await page.evaluate(function () { return WBDrills.snapshot(); });
  const readyHit = await coneOnField(page);
  assert.ok(readyHit.point, 'ready map reports the first cone on screen');
  assert.ok(readyHit.onField, 'ready drag starts on the field');
  const readyCone = readyHit.point;
  await page.mouse.move(readyCone.x, readyCone.y);
  await page.mouse.down();
  await page.mouse.move(readyCone.x + 36, readyCone.y + 28);
  await page.mouse.up();
  const readyAfter = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.deepStrictEqual(readyAfter.cones, readyBefore.cones);
  assert.deepStrictEqual(readyAfter.segments.map(function (seg) { return seg.eventSpots || []; }), readyBefore.segments.map(function (seg) { return seg.eventSpots || []; }));

  await page.click('[data-pool]');
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.evaluate(function () {
    var line = document.getElementById('ss-line');
    var rows = line.querySelectorAll('[data-line]');
    var data = new DataTransfer();
    data.setData('text/plain', 'line:1');
    rows[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  assert.strictEqual(await page.$eval('.ss-watch-name', function (el) { return el.textContent; }), 'Maya Ruiz');
  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.querySelector('.ss-watch-name').textContent === 'Jordan Lee'; });
  const mayaTry = await page.evaluate(function () {
    var rows = Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-row'), function (row) {
      return { name: row.querySelector('.ss-line-name').textContent, time: row.querySelector('.ss-try').textContent };
    });
    return rows;
  });
  assert.ok(mayaTry.some(function (row) { return row.name.indexOf('Maya Ruiz') !== -1 && row.time !== '-'; }));
  assert.ok(mayaTry.some(function (row) { return row.name.indexOf('Jordan Lee') !== -1 && row.time === '-'; }));

  await finishTry(page);
  await page.click('[data-drop="1"]');
  await page.waitForFunction(function () { return document.querySelector('.ss-watch-name').textContent === 'Jordan Lee'; });
  const afterDrop = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-row'), function (row) {
      return { name: row.querySelector('.ss-line-name').textContent, time: row.querySelector('.ss-try').textContent };
    });
  });
  assert.strictEqual(afterDrop.length, 1);
  assert.ok(afterDrop[0].name.indexOf('Jordan Lee') !== -1);
  assert.strictEqual(afterDrop[0].time, '-');
  await page.click('[data-drop="0"]');
  await page.waitForSelector('#drill-run[data-screen="ready"]');

  await page.evaluate(function () {
    window.__saveWait = [];
    WBAuth.saveDrillRun = function (payload) {
      return new Promise(function (resolve) {
        window.__saveWait.push({ payload: payload, resolve: resolve });
      });
    };
  });
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.click('#ss-complete');
  await page.waitForSelector('#ss-save-wait');
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  await page.evaluate(function () {
    (window.__saveWait || []).forEach(function (item) { item.resolve('late'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 80); });
  assert.strictEqual(await page.$eval('#drill-run', function (el) { return el.getAttribute('data-screen'); }), 'ready');
  assert.strictEqual(await page.evaluate(function () { return document.body.innerText.indexOf('saved to history') !== -1; }), false);

  await page.evaluate(function () {
    window.__savedRuns = [];
    WBAuth.saveDrillRun = function (payload) {
      window.__savedRuns.push(payload);
      return Promise.resolve('session-timer');
    };
  });
  await page.click('[data-pool]');
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await page.evaluate(function () {
    var real = performance.now.bind(performance);
    window.__clockBase = real();
    performance.now = function () { return window.__clockBase; };
  });
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  await page.evaluate(function () { window.__clockBase += 60 * 60 * 1000; });
  await page.waitForFunction(function () { return document.getElementById('ss-clock').textContent === '59:59.00'; });
  await page.click('#ss-next');
  await page.click('#ss-complete');
  await page.waitForSelector('#drill-run[data-screen="summary"]');
  const capped = await page.evaluate(function () {
    return {
      saved: (window.__savedRuns || []).length,
      summary: document.querySelector('.ss-best-table').innerText
    };
  });
  assert.strictEqual(capped.saved, 0);
  assert.ok(capped.summary.indexOf('–') !== -1 || capped.summary.indexOf('-') !== -1);

  await page.evaluate(function () {
    window.__historyWorkout = true;
    window.__drillHistoryMany = true;
    window.__drillHistoryFail = false;
  });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#history-drill-more');
  assert.strictEqual(await page.$$eval('#history-drills .hx-session', function (nodes) { return nodes.length; }), 30);
  await page.click('#history-drill-more');
  await page.waitForFunction(function () { return document.querySelectorAll('#history-drills .hx-session').length === 31; });
  assert.strictEqual(await page.$('#history-drill-more'), null);

  await page.evaluate(function () {
    window.__drillHistoryFail = false;
    window.__drillHistoryFailMore = true;
    window.__drillHistoryCalls = [];
  });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#history-drill-more');
  const beforeMoreFail = await page.evaluate(function () {
    return (window.__drillHistoryCalls || []).slice();
  });
  assert.ok(beforeMoreFail.length >= 1);
  assert.strictEqual(beforeMoreFail[beforeMoreFail.length - 1].cursor, null);
  await page.click('#history-drill-more');
  await page.waitForSelector('#history-drill-error');
  const moreFail = await page.evaluate(function () {
    const note = document.getElementById('history-drill-error');
    const retry = document.getElementById('history-drill-retry');
    const last = document.querySelector('#history-drills .hx-session:last-of-type') || document.querySelectorAll('#history-drills .hx-session')[29];
    return {
      count: document.querySelectorAll('#history-drills .hx-session').length,
      note: note && note.textContent,
      retry: !!retry,
      noteBelow: !!(note && last && note.getBoundingClientRect().top >= last.getBoundingClientRect().bottom - 1),
      calls: (window.__drillHistoryCalls || []).slice()
    };
  });
  assert.strictEqual(moreFail.count, 30);
  assert.strictEqual(moreFail.note, "Couldn't load Speed Skills history");
  assert.strictEqual(moreFail.retry, true);
  assert.strictEqual(moreFail.noteBelow, true);
  const failedMore = moreFail.calls[moreFail.calls.length - 1];
  assert.ok(failedMore.cursor && failedMore.cursor.id === 'ds29');
  await page.evaluate(function () { window.__drillHistoryFailMore = false; });
  await page.click('#history-drill-retry');
  await page.waitForFunction(function () { return document.querySelectorAll('#history-drills .hx-session').length === 31; });
  const retried = await page.evaluate(function () { return (window.__drillHistoryCalls || []).slice(); });
  const retryCall = retried[retried.length - 1];
  assert.ok(retryCall.cursor && retryCall.cursor.id === 'ds29');
  assert.strictEqual(await page.$('#history-drill-error'), null);

  await page.evaluate(function () { window.__drillHistoryFail = true; });
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/history', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#history-drill-error');
  const drillFail = await page.evaluate(function () {
    return {
      note: document.getElementById('history-drill-error').textContent,
      retry: !!document.getElementById('history-drill-retry'),
      workout: document.body.innerText.indexOf('Lower strength') !== -1
    };
  });
  assert.strictEqual(drillFail.note, "Couldn't load Speed Skills history");
  assert.strictEqual(drillFail.retry, true);
  assert.strictEqual(drillFail.workout, true);

  assert.deepStrictEqual(page.__errors, []);
  await browser.close();
  console.log('SPEED SKILLS RUN UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
