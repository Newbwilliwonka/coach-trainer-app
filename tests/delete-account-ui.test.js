// Delete account sheet and the orphaned Free Client grace banner.
// node tests/delete-account-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';
const DAY = 24 * 60 * 60 * 1000;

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
    stripe_customer_id: null,
    beta_locked: false
  }, extra || {});
}

const paid = { billing_status: 'active', stripe_customer_id: 'cus_paid', complimentary: false };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];

  async function open(row, hash, hooks) {
    const page = await browser.newPage();
    await require('./allow.js').blockLiveSupabase(page);
    page.on('pageerror', function (err) { errs.push(String(err)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await stubAuth(page, {
      session: { user: { id: row.id, email: row.email } },
      profile: row
    });
    await page.evaluateOnNewDocument(function (hooks) {
      if (hooks && hooks.hangPull) window.__wbLibraryResumeMs = 0;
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
          api.myConnection = function () { return Promise.resolve(hooks.conn || null); };
          api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
          api.clientInfo = function () { return Promise.resolve(null); };
          api.biometrics = function () { return Promise.resolve(null); };
          api.accountIsAdmin = function () { return Promise.resolve(!!hooks.adminFlag); };
          api.settleTrainerGrace = function () {
            return Promise.resolve(hooks.settle || null);
          };
          api.freshSession = function () { return api.session(); };
          api.deleteAccount = function (password, confirmText) {
            window.__deleted = { password: password, confirm: confirmText };
            try { sessionStorage.setItem('wb.deletedBody', JSON.stringify(window.__deleted)); } catch (e) {}
            if (hooks.fail) return Promise.reject(Object.assign(new Error('That password is incorrect.'), { status: 401 }));
            if (hooks.error) {
              var failure = hooks.error;
              var rejected = new Error(failure.message == null ? '' : failure.message);
              if (failure.status != null) rejected.status = failure.status;
              return Promise.reject(rejected);
            }
            if (hooks.hold) {
              return new Promise(function (resolve) {
                window.__releaseDelete = function () { resolve({ ok: true }); };
              });
            }
            return Promise.resolve({ ok: true });
          };
          var priorSession = api.session;
          api.session = function () {
            try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
            return priorSession ? priorSession() : Promise.resolve(null);
          };
          api.signOut = function () {
            try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
            return Promise.resolve();
          };
          if (hooks.hangPull) {
            api.accountPull = function () {
              window.__pullStarted = true;
              return new Promise(function (resolve) {
                window.__releasePull = function () {
                  resolve([{ id: 'restored-secret', name: 'Restored Secret', items: [], updatedAt: 1 }]);
                };
              });
            };
            api.accountImport = function () { return Promise.resolve([]); };
            api.accountPush = function () { return Promise.resolve({}); };
          }
        }
      });
    }, hooks || {});
    await page.goto(URL + (hash || ''), { waitUntil: 'domcontentloaded' });
    return page;
  }

  async function openSheet(page) {
    await page.waitForSelector('#settings-delete');
    await page.click('#settings-delete');
    await page.waitForSelector('#delete-account-sheet');
  }

  const tiers = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
  for (let i = 0; i < tiers.length; i++) {
    const id = tiers[i];
    const row = profile(id, id === 'free_client' ? {} : paid);
    const page = await open(row, '#/account/settings', {});
    await page.waitForSelector('#account-settings');
    const button = await page.$eval('#settings-delete', function (el) {
      var soon = el.querySelector('.settings-soon');
      var chev = el.querySelector('.settings-chev');
      var ico = el.querySelector('.settings-ico');
      return {
        tag: el.tagName,
        soon: !!soon,
        chev: chev ? chev.textContent : '',
        soft: ico.className.indexOf('soft') !== -1,
        color: getComputedStyle(ico).color
      };
    });
    assert.strictEqual(button.tag, 'BUTTON', id);
    assert.strictEqual(button.soon, false, id);
    assert.strictEqual(button.chev, '›', id);
    assert.strictEqual(button.soft, true, id);
    assert.strictEqual(button.color, 'rgb(248, 113, 113)', id);
    await openSheet(page);
    const sheet = await page.$eval('#delete-account-sheet', function (el) {
      var card = el.querySelector('.pv-sheet-card');
      return {
        role: card.getAttribute('role'),
        notes: Array.prototype.map.call(el.querySelectorAll('[data-note]'), function (node) { return node.getAttribute('data-note'); }),
        password: document.getElementById('delete-password').type,
        go: document.getElementById('delete-account-go').getAttribute('aria-disabled'),
        goDisabled: document.getElementById('delete-account-go').disabled,
        label: document.getElementById('delete-account-go').textContent
      };
    });
    assert.strictEqual(sheet.role, 'dialog', id);
    assert.ok(sheet.notes.indexOf('permanent') !== -1, id);
    assert.strictEqual(sheet.password, 'password', id);
    assert.strictEqual(sheet.go, 'true', id);
    assert.strictEqual(sheet.goDisabled, false, id);
    assert.strictEqual(sheet.label, 'Delete my account', id);
    if (id === 'free_client') assert.deepStrictEqual(sheet.notes, ['permanent']);
    if (id === 'enthusiast') assert.deepStrictEqual(sheet.notes, ['permanent', 'billing']);
    if (id === 'trainer' || id === 'master_trainer') assert.deepStrictEqual(sheet.notes, ['permanent', 'billing', 'clients']);
    await page.click('#delete-account-cancel');
    await page.waitForFunction(function () { return !document.getElementById('delete-account-sheet'); });
    await page.close();
  }

  const beta = await open(profile('trainer', Object.assign({ beta_locked: true }, paid)), '#/account/settings', {});
  await openSheet(beta);
  const betaText = await beta.$eval('[data-note="billing"]', function (el) { return el.textContent; });
  assert.ok(betaText.indexOf('no partial refund') !== -1);
  assert.ok(betaText.indexOf('locked Beta-for-life rate') !== -1);
  const comp = await open(profile('master_trainer', { complimentary: true, beta_locked: true }), '#/account/settings', {});
  await openSheet(comp);
  assert.deepStrictEqual(await comp.$$eval('[data-note]', function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-note'); });
  }), ['permanent', 'clients']);
  await comp.close();

  await beta.click('#delete-password');
  await beta.type('#delete-password', 'secret');
  await beta.type('#delete-confirm', 'delete');
  await beta.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });
  await beta.click('#delete-confirm', { clickCount: 3 });
  await beta.evaluate(function () { document.getElementById('delete-confirm').value = ''; });
  await beta.type('#delete-confirm', 'DELETE');
  await beta.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });
  await beta.screenshot({ path: OUT + '/delete-account-sheet.png' });
  await beta.close();

  const admin = await open(profile('trainer', Object.assign({ email: 'kinisiathletics@gmail.com' }, paid)), '#/account/settings', {});
  await openSheet(admin);
  const adminView = await admin.evaluate(function () {
    return {
      note: document.getElementById('delete-admin-note').textContent,
      form: !!document.getElementById('delete-password'),
      go: !!document.getElementById('delete-account-go')
    };
  });
  assert.ok(adminView.note.indexOf('cannot be deleted') !== -1);
  assert.strictEqual(adminView.form, false);
  assert.strictEqual(adminView.go, false);
  await admin.close();

  const flagged = await open(profile('enthusiast', paid), '#/account/settings', { adminFlag: true });
  await openSheet(flagged);
  assert.ok(await flagged.$('#delete-admin-note'));
  assert.strictEqual(await flagged.$('#delete-password'), null);
  await flagged.close();

  const until = new Date(Date.now() + 3 * DAY + 2 * 60 * 60 * 1000).toISOString();
  const graceProfile = profile('free_client', { trainer_left_grace_until: until });
  const grace = await open(graceProfile, '#/account', {
    settle: { membership: 'free_client', trainerLeftGraceUntil: until, expired: false }
  });
  await grace.waitForSelector('#trainer-left-banner');
  const banner = await grace.evaluate(function () {
    var card = document.getElementById('trainer-left-banner');
    var style = getComputedStyle(card);
    return {
      title: card.querySelector('h3').textContent,
      body: document.getElementById('trainer-left-copy').textContent,
      find: document.getElementById('trainer-left-find').textContent,
      plan: document.getElementById('trainer-left-plan').textContent,
      bg: style.backgroundColor
    };
  });
  assert.strictEqual(banner.title, 'Your trainer has left Coach Trainer App');
  assert.ok(banner.body.indexOf('3 days left') !== -1, banner.body);
  assert.ok(banner.body.indexOf('saved workouts and calendar history') !== -1);
  assert.strictEqual(banner.find, 'Find a new trainer');
  assert.strictEqual(banner.plan, 'Change subscription');
  assert.strictEqual(banner.bg, 'rgb(239, 246, 255)');
  await grace.screenshot({ path: OUT + '/delete-account-grace.png' });
  await grace.click('#trainer-left-find');
  await grace.waitForFunction(function () { return location.hash.indexOf('#/hub/find') === 0; });
  await grace.evaluate(function () { location.hash = '#/account'; });
  await grace.waitForSelector('#trainer-left-plan');
  await grace.click('#trainer-left-plan');
  await grace.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0; });
  await grace.close();

  const oneUntil = new Date(Date.now() + 30 * 60 * 60 * 1000).toISOString();
  const one = await open(profile('free_client', { trainer_left_grace_until: oneUntil }), '#/account', {
    settle: { membership: 'free_client', trainerLeftGraceUntil: oneUntil, expired: false }
  });
  await one.waitForSelector('#trainer-left-copy');
  assert.ok((await one.$eval('#trainer-left-copy', function (el) { return el.textContent; })).indexOf('1 day left') !== -1);
  await one.close();

  const hourUntil = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
  const hour = await open(profile('free_client', { trainer_left_grace_until: hourUntil }), '#/account', {
    settle: { membership: 'free_client', trainerLeftGraceUntil: hourUntil, expired: false }
  });
  await hour.waitForSelector('#trainer-left-copy');
  assert.ok((await hour.$eval('#trainer-left-copy', function (el) { return el.textContent; })).indexOf('less than 24 hours') !== -1);
  await hour.close();

  const linked = await open(profile('free_client', { trainer_left_grace_until: until }), '#/account', {
    conn: { trainerId: '22222222-2222-4222-8222-222222222222' },
    settle: null
  });
  await linked.waitForSelector('#account-card');
  assert.strictEqual(await linked.$('#trainer-left-banner'), null);
  await linked.close();

  const spinning = await open(profile('enthusiast', paid), '#/account/settings', { hold: true });
  await openSheet(spinning);
  await spinning.type('#delete-password', 'secret');
  await spinning.type('#delete-confirm', 'DELETE');
  await spinning.click('#delete-account-go');
  await spinning.waitForSelector('#delete-account-go .face-spin img[src="img/spinner-face.png"]');
  const busy = await spinning.evaluate(function () {
    var sheet = document.getElementById('delete-account-sheet');
    var btn = document.getElementById('delete-account-go');
    return {
      busy: sheet.classList.contains('is-busy'),
      aria: btn.getAttribute('aria-busy'),
      blocked: getComputedStyle(sheet.querySelector('.pv-sheet-card')).pointerEvents
    };
  });
  assert.strictEqual(busy.busy, true);
  assert.strictEqual(busy.aria, 'true');
  assert.strictEqual(busy.blocked, 'none');
  await spinning.evaluate(function () { window.__releaseDelete(); });
  await spinning.waitForSelector('#landing-deleted');
  await spinning.close();

  const gone = await open(profile('enthusiast', paid), '#/account/settings', {});
  await gone.evaluate(function () {
    localStorage.setItem('wb.keep', '1');
    localStorage.setItem('sb-test-auth-token', '{"access_token":"abc"}');
    return new Promise(function (resolve) {
      var req = indexedDB.open('wb.exercise-images', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('images'); };
      req.onsuccess = function () { req.result.close(); resolve(true); };
      req.onerror = function () { resolve(false); };
    });
  });
  await openSheet(gone);
  await gone.type('#delete-password', 'secret');
  await gone.type('#delete-confirm', 'DELETE');
  await gone.click('#delete-account-go');
  await gone.waitForFunction(function () {
    var landing = document.getElementById('landing');
    var note = document.getElementById('landing-deleted');
    return note && note.textContent === 'Your account has been deleted.'
      && landing && getComputedStyle(landing).display !== 'none'
      && sessionStorage.getItem('wb.testSignedOut') === '1'
      && !localStorage.getItem('wb.keep')
      && !localStorage.getItem('sb-test-auth-token');
  });
  const sent = await gone.evaluate(function () {
    try { return JSON.parse(sessionStorage.getItem('wb.deletedBody') || 'null'); } catch (e) { return null; }
  });
  assert.deepStrictEqual(sent, { password: 'secret', confirm: 'DELETE' });
  const images = await gone.evaluate(function () {
    if (!indexedDB.databases) return [];
    return indexedDB.databases().then(function (rows) {
      return rows.map(function (row) { return row.name; }).filter(function (name) { return name === 'wb.exercise-images'; });
    });
  });
  assert.deepStrictEqual(images, []);
  await gone.close();

  const race = await open(profile('enthusiast', paid), '?wbout=1#/account/settings', { hangPull: true });
  await race.waitForSelector('#account-settings');
  await race.evaluate(function () {
    window.__wbLibraryResumeMs = 0;
    window.dispatchEvent(new Event('pageshow'));
    window.dispatchEvent(new Event('focus'));
  });
  await race.waitForFunction(function () { return window.__pullStarted === true; });
  await openSheet(race);
  await race.type('#delete-password', 'secret');
  await race.type('#delete-confirm', 'DELETE');
  await race.click('#delete-account-go');
  await race.waitForFunction(function () { return sessionStorage.getItem('wb.testSignedOut') === '1'; });
  const stillWaiting = await race.evaluate(function () {
    return !document.getElementById('landing-deleted') && typeof window.__releasePull === 'function';
  });
  assert.strictEqual(stillWaiting, true);
  await race.evaluate(function () { window.__releasePull(); });
  await race.waitForFunction(function () {
    var note = document.getElementById('landing-deleted');
    return note && note.textContent === 'Your account has been deleted.'
      && location.search.indexOf('wbout=1') !== -1
      && location.search.indexOf('wbd=') !== -1
      && JSON.stringify(localStorage).indexOf('Restored Secret') === -1;
  });
  await race.close();

  const phrase = await open(profile('enthusiast', paid), '#/account/settings', {});
  await openSheet(phrase);
  const confirmAttrs = await phrase.$eval('#delete-confirm', function (el) {
    return {
      name: el.getAttribute('name'),
      autocomplete: el.getAttribute('autocomplete'),
      autocorrect: el.getAttribute('autocorrect'),
      autocapitalize: el.getAttribute('autocapitalize'),
      spellcheck: el.getAttribute('spellcheck'),
      type: el.type
    };
  });
  assert.strictEqual(confirmAttrs.autocomplete, 'off');
  assert.strictEqual(confirmAttrs.autocorrect, 'off');
  assert.strictEqual(confirmAttrs.autocapitalize, 'characters');
  assert.strictEqual(confirmAttrs.spellcheck, 'false');
  assert.strictEqual(confirmAttrs.type, 'text');
  assert.ok(confirmAttrs.name && !/email|user|login/i.test(confirmAttrs.name), confirmAttrs.name);
  assert.strictEqual(await phrase.$eval('#delete-password', function (el) {
    return el.getAttribute('autocomplete');
  }), 'current-password');
  assert.strictEqual(await phrase.$eval('#delete-account-title', function (el) { return el.textContent; }), 'Delete account');
  assert.strictEqual(await phrase.$eval('label[for="delete-password"]', function (el) { return el.textContent; }), 'Password');
  assert.strictEqual(await phrase.$eval('label[for="delete-confirm"]', function (el) { return el.textContent; }), 'Type DELETE to confirm');

  async function goBox(page) {
    return page.$eval('#delete-account-go', function (el) {
      var r = el.getBoundingClientRect();
      var s = getComputedStyle(el);
      return {
        grey: el.getAttribute('aria-disabled') === 'true',
        disabled: el.disabled,
        top: Math.round(r.top),
        label: el.textContent,
        bg: s.backgroundColor,
        color: s.color,
        opacity: s.opacity,
        w: Math.round(r.width),
        h: Math.round(r.height),
        x: r.left + r.width / 2,
        y: r.top + r.height / 2
      };
    });
  }
  async function tapGo(page) {
    var box = await goBox(page);
    await page.mouse.click(box.x, box.y);
    return box;
  }
  function deletedBody(page) {
    return page.evaluate(function () {
      try { return JSON.parse(sessionStorage.getItem('wb.deletedBody') || 'null'); } catch (e) { return null; }
    });
  }

  await phrase.type('#delete-confirm', 'DELETE');
  const emptyLook = await goBox(phrase);
  assert.strictEqual(emptyLook.grey, true);
  assert.strictEqual(emptyLook.disabled, false);
  assert.strictEqual(emptyLook.label, 'Delete my account');
  assert.strictEqual(emptyLook.bg, 'rgb(254, 202, 202)');
  assert.strictEqual(emptyLook.color, 'rgb(255, 255, 255)');
  assert.strictEqual(emptyLook.opacity, '0.45');
  assert.strictEqual(emptyLook.h, 40);
  assert.strictEqual(await phrase.$eval('#delete-account-err', function (el) { return el.classList.contains('is-on'); }), false);
  await tapGo(phrase);
  const emptyErr = await phrase.$eval('#delete-account-err', function (el) {
    var s = getComputedStyle(el);
    return { text: el.textContent, errs: el.classList.contains('errs'), on: el.classList.contains('is-on'), bg: s.backgroundColor, color: s.color };
  });
  assert.strictEqual(emptyErr.text, 'Enter your password');
  assert.strictEqual(emptyErr.errs, true);
  assert.strictEqual(emptyErr.on, true);
  assert.strictEqual(emptyErr.bg, 'rgb(254, 226, 226)');
  assert.strictEqual(emptyErr.color, 'rgb(220, 38, 38)');
  assert.strictEqual(await phrase.evaluate(function () {
    var go = document.getElementById('delete-account-go');
    var err = document.getElementById('delete-account-err');
    return !!(err && err.previousElementSibling === go);
  }), true);
  const stillEmpty = await goBox(phrase);
  assert.strictEqual(stillEmpty.grey, true);
  assert.strictEqual(stillEmpty.disabled, false);
  assert.strictEqual(stillEmpty.top, emptyLook.top);
  assert.strictEqual(stillEmpty.label, 'Delete my account');
  assert.strictEqual(stillEmpty.bg, 'rgb(254, 202, 202)');
  assert.strictEqual(stillEmpty.opacity, '0.45');
  assert.strictEqual(stillEmpty.h, emptyLook.h);
  assert.strictEqual(stillEmpty.w, emptyLook.w);
  assert.strictEqual(await deletedBody(phrase), null);
  await phrase.screenshot({ path: OUT + '/delete-account-hint.png' });

  await phrase.type('#delete-password', 'secret');
  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = '';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await phrase.type('#delete-confirm', 'DELETE ');
  await phrase.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });
  const trail = await goBox(phrase);
  assert.strictEqual(trail.label, 'Delete my account');
  assert.strictEqual(trail.bg, 'rgb(220, 38, 38)');
  assert.strictEqual(trail.color, 'rgb(255, 255, 255)');
  assert.strictEqual(trail.opacity, '1');
  assert.strictEqual(trail.h, emptyLook.h);
  assert.strictEqual(trail.w, emptyLook.w);
  assert.strictEqual(trail.top, emptyLook.top);
  assert.strictEqual(trail.grey, false);
  assert.strictEqual(trail.disabled, false);
  assert.strictEqual(await phrase.$eval('#delete-account-err', function (el) { return el.classList.contains('is-on'); }), false);

  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = 'delete';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return el.getAttribute('aria-disabled') === 'true'; }), false);

  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = '';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return el.getAttribute('aria-disabled') === 'true'; }), true);
  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.focus();
    cf.value = 'delete ';
    cf.dispatchEvent(new Event('paste', { bubbles: true }));
  });
  await phrase.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });

  await phrase.evaluate(function () {
    var pw = document.getElementById('delete-password');
    var cf = document.getElementById('delete-confirm');
    pw.value = '';
    cf.value = '';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    pw.value = 'secret';
    cf.value = 'delete';
    pw.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await phrase.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });

  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = '';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
    cf.value = 'DELETE ';
    cf.dispatchEvent(new FocusEvent('blur'));
  });
  await phrase.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });

  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = '';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
    cf.value = 'Delete';
    cf.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
  });
  await phrase.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });

  await phrase.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    cf.value = 'ada@example.com';
    cf.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return el.getAttribute('aria-disabled') === 'true'; }), true);
  await tapGo(phrase);
  assert.strictEqual(await phrase.$eval('#delete-account-err', function (el) {
    return el.textContent + ' ' + el.classList.contains('errs');
  }), 'Type DELETE to confirm true');
  assert.strictEqual(await deletedBody(phrase), null);

  await phrase.evaluate(function () {
    document.getElementById('delete-password').value = '';
    document.getElementById('delete-confirm').value = '';
    document.getElementById('delete-password').dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return el.getAttribute('aria-disabled') === 'true'; }), true);
  await phrase.evaluate(function () {
    document.getElementById('delete-password').value = 'secret';
    document.getElementById('delete-confirm').value = 'delete ';
  });
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return el.getAttribute('aria-disabled') === 'true'; }), true);
  assert.strictEqual(await phrase.$eval('#delete-account-go', function (el) { return getComputedStyle(el).backgroundColor; }), 'rgb(254, 202, 202)');
  await tapGo(phrase);
  await phrase.waitForFunction(function () { return sessionStorage.getItem('wb.deletedBody'); });
  assert.deepStrictEqual(await deletedBody(phrase), { password: 'secret', confirm: 'DELETE' });
  await phrase.close();

  async function centerOf(page, selector) {
    return page.$eval(selector, function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  }
  async function releaseOverDelete(page, fromSel) {
    var from = await centerOf(page, fromSel);
    var to = await centerOf(page, '#delete-account-go');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  }
  const slip = await open(profile('enthusiast', paid), '#/account/settings', {});
  await openSheet(slip);
  await slip.type('#delete-password', 'secret');
  await slip.type('#delete-confirm', 'DELETE');
  await slip.waitForFunction(function () { return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true'; });
  await slip.evaluate(function () { document.querySelector('#delete-account-sheet .pv-sheet-card').click(); });
  assert.strictEqual(await deletedBody(slip), null);
  await releaseOverDelete(slip, '#delete-account-cancel');
  assert.strictEqual(await deletedBody(slip), null);
  assert.ok(await slip.$('#delete-account-sheet'));
  await releaseOverDelete(slip, '#delete-confirm');
  assert.strictEqual(await deletedBody(slip), null);
  assert.ok(await slip.$('#delete-account-sheet'));
  assert.strictEqual(await slip.$eval('#delete-account-go', function (el) { return el.textContent; }), 'Delete my account');
  await slip.close();

  const firstTap = await open(profile('enthusiast', paid), '#/account/settings', {});
  await openSheet(firstTap);
  await firstTap.evaluate(function () {
    var cf = document.getElementById('delete-confirm');
    document.getElementById('delete-password').value = 'secret';
    cf.value = 'delete ';
    cf.focus();
  });
  const armed = await firstTap.$eval('#delete-account-go', function (el) {
    return {
      grey: el.getAttribute('aria-disabled') === 'true',
      disabled: el.disabled,
      pass: el.style.pointerEvents
    };
  });
  assert.strictEqual(armed.grey, true);
  assert.strictEqual(armed.disabled, false);
  assert.strictEqual(armed.pass, '');
  assert.strictEqual(await firstTap.evaluate(function () {
    return document.activeElement && document.activeElement.id;
  }), 'delete-confirm');
  await tapGo(firstTap);
  await firstTap.waitForFunction(function () { return sessionStorage.getItem('wb.deletedBody'); });
  assert.deepStrictEqual(await deletedBody(firstTap), { password: 'secret', confirm: 'DELETE' });
  await firstTap.close();

  function lineFit(page) {
    return page.$eval('#delete-account-err', function (el) {
      var range = document.createRange();
      range.selectNodeContents(el);
      return {
        text: el.textContent,
        lines: range.getClientRects().length,
        scroll: el.scrollHeight,
        client: el.clientHeight,
        clipped: el.scrollHeight > el.clientHeight
      };
    });
  }
  async function fillAndSend(page) {
    await page.type('#delete-password', 'secret');
    await page.type('#delete-confirm', 'DELETE');
    await page.waitForFunction(function () {
      return document.getElementById('delete-account-go').getAttribute('aria-disabled') !== 'true';
    });
    await page.click('#delete-account-go');
    await page.waitForFunction(function () {
      var err = document.getElementById('delete-account-err');
      return err && err.classList.contains('is-on') && err.textContent;
    });
  }
  var longMessage = 'The database function prepare_account_deletion failed because the connection to the primary pool timed out while removing hub posts, messages, and stored files for this account.';
  const longFail = await open(profile('enthusiast', paid), '#/account/settings', {
    error: { status: 500, message: longMessage }
  });
  await openSheet(longFail);
  await fillAndSend(longFail);
  const longShown = await lineFit(longFail);
  assert.strictEqual(longShown.text, "Couldn't delete. Please try again.");
  assert.strictEqual(longShown.text.indexOf(longMessage), -1);
  assert.strictEqual(longShown.lines, 1);
  assert.strictEqual(longShown.clipped, false);
  assert.ok(longShown.scroll <= longShown.client);
  await longFail.close();

  const netFail = await open(profile('enthusiast', paid), '#/account/settings', {
    error: { message: 'Failed to fetch' }
  });
  await openSheet(netFail);
  await fillAndSend(netFail);
  const netShown = await lineFit(netFail);
  assert.strictEqual(netShown.text, "Couldn't delete. Please try again.");
  assert.strictEqual(netShown.text.indexOf('Failed to fetch'), -1);
  assert.strictEqual(netShown.lines, 1);
  assert.strictEqual(netShown.clipped, false);
  assert.ok(netShown.scroll <= netShown.client);
  await netFail.close();

  const wrongPass = await open(profile('enthusiast', paid), '#/account/settings', {
    error: { status: 401, message: 'password grant rejected by the auth server with a very long upstream explanation' }
  });
  await openSheet(wrongPass);
  await fillAndSend(wrongPass);
  const passShown = await lineFit(wrongPass);
  assert.strictEqual(passShown.text, 'That password is incorrect.');
  assert.strictEqual(passShown.lines, 1);
  assert.strictEqual(passShown.clipped, false);
  await wrongPass.close();

  const adminFail = await open(profile('enthusiast', paid), '#/account/settings', {
    error: { status: 403, message: 'The admin account cannot be deleted from the edge function because the service role refused this identity.' }
  });
  await openSheet(adminFail);
  await fillAndSend(adminFail);
  const adminShown = await lineFit(adminFail);
  assert.strictEqual(adminShown.text, 'The admin account cannot be deleted.');
  assert.strictEqual(adminShown.lines, 1);
  assert.strictEqual(adminShown.clipped, false);
  await adminFail.close();

  const missing = await open(profile('enthusiast', paid), '#/account/settings', {});
  await openSheet(missing);
  await missing.evaluate(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var api = desc && desc.get ? desc.get() : window.WBAuth;
    if (api) api.deleteAccount = undefined;
  });
  await missing.type('#delete-password', 'secret');
  await missing.type('#delete-confirm', 'DELETE');
  await missing.click('#delete-account-go');
  await missing.waitForFunction(function () {
    var err = document.getElementById('delete-account-err');
    return err && err.textContent === 'Account deletion is not available yet.';
  });
  const missingShown = await lineFit(missing);
  assert.strictEqual(missingShown.text, 'Account deletion is not available yet.');
  assert.strictEqual(missingShown.lines, 1);
  assert.strictEqual(missingShown.clipped, false);
  const hintFit = await missing.evaluate(function () {
    var el = document.getElementById('delete-account-err');
    return ['Enter your password', 'Type DELETE to confirm'].map(function (text) {
      el.textContent = text;
      el.classList.add('is-on');
      var range = document.createRange();
      range.selectNodeContents(el);
      return {
        text: text,
        lines: range.getClientRects().length,
        scroll: el.scrollHeight,
        client: el.clientHeight,
        clipped: el.scrollHeight > el.clientHeight
      };
    });
  });
  assert.strictEqual(hintFit[0].text, 'Enter your password');
  assert.strictEqual(hintFit[0].lines, 1);
  assert.strictEqual(hintFit[0].clipped, false);
  assert.strictEqual(hintFit[1].text, 'Type DELETE to confirm');
  assert.strictEqual(hintFit[1].lines, 1);
  assert.strictEqual(hintFit[1].clipped, false);
  await missing.close();

  assert.deepStrictEqual(errs, []);
  await browser.close();
  console.log('DELETE ACCOUNT UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
