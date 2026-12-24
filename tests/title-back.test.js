// Header title is Back whenever the Back arrow is showing.
// node tests/title-back.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

const mk = (o) => M.normalizeExercise(M.newExercise(o));
const w = M.newWorkout('Morning lift');
w.items = [mk({
  name: 'Curl',
  sets: 1,
  weight: { unit: 'lb', value: 20 },
  mode: 'reps',
  modeConfig: { repsType: 'number', count: 8, restSec: 0 }
})];
const data = M.emptyData();
data.workouts.push(w);
const TIERS = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];

function titleState() {
  var el = document.getElementById('title');
  var back = document.getElementById('back');
  var cs = getComputedStyle(el);
  var rule = '';
  var sheets = document.styleSheets;
  for (var i = 0; i < sheets.length; i++) {
    var rules;
    try { rules = sheets[i].cssRules; } catch (err) { continue; }
    for (var j = 0; j < rules.length; j++) {
      var sel = rules[j].selectorText || '';
      if (sel.indexOf('#title') === -1 || sel.indexOf('#back') === -1) continue;
      if (sel.indexOf('input') !== -1 || sel.indexOf('textarea') !== -1) continue;
      rule = rules[j].cssText;
    }
  }
  return {
    hidden: back.hidden,
    text: el.textContent,
    userSelect: cs.userSelect,
    webkitUserSelect: cs.getPropertyValue('-webkit-user-select'),
    touchCallout: cs.getPropertyValue('-webkit-touch-callout'),
    tap: cs.getPropertyValue('-webkit-tap-highlight-color'),
    cursor: cs.cursor,
    role: el.getAttribute('role'),
    tabIndex: el.getAttribute('tabindex'),
    hasControl: !!el.querySelector('button, a, input, textarea, select, label'),
    rule: rule,
    hash: location.hash,
    backHits: window.__backHits || 0
  };
}

