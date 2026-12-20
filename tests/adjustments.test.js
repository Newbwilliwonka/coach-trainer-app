// Timer pause, superset frame highlight, stopwatch events, timer tone sync.
// node tests/adjustments.test.js [url]
const assert = require('assert'); const M = require('../model.js'); const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const fs = require('fs');
const SHOT = '/opt/cursor/artifacts';
fs.mkdirSync(SHOT, { recursive: true });

const cleaned = M.normalizeExercise(M.newExercise({
  name: 'Shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch',
  modeConfig: { lapsEnabled: true, lapCount: 4, events: [
    { lap: 5, name: 'too far' }, { lap: 1, name: '  catch a pass  ' }, { lap: 1, name: 'duplicate' },
    { lap: 3, name: 'score a goal' }, { lap: 0, name: 'nope' }
  ] }
}));
assert.deepStrictEqual(cleaned.modeConfig.events, [
  { lap: 1, name: 'catch a pass' },
  { lap: 3, name: 'score a goal' }
]);
const plain = M.normalizeExercise(M.newExercise({
  name: 'Plain', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch',
  modeConfig: { lapsEnabled: true, lapCount: 2 }
}));
assert.deepStrictEqual(plain.modeConfig, { lapsEnabled: true, lapCount: 2 });
const off = M.normalizeExercise(M.newExercise({
  name: 'Off', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch',
  modeConfig: { lapsEnabled: false, events: [{ lap: 1, name: 'x' }] }
}));
assert.deepStrictEqual(off.modeConfig, { lapsEnabled: false });

