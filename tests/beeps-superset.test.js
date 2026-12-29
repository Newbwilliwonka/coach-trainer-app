// Superset finish chime plays once, at the last work. node tests/beeps-superset.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

(async () => {
  const timer = mk({ name: 'Wall', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 4, restSec: 4, repsType: null } });
  const sprint = mk({ name: 'Sprint', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 4, repsType: null } });
  const bike = mk({ name: 'Bike', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 4 } });
  const w = M.newWorkout('Mixed superset');
  w.items = [bike, sprint, timer];
  M.linkSuperset(w, [bike.id, sprint.id, timer.id]);
  const data = M.emptyData();
  data.workouts = [w];

  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await require('./allow.js')(page);
  await page.goto(URL);
  await page.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
  await page.goto(URL + '#/play/' + w.id);
  await page.reload();
  await page.waitForSelector('.pl-screen');
  await page.evaluate(() => {
    window.__kinds = [];
    const fire = WBClock.fireTone;
    WBClock.fireTone = function (kind, sink) {
      window.__kinds.push(kind);
      return fire(kind, sink);
    };
  });

  const click = () => page.evaluate(() => document.querySelector('[data-p=primary]').click());
  await click(); // cardio
  await page.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.idx === 1, { timeout: 10000 });
  await click(); // interval
  await page.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.idx === 2 && window.__wbPlayer.phase === 'ready', { timeout: 15000 });
  await click(); // timer
  await page.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.phase === 'rest', { timeout: 15000 });
  await page.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.prompt, { timeout: 10000 });

  const kinds = await page.evaluate(() => window.__kinds);
  assert.strictEqual(kinds.filter(k => k === 'done').length, 1, kinds.join(' '));
  assert.strictEqual(kinds[kinds.length - 1], 'go', kinds.join(' '));
  assert.ok(kinds.lastIndexOf('done') < kinds.length - 1, kinds.join(' '));
  console.log('BEEP SUPERSET OK', kinds.join(' '));
  await browser.close();
})().catch(err => { console.error(err); process.exit(1); });
