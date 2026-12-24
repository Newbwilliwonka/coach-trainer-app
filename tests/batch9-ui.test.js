// Batch 9 Account View/Edit, Close, r5 backgrounds, and Workouts subtitles. No live database.
// node tests/batch9-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '22222222-2222-4222-8222-222222222222';

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(function (userId) {
    var current;
    function readStore(key) {
      try {
        var raw = sessionStorage.getItem(key);
        if (!raw || raw === 'null') return null;
        return JSON.parse(raw);
      } catch (e) { return null; }
    }
    function patch(api) {
      if (!api || api.__batch9Stub) return api;
      api.__batch9Stub = true;
      api.session = function () {
        return Promise.resolve({ user: { id: userId, email: sessionStorage.getItem('wb.testEmail') || 'ada@example.com' } });
      };
      api.profile = function () {
        var plan = 'free_client';
        try { plan = new URLSearchParams(location.search).get('plan') || 'free_client'; } catch (e) {}
        return Promise.resolve({
          id: userId,
          email: sessionStorage.getItem('wb.testEmail') || 'ada@example.com',
          membership: plan,
          intended_plan: plan === 'free_client' ? null : plan,
          display_name: 'Ada Client'
        });
      };
      api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.freshSession = function () { return api.session(); };
      api.signOut = function () { return Promise.resolve(); };
      api.clientInfo = function () { return Promise.resolve(readStore('wb.testInfo')); };
      api.biometrics = function () { return Promise.resolve(readStore('wb.testBio')); };
      api.saveBiometrics = function () { return Promise.resolve(readStore('wb.testBio')); };
      api.avatarUrl = function () { return Promise.resolve(''); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: false, linked: false }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, USER);

  async function openAccount(plan, state) {
    await page.goto(URL);
    await page.evaluate(function (next) {
      sessionStorage.setItem('wb.testBio', JSON.stringify(next.bio || null));
      sessionStorage.setItem('wb.testInfo', JSON.stringify(next.info || null));
      sessionStorage.setItem('wb.testEmail', next.email || '');
    }, state || {});
    await page.goto(URL + '?plan=' + plan + '#/account');
    await page.waitForSelector('#client-biometrics');
  }
  async function openFold(id) {
    const open = await page.$eval('[data-fold="' + id + '"]', function (el) { return el.getAttribute('aria-expanded'); });
    if (open !== 'true') await page.click('[data-fold="' + id + '"]');
    await page.waitForFunction(function (fold) {
      var card = document.getElementById(fold === 'metrics' ? 'client-metrics' : fold === 'goals' ? 'client-goals' : 'client-biometrics');
      var body = card && card.querySelector('.client-fold-body');
      return body && !body.hidden;
    }, {}, id);
  }
  async function r5State() {
    return page.evaluate(function () {
      return {
        r5: document.body.classList.contains('r5-page') && !!document.getElementById('r5-bg'),
        account: document.body.classList.contains('r5-account'),
        workouts: document.body.classList.contains('r5-workouts'),
        builder: document.body.classList.contains('r5-builder'),
        tiles: document.querySelectorAll('#r5-bg .r5-tile').length
      };
    });
  }

  const info = { birthday: '1991-03-14', sex: 'female', height_cm: 167.6, weight_kg: 64.41, goals: ['General health and fitness'], goals_other: null };
  const bio = {
    saved_at: '2026-12-01T12:00:00',
    resting_hr: 62,
    resting_position: 'seated',
    recovery_hr: 22,
    recovery_method: 'other',
    recovery_other: 'Walk test',
    hrv: 48,
    hrv_unit: 'ms',
    hrv_lfhf: 1.2,
    vo2: 45,
    vo2_unit: 'ml',
    body_fat: 18,
    body_fat_method: 'skinfold',
    lean_mass: 116.4,
    lean_unit: 'lb',
    systolic: 118,
    diastolic: 76
  };

  await openAccount('free_client', { info: info, bio: bio });
  let r5 = await r5State();
  assert.strictEqual(r5.r5, true);
  assert.strictEqual(r5.account, true);
  await openFold('metrics');
  await openFold('goals');
  await openFold('bio');
  r5 = await r5State();
  assert.ok(r5.tiles >= 1);
  const freeBio = await page.$eval('#client-biometrics', function (el) { return el.innerText; });
  assert.ok(freeBio.indexOf('Private to you and your trainer') !== -1);
  assert.ok(freeBio.indexOf('To be filled out with the help of your trainer.') !== -1);
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.strictEqual(await page.$('#bio-mode-seg'), null);
  assert.strictEqual(await page.$('#client-bio-save'), null);
  assert.strictEqual(await page.$('#bio-saved'), null);
  assert.ok(await page.$('#bio-close'));
  assert.ok((await page.$eval('#client-goals', function (el) { return el.innerText; })).indexOf('Private to you and your trainer') !== -1);
  await page.click('#bio-close');
  assert.strictEqual(await page.$eval('#client-biometrics .client-fold-body', function (el) { return el.hidden; }), true);

  await openAccount('enthusiast', { info: info, bio: bio });
  await openFold('bio');
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.strictEqual(await page.$('#bio-mode-seg'), null);
  assert.strictEqual(await page.$('#bio-rhr'), null);
  assert.ok(await page.$('#bio-close'));
  await page.click('#bio-close');
  assert.strictEqual(await page.$eval('[data-fold="bio"]', function (el) { return el.getAttribute('aria-expanded'); }), 'false');

  await openAccount('trainer', { info: info, bio: bio });
  await openFold('bio');
  const trainerView = await page.evaluate(function () {
    var seg = document.getElementById('bio-mode-seg');
    var view = document.querySelector('[data-bio-mode="view"]');
    var edit = document.querySelector('[data-bio-mode="edit"]');
    var close = document.getElementById('bio-close');
    var saved = document.getElementById('bio-saved');
    var tile = document.querySelector('#bio-metrics .client-stat');
    return {
      viewOn: !!(view && view.classList.contains('on')),
      editOn: !!(edit && edit.classList.contains('on')),
      save: !!document.getElementById('client-bio-save'),
      close: close ? close.textContent : '',
      saved: saved ? saved.textContent : '',
      tileBg: tile ? getComputedStyle(tile).backgroundColor : '',
      inputWhite: true,
      segW: seg ? Math.round(seg.getBoundingClientRect().width) : 0
    };
  });
  assert.strictEqual(trainerView.viewOn, true);
  assert.strictEqual(trainerView.editOn, false);
  assert.strictEqual(trainerView.save, false);
  assert.strictEqual(trainerView.close, 'Close');
  assert.strictEqual(trainerView.saved, 'Last saved Dec 1, 2026');
  assert.strictEqual(trainerView.tileBg, 'rgba(243, 244, 246, 0.3)');
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#bio-rhr');
  assert.ok(await page.$('#client-bio-save'));
  assert.strictEqual(await page.$('#bio-close'), null);
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return getComputedStyle(el).backgroundColor; }), 'rgb(255, 255, 255)');
  assert.strictEqual(await page.$eval('#bio-lean', function (el) { return getComputedStyle(el).backgroundColor; }), 'rgba(243, 244, 246, 0.3)');
  await page.$eval('#bio-rhr', function (el) {
    el.value = '70';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-bio-mode="view"]');
  await page.waitForSelector('#bio-close');
  assert.strictEqual(await page.$('#bio-rhr'), null);
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#bio-rhr');
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return el.value; }), '62');
  await page.click('[data-bio-mode="view"]');
  await page.waitForSelector('#bio-close');
  await page.click('#bio-close');
  assert.strictEqual(await page.$eval('#client-biometrics .client-fold-body', function (el) { return el.hidden; }), true);
  await openFold('bio');
  assert.strictEqual(await page.$eval('[data-bio-mode="view"]', function (el) { return el.classList.contains('on'); }), true);

  async function collapseEditedBioByHeader(plan) {
    await openAccount(plan, { info: info, bio: bio });
    await openFold('bio');
    await page.click('[data-bio-mode="edit"]');
    await page.waitForSelector('#bio-rhr');
    assert.strictEqual(await page.$('#bio-close'), null);
    assert.ok(await page.$('#client-bio-save'));
    await page.$eval('#bio-rhr', function (el) {
      el.value = '77';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), true, plan + ' edit should mark biometrics dirty');
    await page.click('[data-fold="bio"]');
    await page.waitForFunction(function () {
      var body = document.querySelector('#client-biometrics .client-fold-body');
      return body && body.hidden;
    });
    assert.strictEqual(await page.$eval('[data-fold="bio"]', function (el) { return el.getAttribute('aria-expanded'); }), 'false');
    assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), false, plan + ' header collapse should clear biometrics dirty state');
    await openFold('bio');
    const reopened = await page.evaluate(function () {
      var view = document.querySelector('[data-bio-mode="view"]');
      var edit = document.querySelector('[data-bio-mode="edit"]');
      var card = document.getElementById('client-biometrics');
      return {
        viewOn: !!(view && view.classList.contains('on')),
        editOn: !!(edit && edit.classList.contains('on')),
        input: !!document.getElementById('bio-rhr'),
        save: !!document.getElementById('client-bio-save'),
        close: !!document.getElementById('bio-close'),
        text: card ? card.innerText : ''
      };
    });
    assert.strictEqual(reopened.viewOn, true, plan + ' reopened biometrics should be View');
    assert.strictEqual(reopened.editOn, false, plan + ' reopened biometrics should not stay in Edit');
    assert.strictEqual(reopened.input, false, plan + ' reopened biometrics should not keep the Edit form');
    assert.strictEqual(reopened.save, false);
    assert.strictEqual(reopened.close, true);
    assert.ok(reopened.text.indexOf('77') === -1, plan + ' discarded edit should not reappear');
    assert.ok(reopened.text.indexOf('62') !== -1, plan + ' saved resting heart rate should show in View');
  }
  await collapseEditedBioByHeader('trainer');
  await collapseEditedBioByHeader('master_trainer');

  await openAccount('master_trainer', { info: info, bio: bio });
  await openFold('bio');
  assert.ok(await page.$('#bio-mode-seg'));
  assert.ok(await page.$('#bio-close'));
  await page.click('#bio-close');

  await openAccount('free_client', { email: 'kinisiathletics@gmail.com', info: info, bio: bio });
  await openFold('bio');
  assert.ok(await page.$('#bio-mode-seg'));
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#client-bio-save');

  await page.goto(URL + '?plan=free_client#/workouts');
  await page.waitForSelector('#saved-workouts-label');
  r5 = await r5State();
  assert.strictEqual(r5.r5, true);
  assert.strictEqual(r5.workouts, true);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('You can run it'), -1);

  await page.goto(URL + '?plan=enthusiast#/workouts');
  await page.waitForSelector('#saved-workouts-label');
  r5 = await r5State();
  assert.strictEqual(r5.workouts, true);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('You can edit it'), -1);

  await page.goto(URL + '?plan=trainer#/workouts');
  await page.waitForSelector('#saved-workouts-label');
  assert.strictEqual((await r5State()).workouts, true);

  await page.goto(URL + '?plan=master_trainer#/workouts');
  await page.waitForSelector('#saved-workouts-label');
  assert.strictEqual((await r5State()).workouts, true);

  await page.evaluate(function () {
    var data = { version: 3, workouts: [{ id: 'w-batch9', name: 'Upper Body Strength', items: [] }], sessions: [], programs: [] };
    localStorage.setItem('wb.data.v1', JSON.stringify(data));
  });
  await page.goto(URL + '?plan=enthusiast#/w/w-batch9/edit');
  await page.waitForSelector('.dock, #level-note, #saved-workouts-label');
  const builder = await page.evaluate(function () {
    return {
      hash: location.hash,
      r5: document.body.classList.contains('r5-page') && !!document.getElementById('r5-bg'),
      builder: document.body.classList.contains('r5-builder'),
      dock: !!document.querySelector('.dock')
    };
  });
  if (builder.hash.indexOf('/edit') !== -1) {
    assert.strictEqual(builder.r5, true);
    assert.strictEqual(builder.builder, true);
  }

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('BATCH 9 UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
