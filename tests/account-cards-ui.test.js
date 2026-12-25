// Biometrics card and the linked trainer switch. No network and no live database.
// node tests/account-cards-ui.test.js [url]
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
      if (!api || api.__cardStub) return api;
      api.__cardStub = true;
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
      api.myConnection = function () { return Promise.resolve(readStore('wb.testConn')); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.freshSession = function () { return api.session(); };
      api.signOut = function () { return Promise.resolve(); };
      api.clientInfo = function () { return Promise.resolve(readStore('wb.testInfo')); };
      api.biometrics = function () { return Promise.resolve(readStore('wb.testBio')); };
      api.saveBiometrics = function (fields) {
        window.__bioSaves = (window.__bioSaves || 0) + 1;
        window.__bioFields = fields;
        var row = {
          saved_at: '2026-11-29T12:00:00',
          resting_hr: fields.restingHr,
          resting_position: fields.restingPosition,
          recovery_hr: fields.recoveryHr,
          recovery_method: fields.recoveryMethod,
          recovery_other: fields.recoveryOther,
          hrv: fields.hrv,
          hrv_unit: fields.hrvUnit,
          hrv_lfhf: fields.hrvLfhf,
          vo2: fields.vo2,
          vo2_unit: fields.vo2Unit,
          vo2_note: fields.vo2Note,
          body_fat: fields.bodyFat,
          body_fat_method: fields.bodyFatMethod,
          lean_mass: fields.leanMass,
          lean_unit: fields.leanUnit,
          goal_mass: fields.goalMass,
          goal_unit: fields.goalUnit,
          goal_direction: fields.goalDirection,
          goal_kind: fields.goalKind,
          goal_body_fat: fields.goalBodyFat,
          goal_lean_mass: fields.goalLeanMass,
          waist: fields.waist,
          hip: fields.hip,
          girth_unit: fields.girthUnit,
          systolic: fields.systolic,
          diastolic: fields.diastolic,
          snapshot_weight: fields.snapshotWeight,
          snapshot_weight_unit: fields.snapshotWeightUnit
        };
        sessionStorage.setItem('wb.testBio', JSON.stringify(row));
        return Promise.resolve(row);
      };
      api.endConnection = function () {
        window.__ended = (window.__ended || 0) + 1;
        sessionStorage.setItem('wb.testConn', 'null');
        return Promise.resolve({ message: 'Connection ended.', trainerId: 't1' });
      };
      api.avatarUrl = function (path) {
        return Promise.resolve(path ? 'https://example.test/avatar.jpg' : '');
      };
      api.avatarUrlSync = function (path) {
        return path ? 'https://example.test/avatar.jpg' : '';
      };
      api.avatarKnown = function (path) { return !!path; };
      api.shareSetting = function () {
        return Promise.resolve({ on: false, enthusiast: false, linked: true });
      };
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
      sessionStorage.setItem('wb.testConn', JSON.stringify(next.conn || null));
      sessionStorage.setItem('wb.testBio', JSON.stringify(next.bio || null));
      sessionStorage.setItem('wb.testInfo', JSON.stringify(next.info || null));
      sessionStorage.setItem('wb.testEmail', next.email || '');
      window.__bioSaves = 0;
      window.__ended = 0;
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

  const born = birthdayIso();
  const info = { birthday: born, sex: 'female', height_cm: 172.7, weight_kg: 68.039, goals: [], goals_other: null };
  const full = {
    resting_hr: 62,
    resting_position: 'seated',
    recovery_hr: 22,
    recovery_method: 'other',
    recovery_other: 'Step test',
    hrv: 48,
    hrv_unit: 'ms',
    hrv_lfhf: 1.2,
    vo2: 45,
    vo2_unit: 'ml',
    vo2_note: 'Treadmill',
    body_fat: 18,
    body_fat_method: 'skinfold',
    lean_mass: 123,
    lean_unit: 'lb',
    goal_body_fat: 10,
    goal_lean_mass: 130,
    waist: 32,
    hip: 38,
    girth_unit: 'in',
    systolic: 118,
    diastolic: 76
  };

  await openAccount('free_client', { info: info, bio: { resting_hr: 62, resting_position: 'seated' } });
  const hiddenBio = await page.$eval('#client-biometrics .client-fold-body', function (el) { return el.hidden; });
  assert.strictEqual(hiddenBio, true);
  const down = await page.$eval('#client-biometrics .chev', function (el) { return getComputedStyle(el).transform; });
  await openFold('bio');
  await page.waitForFunction(function () {
    return document.getElementById('client-biometrics').innerText.indexOf('150 lb') !== -1;
  });
  const up = await page.$eval('#client-biometrics .chev', function (el) { return getComputedStyle(el).transform; });
  assert.notStrictEqual(down, up);
  const freeText = await page.$eval('#client-biometrics', function (el) { return el.innerText; });
  assert.ok(freeText.indexOf('To be filled out with the help of your trainer.') !== -1);
  assert.ok(freeText.indexOf('Private to you and your trainer') !== -1);
  assert.strictEqual(freeText.indexOf('Editing biometrics is for'), -1);
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.ok(await page.$('#bio-close'));
  assert.ok(freeText.indexOf('62 BPM · Seated') !== -1);
  assert.strictEqual(freeText.indexOf('Heart Rate Recovery'), -1);
  assert.strictEqual(freeText.indexOf('VO2 Max'), -1);
  assert.strictEqual(freeText.indexOf('Body fat'), -1);
  assert.strictEqual(freeText.indexOf('mmHg'), -1);
  assert.ok(freeText.indexOf('Age') !== -1);
  assert.ok(freeText.indexOf('30') !== -1);
  assert.ok(freeText.indexOf('Female') !== -1);
  assert.ok(freeText.indexOf('5 ft 8 in') !== -1);
  assert.ok(freeText.indexOf('150 lb') !== -1);
  assert.strictEqual(await page.$('#bio-rhr'), null);
  assert.strictEqual(await page.$('#client-bio-save'), null);
  assert.strictEqual(await page.$('#bio-saved'), null);
  await page.click('#bio-close');
  assert.strictEqual(await page.$eval('#client-biometrics .client-fold-body', function (el) { return el.hidden; }), true);

  await openAccount('free_client', { info: info, bio: full });
  await openFold('bio');
  const tiles = await page.$eval('#client-biometrics', function (el) { return el.innerText; });
  assert.ok(tiles.indexOf('62 BPM · Seated') !== -1);
  assert.ok(tiles.indexOf('22 BPM · Step test') !== -1);
  assert.ok(tiles.indexOf('48 ms · LF/HF 1.2') !== -1);
  assert.ok(tiles.indexOf('45 ml/kg/min · Treadmill') !== -1);
  assert.ok(tiles.indexOf('18.0% · Skinfold') !== -1);
  assert.ok(tiles.indexOf('Goal: 10.0% (12.0 lb fat reduction)') !== -1);
  assert.ok(tiles.indexOf('123.0 lb') !== -1);
  assert.ok(tiles.indexOf('Goal: 130.0 lb (7.0 lb lean mass increase)') !== -1);
  assert.strictEqual(tiles.indexOf('Goal to optimal'), -1);
  assert.ok(tiles.indexOf('0.84') !== -1);
  const sectionOrder = await page.$eval('#client-biometrics', function (el) {
    var names = Array.prototype.map.call(el.querySelectorAll('.bio-section'), function (n) { return n.textContent; });
    return names.join('|');
  });
  assert.strictEqual(sectionOrder, 'Body Composition|Cardio metrics|Cardiovascular');
  assert.ok(tiles.indexOf('118 / 76 mmHg') !== -1);
  assert.strictEqual(await page.$('#bio-gate'), null);
  const noteThenBody = await page.$eval('#client-biometrics', function () {
    var note = document.getElementById('bio-trainer-note');
    var body = document.querySelector('#client-biometrics .bio-section');
    return note.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  assert.ok(noteThenBody);

  await openAccount('enthusiast', { info: info, bio: full });
  await openFold('bio');
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.strictEqual(await page.$('#bio-rhr'), null);
  assert.strictEqual(await page.$('#client-bio-save'), null);
  assert.strictEqual(await page.$('#bio-mode-seg'), null);
  assert.ok(await page.$('#bio-close'));
  assert.ok((await page.$eval('#client-biometrics', function (el) { return el.innerText; })).indexOf('62 BPM · Seated') !== -1);

  await openAccount('trainer', { info: info, bio: null });
  await page.waitForFunction(function () {
    var el = document.getElementById('client-lb');
    return el && el.value === '150';
  });
  await openFold('bio');
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.ok(await page.$('#bio-mode-seg'));
  assert.strictEqual(await page.$eval('[data-bio-mode="view"]', function (el) { return el.classList.contains('on'); }), true);
  assert.strictEqual(await page.$('#bio-rhr'), null);
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#bio-rhr');
  assert.ok(await page.$('#client-bio-save'));
  const bioHtml = await page.$eval('#client-biometrics', function (el) { return el.innerHTML; });
  assert.strictEqual(bioHtml.indexOf('*'), -1);
  assert.strictEqual(bioHtml.indexOf('required'), -1);
  assert.strictEqual(await page.$eval('#bio-vo2-note', function (el) { return el.getAttribute('placeholder'); }), 'Explain the equipment and method used');
  const placeholder = await page.$eval('#bio-vo2-note', function (el) { return getComputedStyle(el, '::placeholder').color; });
  assert.strictEqual(placeholder, 'rgb(107, 114, 128)');
  assert.strictEqual(await page.$eval('#bio-recovery-other', function (el) { return el.hidden; }), true);
  await page.click('[data-seg="recovery"] [data-value="other"]');
  assert.strictEqual(await page.$eval('#bio-recovery-other', function (el) { return el.hidden; }), false);
  await page.click('[data-seg="recovery"] [data-value="ymca"]');
  assert.strictEqual(await page.$eval('#bio-recovery-other', function (el) { return el.hidden; }), true);
  await page.click('[data-seg="recovery"] [data-value="other"]');
  await page.type('#bio-recovery-other', 'Step test');
  await page.type('#bio-rhr', '1234');
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return el.value; }), '123');
  await page.type('#bio-hrr', '22');
  await page.type('#bio-hrv', '48');
  await page.click('[data-seg="hrv"] [data-value="ms"]');
  await page.type('#bio-lfhf', '1.2');
  await page.type('#bio-vo2', '45');
  await page.click('[data-seg="vo2"] [data-value="ml"]');
  await page.type('#bio-vo2-note', 'Treadmill');
  await page.click('#client-biometrics input[value="skinfold"]');
  await page.type('#bio-fat', '18.0');
  await page.type('#bio-goal-fat', '10.0');
  await page.type('#bio-goal-lean', '130.0');
  await page.type('#bio-waist', '32');
  await page.type('#bio-hip', '38');
  await page.click('[data-seg="girth"] [data-value="in"]');
  await page.waitForFunction(function () { return document.getElementById('bio-ratio').textContent === '0.84'; });
  const aligned = await page.$eval('.bio-girth', function (el) {
    var waist = document.getElementById('bio-waist').getBoundingClientRect();
    var hip = document.getElementById('bio-hip').getBoundingClientRect();
    return Math.abs(waist.top - hip.top) < 2 && waist.right < hip.left && Math.abs(waist.width - 62) < 1 && Math.abs(hip.width - 62) < 1;
  });
  assert.strictEqual(aligned, true);
  assert.strictEqual(await page.$('#bio-lean input'), null);
  assert.strictEqual(await page.$eval('#bio-lean', function (el) { return el.textContent; }), '123.0');
  assert.strictEqual(await page.$('#bio-goal'), null);
  assert.strictEqual(await page.$('[data-seg="lean"]'), null);
  await page.$eval('#bio-hip', function (el) {
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await page.$eval('#bio-ratio', function (el) { return el.textContent; }), '');
  await page.type('#bio-hip', '38');
  await page.type('#bio-sys', '118');
  await page.type('#bio-dia', '76');
  assert.strictEqual(await page.$eval('.bio-bp', function (el) { return el.innerText.indexOf('Systolic') !== -1 && el.innerText.indexOf('Diastolic') !== -1 && el.innerText.indexOf('mmHg') !== -1; }), true);
  await page.$eval('#client-lb', function (el) {
    el.value = '160';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(function () {
    var cells = document.querySelectorAll('#bio-metrics .client-stat-v');
    return cells[2] && cells[2].textContent === '160 lb';
  });
  await page.click('#client-bio-save');
  await page.waitForFunction(function () {
    var saved = document.getElementById('bio-saved');
    var btn = document.querySelector('[data-fold="bio"]');
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return saved && saved.textContent === 'Last saved Nov 29, 2026'
      && btn && btn.getAttribute('aria-expanded') === 'false' && body && body.hidden;
  });
  assert.strictEqual(await page.evaluate(function () { return window.__bioSaves || 0; }), 1);
  assert.strictEqual(await page.$eval('#bio-saved', function (el) { return el.textContent; }), 'Last saved Nov 29, 2026');
  const savedFields = await page.evaluate(function () { return window.__bioFields; });
  assert.strictEqual(savedFields.restingHr, 123);
  assert.strictEqual(savedFields.restingPosition, null);
  assert.strictEqual(savedFields.recoveryHr, 22);
  assert.strictEqual(savedFields.recoveryMethod, 'other');
  assert.strictEqual(savedFields.recoveryOther, 'Step test');
  assert.strictEqual(savedFields.hrv, 48);
  assert.strictEqual(savedFields.hrvUnit, 'ms');
  assert.strictEqual(savedFields.hrvLfhf, 1.2);
  assert.strictEqual(savedFields.vo2, 45);
  assert.strictEqual(savedFields.vo2Unit, 'ml');
  assert.strictEqual(savedFields.vo2Note, 'Treadmill');
  assert.strictEqual(savedFields.bodyFat, 18);
  assert.strictEqual(savedFields.bodyFatMethod, 'skinfold');
  assert.strictEqual(savedFields.leanMass, 131.2);
  assert.strictEqual(savedFields.leanUnit, 'lb');
  assert.strictEqual(savedFields.goalBodyFat, 10);
  assert.strictEqual(savedFields.goalLeanMass, 130);
  assert.strictEqual(savedFields.goalMass, null);
  assert.strictEqual(savedFields.waist, 32);
  assert.strictEqual(savedFields.hip, 38);
  assert.strictEqual(savedFields.girthUnit, 'in');
  assert.strictEqual(savedFields.systolic, 118);
  assert.strictEqual(savedFields.diastolic, 76);
  assert.strictEqual(savedFields.snapshotWeight, 160);
  assert.strictEqual(savedFields.snapshotWeightUnit, 'lb');

  await openAccount('free_client', { email: 'kinisiathletics@gmail.com', info: null, bio: null });
  await openFold('bio');
  assert.strictEqual(await page.$('#bio-gate'), null);
  assert.ok(await page.$('#bio-mode-seg'));
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#client-bio-save');

  await openAccount('free_client', {});
  await page.waitForSelector('#invite-code');
  assert.strictEqual(await page.$('#trainer-connected'), null);

  await openAccount('free_client', { conn: { trainerId: 't1', trainerName: 'Coach Kim', membership: 'trainer', service_type: 'in_person', verified: false } });
  await page.waitForSelector('#trainer-connected');
  assert.strictEqual(await page.$('#invite-code'), null);
  assert.strictEqual(await page.$('[data-invite=end-self]'), null);
  assert.strictEqual(await page.$eval('#trainer-avatar', function (el) { return el.textContent; }), 'CK');
  assert.strictEqual(await page.$eval('#trainer-name', function (el) { return el.textContent; }), 'Coach Kim');
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Trainer');
  const sw = await page.$eval('#trainer-connected', function (el) {
    return { on: el.classList.contains('on') && el.classList.contains('switch'), checked: el.getAttribute('aria-checked'), role: el.getAttribute('role'), label: el.getAttribute('aria-label') };
  });
  assert.deepStrictEqual(sw, { on: true, checked: 'true', role: 'switch', label: 'Connected to my trainer' });
  await page.click('#trainer-connected');
  await page.waitForSelector('#trainer-end-body');
  assert.strictEqual(await page.$eval('#trainer-end-body', function (el) { return el.textContent; }), 'Ending this connection removes all of your information from your trainer\'s logs and returns it to your account. This ends your relationship with your trainer.');
  const buttons = await page.$$eval('#trainer-end .card button', function (nodes) { return nodes.map(function (n) { return n.textContent; }); });
  assert.deepStrictEqual(buttons, ['End connection', 'Cancel']);
  assert.strictEqual(await page.$eval('#trainer-end .card button', function (el) { return el.classList.contains('danger'); }), true);
  await page.click('#trainer-end-no');
  assert.strictEqual(await page.$('#trainer-end'), null);
  assert.strictEqual(await page.evaluate(function () { return window.__ended || 0; }), 0);
  assert.strictEqual(await page.$eval('#trainer-connected', function (el) { return el.classList.contains('on'); }), true);
  await page.click('#trainer-connected');
  await page.waitForSelector('#trainer-end');
  const backdrop = await page.$eval('#trainer-end', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + 8, y: r.top + 8 };
  });
  await page.mouse.click(backdrop.x, backdrop.y);
  assert.strictEqual(await page.$('#trainer-end'), null);
  assert.strictEqual(await page.evaluate(function () { return window.__ended || 0; }), 0);
  assert.strictEqual(await page.$eval('#trainer-connected', function (el) { return el.classList.contains('on'); }), true);
  await page.click('#trainer-connected');
  await page.waitForSelector('[data-invite=end-self]');
  await page.click('[data-invite=end-self]');
  await page.waitForSelector('#invite-code');
  assert.strictEqual(await page.evaluate(function () { return window.__ended || 0; }), 1);
  assert.strictEqual(await page.$('#trainer-connected'), null);

  await openAccount('enthusiast', { conn: { trainerId: 't1', trainerName: 'Coach Kim', membership: 'master_trainer', service_type: 'online_only', avatarPath: 't1/avatar.jpg', verified: true } });
  await page.waitForSelector('#trainer-meta');
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Master Trainer');
  await page.waitForSelector('#trainer-avatar img');
  assert.strictEqual(await page.$eval('#trainer-avatar img', function (el) { return el.getAttribute('src'); }), 'https://example.test/avatar.jpg');
  await page.waitForSelector('#share-account');
  const shareBefore = await page.$eval('#share-account', function (el) { return el.className; });
  await page.click('#trainer-connected');
  await page.waitForSelector('#trainer-end-body');
  assert.strictEqual(await page.$eval('#trainer-end-body', function (el) { return el.textContent; }), 'This ends your connection with your trainer.');
  assert.strictEqual(await page.$eval('#share-account', function (el) { return el.className; }), shareBefore);
  await page.click('#trainer-end-no');

  await openAccount('enthusiast', { conn: { trainerId: 't1', trainerName: 'Coach Kim', membership: 'trainer', service_type: 'both' } });
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Trainer');
  await openAccount('enthusiast', { conn: { trainerId: 't1', trainerName: 'Coach Kim', membership: 'trainer', service_type: 'online' } });
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Trainer');

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('ACCOUNT CARDS UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
