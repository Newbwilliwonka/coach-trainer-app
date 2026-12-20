// Cardio player restore (PR 2): stage, info line, header, order, captions, chips, R336.
// node tests/player-cardio-restore.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const mk = o => M.normalizeExercise(M.newExercise(o));
const near = (n, want, msg) => assert.ok(Math.abs(n - want) <= 1.5, msg + ' ' + n + ' want ' + want);

const tread = mk({
  name: 'Treadmill run',
  sets: 1,
  weight: { unit: 'bodyweight', value: null },
  mode: 'cardio',
  modeConfig: { timeSec: 600, pace: 7.5, paceUnit: 'mph', level: 7, levelKind: 'incline', rpe: 7 },
  media: { kind: 'library', libraryId: '0001', view: '180' }
});
const goblet = mk({ name: 'Goblet squat', sets: 2, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 } });
const push = mk({ name: 'Push-up', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 12, restSec: 0 } });
const full = M.newWorkout('Full Body (example)');
full.items = [tread, goblet, push];

const bare = mk({
  name: 'Easy spin',
  sets: 1,
  weight: { unit: 'bodyweight', value: null },
  mode: 'cardio',
  modeConfig: { timeSec: 600, pace: 6, paceUnit: 'mph', level: 1, levelKind: 'level', rpe: 4 }
});
const lastW = M.newWorkout('Cardio last');
lastW.items = [bare];

const repsFirst = mk({ name: 'Goblet squat', sets: 1, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 } });
const cardioLater = mk({
  name: 'Treadmill run',
  sets: 1,
  weight: { unit: 'bodyweight', value: null },
  mode: 'cardio',
  modeConfig: { timeSec: 600, pace: 7.5, paceUnit: 'mph', level: 7, levelKind: 'incline', rpe: 7 }
});
const repsW = M.newWorkout('Reps then cardio');
repsW.items = [repsFirst, cardioLater];

const short = mk({
  name: 'Short run',
  sets: 1,
  weight: { unit: 'bodyweight', value: null },
  mode: 'cardio',
  modeConfig: { timeSec: 8, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 }
});
const shortW = M.newWorkout('Short cardio');
shortW.items = [short];

