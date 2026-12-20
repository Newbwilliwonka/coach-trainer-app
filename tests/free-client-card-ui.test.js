// Free Client card on Choose a plan (open, wrong code, checking, success), the landing
// "Join with invite code" button, Create account checking the invite code first, and the
// Choose a plan page after backing out of checkout. No live database.
// node tests/free-client-card-ui.test.js [url]   (SHOTS=/dir saves 390px screenshots)
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const SHOTS = process.env.SHOTS || '';

(async () => {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  async function open(mode, hash, pick) {
    const p = await b.newPage();
    await require('./allow.js').blockLiveSupabase(p);
    const errs = [];
    p.on('pageerror', function (e) { errs.push(String(e)); });
    await p.setViewport({ width: 390, height: 1040, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(function (mode, pick) {
      window.__calls = { signUp: 0, checkInvite: [], redeem: [], join: 0 };
      if (pick) { try { sessionStorage.setItem('wb.plan.pick', pick); } catch (e) {} }
      var signedOut = mode === 'signed-out';
      var joined = false;
      var current;
      function patch(api) {
        if (!api || api.__stub) return api;
        api.__stub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () { return Promise.resolve(signedOut ? null : { user: { id: 'pat', email: 'pat@example.com' } }); };
        api.freshSession = function () { return api.session(); };
        api.profile = function () {
          if (signedOut) return Promise.resolve(null);
          var row = { id: 'pat', email: 'pat@example.com', membership: joined ? 'free_client' : 'none', intended_plan: joined ? null : 'enthusiast', access_approved: false, display_name: 'Pat Lee', profileReady: true, approval_removed: true, full_access: joined, can_join_free_client: window.__linked === true && !joined };
          if (mode === 'paid') { row.membership = 'enthusiast'; row.billing_status = 'active'; row.intended_plan = null; row.full_access = true; }
          return Promise.resolve(row);
        };
        api.accessMode = function () { return Promise.resolve({ approval_removed: true, full_access: joined }); };
        api.redeemInvite = function (code) {
          window.__calls.redeem.push(code);
          var wait = window.__hold ? new Promise(function (res) { window.__release = res; }) : Promise.resolve();
          return wait.then(function () {
            if (code === 'K7QP29XZ') { window.__linked = true; return { message: 'You are connected as a Free Client.', membership: 'none' }; }
            var err = window.WBInvites.redeemResponseError({ error: { message: 'That invite could not be used.', hint: 'invite_invalid', code: 'P0001' }, status: 400 });
            throw err;
          });
        };
        api.joinAsFreeClient = function () { window.__calls.join++; joined = true; return Promise.resolve({ membership: 'free_client' }); };
        api.checkInvite = function (code) {
          window.__calls.checkInvite.push(code);
          return Promise.resolve(code === 'K7QP29XZ' ? 'ok' : (code === 'USED2222' ? 'used' : 'notFound'));
        };
        api.signUp = function () { window.__calls.signUp++; return Promise.resolve({ needsConfirmation: true }); };
        api.roster = function () { return Promise.resolve({ role: null, cap: 0, clientCount: 0, canCreate: false, clients: [], invites: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve({}); };
        api.accountPush = function () { return Promise.resolve({}); };
        api.avatarUrl = function () { return Promise.resolve(''); };
        api.startCheckout = function (plan) { window.__checkoutPlan = plan; return new Promise(function () {}); };
        return api;
      }
      Object.defineProperty(window, 'WBAuth', { configurable: true, enumerable: true, get: function () { return current; }, set: function (v) { current = patch(v); } });
    }, mode, pick || '');
    await p.goto(URL + hash, { waitUntil: 'networkidle0' });
    return { p: p, errs: errs };
  }
  async function shot(p, name) {
    if (!SHOTS) return;
    await p.evaluate(function () { window.scrollTo(0, 0); });
    await p.screenshot({ path: SHOTS + '/' + name + '.png' });
  }
  async function top(p) { await p.evaluate(function () { window.scrollTo(0, 0); }); }

  // --- Choose a plan: the card is back, first, with its own button.
  let r = await open('limited', '#/subscriptions', 'enthusiast');
  await r.p.waitForSelector('#fc1-open');
  const before = await r.p.evaluate(function () {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.sales .card.plan'));
    var btn = document.getElementById('fc1-open');
    var cs = getComputedStyle(btn), box = btn.getBoundingClientRect();
    return {
      first: cards[0] && cards[0].querySelector('h3').textContent,
      second: cards[1] && cards[1].querySelector('h3').textContent,
      text: cards[0].innerText,
      h: Math.round(box.height), radius: cs.borderTopLeftRadius, bg: cs.backgroundColor,
      boxOpen: !!document.getElementById('fc1-box'),
      prompt: !!document.getElementById('enthusiast-prompt'),
      pickNote: !!document.getElementById('plan-pick'),
      subscribe: document.querySelectorAll('button[data-plan]').length
    };
  });
  assert.strictEqual(before.first, 'Free Client');
  assert.strictEqual(before.second, 'Enthusiast');
  assert.strictEqual(before.text.indexOf("Free with your trainer's invite code."), -1);
  assert.strictEqual(before.h, 40);
  assert.strictEqual(before.radius, '4px');
  assert.strictEqual(before.boxOpen, false);
  assert.strictEqual(before.prompt, false, 'the pay-or-join note card is gone');
  assert.ok(before.subscribe >= 1, 'paid plans still have Subscribe');
  await shot(r.p, 'pr207-fc-1-before-390');
  await r.p.click('#fc1-open');
  await r.p.waitForSelector('#fc1-code');
  const open1 = await r.p.evaluate(function () {
    var input = document.getElementById('fc1-code'), join = document.getElementById('fc1-join'), cancel = document.getElementById('fc1-cancel');
    var ib = input.getBoundingClientRect(), jb = join.getBoundingClientRect(), cb = cancel.getBoundingClientRect(), cs = getComputedStyle(cancel);
    return {
      iw: Math.round(ib.width), ih: Math.round(ib.height), join: join.textContent, jh: Math.round(jb.height),
      cancelW: Math.round(cb.width), cancelH: Math.round(cb.height), cancelBg: cs.backgroundColor, cancelColor: cs.color, cancelRadius: cs.borderTopLeftRadius,
      gap: Math.round(cb.top - ib.bottom), cancelLeft: Math.round(cb.left - ib.left),
      label: document.querySelector('.fc1-box label').textContent, openBtn: !!document.getElementById('fc1-open')
    };
  });
  assert.strictEqual(open1.iw, 140);
  assert.strictEqual(open1.ih, 44);
  assert.strictEqual(open1.join, 'Join as a Free Client');
  assert.strictEqual(open1.cancelH, 40);
  assert.ok(open1.cancelW >= 80 && open1.cancelW <= 84, 'cancel width ' + open1.cancelW);
  assert.strictEqual(open1.cancelBg, 'rgb(229, 231, 235)');
  assert.strictEqual(open1.cancelColor, 'rgb(17, 24, 39)');
  assert.strictEqual(open1.cancelRadius, '4px');
  assert.strictEqual(open1.gap, 12, 'Cancel sits 12px under the field row');
  assert.strictEqual(open1.cancelLeft, 0, 'Cancel is left aligned with the field');
  assert.strictEqual(open1.openBtn, false);
  await r.p.type('#fc1-code', 'zzzz 2222');
  await shot(r.p, 'pr207-fc-2-open-390');
  // Cancel closes the box and keeps nothing.
  await r.p.click('#fc1-cancel');
  await r.p.waitForSelector('#fc1-open');
  assert.strictEqual(await r.p.$('#fc1-box'), null);
  await r.p.click('#fc1-open');
  await r.p.waitForSelector('#fc1-code');
  // Wrong code.
  await r.p.type('#fc1-code', 'ZZZZ2222');
  await r.p.click('#fc1-join');
  await r.p.waitForSelector('#fc1-err');
  const wrong = await r.p.evaluate(function () {
    var err = document.getElementById('fc1-err'), cancel = document.getElementById('fc1-cancel');
    return { text: err.textContent, gap: Math.round(cancel.getBoundingClientRect().top - err.getBoundingClientRect().bottom), input: document.getElementById('fc1-code').value, ro: document.getElementById('fc1-code').readOnly, joinOff: document.getElementById('fc1-join').disabled };
  });
  assert.ok(/Error:/.test(wrong.text) && /That invite code was not found\./.test(wrong.text) && /Check the code from your trainer and try again\./.test(wrong.text), wrong.text);
  assert.strictEqual(wrong.gap, 12, 'Cancel sits 12px under the error');
  assert.strictEqual(wrong.input, 'ZZZZ-2222');
  assert.strictEqual(wrong.ro, false);
  assert.strictEqual(wrong.joinOff, false);
  assert.strictEqual(await r.p.evaluate(function () { return window.__calls.join; }), 0, 'a wrong code never makes a Free Client');
  await shot(r.p, 'pr207-fc-3-wrong-code-390');
  // Good code, held mid-check.
  await r.p.evaluate(function () { window.__hold = true; var i = document.getElementById('fc1-code'); i.value = ''; });
  await r.p.type('#fc1-code', 'K7QP-29XZ');
  await r.p.click('#fc1-join');
  await r.p.waitForFunction(function () { return window.__release; });
  const checking = await r.p.evaluate(function () {
    return { join: document.getElementById('fc1-join').textContent, off: document.getElementById('fc1-join').disabled, ro: document.getElementById('fc1-code').readOnly, err: !!document.getElementById('fc1-err'), calls: window.__calls.redeem.slice() };
  });
  assert.strictEqual(checking.join, 'Checking…');
  assert.strictEqual(checking.off, true);
  assert.strictEqual(checking.ro, true);
  assert.strictEqual(checking.err, false);
  assert.strictEqual(checking.calls[checking.calls.length - 1], 'K7QP29XZ');
  await shot(r.p, 'pr207-fc-4-checking-390');
  await r.p.evaluate(function () { window.__hold = false; window.__release(); });
  await r.p.waitForSelector('#fc1-ok');
  const ok = await r.p.evaluate(function () { return { text: document.getElementById('fc1-ok').textContent, join: window.__calls.join, cancel: !!document.getElementById('fc1-cancel') }; });
  assert.ok(/Invite code accepted\. You're in as a Free Client\./.test(ok.text), ok.text);
  assert.strictEqual(ok.join, 1, 'the invite link then makes them a Free Client once');
  assert.strictEqual(ok.cancel, false);
  await shot(r.p, 'pr207-fc-5-success-390');
  await r.p.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  assert.deepStrictEqual(r.errs, []);
  await r.p.close();

  // --- The Subscribe buttons ignore the card, and a paid member still sees it first.
  r = await open('paid', '#/subscriptions');
  await r.p.waitForSelector('#fc1-open');
  assert.strictEqual(await r.p.$eval('.sales .card.plan h3', function (el) { return el.textContent; }), 'Free Client');
  await r.p.close();

  // --- After backing out of Enthusiast checkout: Choose a plan, no pick note, no sign-in or sign-up.
  r = await open('limited', '#/subscriptions?checkout=cancel', 'enthusiast');
  await r.p.waitForSelector('#fc1-open');
  const back = await r.p.evaluate(function () {
    return {
      hash: location.hash,
      pickNote: !!document.getElementById('plan-pick'),
      pickStored: sessionStorage.getItem('wb.plan.pick'),
      prompt: !!document.getElementById('enthusiast-prompt'),
      notice: (document.getElementById('checkout-note') || {}).textContent || '',
      gate: !!document.querySelector('.gate'),
      first: document.querySelector('.sales .card.plan h3').textContent,
      subscribe: document.querySelectorAll('button[data-plan]').length
    };
  });
  assert.ok(back.hash.indexOf('#/subscriptions') === 0, back.hash);
  assert.strictEqual(back.pickNote, false);
  assert.strictEqual(back.pickStored, null);
  assert.strictEqual(back.prompt, false);
  assert.strictEqual(back.gate, false, 'not sent back to sign-up or sign-in');
  assert.strictEqual(back.first, 'Free Client');
  assert.ok(back.subscribe >= 1);
  await shot(r.p, 'pr207-back-from-checkout-390');
  await r.p.close();

  // --- Landing: the card's button opens Create account.
  r = await open('signed-out', '#');
  await r.p.waitForSelector('[data-landing-join]');
  const land = await r.p.evaluate(function () {
    var btn = document.querySelector('[data-landing-join]'), cs = getComputedStyle(btn), card = btn.closest('.card.plan');
    return { text: btn.textContent, h: Math.round(btn.getBoundingClientRect().height), radius: cs.borderTopLeftRadius, w: Math.round(btn.getBoundingClientRect().width), name: card.querySelector('h3').textContent, line: card.innerText.indexOf("Free with your trainer's invite code.") };
  });
  assert.strictEqual(land.text, 'Join with invite code');
  assert.strictEqual(land.name, 'Free Client');
  assert.strictEqual(land.h, 40);
  assert.strictEqual(land.radius, '4px');
  assert.ok(land.w < 250, 'not full width: ' + land.w);
  assert.strictEqual(land.line, -1);
  await r.p.evaluate(function () { var c = document.querySelector('[data-landing-join]').closest('.card.plan'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 90); });
  await new Promise(function (res) { setTimeout(res, 300); });
  if (SHOTS) await r.p.screenshot({ path: SHOTS + '/pr207-landing-free-client-390.png' });
  await r.p.click('[data-landing-join]');
  await r.p.waitForFunction(function () { return location.hash === '#/join' && document.getElementById('invite-code'); });
  assert.strictEqual(await r.p.$('#plan-pick'), null, 'no plan was picked');
  assert.strictEqual(await r.p.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); }), null);
  await r.p.close();

  // --- Create account checks the code first.
  r = await open('signed-out', '#/join');
  await r.p.waitForSelector('#invite-code');
  async function fill(code) {
    await r.p.evaluate(function () { ['acct-email', 'acct-pass', 'confirm-pass', 'invite-code'].forEach(function (id) { document.getElementById(id).value = ''; }); });
    await r.p.type('#acct-email', 'new@example.com');
    await r.p.type('#acct-pass', 'a-long-password-1');
    await r.p.type('#confirm-pass', 'a-long-password-1');
    if (code) await r.p.type('#invite-code', code);
  }
  await fill('ZZZZ2222');
  await r.p.click('[data-auth="up"]');
  await r.p.waitForFunction(function () { var e = document.getElementById('auth-error'); return e && /not found/.test(e.textContent); });
  let calls = await r.p.evaluate(function () { return { signUp: window.__calls.signUp, checks: window.__calls.checkInvite.slice(), err: document.getElementById('auth-error').textContent, email: document.getElementById('acct-email').value, code: document.getElementById('invite-code').value, off: document.querySelector('[data-auth="up"]').disabled }; });
  assert.strictEqual(calls.signUp, 0, 'no account was created');
  assert.deepStrictEqual(calls.checks, ['ZZZZ2222']);
  assert.strictEqual(calls.err, 'That invite code was not found.');
  assert.strictEqual(calls.email, 'new@example.com');
  assert.strictEqual(calls.off, false);
  await shot(r.p, 'pr207-create-account-not-found-390');
  // A code that is not even the right shape never reaches the server.
  await fill('ABC');
  await r.p.click('[data-auth="up"]');
  await r.p.waitForFunction(function () { var e = document.getElementById('auth-error'); return e && /not found/.test(e.textContent); });
  calls = await r.p.evaluate(function () { return { signUp: window.__calls.signUp, checks: window.__calls.checkInvite.length }; });
  assert.strictEqual(calls.signUp, 0);
  assert.strictEqual(calls.checks, 1);
  // A used code says so.
  await fill('USED2222');
  await r.p.click('[data-auth="up"]');
  await r.p.waitForFunction(function () { var e = document.getElementById('auth-error'); return e && /already been used/.test(e.textContent); });
  assert.strictEqual(await r.p.evaluate(function () { return window.__calls.signUp; }), 0);
  // A good code creates the account; no code at all still works.
  await fill('K7QP-29XZ');
  await r.p.click('[data-auth="up"]');
  await r.p.waitForFunction(function () { return window.__calls.signUp === 1; });
  await r.p.close();
  r = await open('signed-out', '#/join');
  await r.p.waitForSelector('#invite-code');
  await r.p.type('#acct-email', 'new@example.com');
  await r.p.type('#acct-pass', 'a-long-password-1');
  await r.p.type('#confirm-pass', 'a-long-password-1');
  await r.p.click('[data-auth="up"]');
  await r.p.waitForFunction(function () { return window.__calls.signUp === 1; });
  assert.deepStrictEqual(await r.p.evaluate(function () { return window.__calls.checkInvite; }), []);
  assert.deepStrictEqual(r.errs, []);
  await r.p.close();

  await b.close();
  console.log('free client card ui ok');
})().catch(function (e) { console.error(e); process.exit(1); });
