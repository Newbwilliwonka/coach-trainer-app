// Time boxes in edit exercise, new exercise, edit circuit, and new circuit.
// node tests/time-entry.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const C = require('../circuit-model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const TAG = process.env.SHOT_TAG || '';
const DIR = process.env.SHOT_DIR || '/opt/cursor/artifacts/time-fields';
const CID = '11111111-1111-4111-8111-111111111111';

function timerExercise(name) {
  return M.normalizeExercise(M.newExercise({
    name: name,
    sets: 2,
    weight: { unit: 'bodyweight', value: null },
    mode: 'timer',
    modeConfig: { workSec: 45, restSec: 15, repsType: null }
  }));
}

function savedCircuit(name) {
  let doc = C.blank();
  doc.id = CID;
  doc.name = name;
  const added = C.addStation(doc);
  assert.strictEqual(added.ok, true, added.error);
  doc = added.circuit;
  const set = C.setExercise(doc, added.station.id, { source: 'manual', name: 'Squat' });
  assert.strictEqual(set.ok, true, set.error);
  doc = set.circuit;
  doc.order = C.tapStation(doc.stations, doc.order, added.station.id);
  doc.clock = { workSec: 45, moveSec: 15, rounds: 1 };
  const payload = C.toPayload(doc);
  assert.strictEqual(payload.ok, true, (payload.errors || []).join(' '));
  return {
    id: CID,
    name: name,
    data: payload.data,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

async function shot(page, name) {
  if (!TAG) return;
  fs.mkdirSync(DIR, { recursive: true });
  await page.evaluate(function () {
    var toast = document.getElementById('toast');
    if (toast) toast.classList.remove('show');
  });
  await page.screenshot({
    path: path.join(DIR, name + '-' + TAG + '.jpg'),
    type: 'jpeg',
    quality: 80
  });
}

(async () => {
  const plank = timerExercise('Plank');
  const workout = M.newWorkout('Morning lift');
  workout.items = [plank];
  const data = M.emptyData();
  data.workouts.push(workout);
  const circuit = savedCircuit('Evening class');
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(function (session, profile, circuitRow) {
    var current;
    var rows = [circuitRow];
    function patch(api) {
      if (!api || api.__timeStub) return api;
      api.__timeStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      api.profile = function () { return Promise.resolve(profile); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve(rows.map(function (row) { return JSON.parse(JSON.stringify(row)); })); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.saveCircuit = function (row) {
        var id = row.id || '22222222-2222-4222-8222-222222222222';
        var saved = {
          id: id,
          name: row.name,
          data: JSON.parse(JSON.stringify(row.data)),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        var at = -1;
        rows.forEach(function (item, i) { if (item.id === saved.id) at = i; });
        if (at >= 0) rows[at] = saved;
        else rows.unshift(saved);
        window.__savedClock = saved.data.clock;
        window.__savedId = id;
        return Promise.resolve(saved);
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } }, {
    id: 'allow-test',
    email: 'kinisiathletics@gmail.com',
    membership: 'master_trainer',
    intended_plan: 'master_trainer',
    display_name: 'Coach Lee'
  }, circuit);

  await page.goto(URL);
  await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));

  await page.goto(URL + '#/w/' + workout.id + '/ex/' + plank.id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-b="cfg.wm"]');
  await page.waitForFunction(function () { return document.getElementById('title').textContent === 'Edit exercise'; });
  await page.evaluate(function () { document.querySelector('[data-b="cfg.wm"]').scrollIntoView({ block: 'center' }); });
  const editWidth = await page.$eval('[data-b="cfg.wm"]', function (el) { return el.getBoundingClientRect().width; });
  if (TAG === 'before') assert.ok(editWidth > 60, String(editWidth));
  else assert.ok(editWidth < 64, String(editWidth));
  await shot(page, 'edit-exercise');
  await page.evaluate(function () {
    var min = document.querySelector('[data-b="cfg.wm"]');
    var sec = document.querySelector('[data-b="cfg.ws"]');
    min.value = '';
    sec.value = '90';
    min.dispatchEvent(new Event('input', { bubbles: true }));
    sec.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.tap('[data-a=save]');
  await page.waitForFunction(function () { return location.hash.indexOf('/ex/') === -1; });
  assert.strictEqual(await page.evaluate(function (key) {
    return JSON.parse(localStorage.getItem(key)).workouts[0].items[0].modeConfig.workSec;
  }, M.STORAGE_KEY), 90);

  await page.goto(URL + '#/w/' + workout.id + '/ex/new');
  await page.waitForSelector('[data-seg="mode"][data-v="timer"]');
  await page.waitForFunction(function () { return document.getElementById('title').textContent === 'New exercise'; });
  await page.click('[data-seg="source"][data-v="custom"]');
  await page.click('[data-seg="mode"][data-v="timer"]');
  await page.waitForSelector('[data-b="cfg.wm"]');
  await page.evaluate(function () { document.querySelector('[data-b="cfg.wm"]').scrollIntoView({ block: 'center' }); });
  await shot(page, 'new-exercise');
  await page.evaluate(function () {
    var name = document.querySelector('[data-b="name"]');
    var min = document.querySelector('[data-b="cfg.wm"]');
    var sec = document.querySelector('[data-b="cfg.ws"]');
    name.value = 'Bike';
    min.value = '';
    sec.value = '90';
    name.dispatchEvent(new Event('input', { bubbles: true }));
    min.dispatchEvent(new Event('input', { bubbles: true }));
    sec.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.tap('[data-a=save]');
  await page.waitForFunction(function () { return location.hash.indexOf('/ex/') === -1; });
  const created = await page.evaluate(function (key) {
    return JSON.parse(localStorage.getItem(key)).workouts[0].items.filter(function (item) { return item.name === 'Bike'; })[0];
  }, M.STORAGE_KEY);
  assert.strictEqual(created.modeConfig.workSec, 90);
  assert.strictEqual(created.modeConfig.restSec, 15);

  async function clock90(label, prepare) {
    await page.waitForSelector('#circuit-work-m');
    await page.waitForSelector('#circuit-name.bar-name');
    await page.evaluate(function () { document.getElementById('circuit-work-m').scrollIntoView({ block: 'center' }); });
    const look = await page.$eval('#circuit-work-m', function (el) {
      var style = getComputedStyle(el);
      return { width: el.getBoundingClientRect().width, border: style.borderTopWidth, color: style.color };
    });
    if (TAG === 'before') assert.ok(look.width >= 60, String(look.width));
    else assert.ok(look.width < 50, String(look.width));
    assert.strictEqual(look.border, '0px');
    assert.strictEqual(look.color, 'rgb(17, 24, 39)');
    await shot(page, label);
    if (prepare) await prepare();
    await page.evaluate(function () {
      var min = document.getElementById('circuit-work-m');
      var sec = document.getElementById('circuit-work-s');
      min.value = '';
      sec.value = '90';
      min.dispatchEvent(new Event('input', { bubbles: true }));
      sec.dispatchEvent(new Event('input', { bubbles: true }));
      window.__savedClock = null;
    });
    await page.click('[data-act=save]');
    await page.waitForFunction(function () {
      return window.__savedClock && window.__savedClock.workSec === 90;
    });
    var id = await page.evaluate(function () { return window.__savedId; });
    await page.goto(URL + '#/circuits/' + id);
    await page.waitForFunction(function () {
      var min = document.getElementById('circuit-work-m');
      var sec = document.getElementById('circuit-work-s');
      return min && sec && min.value === '1' && sec.value === '30';
    });
  }

  await page.goto(URL + '#/circuits/' + CID);
  await clock90('edit-circuit');
  await page.goto(URL + '#/circuits/new');
  await clock90('new-circuit', async function () {
    await page.click('#circuit-name');
    await page.waitForSelector('#circuit-name-input');
    await page.keyboard.type('Saturday class');
    await page.keyboard.press('Enter');
    await page.waitForSelector('button#circuit-name');
    await page.click('[data-act=add]');
    await page.waitForSelector('#circuit-ex-name');
    await page.type('#circuit-ex-name', 'Squat');
    await page.click('[data-act=manual-exercise]');
    await page.waitForSelector('.wb-tile');
    await page.evaluate(function () {
      var tile = document.querySelector('.wb-tile');
      var rect = tile.getBoundingClientRect();
      var x = rect.left + 12;
      var y = rect.top + 12;
      tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
      tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
    });
    await page.waitForFunction(function () { return document.querySelectorAll('.circuit-num:not(.is-open)').length === 1; });
  });

  assert.deepStrictEqual(errors, []);
  console.log('TIME ENTRY OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
