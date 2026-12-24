// Biometrics v4 layout, live goals, and read-only calculated fields. No live database.
// node tests/biometrics-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '22222222-2222-4222-8222-222222222222';

function birthdayIso() {
  var now = new Date();
  var y = now.getFullYear() - 30;
  var m = String(now.getMonth() + 1);
  var d = String(now.getDate());
  if (m.length < 2) m = '0' + m;
  if (d.length < 2) d = '0' + d;
  return y + '-' + m + '-' + d;
}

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
      if (!api || api.__bioV4Stub) return api;
      api.__bioV4Stub = true;
      api.session = function () {
        return Promise.resolve({ user: { id: userId, email: 'ada@example.com' } });
      };
      api.profile = function () {
        var plan = 'trainer';
        try { plan = new URLSearchParams(location.search).get('plan') || 'trainer'; } catch (e) {}
        return Promise.resolve({
          id: userId,
          email: 'ada@example.com',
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
      api.saveBiometrics = function (fields) {
        window.__bioFields = fields;
        var row = {
          saved_at: '2026-12-22T12:00:00',
          body_fat: fields.bodyFat,
          body_fat_method: fields.bodyFatMethod,
          lean_mass: fields.leanMass,
          lean_unit: fields.leanUnit,
          goal_body_fat: fields.goalBodyFat,
          goal_lean_mass: fields.goalLeanMass,
          waist: fields.waist,
          hip: fields.hip,
          girth_unit: fields.girthUnit,
          snapshot_weight: fields.snapshotWeight,
          snapshot_weight_unit: fields.snapshotWeightUnit
        };
        sessionStorage.setItem('wb.testBio', JSON.stringify(row));
        return Promise.resolve(row);
      };
      api.avatarUrl = function () { return Promise.resolve(''); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true, linked: false }); };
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
    }, state || {});
    await page.goto(URL + '?plan=' + plan + '#/account');
    await page.waitForSelector('#client-biometrics');
  }
  async function openFold() {
    const open = await page.$eval('[data-fold="bio"]', function (el) { return el.getAttribute('aria-expanded'); });
    if (open !== 'true') await page.click('[data-fold="bio"]');
    await page.waitForFunction(function () {
      var body = document.querySelector('#client-biometrics .client-fold-body');
      return body && !body.hidden;
    });
  }
  async function openEdit() {
    await openFold();
    if (await page.$('[data-bio-mode="edit"]')) {
      await page.click('[data-bio-mode="edit"]');
      await page.waitForSelector('#bio-fat');
    }
  }
  async function setValue(id, value) {
    await page.$eval('#' + id, function (el, next) {
      el.value = next;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }

  const born = birthdayIso();
  const info = { birthday: born, sex: 'female', height_cm: 180.3, weight_kg: 81.647, goals: [], goals_other: null };

  await openAccount('trainer', { info: info, bio: null });
  await page.waitForFunction(function () {
    var el = document.getElementById('client-lb');
    return el && el.value === '180';
  });
  await openEdit();

  const order = await page.$eval('#client-biometrics', function (el) {
    return Array.prototype.map.call(el.querySelectorAll('.bio-section'), function (n) { return n.textContent; }).join('|');
  });
  assert.strictEqual(order, 'Body Composition|Cardio metrics|Cardiovascular');

  const tiles = await page.$eval('#bio-metrics', function (el) {
    var style = getComputedStyle(el);
    var cells = el.querySelectorAll('.client-stat');
    var first = cells[0].getBoundingClientRect();
    return {
      cols: style.gridTemplateColumns,
      gap: style.gap,
      labels: Array.prototype.map.call(el.querySelectorAll('.client-stat-k'), function (n) { return n.textContent; }),
      width: Math.round(first.width),
      height: Math.round(first.height),
      radius: getComputedStyle(cells[0]).borderRadius,
      count: cells.length
    };
  });
  assert.deepStrictEqual(tiles.labels, ['Age', 'Height', 'Weight', 'Sex']);
  assert.strictEqual(tiles.count, 4);
  assert.strictEqual(tiles.width, 100);
  assert.strictEqual(tiles.height, 64);
  assert.strictEqual(tiles.radius, '4px');
  assert.ok(/100px\s+100px/.test(tiles.cols), tiles.cols);

  assert.strictEqual(await page.$eval('label[for="bio-fat"]', function (el) { return el.textContent; }), 'Body fat %');
  assert.strictEqual(await page.$('#bio-goal'), null);
  assert.strictEqual(await page.$('#client-biometrics input[value="reduction"]'), null);
  assert.strictEqual(await page.$('#client-biometrics input[value="fat"]'), null);
  assert.strictEqual(await page.$('[data-seg="lean"]'), null);
  assert.strictEqual(await page.$eval('#bio-fat', function (el) {
    var r = el.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height) + ':' + el.getAttribute('inputmode') + ':' + getComputedStyle(el).textAlign;
  }), '66x44:decimal:center');
  assert.strictEqual(await page.$eval('#bio-goal-fat', function (el) {
    var r = el.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height);
  }), '66x44');
  const pairGap = await page.$eval('.bio-pair', function (el) {
    return Math.round(parseFloat(getComputedStyle(el).gap));
  });
  assert.strictEqual(pairGap, 24);

  await setValue('bio-fat', '15.0');
  await page.waitForFunction(function () { return document.getElementById('bio-lean').textContent === '153.0'; });
  assert.strictEqual(await page.$eval('#bio-lean', function (el) { return el.tagName; }), 'DIV');
  assert.strictEqual(await page.$eval('#bio-lean-unit', function (el) { return el.textContent; }), 'lb');
  assert.strictEqual(await page.$eval('#bio-fat-delta', function (el) { return el.textContent; }), '');

  await setValue('bio-goal-fat', '10.0');
  await page.waitForFunction(function () { return document.getElementById('bio-fat-delta').textContent === '9.0 lb fat reduction'; });
  await setValue('bio-goal-fat', '18.0');
  await page.waitForFunction(function () { return document.getElementById('bio-fat-delta').textContent === '5.4 lb fat increase'; });
  await setValue('bio-goal-fat', '15.0');
  await page.waitForFunction(function () { return document.getElementById('bio-fat-delta').textContent === '0.0 lb fat (no change)'; });
  await setValue('bio-goal-fat', '10.0');

  await setValue('bio-goal-lean', '160.0');
  await page.waitForFunction(function () { return document.getElementById('bio-lean-delta').textContent === '7.0 lb lean mass increase'; });
  await setValue('bio-goal-lean', '150.0');
  await page.waitForFunction(function () { return document.getElementById('bio-lean-delta').textContent === '3.0 lb lean mass reduction'; });
  await setValue('bio-goal-lean', '153.0');
  await page.waitForFunction(function () { return document.getElementById('bio-lean-delta').textContent === '0.0 lb lean mass (no change)'; });
  await setValue('bio-goal-lean', '160.0');

  await setValue('client-lb', '');
  await page.waitForFunction(function () {
    return document.getElementById('bio-lean').textContent === ''
      && document.getElementById('bio-fat-delta').textContent === ''
      && document.getElementById('bio-lean-delta').textContent === '';
  });
  await setValue('client-lb', '180');
  await page.waitForFunction(function () { return document.getElementById('bio-lean').textContent === '153.0'; });

  await setValue('bio-fat', '15.55');
  assert.strictEqual(await page.$eval('#bio-fat', function (el) { return el.value; }), '15.5');
  await setValue('bio-fat', '15.0');

  await setValue('bio-waist', '32');
  await setValue('bio-hip', '38');
  await page.waitForFunction(function () { return document.getElementById('bio-ratio').textContent === '0.84'; });
  const ratioBox = await page.$eval('#bio-ratio', function (el) {
    var r = el.getBoundingClientRect();
    var style = getComputedStyle(el);
    return {
      size: Math.round(r.width) + 'x' + Math.round(r.height),
      radius: style.borderRadius,
      weight: style.fontWeight,
      tag: el.tagName
    };
  });
  assert.strictEqual(ratioBox.size, '62x44');
  assert.strictEqual(ratioBox.radius, '4px');
  assert.ok(Number(ratioBox.weight) >= 700);
  assert.strictEqual(ratioBox.tag, 'DIV');
  assert.strictEqual(await page.$eval('#bio-waist', function (el) {
    var r = el.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height) + ':' + getComputedStyle(el).textAlign;
  }), '62x44:center');

  const methodBelow = await page.$eval('#client-biometrics', function (el) {
    var delta = document.getElementById('bio-fat-delta');
    var method = el.querySelector('input[name="bio-fat-method"]');
    return delta.compareDocumentPosition(method) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  assert.ok(methodBelow);

  await openAccount('free_client', {
    info: info,
    bio: {
      body_fat: 15.0,
      body_fat_method: 'skinfold',
      lean_mass: 153.0,
      lean_unit: 'lb',
      goal_body_fat: 10.0,
      goal_lean_mass: 160.0,
      waist: 32,
      hip: 38,
      resting_hr: 62,
      resting_position: 'seated',
      systolic: 118,
      diastolic: 76
    }
  });
  await openFold();
  const view = await page.$eval('#client-biometrics', function (el) { return el.innerText; });
  assert.ok(view.indexOf('15.0% · Skinfold') !== -1);
  assert.ok(view.indexOf('Goal: 10.0% (9.0 lb fat reduction)') !== -1);
  assert.ok(view.indexOf('153.0 lb') !== -1);
  assert.ok(view.indexOf('Goal: 160.0 lb (7.0 lb lean mass increase)') !== -1);
  assert.ok(view.indexOf('0.84') !== -1);
  assert.strictEqual(view.indexOf('Goal to optimal'), -1);
  const viewOrder = await page.$eval('#client-biometrics', function (el) {
    return Array.prototype.map.call(el.querySelectorAll('.bio-section'), function (n) { return n.textContent; }).join('|');
  });
  assert.strictEqual(viewOrder, 'Body Composition|Cardio metrics|Cardiovascular');
  const viewChrome = await page.$eval('#client-biometrics', function () {
    var tile = document.querySelector('#bio-metrics .client-stat');
    var card = document.querySelector('#client-biometrics .bio-stack .client-stat');
    var goal = document.querySelector('.client-stat-goal');
    var close = document.getElementById('bio-close');
    return {
      tileRadius: getComputedStyle(tile).borderRadius,
      cardRadius: getComputedStyle(card).borderRadius,
      tileBg: getComputedStyle(tile).backgroundColor,
      cardBg: getComputedStyle(card).backgroundColor,
      gate: !!document.getElementById('bio-gate'),
      close: close ? close.textContent : '',
      closeH: close ? Math.round(close.getBoundingClientRect().height) : 0,
      goalSize: getComputedStyle(goal).fontSize,
      goalWeight: getComputedStyle(goal).fontWeight,
      goalColor: getComputedStyle(goal).color,
      labels: Array.prototype.map.call(document.querySelectorAll('#bio-metrics .client-stat-k'), function (n) { return n.textContent; })
    };
  });
  assert.deepStrictEqual(viewChrome.labels, ['Age', 'Height', 'Weight', 'Sex']);
  assert.strictEqual(viewChrome.tileRadius, '4px');
  assert.strictEqual(viewChrome.cardRadius, '4px');
  assert.strictEqual(viewChrome.tileBg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(viewChrome.cardBg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(viewChrome.gate, false);
  assert.strictEqual(viewChrome.close, 'Close');
  assert.strictEqual(viewChrome.closeH, 40);
  assert.strictEqual(viewChrome.goalSize, '15px');
  assert.strictEqual(viewChrome.goalWeight, '600');
  assert.strictEqual(viewChrome.goalColor, 'rgb(55, 65, 81)');

  await openAccount('free_client', {
    info: info,
    bio: { body_fat: 18, lean_mass: 140, lean_unit: 'lb' }
  });
  await openFold();
  const legacy = await page.$eval('#client-biometrics', function (el) { return el.innerText; });
  assert.ok(legacy.indexOf('18.0%') !== -1);
  assert.ok(legacy.indexOf('147.6 lb') !== -1);
  assert.strictEqual(legacy.indexOf('Goal:'), -1);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('BIOMETRICS UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
