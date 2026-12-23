// 2-week trial sign-up must survive email confirmation on a fresh tab.
// node tests/trial-signup-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const authSrc = fs.readFileSync(path.join(__dirname, '../auth.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');

assert.ok(authSrc.indexOf("emailRedirectTo: REDIRECT + '?type=signup'") !== -1, 'non-trial confirm link keeps type=signup');
assert.ok(authSrc.indexOf("options.emailRedirectTo += '&trial=1'") !== -1, 'trial confirm link keeps trial=1');
assert.ok(authSrc.indexOf('trial_offer: true') !== -1, 'trial sign-up stores trial_offer');
assert.ok(authSrc.indexOf('invite_code: code') !== -1, 'non-trial sign-up still stores invite_code');
assert.ok(authSrc.indexOf('forgetTrialOffer') !== -1, 'trial offer can be cleared');
assert.ok(appSrc.indexOf("localStorage.setItem(key, value)") !== -1, 'trial flags also persist in localStorage');
assert.ok(appSrc.indexOf("trial: true, trialPlan: trialPlanPick()") !== -1, 'trial create-account passes trial context');
assert.ok(authSrc.indexOf("{ plan: planId, trial: true }") !== -1, 'trial checkout still sends trial: true');
assert.ok(appSrc.indexOf('function rememberTrialPick(id) {\n    if (id !== \'trainer\' && id !== \'master_trainer\') return;\n    trialStoreSet(TRIAL_PICK_KEY, id);') !== -1, 'trial picks stay off wb.plan.pick');
assert.ok(appSrc.indexOf('function clearAccountSessionFlags()') !== -1, 'sign-out clears trial session flags');
assert.ok(appSrc.indexOf('TRIAL_RETURN_MS = 45000') !== -1, 'trial return expires after a bounded window');
assert.ok(appSrc.indexOf('if (!designated(profile) && !ownAccountPage()) return go(\'#/account\');') !== -1, 'only undesignated members are held on account during trial activation');
assert.ok(appSrc.indexOf('wb.trial.return.abandoned') !== -1, 'abandoned trial returns suppress the picker');
assert.ok(appSrc.indexOf('if (!authSessionReady) return false;') !== -1, 'wbout does not drop trial return before the session check finishes');
assert.ok(appSrc.indexOf('function stripSignOutQuery()') !== -1, 'wbout is stripped from the URL once handled');
assert.ok(appSrc.indexOf('if (opts && opts.clearTrialOffer)') !== -1, 'only the current user expiry or timeout clears trial_offer');
assert.ok(appSrc.indexOf('if (!uid && (!authSessionReady || signedInNow))') !== -1, 'expired trial return waits for the session check');
assert.ok(appSrc.indexOf('if (trialReturnExpired(readTrialReturn())) return false;') !== -1, 'expired trial return is not treated as activating');

function noneProfile(extra) {
  return Object.assign({
    id: 'payer',
    email: 'ada@example.com',
    membership: 'none',
    intended_plan: null,
    access_approved: true,
    display_name: 'Ada Coach',
    billing_status: null,
    stripe_customer_id: null,
    complimentary: false
  }, extra || {});
}

function trialSession(extraUser) {
  return {
    user: Object.assign({
      id: 'payer',
      email: 'ada@example.com',
      user_metadata: { trial_offer: true, trial_plan: 'trainer' }
    }, extraUser || {})
  };
}