const data = M.emptyData();
[full, lastW, repsW, shortW].forEach(w => data.workouts.push(w));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  await require('./allow.js').blockLiveSupabase(p);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', d => d.accept());
  await p.setRequestInterception(true);
  p.on('request', req => {
    if (req.url().endsWith('/180/0001.gif')) return req.respond({ status: 200, contentType: 'image/gif', body: GIF });
    return req.continue();
  });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const advance = async ms => {
    await p.evaluate(n => { window.__wbClockOffset = (window.__wbClockOffset || 0) + n; }, ms);
    await p.evaluate(() => WBPlayer.step());
    await wait(30);
  };

  async function open(w, hash) {
    await p.goto(URL);
    await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
    await p.goto(URL + hash + w.id);
    await p.reload();
    await p.waitForSelector('.pl-screen', { timeout: 15000 });
    await p.evaluate(() => { WBAuth.gifBase = 'https://cdn.example.test/exercises'; });
    await p.evaluate(() => WBPlayer.redraw());
    await wait(40);
  }

  await open(full, '#/play/');
  await advance(3000);
  let lay = await p.evaluate(() => {
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    const chip = document.querySelector('.pl-chip').getBoundingClientRect();
    const hint = document.querySelector('.pl-hint').getBoundingClientRect();
    const ro = document.getElementById('ro');
    const roCs = getComputedStyle(ro);
    const name = document.querySelector('.pl-name');
    const nameCs = getComputedStyle(name);
    const meta = document.querySelector('.pl-meta');
    const metaCs = getComputedStyle(meta);
    const kids = [...meta.children].map(el => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { t: el.textContent, x: r.x, r: r.right, fs: cs.fontSize, fw: cs.fontWeight, c: cs.color };
    });
    const order = [...document.querySelector('.pl').children].map(el => {
      if (el.classList.contains('pl-stage')) return 'stage';
      if (el.classList.contains('cd-controls')) return 'track';
      if (el.classList.contains('pl-agenda')) return 'agenda';
      if (el.classList.contains('cd-sofar')) return 'sofar';
      if (el.classList.contains('pl-endw')) return 'end';
      return el.className;
    });
    const step = document.querySelector('.cd-controls .pl-step').getBoundingClientRect();
    return {
      phase: window.__wbPlayer.phase,
      running: window.__wbPlayer.running,
      screen: { w: screen.width, h: screen.height, x: screen.x },
      chip: chip.x,
      chips: [...document.querySelectorAll('.pl-chip')].map(el => el.textContent),
      hint: document.querySelector('.pl-hint').textContent,
      hintH: hint.height,
      ro: ro.textContent,
      roColor: roCs.color,
      roSize: parseFloat(roCs.fontSize),
      name: name.textContent,
      nameSize: nameCs.fontSize,
      nameWeight: nameCs.fontWeight,
      kids: kids,
      metaSize: metaCs.fontSize,
      car: [...document.querySelectorAll('.pl-set')].map(el => el.textContent),
      next: document.querySelector('.pl-tile-next') ? document.querySelector('.pl-tile-next').textContent : '',
      cur: document.querySelector('.pl-ci.cur .pl-set').textContent,
      gif: document.querySelector('.pl-media img.ex-gif') ? document.querySelector('.pl-media img.ex-gif').getAttribute('src') : '',
      fallback: document.querySelector('.pl-media') ? document.querySelector('.pl-media').textContent : '',
      old: !!document.querySelector('.cd-clock, .cd-head, .cd-tap'),
      list: !!document.querySelector('.pl-list'),
      order: order,
      agendaBefore: document.querySelector('.pl-agenda').compareDocumentPosition(document.querySelector('.cd-sofar')) & Node.DOCUMENT_POSITION_FOLLOWING,
      step: { w: step.width, h: step.height },
      header: document.querySelector('.cd-controls .pl-th span').textContent,
      status: document.querySelector('.cd-controls .pl-th .mute').textContent,
      ss: !!document.querySelector('.pl-chip.ss')
    };
  });
  assert.strictEqual(lay.phase, 'ready');
  assert.strictEqual(lay.running, false);
  assert.strictEqual(lay.ro, '10:00');
  assert.strictEqual(lay.old, false);
  assert.strictEqual(lay.list, false);
  assert.strictEqual(lay.ss, false);
  near(lay.screen.w, 366, 'screen width');
  near(lay.screen.h, 240, 'screen height');
  near(lay.screen.x, 12, 'screen left');
  near(lay.chip, 24, 'cardio pill left');
  assert.deepStrictEqual(lay.chips, ['Cardio']);
  assert.strictEqual(lay.hint, 'Tap to start');
  near(lay.hintH, 20, 'tap to start height');
  assert.strictEqual(lay.roColor, 'rgb(17, 24, 39)');
  near(lay.roSize, 42.9, 'clock size');
  assert.strictEqual(lay.name, 'Treadmill run');
  assert.strictEqual(lay.nameSize, '28px');
  assert.strictEqual(lay.nameWeight, '800');
  assert.strictEqual(lay.metaSize, '15px');
  assert.deepStrictEqual(lay.kids.map(k => k.t), ['Current', 'Total time 10:00', 'Segment 1 · 0:00']);
  lay.kids.forEach(k => {
    assert.strictEqual(k.fs, '15px', k.t);
    assert.strictEqual(k.fw, '400', k.t);
    assert.strictEqual(k.c, 'rgb(55, 65, 81)', k.t);
  });
  near(lay.kids[0].x, 12, 'current left');
  near(lay.kids[2].r, 378, 'segment right');
  const gap1 = lay.kids[1].x - lay.kids[0].r;
  const gap2 = lay.kids[2].x - lay.kids[1].r;
  assert.ok(Math.abs(gap1 - gap2) <= 1, 'info gaps ' + gap1 + ' ' + gap2);
  assert.deepStrictEqual(lay.car, ['Cardio 1/1', 'Set 1/2', 'Set 2/2', 'Set 1/1']);
  assert.strictEqual(lay.cur, 'Cardio 1/1');
  assert.strictEqual(lay.next, 'Next');
  assert.ok(lay.gif.indexOf('/180/0001.gif') > 0, lay.gif);
  assert.deepStrictEqual(lay.order, ['stage', 'track', 'agenda', 'sofar', 'end']);
  assert.ok(lay.agendaBefore, 'agenda is not above segments');
  near(lay.step.w, 166, 'stepper width');
  near(lay.step.h, 54, 'stepper height');
  assert.strictEqual(lay.header, 'Treadmill run');
  assert.strictEqual(lay.status, 'Tracking');
  console.log('INFO GAPS', gap1.toFixed(1), gap2.toFixed(1), 'boxes', lay.kids.map(k => k.x.toFixed(1) + '-' + k.r.toFixed(1)).join(' '));

  await p.evaluate(() => {
    const S = window.__wbPlayer;
    S.queue[0].of = 2;
    S.queue[0].set = 1;
    WBPlayer.redraw();
  });
  const multi = await p.evaluate(() => ({
    header: document.querySelector('.cd-controls .pl-th span').textContent,
    cap: document.querySelector('.pl-ci.cur .pl-set').textContent
  }));
  assert.strictEqual(multi.header, 'Treadmill run · 1/2');
  assert.strictEqual(multi.cap, 'Cardio 1/2');
  await p.evaluate(() => {
    const S = window.__wbPlayer;
    S.queue[0].of = 1;
    WBPlayer.redraw();
  });

  const startBox = await p.$eval('.pl-hint', el => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, t: el.textContent }));
  near(startBox.h, 20, 'start chip height');
  await p.click('#cd-tap');
  await p.waitForFunction(() => document.querySelector('.pl-hint').textContent === 'Tap to pause' && window.__wbPlayer.phase === 'work' && window.__wbPlayer.running);
  const pauseBox = await p.evaluate(() => {
    const hint = document.querySelector('.pl-hint');
    const chip = document.querySelector('.pl-chip').getBoundingClientRect();
    return { w: hint.getBoundingClientRect().width, h: hint.getBoundingClientRect().height, t: hint.textContent, chip: chip.x, phase: window.__wbPlayer.phase };
  });
  assert.strictEqual(pauseBox.t, 'Tap to pause');
  near(pauseBox.h, 20, 'pause chip height');
  near(pauseBox.chip, 24, 'work pill left');
  console.log('CHIP start', startBox.w.toFixed(1), 'pause', pauseBox.w.toFixed(1));
  await p.click('.pl-screen');
  await p.waitForFunction(() => document.querySelector('.pl-hint').textContent === 'Tap to resume' && !window.__wbPlayer.running);
  const resumeBox = await p.evaluate(() => {
    const hint = document.querySelector('.pl-hint');
    return { w: hint.getBoundingClientRect().width, h: hint.getBoundingClientRect().height, t: hint.textContent, chip: document.querySelector('.pl-chip').textContent };
  });
  assert.strictEqual(resumeBox.t, 'Tap to resume');
  assert.strictEqual(resumeBox.chip, 'Cardio');
  near(resumeBox.h, 20, 'resume chip height');
  console.log('CHIP resume', resumeBox.w.toFixed(1));
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);

  await advance(10000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  for (let i = 0; i < 4; i++) { await advance(800); await p.click('[data-cd="pace"][data-d="0.5"]'); }
  await advance(800); await p.click('[data-cd="level"][data-d="1"]');
  await advance(800); await p.click('[data-cd="level"][data-d="1"]');
  await advance(800); await p.click('[data-cd="rpe"][data-d="1"]');
  const burst = await p.evaluate(() => {
    const r = window.__wbPlayer.results[0];
    return { n: r.segments.length, ms: r.segments[0].ms, pace: r.segments[0].pace, level: r.segments[0].level, rpe: r.segments[0].rpe, live: { pace: r.pace, level: r.level, rpe: r.rpe } };
  });
  assert.strictEqual(burst.n, 1, JSON.stringify(burst));
  assert.ok(burst.ms >= 9000 && burst.ms < 14000, JSON.stringify(burst));
  assert.strictEqual(burst.pace, 7.5);
  assert.strictEqual(burst.level, 7);
  assert.strictEqual(burst.rpe, 7);
  assert.strictEqual(burst.live.pace, 10);
  assert.strictEqual(burst.live.level, 9);
  assert.strictEqual(burst.live.rpe, 8);
  await advance(1000);
  await p.click('.pl-endw');
  await p.waitForFunction(() => window.__wbPlayer.done && window.__wbPlayer.done.results.length);
  const sealed = await p.evaluate(() => {
    const segs = window.__wbPlayer.done.results[0].segments;
    const last = segs[segs.length - 1];
    return { n: segs.length, lastMs: last.ms, pace: last.pace, level: last.level, rpe: last.rpe, keys: Object.keys(last).sort(), adjust: window.__wbPlayer.done.results[0].adjustAt };
  });
  assert.strictEqual(sealed.n, 2, JSON.stringify(sealed));
  assert.ok(sealed.lastMs >= 6000 && sealed.lastMs < 12000, JSON.stringify(sealed));
  assert.strictEqual(sealed.pace, 10);
  assert.strictEqual(sealed.level, 9);
  assert.strictEqual(sealed.rpe, 8);
  assert.strictEqual(sealed.adjust, undefined);
  assert.deepStrictEqual(sealed.keys, ['level', 'levelKind', 'ms', 'pace', 'paceUnit', 'rpe']);

  await open(full, '#/play/');
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(5000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await advance(2000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  const apart = await p.evaluate(() => window.__wbPlayer.results[0].segments.length);
  assert.strictEqual(apart, 2);

  await open(full, '#/play/');
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(4000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await p.click('.pl-screen');
  await p.waitForFunction(() => !window.__wbPlayer.running);
  await advance(600);
  await p.click('[data-cd="level"][data-d="1"]');
  const pausedJoin = await p.evaluate(() => window.__wbPlayer.results[0].segments.length);
  assert.strictEqual(pausedJoin, 1);
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(3000);
  await p.click('.pl-endw');
  await p.waitForFunction(() => window.__wbPlayer.done && window.__wbPlayer.done.results.length);
  const pausedSeal = await p.evaluate(() => {
    const segs = window.__wbPlayer.done.results[0].segments;
    return { n: segs.length, last: segs[segs.length - 1].ms, pace: segs[segs.length - 1].pace, level: segs[segs.length - 1].level };
  });
  assert.strictEqual(pausedSeal.n, 2, JSON.stringify(pausedSeal));
  assert.strictEqual(pausedSeal.pace, 8);
  assert.strictEqual(pausedSeal.level, 8);

  await open(full, '#/play/');
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(3000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await p.evaluate(() => {
    const input = document.querySelector('[data-cd-in="pace"]');
    input.focus();
    input.select();
  });
  await p.keyboard.type('9.5');
  await p.keyboard.press('Enter');
  await wait(40);
  const typed = await p.evaluate(() => {
    const r = window.__wbPlayer.results[0];
    return { n: r.segments.length, pace: r.pace, value: document.querySelector('[data-cd-in="pace"]').value };
  });
  assert.strictEqual(typed.pace, 9.5, JSON.stringify(typed));
  assert.strictEqual(typed.value, '9.5');
  assert.strictEqual(typed.n, 1, JSON.stringify(typed));

  await open(shortW, '#/play/');
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(5000);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await advance(700);
  await p.click('[data-cd="pace"][data-d="0.5"]');
  await advance(3000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'complete');
  const ended = await p.evaluate(() => {
    const segs = window.__wbPlayer.results[0].segments;
    return { n: segs.length, pace: segs[segs.length - 1].pace, ms: segs[segs.length - 1].ms, phase: window.__wbPlayer.phase };
  });
  assert.strictEqual(ended.phase, 'complete');
  assert.strictEqual(ended.n, 2, JSON.stringify(ended));
  assert.strictEqual(ended.pace, 7);
  assert.ok(ended.ms >= 2000, JSON.stringify(ended));

  await open(lastW, '#/play/');
  const solo = await p.evaluate(() => ({
    agenda: !!document.querySelector('.pl-agenda'),
    fallback: document.querySelector('.pl-media').textContent,
    gif: !!document.querySelector('.pl-media img.ex-gif'),
    next: !!document.querySelector('.pl-tile-next'),
    order: [...document.querySelector('.pl').children].map(el => el.classList.contains('cd-sofar') ? 'sofar' : el.classList.contains('cd-controls') ? 'track' : el.classList.contains('pl-agenda') ? 'agenda' : el.classList.contains('pl-endw') ? 'end' : 'other').filter(x => x !== 'other'),
    sofarAfter: document.querySelector('.cd-controls').compareDocumentPosition(document.querySelector('.cd-sofar')) & Node.DOCUMENT_POSITION_FOLLOWING
  }));
  assert.strictEqual(solo.agenda, false);
  assert.strictEqual(solo.next, false);
  assert.strictEqual(solo.gif, false);
  assert.ok(solo.fallback.indexOf('Exercise media coming soon') >= 0, solo.fallback);
  assert.deepStrictEqual(solo.order, ['track', 'sofar', 'end']);
  assert.ok(solo.sofarAfter);

  await open(repsW, '#/play/');
  const reps = await p.evaluate(() => ({
    car: [...document.querySelectorAll('.pl-set')].map(el => el.textContent),
    hint: document.querySelector('.pl-hint').textContent,
    name: document.querySelector('.pl-name').textContent,
    screen: !!document.querySelector('.pl-screen'),
    cardioPage: !!document.querySelector('.cd-controls')
  }));
  assert.deepStrictEqual(reps.car, ['Set 1/1', 'Cardio 1/1']);
  assert.strictEqual(reps.hint, 'Tap to rest');
  assert.strictEqual(reps.name, 'Goblet squat');
  assert.strictEqual(reps.screen, true);
  assert.strictEqual(reps.cardioPage, false);

  await open(full, '#/view/');
  const pv = await p.evaluate(() => {
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    const tag = document.getElementById('pv-not-tracked');
    const hint = document.querySelector('.pl-hint').getBoundingClientRect();
    const tr = tag.getBoundingClientRect();
    const cs = getComputedStyle(tag);
    return {
      status: document.querySelector('.cd-controls .pl-th .pl-untracked').textContent,
      left: tr.x - screen.x,
      bottom: screen.bottom - tr.bottom,
      w: tr.width,
      h: tr.height,
      bg: cs.backgroundColor,
      color: cs.color,
      gap: hint.x - tr.right,
      chips: [...document.querySelectorAll('.pl-chip')].map(el => el.textContent),
      hint: document.querySelector('.pl-hint').textContent
    };
  });
  assert.strictEqual(pv.status, 'Not tracked');
  assert.strictEqual(pv.hint, 'Tap to start');
  assert.deepStrictEqual(pv.chips, ['Cardio']);
  near(pv.left, 12, 'preview left');
  near(pv.bottom, 12, 'preview bottom');
  near(pv.h, 20, 'preview height');
  assert.ok(pv.gap >= 4, 'preview overlaps chip ' + pv.gap);
  assert.strictEqual(pv.bg, 'rgb(17, 24, 39)');
  assert.strictEqual(pv.color, 'rgb(255, 255, 255)');
  console.log('PREVIEW', pv.w.toFixed(1) + 'x' + pv.h.toFixed(1), 'pause-width-was-logged-above');

  await open(full, '#/play/');
  const typedPace = await p.evaluate(() => {
    const input = document.querySelector('[data-cd-in="pace"]');
    const page = document.querySelector('.pl');
    input.focus();
    page.dataset.mark = 'stay';
    const before = document.querySelector('.cd-detail').textContent;
    input.value = '9';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.value = '9.5';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      focused: document.activeElement === input,
      connected: input.isConnected,
      marked: document.querySelector('.pl').dataset.mark === 'stay',
      value: input.value,
      pace: window.__wbPlayer.results[window.__wbPlayer.idx].pace,
      detail: document.querySelector('.cd-detail').textContent,
      before: before,
      idx: window.__wbPlayer.idx
    };
  });
  assert.strictEqual(typedPace.focused, true);
  assert.strictEqual(typedPace.connected, true);
  assert.strictEqual(typedPace.marked, true);
  assert.strictEqual(typedPace.value, '9.5');
  assert.strictEqual(typedPace.pace, 7.5);
  assert.strictEqual(typedPace.detail, typedPace.before);
  assert.strictEqual(typedPace.idx, 0);
  await p.evaluate(() => {
    window.__cdCommits = 0;
    const orig = WBCardio.applyLive;
    WBCardio.applyLive = function () {
      window.__cdCommits += 1;
      return orig.apply(this, arguments);
    };
  });
  await p.keyboard.press('Enter');
  const painted = await p.evaluate(() => ({
    detail: document.querySelector('.cd-detail').textContent,
    focused: document.activeElement === document.querySelector('[data-cd-in="pace"]'),
    commits: window.__cdCommits
  }));
  assert.strictEqual(painted.focused, false);
  assert.strictEqual(painted.commits, 1);
  assert.ok(painted.detail.indexOf('9.5') >= 0, painted.detail);
  await p.evaluate(() => {
    const input = document.querySelector('[data-cd-in="level"]');
    input.focus();
    input.value = '4';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
  });
  const blurred = await p.evaluate(() => document.querySelector('.cd-detail').textContent);
  assert.ok(blurred.indexOf('9.5') >= 0 && blurred.indexOf('Incline 4') >= 0, blurred);
  await p.click('[data-sel="1"]');
  await p.waitForFunction(() => window.__wbPlayer.idx === 1);
  const carried = await p.evaluate(() => {
    const S = window.__wbPlayer;
    return { idx: S.idx, name: document.querySelector('.pl-info .pl-name').textContent, pace: S.results[0].pace };
  });
  assert.strictEqual(carried.idx, 1);
  assert.strictEqual(carried.name, 'Goblet squat');
  assert.strictEqual(carried.pace, 9.5);

  await open(shortW, '#/play/');
  await p.click('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(2000);
  await p.evaluate(() => {
    const input = document.querySelector('[data-cd-in="pace"]');
    input.focus();
    input.value = '8';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.value = '8.5';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await advance(7000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'complete');
  const endedTyped = await p.evaluate(() => {
    const segs = window.__wbPlayer.results[0].segments;
    return { paces: segs.map(function (seg) { return seg.pace; }), last: segs[segs.length - 1].pace };
  });
  assert.strictEqual(endedTyped.last, 8.5, JSON.stringify(endedTyped));
  assert.ok(endedTyped.paces.indexOf(8) < 0, JSON.stringify(endedTyped));

  await open(full, '#/play/');
  await p.click('[data-sel="1"]', { button: 'right' });
  await wait(80);
  const right = await p.evaluate(() => ({
    idx: window.__wbPlayer.idx,
    name: document.querySelector('.pl-info .pl-name').textContent
  }));
  assert.strictEqual(right.idx, 0);
  assert.strictEqual(right.name, 'Treadmill run');

  assert.deepStrictEqual(errs, []);
  console.log('CARDIO RESTORE OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
