// Trainer view of a linked client's Account page. No live database.
// node tests/client-account-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';
const T = '11111111-1111-4111-8111-111111111111';
const ADA = '33333333-3333-4333-8333-333333333333';
const SAM = '22222222-2222-4222-8222-222222222222';
const FAN = '44444444-4444-4444-8444-444444444444';

function birthdayForAge(age) {
  var now = new Date();
  var y = now.getFullYear() - age;
  var m = now.getMonth() + 1;
  var d = now.getDate();
  // Feb 29 is not a real date in every birth year. Use Feb 28 then, which has
  // already passed when today is Feb 29, so the person is still `age` years old.
  if (m === 2 && d === 29) {
    var leap = (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
    if (!leap) d = 28;
  }
  return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
}

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', function (err) { errs.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(function (T, ADA, SAM, FAN) {
    function read() {
      try { return JSON.parse(localStorage.getItem('wb.clientaccount') || '{}'); } catch (e) { return {}; }
    }
    var stub = {
      session: function () {
        var cfg = read();
        if (cfg.who === 'out') return Promise.resolve(null);
        var id = cfg.who === 'fan' ? FAN : T;
        var email = cfg.who === 'fan' ? 'fan@example.com' : 'jefe@example.com';
        return Promise.resolve({ user: { id: id, email: email } });
      },
      profile: function () {
        var cfg = read();
        if (cfg.who === 'fan') {
          return Promise.resolve({
            id: FAN,
            email: 'fan@example.com',
            membership: 'enthusiast',
            intended_plan: 'enthusiast',
            display_name: 'Fan Client'
          });
        }
        var membership = cfg.who === 'master' ? 'master_trainer' : 'trainer';
        return Promise.resolve({
          id: T,
          email: 'jefe@example.com',
          membership: membership,
          intended_plan: membership,
          display_name: 'Jefe Alvarez',
          service_type: 'both'
        });
      },
      myConnection: function () { return Promise.resolve(null); },
      roster: function () {
        var cfg = read();
        if (cfg.who === 'fan') return Promise.resolve({ role: null, clients: [], invites: [] });
        return Promise.resolve({
          role: cfg.who === 'master' ? 'master_trainer' : 'trainer',
          cap: 15,
          clientCount: 2,
          canCreate: true,
          invites: [],
          clients: [
            { id: ADA, name: 'Ada Rivera', plan: 'Enthusiast' },
            { id: SAM, name: 'Sam Pike', plan: 'Free Client' }
          ]
        });
      },
      freshSession: function () { return stub.session(); },
      signOut: function () { return Promise.resolve(); },
      clientStatus: function (id) {
        window.__statusIds.push(id);
        var cfg = read();
        if (cfg.status === 'down') return Promise.reject(new Error('Sharing workouts is not available yet. Apply the sharing SQL in the Supabase SQL editor.'));
        if (cfg.status === 'missing') return Promise.reject(new Error('There is no connection.'));
        if (cfg.status === 'bad') return Promise.resolve({ shared: 'yes' });
        var enthusiast = id !== SAM;
        var row = {
          linked: true,
          enthusiast: enthusiast,
          shared: cfg.shared !== false && enthusiast,
          name: id === ADA ? 'Ada Rivera' : (id === SAM ? 'Sam Pike' : ''),
          plan: enthusiast ? 'Enthusiast' : 'Free Client',
          email: id === ADA ? 'ada@example.com' : 'sam@example.com'
        };
        if (cfg.place !== false) {
          if (id === SAM) {
            row.onlineOnly = true;
            row.bio = 'New to strength training. Looking for simple workouts I can do at home three days a week.';
          } else if (id === ADA) {
            row.city = 'Austin';
            row.state = 'TX';
            row.bio = 'Training for my first half marathon. I want to build endurance and get stronger without getting injured.';
          }
        }
        return Promise.resolve(row);
      },
      clientInfo: function (clientId) {
        window.__infoIds.push(clientId || '');
        if (!clientId) return Promise.resolve(null);
        var cfg = read();
        var row = cfg.info || null;
        if (window.__infoHold || cfg.infoHold) {
          return new Promise(function (resolve, reject) {
            (window.__infoWaiters = window.__infoWaiters || []).push({ resolve: resolve, reject: reject, row: row });
          });
        }
        if (window.__infoFail || cfg.infoFail) return Promise.reject(new Error('Could not load client info.'));
        return Promise.resolve(row);
      },
      biometrics: function (clientId) {
        window.__bioIds.push(clientId || '');
        if (!clientId) return Promise.resolve(null);
        var cfg = read();
        return Promise.resolve(cfg.bio || null);
      },
      saveBiometrics: function (fields, clientId) {
        if (window.__bioFail) {
          var failMsg = window.__bioFail;
          var failDelay = window.__bioFailDelay || 0;
          if (!failDelay) return Promise.reject(new Error(failMsg));
          return new Promise(function (_, reject) {
            setTimeout(function () { reject(new Error(failMsg)); }, failDelay);
          });
        }
        window.__bioSave = { clientId: clientId || '', restingHr: fields && fields.restingHr };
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
        return Promise.resolve(row);
      },
      saveClientInfo: function () {
        window.__infoSaves += 1;
        return Promise.resolve(null);
      },
      trainerSaveClientInfo: function (clientId, fields) {
        window.__trainerSaves.push({ clientId: clientId, fields: fields });
        if (window.__trainerSaveFail) return Promise.reject(new Error(window.__trainerSaveFail));
        var cfg = read();
        var prev = cfg.info || {};
        var row = {
          birthday: prev.birthday || null,
          sex: prev.sex || null,
          height_cm: prev.height_cm == null ? null : prev.height_cm,
          weight_kg: prev.weight_kg == null ? null : prev.weight_kg,
          goals: prev.goals || [],
          goals_other: prev.goals_other || null
        };
        if (fields && Object.prototype.hasOwnProperty.call(fields, 'height_cm')) row.height_cm = fields.height_cm;
        if (fields && Object.prototype.hasOwnProperty.call(fields, 'weight_kg')) row.weight_kg = fields.weight_kg;
        if (fields && Object.prototype.hasOwnProperty.call(fields, 'goals')) row.goals = fields.goals || [];
        if (fields && Object.prototype.hasOwnProperty.call(fields, 'goals_other')) row.goals_other = fields.goals_other || null;
        cfg.info = row;
        localStorage.setItem('wb.clientaccount', JSON.stringify(cfg));
        if (window.__trainerSaveHold) {
          return new Promise(function (resolve, reject) {
            (window.__trainerSaveWaiters = window.__trainerSaveWaiters || []).push({ resolve: resolve, reject: reject, row: row });
          });
        }
        if (window.__trainerSaveDelay) {
          return new Promise(function (resolve) {
            setTimeout(function () { resolve(row); }, window.__trainerSaveDelay);
          });
        }
        return Promise.resolve(row);
      },
      setShare: function () {
        window.__shareCalls += 1;
        return Promise.resolve({ on: false, enthusiast: true, linked: true });
      },
      endConnection: function () {
        window.__ended += 1;
        return Promise.resolve({ message: 'Connection ended.' });
      },
      clientWorkouts: function () {
        return Promise.resolve([{ localId: 'wo_sat', name: 'Saturday easy', items: [{ name: 'Squat', sets: 3 }] }]);
      },
      clientSessions: function () { return Promise.resolve([]); },
      avatarUrl: function () { return Promise.resolve(''); }
    };
    window.__statusIds = [];
    window.__infoIds = [];
    window.__bioIds = [];
    window.__bioSave = null;
    window.__infoSaves = 0;
    window.__trainerSaves = [];
    window.__shareCalls = 0;
    window.__ended = 0;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return stub; },
      set: function () {}
    });
  }, T, ADA, SAM, FAN);

  function infoRow() {
    return {
      birthday: birthdayForAge(32),
      sex: 'female',
      height_cm: 167.6,
      weight_kg: 64.41,
      goals: ['General health and fitness'],
      goals_other: null
    };
  }
  function bioRow() {
    return {
      saved_at: '2026-11-29T12:00:00',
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
      vo2_note: 'Treadmill Bruce protocol',
      body_fat: 18,
      body_fat_method: 'skinfold',
      lean_mass: 116.4,
      lean_unit: 'lb',
      goal_body_fat: 10,
      goal_lean_mass: 124,
      waist: 32,
      hip: 38,
      girth_unit: 'in',
      systolic: 118,
      diastolic: 76
    };
  }
  async function boot(cfg, hash) {
    await page.goto(URL);
    await page.evaluate(function (cfg) {
      localStorage.setItem('wb.clientaccount', JSON.stringify(cfg));
      window.__statusIds = [];
      window.__infoIds = [];
      window.__bioIds = [];
      window.__bioSave = null;
      window.__infoSaves = 0;
      window.__trainerSaves = [];
      window.__shareCalls = 0;
      window.__ended = 0;
    }, cfg);
    await page.goto(URL + (hash || '#/account'), { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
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

  const ada = { who: 'trainer', shared: true, info: infoRow(), bio: bioRow() };
  await boot(ada, '#/account');
  await page.waitForSelector('[data-client-view="' + ADA + '"]');
  assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Account');
  assert.strictEqual(await page.$eval('#account-signout', function (el) { return el.hidden; }), true);
  assert.strictEqual(await page.$('#your-plan'), null);
  assert.ok(await page.$('#profile-edit'));
  assert.strictEqual(await page.$eval('#back', function (el) { return el.hidden; }), true);
  await page.screenshot({ path: ART + '/trainer_account_roster.png' });

  await page.click('[data-client-view="' + ADA + '"]');
  await page.waitForFunction(function (id) {
    return location.hash === '#/account/client/' + id && document.getElementById('client-account');
  }, {}, ADA);
  await page.waitForFunction(function () {
    var lb = document.getElementById('client-lb');
    var saved = document.getElementById('bio-saved');
    return lb && lb.value === '142' && saved && saved.textContent.indexOf('Nov 29, 2026') !== -1;
  });

  assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Ada Rivera');
  assert.strictEqual(await page.$eval('#back', function (el) { return el.hidden; }), false);
  assert.strictEqual(await page.$eval('#account-signout', function (el) { return el.hidden; }), true);
  assert.strictEqual(await page.$eval('#account-me', function (el) { return el.textContent; }), 'JA');
  assert.strictEqual(await page.$eval('#account-me', function (el) { return el.classList.contains('on'); }), false);
  assert.strictEqual(await page.$('#your-plan'), null);
  assert.strictEqual(await page.$('#profile-edit'), null);
  assert.strictEqual(await page.$('#profile-open'), null);
  assert.strictEqual(await page.$('#invites'), null);
  assert.strictEqual(await page.$('#profile-sheet'), null);
  assert.strictEqual(await page.$eval('#client-account-avatar', function (el) { return el.tagName + ' ' + el.textContent; }), 'SPAN AR');
  assert.strictEqual(await page.$eval('#account-label', function (el) { return el.textContent; }), 'Ada Rivera');
  assert.strictEqual(await page.$eval('#client-account-plan', function (el) { return el.textContent; }), 'Enthusiast');
  assert.strictEqual(await page.$eval('#client-account-place', function (el) { return el.textContent; }), 'Austin, TX');
  assert.ok((await page.$eval('#client-account-bio', function (el) { return el.textContent; })).indexOf('half marathon') !== -1);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('Online only'), -1);
  assert.strictEqual(await page.$eval('#trainer-name', function (el) { return el.textContent; }), 'Jefe Alvarez');
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Trainer');
  const bodyText = await page.evaluate(function () { return document.body.innerText; });
  assert.strictEqual(bodyText.indexOf('@'), -1);
  assert.strictEqual(bodyText.indexOf('ada@example.com'), -1);

  const order = await page.evaluate(function () {
    return ['account-card', 'client-metrics', 'client-goals', 'client-biometrics', 'redeem', 'share-card'].map(function (id) {
      var el = document.getElementById(id);
      return el ? el.getBoundingClientRect().top : -1;
    });
  });
  assert.ok(order.every(function (n) { return n >= 0; }));
  assert.deepStrictEqual(order.slice().sort(function (a, b) { return a - b; }), order);
  assert.strictEqual(await page.$eval('#client-metrics .client-fold-body', function (el) { return el.hidden; }), true);
  assert.strictEqual(await page.$eval('#client-goals .client-fold-body', function (el) { return el.hidden; }), true);
  assert.strictEqual(await page.$eval('#client-biometrics .client-fold-body', function (el) { return el.hidden; }), true);

  const connected = await page.$eval('#trainer-connected', function (el) {
    return {
      on: el.classList.contains('on'),
      disabled: el.disabled,
      checked: el.getAttribute('aria-checked'),
      opacity: getComputedStyle(el).opacity
    };
  });
  assert.deepStrictEqual(connected, { on: true, disabled: true, checked: 'true', opacity: '0.45' });
  const share = await page.$eval('#share-account', function (el) {
    return {
      on: el.classList.contains('on'),
      disabled: el.disabled,
      checked: el.getAttribute('aria-checked'),
      opacity: getComputedStyle(el).opacity,
      note: document.getElementById('share-card').innerText
    };
  });
  assert.strictEqual(share.on, true);
  assert.strictEqual(share.disabled, true);
  assert.strictEqual(share.checked, 'true');
  assert.strictEqual(share.opacity, '0.45');
  assert.ok(share.note.indexOf('Share my workouts and tracking with my trainer') !== -1);
  assert.ok(share.note.indexOf('This helps avoid training conflicts when you also train on your own.') !== -1);
  assert.deepStrictEqual(await page.evaluate(function () { return window.__infoIds.filter(Boolean); }), [ADA]);
  assert.deepStrictEqual(await page.evaluate(function () { return window.__bioIds.filter(Boolean); }), [ADA]);
  await page.screenshot({ path: ART + '/client_account_collapsed.png' });

  await page.click('#client-account-avatar');
  assert.strictEqual(await page.$('#profile-sheet'), null);
  await page.evaluate(function () {
    document.getElementById('trainer-connected').disabled = false;
    document.getElementById('trainer-connected').click();
    document.getElementById('share-account').disabled = false;
    document.getElementById('share-account').click();
  });
  assert.strictEqual(await page.$('#trainer-end'), null);
  assert.strictEqual(await page.evaluate(function () { return window.__ended; }), 0);
  assert.strictEqual(await page.evaluate(function () { return window.__shareCalls; }), 0);
  assert.strictEqual(await page.$eval('#share-account', function (el) { return el.getAttribute('aria-checked'); }), 'true');

  await openFold('metrics');
  const metrics = await page.$eval('#client-metrics', function (el) {
    var birthday = document.getElementById('client-birthday');
    var sex = document.getElementById('client-sex');
    return {
      note: document.getElementById('client-info-private').innerText,
      save: !!document.getElementById('client-metrics-save'),
      birthdayTag: birthday && birthday.tagName,
      birthdayText: birthday && birthday.textContent,
      birthdayInput: !!(birthday && birthday.tagName === 'INPUT'),
      sexTag: sex && sex.tagName,
      sexText: sex && sex.textContent,
      sexRadios: el.querySelectorAll('input[name="client-sex"]').length,
      heightDisabled: document.getElementById('client-ft').disabled,
      weightDisabled: document.getElementById('client-lb').disabled,
      heightBg: getComputedStyle(document.getElementById('client-ft')).backgroundColor,
      birthdayBg: getComputedStyle(birthday).backgroundColor
    };
  });
  assert.strictEqual(metrics.note, 'Private to you and your trainer');
  assert.strictEqual(metrics.save, true);
  assert.strictEqual(metrics.birthdayTag, 'DIV');
  assert.strictEqual(metrics.birthdayInput, false);
  assert.ok(/^\d{2}\/\d{2}\/\d{4}$/.test(metrics.birthdayText));
  assert.strictEqual(metrics.sexTag, 'DIV');
  assert.strictEqual(metrics.sexText, 'Female');
  assert.strictEqual(metrics.sexRadios, 0);
  assert.strictEqual(metrics.heightDisabled, false);
  assert.strictEqual(metrics.weightDisabled, false);
  assert.strictEqual(metrics.heightBg, 'rgb(255, 255, 255)');
  assert.ok(metrics.birthdayBg.indexOf('243, 244, 246') !== -1);

  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaves.length === 1; });
  const metricsSave = await page.evaluate(function () { return window.__trainerSaves[0]; });
  assert.strictEqual(metricsSave.clientId, ADA);
  assert.ok(metricsSave.fields.height_cm > 0);
  assert.ok(metricsSave.fields.weight_kg > 0);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(metricsSave.fields, 'birthday'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(metricsSave.fields, 'sex'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(metricsSave.fields, 'goals'), false);
  await page.waitForFunction(function () { return document.getElementById('client-lb') && document.getElementById('client-lb').value === '150'; });

  await page.evaluate(function () { window.__trainerSaveFail = 'Weight must be between 3 and 1100 lb.'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && err.textContent.indexOf('Weight must be between 3 and 1100 lb.') !== -1;
  });
  await page.evaluate(function () { window.__trainerSaveFail = ''; });

  await openFold('goals');
  const goals = await page.$eval('#client-goals', function (el) {
    var box = el.querySelector('input[value="General health and fitness"]');
    var boxes = el.querySelectorAll('input[type="checkbox"]');
    var anyDisabled = false;
    for (var i = 0; i < boxes.length; i++) if (boxes[i].disabled) anyDisabled = true;
    return {
      save: !!document.getElementById('client-goals-save'),
      checked: box.checked,
      disabled: anyDisabled,
      other: document.getElementById('client-other').disabled
    };
  });
  assert.strictEqual(goals.save, true);
  assert.strictEqual(goals.checked, true);
  assert.strictEqual(goals.disabled, false);
  assert.strictEqual(goals.other, false);
  await page.click('#client-goals input[value="Athletic performance"]');
  await page.click('#client-goals-save');
  await page.waitForFunction(function () { return window.__trainerSaves.length === 3; });
  const goalsSave = await page.evaluate(function () { return window.__trainerSaves[2]; });
  assert.strictEqual(goalsSave.clientId, ADA);
  assert.ok(goalsSave.fields.goals.indexOf('Athletic performance') !== -1);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(goalsSave.fields, 'height_cm'), false);
  assert.strictEqual(await page.evaluate(function () { return window.__infoSaves; }), 0);

  await openFold('bio');
  const bio = await page.$eval('#client-biometrics', function (el) {
    return {
      note: document.getElementById('bio-trainer-note').textContent,
      save: !!document.getElementById('client-bio-save'),
      gate: !!document.getElementById('bio-gate'),
      mode: !!document.getElementById('bio-mode-seg'),
      close: !!document.getElementById('bio-close'),
      rhr: document.getElementById('bio-rhr').value,
      other: document.getElementById('bio-recovery-other').value,
      vo2: document.getElementById('bio-vo2-note').value,
      ratio: document.getElementById('bio-ratio').textContent,
      saved: document.getElementById('bio-saved').textContent,
      age: document.querySelectorAll('#bio-metrics .client-stat-v')[0].textContent,
      height: document.querySelectorAll('#bio-metrics .client-stat-v')[1].textContent,
      weight: document.querySelectorAll('#bio-metrics .client-stat-v')[2].textContent,
      sex: document.querySelectorAll('#bio-metrics .client-stat-v')[3].textContent,
      rhrDisabled: document.getElementById('bio-rhr').disabled
    };
  });
  assert.strictEqual(bio.note, 'To be filled out with the help of your trainer.');
  assert.strictEqual(bio.save, true);
  assert.strictEqual(bio.gate, false);
  assert.strictEqual(bio.mode, false);
  assert.strictEqual(bio.close, false);
  assert.strictEqual(bio.rhr, '62');
  assert.strictEqual(bio.other, 'Walk test');
  assert.strictEqual(bio.vo2, 'Treadmill Bruce protocol');
  assert.strictEqual(bio.ratio, '0.84');
  assert.strictEqual(bio.saved, 'Last saved Nov 29, 2026');
  assert.strictEqual(bio.age, '32');
  assert.strictEqual(bio.sex, 'Female');
  assert.strictEqual(bio.height, '5 ft 6 in');
  assert.strictEqual(bio.weight, '150 lb');
  assert.strictEqual(bio.rhrDisabled, false);

  await page.setViewport({ width: 390, height: 1820, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.evaluate(function () {
    var el = document.getElementById('client-biometrics');
    var bar = document.getElementById('app-bar');
    var top = bar ? bar.getBoundingClientRect().height : 0;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - top);
  });
  await page.screenshot({ path: ART + '/client_account_biometrics.png' });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  await page.$eval('#bio-rhr', function (el) {
    el.value = '70';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#client-bio-save');
  await page.waitForFunction(function () {
    var btn = document.querySelector('[data-fold="bio"]');
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return window.__bioSave && window.__bioSave.restingHr === 70 && document.getElementById('bio-rhr').value === '70'
      && btn && btn.getAttribute('aria-expanded') === 'false' && body && body.hidden;
  });
  assert.strictEqual(await page.evaluate(function () { return window.__bioSave.clientId; }), ADA);
  assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Ada Rivera');
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/account/client/' + ADA);
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.tagName; }), 'DIV');

  await openFold('bio');
  await page.$eval('#bio-rhr', function (el) {
    el.value = '80';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(function () { window.__bioFail = 'Could not save biometrics.'; });
  await page.click('#client-bio-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-bio-err');
    var btn = document.querySelector('[data-fold="bio"]');
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return err && !err.hidden && err.offsetParent !== null
      && err.textContent.indexOf('Could not save biometrics.') !== -1
      && btn && btn.getAttribute('aria-expanded') === 'true' && body && !body.hidden
      && document.getElementById('bio-rhr').value === '80'
      && window.__bioSave && window.__bioSave.restingHr === 70;
  });
  await page.evaluate(function () { window.__bioFail = ''; });

  // Collapsing a client's Biometrics by its header must keep the trainer's unsaved edits.
  await page.$eval('#bio-rhr', function (el) {
    el.value = '81';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), true, 'client biometrics edit should mark the card dirty');
  await page.click('[data-fold="bio"]');
  await page.waitForFunction(function () {
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return body && body.hidden;
  });
  assert.strictEqual(await page.$eval('[data-fold="bio"]', function (el) { return el.getAttribute('aria-expanded'); }), 'false');
  assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), true, 'collapsing a client biometrics header should keep unsaved edits');
  await openFold('bio');
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return el.value; }), '81', 'reopened client biometrics should keep the unsaved resting heart rate');
  assert.ok(await page.$('#client-bio-save'));
  assert.strictEqual(await page.$('#bio-mode-seg'), null);
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/account/client/' + ADA);

  // A save that fails after the header collapse should reopen with the typed values, not the last saved ones.
  await page.evaluate(function () {
    window.__bioFail = 'Could not save biometrics.';
    window.__bioFailDelay = 400;
  });
  await page.click('#client-bio-save');
  await page.click('[data-fold="bio"]');
  await page.waitForFunction(function () {
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return body && body.hidden;
  });
  await page.waitForFunction(function () {
    var err = document.getElementById('client-bio-err');
    var body = document.querySelector('#client-biometrics .client-fold-body');
    return err && err.textContent.indexOf('Could not save biometrics.') !== -1 && body && !body.hidden;
  });
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return el.value; }), '81', 'failed save after header collapse should keep the unsaved client biometrics');
  await page.evaluate(function () {
    window.__bioFail = '';
    window.__bioFailDelay = 0;
  });

  await page.click('#back');
  await page.waitForSelector('#invites');
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/account');
  assert.strictEqual(await page.$eval('#account-signout', function (el) { return el.hidden; }), true);
  assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Account');
  assert.strictEqual(await page.$('#your-plan'), null);

  await page.goto(URL + '#/client/' + ADA, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#invites');
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/account');
  assert.strictEqual(await page.$('#client-view'), null);
  assert.strictEqual(await page.$('#client-account'), null);

  await boot({ who: 'trainer', shared: false, info: infoRow(), bio: bioRow() }, '#/account/client/' + ADA);
  await page.waitForSelector('#share-account');
  assert.strictEqual(await page.$eval('#share-account', function (el) {
    return el.disabled && el.getAttribute('aria-checked') === 'false' && !el.classList.contains('on');
  }), true);

  await boot({ who: 'trainer', info: infoRow(), bio: bioRow() }, '#/account/client/' + SAM);
  await page.waitForSelector('#client-account');
  await page.waitForFunction(function () { return document.getElementById('client-account-plan') && document.getElementById('client-account-plan').textContent === 'Free Client'; });
  assert.strictEqual(await page.$('#share-card'), null);
  assert.strictEqual(await page.$('#your-plan'), null);
  assert.strictEqual(await page.$eval('#client-account-place', function (el) { return el.textContent; }), 'Online only');
  assert.ok((await page.$eval('#client-account-bio', function (el) { return el.textContent; })).indexOf('strength training') !== -1);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('\nOnline\n'), -1);

  await boot({ who: 'trainer', place: false, info: infoRow(), bio: bioRow() }, '#/account/client/' + ADA);
  await page.waitForSelector('#client-account');
  assert.strictEqual(await page.$('#client-account-place'), null);
  assert.strictEqual(await page.$('#client-account-bio'), null);
  await openFold('bio');
  assert.ok(await page.$('#client-bio-save'));
  assert.strictEqual(await page.$('#bio-gate'), null);

  await boot({ who: 'master', shared: true, info: infoRow(), bio: bioRow() }, '#/account/client/' + ADA);
  await page.waitForSelector('#trainer-meta');
  assert.strictEqual(await page.$eval('#trainer-meta', function (el) { return el.textContent; }), 'Master Trainer');
  assert.strictEqual(await page.$eval('#title', function (el) { return el.textContent; }), 'Ada Rivera');
  assert.strictEqual(await page.$('#level-note'), null);

  await boot({ who: 'fan' }, '#/account/client/' + ADA);
  await page.waitForSelector('#level-note');
  assert.strictEqual(await page.$('#client-account'), null);
  assert.strictEqual(await page.$('#client-biometrics'), null);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('Ada Rivera'), -1);

  await boot({ who: 'trainer', status: 'missing' }, '#/account/client/' + ADA);
  await page.waitForSelector('#client-error');
  assert.strictEqual(await page.$('#client-account'), null);
  assert.strictEqual((await page.evaluate(function () { return document.body.innerText; })).indexOf('ada@example.com'), -1);
  await page.click('#back');
  await page.waitForSelector('#invites');

  await boot({ who: 'trainer', status: 'down' }, '#/account/client/' + ADA);
  await page.waitForSelector('#client-wait');
  assert.strictEqual(await page.$('#client-account'), null);


  // Trainer Client view shows the shared loading spinner until the client's saved info loads.
  function trainerControls() {
    return page.evaluate(function () {
      var boxes = document.querySelectorAll('#client-goals input[name="client-goal"]');
      var goalsDisabled = boxes.length > 0;
      for (var i = 0; i < boxes.length; i++) if (!boxes[i].disabled) goalsDisabled = false;
      var ids = ['client-ft', 'client-in', 'client-lb', 'client-metrics-save', 'client-other', 'client-goals-save'];
      var out = { goalsDisabled: goalsDisabled, goalBoxes: boxes.length };
      ids.forEach(function (id) {
        var el = document.getElementById(id);
        out[id] = el ? el.disabled : null;
      });
      out.ft = (document.getElementById('client-ft') || {}).value;
      out.lb = (document.getElementById('client-lb') || {}).value;
      var checked = document.querySelector('#client-goals input[value="General health and fitness"]');
      out.goalChecked = checked ? checked.checked : null;
      out.birthday = (document.getElementById('client-birthday') || {}).textContent || '';
      out.sex = (document.getElementById('client-sex') || {}).textContent || '';
      out.spinner = !!document.querySelector('#client-info .face-spin[role="status"][aria-label="Loading client info"]');
      out.cards = ['client-metrics', 'client-goals', 'client-biometrics'].filter(function (id) {
        return !!document.getElementById(id);
      }).length;
      out.saves = window.__trainerSaves.length;
      return out;
    });
  }
  async function forceSaveClicks() {
    await page.evaluate(function () {
      ['client-metrics-save', 'client-goals-save'].forEach(function (id) {
        var btn = document.getElementById(id);
        if (!btn) return;
        btn.disabled = false;
        btn.click();
      });
    });
    await new Promise(function (r) { setTimeout(r, 150); });
  }

  await boot(Object.assign({ infoHold: true }, ada), '#/account/client/' + ADA);
  await page.waitForSelector('#client-info .face-spin');
  await page.waitForFunction(function () { return (window.__infoWaiters || []).length > 0; });
  var waiting = await trainerControls();
  assert.strictEqual(waiting.spinner, true, 'spinner should show while client info loads');
  assert.strictEqual(waiting.cards, 0, 'the 3 cards should not render while client info loads');
  assert.strictEqual(await page.$('#client-metrics-save'), null);
  assert.strictEqual(await page.$('#client-goals-save'), null);
  assert.strictEqual(waiting.saves, 0);

  await page.evaluate(function () {
    window.__infoHold = false;
    var w = window.__infoWaiters.splice(0);
    w.forEach(function (x) { x.resolve(x.row); });
  });
  await page.waitForSelector('#client-metrics-save');
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await openFold('metrics');
  await openFold('goals');
  var loaded = await trainerControls();
  assert.strictEqual(loaded.spinner, false, 'spinner should disappear after client info loads');
  assert.strictEqual(loaded.cards, 3, 'all 3 cards should render after client info loads');
  ['client-ft', 'client-in', 'client-lb', 'client-metrics-save', 'client-other', 'client-goals-save'].forEach(function (id) {
    assert.strictEqual(loaded[id], false, id + ' should be enabled after client info loads');
  });
  assert.strictEqual(loaded.goalsDisabled, false);
  assert.strictEqual(loaded.ft, '5');
  assert.strictEqual(loaded.lb, '142');
  assert.strictEqual(loaded.goalChecked, true);
  assert.ok(/^\d{2}\/\d{2}\/\d{4}$/.test(loaded.birthday), 'Birthday should show the loaded value');
  assert.strictEqual(loaded.sex, 'Female');
  await openFold('bio');
  assert.strictEqual(await page.$eval('#bio-rhr', function (el) { return el.value; }), '62');
  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaves.length === 1; });
  const afterLoadSave = await page.evaluate(function () { return window.__trainerSaves[0]; });
  assert.ok(afterLoadSave.fields.height_cm > 0, 'loaded height is kept on save');

  // A failed load removes the spinner, shows the error, and keeps the trainer's controls disabled.
  await boot(Object.assign({ infoFail: true }, ada), '#/account/client/' + ADA);
  await page.waitForSelector('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.textContent.indexOf('Could not load client info.') !== -1;
  });
  await openFold('metrics');
  await openFold('goals');
  var failed = await trainerControls();
  assert.strictEqual(failed.spinner, false, 'spinner should disappear after a failed load');
  assert.strictEqual(failed.cards, 3);
  ['client-ft', 'client-in', 'client-lb', 'client-metrics-save', 'client-other', 'client-goals-save'].forEach(function (id) {
    assert.strictEqual(failed[id], true, id + ' should stay disabled after a failed load');
  });
  assert.strictEqual(failed.goalsDisabled, true);
  await forceSaveClicks();
  assert.strictEqual((await trainerControls()).saves, 0, 'Save after a failed load must not write');
  await page.evaluate(function () { window.__infoFail = false; });

  // Bugbot fix: switching clients while a trainer save is in flight must not stick Save.
  await boot(ada, '#/account/client/' + ADA);
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await openFold('metrics');
  await page.evaluate(function () { window.__trainerSaveHold = true; window.__trainerSaveWaiters = []; });
  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaveWaiters.length === 1; });
  assert.strictEqual(await page.$eval('#client-metrics-save', function (el) { return el.disabled; }), true);

  await page.evaluate(function (id) { location.hash = '#/account/client/' + id; }, SAM);
  await page.waitForFunction(function (id) {
    return location.hash === '#/account/client/' + id && document.getElementById('client-account');
  }, {}, SAM);
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await openFold('metrics');
  await page.$eval('#client-lb', function (el) { el.value = '160'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaveWaiters.length === 2; });
  assert.strictEqual((await page.evaluate(function () { return window.__trainerSaves[1].clientId; })), SAM);
  assert.strictEqual(await page.$eval('#client-metrics-save', function (el) { return el.disabled; }), true);

  // The old client's save lands late: it must not unlock the new client's in-flight save.
  await page.evaluate(function () {
    var first = window.__trainerSaveWaiters[0];
    first.resolve(first.row);
  });
  await new Promise(function (r) { setTimeout(r, 200); });
  assert.strictEqual(await page.$eval('#client-metrics-save', function (el) { return el.disabled; }), true, 'late finish from previous client unlocked the new save');
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/account/client/' + SAM);
  assert.strictEqual(await page.$eval('#client-lb', function (el) { return el.value; }), '160');

  await page.evaluate(function () {
    var second = window.__trainerSaveWaiters[1];
    second.resolve(second.row);
  });
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await page.$eval('#client-lb', function (el) { el.value = '161'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaves.length === 3; });
  assert.strictEqual((await page.evaluate(function () { return window.__trainerSaves[2].clientId; })), SAM);
  await page.evaluate(function () {
    var third = window.__trainerSaveWaiters[2];
    if (third) third.resolve(third.row);
    window.__trainerSaveHold = false;
  });

  // Old client's save fails late after the switch: the new client's Save still works.
  await boot(ada, '#/account/client/' + ADA);
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await openFold('metrics');
  await page.evaluate(function () { window.__trainerSaveHold = true; window.__trainerSaveWaiters = []; });
  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaveWaiters.length === 1; });
  await page.evaluate(function (id) { location.hash = '#/account/client/' + id; }, SAM);
  await page.waitForFunction(function (id) {
    return location.hash === '#/account/client/' + id && document.getElementById('client-account');
  }, {}, SAM);
  await page.waitForFunction(function () {
    var btn = document.getElementById('client-metrics-save');
    return btn && !btn.disabled;
  });
  await page.evaluate(function () {
    window.__trainerSaveWaiters[0].reject(new Error('Could not save client info.'));
  });
  await new Promise(function (r) { setTimeout(r, 150); });
  await openFold('metrics');
  await page.evaluate(function () { window.__trainerSaveHold = false; });
  await page.$eval('#client-lb', function (el) { el.value = '160'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return window.__trainerSaves.length === 2; });
  assert.strictEqual((await page.evaluate(function () { return window.__trainerSaves[1].clientId; })), SAM);
  assert.strictEqual(await page.$('#client-info-err:not([hidden])'), null);

  assert.deepStrictEqual(errs, []);
  console.log('CLIENT ACCOUNT UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
