// Agenda prescriptions. node tests/player-rx.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

const rx = M.newWorkout('Prescriptions');
rx.items = [
  mk({ name: 'Squat', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 10 } }),
  mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 10, repsType: 'static' } }),
  mk({ name: 'Loaded hold', sets: 1, weight: { unit: 'lb', value: 25 }, mode: 'timer', modeConfig: { workSec: 45, restSec: 10, repsType: 'static' } }),
  mk({ name: 'Bike', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 20 * 60, pace: null, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null } })
];
const data = M.emptyData();
data.workouts.push(rx);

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
  await p.goto(URL + '#/play/' + rx.id);
  await p.reload();
  await p.waitForSelector('.pl-screen');
  await wait(80);
  const row = () => p.$eval('.pl-upnext .pl-round-row', e => [...e.children].map(n => n.textContent.trim()).join(' '));
  const settled = async () => {
    await p.waitForFunction(() => !document.querySelector('.pl-upnext-track.is-sliding'), { timeout: 2000 });
    await wait(40);
    return row();
  };
  assert.strictEqual(await row(), '1/1 Wall sit Next 0:45 hold');
  const replay = await p.evaluate(() => {
    WBPlayer.selectStep(1);
    const during = {
      sliding: !!document.querySelector('.pl-upnext-track.is-sliding'),
      first: document.querySelector('.pl-upnext .pl-round-name').textContent
    };
    WBPlayer.redraw();
    const rows = [...document.querySelectorAll('.pl-upnext .pl-round-row')];
    return {
      during: during,
      sliding: !!document.querySelector('.pl-upnext-track.is-sliding'),
      first: rows[0].querySelector('.pl-round-name').textContent,
      tagged: rows[0].querySelector('.pl-next').textContent,
      names: rows.map(function (r) { return r.querySelector('.pl-round-name').textContent; }),
      count: rows.length
    };
  });
  assert.strictEqual(replay.during.sliding, true, 'the advance still slides once');
  assert.strictEqual(replay.during.first, 'Wall sit');
  assert.strictEqual(replay.sliding, false, 'a redraw during the slide does not replay it');
  assert.strictEqual(replay.first, 'Loaded hold');
  assert.strictEqual(replay.tagged, 'Next');
  assert.ok(replay.names.indexOf('Wall sit') === -1, replay.names.join(','));
  assert.ok(replay.count <= 3, replay.count);
  const laid = await p.evaluate(() => {
    const track = getComputedStyle(document.querySelector('.pl-track'));
    const label = getComputedStyle(document.querySelector('.pl-f > span'));
    const input = document.querySelector('.pl-step input');
    const field = input.getBoundingClientRect().width;
    const box = document.querySelector('.pl-track').getBoundingClientRect().width;
    const count = document.querySelector('.pl-th').textContent;
    const next = getComputedStyle(document.querySelector('.pl-tile-next'));
    const title = getComputedStyle(document.querySelector('.pl-list .pl-car-h'));
    const end = document.querySelector('.pl-endw').getBoundingClientRect();
    const list = document.querySelector('.pl-list').getBoundingClientRect();
    return {
      track: track.backgroundColor,
      radius: track.borderRadius,
      label: label.fontWeight + ' ' + label.fontSize + ' ' + label.color,
      narrow: field < box * 0.5,
      count: count,
      next: next.fontWeight + ' ' + next.fontSize + ' ' + next.color + ' ' + next.backgroundColor,
      title: title.textAlign,
      endW: Math.round(end.width),
      endBelow: Math.round(end.top - list.bottom)
    };
  });
  assert.strictEqual(laid.track, 'rgb(229, 231, 235)', JSON.stringify(laid));
  assert.strictEqual(laid.radius, '4px');
  assert.strictEqual(laid.label, '700 13px rgb(17, 24, 39)');
  assert.ok(laid.narrow, JSON.stringify(laid));
  assert.ok(laid.count.indexOf('Wall sit · 1/1') !== -1 && laid.count.indexOf('Set ') === -1 && laid.count.indexOf('Log') === -1, laid.count);
  assert.strictEqual(laid.next, '800 13px rgb(17, 24, 39) rgba(0, 0, 0, 0)');
  assert.strictEqual(laid.title, 'center');
  assert.ok(laid.endW < 180 && laid.endW > 80, JSON.stringify(laid));
  assert.ok(laid.endBelow >= 20 && laid.endBelow <= 32, JSON.stringify(laid));
  await p.click('[data-sel="1"]');
  assert.strictEqual(await settled(), '1/1 Loaded hold Next 0:45 · Hold × 25 lb');
  await p.click('[data-sel="2"]');
  assert.strictEqual(await settled(), '1/1 Bike Next 20:00');
  const workHint = await p.evaluate(() => {
    const hint = document.querySelector('.pl-hint');
    const cs = getComputedStyle(hint);
    return { bg: cs.backgroundColor, color: cs.color, radius: cs.borderRadius };
  });
  assert.strictEqual(workHint.bg, 'rgb(229, 231, 235)');
  assert.strictEqual(workHint.color, 'rgb(17, 24, 39)');
  assert.strictEqual(workHint.radius, '4px');

  const pair = M.newWorkout('Pair');
  pair.items = [
    mk({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 } }),
    mk({ name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } })
  ];
  M.linkSuperset(pair, pair.items.map(i => i.id));
  const paired = M.emptyData();
  paired.workouts.push(pair);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(paired));
  await p.goto(URL + '#/view/' + pair.id);
  await p.reload();
  await p.waitForSelector('.pl-chip.ss');
  const tags = await p.evaluate(() => {
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    function box(el) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        h: r.height,
        top: r.top - screen.top,
        left: r.left - screen.left,
        rightGap: screen.right - r.right,
        bottomGap: screen.bottom - r.bottom,
        bg: cs.backgroundColor,
        color: cs.color
      };
    }
    return {
      ss: box(document.querySelector('.pl-chip.ss')),
      pv: box(document.getElementById('pv-not-tracked')),
      hint: box(document.querySelector('.pl-hint'))
    };
  });
  assert.ok(tags.ss.h >= 18 && tags.ss.h <= 22, JSON.stringify(tags.ss));
  assert.ok(tags.pv.h >= 18 && tags.pv.h <= 22, JSON.stringify(tags.pv));
  assert.ok(tags.ss.top + tags.ss.h <= 34, JSON.stringify(tags.ss));
  assert.ok(Math.abs(tags.ss.rightGap - 12) <= 1, JSON.stringify(tags.ss));
  assert.ok(Math.abs(tags.pv.left - 12) <= 1, JSON.stringify(tags.pv));
  assert.ok(Math.abs(tags.pv.bottomGap - 12) <= 1, JSON.stringify(tags.pv));
  assert.ok(tags.pv.top > 40, JSON.stringify(tags.pv));
  assert.ok(Math.abs(tags.hint.rightGap - 12) <= 1, JSON.stringify(tags.hint));
  assert.ok(Math.abs(tags.hint.h - 20) <= 1, JSON.stringify(tags.hint));
  assert.strictEqual(tags.ss.bg, 'rgb(220, 38, 38)');
  assert.strictEqual(tags.ss.color, 'rgb(255, 255, 255)');
  assert.strictEqual(tags.pv.bg, 'rgb(17, 24, 39)');
  assert.strictEqual(tags.pv.color, 'rgb(255, 255, 255)');
  await p.click('[data-p=primary]');
  await wait(40);
  await p.click('[data-p=primary]');
  await wait(80);
  const restTags = await p.evaluate(() => {
    const pv = getComputedStyle(document.getElementById('pv-not-tracked'));
    const hint = getComputedStyle(document.querySelector('.pl-hint'));
    const rest = getComputedStyle(document.querySelector('.pl-chip:not(.ss)'));
    const screen = getComputedStyle(document.querySelector('.pl-screen'));
    return { pv: pv.backgroundColor, pvInk: pv.color, hint: hint.backgroundColor, hintInk: hint.color, rest: rest.color, restBg: rest.backgroundColor, screen: screen.backgroundColor };
  });
  assert.strictEqual(restTags.screen, 'rgb(255, 255, 255)');
  assert.strictEqual(restTags.pv, 'rgb(17, 24, 39)');
  assert.strictEqual(restTags.pvInk, 'rgb(255, 255, 255)');
  assert.strictEqual(restTags.hint, 'rgb(17, 24, 39)');
  assert.strictEqual(restTags.hintInk, 'rgb(255, 255, 255)');
  assert.strictEqual(restTags.restBg, 'rgb(17, 24, 39)');
  assert.strictEqual(restTags.rest, 'rgb(255, 255, 255)');
  assert.deepStrictEqual(errs, []);
  console.log('RX OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
