// Mode buttons, hidden legacy stopwatch exercises, and the workouts link row.
// node tests/legacy-stopwatch-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const M = require('../model.js');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';
fs.mkdirSync(OUT, { recursive: true });

function profile(membership) {
  const paid = membership !== 'free_client';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'ada@example.com',
    membership: membership,
    intended_plan: paid ? membership : null,
    access_approved: true,
    profileReady: true,
    display_name: 'Ada Coach',
    complimentary: false,
    billing_status: paid ? 'active' : null,
    stripe_customer_id: paid ? 'cus_test' : null
  };
}

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];

  const shuttle = M.normalizeExercise(M.newExercise({
    name: 'Shuttle drill', sets: 2, weight: { unit: 'bodyweight', value: null },
    mode: 'stopwatch', modeConfig: { lapsEnabled: true, lapCount: 3, events: [{ lap: 1, name: 'First cone' }, { lap: 3, name: 'Finish' }] }
  }));
  const squat = M.normalizeExercise(M.newExercise({
    name: 'Goblet squat', sets: 1, weight: { unit: 'lb', value: 35 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 }
  }));
  const stored = M.emptyData();
  const workout = M.newWorkout('Legacy mix');
  workout.items = [shuttle, squat];
  stored.workouts.push(workout);

  const page = await browser.newPage();
  page.on('pageerror', function (err) { errs.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.accept('Phone workout'); });
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });
  await stubAuth(page, {
    session: { user: { id: profile('trainer').id, email: 'ada@example.com' } },
    profile: profile('trainer')
  });
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(stored));
  await page.goto(URL + '#/w/' + workout.id + '/edit', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-a=add]');
  const names = await page.$$eval('.card .name', function (els) { return els.map(function (el) { return el.textContent; }); });
  assert.deepStrictEqual(names, ['Goblet squat']);
  assert.ok((await page.$eval('#app', function (el) { return el.innerText; })).indexOf('Shuttle drill') < 0);
  const kept = await page.evaluate(function (key) {
    return JSON.parse(localStorage.getItem(key)).workouts[0].items.map(function (it) { return it.mode; });
  }, M.STORAGE_KEY);
  assert.deepStrictEqual(kept, ['stopwatch', 'reps']);
  await page.goto(URL + '#/play/' + workout.id, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pl-name');
  assert.strictEqual(await page.$eval('.pl-name', function (el) { return el.textContent; }), 'Goblet squat');
  assert.ok((await page.$eval('#app', function (el) { return el.innerText; })).indexOf('Shuttle') < 0);
  await page.goto(URL + '#/w/' + workout.id + '/ex/' + shuttle.id, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-a=add]');
  assert.ok((await page.$eval('#app', function (el) { return el.innerText; })).indexOf('Lap quantity') < 0);

  await page.click('[data-a=add]');
  await page.waitForSelector('[data-seg=mode]');
  const modes = await page.$$eval('[data-seg=mode]', function (els) {
    return els.map(function (el) {
      const style = getComputedStyle(el);
      return { text: el.textContent, size: style.fontSize, pad: style.paddingLeft };
    });
  });
  assert.deepStrictEqual(modes.map(function (row) { return row.text; }), ['Reps', 'Intervals', 'Timer', 'Cardio']);
  modes.forEach(function (row) {
    assert.strictEqual(row.size, '13px', row.text);
    assert.notStrictEqual(row.pad, '2px', row.text);
  });
  assert.strictEqual(await page.$('.seg.modes'), null);
  const newForm = await page.$eval('#app', function (el) { return el.innerText; });
  assert.ok(newForm.indexOf('Lap quantity') < 0);
  assert.ok(newForm.indexOf('Event name') < 0);
  assert.strictEqual(await page.$('#lap-events'), null);
  assert.strictEqual(await page.$('[data-lename]'), null);
  assert.strictEqual(await page.$('[data-lev]'), null);
  const built = await page.evaluate(function () {
    function draftFor(mode, over) {
      var ex = WB.newExercise(Object.assign({
        name: 'Mode check', sets: 3, weight: { unit: 'bodyweight', value: null },
        mode: mode, modeConfig: WB.defaultModeConfig(mode)
      }, over || {}));
      return WB_makeDraft(ex);
    }
    function build(mode, over) {
      var d = draftFor(mode, over);
      if (mode === 'reps') { d.cfg.reps.count = '8'; d.cfg.reps.rm = '0'; d.cfg.reps.rs = '20'; }
      if (mode === 'intervals') { d.cfg.intervals.wm = '0'; d.cfg.intervals.ws = '20'; }
      if (mode === 'timer') { d.cfg.timer.wm = '0'; d.cfg.timer.ws = '30'; d.cfg.timer.rm = '0'; d.cfg.timer.rs = '15'; }
      if (mode === 'cardio') { d.cfg.cardio.tm = '5'; d.cfg.cardio.ts = '0'; }
      return WB_buildFromDraft(d);
    }
    function tooBig(mode) {
      var d = draftFor(mode);
      if (mode === 'reps') { d.cfg.reps.count = '8'; d.cfg.reps.rm = '100'; d.cfg.reps.rs = '0'; }
      if (mode === 'intervals') { d.cfg.intervals.wm = '100'; d.cfg.intervals.ws = '0'; }
      if (mode === 'timer') { d.cfg.timer.wm = '0'; d.cfg.timer.ws = '30'; d.cfg.timer.rm = '100'; d.cfg.timer.rs = '0'; }
      if (mode === 'cardio') { d.cfg.cardio.tm = '100'; d.cfg.cardio.ts = '0'; }
      return WB_buildFromDraft(d);
    }
    return {
      reps: build('reps'),
      intervals: build('intervals'),
      timer: build('timer'),
      cardio: build('cardio'),
      repsBig: tooBig('reps'),
      intervalsBig: tooBig('intervals'),
      timerBig: tooBig('timer'),
      cardioBig: tooBig('cardio')
    };
  });
  ['reps', 'intervals', 'timer', 'cardio'].forEach(function (mode) {
    assert.deepStrictEqual(built[mode].errors, [], mode);
    assert.strictEqual(built[mode].ex.mode, mode);
    assert.ok(built[mode + 'Big'].errors.some(function (msg) { return /99:59/.test(msg); }), mode + ' over 99:59');
  });
  await page.screenshot({ path: OUT + '/mode-buttons-412.png' });

  await page.goto(URL + '#/w/' + workout.id + '/ex/' + squat.id, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-b=name]');
  await page.$eval('[data-b="cfg.count"]', function (el) { el.value = ''; });
  await page.type('[data-b="cfg.count"]', '9');
  await page.click('[data-a=save]');
  await page.waitForSelector('[data-a=add]');
  const afterSave = await page.evaluate(function (key) {
    return JSON.parse(localStorage.getItem(key)).workouts[0].items;
  }, M.STORAGE_KEY);
  const keptShuttle = afterSave.filter(function (it) { return it.id === shuttle.id; })[0];
  assert.ok(keptShuttle);
  assert.strictEqual(keptShuttle.mode, 'stopwatch');
  assert.strictEqual(keptShuttle.name, 'Shuttle drill');
  assert.deepStrictEqual(keptShuttle.modeConfig, { lapsEnabled: true, lapCount: 3, events: [{ lap: 1, name: 'First cone' }, { lap: 3, name: 'Finish' }] });
  const savedSquat = afterSave.filter(function (it) { return it.id === squat.id; })[0];
  assert.strictEqual(savedSquat.modeConfig.count, 9);

  await page.goto(URL + '#/subscriptions', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () {
    var app = document.getElementById('app');
    return app && app.innerText.indexOf('Choose how you want to train') >= 0;
  }, { timeout: 8000 }).catch(function () {});
  const appSnap = await page.evaluate(function () {
    var app = document.getElementById('app');
    return { title: document.getElementById('title').textContent, hash: location.hash, text: app ? app.innerText.slice(0, 400) : '' };
  });
  if (appSnap.text.indexOf('Choose how you want to train') < 0) throw new Error(JSON.stringify(appSnap));
  const plans = await page.$$eval('#app article.plan', function (cards) {
    return cards.map(function (card) { return card.innerText; });
  });
  plans.forEach(function (text) { assert.ok(text.toLowerCase().indexOf('stopwatch') < 0, text); });
  const planHeads = await page.evaluate(function () {
    return {
      app: Array.prototype.map.call(document.querySelectorAll('#app article.plan h3'), function (h) { return h.textContent; }),
      appOn: document.getElementById('app') ? getComputedStyle(document.getElementById('app')).display : ''
    };
  });
  if (!planHeads.app.length) throw new Error('no app plans ' + JSON.stringify(planHeads));
  await page.evaluate(function () {
    var cards = document.querySelectorAll('#app article.plan');
    for (var i = 0; i < cards.length; i++) {
      var title = cards[i].querySelector('h3');
      if (title && title.textContent === 'Trainer') {
        cards[i].id = 'trainer-plan';
        cards[i].scrollIntoView({ block: 'center' });
      }
    }
  });
  await page.waitForSelector('#trainer-plan', { timeout: 3000 });
  const trainerInfo = await page.$eval('#trainer-plan', function (el) {
    var r = el.getBoundingClientRect();
    var app = document.getElementById('app');
    return {
      w: r.width, h: r.height, y: r.y,
      offset: el.offsetWidth,
      parent: el.parentElement && el.parentElement.className,
      appDisplay: app ? getComputedStyle(app).display : '',
      html: document.documentElement.className,
      landing: !!document.getElementById('landing'),
      plans: document.querySelectorAll('article.plan').length
    };
  });
  if (!(trainerInfo.offset > 20)) throw new Error('trainer plan not measurable ' + JSON.stringify(trainerInfo));
  await (await page.$('#trainer-plan')).screenshot({ path: OUT + '/trainer-features-412.png' });
  await page.close();

  const tiers = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
  for (let i = 0; i < tiers.length; i++) {
    const id = tiers[i];
    const view = await browser.newPage();
    view.on('pageerror', function (err) { errs.push(id + ' ' + err); });
    view.on('dialog', function (dialog) { dialog.accept('Phone workout'); });
    await view.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });
    await stubAuth(view, {
      session: { user: { id: profile(id).id, email: 'ada@example.com' } },
      profile: profile(id)
    });
    await view.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
    await view.waitForSelector('#new-workout');
    const row = await view.evaluate(function () {
      function box(el) {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {
          text: el.textContent.replace(/\s+/g, ' ').trim(),
          width: Math.round(r.width),
          height: Math.round(r.height),
          top: Math.round(r.top),
          left: Math.round(r.left),
          color: s.color,
          weight: s.fontWeight,
          select: s.userSelect,
          bg: s.backgroundColor
        };
      }
      const actions = document.getElementById('home-actions');
      const parent = actions.getBoundingClientRect();
      return {
        tiles: Array.prototype.map.call(document.querySelectorAll('#home-tiles button'), function (el) { return el.id; }),
        actions: Array.prototype.map.call(document.querySelectorAll('#home-actions button'), function (el) { return el.id; }),
        neu: box(document.getElementById('new-workout')),
        send: box(document.getElementById('send-nav')),
        calendar: box(document.getElementById('calendar-open')),
        circuits: box(document.getElementById('circuits-open')),
        parent: Math.round(parent.width)
      };
    });
    assert.ok(row.actions.indexOf('new-workout') === 0, id);
    assert.strictEqual(row.tiles.indexOf('send-nav'), -1, id);
    assert.ok(row.neu.height >= 44, id + ' tap ' + row.neu.height);
    assert.strictEqual(row.neu.color, 'rgb(17, 24, 39)', id);
    assert.strictEqual(row.neu.select, 'none', id);
    assert.ok(row.neu.width < row.parent - 40, id + ' new workout is not full width ' + row.neu.width);
    assert.ok(row.neu.text.indexOf('New workout') >= 0, id);
    if (row.calendar) {
      assert.ok(row.calendar.height >= 44, id);
      assert.strictEqual(row.calendar.color, row.neu.color, id);
      assert.strictEqual(row.calendar.weight, row.neu.weight, id);
    }
    if (id === 'free_client' || id === 'enthusiast') {
      assert.strictEqual(row.send, null, id);
      assert.strictEqual(row.circuits, null, id);
      assert.deepStrictEqual(row.tiles, [], id);
      assert.deepStrictEqual(row.actions, ['new-workout', 'calendar-open'], id);
    } else {
      assert.ok(row.send, id);
      assert.ok(row.send.left > row.neu.left + row.neu.width, id);
      assert.strictEqual(row.send.color, row.neu.color, id);
      assert.ok(row.send.height >= 44, id);
      assert.deepStrictEqual(row.tiles, ['circuits-open', 'speed-skills-open'], id);
      assert.ok(row.circuits.text.indexOf('Circuits') >= 0, id);
      assert.ok(row.circuits.text.indexOf('Master Trainer') >= 0, id);
      assert.deepStrictEqual(row.actions, ['new-workout', 'calendar-open', 'send-nav'], id);
      if (row.circuits) assert.strictEqual(row.circuits.color, row.neu.color, id);
    }
    if (id === 'free_client') {
      await view.screenshot({ path: OUT + '/workouts-free-412.png' });
      await view.click('#new-workout');
      await view.waitForSelector('#level-note');
    }
    if (id === 'master_trainer') await view.screenshot({ path: OUT + '/workouts-master-412.png' });
    if (id === 'enthusiast') await view.screenshot({ path: OUT + '/workouts-enthusiast-412.png' });
    if (id === 'trainer') await view.screenshot({ path: OUT + '/workouts-trainer-412.png' });
    await view.close();
  }

  assert.deepStrictEqual(errs, []);
  await browser.close();
  console.log('LEGACY STOPWATCH UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
