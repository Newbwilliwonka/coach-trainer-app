// Download my data sheet for Master Trainer and Free Client.
// node tests/download-data-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';

function profile(membership, extra) {
  return Object.assign({
    id: '11111111-1111-4111-8111-111111111111',
    email: 'ada@example.com',
    membership: membership,
    intended_plan: membership === 'free_client' ? null : membership,
    access_approved: true,
    profileReady: true,
    display_name: 'Ada Coach',
    complimentary: false,
    billing_status: null,
    stripe_customer_id: null
  }, extra || {});
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];

  async function open(row) {
    const page = await browser.newPage();
    await require('./allow.js').blockLiveSupabase(page);
    page.on('pageerror', function (err) { errs.push(String(err)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await stubAuth(page, {
      session: { user: { id: row.id, email: row.email } },
      profile: row
    });
    await page.evaluateOnNewDocument(function () {
      var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
      var prevSet = desc && desc.set;
      var prevGet = desc && desc.get;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: function () { return prevGet ? prevGet() : undefined; },
        set: function (v) {
          if (prevSet) prevSet(v);
          var api = prevGet ? prevGet() : v;
          if (!api) return;
          api.myConnection = function () { return Promise.resolve(null); };
          api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
          api.clientInfo = function () { return Promise.resolve(null); };
          api.biometrics = function () { return Promise.resolve(null); };
          api.freshSession = function () { return api.session(); };
          api.accountImport = function () { return Promise.resolve([]); };
          api.accountPush = function () { return Promise.resolve({}); };
          api.workoutCopies = function () { return Promise.resolve([]); };
        }
      });
    });
    await page.goto(URL + '#/account/settings', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#account-settings');
    return page;
  }

  async function rowState(page) {
    return page.$eval('#settings-download', function (el) {
      var soon = el.querySelector('.settings-soon');
      var chev = el.querySelector('.settings-chev');
      return {
        tag: el.tagName,
        soon: !!soon,
        chev: chev ? chev.textContent : '',
        line: el.querySelector('.mute').textContent,
        title: el.querySelector('.name').textContent
      };
    });
  }

  const tiers = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
  for (let i = 0; i < tiers.length; i++) {
    const page = await open(profile(tiers[i]));
    const row = await rowState(page);
    assert.strictEqual(row.tag, 'BUTTON', tiers[i]);
    assert.strictEqual(row.soon, false, tiers[i]);
    assert.strictEqual(row.chev, '›', tiers[i]);
    assert.strictEqual(row.title, 'Download my data', tiers[i]);
    assert.strictEqual(row.line, 'Export a copy of your account and training data', tiers[i]);
    await page.close();
  }

  async function openSheet(page) {
    await page.click('#settings-download');
    await page.waitForSelector('#download-data-sheet');
  }

  const master = await open(profile('master_trainer'));
  await openSheet(master);
  const masterView = await master.evaluate(function () {
    var info = document.getElementById('download-info');
    var style = getComputedStyle(info);
    var item = info.querySelector('li');
    var mark = getComputedStyle(item, '::before');
    var go = document.getElementById('download-data-go');
    var cancel = document.getElementById('download-data-cancel');
    var goStyle = getComputedStyle(go);
    var cancelStyle = getComputedStyle(cancel);
    var card = document.querySelector('#download-data-sheet .pv-sheet-card');
    return {
      title: document.getElementById('download-data-title').textContent,
      intro: document.getElementById('download-intro').textContent,
      items: Array.prototype.map.call(document.querySelectorAll('#download-includes li'), function (el) { return el.textContent; }),
      note: document.getElementById('download-free-note'),
      role: card.getAttribute('role'),
      bg: style.backgroundColor,
      border: style.borderTopColor,
      radius: parseFloat(style.borderTopLeftRadius),
      mark: mark.content,
      markColor: mark.color,
      go: go.textContent,
      goBg: goStyle.backgroundColor,
      goWidth: Math.round(go.getBoundingClientRect().width),
      cancel: cancel.textContent,
      cancelBg: cancelStyle.backgroundColor,
      cancelWidth: Math.round(cancel.getBoundingClientRect().width),
      cardWidth: Math.round(card.getBoundingClientRect().width)
    };
  });
  assert.strictEqual(masterView.title, 'Download my data');
  assert.strictEqual(masterView.intro, 'We\'ll build a .zip on this device with CSV spreadsheets and a full JSON backup of your account and training data.');
  assert.deepStrictEqual(masterView.items, [
    'Profile & biometrics',
    'Workout history',
    'Calendar schedule',
    'Your workouts',
    'Group circuits'
  ]);
  assert.strictEqual(masterView.note, null);
  assert.strictEqual(masterView.role, 'dialog');
  assert.strictEqual(masterView.bg, 'rgb(240, 247, 255)');
  assert.strictEqual(masterView.border, 'rgb(219, 234, 254)');
  assert.ok(masterView.radius >= 10);
  assert.ok(masterView.mark.indexOf('✓') !== -1);
  assert.strictEqual(masterView.markColor, 'rgb(37, 99, 235)');
  assert.strictEqual(masterView.go, 'Download .zip');
  assert.strictEqual(masterView.goBg, 'rgb(37, 99, 235)');
  assert.strictEqual(masterView.cancel, 'Cancel');
  assert.strictEqual(masterView.cancelBg, 'rgb(229, 231, 235)');
  assert.ok(masterView.goWidth > masterView.cardWidth - 40);
  assert.ok(masterView.cancelWidth > masterView.cardWidth - 40);
  await master.screenshot({ path: OUT + '/download-data-master-trainer.png' });
  await master.click('#download-data-cancel');
  await master.waitForFunction(function () { return !document.getElementById('download-data-sheet'); });
  await master.close();

  const free = await open(profile('free_client'));
  await openSheet(free);
  const freeView = await free.evaluate(function () {
    return {
      items: Array.prototype.map.call(document.querySelectorAll('#download-includes li'), function (el) { return el.textContent; }),
      note: document.getElementById('download-free-note').textContent,
      noteColor: getComputedStyle(document.getElementById('download-free-note')).color
    };
  });
  assert.deepStrictEqual(freeView.items, [
    'Profile & biometrics',
    'Workout history (completed sets, reps, weights, and times)',
    'Calendar schedule'
  ]);
  assert.strictEqual(freeView.note, 'Trainer-sent workout templates aren\'t included — only your own completed history.');
  assert.strictEqual(freeView.noteColor, 'rgb(107, 114, 128)');
  await free.screenshot({ path: OUT + '/download-data-free-client.png' });
  await free.close();

  const spinning = await open(profile('enthusiast'));
  await spinning.evaluate(function () {
    window.__downloadCalls = 0;
    window.WBDownload.collect = function () {
      window.__downloadCalls += 1;
      return new Promise(function (resolve, reject) {
        window.__finishDownload = function (fail) {
          if (fail) reject(new Error('Could not load your data for download.'));
          else resolve({ filename: 'coach-trainer-app-data-2026-12-01.zip', zip: new Uint8Array([80, 75]) });
        };
      });
    };
    window.WBDownload.saveZip = function (bundle) {
      window.__savedDownload = bundle.filename;
      return bundle;
    };
  });
  await openSheet(spinning);
  await spinning.click('#download-data-go');
  await spinning.waitForSelector('#download-data-go .face-spin img[src="img/spinner-face.png"]');
  const busy = await spinning.evaluate(function () {
    document.getElementById('download-data-go').click();
    document.getElementById('download-data-cancel').click();
    document.getElementById('download-data-sheet').click();
    var sheet = document.getElementById('download-data-sheet');
    var btn = document.getElementById('download-data-go');
    return {
      open: !!sheet,
      busy: sheet.classList.contains('is-busy'),
      aria: btn.getAttribute('aria-busy'),
      blocked: getComputedStyle(sheet.querySelector('.pv-sheet-card')).pointerEvents,
      calls: window.__downloadCalls
    };
  });
  assert.strictEqual(busy.open, true);
  assert.strictEqual(busy.busy, true);
  assert.strictEqual(busy.aria, 'true');
  assert.strictEqual(busy.blocked, 'none');
  assert.strictEqual(busy.calls, 1);
  await spinning.evaluate(function () { window.__finishDownload(true); });
  await spinning.waitForSelector('#download-data-err');
  const recovered = await spinning.evaluate(function () {
    var sheet = document.getElementById('download-data-sheet');
    var btn = document.getElementById('download-data-go');
    return {
      err: document.getElementById('download-data-err').textContent,
      busy: sheet.classList.contains('is-busy'),
      aria: btn.getAttribute('aria-busy'),
      label: btn.textContent,
      disabled: btn.disabled
    };
  });
  assert.strictEqual(recovered.err, 'Could not load your data for download.');
  assert.strictEqual(recovered.busy, false);
  assert.strictEqual(recovered.aria, null);
  assert.strictEqual(recovered.label, 'Download .zip');
  assert.strictEqual(recovered.disabled, false);
  await spinning.click('#download-data-go');
  await spinning.waitForSelector('#download-data-go .face-spin img[src="img/spinner-face.png"]');
  assert.strictEqual(await spinning.evaluate(function () { return window.__downloadCalls; }), 2);
  await spinning.evaluate(function () { window.__finishDownload(false); });
  await spinning.waitForFunction(function () {
    return !document.getElementById('download-data-sheet') && window.__savedDownload === 'coach-trainer-app-data-2026-12-01.zip';
  });

  async function expectSaveFailure(page, saveZip, message) {
    await page.evaluate(function (body) {
      window.WBDownload.collect = function () {
        return Promise.resolve({ filename: 'coach-trainer-app-data-2026-12-01.zip', zip: new Uint8Array([80, 75]) });
      };
      window.WBDownload.saveZip = body === 'throw'
        ? function () { throw new Error('Could not save your download.'); }
        : function () { return false; };
    }, saveZip);
    await page.click('#settings-download');
    await page.waitForSelector('#download-data-sheet');
    await page.click('#download-data-go');
    await page.waitForSelector('#download-data-err');
    const view = await page.evaluate(function () {
      var sheet = document.getElementById('download-data-sheet');
      var btn = document.getElementById('download-data-go');
      return {
        open: !!sheet,
        busy: sheet.classList.contains('is-busy'),
        spin: !!btn.querySelector('.face-spin'),
        aria: btn.getAttribute('aria-busy'),
        label: btn.textContent,
        disabled: btn.disabled,
        err: document.getElementById('download-data-err').textContent
      };
    });
    assert.strictEqual(view.open, true);
    assert.strictEqual(view.busy, false);
    assert.strictEqual(view.spin, false);
    assert.strictEqual(view.aria, null);
    assert.strictEqual(view.label, 'Download .zip');
    assert.strictEqual(view.disabled, false);
    assert.strictEqual(view.err, message);
    await page.click('#download-data-cancel');
    await page.waitForFunction(function () { return !document.getElementById('download-data-sheet'); });
  }

  await expectSaveFailure(spinning, 'throw', 'Could not save your download.');
  await expectSaveFailure(spinning, 'false', 'Could not download your data.');
  await spinning.close();

  assert.deepStrictEqual(errs, []);
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
