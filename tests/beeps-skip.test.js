// Skip into rest: finish chime only on the last timed set. node tests/beeps-skip.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await require('./allow.js')(page);
  page.on('dialog', d => d.accept());

  async function boot(w) {
    const data = M.emptyData(); data.workouts = [w];
    await page.goto(URL);
    await page.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
    await page.goto(URL + '#/play/' + w.id);
    await page.reload();
    await page.waitForSelector('.pl-screen');
  }
  async function skipIntoRest() {
    await page.evaluate(() => document.querySelector('[data-p=primary]').click());
    await page.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.phase === 'work', { timeout: 10000 });
    await page.evaluate(() => {
      const S = window.__wbPlayer;
      S.acc = 800; S.t0 = performance.now(); S.running = true;
      document.querySelector('[data-p=primary]').click();
    });
    await page.evaluate(() => document.querySelector('[data-p=skipset]').click());
    return page.evaluate(() => {
      const S = window.__wbPlayer;
      const log = (S.toneLog || []).map(t => t.kind);
      return { phase: S.phase, cue: log[log.length - 1], rest: log.filter(k => k === 'rest').length, done: log.filter(k => k === 'done').length };
    });
  }

  const two = M.newWorkout('Two sets');
  two.items = [mk({ name: 'Wall', sets: 2, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 8, restSec: 5, repsType: null } })];
  await boot(two);
  const earlier = await skipIntoRest();
  assert.deepStrictEqual(earlier, { phase: 'rest', cue: 'rest', rest: 1, done: 0 });

  await boot(two);
  await page.evaluate(() => WBPlayer.selectStep(1));
  const last = await skipIntoRest();
  assert.deepStrictEqual(last, { phase: 'rest', cue: 'done', rest: 0, done: 1 });

  const squat = mk({ name: 'Squat', sets: 2, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 5 } });
  const hold = mk({ name: 'Hold', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 8, restSec: 5, repsType: null } });
  const early = M.newWorkout('Earlier hold');
  early.items = [squat, hold];
  M.linkSuperset(early, [squat.id, hold.id]);
  await boot(early);
  await page.evaluate(() => WBPlayer.selectStep(1)); // Hold's only set, still followed by Squat set 2
  const mid = await skipIntoRest();
  assert.deepStrictEqual(mid, { phase: 'rest', cue: 'rest', rest: 1, done: 0 });

  const lastHold = mk({ name: 'Hold', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 8, restSec: 5, repsType: null } });
  const first = mk({ name: 'Squat', sets: 1, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 0 } });
  const ss = M.newWorkout('Superset finish');
  ss.items = [first, lastHold];
  M.linkSuperset(ss, [first.id, lastHold.id]);
  await boot(ss);
  await page.evaluate(() => WBPlayer.selectStep(1));
  const end = await skipIntoRest();
  assert.deepStrictEqual(end, { phase: 'rest', cue: 'done', rest: 0, done: 1 });

  console.log('BEEP SKIP OK');
  await browser.close();
})().catch(err => { console.error(err); process.exit(1); });
