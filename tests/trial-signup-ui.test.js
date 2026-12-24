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
assert.ok(authSrc.indexOf("c.functions.invoke('confirm-checkout-session', { body: { session_id: sessionId }, timeout: 20000 })") !== -1, 'trial return confirms the Checkout session_id');
assert.ok(appSrc.indexOf("hashParam('session_id')") !== -1, 'account return reads session_id');
assert.ok(appSrc.indexOf('WBAuth.confirmTrialCheckout(sessionId)') !== -1, 'account return calls confirmTrialCheckout');
assert.ok(appSrc.indexOf('function rememberTrialPick(id) {\n    if (id !== \'trainer\' && id !== \'master_trainer\') return;\n    trialStoreSet(TRIAL_PICK_KEY, id);') !== -1, 'trial picks stay off wb.plan.pick');
assert.ok(appSrc.indexOf('function clearAccountSessionFlags()') !== -1, 'sign-out clears trial session flags');
assert.ok(appSrc.indexOf('wb.trial.return') === -1, 'trial checkout return stays in memory');
assert.ok(appSrc.indexOf('if (!designated(profile) && !ownAccountPage()) return go(trialReturnAccountHash());') !== -1, 'only undesignated members are held on account during trial activation');
assert.ok(appSrc.indexOf("if (hashParam('trial') === '1' && hashParam('checkout') === 'success') pendingTrialSuccess = true;") !== -1, 'checkout return sets pending trial success in memory');
assert.ok(appSrc.indexOf('var pendingTrialSessionId = \'\'') !== -1, 'trial return keeps the Checkout session_id in memory');
assert.ok(appSrc.indexOf('function trialReturnAccountHash()') !== -1, 'trial return rebuilds the Account hash with checkout params');
assert.ok(appSrc.indexOf('if (returned && !trialActivationPending(profile)) clearHashParam(\'checkout\');') !== -1, 'unsettled trial return keeps checkout=success on the first Account paint');
assert.ok(appSrc.indexOf("(hashParam('trial') === '1' && !!hashParam('session_id'))") !== -1, 'trial=1 with session_id still counts as a pending trial return');
assert.ok(appSrc.indexOf('if (tries > 40)') !== -1, 'trial activation watch stays bounded');
assert.ok(appSrc.indexOf('var retryDelays = [1000, 2000, 3000, 4000, 5000];') !== -1, 'pending confirm retries use the in-memory backoff');
assert.ok(appSrc.indexOf('Your trial is still confirming. Refresh this page in a moment to check again — no need to check out again.') !== -1, 'unsettled confirm keeps a calm Account message');
assert.ok(appSrc.indexOf('Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.') !== -1, 'activation timeout keeps a calm Account message');
assert.ok(appSrc.indexOf('function briefTrialProfileRead(') === -1, 'unsettled confirm no longer finishes through a brief profile read');
assert.ok(/if \(tries > 40\) \{\s*holdUnsettled\(shown\);/.test(appSrc), 'activation timeout stays on Account instead of routing');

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
    let page;
    try { page = await browser.newPage(); }
    catch (e) {
      await new Promise(function (resolve) { setTimeout(resolve, 500); });
      page = await browser.newPage();
    }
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
          sessionStorage.removeItem('wb.plan.pick');
        } catch (e) {}
      });
    }
    await stubAuth(page, {
      session: opts.session === undefined ? (opts.signedOut ? null : trialSession()) : opts.session,
      profile: opts.signedOut ? null : (opts.profile || noneProfile())
    });
    if (opts.confirmResult || opts.confirmProfile || opts.confirmReject || opts.confirmProfileFail) {
      await page.evaluateOnNewDocument(function (confirmOpts) {
        var prev = Object.getOwnPropertyDescriptor(window, 'WBAuth');
        var current;
        var confirmResult = confirmOpts.confirmResult;
        var confirmProfile = confirmOpts.confirmProfile;
        var confirmReject = confirmOpts.confirmReject;
        var confirmProfileFail = confirmOpts.confirmProfileFail;
        var confirmDelay = confirmOpts.confirmDelay == null ? 400 : confirmOpts.confirmDelay;
        function patchConfirm(api) {
          if (!api) return api;
          if (confirmResult || confirmReject) {
            api.confirmTrialCheckout = function (sessionId) {
              window.__confirmCalls = window.__confirmCalls || [];
              window.__confirmCalls.push(sessionId);
              return new Promise(function (resolve, reject) {
                setTimeout(function () {
                  if (confirmReject) {
                    var err = new Error('Checkout could not be confirmed.');
                    err.status = 0;
                    reject(err);
                    return;
                  }
                  resolve(confirmResult);
                }, confirmDelay);
              });
            };
          }
          if (confirmProfile || confirmProfileFail) {
            api.profile = function () {
              if (window.__confirmCalls && window.__confirmCalls.length) {
                if (confirmProfileFail) return Promise.reject(new Error('profile reload failed'));
                return Promise.resolve(confirmProfile);
              }
              return Promise.resolve({
                id: 'payer',
                email: 'ada@example.com',
                membership: 'none',
                intended_plan: null,
                access_approved: true,
                display_name: 'Ada Coach',
                billing_status: null,
                stripe_customer_id: null,
                complimentary: false
              });
            };
          }
          return api;
        }
        Object.defineProperty(window, 'WBAuth', {
          configurable: true,
          enumerable: true,
          get: function () { return prev && prev.get ? prev.get() : current; },
          set: function (v) {
            if (prev && prev.set) prev.set(v);
            current = patchConfirm(prev && prev.get ? prev.get() : v);
          }
        });
      }, {
        confirmResult: opts.confirmResult || null,
        confirmProfile: opts.confirmProfile || null,
        confirmReject: !!opts.confirmReject,
        confirmProfileFail: !!opts.confirmProfileFail,
        confirmDelay: opts.confirmDelay
      });
    }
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
      lede: picker && picker.querySelector('.trial-callout') ? picker.querySelector('.trial-callout').textContent : '',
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
    assert.strictEqual(view.lede, 'Pay nothing during your trial. Cancel at any time.', label + ' trial callout');
    assert.deepStrictEqual(view.names, ['Trainer', 'Master Trainer'], label + ' plans');
    assert.deepStrictEqual(view.buttons, ['trainer:Start 2-week free trial', 'master_trainer:Start 2-week free trial'], label + ' buttons');
    assert.strictEqual(view.invite, false, label + ' no invite field');
    assert.strictEqual(view.subscribe, false, label + ' no Subscribe buttons');
    assert.strictEqual(view.text.indexOf('Free Client'), -1, label + ' no Free Client');
    assert.strictEqual(view.text.indexOf('Change subscription'), -1, label + ' no Change subscription');
    assert.strictEqual(view.text.indexOf('Manage subscription'), -1, label + ' no Manage subscription');
    assert.strictEqual(view.text.indexOf('Subscribe'), -1, label + ' no Subscribe');
  }

  const rootTrial = await open({ signedOut: true, url: URL + '?trial=1' });
  await rootTrial.waitForSelector('[data-auth="up"]');
  const rootTrialView = await rootTrial.evaluate(function () {
    var callout = document.querySelector('.trial-callout');
    var style = callout ? getComputedStyle(callout) : null;
    var heading = document.querySelector('.gate h2');
    var email = document.querySelector('label[for="acct-email"]');
    var button = document.querySelector('[data-auth="up"]');
    var btnStyle = button ? getComputedStyle(button) : null;
    return {
      hash: location.hash,
      search: location.search,
      heading: document.querySelector('h2').textContent,
      lede: callout ? callout.textContent : '',
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent,
      button: button ? button.textContent : '',
      picker: !!document.getElementById('trial-picker'),
      flow: localStorage.getItem('wb.trial.flow'),
      calloutBg: style ? style.backgroundColor : '',
      calloutRadius: style ? style.borderRadius : '',
      calloutWeight: style ? style.fontWeight : '',
      calloutWrap: style ? style.textWrap || style.getPropertyValue('text-wrap') : '',
      calloutMax: style ? style.maxWidth : '',
      headingGap: heading && callout ? Math.round(callout.getBoundingClientRect().top - heading.getBoundingClientRect().bottom) : -1,
      emailGap: callout && email ? Math.round(email.getBoundingClientRect().top - callout.getBoundingClientRect().bottom) : -1,
      btnWidth: button ? Math.round(button.getBoundingClientRect().width) : 0,
      gateWidth: document.querySelector('.gate') ? Math.round(document.querySelector('.gate').getBoundingClientRect().width) : 0,
      btnHeight: btnStyle ? btnStyle.height : '',
      btnRadius: btnStyle ? btnStyle.borderRadius : ''
    };
  });
  assert.strictEqual(rootTrialView.hash, '#/join');
  assert.ok(rootTrialView.search.indexOf('trial=1') !== -1);
  assert.strictEqual(rootTrialView.heading, 'Create your account');
  assert.strictEqual(rootTrialView.lede, 'Your 2-week free trial. Cancel anytime before it ends.');
  assert.strictEqual(rootTrialView.invite, false);
  assert.strictEqual(rootTrialView.title, '2-week free trial');
  assert.strictEqual(rootTrialView.button, 'Create account / redeem trial');
  assert.strictEqual(rootTrialView.picker, false);
  assert.strictEqual(rootTrialView.flow, '1');
  assert.strictEqual(rootTrialView.calloutBg, 'rgb(255, 255, 255)');
  assert.strictEqual(rootTrialView.calloutRadius, '4px');
  assert.strictEqual(rootTrialView.calloutWeight, '600');
  assert.notStrictEqual(rootTrialView.calloutWrap, 'balance');
  assert.ok(rootTrialView.calloutMax === 'none' || rootTrialView.calloutMax === '');
  assert.strictEqual(rootTrialView.headingGap, 16);
  assert.strictEqual(rootTrialView.emailGap, 16);
  assert.strictEqual(rootTrialView.btnWidth, rootTrialView.gateWidth);
  assert.strictEqual(rootTrialView.btnHeight, '48px');
  assert.strictEqual(rootTrialView.btnRadius, '4px');
  await rootTrial.click('[data-auth="switch"]');
  await rootTrial.waitForFunction(function () {
    return location.hash === '#/signin' && location.search.indexOf('trial=1') !== -1 && document.querySelector('[data-auth="in"]');
  });
  await rootTrial.close();

  const slashTrial = await open({ signedOut: true, url: URL + '?trial=1#/' });
  await slashTrial.waitForSelector('[data-auth="up"]');
  assert.strictEqual(await slashTrial.evaluate(function () { return location.hash; }), '#/join');
  assert.ok((await slashTrial.evaluate(function () { return location.search; })).indexOf('trial=1') !== -1);
  assert.strictEqual(await slashTrial.$('#invite-code'), null);
  await slashTrial.close();

  const join = await open({ signedOut: true, url: URL + '?trial=1#/join' });
  await join.waitForSelector('[data-auth="up"]');
  const joinView = await join.evaluate(function () {
    return {
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.trial-callout') ? document.querySelector('.trial-callout').textContent : '',
      invite: !!document.getElementById('invite-code'),
      title: document.getElementById('title').textContent,
      button: document.querySelector('[data-auth="up"]').textContent,
      hash: location.hash,
      search: location.search
    };
  });
  assert.strictEqual(joinView.heading, 'Create your account');
  assert.strictEqual(joinView.lede, 'Your 2-week free trial. Cancel anytime before it ends.');
  assert.strictEqual(joinView.invite, false);
  assert.strictEqual(joinView.title, '2-week free trial');
  assert.strictEqual(joinView.button, 'Create account / redeem trial');
  assert.strictEqual(joinView.hash, '#/join');
  assert.ok(joinView.search.indexOf('trial=1') !== -1);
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
      lede: document.querySelector('.trial-callout') ? document.querySelector('.trial-callout').textContent : '',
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
      lede: document.querySelector('.trial-callout') ? document.querySelector('.trial-callout').textContent : '',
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
  await stale.waitForSelector('[data-auth="up"]');
  assert.strictEqual(await stale.evaluate(function () { return location.hash; }), '#/join');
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

  // Leaving the signed-in trial picker must drop trial-page styling on Sign In and Create Account.
  const leavePicker = await open({
    session: { user: { id: 'payer', email: 'ada@example.com' } },
    profile: noneProfile(),
    url: URL + '?trial=1'
  });
  await leavePicker.waitForSelector('#trial-picker');
  assert.strictEqual(await leavePicker.evaluate(function () { return document.body.classList.contains('trial-page'); }), true, 'signed-in trial picker uses trial-page');
  await leavePicker.evaluate(function () { location.hash = '#/signin'; });
  await leavePicker.waitForSelector('[data-auth="in"]');
  const leaveSignin = await leavePicker.evaluate(function () {
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      trialPage: document.body.classList.contains('trial-page')
    };
  });
  assert.strictEqual(leaveSignin.hash, '#/signin');
  assert.strictEqual(leaveSignin.picker, false, 'signin unmounts the trial picker');
  assert.strictEqual(leaveSignin.trialPage, false, 'signin clears trial-page after leaving the signed-in trial picker');
  await leavePicker.evaluate(function () { location.hash = ''; });
  await leavePicker.waitForSelector('#trial-picker');
  await leavePicker.evaluate(function () { location.hash = '#/join'; });
  await leavePicker.waitForSelector('[data-auth="up"]');
  const leaveJoin = await leavePicker.evaluate(function () {
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      trialPage: document.body.classList.contains('trial-page')
    };
  });
  assert.strictEqual(leaveJoin.hash, '#/join');
  assert.strictEqual(leaveJoin.picker, false, 'join unmounts the trial picker');
  assert.strictEqual(leaveJoin.trialPage, false, 'join clears trial-page after leaving the signed-in trial picker');
  await leavePicker.close();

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
  await trialThenPaid.waitForSelector('[data-auth="up"]');
  assert.strictEqual(await trialThenPaid.evaluate(function () { return location.hash; }), '#/join');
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
  await activating.waitForFunction(function () {
    return location.hash.indexOf('checkout=success') !== -1 && location.hash.indexOf('trial=1') !== -1;
  });
  await activating.evaluate(function () { location.hash = '#/account'; });
  await activating.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker') && location.hash.indexOf('checkout=success') !== -1 && location.hash.indexOf('trial=1') !== -1;
  });
  await activating.evaluate(function () { location.hash = '#/subscriptions'; });
  await activating.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return location.hash.indexOf('#/account') === 0 && location.hash.indexOf('checkout=success') !== -1 && location.hash.indexOf('trial=1') !== -1 && note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker');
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
    return location.hash.indexOf('#/account') === 0 && location.hash.indexOf('checkout=success') !== -1 && location.hash.indexOf('trial=1') !== -1 && note && note.textContent === 'Your 2-week free trial is activating.' && !document.getElementById('trial-picker');
  });
  await activating.close();

  // session_id confirm: activated reloads Account and clears checkout hash params.
  const confirmed = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: {
      httpStatus: 200,
      status: 'activated',
      membership: 'trainer',
      trial_ends_at: '2027-01-04T12:00:00.000Z'
    },
    confirmProfile: {
      id: 'payer',
      email: 'ada@example.com',
      membership: 'trainer',
      billing_status: 'trialing',
      trial_ends_at: '2027-01-04T12:00:00.000Z',
      access_approved: true,
      display_name: 'Ada Coach',
      stripe_customer_id: 'cus_trial'
    },
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await confirmed.waitForSelector('#checkout-note');
  assert.strictEqual(await confirmed.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  await confirmed.waitForFunction(function () {
    return window.__confirmCalls && window.__confirmCalls[0] === 'cs_test_trialconfirm001' && !document.getElementById('checkout-note') && document.getElementById('account-card');
  });
  const confirmedView = await confirmed.evaluate(function () {
    return {
      hash: location.hash,
      trialPick: sessionStorage.getItem('wb.trial.pick') || localStorage.getItem('wb.trial.pick'),
      trialFlow: sessionStorage.getItem('wb.trial.flow') || localStorage.getItem('wb.trial.flow')
    };
  });
  assert.strictEqual(confirmedView.hash.indexOf('session_id'), -1);
  assert.strictEqual(confirmedView.hash.indexOf('checkout=success'), -1);
  assert.strictEqual(confirmedView.hash.indexOf('trial=1'), -1);
  assert.strictEqual(confirmedView.trialPick, null);
  assert.strictEqual(confirmedView.trialFlow, null);
  await confirmed.close();

  // session_id confirm: rejected shows the existing repeat-trial notice.
  const confirmRejected = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: {
      httpStatus: 200,
      status: 'rejected',
      code: 'trial_already_used',
      error: 'Free trials are one per person and card. You can subscribe as a paid member instead.'
    },
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await confirmRejected.waitForSelector('#trial-repeat');
  assert.strictEqual(await confirmRejected.$eval('#trial-repeat h2', function (el) { return el.textContent; }), 'Free trial already used');
  await confirmRejected.close();

  // Failed profile reload after activated still clears trial intent and keeps the confirmed plan.
  const confirmReloadFail = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: {
      httpStatus: 200,
      status: 'activated',
      membership: 'trainer',
      trial_ends_at: '2027-01-04T12:00:00.000Z'
    },
    confirmProfileFail: true,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await confirmReloadFail.waitForFunction(function () {
    return window.__confirmCalls && window.__confirmCalls[0] === 'cs_test_trialconfirm001' && document.getElementById('account-card') && !document.getElementById('checkout-note') && !document.getElementById('trial-picker') && location.hash.indexOf('session_id') === -1;
  });
  const reloadFailView = await confirmReloadFail.evaluate(function () {
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      note: document.getElementById('checkout-note') ? document.getElementById('checkout-note').textContent : '',
      plan: (document.querySelector('.profile-tier') && document.querySelector('.profile-tier').textContent) || document.body.innerText,
      trialPick: sessionStorage.getItem('wb.trial.pick') || localStorage.getItem('wb.trial.pick'),
      trialFlow: sessionStorage.getItem('wb.trial.flow') || localStorage.getItem('wb.trial.flow')
    };
  });
  assert.strictEqual(reloadFailView.picker, false, 'failed profile reload does not reopen the trial picker');
  assert.strictEqual(reloadFailView.note, '');
  assert.ok(reloadFailView.plan.indexOf('Trainer') !== -1, 'failed profile reload still shows the confirmed Trainer plan');
  assert.strictEqual(reloadFailView.plan.indexOf('Membership'), -1, 'failed profile reload does not snap back to no membership');
  assert.strictEqual(reloadFailView.hash.indexOf('session_id'), -1);
  assert.strictEqual(reloadFailView.trialPick, null);
  assert.strictEqual(reloadFailView.trialFlow, null);
  await confirmReloadFail.evaluate(function () { location.hash = '#/subscriptions'; });
  await confirmReloadFail.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 || location.hash.indexOf('#/account') === 0;
  });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  assert.strictEqual(await confirmReloadFail.$('#trial-picker'), null, 'failed profile reload does not reopen the trial picker after navigation');
  await confirmReloadFail.close();

  async function assertUnsettledConfirm(page, label) {
    await page.waitForFunction(function () {
      var note = document.getElementById('checkout-note');
      return note && note.textContent === 'Your trial is still confirming. Refresh this page in a moment to check again — no need to check out again.' && !document.getElementById('trial-picker');
    }, { timeout: 25000 });
    const view = await page.evaluate(function () {
      var note = document.getElementById('checkout-note');
      return {
        hash: location.hash,
        calls: (window.__confirmCalls || []).length,
        picker: !!document.getElementById('trial-picker'),
        note: note ? note.textContent : '',
        title: document.getElementById('title').textContent
      };
    });
    assert.strictEqual(view.calls, 6, label + ' retries confirm 5 times after the first attempt');
    assert.ok(view.hash.indexOf('session_id=cs_test_trialconfirm001') !== -1, label + ' keeps session_id');
    assert.ok(view.hash.indexOf('checkout=success') !== -1, label + ' keeps checkout=success');
    assert.ok(view.hash.indexOf('trial=1') !== -1, label + ' keeps trial=1');
    assert.ok(view.hash.indexOf('#/account') === 0, label + ' stays on Account');
    assert.strictEqual(view.picker, false, label + ' does not reopen the trial picker');
    assert.strictEqual(view.note, 'Your trial is still confirming. Refresh this page in a moment to check again — no need to check out again.');
    assert.strictEqual(view.title, 'Account');
    await page.evaluate(function () { location.hash = '#/subscriptions'; });
    await page.waitForFunction(function () {
      var note = document.getElementById('checkout-note');
      return location.hash.indexOf('#/account') === 0 && note && note.textContent === 'Your trial is still confirming. Refresh this page in a moment to check again — no need to check out again.' && !document.getElementById('trial-picker');
    });
    await page.close();
  }

  const confirmPending = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: { httpStatus: 200, status: 'pending' },
    confirmDelay: 50,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await assertUnsettledConfirm(confirmPending, 'pending confirm');

  const confirm502 = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: { httpStatus: 502, error: 'Checkout could not be confirmed.' },
    confirmDelay: 50,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await assertUnsettledConfirm(confirm502, '502 confirm');

  const confirmNetwork = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmReject: true,
    confirmDelay: 50,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await assertUnsettledConfirm(confirmNetwork, 'network confirm');

  function trialReturnHashKept(hash) {
    return hash.indexOf('#/account') === 0 &&
      hash.indexOf('checkout=success') !== -1 &&
      hash.indexOf('trial=1') !== -1 &&
      hash.indexOf('session_id=cs_test_trialconfirm001') !== -1;
  }

  async function resumeConfirmAfterRefresh(page, label) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.evaluate(function () {
      if (!window.WBAuth) return;
      window.WBAuth.myConnection = function () { return Promise.resolve(null); };
      window.WBAuth.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      window.WBAuth.clientInfo = function () { return Promise.resolve(null); };
      window.WBAuth.betaPricing = function () { return Promise.resolve(true); };
      window.WBAuth.forgetTrialOffer = function () { return Promise.resolve(false); };
    });
    await page.waitForFunction(function () {
      return window.__confirmCalls && window.__confirmCalls[0] === 'cs_test_trialconfirm001' && !document.getElementById('trial-picker');
    }, { timeout: 8000 });
    const view = await page.evaluate(function () {
      return {
        hash: location.hash,
        calls: (window.__confirmCalls || []).slice(),
        picker: !!document.getElementById('trial-picker'),
        title: document.getElementById('title') ? document.getElementById('title').textContent : ''
      };
    });
    assert.ok(trialReturnHashKept(view.hash), label + ' keeps checkout=success&trial=1&session_id after refresh');
    assert.deepStrictEqual(view.calls[0], 'cs_test_trialconfirm001', label + ' re-runs confirmTrialCheckoutReturn');
    assert.strictEqual(view.picker, false, label + ' does not open the trial picker');
    assert.strictEqual(view.title, 'Account');
  }

  // First Account paint keeps the trial return hash, and refresh re-confirms instead of opening the picker.
  const refreshKeepsConfirm = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: { httpStatus: 200, status: 'pending' },
    confirmDelay: 50,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await refreshKeepsConfirm.waitForSelector('#checkout-note');
  await refreshKeepsConfirm.waitForFunction(function () {
    return window.__confirmCalls && window.__confirmCalls[0] === 'cs_test_trialconfirm001' && document.getElementById('account-card');
  });
  const firstPaint = await refreshKeepsConfirm.evaluate(function () {
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      note: document.getElementById('checkout-note') ? document.getElementById('checkout-note').textContent : ''
    };
  });
  assert.ok(trialReturnHashKept(firstPaint.hash), 'first Account paint keeps checkout=success&trial=1&session_id');
  assert.strictEqual(firstPaint.picker, false, 'first Account paint does not open the trial picker');
  assert.ok(firstPaint.note.indexOf('trial') !== -1, 'first Account paint stays on the confirming trial state');
  await resumeConfirmAfterRefresh(refreshKeepsConfirm, 'refresh after first Account paint');
  await refreshKeepsConfirm.close();

  // Leaving Account and coming back while unsettled restores the trial return hash.
  const navKeepsConfirm = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: { httpStatus: 200, status: 'pending' },
    confirmDelay: 50,
    url: URL + '#/account?checkout=success&trial=1&session_id=cs_test_trialconfirm001'
  });
  await navKeepsConfirm.waitForSelector('#checkout-note');
  await navKeepsConfirm.waitForFunction(function () {
    return window.__confirmCalls && window.__confirmCalls[0] === 'cs_test_trialconfirm001' && document.getElementById('account-card');
  });
  await navKeepsConfirm.evaluate(function () { location.hash = '#/subscriptions'; });
  await navKeepsConfirm.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return location.hash.indexOf('#/account') === 0 && note && !document.getElementById('trial-picker') && document.getElementById('account-card');
  });
  const afterLeave = await navKeepsConfirm.evaluate(function () {
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      note: document.getElementById('checkout-note') ? document.getElementById('checkout-note').textContent : ''
    };
  });
  assert.ok(trialReturnHashKept(afterLeave.hash), 'returning to Account while unsettled restores checkout=success&trial=1&session_id');
  assert.strictEqual(afterLeave.picker, false, 'returning to Account while unsettled does not open the trial picker');
  await navKeepsConfirm.evaluate(function () { location.hash = '#/account'; });
  await navKeepsConfirm.waitForFunction(function () {
    return location.hash.indexOf('checkout=success') !== -1 && location.hash.indexOf('session_id=cs_test_trialconfirm001') !== -1 && document.getElementById('account-card') && !document.getElementById('trial-picker');
  });
  assert.ok(trialReturnHashKept(await navKeepsConfirm.evaluate(function () { return location.hash; })), 'bare #/account while unsettled restores the trial return hash');
  await navKeepsConfirm.waitForSelector('#account-me');
  await navKeepsConfirm.click('#account-me');
  await navKeepsConfirm.waitForFunction(function () {
    var accountMenu = document.getElementById('account-menu');
    return accountMenu && !accountMenu.hidden;
  });
  await navKeepsConfirm.click('#account-menu [data-menu="account"]');
  await navKeepsConfirm.waitForFunction(function () {
    return location.hash.indexOf('session_id=cs_test_trialconfirm001') !== -1 && document.getElementById('account-card') && !document.getElementById('trial-picker');
  });
  assert.ok(trialReturnHashKept(await navKeepsConfirm.evaluate(function () { return location.hash; })), 'Account menu while unsettled keeps checkout=success&trial=1&session_id');
  await resumeConfirmAfterRefresh(navKeepsConfirm, 'refresh after returning to Account');
  await navKeepsConfirm.close();

  // Older checkout returns without session_id still use the in-memory profile read.
  const legacyReturn = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    confirmResult: { httpStatus: 200, status: 'activated', membership: 'trainer' },
    url: URL + '#/account?checkout=success&trial=1'
  });
  await legacyReturn.waitForSelector('#checkout-note');
  await legacyReturn.evaluate(function () {
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer',
        email: 'ada@example.com',
        membership: 'trainer',
        billing_status: 'trialing',
        trial_ends_at: '2027-01-04T12:00:00.000Z',
        access_approved: true,
        display_name: 'Ada Coach',
        stripe_customer_id: 'cus_trial'
      });
    };
  });
  await legacyReturn.waitForFunction(function () { return !document.getElementById('checkout-note') && document.getElementById('account-card'); }, { timeout: 8000 });
  assert.strictEqual(await legacyReturn.evaluate(function () { return (window.__confirmCalls || []).length; }), 0);
  await legacyReturn.close();

  // watchTrialActivation timeout stays on Account and does not reopen the trial picker.
  const watchTimeout = await open({
    clearStorage: true,
    session: trialSession(),
    profile: noneProfile(),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await watchTimeout.waitForSelector('#checkout-note');
  await watchTimeout.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return note && note.textContent === 'Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.' && !document.getElementById('trial-picker');
  }, { timeout: 40000 });
  const timeoutView = await watchTimeout.evaluate(function () {
    var note = document.getElementById('checkout-note');
    return {
      hash: location.hash,
      picker: !!document.getElementById('trial-picker'),
      note: note ? note.textContent : '',
      title: document.getElementById('title').textContent
    };
  });
  assert.ok(timeoutView.hash.indexOf('#/account') === 0, 'activation timeout stays on Account');
  assert.strictEqual(timeoutView.picker, false, 'activation timeout does not reopen the trial picker');
  assert.strictEqual(timeoutView.note, 'Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.');
  assert.strictEqual(timeoutView.title, 'Account');
  await watchTimeout.evaluate(function () { location.hash = '#/subscriptions'; });
  await watchTimeout.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return location.hash.indexOf('#/account') === 0 && note && note.textContent === 'Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.' && !document.getElementById('trial-picker');
  });
  await watchTimeout.close();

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
      title: document.getElementById('title').textContent
    };
  });
  assert.strictEqual(nextAccount.activating, false, 'next account is not held on trial activation');
  assert.strictEqual(nextAccount.picker, false);
  assert.ok(nextAccount.hash.indexOf('#/subscriptions') === 0 || nextAccount.title === 'Change subscription' || nextAccount.hash.indexOf('#/account') === 0);
  await signOutHold.close();

  assert.deepStrictEqual(errs, []);
  console.log('TRIAL SIGNUP UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
