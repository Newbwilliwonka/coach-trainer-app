// Cardio waits for a tap, like timer and intervals. Tracking starts on that tap.
// node tests/cardio-ready.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

const w = M.newWorkout('Cardio ready');
w.items = [
  mk({
    name: 'Easy run',
    sets: 1,
    weight: { unit: 'bodyweight', value: null },
    mode: 'cardio',
    modeConfig: { timeSec: 20 * 60, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 }
  }),
  mk({
    name: 'Wall sit',
    sets: 1,
    weight: { unit: 'bodyweight', value: null },
    mode: 'timer',
    modeConfig: { workSec: 45, restSec: 10, repsType: null }
  })
];
const data = M.emptyData();
data.workouts.push(w);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await require('./allow.js').blockLiveSupabase(p);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await p.goto(URL);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
  await p.goto(URL + '#/play/' + w.id);
  await p.reload();
  await p.waitForSelector('#cd-tap');

  const ready = () => p.evaluate(() => {
    const S = window.__wbPlayer;
    const r = S.results[S.idx];
    const tap = document.getElementById('cd-tap');
    const cs = getComputedStyle(tap);
    return {
      phase: S.phase,
      running: !!S.running,
      tap: tap.textContent,
      tapH: tap.getBoundingClientRect().height,
      pill: cs.backgroundColor,
      ink: cs.color,
      windowBg: getComputedStyle(document.querySelector('.pl-screen')).backgroundColor,
      old: !!document.querySelector('.cd-clock, .cd-head, .cd-tap'),
      ro: document.getElementById('ro').textContent,
      now: document.getElementById('cd-now').textContent,
      segments: (r.segments || []).length,
      pace: r.pace,
      clockBase: r.clockBase == null ? null : r.clockBase,
      total: window.WBCardio.totalMs(r)
    };
  });

  let s = await ready();
  assert.strictEqual(s.phase, 'ready');
  assert.strictEqual(s.running, false);
  assert.strictEqual(s.tap, 'Tap to start');
  assert.ok(Math.abs(s.tapH - 20) <= 1, s.tapH);
  assert.strictEqual(s.pill, 'rgb(229, 231, 235)');
  assert.strictEqual(s.ink, 'rgb(17, 24, 39)');
  assert.strictEqual(s.windowBg, 'rgb(255, 255, 255)');
  assert.strictEqual(s.old, false);
  assert.strictEqual(s.ro, '20:00');
  assert.strictEqual(s.now, '0:00');
  assert.strictEqual(s.segments, 0);
  assert.strictEqual(s.clockBase, null);
  assert.strictEqual(s.total, 0);

  await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    window.__wbRealNow = orig;
    window.__wbFreeze = { now: orig() };
    performance.now = function () { return window.__wbFreeze.now; };
  });
  await p.evaluate(() => { window.__wbFreeze.now += 8000; WBPlayer.step(); });
  s = await ready();
  assert.strictEqual(s.phase, 'ready', 'time passing before the tap must not start cardio');
  assert.strictEqual(s.running, false);
  assert.strictEqual(s.ro, '20:00');
  assert.strictEqual(s.now, '0:00');
  assert.strictEqual(s.segments, 0);
  assert.strictEqual(s.total, 0);

  await p.click('[data-cd="pace"][data-d="0.5"]');
  await wait(40);
  s = await ready();
  assert.strictEqual(s.pace, 6.5);
  assert.strictEqual(s.segments, 0, 'a setting change before the tap does not open a segment');
  assert.strictEqual(s.total, 0);
  assert.strictEqual(s.phase, 'ready');

  await p.click('#cd-tap');
  await p.waitForFunction(() => document.getElementById('cd-tap').textContent === 'Tap to pause');
  const started = await p.evaluate(() => {
    const S = window.__wbPlayer;
    const r = S.results[S.idx];
    const offset = window.__wbClockOffset || 0;
    window.__wbFreeze.now = S.t0 - offset;
    WBPlayer.step();
    return {
      phase: S.phase,
      running: S.running,
      tap: document.getElementById('cd-tap').textContent,
      ro: document.getElementById('ro').textContent,
      clockBase: r.clockBase,
      segments: (r.segments || []).length
    };
  });
  assert.strictEqual(started.phase, 'work');
  assert.strictEqual(started.running, true);
  assert.strictEqual(started.tap, 'Tap to pause');
  assert.strictEqual(started.ro, '20:00');
  assert.strictEqual(started.clockBase, 0);
  assert.strictEqual(started.segments, 0);

  await p.evaluate(() => {
    const S = window.__wbPlayer;
    const offset = window.__wbClockOffset || 0;
    window.__wbFreeze.now = S.t0 + 5000 - offset;
    WBPlayer.step();
  });
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await p.waitForFunction(() => (window.__wbPlayer.results[window.__wbPlayer.idx].segments || []).length === 1);
  const sealed = await p.evaluate(() => {
    const r = window.__wbPlayer.results[window.__wbPlayer.idx];
    return { ms: r.segments[0].ms, pace: r.segments[0].pace, live: r.pace };
  });
  assert.strictEqual(sealed.ms, 5000);
  assert.strictEqual(sealed.pace, 6.5);
  assert.strictEqual(sealed.live, 7);

  await p.click('#cd-tap');
  await p.waitForFunction(() => document.getElementById('cd-tap').textContent === 'Tap to resume');
  await p.evaluate(() => { window.__wbFreeze.now += 10000; WBPlayer.step(); });
  const paused = await p.evaluate(() => {
    const S = window.__wbPlayer;
    return { running: S.running, now: document.getElementById('cd-now').textContent, segments: S.results[S.idx].segments.length };
  });
  assert.strictEqual(paused.running, false);
  assert.strictEqual(paused.now, '0:00');
  assert.strictEqual(paused.segments, 1);

  await p.click('#cd-tap');
  await p.waitForFunction(() => document.getElementById('cd-tap').textContent === 'Tap to pause');
  await p.evaluate(() => { window.__wbFreeze.now += 3000; WBPlayer.step(); });
  await p.evaluate(() => WBPlayer.selectStep(1));
  await p.waitForSelector('.pl-hint');
  const left = await p.evaluate(() => {
    const S = window.__wbPlayer;
    const cardio = S.results[0];
    return {
      timerPhase: S.phase,
      timerRunning: S.running,
      timerName: document.querySelector('.pl-info .pl-name').textContent,
      hint: document.querySelector('.pl-hint').textContent,
      cardioLogged: cardio.logged,
      lastMs: cardio.segments[cardio.segments.length - 1].ms,
      lastPace: cardio.segments[cardio.segments.length - 1].pace,
      skipped: cardio.segments.some(seg => seg.ms === 10000)
    };
  });
  assert.strictEqual(left.timerPhase, 'ready');
  assert.strictEqual(left.timerRunning, false);
  assert.strictEqual(left.timerName, 'Wall sit');
  assert.strictEqual(left.hint, 'Tap to start');
  assert.strictEqual(left.cardioLogged, true);
  assert.strictEqual(left.lastMs, 3000);
  assert.strictEqual(left.lastPace, 7);
  assert.strictEqual(left.skipped, false);

  const fresh = M.newWorkout('Untouched cardio');
  fresh.items = [w.items[0]];
  const bare = M.emptyData();
  bare.workouts.push(fresh);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(bare));
  await p.goto(URL + '#/play/' + fresh.id);
  await p.reload();
  await p.waitForSelector('#cd-tap');
  assert.strictEqual(await p.$eval('#cd-tap', e => e.textContent), 'Tap to start');
  await p.click('.pl-endw');
  await p.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.done);
  const skipped = await p.evaluate(() => window.__wbPlayer.done.results.length);
  assert.strictEqual(skipped, 0);

  assert.deepStrictEqual(errs, []);
  console.log('CARDIO READY OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