(async () => {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const errors = [];
  const unexpected = [];
  const pending = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('dialog', async (dialog) => {
    const job = pending.shift();
    const message = dialog.message();
    if (!job) {
      unexpected.push(message);
      await dialog.dismiss();
      return;
    }
    if (job.answer === 'accept') await dialog.accept();
    else await dialog.dismiss();
    job.resolve(message);
  });
  function answerNext(answer) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('dialog timeout')), 8000);
      pending.push({
        answer: answer,
        resolve: (message) => { clearTimeout(timer); resolve(message); }
      });
    });
  }
  await page.evaluateOnNewDocument(function () {
    var current;
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      var tier = 'trainer';
      try { tier = sessionStorage.getItem('wb-tier') || tier; } catch (e) {}
      api.session = function () {
        return Promise.resolve({ user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: 'allow-test',
          email: 'kinisiathletics@gmail.com',
          membership: tier,
          intended_plan: tier,
          display_name: 'Alex',
          access_approved: true
        });
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true }); };
      api.programEntries = function () { return Promise.resolve([]); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  async function boot(hash, tier) {
    await page.evaluate(function (tier, key, raw) {
      sessionStorage.setItem('wb-tier', tier);
      localStorage.setItem(key, raw);
    }, tier, M.STORAGE_KEY, JSON.stringify(data));
    await page.goto(URL + hash, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  async function armBack() {
    await page.evaluate(function () {
      window.__backHits = 0;
      var btn = document.getElementById('back');
      if (btn.__wrapped) return;
      var orig = btn.onclick;
      btn.onclick = function () {
        window.__backHits = (window.__backHits || 0) + 1;
        return orig.apply(this, arguments);
      };
      btn.__wrapped = true;
    });
  }
  function assertSelectableOff(state) {
    assert.strictEqual(state.hidden, false, state.hash);
    assert.strictEqual(state.userSelect, 'none', state.hash);
    assert.ok(state.webkitUserSelect === 'none' || state.webkitUserSelect === '', state.webkitUserSelect);
    assert.ok(state.tap === 'transparent' || state.tap === 'rgba(0, 0, 0, 0)', state.tap);
    assert.strictEqual(state.cursor, 'pointer', state.hash);
    if (state.hasControl) {
      assert.strictEqual(state.role, null, state.hash);
      assert.strictEqual(state.tabIndex, null, state.hash);
    } else {
      assert.strictEqual(state.role, 'button', state.hash);
      assert.strictEqual(state.tabIndex, '0', state.hash);
    }
  }
  const servedCss = await page.evaluate(function () {
    return fetch('style.css').then(function (res) { return res.text(); });
  });
  const titleRule = servedCss.split('.nav-top:not(:has(#back[hidden])) #title{')[1].split('}')[0];
  ['cursor:pointer', 'user-select:none', '-webkit-user-select:none', '-webkit-touch-callout:none', '-webkit-tap-highlight-color:transparent'].forEach(function (bit) {
    assert.ok(titleRule.indexOf(bit) !== -1, bit + ' missing from ' + titleRule);
  });
  const barRule = servedCss.split('.bar,.nav-top,#back,#title,.nav-links,.nav-links a,.bar button,.bar a{')[1].split('}')[0];
  ['user-select:none', '-webkit-user-select:none', '-webkit-touch-callout:none', '-webkit-tap-highlight-color:transparent', 'touch-action:manipulation'].forEach(function (bit) {
    assert.ok(barRule.indexOf(bit) !== -1, bit + ' missing from ' + barRule);
  });
  const fieldRule = servedCss.split('#title input,#title textarea,')[1].split('}')[0];
  ['cursor:text', 'user-select:text', '-webkit-user-select:text', '-webkit-touch-callout:default'].forEach(function (bit) {
    assert.ok(fieldRule.indexOf(bit) !== -1, bit + ' missing from ' + fieldRule);
  });
  function assertSelectableOn(state) {
    assert.strictEqual(state.hidden, true, state.hash);
    assert.strictEqual(state.userSelect, 'none', state.hash);
    assert.ok(state.webkitUserSelect === 'none' || state.webkitUserSelect === '', state.hash);
    assert.notStrictEqual(state.cursor, 'pointer');
    assert.strictEqual(state.role, null);
    assert.strictEqual(state.tabIndex, null);
  }

  for (const tier of TIERS) {
    await boot('#/play/' + w.id, tier);
    await page.waitForSelector('.pl-screen');
    await armBack();
    let state = await page.evaluate(titleState);
    assert.strictEqual(state.text, 'Morning lift', tier);
    assertSelectableOff(state);
    const fromTitle = answerNext('dismiss');
    await page.click('#title');
    assert.strictEqual(await fromTitle, 'End workout? Logged sets will be saved.', tier);
    state = await page.evaluate(titleState);
    assert.strictEqual(state.hash, '#/play/' + w.id, tier);
    assert.strictEqual(state.backHits, 1, tier);
    assert.ok(await page.$('.pl-screen'), tier);
    const fromBack = answerNext('dismiss');
    await page.click('#back');
    assert.strictEqual(await fromBack, 'End workout? Logged sets will be saved.', tier);
    assert.strictEqual(await page.evaluate(() => location.hash), '#/play/' + w.id, tier);

    await boot('#/workouts', tier);
    await page.waitForFunction(() => document.getElementById('back').hidden && document.getElementById('title').textContent === 'Workouts');
    await armBack();
    state = await page.evaluate(titleState);
    assertSelectableOn(state);
    const hits = state.backHits;
    await page.click('#title');
    state = await page.evaluate(titleState);
    assert.strictEqual(state.hash, '#/workouts', tier);
    assert.strictEqual(state.backHits, hits, tier);
    assert.strictEqual(state.text, 'Workouts', tier);
    const navSelect = await page.evaluate(function () {
      function read(el) {
        var cs = getComputedStyle(el);
        return {
          userSelect: cs.userSelect,
          webkit: cs.getPropertyValue('-webkit-user-select'),
          callout: cs.getPropertyValue('-webkit-touch-callout'),
          tap: cs.getPropertyValue('-webkit-tap-highlight-color'),
          touch: cs.touchAction || cs.getPropertyValue('touch-action')
        };
      }
      return {
        bar: read(document.querySelector('.bar')),
        link: read(document.querySelector('.nav-links a')),
        title: read(document.getElementById('title'))
      };
    });
    ['bar', 'link', 'title'].forEach(function (key) {
      assert.strictEqual(navSelect[key].userSelect, 'none', tier + ' ' + key);
      assert.ok(navSelect[key].webkit === 'none' || navSelect[key].webkit === '', tier + ' ' + key + ' ' + navSelect[key].webkit);
      assert.ok(navSelect[key].callout === 'none' || navSelect[key].callout === '', tier + ' ' + key + ' ' + navSelect[key].callout);
      assert.ok(navSelect[key].tap === 'transparent' || navSelect[key].tap === 'rgba(0, 0, 0, 0)', tier + ' ' + key + ' ' + navSelect[key].tap);
      assert.strictEqual(navSelect[key].touch, 'manipulation', tier + ' ' + key + ' ' + navSelect[key].touch);
    });

    await page.evaluate(function () { location.hash = '#/programs'; });
    await page.waitForFunction(function () {
      var title = document.getElementById('title');
      var back = document.getElementById('back');
      return title.textContent === 'Calendar' && !back.hidden && title.getAttribute('role') === 'button';
    });
    await armBack();
    state = await page.evaluate(titleState);
    assert.strictEqual(state.text, 'Calendar', tier);
    assertSelectableOff(state);
    const calHits = state.backHits;
    await page.click('#title');
    await page.waitForFunction(function () {
      return (location.hash === '#/workouts' || location.hash === '#')
        && document.getElementById('back').hidden
        && document.getElementById('title').textContent === 'Workouts'
        && !document.getElementById('title').getAttribute('role');
    });
    state = await page.evaluate(titleState);
    assert.strictEqual(state.backHits, calHits + 1, tier);
    assertSelectableOn(state);
    await page.evaluate(function () { location.hash = '#/programs'; });
    await page.waitForFunction(function () {
      return document.getElementById('title').textContent === 'Calendar' && !document.getElementById('back').hidden;
    });
    await page.click('#back');
    await page.waitForFunction(function () {
      return (location.hash === '#/workouts' || location.hash === '#')
        && document.getElementById('back').hidden
        && document.getElementById('title').textContent === 'Workouts';
    });
  }

  await boot('#/play/' + w.id, 'trainer');
  await page.waitForSelector('.pl-screen');
  await armBack();
  await page.focus('#title');
  async function backHits() {
    return page.evaluate(function () { return window.__backHits || 0; });
  }
  async function keyOnTitle(type, key, repeat) {
    return page.evaluate(function (type, key, repeat) {
      var title = document.getElementById('title');
      var ev = new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true, repeat: !!repeat });
      title.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented, hits: window.__backHits || 0 };
    }, type, key, !!repeat);
  }
  const beforeKeys = await backHits();
  let repeated = await keyOnTitle('keydown', 'Enter', true);
  assert.strictEqual(repeated.hits, beforeKeys);
  assert.strictEqual(repeated.prevented, false);
  repeated = await keyOnTitle('keydown', ' ', true);
  assert.strictEqual(repeated.hits, beforeKeys);
  assert.strictEqual(repeated.prevented, true);
  repeated = await keyOnTitle('keydown', 'Spacebar', true);
  assert.strictEqual(repeated.hits, beforeKeys);
  let armed = await keyOnTitle('keydown', ' ', false);
  assert.strictEqual(armed.hits, beforeKeys);
  assert.strictEqual(armed.prevented, true);
  armed = await keyOnTitle('keydown', ' ', true);
  assert.strictEqual(armed.hits, beforeKeys, 'held Space does not repeat Back');
  const spaceUp = answerNext('dismiss');
  let released = await keyOnTitle('keyup', ' ', false);
  assert.strictEqual(await spaceUp, 'End workout? Logged sets will be saved.');
  assert.strictEqual(released.hits, beforeKeys + 1);
  assert.strictEqual(released.prevented, true);

  await page.focus('#title');
  const beforeBlur = await backHits();
  await keyOnTitle('keydown', ' ', false);
  await page.evaluate(function () { document.getElementById('title').blur(); });
  released = await keyOnTitle('keyup', ' ', false);
  assert.strictEqual(released.hits, beforeBlur, 'blur drops the pending Space');
  await page.focus('#title');
  await keyOnTitle('keydown', 'Spacebar', false);
  await page.evaluate(function () { document.getElementById('back').hidden = true; });
  await page.waitForFunction(function () { return document.getElementById('title').getAttribute('role') !== 'button'; });
  released = await keyOnTitle('keyup', 'Spacebar', false);
  assert.strictEqual(released.hits, beforeBlur, 'hiding Back drops the pending Space');
  assert.strictEqual(released.prevented, false);
  await page.evaluate(function () { document.getElementById('back').hidden = false; });
  await page.waitForFunction(function () { return document.getElementById('title').getAttribute('role') === 'button'; });

  await page.focus('#title');
  const enterPrompt = answerNext('dismiss');
  await page.keyboard.press('Enter');
  assert.strictEqual(await enterPrompt, 'End workout? Logged sets will be saved.');
  const spacePrompt = answerNext('dismiss');
  await page.keyboard.press('Space');
  assert.strictEqual(await spacePrompt, 'End workout? Logged sets will be saved.');
  await page.evaluate(function () { window.__backHits = 0; });
  const endPrompt = answerNext('accept');
  await page.click('#title');
  assert.strictEqual(await endPrompt, 'End workout? Logged sets will be saved.');
  await page.waitForFunction(() => document.body.textContent.indexOf('Workout complete') !== -1);
  let done = await page.evaluate(titleState);
  assert.strictEqual(done.hash, '#/play/' + w.id);
  assertSelectableOff(done);
  assert.strictEqual(done.backHits, 1);
  await page.click('#title');
  await page.waitForFunction((id) => location.hash === '#/w/' + id, {}, w.id);
  await page.waitForSelector('#wo-details');
  done = await page.evaluate(titleState);
  assert.strictEqual(done.text, 'Workout details');
  assertSelectableOff(done);
  assert.strictEqual(done.backHits, 2);
  await boot('#/w/' + w.id + '/edit', 'trainer');
  await page.waitForSelector('#wo-name');
  done = await page.evaluate(titleState);
  const stayed = done.hash;
  await page.click('#title');
  await page.waitForSelector('#wo-name-input');
  assert.strictEqual(await page.evaluate(() => location.hash), stayed);
  const editingTitle = await page.evaluate(titleState);
  assert.strictEqual(editingTitle.role, null);
  assert.strictEqual(editingTitle.tabIndex, null);
  assert.strictEqual(editingTitle.hasControl, true);
  const editing = await page.$eval('#wo-name-input', function (el) {
    var cs = getComputedStyle(el);
    return { userSelect: cs.userSelect, cursor: cs.cursor };
  });
  assert.strictEqual(editing.userSelect, 'text');
  assert.strictEqual(editing.cursor, 'text');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#wo-name');

  await boot('#/view/' + w.id, 'trainer');
  await page.waitForSelector('#pv-not-tracked');
  await armBack();
  let view = await page.evaluate(titleState);
  assert.strictEqual(view.text, 'Morning lift');
  assertSelectableOff(view);
  const viewTitle = answerNext('dismiss');
  await page.click('#title');
  assert.strictEqual(await viewTitle, 'Leave this workout? Nothing is tracked.');
  assert.strictEqual((await page.evaluate(titleState)).backHits, 1);
  assert.strictEqual(await page.evaluate(() => location.hash), '#/view/' + w.id);
  const viewBack = answerNext('dismiss');
  await page.click('#back');
  assert.strictEqual(await viewBack, 'Leave this workout? Nothing is tracked.');
  const viewLeave = answerNext('accept');
  await page.click('#title');
  assert.strictEqual(await viewLeave, 'Leave this workout? Nothing is tracked.');
  await page.waitForFunction(() => location.hash === '#/workouts' && document.getElementById('back').hidden);
  view = await page.evaluate(titleState);
  assertSelectableOn(view);
  const viewHits = view.backHits;
  await page.click('#title');
  view = await page.evaluate(titleState);
  assert.strictEqual(view.hash, '#/workouts');
  assert.strictEqual(view.backHits, viewHits);

  await boot('#/w/' + w.id + '/ex/' + w.items[0].id, 'trainer');
  await page.waitForSelector('[data-b=name]');
  await armBack();
  let editor = await page.evaluate(titleState);
  assert.strictEqual(editor.text, 'Edit exercise');
  assertSelectableOff(editor);
  await page.click('#title');
  await page.waitForFunction((id) => location.hash === '#/w/' + id + '/edit' && !!document.getElementById('wo-name'), {}, w.id);
  editor = await page.evaluate(titleState);
  assert.strictEqual(editor.backHits, 1);
  assertSelectableOff(editor);

  assert.deepStrictEqual(unexpected, []);
  assert.deepStrictEqual(errors, []);
  console.log('TITLE BACK OK');
  await browser.close();
})().catch((err) => { console.error(err); process.exit(1); });
