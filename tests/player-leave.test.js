// Leaving the workout player clears the live session and leftover handlers.
// Playing, pausing, finishing, and saving stay on the existing player tests.
// node tests/player-leave.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const playerSrc = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
assert.strictEqual(playerSrc.indexOf("a === 'pause'"), -1, 'dead Pause handler stays gone');
assert.strictEqual(playerSrc.indexOf("a === 'skip'"), -1, 'dead Skip handler stays gone');
assert.strictEqual(playerSrc.indexOf("a === 'back'"), -1, 'dead Back handler stays gone');
assert.ok(playerSrc.indexOf("a === 'skipset'") !== -1, 'paused Skip stays');
assert.ok(playerSrc.indexOf("a === 'resume'") !== -1, 'paused Resume stays');
assert.ok(playerSrc.indexOf('window.__wbPlayer = null') !== -1, 'unmount clears the live session');

const mk = function (o) { return M.normalizeExercise(M.newExercise(o)); };
const w = M.newWorkout('Leave check');
w.items = [
  mk({ name: 'Curl', sets: 2, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 } })
];
const data = M.emptyData();
data.workouts.push(w);

function leftover(page) {
  return page.evaluate(function () {
    var app = document.getElementById('app');
    var keySrc = app && app.onkeydown ? String(app.onkeydown) : '';
    var mouseSrc = app && app.onmousedown ? String(app.onmousedown) : '';
    var clickSrc = app && app.onclick ? String(app.onclick) : '';
    return {
      player: window.__wbPlayer == null ? null : window.__wbPlayer,
      playing: document.body.classList.contains('playing'),
      playerClick: clickSrc.indexOf('data-p') !== -1 && clickSrc.indexOf('primary') !== -1,
      playerKey: keySrc.indexOf('data-cd-in') !== -1,
      playerMouse: mouseSrc.indexOf('data-cd') !== -1,
      hash: location.hash
    };
  });
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.accept(); });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (/supabase\.co|stripe\.com|resend\.com/i.test(url)) return req.abort('blockedbyclient');
    req.continue();
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js')(page);
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));

  await page.goto(URL + '#/play/' + w.id, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-screen', { timeout: 15000 });
  const started = await leftover(page);
  assert.ok(await page.evaluate(function () { return !!(window.__wbPlayer && window.__wbPlayer.queue); }), 'player session starts');
  assert.strictEqual(started.playerKey, true, 'player key handler is bound while running');
  assert.strictEqual(await page.$$eval('[data-p=pause], [data-p=skip], [data-p=back], .pl-ctl', function (els) { return els.length; }), 0);

  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/workouts') === 0 && !document.body.classList.contains('playing');
  }, { timeout: 10000 });
  const afterMid = await leftover(page);
  assert.strictEqual(afterMid.player, null, 'leaving mid-workout clears the live session');
  assert.strictEqual(afterMid.playerClick, false, 'leaving mid-workout clears player click handler');
  assert.strictEqual(afterMid.playerKey, false, 'leaving mid-workout clears player key handler');
  assert.strictEqual(afterMid.playerMouse, false, 'leaving mid-workout clears player mouse handler');
  assert.strictEqual(afterMid.playing, false);

  await page.goto(URL + '#/play/' + w.id, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-screen', { timeout: 15000 });
  await page.click('[data-p=primary]');
  await page.waitForFunction(function () { return window.__wbPlayer && window.__wbPlayer.idx === 1; }, { timeout: 10000 });
  await page.click('[data-p=primary]');
  await page.waitForSelector('.pl-modal, .pl-done', { timeout: 10000 });
  if (await page.$('[data-p=endnow]')) await page.click('[data-p=endnow]');
  await page.waitForSelector('.pl-done', { timeout: 10000 });
  assert.ok(await page.evaluate(function () { return !!(window.__wbPlayer && window.__wbPlayer.done); }), 'finished session stays until leave');
  await page.click('[data-p=exit]');
  await page.waitForFunction(function () {
    return location.hash.indexOf('#/w/') === 0 && !document.body.classList.contains('playing');
  }, { timeout: 10000 });
  const afterDone = await leftover(page);
  assert.strictEqual(afterDone.player, null, 'leaving the finished summary clears the session');
  assert.strictEqual(afterDone.playerClick, false, 'leaving the finished summary clears player click handler');
  assert.strictEqual(afterDone.playerKey, false, 'leaving the finished summary clears player key handler');
  assert.strictEqual(afterDone.playerMouse, false, 'leaving the finished summary clears player mouse handler');

  const saved = await page.evaluate(function (key) { return JSON.parse(localStorage.getItem(key)); }, M.STORAGE_KEY);
  assert.strictEqual(saved.sessions.length, 1, 'finishing still saves the session');
  assert.ok(saved.sessions[0].results.length === 2);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('PLAYER LEAVE OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
