// Calendar page restyle: instruction placement, Free Client workouts, empty-client selector.
// node tests/calendar-restyle-ui.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
}

async function stub(page, extra) {
  await require('./allow.js').stubAuth(page, { profile: extra.profile, session: extra.session });
  await page.evaluateOnNewDocument(function (extra) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.shareSetting = function () { return Promise.resolve(extra.share); };
        value.programEntries = function () { return Promise.resolve([]); };
        value.saveProgramEntry = function () { return Promise.resolve(true); };
        value.roster = function () { return Promise.resolve(extra.roster); };
        value.clientStatus = function (id) { return Promise.resolve((extra.status && extra.status[id]) || { shared: false, enthusiast: false, linked: false }); };
        value.circuits = function () { return Promise.resolve([]); };
      }
    });
  }, extra);
}

async function openCalendar(page, data) {
  await page.goto(URL + '#/workouts');
  await page.evaluate(function (key, value) { localStorage.setItem(key, value); }, M.STORAGE_KEY, JSON.stringify(data));
  await page.reload();
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForSelector('#pv-cal');
  await page.waitForSelector('#pv-schedule-hint');
}

function hintState() {
  var cal = document.getElementById('pv-cal');
  var hint = document.getElementById('pv-schedule-hint');
  var views = document.querySelector('.pv-views');
  var legend = document.querySelector('.pv-legend');
  var days = document.querySelector('.pv-week-scroll') || document.querySelector('.pv-month');
  var workouts = document.getElementById('pv-workouts');
  var last = cal && cal.lastElementChild;
  return {
    text: hint ? hint.textContent : '',
    inCal: !!(hint && cal && hint.parentNode === cal),
    lastInCal: last === hint,
    afterDays: !!(hint && days && (days.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING)),
    beforeViews: !!(hint && views && (hint.compareDocumentPosition(views) & Node.DOCUMENT_POSITION_FOLLOWING)),
    legendNowrap: legend ? getComputedStyle(legend).flexWrap : '',
    legendJustify: legend ? getComputedStyle(legend).justifyContent : '',
    workouts: !!workouts,
    workoutsBelowHint: !!(workouts && hint && workouts.getBoundingClientRect().top >= hint.getBoundingClientRect().bottom - 1)
  };
}

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  const data = M.emptyData();
  data.workouts.push(workout('Upper Body Strength'), workout('Leg Day'));

  const trainer = await browser.newPage();
  trainer.on('pageerror', function (err) { errors.push('trainer ' + err); });
  await trainer.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stub(trainer, {
    profile: { id: 'trainer-1', email: 'kinisiathletics@gmail.com', membership: 'trainer' },
    session: { user: { id: 'trainer-1', email: 'kinisiathletics@gmail.com' } },
    share: null,
    roster: {
      role: 'trainer',
      clients: [{ id: 'sam', display_name: 'Sam Pike', plan: 'Free Client' }]
    },
    status: { sam: { shared: true, enthusiast: false, linked: true } }
  });
  await openCalendar(trainer, data);
  await trainer.waitForSelector('#pv-client');
  const trainerWeek = await trainer.evaluate(hintState);
  assert.strictEqual(trainerWeek.text, 'Drag a workout to the calendar or tap a day to schedule.');
  assert.strictEqual(trainerWeek.inCal, true);
  assert.strictEqual(trainerWeek.lastInCal, true);
  assert.strictEqual(trainerWeek.afterDays, true);
  assert.strictEqual(trainerWeek.beforeViews, false);
  assert.strictEqual(trainerWeek.workouts, true);
  assert.strictEqual(trainerWeek.workoutsBelowHint, true);
  assert.strictEqual(trainerWeek.legendNowrap, 'nowrap');
  assert.strictEqual(trainerWeek.legendJustify, 'space-between');
  assert.deepStrictEqual(await trainer.$$eval('#pv-client option', function (els) {
    return els.map(function (el) { return el.textContent; });
  }), ['All clients', 'My calendar', 'Sam Pike · Free Client']);
  await trainer.click('[data-cal=month]');
  await trainer.waitForSelector('.pv-month');
  const trainerMonth = await trainer.evaluate(hintState);
  assert.strictEqual(trainerMonth.text, 'Drag a workout to the calendar or tap a day to schedule.');
  assert.strictEqual(trainerMonth.lastInCal, true);
  assert.strictEqual(trainerMonth.afterDays, true);
  assert.strictEqual(trainerMonth.workouts, true);

  const enthusiast = await browser.newPage();
  enthusiast.on('pageerror', function (err) { errors.push('enthusiast ' + err); });
  await enthusiast.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stub(enthusiast, {
    profile: { id: 'en-1', email: 'kinisiathletics@gmail.com', membership: 'enthusiast', intended_plan: 'enthusiast' },
    session: { user: { id: 'en-1', email: 'kinisiathletics@gmail.com' } },
    share: { on: true, enthusiast: true, linked: true },
    roster: { role: null, clients: [] },
    status: {}
  });
  await openCalendar(enthusiast, data);
  const enthusiastWeek = await enthusiast.evaluate(hintState);
  assert.strictEqual(enthusiastWeek.text, 'Drag a workout to the calendar or tap a day to schedule.');
  assert.strictEqual(enthusiastWeek.lastInCal, true);
  assert.strictEqual(enthusiastWeek.afterDays, true);
  assert.strictEqual(enthusiastWeek.workouts, true);

  const client = await browser.newPage();
  client.on('pageerror', function (err) { errors.push('client ' + err); });
  await client.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stub(client, {
    profile: { id: 'fc-1', email: 'kinisiathletics@gmail.com', membership: 'free_client' },
    session: { user: { id: 'fc-1', email: 'kinisiathletics@gmail.com' } },
    share: null,
    roster: { role: null, clients: [] },
    status: {}
  });
  await openCalendar(client, data);
  await client.waitForSelector('#pv-role-note');
  assert.ok((await client.$eval('#pv-role-note', function (el) { return el.innerText; })).indexOf('Your trainer schedules your program') !== -1);
  const clientWeek = await client.evaluate(hintState);
  assert.strictEqual(clientWeek.text, 'Tap a day to view scheduled workouts.');
  assert.strictEqual(clientWeek.inCal, true);
  assert.strictEqual(clientWeek.lastInCal, true);
  assert.strictEqual(clientWeek.afterDays, true);
  assert.strictEqual(clientWeek.beforeViews, false);
  assert.strictEqual(clientWeek.workouts, false);
  assert.strictEqual(await client.$('#pv-workouts'), null);
  assert.strictEqual((await client.$eval('#app', function (el) { return el.innerText; })).indexOf('No workouts yet'), -1);
  await client.click('[data-cal=month]');
  await client.waitForSelector('.pv-month');
  const clientMonth = await client.evaluate(hintState);
  assert.strictEqual(clientMonth.text, 'Tap a day to view scheduled workouts.');
  assert.strictEqual(clientMonth.lastInCal, true);
  assert.strictEqual(clientMonth.workouts, false);

  async function assertEmptyTrainer(page, membership, role) {
    page.on('pageerror', function (err) { errors.push(role + ' ' + err); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await stub(page, {
      profile: { id: role + '-empty', email: 'kinisiathletics@gmail.com', membership: membership },
      session: { user: { id: role + '-empty', email: 'kinisiathletics@gmail.com' } },
      share: null,
      roster: { role: role, clients: [] },
      status: {}
    });
    await openCalendar(page, data);
    await page.waitForSelector('#pv-client');
    assert.strictEqual(await page.$eval('#pv-client', function (el) { return el.value; }), '');
    assert.deepStrictEqual(await page.$$eval('#pv-client option', function (els) {
      return els.map(function (el) { return { value: el.value, label: el.textContent, disabled: el.disabled }; });
    }), [
      { value: '', label: 'My calendar', disabled: false },
      { value: '__no_clients__', label: 'You have not linked clients yet.', disabled: true }
    ]);
    await page.$eval('#pv-client', function (el) {
      el.value = '__no_clients__';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.strictEqual(await page.$eval('#pv-client', function (el) { return el.value; }), '');
    assert.ok(await page.$('#pv-workouts'));
    assert.strictEqual((await page.$eval('#pv-schedule-hint', function (el) { return el.textContent; })), 'Drag a workout to the calendar or tap a day to schedule.');
  }

  await assertEmptyTrainer(await browser.newPage(), 'trainer', 'trainer');
  await assertEmptyTrainer(await browser.newPage(), 'master_trainer', 'master_trainer');

  const html = await trainer.evaluate(function () {
    return window.WBPreview.clientSelectHtml({
      id: 'pv-client',
      label: 'Client',
      selected: '',
      options: [
        { value: '', label: 'My calendar' },
        { value: '__no_clients__', label: 'You have not linked clients yet.', disabled: true }
      ]
    });
  });
  assert.ok(html.indexOf('disabled') !== -1);
  assert.ok(html.indexOf('You have not linked clients yet.') !== -1);

  assert.deepStrictEqual(errors, []);
  console.log('CALENDAR RESTYLE UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
