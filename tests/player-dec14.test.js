// Dec 14 player PR 1: info line, tracking header, black clocks, pills, Static, tap chips.
// node tests/player-dec14.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

function mk(o) { return M.normalizeExercise(M.newExercise(o)); }
function workout(name, items) {
  const w = M.newWorkout(name);
  w.items = items;
  return w;
}

const goblet = mk({ name: 'Goblet squat', sets: 1, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 } });
const goblet2 = mk({ name: 'Goblet squat', sets: 2, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 } });
const push = mk({ name: 'Push-up', sets: 2, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 12, restSec: 30 } });
const noRest = mk({ name: 'Push-up', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 12, restSec: 0 } });
const tail = mk({ name: 'Row', sets: 1, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } });
const bike = mk({ name: 'Bike sprints', sets: 2, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 20, repsType: 'number', count: 15 } });
bike.modeConfig.restSec = 10;
const bikeOne = mk({ name: 'Bike sprints', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 20, repsType: 'number', count: 15 } });
bikeOne.modeConfig.restSec = 10;
const wall = mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 30, restSec: 15, repsType: null } });
const plank = mk({ name: 'Plank hold', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 30, restSec: 15, repsType: 'static' } });
const hang = mk({ name: 'Dead hang', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'static', restSec: 20 } });
const ivStatic = mk({ name: 'Static sprint', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 20, repsType: 'static' } });
ivStatic.modeConfig.restSec = 10;
const timedSs = mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 0, repsType: null } });
const cardio = mk({ name: 'Treadmill run', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 600, pace: 7.5, paceUnit: 'mph', level: 7, levelKind: 'incline', rpe: 7 } });

const repsRest = workout('Reps rest', [goblet, tail]);
const repsNone = workout('Reps none', [noRest]);
const ss = workout('Superset', [goblet2, push]);
M.linkSuperset(ss, [goblet2.id, push.id]);
const pillSs = workout('Pill superset', [timedSs, tail]);
M.linkSuperset(pillSs, [timedSs.id, tail.id]);
const interval = workout('Interval', [bike, wall]);
const intervalEnd = workout('Interval end', [bikeOne]);
const timerW = workout('Timer', [wall]);
const staticW = workout('Static', [plank]);
const staticReps = workout('Static reps', [hang]);
const staticIv = workout('Static interval', [ivStatic]);
const cardioW = workout('Cardio', [cardio]);

const data = M.emptyData();
[repsRest, repsNone, ss, pillSs, interval, intervalEnd, timerW, staticW, staticReps, staticIv, cardioW].forEach(function (w) { data.workouts.push(w); });