(async () => {
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const errs = [];

  async function open(opts) {
    const page = await browser.newPage();
    page.on('pageerror', function (e) { errs.push(String(e)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    if (opts.keepStorage) {
      await page.evaluateOnNewDocument(function (saved) {
        try {
          sessionStorage.clear();
          Object.keys(saved || {}).forEach(function (key) { localStorage.setItem(key, saved[key]); });
        } catch (e) {}
      }, opts.keepStorage);
    } else if (opts.clearStorage) {
      await page.evaluateOnNewDocument(function () {
        try {
          sessionStorage.clear();
          localStorage.removeItem('wb.trial.flow');
          localStorage.removeItem('wb.trial.pick');
          localStorage.removeItem('wb.trial.return.abandoned');
          sessionStorage.removeItem('wb.trial.return');
          sessionStorage.removeItem('wb.trial.return.abandoned');
          sessionStorage.removeItem('wb.plan.pick');
        } catch (e) {}
      });
    }
    await stubAuth(page, {
      session: opts.session === undefined ? (opts.signedOut ? null : trialSession()) : opts.session,
      profile: opts.signedOut ? null : (opts.profile || noneProfile())
    });
    await page.goto(opts.url || URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(function () {
      if (!window.WBAuth) return;
      window.WBAuth.myConnection = function () { return Promise.resolve(null); };
      window.WBAuth.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      window.WBAuth.clientInfo = function () { return Promise.resolve(null); };
      window.WBAuth.betaPricing = function () { return Promise.resolve(true); };
      window.WBAuth.forgetTrialOffer = function () { return Promise.resolve(false); };
    });
    return page;
  }

  function pickerState() {
    var picker = document.querySelector('#trial-picker');
    var text = document.body.innerText;
    return {
      picker: !!picker,
      title: document.getElementById('title').textContent,
      lede: picker && picker.querySelector('.lede') ? picker.querySelector('.lede').textContent : '',
      names: Array.prototype.map.call(document.querySelectorAll('#trial-picker article.plan h3'), function (el) { return el.textContent; }),
      buttons: Array.prototype.map.call(document.querySelectorAll('#trial-picker [data-trial-plan]'), function (el) {
        return el.getAttribute('data-trial-plan') + ':' + el.textContent;
      }),
      invite: !!document.getElementById('invite-code'),
      subscribe: !!document.querySelector('[data-plan]'),
      text: text,
      hash: location.hash,
      search: location.search
    };
  }

  function assertTrialPicker(view, label) {
    assert.strictEqual(view.picker, true, label + ' shows the trial picker');
    assert.strictEqual(view.title, '2-week free trial', label + ' header');
    assert.ok(view.lede.indexOf('$0 today') !== -1, label + ' $0 today');
    assert.ok(view.lede.indexOf('Nothing charged today — cancel anytime before your 2-week trial ends') !== -1, label + ' cancel copy');
    assert.deepStrictEqual(view.names, ['Trainer', 'Master Trainer'], label + ' plans');
    assert.deepStrictEqual(view.buttons, ['trainer:Start 2-week free trial', 'master_trainer:Start 2-week free trial'], label + ' buttons');
    assert.strictEqual(view.invite, false, label + ' no invite field');
    assert.strictEqual(view.subscribe, false, label + ' no Subscribe buttons');
    assert.strictEqual(view.text.indexOf('Free Client'), -1, label + ' no Free Client');
    assert.strictEqual(view.text.indexOf('Change subscription'), -1, label + ' no Change subscription');
    assert.strictEqual(view.text.indexOf('Manage subscription'), -1, label + ' no Manage subscription');
    assert.strictEqual(view.text.indexOf('Subscribe'), -1, label + ' no Subscribe');
  }

  const join = await open({ signedOut: true, url: URL + '?trial=1#/join' });
  await join.waitForSelector('[data-auth="up"]');
  const joinView = await join.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(joinView.heading, 'Create your account');
  assert.ok(joinView.lede.indexOf('2-week free trial') !== -1);
  assert.ok(joinView.lede.indexOf('$0 today') !== -1);
  assert.strictEqual(joinView.invite, false);
  assert.strictEqual(joinView.title, '2-week free trial');
  await join.evaluate(function () {
    window.__signUp = null;
    window.WBAuth.signUp = function () {
      window.__signUp = Array.prototype.slice.call(arguments);
      return Promise.resolve({ needsConfirmation: true });
    };
  });
  await join.type('#acct-email', 'ada@example.com');
  await join.type('#acct-pass', 'correct horse battery');
  await join.type('#confirm-pass', 'correct horse battery');
  await join.click('[data-auth="up"]');
  await join.waitForFunction(function () {
    return location.hash === '#/signin' && document.body.innerText.indexOf('Check your email to confirm the account') !== -1;
  });
  const signUpArgs = await join.evaluate(function () { return window.__signUp; });
  assert.strictEqual(signUpArgs[0], 'ada@example.com');
  assert.strictEqual(signUpArgs[3], '');
  assert.deepStrictEqual(signUpArgs[4], { trial: true, trialPlan: '' });
  const stored = await join.evaluate(function () {
    return {
      sessionFlow: sessionStorage.getItem('wb.trial.flow'),
      localFlow: localStorage.getItem('wb.trial.flow')
    };
  });
  assert.strictEqual(stored.sessionFlow, '1');
  assert.strictEqual(stored.localFlow, '1');
  await join.close();

  const signin = await open({ signedOut: true, url: URL + '?trial=1#/signin' });
  await signin.waitForSelector('[data-auth="in"]');
  const signinView = await signin.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(signinView.heading, 'Sign in');
  assert.ok(signinView.lede.indexOf('2-week free trial') !== -1);
  assert.ok(signinView.lede.indexOf('$0 today') !== -1);
  assert.strictEqual(signinView.invite, false);
  assert.strictEqual(signinView.title, '2-week free trial');
  await signin.close();

  // Fresh tab: confirmation link keeps trial=1, sessionStorage is empty, localStorage is empty.
  const confirm = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '?type=signup&trial=1&code=confirm-code'
  });
  await confirm.waitForSelector('#trial-picker');
  assertTrialPicker(await confirm.evaluate(pickerState), 'confirm link');
  await confirm.evaluate(function () {
    window.__trialCheckout = [];
    window.__paidCheckout = [];
    window.WBAuth.startTrialCheckout = function (plan) {
      window.__trialCheckout.push(plan);
      return new Promise(function () {});
    };
    window.WBAuth.startCheckout = function (plan) {
      window.__paidCheckout.push(plan);
      return new Promise(function () {});
    };
  });
  await confirm.click('[data-trial-plan=trainer]');
  await confirm.waitForFunction(function () { return window.__trialCheckout[0] === 'trainer'; });
  assert.deepStrictEqual(await confirm.evaluate(function () { return window.__paidCheckout; }), []);
  await confirm.close();

  // Fresh tab after confirmation that only asks the person to sign in.
  const confirmSignin = await open({
    clearStorage: true,
    signedOut: true,
    url: URL + '?type=signup&trial=1&code=confirm-code'
  });
  await confirmSignin.waitForSelector('[data-auth="in"]');
  const confirmSigninView = await confirmSignin.evaluate(function () {
    return {
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      search: location.search
    };
  });
  assert.ok(confirmSigninView.search.indexOf('trial=1') !== -1);
  assert.ok(confirmSigninView.lede.indexOf('$0 today') !== -1);
  assert.strictEqual(confirmSigninView.invite, false);
  await confirmSignin.evaluate(function () {
    window.WBAuth.signIn = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com', user_metadata: { trial_offer: true } } });
    };
    window.WBAuth.session = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com', user_metadata: { trial_offer: true } } });
    };
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null,
        access_approved: true, display_name: 'Ada Coach', billing_status: null
      });
    };
  });
  await confirmSignin.type('#acct-email', 'ada@example.com');
  await confirmSignin.type('#acct-pass', 'correct horse battery');
  await confirmSignin.click('[data-auth="in"]');
  await confirmSignin.waitForSelector('#trial-picker');
  assertTrialPicker(await confirmSignin.evaluate(pickerState), 'confirm then sign in');
  await confirmSignin.close();

  // Other device: no URL flag, no stored flags, only user_metadata.trial_offer.
  const otherDevice = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account'
  });
  await otherDevice.waitForSelector('#trial-picker');
  assertTrialPicker(await otherDevice.evaluate(pickerState), 'other device metadata');
  await otherDevice.close();

  // A leftover localStorage trial flag must not turn later regular visits into the trial flow.
  const stale = await open({ signedOut: true, url: URL + '?trial=1' });
  await stale.waitForSelector('#trial-picker');
  assert.strictEqual(await stale.evaluate(function () { return localStorage.getItem('wb.trial.flow'); }), '1');
  await stale.goto(URL + '#/join', { waitUntil: 'domcontentloaded' });
  await stale.waitForSelector('#invite-code');
  const staleJoin = await stale.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent,
      flow: localStorage.getItem('wb.trial.flow'),
      pick: localStorage.getItem('wb.trial.pick'),
      sessionFlow: sessionStorage.getItem('wb.trial.flow')
    };
  });
  assert.strictEqual(staleJoin.heading, 'Create your account');
  assert.strictEqual(staleJoin.lede, 'Built for trainers and the people they coach.');
  assert.strictEqual(staleJoin.invite, true);
  assert.strictEqual(staleJoin.title, 'Create account');
  assert.strictEqual(staleJoin.flow, null);
  assert.strictEqual(staleJoin.pick, null);
  assert.strictEqual(staleJoin.sessionFlow, null);
  await stale.goto(URL + '#/signin', { waitUntil: 'domcontentloaded' });
  await stale.waitForSelector('[data-auth="in"]');
  const staleSignin = await stale.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(staleSignin.heading, 'Sign in');
  assert.strictEqual(staleSignin.lede, 'Built for trainers and the people they coach.');
  assert.strictEqual(staleSignin.invite, false);
  assert.strictEqual(staleSignin.title, 'Sign in');
  await stale.close();

  // Signed-in trial picker: opening the account menu must not show Change subscription.
  const menu = await open({
    session: { user: { id: 'payer', email: 'ada@example.com' } },
    profile: noneProfile(),
    url: URL + '?trial=1'
  });
  await menu.waitForSelector('#trial-picker');
  await menu.waitForSelector('#account-me');
  await menu.click('#account-me');
  await menu.waitForFunction(function () {
    var accountMenu = document.getElementById('account-menu');
    return accountMenu && !accountMenu.hidden;
  });
  const menuView = await menu.evaluate(function () {
    var btn = document.querySelector('#account-menu [data-menu="upgrade"]');
    var rects = btn.getClientRects();
    return {
      hidden: btn.hidden,
      display: getComputedStyle(btn).display,
      visible: !!(btn.offsetWidth || btn.offsetHeight || rects.length),
      menuText: document.getElementById('account-menu').innerText
    };
  });
  assert.strictEqual(menuView.hidden, true);
  assert.strictEqual(menuView.display, 'none');
  assert.strictEqual(menuView.visible, false);
  assert.strictEqual(menuView.menuText.indexOf('Change subscription'), -1);
  await menu.close();

  // Returning member with leftover trial metadata is not trapped on the picker.
  const settled = await open({
    session: trialSession(),
    profile: noneProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_t', trial_ends_at: '2027-01-04T12:00:00.000Z' }),
    url: URL + '#/account'
  });
  await settled.waitForSelector('#account-card');
  assert.strictEqual(await settled.$('#trial-picker'), null);
  await settled.close();

  // Regular non-trial create account, sign in, and Change subscription stay the same.
  const regularJoin = await open({ signedOut: true, url: URL + '#/join' });
  await regularJoin.waitForSelector('#invite-code');
  const regularJoinView = await regularJoin.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.lede').textContent,
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(regularJoinView.heading, 'Create your account');
  assert.strictEqual(regularJoinView.lede, 'Built for trainers and the people they coach.');
  assert.strictEqual(regularJoinView.invite, true);
  assert.strictEqual(regularJoinView.title, 'Create account');
  await regularJoin.evaluate(function () {
    window.__signUp = null;
    window.WBAuth.signUp = function () {
      window.__signUp = Array.prototype.slice.call(arguments);
      return Promise.resolve({ needsConfirmation: true });
    };
  });
  await regularJoin.type('#acct-email', 'ada@example.com');
  await regularJoin.type('#acct-pass', 'correct horse battery');
  await regularJoin.type('#confirm-pass', 'correct horse battery');
  await regularJoin.click('[data-auth="up"]');
  await regularJoin.waitForFunction(function () {
    return location.hash === '#/signin' && document.body.innerText.indexOf('Check your email to confirm the account') !== -1;
  });
  assert.deepStrictEqual(await regularJoin.evaluate(function () { return window.__signUp; }), ['ada@example.com', 'correct horse battery', '', '']);
  await regularJoin.close();

  const regularSignin = await open({ signedOut: true, url: URL + '#/signin' });
  await regularSignin.waitForSelector('[data-auth="in"]');
  assert.strictEqual(await regularSignin.$eval('.lede', function (el) { return el.textContent; }), 'Built for trainers and the people they coach.');
  assert.strictEqual(await regularSignin.$('#invite-code'), null);
  await regularSignin.close();

  const paid = await open({
    session: { user: { id: 'payer', email: 'ada@example.com' } },
    profile: noneProfile(),
    url: URL + '#/subscriptions'
  });
  await paid.waitForSelector('[data-plan=enthusiast]');
  const paidView = await paid.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      names: Array.prototype.map.call(document.querySelectorAll('#app article.plan h3'), function (el) { return el.textContent; }),
      buttons: Array.prototype.map.call(document.querySelectorAll('[data-plan]'), function (el) { return el.textContent; }),
      trialBtn: !!document.querySelector('[data-trial-plan]')
    };
  });
  assert.strictEqual(paidView.title, 'Change subscription');
  assert.deepStrictEqual(paidView.names, ['Free Client', 'Enthusiast', 'Trainer', 'Master Trainer']);
  assert.deepStrictEqual(paidView.buttons, ['Subscribe', 'Subscribe', 'Subscribe']);
  assert.strictEqual(paidView.trialBtn, false);
  await paid.close();

  // A trial plan query must not become a paid checkout pick after a regular sign-in in the same tab.
  const trialThenPaid = await open({ signedOut: true, clearStorage: true, url: URL + '?trial=1&plan=trainer' });
  await trialThenPaid.waitForSelector('#trial-picker');
  await trialThenPaid.goto(URL + '?trial=1&plan=trainer#/signin', { waitUntil: 'domcontentloaded' });
  await trialThenPaid.waitForSelector('[data-auth="in"]');
  assert.strictEqual(await trialThenPaid.evaluate(function () { return sessionStorage.getItem('wb.trial.pick'); }), 'trainer');
  assert.strictEqual(await trialThenPaid.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); }), null);
  await trialThenPaid.goto(URL + '#/signin', { waitUntil: 'domcontentloaded' });
  await trialThenPaid.waitForSelector('[data-auth="in"]');
  assert.strictEqual(await trialThenPaid.$eval('.lede', function (el) { return el.textContent; }), 'Built for trainers and the people they coach.');
  assert.strictEqual(await trialThenPaid.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); }), null);
  await trialThenPaid.evaluate(function () {
    window.__paidCheckout = [];
    window.__trialCheckout = [];
    window.WBAuth.signIn = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } });
    };
    window.WBAuth.session = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } });
    };
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null,
        access_approved: true, display_name: 'Ada Coach', billing_status: null
      });
    };
    window.WBAuth.startCheckout = function (plan) {
      window.__paidCheckout.push(plan);
      return new Promise(function () {});
    };
    window.WBAuth.startTrialCheckout = function (plan) {
      window.__trialCheckout.push(plan);
      return new Promise(function () {});
    };
  });
  await trialThenPaid.type('#acct-email', 'ada@example.com');
  await trialThenPaid.type('#acct-pass', 'correct horse battery');
  await trialThenPaid.click('[data-auth="in"]');
  await trialThenPaid.waitForFunction(function () {
    return location.hash.indexOf('#/account') === 0 || location.hash.indexOf('#/subscriptions') === 0;
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  const trialThenPaidView = await trialThenPaid.evaluate(function () {
    return {
      hash: location.hash,
      search: location.search,
      picker: !!document.querySelector('#trial-picker'),
      paid: window.__paidCheckout.slice(),
      trial: window.__trialCheckout.slice(),
      planPick: sessionStorage.getItem('wb.plan.pick'),
      trialPick: sessionStorage.getItem('wb.trial.pick')
    };
  });
  assert.deepStrictEqual(trialThenPaidView.paid, []);
  assert.deepStrictEqual(trialThenPaidView.trial, []);
  assert.strictEqual(trialThenPaidView.picker, false);
  assert.strictEqual(trialThenPaidView.planPick, null);
  assert.strictEqual(trialThenPaidView.trialPick, null);
  await trialThenPaid.close();

  // Genuine non-trial plan queries still persist as a paid pick.
  const paidPick = await open({ signedOut: true, clearStorage: true, url: URL + '#/join?plan=trainer' });
  await paidPick.waitForSelector('#invite-code');
  assert.strictEqual(await paidPick.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); }), 'trainer');
  await paidPick.close();

  // Checkout return stays on trial activation after leaving the success URL.
  const activating = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await activating.waitForSelector('#checkout-note');
  assert.strictEqual(await activating.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  assert.strictEqual(await activating.$('#trial-picker'), null);
  await activating.evaluate(function () { location.hash = '#/account'; });
  await activating.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker');
  });
  assert.strictEqual(await activating.evaluate(function () { return location.hash; }), '#/account');
  await activating.evaluate(function () { location.hash = '#/subscriptions'; });
  await activating.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return location.hash === '#/account' && note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker');
  });
  await activating.waitForSelector('#account-me');
  await activating.click('#account-me');
  await activating.waitForFunction(function () {
    var accountMenu = document.getElementById('account-menu');
    return accountMenu && !accountMenu.hidden;
  });
  const activatingMenu = await activating.evaluate(function () {
    var btn = document.querySelector('#account-menu [data-menu="upgrade"]');
    return {
      hidden: btn.hidden,
      display: getComputedStyle(btn).display,
      menuText: document.getElementById('account-menu').innerText
    };
  });
  assert.strictEqual(activatingMenu.hidden, true);
  assert.strictEqual(activatingMenu.display, 'none');
  assert.strictEqual(activatingMenu.menuText.indexOf('Change subscription'), -1);
  await activating.click('#account-menu [data-menu="account"]');
  await activating.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return location.hash === '#/account' && note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker');
  });
  await activating.close();

  // Signing out while trial activation is pending must not trap the next account.
  const signOutHold = await browser.newPage();
  signOutHold.on('pageerror', function (e) { errs.push(String(e)); });
  await signOutHold.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await signOutHold.evaluateOnNewDocument(function () {
    try {
      localStorage.removeItem('wb.trial.flow');
      localStorage.removeItem('wb.trial.pick');
    } catch (e0) {}
    function current() {
      var signedOut = false;
      var who = 'payer';
      try { signedOut = sessionStorage.getItem('wb.testSignedOut') === '1'; } catch (e) {}
      try { who = sessionStorage.getItem('wb.testWho') || 'payer'; } catch (e2) {}
      if (signedOut) return { session: null, profile: null };
      var email = who + '@example.com';
      return {
        session: {
          user: {
            id: who,
            email: email,
            user_metadata: who === 'payer' ? { trial_offer: true, trial_plan: 'trainer' } : {}
          }
        },
        profile: {
          id: who,
          email: email,
          membership: 'none',
          intended_plan: null,
          access_approved: true,
          display_name: who === 'payer' ? 'Ada Coach' : 'Bea Coach',
          billing_status: null,
          stripe_customer_id: null,
          complimentary: false
        }
      };
    }
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(current().session); };
      api.profile = function () { return Promise.resolve(current().profile); };
      api.signOut = function () {
        try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
        return Promise.resolve();
      };
      api.signIn = function () {
        try {
          sessionStorage.setItem('wb.testSignedOut', '0');
          sessionStorage.setItem('wb.testWho', 'other');
        } catch (e) {}
        return Promise.resolve(current().session);
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      return api;
    }
    var currentApi;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return currentApi; },
      set: function (v) { currentApi = patch(v); }
    });
  });
  await signOutHold.goto(URL + '#/account?checkout=success&trial=1', { waitUntil: 'domcontentloaded' });
  await signOutHold.evaluate(function () {
    if (!window.WBAuth) return;
    window.WBAuth.myConnection = function () { return Promise.resolve(null); };
    window.WBAuth.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
    window.WBAuth.clientInfo = function () { return Promise.resolve(null); };
    window.WBAuth.betaPricing = function () { return Promise.resolve(true); };
    window.WBAuth.forgetTrialOffer = function () { return Promise.resolve(false); };
  });
  await signOutHold.waitForSelector('#checkout-note');
  assert.ok(await signOutHold.evaluate(function () { return !!sessionStorage.getItem('wb.trial.return'); }), 'checkout return stores wb.trial.return');
  await signOutHold.evaluate(function () { location.hash = '#/account'; });
  await signOutHold.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.';
  });
  await signOutHold.waitForSelector('#account-me');
  await signOutHold.click('#account-me');
  await signOutHold.waitForSelector('#menu-signout');
  await signOutHold.click('#menu-signout');
  await signOutHold.waitForFunction(function () {
    return document.querySelector('[data-auth="in"]');
  });
  await signOutHold.waitForFunction(function () {
    return location.search.indexOf('wbout=1') === -1;
  });
  assert.strictEqual(await signOutHold.evaluate(function () { return sessionStorage.getItem('wb.trial.return'); }), null);
  assert.strictEqual(await signOutHold.evaluate(function () { return sessionStorage.getItem('wb.trial.flow'); }), null);
  assert.strictEqual(await signOutHold.evaluate(function () { return sessionStorage.getItem('wb.trial.pick'); }), null);
  assert.strictEqual(await signOutHold.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); }), null);
  await signOutHold.type('#acct-email', 'other@example.com');
  await signOutHold.type('#acct-pass', 'correct horse battery');
  await signOutHold.click('[data-auth="in"]');
  await signOutHold.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 || location.hash.indexOf('#/account') === 0;
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  const nextAccount = await signOutHold.evaluate(function () {
    var note = document.getElementById('checkout-note');
    return {
      hash: location.hash,
      activating: !!(note && note.textContent === 'Your 2-week free trial is activating.'),
      picker: !!document.getElementById('trial-picker'),
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(nextAccount.activating, false, 'next account is not held on trial activation');
  assert.strictEqual(nextAccount.picker, false);
  assert.strictEqual(nextAccount.trialReturn, null);
  assert.ok(nextAccount.hash.indexOf('#/subscriptions') === 0 || nextAccount.title === 'Change subscription' || nextAccount.hash.indexOf('#/account') === 0);
  await signOutHold.close();

  // An expired trial return must release #/account and restore Change subscription.
  const expired = await open({
    clearStorage: true,
    session: { user: { id: 'payer', email: 'ada@example.com' } },
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await expired.waitForSelector('#checkout-note');
  await expired.evaluate(function () { location.hash = '#/account'; });
  await expired.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.';
  });
  await expired.evaluate(function () {
    var raw = sessionStorage.getItem('wb.trial.return');
    var rec = raw === '1' ? { uid: 'payer' } : JSON.parse(raw);
    rec.at = Date.now() - 46000;
    sessionStorage.setItem('wb.trial.return', JSON.stringify(rec));
    location.hash = '#/subscriptions';
  });
  await expired.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('title').textContent === 'Change subscription' && !sessionStorage.getItem('wb.trial.return');
  });
  const expiredView = await expired.evaluate(function () {
    return {
      hash: location.hash,
      title: document.getElementById('title').textContent,
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      subscribe: !!document.querySelector('[data-plan]'),
      activating: !!document.getElementById('checkout-note')
    };
  });
  assert.strictEqual(expiredView.trialReturn, null);
  assert.strictEqual(expiredView.title, 'Change subscription');
  assert.strictEqual(expiredView.subscribe, true);
  assert.strictEqual(expiredView.activating, false);
  await expired.close();

  // Polling timeout clears the pending return so navigation is no longer trapped.
  const timedOut = await open({
    clearStorage: true,
    session: { user: { id: 'payer', email: 'ada@example.com' } },
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await timedOut.waitForSelector('#checkout-note');
  await timedOut.evaluate(function () { location.hash = '#/account'; });
  await timedOut.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.' && !!sessionStorage.getItem('wb.trial.return');
  });
  await timedOut.waitForFunction(function () {
    return !sessionStorage.getItem('wb.trial.return');
  }, { timeout: 45000 });
  await timedOut.evaluate(function () { location.hash = '#/subscriptions'; });
  await timedOut.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 && document.getElementById('title').textContent === 'Change subscription';
  });
  const timedOutView = await timedOut.evaluate(function () {
    var upgrade = document.querySelector('#account-menu [data-menu="upgrade"]');
    return {
      hash: location.hash,
      title: document.getElementById('title').textContent,
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      subscribe: !!document.querySelector('[data-plan]'),
      activating: !!document.getElementById('checkout-note'),
      upgradeHidden: upgrade ? upgrade.hidden : null
    };
  });
  assert.strictEqual(timedOutView.trialReturn, null);
  assert.strictEqual(timedOutView.title, 'Change subscription');
  assert.strictEqual(timedOutView.subscribe, true);
  assert.strictEqual(timedOutView.activating, false);
  await timedOut.close();

  // Expired trial return must not bounce #/subscriptions back to the picker
  // when checkout stored wb.trial.flow or sign-up left trial_offer.
  const expiredOffer = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await expiredOffer.waitForSelector('#checkout-note');
  await expiredOffer.evaluate(function () {
    sessionStorage.setItem('wb.trial.flow', '1');
    localStorage.setItem('wb.trial.flow', '1');
    sessionStorage.setItem('wb.trial.pick', 'trainer');
    localStorage.setItem('wb.trial.pick', 'trainer');
    location.hash = '#/account';
  });
  await expiredOffer.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.';
  });
  await expiredOffer.evaluate(function () {
    var raw = sessionStorage.getItem('wb.trial.return');
    var rec = raw === '1' ? { uid: 'payer' } : JSON.parse(raw);
    rec.at = Date.now() - 46000;
    sessionStorage.setItem('wb.trial.return', JSON.stringify(rec));
    location.hash = '#/subscriptions';
  });
  await expiredOffer.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0
      && document.getElementById('title').textContent === 'Change subscription'
      && !document.getElementById('trial-picker')
      && !sessionStorage.getItem('wb.trial.return');
  });
  const expiredOfferView = await expiredOffer.evaluate(function () {
    return {
      hash: location.hash,
      title: document.getElementById('title').textContent,
      picker: !!document.getElementById('trial-picker'),
      subscribe: !!document.querySelector('[data-plan]'),
      flow: localStorage.getItem('wb.trial.flow') || sessionStorage.getItem('wb.trial.flow'),
      abandoned: localStorage.getItem('wb.trial.return.abandoned') || sessionStorage.getItem('wb.trial.return.abandoned')
    };
  });
  assert.strictEqual(expiredOfferView.picker, false, 'expired return with trial_offer does not reopen the picker');
  assert.strictEqual(expiredOfferView.title, 'Change subscription');
  assert.strictEqual(expiredOfferView.subscribe, true);
  assert.strictEqual(expiredOfferView.flow, null);
  assert.strictEqual(expiredOfferView.abandoned, '1');
  await expiredOffer.evaluate(function () { location.hash = '#/subscriptions'; });
  await expiredOffer.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0
      && document.getElementById('title').textContent === 'Change subscription'
      && !document.getElementById('trial-picker');
  });
  await expiredOffer.close();

  // Polling timeout with leftover trial intent also stays on Change subscription.
  const timedOutOffer = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await timedOutOffer.waitForSelector('#checkout-note');
  await timedOutOffer.evaluate(function () {
    sessionStorage.setItem('wb.trial.flow', '1');
    localStorage.setItem('wb.trial.flow', '1');
    location.hash = '#/account';
  });
  await timedOutOffer.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.' && !!sessionStorage.getItem('wb.trial.return');
  });
  await timedOutOffer.waitForFunction(function () {
    return !sessionStorage.getItem('wb.trial.return');
  }, { timeout: 45000 });
  await timedOutOffer.evaluate(function () { location.hash = '#/subscriptions'; });
  await timedOutOffer.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0
      && document.getElementById('title').textContent === 'Change subscription'
      && !document.getElementById('trial-picker');
  });
  const timedOutOfferView = await timedOutOffer.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      picker: !!document.getElementById('trial-picker'),
      subscribe: !!document.querySelector('[data-plan]'),
      flow: localStorage.getItem('wb.trial.flow') || sessionStorage.getItem('wb.trial.flow')
    };
  });
  assert.strictEqual(timedOutOfferView.picker, false, 'timed-out return with trial_offer does not reopen the picker');
  assert.strictEqual(timedOutOfferView.title, 'Change subscription');
  assert.strictEqual(timedOutOfferView.subscribe, true);
  assert.strictEqual(timedOutOfferView.flow, null);
  await timedOutOffer.close();

  // A leftover wb.trial.return from User A must not wipe User B's trial_offer.
  const mismatch = await browser.newPage();
  mismatch.on('pageerror', function (e) { errs.push(String(e)); });
  await mismatch.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await mismatch.evaluateOnNewDocument(function () {
    try {
      sessionStorage.clear();
      localStorage.removeItem('wb.trial.flow');
      localStorage.removeItem('wb.trial.pick');
      localStorage.removeItem('wb.trial.return.abandoned');
      sessionStorage.setItem('wb.trial.return', JSON.stringify({ at: Date.now(), uid: 'user-a' }));
    } catch (e) {}
    var session = {
      user: { id: 'user-b', email: 'bea@example.com', user_metadata: { trial_offer: true, trial_plan: 'trainer' } }
    };
    var profile = {
      id: 'user-b', email: 'bea@example.com', membership: 'none', intended_plan: null,
      access_approved: true, display_name: 'Bea Coach', billing_status: null,
      stripe_customer_id: null, complimentary: false
    };
    window.__forgetTrialOfferCalls = 0;
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      api.profile = function () { return Promise.resolve(profile); };
      api.forgetTrialOffer = function () {
        window.__forgetTrialOfferCalls += 1;
        if (session.user.user_metadata) {
          session.user.user_metadata.trial_offer = false;
          session.user.user_metadata.trial_plan = '';
        }
        return Promise.resolve(true);
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.myConnection = function () { return Promise.resolve(null); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.clientInfo = function () { return Promise.resolve(null); };
      api.betaPricing = function () { return Promise.resolve(true); };
      return api;
    }
    var currentApi;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return currentApi; },
      set: function (v) { currentApi = patch(v); }
    });
  });
  await mismatch.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await mismatch.waitForSelector('#trial-picker', { timeout: 10000 });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  assertTrialPicker(await mismatch.evaluate(pickerState), 'user B after user A leftover return');
  const mismatchView = await mismatch.evaluate(function () {
    var rec = null;
    try { rec = sessionStorage.getItem('wb.trial.return'); } catch (e) {}
    return window.WBAuth.session().then(function (session) {
      var meta = session && session.user && session.user.user_metadata;
      return {
        forgetCalls: window.__forgetTrialOfferCalls || 0,
        trialOffer: !!(meta && meta.trial_offer),
        trialPlan: meta && meta.trial_plan,
        trialReturn: rec,
        abandoned: localStorage.getItem('wb.trial.return.abandoned') || sessionStorage.getItem('wb.trial.return.abandoned'),
        picker: !!document.getElementById('trial-picker')
      };
    });
  });
  assert.strictEqual(mismatchView.forgetCalls, 0, 'account mismatch does not call forgetTrialOffer');
  assert.strictEqual(mismatchView.trialOffer, true, 'user B keeps trial_offer');
  assert.strictEqual(mismatchView.trialPlan, 'trainer');
  assert.strictEqual(mismatchView.trialReturn, null, 'user A leftover wb.trial.return is cleared');
  assert.strictEqual(mismatchView.abandoned, null, 'account mismatch does not mark the return abandoned');
  assert.strictEqual(mismatchView.picker, true);
  await mismatch.close();

  // Reload with an already-expired wb.trial.return must wait for the session
  // before abandoning, then keep #/subscriptions on Change subscription.
  const expiredReload = await browser.newPage();
  expiredReload.on('pageerror', function (e) { errs.push(String(e)); });
  await expiredReload.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await expiredReload.evaluateOnNewDocument(function () {
    try {
      sessionStorage.setItem('wb.trial.return', JSON.stringify({ at: Date.now() - 46000, uid: 'user-a' }));
      sessionStorage.setItem('wb.trial.flow', '1');
      localStorage.setItem('wb.trial.flow', '1');
      sessionStorage.setItem('wb.trial.pick', 'trainer');
      localStorage.setItem('wb.trial.pick', 'trainer');
    } catch (e) {}
    var session = {
      user: { id: 'user-a', email: 'ada@example.com', user_metadata: { trial_offer: true, trial_plan: 'trainer' } }
    };
    var profile = {
      id: 'user-a', email: 'ada@example.com', membership: 'none', intended_plan: null,
      access_approved: true, display_name: 'Ada Coach', billing_status: null,
      stripe_customer_id: null, complimentary: false
    };
    window.__forgetTrialOfferCalls = 0;
    window.__trialSession = session;
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(session); }, 700);
        });
      };
      api.profile = function () { return Promise.resolve(profile); };
      api.forgetTrialOffer = function () {
        window.__forgetTrialOfferCalls += 1;
        if (session.user.user_metadata) {
          session.user.user_metadata.trial_offer = false;
          session.user.user_metadata.trial_plan = '';
        }
        return Promise.resolve(true);
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.myConnection = function () { return Promise.resolve(null); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.clientInfo = function () { return Promise.resolve(null); };
      api.betaPricing = function () { return Promise.resolve(true); };
      return api;
    }
    var currentApi;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return currentApi; },
      set: function (v) { currentApi = patch(v); }
    });
  });
  await expiredReload.goto(URL + '#/subscriptions', { waitUntil: 'domcontentloaded' });
  await new Promise(function (resolve) { setTimeout(resolve, 250); });
  const expiredReloadBoot = await expiredReload.evaluate(function () {
    var rec = null;
    try { rec = sessionStorage.getItem('wb.trial.return'); } catch (e) {}
    var note = document.getElementById('checkout-note');
    return {
      trialReturn: rec,
      activating: !!(note && note.textContent === 'Your 2-week free trial is activating.'),
      flow: localStorage.getItem('wb.trial.flow') || sessionStorage.getItem('wb.trial.flow')
    };
  });
  assert.ok(expiredReloadBoot.trialReturn, 'expired wb.trial.return stays until the session check finishes');
  assert.strictEqual(expiredReloadBoot.activating, false, 'expired trial return is not treated as activating during boot');
  await expiredReload.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0
      && document.getElementById('title')
      && document.getElementById('title').textContent === 'Change subscription'
      && !document.getElementById('trial-picker')
      && !!document.querySelector('[data-plan]')
      && !sessionStorage.getItem('wb.trial.return');
  }, { timeout: 10000 });
  const expiredReloadView = await expiredReload.evaluate(function () {
    var session = window.__trialSession;
    var meta = session && session.user && session.user.user_metadata;
    return {
      hash: location.hash,
      title: document.getElementById('title').textContent,
      picker: !!document.getElementById('trial-picker'),
      subscribe: !!document.querySelector('[data-plan]'),
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      flow: localStorage.getItem('wb.trial.flow') || sessionStorage.getItem('wb.trial.flow'),
      abandoned: localStorage.getItem('wb.trial.return.abandoned') || sessionStorage.getItem('wb.trial.return.abandoned'),
      trialOffer: !!(meta && meta.trial_offer),
      forgetCalls: window.__forgetTrialOfferCalls || 0
    };
  });
  assert.strictEqual(expiredReloadView.trialReturn, null, 'expired return is cleared after User A session restore');
  assert.strictEqual(expiredReloadView.picker, false, 'expired reload does not reopen the trial picker');
  assert.strictEqual(expiredReloadView.title, 'Change subscription');
  assert.strictEqual(expiredReloadView.subscribe, true);
  assert.strictEqual(expiredReloadView.flow, null, 'expired reload clears wb.trial.flow');
  assert.strictEqual(expiredReloadView.abandoned, '1', 'expired reload marks the return abandoned');
  assert.strictEqual(expiredReloadView.trialOffer, false, 'expired reload clears User A trial_offer');
  assert.ok(expiredReloadView.forgetCalls >= 1, 'expired reload calls forgetTrialOffer for the owning user');
  await expiredReload.close();

  // Fresh trial sign-in still lands on the picker before checkout.
  const freshTrial = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account'
  });
  await freshTrial.waitForSelector('#trial-picker');
  assertTrialPicker(await freshTrial.evaluate(pickerState), 'fresh trial before checkout');
  await freshTrial.close();

  // Leftover ?wbout=1 must not drop a pending trial return while the session is still restoring.
  const wboutReload = await browser.newPage();
  wboutReload.on('pageerror', function (e) { errs.push(String(e)); });
  await wboutReload.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await wboutReload.evaluateOnNewDocument(function () {
    var session = {
      user: { id: 'payer', email: 'ada@example.com', user_metadata: { trial_offer: true, trial_plan: 'trainer' } }
    };
    var profile = {
      id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null,
      access_approved: true, display_name: 'Ada Coach', billing_status: null,
      stripe_customer_id: null, complimentary: false
    };
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(session); }, 700);
        });
      };
      api.profile = function () { return Promise.resolve(profile); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.forgetTrialOffer = function () { return Promise.resolve(false); };
      return api;
    }
    var currentApi;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return currentApi; },
      set: function (v) { currentApi = patch(v); }
    });
  });
  await wboutReload.goto(URL + '#/account?checkout=success&trial=1', { waitUntil: 'domcontentloaded' });
  await wboutReload.waitForSelector('#checkout-note', { timeout: 10000 });
  assert.ok(await wboutReload.evaluate(function () { return !!sessionStorage.getItem('wb.trial.return'); }));
  await wboutReload.evaluate(function () {
    history.replaceState(null, '', location.pathname + '?wbout=1#/account?checkout=success&trial=1');
  });
  await wboutReload.reload({ waitUntil: 'domcontentloaded' });
  await new Promise(function (resolve) { setTimeout(resolve, 250); });
  const wboutBoot = await wboutReload.evaluate(function () {
    return {
      search: location.search,
      hash: location.hash,
      trialReturn: sessionStorage.getItem('wb.trial.return')
    };
  });
  assert.ok(wboutBoot.trialReturn, 'pending trial return survives reload before session restore');
  assert.ok(wboutBoot.hash.indexOf('checkout=success') !== -1, 'checkout hash is not stripped before session restore');
  await wboutReload.waitForSelector('#checkout-note', { timeout: 10000 });
  const wboutRestored = await wboutReload.evaluate(function () {
    var note = document.getElementById('checkout-note');
    return {
      search: location.search,
      hash: location.hash,
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      activating: !!(note && note.textContent === 'Your 2-week free trial is activating.'),
      picker: !!document.getElementById('trial-picker')
    };
  });
  assert.ok(wboutRestored.trialReturn, 'pending trial return remains after session restore');
  assert.strictEqual(wboutRestored.activating, true);
  assert.strictEqual(wboutRestored.picker, false);
  assert.strictEqual(wboutRestored.search.indexOf('wbout=1'), -1, 'checkout return strips leftover wbout');
  await wboutReload.close();

  // Signing in strips leftover ?wbout=1.
  const wboutSignin = await open({ signedOut: true, clearStorage: true, url: URL + '?wbout=1#/signin' });
  await wboutSignin.waitForSelector('[data-auth="in"]');
  await wboutSignin.waitForFunction(function () { return location.search.indexOf('wbout=1') === -1; });
  await wboutSignin.evaluate(function () {
    history.replaceState(null, '', location.pathname + '?wbout=1' + (location.hash || '#/signin'));
    window.WBAuth.signIn = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } });
    };
    window.WBAuth.session = function () {
      return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } });
    };
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null,
        access_approved: true, display_name: 'Ada Coach', billing_status: null
      });
    };
  });
  await wboutSignin.type('#acct-email', 'ada@example.com');
  await wboutSignin.type('#acct-pass', 'correct horse battery');
  await wboutSignin.click('[data-auth="in"]');
  await wboutSignin.waitForFunction(function () {
    return location.search.indexOf('wbout=1') === -1
      && (location.hash.indexOf('#/account') === 0 || location.hash.indexOf('#/subscriptions') === 0);
  });
  await wboutSignin.close();

  // Starting checkout strips leftover ?wbout=1.
  const wboutCheckout = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '?trial=1'
  });
  await wboutCheckout.waitForSelector('#trial-picker');
  await wboutCheckout.evaluate(function () {
    history.replaceState(null, '', location.pathname + '?trial=1&wbout=1');
    window.WBAuth.startTrialCheckout = function () { return new Promise(function () {}); };
  });
  await wboutCheckout.click('[data-trial-plan=trainer]');
  await wboutCheckout.waitForFunction(function () { return location.search.indexOf('wbout=1') === -1; });
  assert.ok((await wboutCheckout.evaluate(function () { return location.search; })).indexOf('trial=1') !== -1);
  await wboutCheckout.close();

  // Sign out, sign back in, start a trial return, then reload with leftover wbout.
  const wboutRoundTrip = await browser.newPage();
  wboutRoundTrip.on('pageerror', function (e) { errs.push(String(e)); });
  await wboutRoundTrip.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await wboutRoundTrip.evaluateOnNewDocument(function () {
    function current() {
      var signedOut = false;
      try { signedOut = sessionStorage.getItem('wb.testSignedOut') === '1'; } catch (e) {}
      if (signedOut) return { session: null, profile: null };
      return {
        session: { user: { id: 'payer', email: 'ada@example.com', user_metadata: { trial_offer: true, trial_plan: 'trainer' } } },
        profile: {
          id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null,
          access_approved: true, display_name: 'Ada Coach', billing_status: null,
          stripe_customer_id: null, complimentary: false
        }
      };
    }
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        var snap = current();
        return new Promise(function (resolve) {
          setTimeout(function () { resolve(snap.session); }, 400);
        });
      };
      api.profile = function () { return Promise.resolve(current().profile); };
      api.signOut = function () {
        try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
        return Promise.resolve();
      };
      api.signIn = function () {
        try { sessionStorage.setItem('wb.testSignedOut', '0'); } catch (e) {}
        return Promise.resolve(current().session);
      };
      api.startTrialCheckout = function () { return new Promise(function () {}); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.forgetTrialOffer = function () { return Promise.resolve(false); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.clientInfo = function () { return Promise.resolve(null); };
      api.betaPricing = function () { return Promise.resolve(true); };
      return api;
    }
    var currentApi;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return currentApi; },
      set: function (v) { currentApi = patch(v); }
    });
  });
  await wboutRoundTrip.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await wboutRoundTrip.waitForSelector('#trial-picker', { timeout: 10000 });
  await wboutRoundTrip.waitForSelector('#account-me');
  await wboutRoundTrip.click('#account-me');
  await wboutRoundTrip.waitForSelector('#menu-signout');
  await wboutRoundTrip.click('#menu-signout');
  await wboutRoundTrip.waitForFunction(function () {
    return document.querySelector('[data-auth="in"]');
  });
  await wboutRoundTrip.waitForFunction(function () {
    return location.search.indexOf('wbout=1') === -1;
  });
  await wboutRoundTrip.type('#acct-email', 'ada@example.com');
  await wboutRoundTrip.type('#acct-pass', 'correct horse battery');
  await wboutRoundTrip.click('[data-auth="in"]');
  await wboutRoundTrip.waitForSelector('#trial-picker', { timeout: 10000 });
  await wboutRoundTrip.goto(URL + '#/account?checkout=success&trial=1', { waitUntil: 'domcontentloaded' });
  await wboutRoundTrip.waitForSelector('#checkout-note', { timeout: 10000 });
  await wboutRoundTrip.evaluate(function () {
    history.replaceState(null, '', location.pathname + '?wbout=1#/account?checkout=success&trial=1');
  });
  await wboutRoundTrip.reload({ waitUntil: 'domcontentloaded' });
  await wboutRoundTrip.waitForSelector('#checkout-note', { timeout: 10000 });
  const roundTripView = await wboutRoundTrip.evaluate(function () {
    var note = document.getElementById('checkout-note');
    return {
      activating: !!(note && note.textContent === 'Your 2-week free trial is activating.'),
      trialReturn: sessionStorage.getItem('wb.trial.return'),
      picker: !!document.getElementById('trial-picker'),
      hash: location.hash
    };
  });
  assert.strictEqual(roundTripView.activating, true, 'reload after sign-in keeps pending trial activation');
  assert.ok(roundTripView.trialReturn, 'reload after sign-in keeps wb.trial.return');
  assert.strictEqual(roundTripView.picker, false);
  await wboutRoundTrip.close();

  assert.deepStrictEqual(errs, []);
  console.log('TRIAL SIGNUP UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
