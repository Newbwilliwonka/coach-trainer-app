// Client info on the signed-in Account page. No network and no live database.
// node tests/client-info-ui.test.js [url]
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
    function patch(api) {
      if (!api || api.__infoStub) return api;
      api.__infoStub = true;
      api.session = function () {
        return Promise.resolve({ user: { id: window.__userId || userId, email: 'ada@example.com' } });
      };
      api.profile = function () {
        var plan = 'free_client';
        try { plan = new URLSearchParams(location.search).get('plan') || 'free_client'; } catch (e) {}
        return Promise.resolve({
          id: userId,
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
      api.__saveClientInfo = api.saveClientInfo;
      api.clientInfo = function () {
        if (window.__infoHold) return new Promise(function () {});
        if (window.__infoFail) return Promise.reject(new Error('Could not load client info.'));
        var id = window.__userId || userId;
        var saved = (window.__infoByUser || {})[id];
        if (window.__infoDelay) {
          return new Promise(function (resolve) {
            setTimeout(function () { resolve(saved || null); }, 350);
          });
        }
        if (window.__infoLag) {
          var snap = saved ? JSON.parse(JSON.stringify(saved)) : null;
          return new Promise(function (resolve) {
            setTimeout(function () { resolve(snap); }, 400);
          });
        }
        return Promise.resolve(saved || null);
      };
      function storeInfo(fields) {
        window.__infoSaves = (window.__infoSaves || 0) + 1;
        var id = window.__userId || userId;
        window.__infoByUser = window.__infoByUser || {};
        var prev = window.__infoByUser[id] || {};
        var row = {
          birthday: prev.birthday || null,
          sex: prev.sex || null,
          height_cm: prev.height_cm == null ? null : prev.height_cm,
          weight_kg: prev.weight_kg == null ? null : prev.weight_kg,
          goals: prev.goals || [],
          goals_other: prev.goals_other || null
        };
        if (fields.part !== 'goals') {
          row.birthday = fields.birthday || null;
          row.sex = fields.sex || null;
          row.height_cm = fields.heightCm == null ? null : fields.heightCm;
          row.weight_kg = fields.weightKg == null ? null : fields.weightKg;
        }
        if (fields.part !== 'metrics') {
          row.goals = Array.isArray(fields.goals) ? fields.goals : [];
          row.goals_other = fields.goalsOther || null;
        }
        window.__infoByUser[id] = row;
        return row;
      }
      api.saveClientInfo = function (fields) {
        window.__lastInfoFields = fields;
        if (window.__saveFail) return Promise.reject(new Error(window.__saveFail));
        if (window.__saveDelay) {
          return new Promise(function (resolve) {
            setTimeout(function () { resolve(storeInfo(fields)); }, 300);
          });
        }
        return Promise.resolve(storeInfo(fields));
      };
      api.deleteClientInfo = function () {
        window.__infoDeletes = (window.__infoDeletes || 0) + 1;
        var id = window.__userId || userId;
        if (window.__infoByUser) delete window.__infoByUser[id];
        return Promise.resolve(null);
      };
      api.biometrics = function () { return Promise.resolve(null); };
      api.saveBiometrics = function () {
        if (window.__bioFail) return Promise.reject(new Error(window.__bioFail));
        window.__bioSaves = (window.__bioSaves || 0) + 1;
        return Promise.resolve({ saved_at: '2026-11-29T12:00:00' });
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

  const born = birthdayIso();
  async function openFold(id) {
    const btn = await page.$('[data-fold="' + id + '"]');
    const open = await page.$eval('[data-fold="' + id + '"]', function (el) { return el.getAttribute('aria-expanded'); });
    if (open !== 'true') await btn.click();
    await page.waitForFunction(function (fold) {
      var card = document.getElementById(fold === 'metrics' ? 'client-metrics' : fold === 'goals' ? 'client-goals' : 'client-biometrics');
      var body = card && card.querySelector('.client-fold-body');
      return body && !body.hidden;
    }, {}, id);
  }
  function foldCard(id) {
    return id === 'metrics' ? 'client-metrics' : id === 'goals' ? 'client-goals' : 'client-biometrics';
  }
  async function waitFold(id, open) {
    await page.waitForFunction(function (fold, cardId, want) {
      var btn = document.querySelector('[data-fold="' + fold + '"]');
      var body = document.querySelector('#' + cardId + ' .client-fold-body');
      var isOpen = !!(btn && btn.getAttribute('aria-expanded') === 'true' && body && !body.hidden);
      return want ? isOpen : !isOpen && !!(body && body.hidden);
    }, {}, id, foldCard(id), open);
  }

  await page.goto(URL + '?plan=free_client#/account');
  await page.waitForSelector('#client-metrics');
  const closed = await page.$eval('#client-info', function (el) {
    return {
      birthday: !!(document.getElementById('client-birthday') && document.getElementById('client-birthday').offsetParent),
      heads: Array.prototype.map.call(el.querySelectorAll('.client-fold-h .name'), function (n) { return n.textContent; }),
      expanded: Array.prototype.map.call(el.querySelectorAll('.client-fold-h'), function (n) { return n.getAttribute('aria-expanded'); }),
      edit: el.querySelectorAll('#client-info-edit').length
    };
  });
  assert.strictEqual(closed.birthday, false);
  assert.deepStrictEqual(closed.heads, ['Basic metrics', 'Goals', 'Biometrics']);
  assert.deepStrictEqual(closed.expanded, ['false', 'false', 'false']);
  assert.strictEqual(closed.edit, 0);

  await openFold('metrics');
  await page.waitForSelector('#client-birthday');
  const privacy = await page.$eval('#client-info-private', function (el) {
    var text = el.querySelector('span');
    var birthday = document.querySelector('label[for="client-birthday"]');
    var s = getComputedStyle(el);
    var icon = getComputedStyle(el.querySelector('svg'));
    return {
      text: text ? text.textContent : '',
      above: !!(birthday && (el.compareDocumentPosition(birthday) & Node.DOCUMENT_POSITION_FOLLOWING)),
      color: s.color,
      size: s.fontSize,
      icon: icon.color
    };
  });
  assert.strictEqual(privacy.text, 'Private to you and your trainer');
  assert.strictEqual(privacy.above, true);
  assert.strictEqual(privacy.color, 'rgb(55, 65, 81)');
  assert.strictEqual(privacy.size, '13px');
  assert.strictEqual(privacy.icon, 'rgb(55, 65, 81)');
  const metricText = await page.$eval('#client-metrics', function (el) { return el.innerText; });
  assert.ok(metricText.indexOf('Birthday') !== -1);
  assert.strictEqual(metricText.indexOf('BIRTHDAY'), -1);
  assert.ok(metricText.indexOf('Sex') !== -1);
  assert.ok(metricText.indexOf('Male') !== -1);
  assert.ok(metricText.indexOf('Female') !== -1);
  assert.ok(metricText.indexOf('Height') !== -1);
  assert.ok(metricText.indexOf('Weight') !== -1);
  assert.strictEqual(metricText.indexOf('@'), -1);
  assert.strictEqual(await page.$eval('#client-metrics', function (el) { return el.querySelector('[aria-label="Sex"]') != null; }), true);
  await page.click('#client-metrics-save');
  await page.waitForSelector('#client-birthday');
  assert.strictEqual(await page.evaluate(function () { return window.__infoSaves || 0; }), 0);

  async function waitSex(checked) {
    await page.waitForFunction(function (want) {
      var el = document.querySelector('#client-metrics input[value="female"]');
      return !!el && el.checked === want;
    }, {}, checked);
  }
  await page.click('#client-metrics input[value="female"]');
  await waitSex(true);
  await page.click('#client-metrics input[value="female"]');
  await waitSex(false);
  await page.click('#client-metrics input[value="female"]');
  await waitSex(true);
  const femaleBox = await page.$eval('#client-metrics input[value="female"]', function (el) {
    var rect = el.getBoundingClientRect();
    return { x: rect.right + 14, y: rect.top + rect.height / 2 };
  });
  await page.mouse.click(femaleBox.x, femaleBox.y);
  await waitSex(false);
  await page.focus('#client-metrics input[value="female"]');
  await page.keyboard.press('Space');
  await waitSex(true);
  await page.keyboard.press('Space');
  await waitSex(false);
  await page.click('#client-metrics input[value="female"]');
  await waitSex(true);

  await page.$eval('#client-birthday', function (el, value) { el.value = value; }, born);
  await page.$eval('#client-ft', function (el) { el.value = '5'; });
  await page.$eval('#client-in', function (el) { el.value = '8'; });
  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 1; });
  await waitFold('metrics', false);
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), born);
  assert.strictEqual(await page.$eval('#client-lb', function (el) { return el.value; }), '150');
  assert.strictEqual(await page.$('#client-info-edit'), null);

  await openFold('goals');
  const goalText = await page.$eval('#client-goals', function (el) { return el.innerText; });
  assert.ok(goalText.indexOf('Weight or fat loss') !== -1);
  assert.strictEqual(goalText.indexOf('WEIGHT OR FAT LOSS'), -1);
  assert.ok(goalText.indexOf('Building strength and muscle') !== -1);
  assert.ok(goalText.indexOf('General health and fitness') !== -1);
  assert.ok(goalText.indexOf('Mobility or pain relief') !== -1);
  assert.ok(goalText.indexOf('Athletic performance') !== -1);
  assert.ok(goalText.indexOf('Other') !== -1);
  await page.click('#client-goals input[value="Weight or fat loss"]');
  await page.click('#client-goals input[value="Athletic performance"]');
  await page.click('#client-goals input[value="Other"]');
  await page.type('#client-other', 'ada@example.com');
  await page.click('#client-goals-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-goals-err');
    return err && !err.hidden && err.offsetParent !== null && err.textContent.indexOf('Other goals cannot include an email.') !== -1;
  });
  await waitFold('goals', true);
  assert.strictEqual(await page.evaluate(function () { return window.__infoSaves || 0; }), 1);

  await page.$eval('#client-other', function (el) { el.value = 'Track a 10k'; });
  await page.click('#client-goals-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 2; });
  await waitFold('goals', false);
  const stored = await page.evaluate(function () {
    return window.__infoByUser['22222222-2222-4222-8222-222222222222'];
  });
  assert.strictEqual(stored.birthday, born);
  assert.strictEqual(stored.sex, 'female');
  assert.ok(stored.height_cm > 0);
  assert.ok(stored.weight_kg > 0);
  assert.deepStrictEqual(stored.goals, ['Weight or fat loss', 'Athletic performance', 'Other']);
  assert.strictEqual(stored.goals_other, 'Track a 10k');
  assert.strictEqual(await page.$eval('#client-other', function (el) { return el.value; }), 'Track a 10k');
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), born);

  await page.$eval('#client-metrics', function (box) {
    box.querySelector('#client-birthday').value = '';
    box.querySelector('#client-ft').value = '';
    box.querySelector('#client-in').value = '';
    box.querySelector('#client-lb').value = '';
    box.querySelectorAll('input[name="client-sex"]').forEach(function (el) { el.checked = false; });
  });
  await openFold('metrics');
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 3; });
  const metricsCleared = await page.evaluate(function () {
    return window.__infoByUser['22222222-2222-4222-8222-222222222222'];
  });
  assert.strictEqual(metricsCleared.birthday, null);
  assert.strictEqual(metricsCleared.goals_other, 'Track a 10k');
  assert.strictEqual(await page.evaluate(function () { return window.__infoDeletes || 0; }), 0);

  await page.$eval('#client-goals', function (box) {
    box.querySelectorAll('input[name="client-goal"]').forEach(function (el) { el.checked = false; });
    box.querySelector('#client-other').value = '';
  });
  var deletes = await page.evaluate(function () { return window.__infoDeletes || 0; });
  await openFold('goals');
  await page.click('#client-goals-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 4; });
  const goalsCleared = await page.evaluate(function () {
    return window.__infoByUser['22222222-2222-4222-8222-222222222222'];
  });
  assert.strictEqual(await page.evaluate(function () { return window.__infoDeletes || 0; }), deletes);
  assert.deepStrictEqual(goalsCleared.goals, []);
  assert.strictEqual(goalsCleared.goals_other, null);
  assert.strictEqual(goalsCleared.birthday, null);
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), '');

  await page.$eval('#client-ft', function (el) { el.value = '0'; });
  await page.$eval('#client-in', function (el) { el.value = '0'; });
  await openFold('metrics');
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.offsetParent !== null && err.textContent === 'Height must be between 1 ft and 9 ft 2 in.';
  });
  await waitFold('metrics', true);
  await page.$eval('#client-ft', function (el) { el.value = ''; });
  await page.$eval('#client-in', function (el) { el.value = ''; });
  await page.$eval('#client-ft', function (el) { el.value = '-1'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.textContent === 'Enter feet from 0 to 9 and inches from 0 to 11.9.';
  });
  await page.$eval('#client-ft', function (el) { el.value = '1.5'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.textContent === 'Enter feet from 0 to 9 and inches from 0 to 11.9.';
  });
  await page.$eval('#client-ft', function (el) { el.value = '0'; });
  await page.$eval('#client-in', function (el) { el.value = '6'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.textContent === 'Height must be between 1 ft and 9 ft 2 in.';
  });
  await page.$eval('#client-ft', function (el) { el.value = ''; });
  await page.$eval('#client-in', function (el) { el.value = ''; });
  await page.$eval('#client-lb', function (el) { el.value = '2'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.textContent === 'Weight must be between 3 and 1100 lb.';
  });
  assert.strictEqual(await page.evaluate(function () { return window.__infoSaves || 0; }), 4);

  await page.$eval('#client-lb', function (el) { el.value = ''; });
  await page.$eval('#client-birthday', function (el, value) { el.value = value; }, born);
  await page.$eval('#client-ft', function (el) { el.value = '5'; });
  await page.$eval('#client-in', function (el) { el.value = '8'; });
  await page.$eval('#client-lb', function (el) { el.value = '150'; });
  await page.$eval('#client-metrics input[value="female"]', function (el) {
    el.scrollIntoView({ block: 'center' });
    el.click();
  });
  await waitSex(true);
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 5; });
  await openFold('goals');
  await page.click('#client-goals input[value="Other"]');
  await page.$eval('#client-other', function (el) { el.value = 'Track a 10k'; });
  await page.click('#client-goals-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 6; });

  await page.evaluate(function () { window.__infoFail = true; location.hash = '#/workouts'; });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await openFold('goals');
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), born);
  assert.strictEqual(await page.$eval('#client-other', function (el) { return el.value; }), 'Track a 10k');
  assert.strictEqual(await page.$('#client-info-err'), null);
  await page.evaluate(function () { window.__infoFail = false; });

  await page.evaluate(function () { window.__infoLag = true; location.hash = '#/workouts'; });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await page.$eval('#client-lb', function (el) {
    el.value = '161';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function () { return (window.__infoSaves || 0) === 7; });
  await new Promise(function (resolve) { setTimeout(resolve, 500); });
  await waitFold('metrics', false);
  assert.strictEqual(await page.$eval('#client-lb', function (el) { return el.value; }), '161');
  await page.evaluate(function () { window.__infoLag = false; });

  await page.evaluate(function () { window.__infoDelay = true; location.hash = '#/workouts'; });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await page.$eval('#client-birthday', function (el) {
    el.focus();
    el.value = '1991-04-02';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise(function (resolve) { setTimeout(resolve, 500); });
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), '1991-04-02');

  await page.evaluate(function () {
    window.__infoDelay = false;
    window.__userId = '33333333-3333-4333-8333-333333333333';
    window.__infoHold = true;
    location.hash = '#/workouts';
  });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await openFold('goals');
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), '');
  assert.strictEqual(await page.$eval('#client-other', function (el) { return el.value; }), '');
  await page.evaluate(function () { window.__infoHold = false; window.__infoFail = true; location.hash = '#/workouts'; });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForFunction(function () {
    var err = document.getElementById('client-info-err');
    return err && err.textContent.indexOf('Could not load client info.') !== -1;
  });
  await openFold('metrics');
  await openFold('goals');
  assert.strictEqual(await page.$eval('#client-birthday', function (el) { return el.value; }), '');
  assert.strictEqual(await page.$eval('#client-other', function (el) { return el.value; }), '');

  const mapped = await page.evaluate(function () {
    window.__wbTestDb = {
      auth: {
        getSession: function () {
          return Promise.resolve({ data: { session: { user: { id: '22222222-2222-4222-8222-222222222222' } } }, error: null });
        }
      },
      from: function () {
        return {
          upsert: function () {
            return {
              select: function () {
                return Promise.resolve({
                  data: null,
                  error: { code: '23514', message: 'new row for relation "client_info" violates check constraint "client_info_height"' }
                });
              }
            };
          }
        };
      }
    };
    return WBAuth.__saveClientInfo({ birthday: null, sex: null, heightCm: 1, weightKg: 10, goals: [], goalsOther: null }).then(function () {
      return '';
    }, function (err) { return err.message; });
  });
  assert.strictEqual(mapped, 'Height must be between 1 ft and 9 ft 2 in.');

  await page.goto(URL + '?plan=free_client#/workouts');
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function (id) {
    window.__userId = id;
    window.__infoByUser = {};
    window.__infoByUser[id] = {
      birthday: '1991-04-02',
      sex: 'male',
      height_cm: 180,
      weight_kg: 80,
      goals: ['Athletic performance'],
      goals_other: 'Keep me'
    };
    window.__infoHold = true;
    window.__infoSaves = 0;
    window.__infoDeletes = 0;
  }, USER);
  await page.evaluate(function () { location.hash = '#/account?before-load=1'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await page.click('#client-metrics-save');
  await openFold('goals');
  await page.click('#client-goals-save');
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  const beforeLoad = await page.evaluate(function (id) {
    return {
      saves: window.__infoSaves || 0,
      deletes: window.__infoDeletes || 0,
      row: window.__infoByUser[id]
    };
  }, USER);
  assert.strictEqual(beforeLoad.saves, 0);
  assert.strictEqual(beforeLoad.deletes, 0);
  assert.strictEqual(beforeLoad.row.goals_other, 'Keep me');
  assert.strictEqual(beforeLoad.row.birthday, '1991-04-02');
  assert.strictEqual(beforeLoad.row.sex, 'male');
  await page.evaluate(function () { window.__infoHold = false; });

  await page.evaluate(function (id) {
    window.__infoFail = false;
    window.__infoHold = false;
    window.__infoDelay = false;
    window.__infoLag = false;
    window.__saveDelay = false;
    window.__userId = id;
    window.__infoByUser = {};
    window.__infoByUser[id] = {
      birthday: null,
      sex: null,
      height_cm: null,
      weight_kg: null,
      goals: ['Athletic performance'],
      goals_other: 'Keep me'
    };
    window.__infoHold = true;
    location.hash = '#/workouts';
  }, USER);
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account?held=1'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await page.$eval('#client-birthday', function (el, value) { el.value = value; }, born);
  await page.$eval('#client-lb', function (el) { el.value = '144'; });
  var savesBefore = await page.evaluate(function () { return window.__infoSaves || 0; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function (n) { return (window.__infoSaves || 0) === n + 1; }, {}, savesBefore);
  const keptGoals = await page.evaluate(function (id) {
    return { row: window.__infoByUser[id], sent: window.__lastInfoFields };
  }, USER);
  assert.strictEqual(keptGoals.sent.part, 'metrics');
  assert.strictEqual(keptGoals.sent.goals, undefined);
  assert.deepStrictEqual(keptGoals.row.goals, ['Athletic performance']);
  assert.strictEqual(keptGoals.row.goals_other, 'Keep me');
  assert.strictEqual(keptGoals.row.birthday, born);
  await page.evaluate(function () { window.__infoHold = false; });

  await page.evaluate(function () { location.hash = '#/account?draft=1'; });
  await page.waitForSelector('#client-metrics');
  await openFold('goals');
  await page.$eval('#client-other', function (el) {
    el.value = 'Not saved yet';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await openFold('metrics');
  await page.$eval('#client-lb', function (el) { el.value = '146'; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function (id) {
    var row = window.__infoByUser[id];
    return row && row.weight_kg && window.__lastInfoFields && window.__lastInfoFields.part === 'metrics';
  }, {}, USER);
  await waitFold('metrics', false);
  await waitFold('goals', true);
  assert.strictEqual(await page.$eval('#client-other', function (el) { return el.value; }), 'Not saved yet');
  assert.strictEqual(await page.evaluate(function (id) { return window.__infoByUser[id].goals_other; }, USER), 'Keep me');

  await page.goto(URL + '?plan=trainer#/account');
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  await page.$eval('#client-lb', function (el) { el.value = '177'; });
  await page.evaluate(function () { window.__saveDelay = true; window.__bioSaves = 0; });
  var infoBefore = await page.evaluate(function () { return window.__infoSaves || 0; });
  await page.click('#client-metrics-save');
  await openFold('bio');
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#client-bio-save');
  await page.click('#client-bio-save');
  await page.waitForFunction(function () { return (window.__bioSaves || 0) === 1; });
  await waitFold('bio', false);
  await page.evaluate(function () { window.__saveDelay = false; });
  await page.waitForFunction(function (n) { return (window.__infoSaves || 0) > n; }, {}, infoBefore);
  await waitFold('metrics', false);
  await page.evaluate(function () { window.__infoHold = true; location.hash = '#/workouts'; });
  await page.waitForFunction(function () { return location.hash === '#/workouts' || location.hash === ''; });
  await page.evaluate(function () { location.hash = '#/account?after-bio=1'; });
  await page.waitForSelector('#client-metrics');
  await openFold('metrics');
  assert.strictEqual(await page.$eval('#client-lb', function (el) { return el.value; }), '177');
  await page.evaluate(function () { window.__infoHold = false; });

  await page.goto(URL + '?plan=trainer#/account?fold-fail=1');
  await page.waitForSelector('#client-biometrics');
  await openFold('bio');
  await page.click('[data-bio-mode="edit"]');
  await page.waitForSelector('#client-bio-save');
  await page.evaluate(function () { window.__bioFail = 'Could not save biometrics.'; window.__bioSaves = 0; });
  await page.click('#client-bio-save');
  await page.waitForFunction(function () {
    var err = document.getElementById('client-bio-err');
    return err && !err.hidden && err.offsetParent !== null && err.textContent.indexOf('Could not save biometrics.') !== -1 && (window.__bioSaves || 0) === 0;
  });
  await waitFold('bio', true);
  await page.evaluate(function () { window.__bioFail = ''; });

  await openFold('metrics');
  await page.$eval('#client-lb', function (el) { el.value = '160'; });
  await page.evaluate(function () { window.__saveFail = 'Could not save client info.'; });
  var failedSaves = await page.evaluate(function () { return window.__infoSaves || 0; });
  await page.click('#client-metrics-save');
  await page.waitForFunction(function (n) {
    var err = document.getElementById('client-info-err');
    return err && !err.hidden && err.offsetParent !== null && err.textContent.indexOf('Could not save client info.') !== -1 && (window.__infoSaves || 0) === n;
  }, {}, failedSaves);
  await waitFold('metrics', true);

  await openFold('goals');
  await page.click('#client-goals input[value="General health and fitness"]');
  await page.click('#client-goals-save');
  await page.waitForFunction(function (n) {
    var err = document.getElementById('client-goals-err');
    return err && !err.hidden && err.offsetParent !== null && err.textContent.indexOf('Could not save client info.') !== -1 && (window.__infoSaves || 0) === n;
  }, {}, failedSaves);
  await waitFold('goals', true);
  await page.evaluate(function () { window.__saveFail = ''; });

  for (var i = 0; i < ['enthusiast', 'trainer', 'master_trainer'].length; i++) {
    var plan = ['enthusiast', 'trainer', 'master_trainer'][i];
    await page.goto(URL + '?plan=' + plan + '#/account');
    await page.waitForSelector('#client-metrics');
    await openFold('metrics');
    const text = await page.$eval('#client-metrics', function (el) { return el.textContent; });
    assert.ok(text.indexOf('Birthday') !== -1, plan);
    assert.strictEqual(await page.$('#client-info [data-client]'), null, plan);
    assert.ok(await page.$('#client-biometrics'));
  }

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CLIENT INFO UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
