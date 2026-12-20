// Cardio editor, live segments, history, and the dashboard card in a phone browser.
// node tests/cardio-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const M = require('../model.js');
const C = require('../cardio.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.argv[3] || '/opt/cursor/artifacts';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

function profile(membership) {
  return {
    id: 'test-' + membership,
    email: membership + '@example.com',
    membership: membership,
    intended_plan: membership,
    display_name: 'Test Person'
  };
}

async function shot(page, name) {
  await page.evaluate(function () {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.classList.remove('show');
    toast.textContent = '';
  });
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, type: 'png', fullPage: true });
  assert.ok(fs.statSync(file).size > 1000, name + ' screenshot is empty');
  return file;
}

function fits(box) {
  assert.ok(box.client >= 56, 'input is narrower than 00.0: ' + box.client);
  assert.ok(box.scroll <= box.client + 1, 'value is clipped: ' + JSON.stringify(box));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--hide-scrollbars'] });
  const errors = [];
  const page = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(page);
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { return dialog.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: 'test-enthusiast', email: 'enthusiast@example.com' } },
    profile: profile('enthusiast')
  });

  const workout = M.newWorkout('Cardio Day (example)');
  const data = M.emptyData();
  data.workouts.push(workout);
  await page.goto(URL);
  await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));
  await page.goto(URL + '#/w/' + workout.id + '/ex/new');
  await page.reload();
  await page.waitForSelector('[data-seg="mode"][data-v="cardio"]');
  await page.click('[data-seg="source"][data-v="custom"]');
  await page.click('[data-seg="mode"][data-v="cardio"]');
  await page.waitForSelector('[aria-label="Pace"]');
  await page.click('[data-b="name"]');
  await page.type('[data-b="name"]', 'Treadmill run (example)');
  await page.click('[aria-label="Pace"]');
  await page.type('[aria-label="Pace"]', '12.5');
  await page.click('[aria-label="Level"]');
  await page.type('[aria-label="Level"]', '15.5');
  await page.click('[aria-label="RPE"]');
  await page.type('[aria-label="RPE"]', '6');

  const widths = await page.evaluate(function () {
    function box(sel, sample) {
      var el = document.querySelector(sel);
      var previous = el.value;
      el.value = sample;
      var rect = el.getBoundingClientRect();
      var out = { value: sample, scroll: el.scrollWidth, client: el.clientWidth, width: rect.width };
      el.value = previous;
      return out;
    }
    return {
      pace: box('[aria-label="Pace"]', '12.5'),
      paceWide: box('[aria-label="Pace"]', '00.0'),
      level: box('[aria-label="Level"]', '15.5'),
      levelWide: box('[aria-label="Level"]', '00.0')
    };
  });
  fits(widths.pace);
  fits(widths.paceWide);
  fits(widths.level);
  fits(widths.levelWide);
  await shot(page, 'cardio-new-exercise.png');
  await page.click('[data-a="save"]');
  await page.waitForFunction(function () { return location.hash.indexOf('/ex/') === -1; });
  const saved = await page.evaluate(function (key) {
    var data = JSON.parse(localStorage.getItem(key));
    return data.workouts[0].items[0];
  }, M.STORAGE_KEY);
  assert.strictEqual(saved.mode, 'cardio');
  assert.strictEqual(saved.modeConfig.pace, 12.5);
  assert.strictEqual(saved.modeConfig.level, 15.5);
  assert.strictEqual(saved.modeConfig.rpe, 6);
  assert.strictEqual(saved.modeConfig.timeSec, 20 * 60);
  assert.strictEqual(saved.sets, 1);
  assert.ok(!saved.modeConfig.restSec);
  await page.waitForFunction(function () {
    return Array.prototype.some.call(document.querySelectorAll('.name'), function (el) { return el.textContent.indexOf('Treadmill') >= 0; });
  });
  const summary = await page.evaluate(function () {
    var names = document.querySelectorAll('.name');
    var i;
    for (i = 0; i < names.length; i++) {
      if (names[i].textContent.indexOf('Treadmill') >= 0) return names[i].parentElement.querySelector('.mute').textContent;
    }
    return '';
  });
  assert.ok(summary.indexOf('12.5 mph') >= 0, summary);
  assert.ok(summary.indexOf('Incline 15.5') >= 0, summary);
  assert.ok(summary.indexOf('RPE 6') >= 0, summary);

  await page.goto(URL + '#/w/' + workout.id + '/ex/' + saved.id);
  await page.waitForSelector('[aria-label="Pace"]');
  const reopened = await page.evaluate(function () {
    return {
      pace: document.querySelector('[aria-label="Pace"]').value,
      level: document.querySelector('[aria-label="Level"]').value,
      rpe: document.querySelector('[aria-label="RPE"]').value,
      unit: document.querySelector('[data-seg="paceUnit"][data-v="mph"]').className,
      kind: document.querySelector('[data-seg="levelKind"][data-v="incline"]').className
    };
  });
  assert.strictEqual(reopened.pace, '12.5');
  assert.strictEqual(reopened.level, '15.5');
  assert.strictEqual(reopened.rpe, '6');
  assert.ok(reopened.unit.indexOf('on') >= 0);
  assert.ok(reopened.kind.indexOf('on') >= 0);

  // 1:75 rolls into 2:15 on save, matching the other time fields.
  await page.evaluate(function () {
    var min = document.querySelector('[data-b="cfg.tm"]');
    var sec = document.querySelector('[data-b="cfg.ts"]');
    min.value = '1';
    sec.value = '75';
    min.dispatchEvent(new Event('input', { bubbles: true }));
    sec.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-a="save"]');
  await page.waitForFunction(function () { return location.hash.indexOf('/ex/') === -1; });
  const rolled = await page.evaluate(function (key) {
    return JSON.parse(localStorage.getItem(key)).workouts[0].items[0].modeConfig.timeSec;
  }, M.STORAGE_KEY);
  assert.strictEqual(rolled, 135);

  await page.goto(URL + '#/view/' + workout.id);
  await page.waitForSelector('#pv-not-tracked');
  await page.click('.pl-endw');
  await page.waitForFunction(function () { return location.hash.indexOf('/view/') === -1; });
  const afterView = await page.evaluate(function (key) {
    var data = JSON.parse(localStorage.getItem(key));
    data.workouts[0].items[0].modeConfig.timeSec = 20 * 60;
    localStorage.setItem(key, JSON.stringify(data));
    return data.sessions.length;
  }, M.STORAGE_KEY);
  assert.strictEqual(afterView, 0);

  await page.goto(URL + '#/play/' + workout.id);
  await page.reload();
  await page.waitForSelector('#cd-tap');
  const cardioReady = await page.evaluate(function () {
    var S = window.__wbPlayer;
    var result = S.results[S.idx];
    return {
      phase: S.phase,
      running: !!S.running,
      tap: document.getElementById('cd-tap').textContent,
      ro: document.getElementById('ro').textContent,
      segments: (result.segments || []).length,
      now: document.getElementById('cd-now').textContent
    };
  });
  assert.strictEqual(cardioReady.phase, 'ready');
  assert.strictEqual(cardioReady.running, false);
  assert.strictEqual(cardioReady.tap, 'Tap to start');
  assert.strictEqual(cardioReady.ro, '20:00');
  assert.strictEqual(cardioReady.segments, 0);
  assert.strictEqual(cardioReady.now, '0:00');
  await page.click('#cd-tap');
  await page.waitForFunction(function () { return document.getElementById('cd-tap').textContent === 'Tap to pause' && window.__wbPlayer.running && window.__wbPlayer.phase === 'work'; });
  await page.evaluate(function () {
    var orig = performance.now.bind(performance);
    var offset = window.__wbClockOffset || 0;
    window.__wbFreeze = { now: orig() };
    performance.now = function () { return window.__wbFreeze.now; };
    var S = window.__wbPlayer;
    window.__wbFreeze.now = S.t0 - offset;
    WBPlayer.step();
  });
  const stepSizes = await page.evaluate(function () {
    function measure(name) {
      var input = document.querySelector('[data-cd-in="' + name + '"]');
      var step = input.closest('.pl-step');
      var buttons = step.querySelectorAll('button');
      function box(el) {
        var r = el.getBoundingClientRect();
        return { x: r.x, w: r.width, h: r.height };
      }
      return {
        box: box(input),
        minus: box(buttons[0]),
        plus: box(buttons[1]),
        step: box(step),
        host: box(document.querySelector('.cd-controls'))
      };
    }
    return { pace: measure('pace'), level: measure('level'), rpe: measure('rpe') };
  });
  function near(actual, expected, label) {
    assert.ok(Math.abs(actual - expected) < 0.6, label + ' is ' + actual + ', expected ' + expected);
  }
  ['pace', 'level', 'rpe'].forEach(function (name) {
    var row = stepSizes[name];
    near(row.box.w, 56, name + ' box width');
    near(row.box.h, 52, name + ' box height');
    near(row.minus.w, 48, name + ' minus width');
    near(row.minus.h, 40, name + ' minus height');
    near(row.plus.w, 48, name + ' plus width');
    near(row.plus.h, 40, name + ' plus height');
    near(row.step.w, 166, name + ' stepper width');
    near(row.step.h, 54, name + ' stepper height');
    assert.ok(row.plus.x > row.box.x + row.box.w - 1, name + ' plus sits to the right of the box');
    assert.ok(row.box.x > row.minus.x + row.minus.w - 1, name + ' box sits to the right of minus');
    assert.ok(row.step.w < row.host.w - 40, name + ' stepper spans its row: ' + JSON.stringify(row));
  });
  const liveWidths = await page.evaluate(function () {
    function box(sel, sample) {
      var el = document.querySelector(sel);
      var previous = el.value;
      el.value = sample;
      var out = { value: sample, scroll: el.scrollWidth, client: el.clientWidth };
      el.value = previous;
      return out;
    }
    return {
      pace: box('[data-cd-in="pace"]', '12.5'),
      paceWide: box('[data-cd-in="pace"]', '00.0'),
      level: box('[data-cd-in="level"]', '15.5'),
      levelWide: box('[data-cd-in="level"]', '00.0')
    };
  });
  fits(liveWidths.pace);
  fits(liveWidths.paceWide);
  fits(liveWidths.level);
  fits(liveWidths.levelWide);

  await page.evaluate(function () {
    var S = window.__wbPlayer;
    var offset = window.__wbClockOffset || 0;
    window.__wbFreeze.now = S.t0 + 5000 - offset;
    WBPlayer.step();
  });
  await page.click('[data-cd="pace"][data-d="0.5"]');
  await page.waitForFunction(function () { return document.querySelectorAll('.cd-row').length >= 2; });
  await shot(page, 'cardio-live-tracker.png');
  await page.focus('[data-cd-in="pace"]');
  await page.evaluate(function () {
    var input = document.querySelector('[data-cd-in="pace"]');
    input.focus();
    input.select();
  });
  await page.keyboard.type('9.5');
  await page.keyboard.press('Enter');
  const typed = await page.evaluate(function () {
    var S = window.__wbPlayer;
    var result = S.results[S.idx];
    return { pace: result.pace, segments: result.segments.length, value: document.querySelector('[data-cd-in="pace"]').value };
  });
  assert.strictEqual(typed.pace, 9.5);
  assert.strictEqual(typed.value, '9.5');

  await page.click('#cd-tap');
  await page.waitForFunction(function () { return document.getElementById('cd-tap').textContent === 'Tap to resume'; });
  await page.evaluate(function () {
    window.__wbFreeze.now += 10000;
    WBPlayer.step();
  });
  await page.click('#cd-tap');
  await page.evaluate(function () {
    window.__wbFreeze.now += 3000;
    WBPlayer.step();
  });
  await page.click('.pl-endw');
  await page.waitForFunction(function () {
    return window.__wbPlayer && window.__wbPlayer.done && window.__wbPlayer.done.results.length;
  });
  const logged = await page.evaluate(function () {
    var result = window.__wbPlayer.done.results[0];
    return {
      mode: result.mode,
      segments: result.segments.map(function (seg) { return { ms: seg.ms, pace: seg.pace, level: seg.level, rpe: seg.rpe }; })
    };
  });
  assert.strictEqual(logged.mode, 'cardio');
  assert.ok(logged.segments.length >= 2, JSON.stringify(logged.segments));
  assert.strictEqual(logged.segments[0].ms, 5000);
  assert.strictEqual(logged.segments[0].pace, 12.5);
  const last = logged.segments[logged.segments.length - 1];
  assert.strictEqual(last.ms, 3000);
  assert.strictEqual(last.pace, 9.5);
  assert.ok(logged.segments.every(function (seg) { return seg.ms !== 10000 && seg.ms !== 13000; }));

  const historyPage = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(historyPage);
  historyPage.on('pageerror', function (err) { errors.push(String(err)); });
  await historyPage.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js').stubAuth(historyPage, {
    session: { user: { id: 'test-enthusiast', email: 'enthusiast@example.com' } },
    profile: profile('enthusiast')
  });
  const planned = { timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 };
  const sample = [
    { sec: 300, pace: 4, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 3 },
    { sec: 270, pace: 5.5, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 5 },
    { sec: 210, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 },
    { sec: 240, pace: 6.5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 7 },
    { sec: 180, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 }
  ];
  const packed = C.pack(planned, sample);
  const historyPayload = {
    sessions: [{
      id: 'ses-cardio',
      local_date: '2026-11-12',
      started_at: '2026-11-12T15:00:00.000Z',
      workout_name: 'Cardio Day (example)',
      status: 'completed',
      origin: 'own'
    }],
    sets: [{
      session_id: 'ses-cardio',
      library_exercise_id: 'tread',
      exercise_name: 'Treadmill run (example)',
      mode: 'timer',
      set_number: 1,
      status: 'completed',
      display_unit: 'bodyweight',
      planned_work_sec: packed.plannedSec,
      actual_work_sec: packed.totalSec,
      actual_laps: packed.laps,
      actual_events: packed.events
    }],
    exercises: []
  };
  await historyPage.evaluateOnNewDocument(function (rows) {
    window.__wbHistoryPayload = rows;
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.myHistory = function () { return Promise.resolve(window.__wbHistoryPayload); };
        value.mySchedule = function () { return Promise.resolve({ entries: [] }); };
        value.myDashboardLayout = function () { return Promise.resolve({ cards: null }); };
      }
    });
  }, historyPayload);
  await historyPage.goto(URL + '#/history/session/ses-cardio');
  await historyPage.waitForSelector('.hx-cardio');
  const historyText = await historyPage.$eval('.hx-cardio', function (el) { return el.innerText; });
  assert.ok(historyText.indexOf('Seg 1') >= 0 && historyText.indexOf('Seg 5') >= 0, historyText);
  assert.ok(historyText.indexOf('4.0 mph 05:00') >= 0, historyText);
  assert.ok(historyText.indexOf('Blue = changed from the segment before.') >= 0, historyText);
  const blue = await historyPage.$$eval('.hx-chg', function (nodes) { return nodes.map(function (n) { return n.textContent; }); });
  assert.ok(blue.indexOf('5.5 mph') >= 0, blue.join(','));
  assert.ok(blue.indexOf('RPE 5') >= 0, blue.join(','));
  await shot(historyPage, 'cardio-history.png');

  const dash = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(dash);
  dash.on('pageerror', function (err) { errors.push(String(err)); });
  await dash.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js').stubAuth(dash, {
    session: { user: { id: 'test-trainer', email: 'trainer@example.com' } },
    profile: profile('trainer')
  });
  const now = new Date(2026, 10, 16, 12, 0, 0);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const weekMinutes = [45, 60, 0, 85, 70, 95, 110, 75];
  const pacePlan = [3.5, 5, 6.5, 6.5, 8.5, 5, 6.5, 3.5];
  const sessions = [];
  const sets = [];
  weekMinutes.forEach(function (minutes, index) {
    if (!minutes) return;
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() - (7 - index) * 7 + 1);
    const iso = day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    const id = 'week-' + (index + 1);
    sessions.push({ id: id, local_date: iso, started_at: iso + 'T15:00:00.000Z', workout_name: 'Cardio', status: 'completed', origin: 'own' });
    const third = Math.round(minutes * 60 / 3);
    const packedWeek = C.pack(
      { timeSec: minutes * 60, pace: pacePlan[index], paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 },
      [
        { sec: third, pace: pacePlan[index], paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 3 },
        { sec: third, pace: pacePlan[index], paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 },
        { sec: minutes * 60 - third * 2, pace: pacePlan[index], paceUnit: 'mph', level: 6, levelKind: 'incline', rpe: 8 }
      ]
    );
    sets.push({
      session_id: id,
      library_exercise_id: 'run',
      exercise_name: 'Treadmill',
      mode: 'timer',
      set_number: 1,
      status: 'completed',
      display_unit: 'bodyweight',
      planned_work_sec: packedWeek.plannedSec,
      actual_work_sec: packedWeek.totalSec,
      actual_laps: packedWeek.laps,
      actual_events: packedWeek.events
    });
  });
  await dash.evaluateOnNewDocument(function (rows, nowMs) {
    window.__wbDashboardNow = nowMs;
    window.__wbHistoryPayload = rows;
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.myHistory = function () { return Promise.resolve(window.__wbHistoryPayload); };
        value.mySchedule = function () { return Promise.resolve({ entries: [] }); };
        value.myDashboardLayout = function () { return Promise.resolve({ cards: null }); };
        value.myShares = function () { return Promise.resolve({ shares: [] }); };
      }
    });
  }, { sessions: sessions, sets: sets, exercises: [] }, now.getTime());
  await dash.goto(URL + '#/tracking/dashboard');
  await dash.waitForSelector('#dashboard-cardio-weeks');
  const labels = await dash.$$eval('.db-cardio-week', function (nodes) { return nodes.map(function (n) { return n.textContent; }); });
  assert.deepStrictEqual(labels, ['1', '2', '3', '4', '5', '6', '7', '8']);
  const caption = await dash.$eval('#dashboard-cardio-weeks', function (el) { return el.textContent; });
  assert.strictEqual(caption, 'Weeks 1–8');
  const cardText = await dash.$eval('#dashboard-cardio', function (el) { return el.innerText; });
  assert.ok(cardText.indexOf('Time by pace (mph)') >= 0, cardText);
  assert.ok(cardText.indexOf('Time by incline') >= 0, cardText);
  assert.ok(cardText.indexOf('Time by RPE') >= 0, cardText);
  assert.strictEqual(cardText.indexOf('week starting'), -1);
  await shot(dash, 'cardio-dashboard.png');

  const free = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(free);
  free.on('pageerror', function (err) { errors.push(String(err)); });
  free.on('dialog', function (dialog) { return dialog.accept(); });
  await free.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js').stubAuth(free, {
    session: { user: { id: 'test-free', email: 'free@example.com' } },
    profile: profile('free_client')
  });
  const sent = M.newWorkout('Trainer cardio');
  sent.sourceTrainerId = '11111111-1111-4111-8111-111111111111';
  sent.items = [M.normalizeExercise(M.newExercise({
    name: 'Treadmill run (example)',
    mode: 'cardio',
    modeConfig: { timeSec: 600, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 }
  }))];
  const freeData = M.emptyData();
  freeData.workouts.push(sent);
  await free.goto(URL);
  await free.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(freeData));
  await free.goto(URL + '#/workouts');
  await free.reload();
  await free.waitForSelector('[data-a="new"]');
  await free.click('[data-a="new"]');
  await free.waitForSelector('#level-upgrade');
  assert.strictEqual(await free.$eval('#level-upgrade', function (el) { return el.textContent; }), 'Upgrade');
  await free.goto(URL + '#/play/' + sent.id);
  await free.waitForSelector('[data-cd="pace"]');
  await free.waitForSelector('[data-cd-in="pace"]');
  const freePace = await free.$eval('[data-cd-in="pace"]', function (el) { return el.value; });
  assert.strictEqual(freePace, '6.0');

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CARDIO UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