const BLACK = 'rgb(17, 24, 39)';
const GREEN = 'rgb(18, 109, 73)';
const near = (n, want, msg) => assert.ok(Math.abs(n - want) <= 1, msg + ' ' + n);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  await require('./allow.js').blockLiveSupabase(p);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', d => d.accept());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = async s => { await p.click(s); await wait(80); };
  const adv = async ms => { await p.evaluate(ms => { window.__wbClockOffset = (window.__wbClockOffset || 0) + ms; }, ms); await wait(180); };

  async function open(w, hash) {
    await p.goto(URL);
    await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
    await p.goto(URL + hash + w.id);
    await p.reload();
    await p.waitForSelector('.pl-screen, .cd-clock', { timeout: 15000 });
    await wait(60);
  }
  function read() {
    return p.evaluate(() => {
      function box(el) {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height, t: el.textContent };
      }
      const meta = document.querySelector('.pl-meta');
      const rest = document.querySelector('.pl-meta-rest');
      const screen = document.querySelector('.pl-screen, .cd-clock');
      const pv = document.getElementById('pv-not-tracked');
      const top = document.querySelector('.pl-top');
      const ro = document.getElementById('ro');
      const hint = document.querySelector('.pl-hint');
      const hints = [...document.querySelectorAll('.pl-hint')].filter(el => el.textContent.trim()).map(el => ({
        t: el.textContent,
        h: el.getBoundingClientRect().height,
        fs: getComputedStyle(el).fontSize,
        pad: getComputedStyle(el).padding
      }));
      const ths = [...document.querySelectorAll('.pl-th')].map(el => {
        const span = el.querySelector('b') && el.querySelector('span');
        return span ? span.textContent : '';
      }).filter(Boolean);
      const track = document.querySelector('.pl-track');
      const S = window.__wbPlayer;
      const tap = document.getElementById('cd-tap');
      return {
        phase: S && S.phase,
        idx: S && S.idx,
        meta: meta ? meta.textContent : null,
        kids: meta ? [...meta.children].map(el => el.textContent) : [],
        html: meta ? meta.innerHTML : '',
        rest: box(rest),
        chips: [...document.querySelectorAll('.pl-top .pl-chip')].map(box),
        ths: ths,
        trackSet: track ? /Set \d+\/\d+|Interval \d+\/\d+/.test(track.textContent) : false,
        car: [...document.querySelectorAll('.pl-set')].map(el => el.textContent),
        ro: ro ? ro.textContent : null,
        roColor: ro ? getComputedStyle(ro).color : null,
        hint: hint && hint.textContent.trim() ? hint.textContent : '',
        hints: hints,
        pv: box(pv),
        pvBg: pv ? getComputedStyle(pv).backgroundColor : null,
        pvColor: pv ? getComputedStyle(pv).color : null,
        pvInTop: !!(pv && top && top.contains(pv)),
        screen: box(screen),
        tap: tap ? { h: tap.getBoundingClientRect().height, fs: getComputedStyle(tap).fontSize, pad: getComputedStyle(tap).padding, t: tap.textContent, box: box(tap) } : null,
        metaTop: meta ? getComputedStyle(meta).marginTop : null
      };
    });
  }

  await open(repsRest, '#/play/');
  let s = await read();
  assert.deepStrictEqual(s.kids, ['Current', '0:30 rest']);
  assert.ok(!/·\s*<span class="pl-meta-rest"/.test(s.html), s.html);
  assert.ok(!/reps|lb|kg|Bodyweight|Static hold/i.test(s.kids[0]), s.kids.join('|'));
  near(s.rest.r, 378, 'reps rest right');
  assert.strictEqual(s.ths[0], 'Goblet squat · 1/1');
  assert.ok(/^\S.* · \d+\/\d+$/.test(s.ths[0]), s.ths[0]);
  assert.strictEqual(s.trackSet, false);
  assert.strictEqual(s.car[0], 'Set 1/1');
  assert.strictEqual(s.hint, 'Tap to rest');
  near(s.hints[0].h, 20, 'tap to rest height');
  assert.strictEqual(s.hints[0].fs, '12px');
  assert.strictEqual(s.hints[0].pad, '0px 10px');
  assert.strictEqual(s.metaTop, '8px');
  assert.strictEqual(s.ro, null);
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.deepStrictEqual(s.kids, ['Completed', '0:30 rest']);
  near(s.rest.r, 378, 'rest phase right');
  assert.strictEqual(s.roColor, GREEN);
  assert.strictEqual(s.hint, 'Tap to Skip');
  near(s.hints[0].h, 20, 'tap to skip height');

  await open(repsNone, '#/play/');
  s = await read();
  assert.deepStrictEqual(s.kids, ['Current']);
  assert.strictEqual(s.rest, null);
  assert.strictEqual(s.hint, 'Tap to finish');
  near(s.hints[0].h, 20, 'tap to finish height');
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'complete');
  assert.deepStrictEqual(s.kids, ['Current']);
  assert.ok(!/Completed|rest/.test(s.meta), s.meta);

  await open(ss, '#/play/');
  s = await read();
  assert.deepStrictEqual(s.kids, ['Current']);
  assert.strictEqual(s.hint, 'Tap for next');
  near(s.hints[0].h, 20, 'tap for next height');
  assert.strictEqual(s.chips.length, 1);
  assert.strictEqual(s.chips[0].t, 'Superset');
  near(s.chips[0].r, 366, 'superset right, no mode pill');
  assert.strictEqual(s.ths[0], 'Goblet squat · 1/2');
  assert.ok(s.car.indexOf('Set 1/2') !== -1);
  await click('[data-sel="1"]');
  s = await read();
  assert.deepStrictEqual(s.kids, ['Current', '0:30 rest']);
  assert.strictEqual(s.ths[0], 'Push-up · 1/2');
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.deepStrictEqual(s.kids, ['Completed', '0:30 rest']);
  assert.deepStrictEqual(s.ths, ['Goblet squat · 1/2', 'Push-up · 1/2']);
  assert.strictEqual(s.chips[0].t, 'Rest');
  assert.strictEqual(s.chips[1].t, 'Superset');
  near(s.chips[0].x, 24, 'rest pill left');
  near(s.chips[1].r, 366, 'superset right on rest');

  await open(pillSs, '#/play/');
  s = await read();
  assert.strictEqual(s.chips[0].t, 'Ready');
  assert.strictEqual(s.chips[1].t, 'Superset');
  near(s.chips[0].x, 24, 'mode pill left');
  near(s.chips[1].r, 366, 'superset right');
  assert.deepStrictEqual(s.kids, ['Current · 0:20 work']);

  await open(interval, '#/play/');
  s = await read();
  assert.deepStrictEqual(s.kids, ['Current · 0:20 Interval']);
  assert.ok(!/Completed|rest/i.test(s.meta), s.meta);
  assert.strictEqual(s.ths[0], 'Bike sprints · 1/2');
  assert.strictEqual(s.trackSet, false);
  assert.ok(s.car.indexOf('Interval 1/2') !== -1 && s.car.indexOf('Interval 2/2') !== -1, s.car.join(','));
  assert.strictEqual(s.chips[0].t, 'Interval');
  near(s.chips[0].x, 24, 'interval pill left');
  assert.strictEqual(s.roColor, BLACK);
  assert.strictEqual(s.hint, 'Tap to start');
  near(s.hints[0].h, 20, 'tap to start height');
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'standoff');
  assert.deepStrictEqual(s.kids, ['Current · 0:20 Interval']);
  assert.strictEqual(s.roColor, BLACK);
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.hint, 'Tap to resume');
  near(s.hints[0].h, 20, 'tap to resume height');
  await click('[data-p=primary]');
  await adv(5200);
  s = await read();
  assert.strictEqual(s.phase, 'work');
  assert.strictEqual(s.roColor, BLACK);
  assert.ok(!/Completed|rest/i.test(s.meta), s.meta);
  await adv(20100);
  s = await read();
  assert.strictEqual(s.phase, 'work');
  assert.strictEqual(s.idx, 1);
  assert.deepStrictEqual(s.kids, ['Current · 0:20 Interval']);
  assert.strictEqual(s.ths[0], 'Bike sprints · 2/2');
  await adv(20100);
  s = await read();
  assert.notStrictEqual(s.phase, 'rest');
  assert.strictEqual(s.idx, 2);
  assert.ok(s.kids[0].indexOf('Current') === 0, s.kids.join('|'));

  await open(intervalEnd, '#/play/');
  await click('[data-p=primary]');
  await adv(5200);
  await adv(20100);
  s = await read();
  assert.strictEqual(s.phase, 'complete');
  assert.strictEqual(s.ro, '0:00');
  assert.strictEqual(s.roColor, BLACK);
  assert.ok(!/Completed|rest/i.test(s.meta || ''), s.meta);

  await open(timerW, '#/play/');
  s = await read();
  assert.deepStrictEqual(s.kids, ['Current · 0:30 work', '0:15 rest']);
  assert.strictEqual(s.ths[0], 'Wall sit · 1/1');
  assert.strictEqual(s.roColor, BLACK);
  assert.strictEqual(s.chips[0].t, 'Ready');
  await click('[data-p=primary]');
  await adv(5200);
  s = await read();
  assert.strictEqual(s.phase, 'work');
  assert.strictEqual(s.roColor, BLACK);
  assert.deepStrictEqual(s.kids, ['Current · 0:30 work', '0:15 rest']);
  await adv(30100);
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.deepStrictEqual(s.kids, ['Completed · 0:30 work', '0:15 rest']);
  assert.strictEqual(s.roColor, GREEN);

  await open(staticW, '#/play/');
  s = await read();
  assert.strictEqual(s.chips[0].t, 'Static');
  near(s.chips[0].x, 24, 'static pill left');
  assert.ok(s.kids[0].indexOf('Current · Static') === 0, s.kids.join('|'));
  assert.deepStrictEqual(s.kids, ['Current · Static · 0:30 work', '0:15 rest']);
  assert.ok(!/Static hold/.test(s.meta + s.chips[0].t));
  assert.strictEqual(s.ths[0], 'Plank hold · 1/1');
  assert.strictEqual(s.roColor, BLACK);
  await click('[data-p=primary]');
  await adv(5200);
  await adv(30100);
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.deepStrictEqual(s.kids, ['Completed · Static · 0:30 work', '0:15 rest']);
  assert.strictEqual(s.chips[0].t, 'Rest');
  assert.strictEqual(s.roColor, GREEN);

  await open(staticReps, '#/play/');
  s = await read();
  assert.strictEqual(s.chips[0].t, 'Static');
  assert.deepStrictEqual(s.kids, ['Current · Static', '0:20 rest']);
  assert.ok(!/Static hold/.test(s.meta));
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'work');
  assert.strictEqual(s.chips[0].t, 'Static');
  assert.deepStrictEqual(s.kids, ['Current · Static', '0:20 rest']);
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.deepStrictEqual(s.kids, ['Completed · Static', '0:20 rest']);

  await open(staticIv, '#/play/');
  s = await read();
  assert.strictEqual(s.chips[0].t, 'Static');
  assert.deepStrictEqual(s.kids, ['Current · Static · 0:20 Interval']);
  assert.ok(!/Completed|rest/i.test(s.meta), s.meta);
  await click('[data-p=primary]');
  await adv(5200);
  await adv(20100);
  s = await read();
  assert.strictEqual(s.phase, 'complete');
  assert.notStrictEqual(s.phase, 'rest');

  await open(repsRest, '#/play/');
  await click('[data-p=primary]');
  await click('[data-sel="1"]');
  await click('[data-sel="0"]');
  s = await read();
  assert.strictEqual(s.hint, 'Logged · tap to redo');
  near(s.hints[0].h, 20, 'logged redo height');
  assert.deepStrictEqual(s.kids, ['Current', '0:30 rest']);

  await open(repsRest, '#/view/');
  s = await read();
  assert.strictEqual(s.pvInTop, false);
  assert.strictEqual(s.pvBg, BLACK);
  assert.strictEqual(s.pvColor, 'rgb(255, 255, 255)');
  near(s.pv.x, s.screen.x + 12, 'preview left');
  near(s.pv.b, s.screen.b - 12, 'preview bottom');
  near(s.pv.h, 20, 'preview height');
  assert.ok(s.pv.r < 390 - 40, 'preview is not on the right');
  await click('[data-p=primary]');
  s = await read();
  assert.strictEqual(s.phase, 'rest');
  assert.strictEqual(s.pvBg, BLACK);
  assert.strictEqual(s.pvColor, 'rgb(255, 255, 255)');
  assert.strictEqual(s.pvInTop, false);
  near(s.pv.x, s.screen.x + 12, 'preview left on rest');
  near(s.pv.b, s.screen.b - 12, 'preview bottom on rest');
  assert.strictEqual(s.chips[0].t, 'Rest');
  near(s.chips[0].x, 24, 'preview rest pill');

  await open(interval, '#/view/');
  s = await read();
  assert.strictEqual(s.pvInTop, false);
  assert.strictEqual(s.pvBg, BLACK);
  near(s.pv.x, s.screen.x + 12, 'interval preview left');
  near(s.pv.b, s.screen.b - 12, 'interval preview bottom');
  await open(staticW, '#/view/');
  s = await read();
  assert.strictEqual(s.chips[0].t, 'Static');
  assert.strictEqual(s.pvBg, BLACK);
  near(s.pv.b, s.screen.b - 12, 'static preview bottom');

  await open(cardioW, '#/play/');
  s = await read();
  assert.strictEqual(s.roColor, BLACK);
  assert.strictEqual(s.chips[0].t, 'Cardio');
  near(s.chips[0].x, 24, 'cardio pill left');
  assert.ok(s.tap && s.tap.fs === '12px', JSON.stringify(s.tap));
  assert.strictEqual(s.tap.pad, '0px 10px');
  near(s.tap.h, 20, 'cardio tap height');
  assert.strictEqual(s.ths[0], 'Treadmill run');
  assert.deepStrictEqual(s.kids, ['Current', 'Total time 10:00', 'Segment 1 · 0:00']);
  assert.strictEqual(s.car[0], 'Cardio 1/1');
  await open(cardioW, '#/view/');
  s = await read();
  assert.strictEqual(s.roColor, BLACK);
  assert.strictEqual(s.pvInTop, false);
  assert.strictEqual(s.pvBg, BLACK);
  assert.strictEqual(s.pvColor, 'rgb(255, 255, 255)');
  near(s.pv.x, s.screen.x + 12, 'cardio preview left');
  near(s.pv.b, s.screen.b - 12, 'cardio preview bottom');
  assert.ok(s.pv.r <= s.tap.box.x - 4, 'preview overlaps cardio tap ' + s.pv.r + ' ' + s.tap.box.x);

  const playerSrc = require('fs').readFileSync(require('path').join(__dirname, '..', 'player.js'), 'utf8');
  assert.ok(playerSrc.indexOf("exT.mode === 'stopwatch' ? 'Attempt'") !== -1, 'stopwatch tracking header stays Attempt');
  assert.ok(playerSrc.indexOf("if (ex.mode === 'stopwatch') return '';") !== -1, 'stopwatch info line stays empty');

  assert.deepStrictEqual(errs, []);
  console.log('PLAYER DEC14 OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