const mk = o => M.normalizeExercise(M.newExercise(o));
function workout(name, items) {
  const w = M.newWorkout(name); w.items = items; return w;
}

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await require('./allow.js').blockLiveSupabase(p);
  await p.setViewport({ width: 390, height: 900, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js')(p);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = async s => { await p.click(s); await wait(80); };

  async function boot(w, hash) {
    const data = M.emptyData(); data.workouts = [w];
    await p.goto(URL);
    await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
    await p.goto(URL + (hash || ('#/play/' + w.id)));
    await p.reload();
    await p.waitForSelector(hash && hash.indexOf('/ex/') >= 0 ? '[data-b=name]' : '.pl-endw');
    await wait(80);
  }

  // ---------- 1. Timer work tap pauses. It does not open rest. ----------
  const timed = workout('Tap rest', [
    mk({ name: 'Handstand', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 15, repsType: null } })
  ]);
  await boot(timed);
  await click('[data-p=primary]');
  const posed = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    window.__wbFreeze = { now: orig(), orig: orig };
    performance.now = () => window.__wbFreeze.now;
    const S0 = window.__wbPlayer;
    // Finish the 5s standoff and land 25s into the 45s hold.
    window.__wbFreeze.now = S0.t0 + 5000 - offset;
    WBPlayer.step();
    window.__wbFreeze.now = window.__wbPlayer.t0 + 25000 - offset;
    WBPlayer.step();
    return {
      hint: document.querySelector('.pl-hint').textContent,
      aria: document.querySelector('.pl-screen').getAttribute('aria-label'),
      ro: document.getElementById('ro').textContent
    };
  });
  assert.strictEqual(posed.hint, '');
  assert.strictEqual(posed.aria, 'Pause');
  assert.strictEqual(posed.ro, '0:20'); // 45 − 25, still the work countdown
  const early = await p.evaluate(() => {
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    const out = {
      phase: S.phase,
      ro: document.getElementById('ro').textContent,
      work: S.results[0].workSec,
      logged: S.results[0].logged,
      running: S.running,
      hint: document.querySelector('.pl-hint').textContent,
      labels: [...document.querySelectorAll('.pl-paused button')].map(e => e.getAttribute('aria-label'))
    };
    performance.now = window.__wbFreeze.orig;
    return out;
  });
  assert.strictEqual(early.phase, 'work');
  assert.strictEqual(early.ro, '0:20');
  assert.strictEqual(early.work, 45); // planned time stays until Skip or the hold finishes
  assert.strictEqual(early.logged, false);
  assert.strictEqual(early.running, false);
  assert.strictEqual(early.hint, '');
  assert.deepStrictEqual(early.labels, ['Resume', 'Skip']);

  // Full work still logs the planned time, even if the clock overshoots the boundary.
  const natural = workout('Full hold', [
    mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 15, repsType: null } })
  ]);
  await boot(natural);
  await click('[data-p=primary]');
  const full = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    frozen = window.__wbPlayer.t0 + 5000 - offset;
    WBPlayer.step();
    frozen = window.__wbPlayer.t0 + 45600 - offset; // 45s + 600ms
    WBPlayer.step();
    const S = window.__wbPlayer;
    const out = { phase: S.phase, work: S.results[0].workSec, logged: !!S.results[0].logged, ro: document.getElementById('ro').textContent };
    performance.now = orig;
    return out;
  });
  assert.strictEqual(full.phase, 'rest');
  assert.strictEqual(full.work, 45);
  assert.strictEqual(full.logged, true);
  assert.strictEqual(full.ro, '0:15');

  // First exercise of a superset: a tap pauses. Skip logs the short time and does not rest.
  const ssTimer = workout('SS timer', [
    mk({ name: 'Handstand', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 15, repsType: null } }),
    mk({ name: 'Push-up', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } })
  ]);
  M.linkSuperset(ssTimer, [ssTimer.items[0].id, ssTimer.items[1].id]);
  await boot(ssTimer);
  assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Tap to start');
  await click('[data-p=primary]');
  const ssEarly = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    frozen = window.__wbPlayer.t0 + 5030 - offset;
    WBPlayer.step();
    frozen = window.__wbPlayer.t0 + 10000 - offset;
    WBPlayer.step();
    const hint = document.querySelector('.pl-hint').textContent;
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    const paused = {
      hint,
      phase: S.phase,
      name: document.querySelector('.pl-info .pl-name').textContent,
      running: S.running,
      logged0: S.results[0].logged,
      flash: (document.querySelector('.pl-flash') || {}).textContent || ''
    };
    document.querySelector('.pl-skip').click();
    const out = {
      paused,
      phase: S.phase,
      name: document.querySelector('.pl-info .pl-name').textContent,
      work: S.results[0].workSec,
      logged0: S.results[0].logged,
      logged1: !!(S.results[1] && S.results[1].logged),
      rest: !!document.querySelector('.pl-screen.is-rest'),
      flash: (document.querySelector('.pl-flash') || {}).textContent || ''
    };
    performance.now = orig;
    return out;
  });
  assert.strictEqual(ssEarly.paused.hint, '');
  assert.strictEqual(ssEarly.paused.phase, 'work');
  assert.strictEqual(ssEarly.paused.name, 'Handstand');
  assert.strictEqual(ssEarly.paused.running, false);
  assert.strictEqual(ssEarly.paused.logged0, false);
  assert.strictEqual(ssEarly.paused.flash, '❚❚');
  assert.strictEqual(ssEarly.phase, 'work');
  assert.strictEqual(ssEarly.name, 'Push-up');
  assert.strictEqual(ssEarly.work, 10);
  assert.strictEqual(ssEarly.logged0, true);
  assert.strictEqual(ssEarly.logged1, false);
  assert.strictEqual(ssEarly.rest, false);
  assert.strictEqual(ssEarly.flash, '✓');

  // Rest of 0, not a superset: a tap pauses. Skip finishes the hold and moves on.
  const noRest = workout('No rest', [
    mk({ name: 'Plank', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 30, restSec: 0, repsType: null } }),
    mk({ name: 'Squat', sets: 1, weight: { unit: 'lb', value: 45 }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 20 } })
  ]);
  await boot(noRest);
  await click('[data-p=primary]');
  const paused = await p.evaluate(() => {
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    return { phase: S.phase, running: S.running, flash: document.querySelector('.pl-flash').textContent };
  });
  assert.strictEqual(paused.phase, 'standoff');
  assert.strictEqual(paused.running, false);
  assert.strictEqual(paused.flash, '❚❚');
  await boot(noRest);
  await click('[data-p=primary]');
  const hopped = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    frozen = window.__wbPlayer.t0 + 5000 - offset;
    WBPlayer.step();
    frozen = window.__wbPlayer.t0 + 8000 - offset;
    WBPlayer.step();
    const hint = document.querySelector('.pl-hint').textContent;
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    const paused = {
      hint, phase: S.phase, running: S.running,
      name: document.querySelector('.pl-info .pl-name').textContent,
      flash: (document.querySelector('.pl-flash') || {}).textContent || ''
    };
    document.querySelector('.pl-skip').click();
    const out = {
      paused,
      name: document.querySelector('.pl-info .pl-name').textContent,
      phase: S.phase,
      work: S.results[0].workSec,
      logged: S.results[0].logged,
      flash: (document.querySelector('.pl-flash') || {}).textContent || ''
    };
    performance.now = orig;
    return out;
  });
  assert.strictEqual(hopped.paused.hint, '');
  assert.strictEqual(hopped.paused.phase, 'work');
  assert.strictEqual(hopped.paused.running, false);
  assert.strictEqual(hopped.paused.name, 'Plank');
  assert.strictEqual(hopped.paused.flash, '❚❚');
  assert.strictEqual(hopped.name, 'Squat');
  assert.strictEqual(hopped.phase, 'work');
  assert.strictEqual(hopped.work, 8);
  assert.strictEqual(hopped.logged, true);
  assert.strictEqual(hopped.flash, '✓');

  // ---------- 2. A superset shows one info frame, for the current exercise ----------
  function pair(a, b) { const g = [mk(a), mk(b)]; M.linkSuperset({ items: g }, [g[0].id, g[1].id]); return g; }
  const frames = workout('Frames', [].concat(
    pair({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 } },
      { name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 } }),
    pair({ name: 'Plank', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 10, repsType: null } },
      { name: 'Row', sets: 1, weight: { unit: 'lb', value: 25 }, mode: 'reps', modeConfig: { repsType: 'number', count: 12, restSec: 20 } }),
    pair({ name: 'Squat', sets: 1, weight: { unit: 'lb', value: 95 }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 20 } },
      { name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 30, restSec: 10, repsType: null } }),
    pair({ name: 'Hollow', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 10, repsType: null } },
      { name: 'Arch', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 10, repsType: null } }),
    pair({ name: 'Sprint', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 15, repsType: null } },
      { name: 'Walk back', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 1, restSec: 0 } })
  ));
  // linkSuperset on a fake workout above assigned group ids; items are already grouped.
  await boot(frames);
  const names = ['Curl', 'Press', 'Plank', 'Row', 'Squat', 'Wall sit', 'Hollow', 'Arch', 'Sprint', 'Walk back'];
  for (let i = 0; i < names.length; i++) {
    await p.evaluate(i => document.querySelector('[data-sel="' + i + '"]').click(), i);
    await wait(40);
    const frame = await p.evaluate(() => {
      const infos = [...document.querySelectorAll('.pl-info')];
      const active = infos[0] || null;
      return {
        count: infos.length,
        partner: !!document.querySelector('.pl-ss-extra'),
        activeName: active ? active.querySelector('.pl-name').textContent : '',
        inMedia: !!(active && active.closest('.pl-screen')),
        setText: active ? /Set \d+ of|Attempt \d+ of|Interval \d+ of/.test(active.textContent) : false
      };
    });
    assert.strictEqual(frame.partner, false, 'partner ' + i);
    assert.strictEqual(frame.setText, false, 'set text ' + i);
    assert.strictEqual(frame.count, 1, 'one frame ' + i);
    assert.strictEqual(frame.activeName, names[i], 'active ' + i);
    assert.strictEqual(frame.inMedia, false, 'below media ' + i);
    if (i === 4) await (await p.$('.pl-stage')).screenshot({ path: SHOT + '/superset-active-frame.png' });
  }
  // Advancing the round keeps a single frame for the exercise now playing.
  await p.evaluate(() => document.querySelector('[data-sel="0"]').click());
  await wait(40);
  await click('[data-p=primary]');
  const doneFrame = await p.evaluate(() => ({
    active: document.querySelector('.pl-info .pl-name').textContent,
    frames: document.querySelectorAll('.pl-info').length,
    partner: !!document.querySelector('.pl-ss-extra'),
    logged: window.__wbPlayer.results[0].logged
  }));
  assert.deepStrictEqual(doneFrame, { active: 'Press', frames: 1, partner: false, logged: true });

  // ---------- 4. Timer tones share the visible second ----------
  const tones = workout('Tones', [
    mk({ name: 'Beeps', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 10, restSec: 5, repsType: null } })
  ]);
  await boot(tones);
  await click('[data-p=primary]');
  const tone = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    const snaps = [];
    function snap(label) {
      const S = window.__wbPlayer;
      const last = S.toneLog[S.toneLog.length - 1];
      snaps.push({ label, phase: S.phase, ro: document.getElementById('ro') && document.getElementById('ro').textContent, n: S.toneLog.length, kind: last.kind, vis: last.vis, tPhase: last.phase, at: last.at });
    }
    function seek(ms) {
      const S = window.__wbPlayer;
      frozen = S.t0 + ms - offset;
      WBPlayer.step();
    }
    // Restart the opening tick under the frozen clock so the first beep is exact.
    const S = window.__wbPlayer;
    S.toneMark = -1; S.toneLog = [];
    frozen = S.t0 + 20 - offset;
    WBPlayer.step();
    snap('stand-5');
    [1030, 2030, 3030, 4030].forEach(ms => { seek(ms); snap('stand-' + ms); });
    seek(5030); snap('stand-go');
    [7030, 8030, 9030].forEach(ms => { seek(ms); snap('work-' + ms); });
    seek(10030); snap('work-go');
    [2030, 3030, 4030].forEach(ms => { seek(ms); snap('rest-' + ms); });
    seek(5030); snap('rest-done');
    performance.now = orig;
    return snaps;
  });
  function expectTone(row, o) {
    assert.strictEqual(row.kind, o.kind, row.label + ' kind ' + JSON.stringify(row));
    assert.strictEqual(row.vis, o.vis, row.label + ' vis ' + JSON.stringify(row));
    assert.strictEqual(row.tPhase, o.phase, row.label + ' phase ' + JSON.stringify(row));
    assert.strictEqual(row.ro, o.ro, row.label + ' ro ' + JSON.stringify(row));
    assert.ok(Math.abs(row.at - o.at) <= 40, row.label + ' at ' + row.at);
  }
  expectTone(tone[0], { kind: 'tick', vis: 5, phase: 'standoff', ro: '0:05', at: 0 });
  expectTone(tone[1], { kind: 'tick', vis: 4, phase: 'standoff', ro: '0:04', at: 1000 });
  expectTone(tone[2], { kind: 'tick', vis: 3, phase: 'standoff', ro: '0:03', at: 2000 });
  expectTone(tone[3], { kind: 'tick', vis: 2, phase: 'standoff', ro: '0:02', at: 3000 });
  expectTone(tone[4], { kind: 'tick', vis: 1, phase: 'standoff', ro: '0:01', at: 4000 });
  expectTone(tone[5], { kind: 'go', vis: 0, phase: 'standoff', ro: '0:10', at: 5000 });
  assert.strictEqual(tone[5].phase, 'work');
  expectTone(tone[6], { kind: 'tick', vis: 3, phase: 'work', ro: '0:03', at: 12000 });
  expectTone(tone[7], { kind: 'tick', vis: 2, phase: 'work', ro: '0:02', at: 13000 });
  expectTone(tone[8], { kind: 'tick', vis: 1, phase: 'work', ro: '0:01', at: 14000 });
  expectTone(tone[9], { kind: 'go', vis: 0, phase: 'work', ro: '0:05', at: 15000 });
  assert.strictEqual(tone[9].phase, 'rest');
  expectTone(tone[10], { kind: 'tick', vis: 3, phase: 'rest', ro: '0:03', at: 17000 });
  expectTone(tone[11], { kind: 'tick', vis: 2, phase: 'rest', ro: '0:02', at: 18000 });
  expectTone(tone[12], { kind: 'tick', vis: 1, phase: 'rest', ro: '0:01', at: 19000 });
  expectTone(tone[13], { kind: 'done', vis: 0, phase: 'rest', ro: '0:00', at: 20000 });
  // Each seek added one tone — no extra beeps from the jump.
  tone.forEach((row, i) => assert.strictEqual(row.n, i + 1, row.label));

  // ---------- 5. Reps rest: ticks at 3, 2, 1, double beep at 0, full gain, pause and skip stay quiet ----------
  const repsRest = workout('Reps rest', [
    mk({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 5 }, notes: 'Elbows in' }),
    mk({ name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 6, restSec: 0 } })
  ]);
  await boot(repsRest);
  const repsCue = await p.evaluate(() => {
    const peaks = [];
    const AC = window.AudioContext || window.webkitAudioContext;
    const origGain = AC.prototype.createGain;
    AC.prototype.createGain = function () {
      const g = origGain.call(this);
      const ramp = g.gain.exponentialRampToValueAtTime.bind(g.gain);
      g.gain.exponentialRampToValueAtTime = function (v, t) { peaks.push(v); return ramp(v, t); };
      return g;
    };
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    function at(ms) { S.running = true; S.acc = 0; S.t0 = frozen + offset - ms; WBPlayer.step(); }
    function kinds() { return (S.toneLog || []).map(t => t.kind + ':' + t.vis + ':' + t.phase); }
    at(20); at(2000); at(3000); at(4000);
    const mid = kinds();
    S.acc = 4000; S.running = false; // pause on 0:01
    frozen += 2000; WBPlayer.step();
    const paused = kinds();
    S.t0 = frozen + offset; S.running = true; // resume, same second
    WBPlayer.step();
    const resumed = kinds();
    at(5200);
    const ended = { phase: S.phase, idx: S.idx, kinds: kinds(), logged: S.results[0].logged, peaks: peaks.slice() };
    performance.now = orig;
    AC.prototype.createGain = origGain;
    return { mid, paused, resumed, ended };
  });
  assert.deepStrictEqual(repsCue.mid, ['tick:3:rest', 'tick:2:rest', 'tick:1:rest']);
  assert.deepStrictEqual(repsCue.paused, repsCue.mid); // paused clock does not beep
  assert.deepStrictEqual(repsCue.resumed, repsCue.mid);
  assert.strictEqual(repsCue.ended.phase, 'work');
  assert.strictEqual(repsCue.ended.idx, 1);
  assert.strictEqual(repsCue.ended.logged, true);
  assert.deepStrictEqual(repsCue.ended.kinds, ['tick:3:rest', 'tick:2:rest', 'tick:1:rest', 'go:0:rest']);
  assert.ok(repsCue.ended.peaks.includes(1), JSON.stringify(repsCue.ended.peaks));
  assert.ok(repsCue.ended.peaks.every(v => v <= 1), JSON.stringify(repsCue.ended.peaks));
  await boot(repsRest);
  const skipped = await p.evaluate(() => {
    const orig = performance.now.bind(performance);
    const offset = window.__wbClockOffset || 0;
    let frozen = orig();
    performance.now = () => frozen;
    document.querySelector('[data-p=primary]').click();
    const S = window.__wbPlayer;
    frozen = S.t0 + 1000 - offset; // still on 0:04, before the last 3 seconds
    WBPlayer.step();
    const before = (S.toneLog || []).length;
    document.querySelector('[data-p=primary]').click(); // skip
    const out = { before, after: (S.toneLog || []).length, idx: S.idx, phase: S.phase, logged: S.results[0].logged, running: S.running };
    performance.now = orig;
    return out;
  });
  assert.strictEqual(skipped.before, 0);
  assert.strictEqual(skipped.after, 0);
  assert.strictEqual(skipped.idx, 1);
  assert.strictEqual(skipped.phase, 'work');
  assert.strictEqual(skipped.logged, true);

  assert.deepStrictEqual(errs, []);
  console.log('ADJUSTMENTS OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
