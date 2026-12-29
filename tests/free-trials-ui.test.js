// Front-end 2-week Trainer / Master Trainer trial screens.
// node tests/free-trials-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;
const appSrc = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
assert.ok(appSrc.indexOf('Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.') !== -1, 'legacy trial activation timeout stays on Account');
assert.ok(/if \(tries > 40\) \{\s*holdUnsettled\(shown\);/.test(appSrc), 'legacy trial activation timeout does not route to the trial picker');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

function baseProfile(extra) {
  return Object.assign({
    id: 'payer',
    email: 'ada@example.com',
    membership: 'none',
    intended_plan: null,
    access_approved: true,
    display_name: 'Ada Coach',
    billing_status: null,
    stripe_customer_id: null,
    complimentary: false,
    trial_ends_at: null,
    trial_rejected_at: null,
    had_trainer_tier: false
  }, extra || {});
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const errs = [];

  async function open(opts) {
    const page = await browser.newPage();
    page.on('pageerror', function (e) { errs.push(String(e)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    page.__hits = [];
    await page.setRequestInterception(true);
    page.on('request', function (req) {
      var url = req.url();
      if (/checkout\.stripe\.com|billing\.stripe\.com|invoice\.stripe\.com/.test(url)) {
        page.__hits.push(url);
        req.abort('aborted');
        return;
      }
      req.continue();
    });
    await stubAuth(page, {
      session: opts.signedOut ? null : { user: { id: 'payer', email: 'ada@example.com' } },
      profile: opts.signedOut ? null : (opts.profile || baseProfile())
    });
    await page.evaluateOnNewDocument(function (keepTrial) {
      if (keepTrial) return;
      try {
        sessionStorage.removeItem('wb.trial.flow');
        sessionStorage.removeItem('wb.trial.pick');
        localStorage.removeItem('wb.trial.flow');
        localStorage.removeItem('wb.trial.pick');
      } catch (e) {}
    }, String(opts.url || URL).indexOf('trial=1') !== -1);
    await page.goto(opts.url || URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(function () {
      if (!window.WBAuth) return;
      window.WBAuth.myConnection = function () { return Promise.resolve(null); };
      window.WBAuth.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      window.WBAuth.clientInfo = function () { return Promise.resolve(null); };
      window.WBAuth.betaPricing = function () { return Promise.resolve(true); };
    });
    return page;
  }

  async function waitHit(page, url) {
    var start = Date.now();
    while (Date.now() - start < 8000) {
      if (page.__hits.indexOf(url) !== -1) return;
      await new Promise(function (resolve) { setTimeout(resolve, 40); });
    }
    throw new Error('no navigation to ' + url + ' saw ' + page.__hits.join(' | '));
  }

  const signedOutJoin = await open({ signedOut: true, url: URL + '?trial=1' });
  await signedOutJoin.waitForSelector('[data-auth="up"]');
  const signedOutJoinView = await signedOutJoin.evaluate(function () {
    return {
      hash: location.hash,
      search: location.search,
      heading: document.querySelector('h2').textContent,
      lede: document.querySelector('.trial-callout') ? document.querySelector('.trial-callout').textContent : '',
      button: document.querySelector('[data-auth="up"]').textContent,
      invite: !!document.getElementById('invite-code'),
      picker: !!document.getElementById('trial-picker'),
      title: document.getElementById('title').textContent,
      landing: getComputedStyle(document.getElementById('landing')).display
    };
  });
  assert.strictEqual(signedOutJoinView.hash, '#/join');
  assert.ok(signedOutJoinView.search.indexOf('trial=1') !== -1);
  assert.strictEqual(signedOutJoinView.heading, 'Create your account');
  assert.strictEqual(signedOutJoinView.lede, 'Your 2-week free trial. Cancel anytime before it ends.');
  assert.strictEqual(signedOutJoinView.button, 'Create account / redeem trial');
  assert.strictEqual(signedOutJoinView.invite, false);
  assert.strictEqual(signedOutJoinView.picker, false);
  assert.strictEqual(signedOutJoinView.title, '2-week free trial');
  assert.strictEqual(signedOutJoinView.landing, 'none');
  await signedOutJoin.screenshot({ path: OUT + '/trial-create-account.png', fullPage: true });
  await signedOutJoin.close();

  const picker = await open({
    profile: baseProfile({ membership: 'none' }),
    url: URL + '?trial=1'
  });
  await picker.waitForSelector('#trial-picker');
  const pickerView = await picker.evaluate(function () {
    var callout = document.querySelector('#trial-picker .trial-callout');
    var heading = document.querySelector('#trial-picker h2');
    var beta = document.querySelector('#trial-picker .beta-note');
    var trainer = document.querySelector('#trial-picker article.plan.recommended');
    var master = document.querySelector('#trial-picker article.plan:not(.recommended)');
    var pill = document.querySelector('#trial-picker .pill');
    var badge = document.querySelector('#trial-picker .hub-badge');
    var foot = document.querySelector('#trial-picker .foot');
    var tiles = document.querySelectorAll('#r5-bg .r5-tile');
    return {
      heading: heading.textContent,
      lede: callout ? callout.textContent : '',
      beta: beta.textContent,
      names: Array.prototype.map.call(document.querySelectorAll('#trial-picker article.plan h3'), function (el) { return el.textContent; }),
      after: Array.prototype.map.call(document.querySelectorAll('#trial-picker .after-trial'), function (el) { return el.textContent; }),
      buttons: Array.prototype.map.call(document.querySelectorAll('#trial-picker [data-trial-plan]'), function (el) {
        return el.getAttribute('data-trial-plan') + ':' + el.textContent;
      }),
      foot: foot.textContent,
      footColor: getComputedStyle(foot).color,
      signin: !!document.getElementById('trial-signin'),
      text: document.querySelector('#trial-picker').innerText,
      radius: getComputedStyle(trainer).borderRadius,
      trainerBorder: getComputedStyle(trainer).borderTopWidth + ' ' + getComputedStyle(trainer).borderTopColor,
      trainerBg: getComputedStyle(trainer).backgroundColor,
      masterBorder: getComputedStyle(master).borderTopWidth,
      masterBg: getComputedStyle(master).backgroundColor,
      pillRadius: pill ? getComputedStyle(pill).borderRadius : '',
      badgeRadius: badge ? getComputedStyle(badge).borderRadius : '',
      btnRadius: getComputedStyle(document.querySelector('#trial-picker [data-trial-plan]')).borderRadius,
      headingGap: Math.round(callout.getBoundingClientRect().top - heading.getBoundingClientRect().bottom),
      betaGap: Math.round(beta.getBoundingClientRect().top - callout.getBoundingClientRect().bottom),
      calloutWrap: getComputedStyle(callout).textWrap || getComputedStyle(callout).getPropertyValue('text-wrap'),
      calloutMax: getComputedStyle(callout).maxWidth,
      r5: document.body.classList.contains('r5-page') && !!document.getElementById('r5-bg'),
      tiles: tiles.length,
      flipped: document.querySelectorAll('#r5-bg .r5-tile.flip').length,
      faded: document.querySelectorAll('#r5-bg .r5-tile.fade').length,
      trialBg: !!document.getElementById('trial-bg'),
      landing: getComputedStyle(document.getElementById('landing')).display
    };
  });
  assert.strictEqual(pickerView.heading, 'Choose how you want to train');
  assert.strictEqual(pickerView.lede, 'Pay nothing during your trial. Cancel at any time.');
  assert.strictEqual(pickerView.beta, 'Lifetime beta pricing for the first 100 subscribers');
  assert.deepStrictEqual(pickerView.names, ['Trainer', 'Master Trainer']);
  assert.deepStrictEqual(pickerView.after, ['After your 2-week free trial', 'After your 2-week free trial']);
  assert.deepStrictEqual(pickerView.buttons, ['trainer:Start 2-week free trial', 'master_trainer:Start 2-week free trial']);
  assert.strictEqual(pickerView.foot, "You'll enter your card on Stripe Checkout.");
  assert.strictEqual(pickerView.footColor, 'rgb(55, 65, 81)');
  assert.strictEqual(pickerView.signin, false);
  assert.ok(pickerView.text.indexOf('Invite up to 15 clients and enthusiasts') !== -1);
  assert.ok(pickerView.text.indexOf('Get found in the Trainer Hub by clients who have trained with a coach') !== -1);
  assert.ok(pickerView.text.indexOf('Create group speed and agility drills') !== -1);
  assert.ok(pickerView.text.indexOf('TRAINER HUB') !== -1 || pickerView.text.indexOf('Trainer Hub') !== -1);
  assert.strictEqual(pickerView.text.indexOf('Coming soon'), -1);
  assert.strictEqual(pickerView.text.indexOf('Free Client'), -1);
  assert.strictEqual(pickerView.text.indexOf('Choose Enthusiast'), -1);
  assert.strictEqual(pickerView.text.indexOf('Change subscription'), -1);
  assert.strictEqual(pickerView.text.indexOf('Manage subscription'), -1);
  assert.strictEqual(pickerView.radius, '4px');
  assert.strictEqual(pickerView.trainerBorder, '2px rgb(37, 99, 235)');
  assert.ok(pickerView.trainerBg.indexOf('243, 244, 246') !== -1);
  assert.strictEqual(pickerView.masterBorder, '1px');
  assert.ok(pickerView.masterBg.indexOf('243, 244, 246') !== -1);
  assert.strictEqual(pickerView.pillRadius, '4px');
  assert.strictEqual(pickerView.badgeRadius, '4px');
  assert.strictEqual(pickerView.btnRadius, '4px');
  assert.strictEqual(pickerView.headingGap, 16);
  assert.strictEqual(pickerView.betaGap, 18);
  assert.notStrictEqual(pickerView.calloutWrap, 'balance');
  assert.ok(pickerView.calloutMax === 'none' || pickerView.calloutMax === '');
  assert.strictEqual(pickerView.r5, true);
  assert.ok(pickerView.tiles >= 1);
  assert.strictEqual(pickerView.trialBg, false);
  assert.strictEqual(pickerView.landing, 'none');
  await picker.screenshot({ path: OUT + '/trial-picker-signed-in.png', fullPage: true });

  await picker.evaluate(function () {
    window.__trialCheckout = [];
    window.WBAuth.startTrialCheckout = function (plan) {
      window.__trialCheckout.push(plan);
      return new Promise(function () {});
    };
  });
  await picker.click('[data-trial-plan=trainer]');
  await picker.waitForFunction(function () { return window.__trialCheckout && window.__trialCheckout[0] === 'trainer'; });
  await picker.close();

  const pickerAuth = await open({ signedOut: true, url: URL + '?trial=1#/join' });
  await pickerAuth.waitForSelector('[data-auth="up"]');
  await pickerAuth.click('[data-auth="switch"]');
  await pickerAuth.waitForFunction(function () {
    return location.hash === '#/signin' && location.search.indexOf('trial=1') !== -1 && document.querySelector('[data-auth="in"]');
  });
  await pickerAuth.evaluate(function () {
    window.__trialCheckout = [];
    window.WBAuth.signIn = function () { return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } }); };
    window.WBAuth.session = function () { return Promise.resolve({ user: { id: 'payer', email: 'ada@example.com' } }); };
    window.WBAuth.profile = function () {
      return Promise.resolve({ id: 'payer', email: 'ada@example.com', membership: 'none', intended_plan: null, access_approved: true, billing_status: null });
    };
    window.WBAuth.startTrialCheckout = function (plan) {
      window.__trialCheckout.push(plan);
      return new Promise(function () {});
    };
  });
  await pickerAuth.$eval('#acct-email', function (el) { el.value = 'ada@example.com'; });
  await pickerAuth.$eval('#acct-pass', function (el) { el.value = 'correct horse battery'; });
  await pickerAuth.click('[data-auth="in"]');
  await pickerAuth.waitForSelector('#trial-picker');
  const afterTrialSignIn = await pickerAuth.evaluate(function () {
    return {
      hash: location.hash,
      search: location.search,
      title: document.getElementById('title').textContent,
      text: document.body.innerText,
      invite: !!document.getElementById('invite-code'),
      buttons: Array.prototype.map.call(document.querySelectorAll('#trial-picker [data-trial-plan]'), function (el) {
        return el.getAttribute('data-trial-plan') + ':' + el.textContent;
      }),
      checkout: window.__trialCheckout.slice()
    };
  });
  assert.strictEqual(afterTrialSignIn.search.indexOf('trial=1') !== -1, true);
  assert.ok(afterTrialSignIn.hash === '' || afterTrialSignIn.hash === '#');
  assert.strictEqual(afterTrialSignIn.title, '2-week free trial');
  assert.strictEqual(afterTrialSignIn.invite, false);
  assert.deepStrictEqual(afterTrialSignIn.buttons, ['trainer:Start 2-week free trial', 'master_trainer:Start 2-week free trial']);
  assert.strictEqual(afterTrialSignIn.text.indexOf('Free Client'), -1);
  assert.strictEqual(afterTrialSignIn.text.indexOf('Change subscription'), -1);
  assert.strictEqual(afterTrialSignIn.text.indexOf('Manage subscription'), -1);
  assert.ok(afterTrialSignIn.text.indexOf('Pay nothing during your trial. Cancel at any time.') !== -1);
  assert.deepStrictEqual(afterTrialSignIn.checkout, []);
  await pickerAuth.click('[data-trial-plan=trainer]');
  await pickerAuth.waitForFunction(function () { return window.__trialCheckout && window.__trialCheckout[0] === 'trainer'; });
  await pickerAuth.close();

  const signinLink = await open({ signedOut: true, url: URL + '?trial=1' });
  await signinLink.waitForSelector('[data-auth="switch"]');
  await signinLink.click('[data-auth="switch"]');
  await signinLink.waitForFunction(function () { return location.hash === '#/signin' && location.search.indexOf('trial=1') !== -1; });
  await signinLink.close();

  const signedPicker = await open({
    profile: baseProfile({ membership: 'enthusiast', intended_plan: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_e' }),
    url: URL + '?trial=1'
  });
  await signedPicker.waitForSelector('#trial-picker');
  const signedView = await signedPicker.evaluate(function () {
    return {
      signin: !!document.getElementById('trial-signin'),
      nav: !document.getElementById('nav-links').hidden,
      bar: getComputedStyle(document.getElementById('app-bar')).display !== 'none',
      names: Array.prototype.map.call(document.querySelectorAll('#trial-picker article.plan h3'), function (el) { return el.textContent; }),
      title: document.getElementById('title').textContent,
      text: document.body.innerText
    };
  });
  assert.strictEqual(signedView.signin, false);
  assert.strictEqual(signedView.nav, true);
  assert.strictEqual(signedView.bar, true);
  assert.deepStrictEqual(signedView.names, ['Trainer', 'Master Trainer']);
  assert.strictEqual(signedView.title, '2-week free trial');
  assert.strictEqual(signedView.text.indexOf('Change subscription'), -1);
  assert.strictEqual(signedView.text.indexOf('Manage subscription'), -1);
  assert.strictEqual(signedView.text.indexOf('Free Client'), -1);
  await signedPicker.evaluate(function () {
    window.__started = [];
    window.WBAuth.startTrialCheckout = function (plan) {
      window.__started.push(plan);
      return Promise.resolve({ started: true, trial: true, membership: plan, trial_ends_at: '2027-01-04T12:00:00.000Z' });
    };
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'trainer', billing_status: 'trialing',
        trial_ends_at: '2027-01-04T12:00:00.000Z', access_approved: true, display_name: 'Ada Coach',
        stripe_customer_id: 'cus_e'
      });
    };
  });
  await signedPicker.click('[data-trial-plan=master_trainer]');
  await signedPicker.waitForFunction(function () {
    return window.__started[0] === 'master_trainer' && location.hash.indexOf('#/account') === 0;
  });
  await signedPicker.close();

  const repeat = await open({
    profile: baseProfile({ membership: 'free_client' }),
    url: URL + '?trial=1'
  });
  await repeat.waitForSelector('[data-trial-plan=trainer]');
  await repeat.evaluate(function () {
    window.WBAuth.startTrialCheckout = function () {
      var err = new Error('Free trials are one per person and card. You can subscribe as a paid member instead.');
      err.code = 'trial_already_used';
      return Promise.reject(err);
    };
  });
  await repeat.click('[data-trial-plan=trainer]');
  await repeat.waitForSelector('#trial-repeat');
  const repeatView = await repeat.evaluate(function () {
    return {
      title: document.querySelector('#trial-repeat h2').textContent,
      body: document.querySelector('#trial-repeat p').textContent,
      button: document.getElementById('trial-paid-plan').textContent,
      back: document.getElementById('trial-repeat-back').textContent,
      radius: getComputedStyle(document.querySelector('.trial-notice')).borderRadius,
      bg: !!document.getElementById('trial-bg'),
      bgHeight: document.getElementById('trial-bg').style.height,
      scrollHeight: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
      scrollY: window.scrollY,
      barShown: getComputedStyle(document.querySelector('header.bar')).display !== 'none',
      barTitle: document.querySelector('header.bar h1').textContent
    };
  });
  assert.strictEqual(repeatView.title, 'Free trial already used');
  assert.strictEqual(repeatView.body, 'Free trials are one per person and card. You can subscribe as a paid member instead.');
  assert.strictEqual(repeatView.button, 'Subscribe as a paid member');
  assert.strictEqual(repeatView.back, 'Go back');
  assert.strictEqual(repeatView.radius, '4px');
  assert.strictEqual(repeatView.bg, true);
  // Signed-in member keeps the top bar, which must have a non-blank title.
  assert.strictEqual(repeatView.barShown, true);
  assert.strictEqual(repeatView.barTitle, 'Free trial');
  // Background layer shrinks back from the tall picker: no empty scroll space.
  assert.strictEqual(repeatView.bgHeight, repeatView.viewport + 'px');
  assert.ok(repeatView.scrollHeight <= repeatView.viewport, 'repeat notice scrollHeight ' + repeatView.scrollHeight);
  assert.strictEqual(repeatView.scrollY, 0);
  await repeat.screenshot({ path: OUT + '/trial-repeat-signed-in.png' });
  await repeat.click('#trial-paid-plan');
  await repeat.waitForFunction(function () {
    return location.hash === '#/subscriptions' && document.querySelectorAll('#app article.plan').length === 4;
  });
  await repeat.close();

  const settings = await open({
    profile: baseProfile({
      membership: 'trainer',
      intended_plan: 'trainer',
      billing_status: 'trialing',
      stripe_customer_id: 'cus_trial',
      trial_ends_at: '2027-01-04T12:00:00.000Z'
    }),
    url: URL + '#/account/settings'
  });
  await settings.waitForSelector('#trial-end-now');
  const settingsView = await settings.evaluate(function () {
    return {
      line: document.getElementById('settings-plan-line').textContent,
      upgrade: document.getElementById('settings-upgrade').textContent,
      rows: Array.prototype.map.call(document.querySelectorAll('#account-settings > .settings-row'), function (el) { return el.id; }),
      promptText: document.getElementById('trial-prompt').innerText,
      button: document.getElementById('trial-end-now').textContent,
      radius: getComputedStyle(document.getElementById('settings-plan')).borderRadius,
      billing: document.getElementById('account-billing').innerText,
      appearance: document.getElementById('settings-appearance').innerText,
      bg: !!document.getElementById('trial-bg')
    };
  });
  assert.strictEqual(settingsView.line, 'Trainer · 2-week free trial · Ends Jan 4');
  assert.strictEqual(settingsView.upgrade, 'Change subscription');
  assert.deepStrictEqual(settingsView.rows, ['settings-plan', 'settings-appearance', 'account-billing', 'settings-rules', 'settings-download', 'settings-delete']);
  assert.ok(settingsView.promptText.indexOf('Become one of the first 100 at the lifetime Beta price.') !== -1);
  assert.ok(settingsView.promptText.indexOf('Spots are first-come when payment clears.') !== -1);
  assert.strictEqual(settingsView.button, 'End trial & pay now');
  assert.strictEqual(settingsView.radius, '4px');
  assert.ok(settingsView.billing.indexOf('Manage billing') !== -1);
  assert.ok(settingsView.billing.indexOf('Payment method, invoices, and plan billing') !== -1);
  assert.ok(settingsView.appearance.indexOf('Coming soon') !== -1);
  assert.strictEqual(settingsView.bg, true);
  await settings.screenshot({ path: OUT + '/trial-settings.png', fullPage: true });

  await settings.evaluate(function () {
    window.__endCalls = 0;
    var gate = {};
    gate.p = new Promise(function (resolve) { gate.resolve = resolve; });
    window.__endGate = gate;
    window.WBAuth.endTrialNow = function () {
      window.__endCalls += 1;
      return gate.p;
    };
  });
  await settings.click('#trial-end-now');
  await settings.waitForFunction(function () {
    var btn = document.getElementById('trial-end-now');
    return window.__endCalls === 1 && btn && btn.getAttribute('aria-busy') === 'true';
  });
  await settings.$eval('#trial-end-now', function (btn) { btn.click(); });
  assert.strictEqual(await settings.evaluate(function () { return window.__endCalls; }), 1);
  await settings.evaluate(function () {
    window.__endGate.resolve({ status: 'ok', membership: 'trainer', billing_status: 'active', beta_locked: true });
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'trainer', billing_status: 'active',
        stripe_customer_id: 'cus_trial', access_approved: true, display_name: 'Ada Coach', beta_locked: true
      });
    };
  });
  await settings.waitForFunction(function () {
    return document.getElementById('settings-plan-line').textContent.indexOf('2-week free trial') === -1
      && !document.getElementById('trial-end-now');
  });
  await settings.close();

  const payFail = await open({
    profile: baseProfile({
      membership: 'master_trainer',
      billing_status: 'trialing',
      stripe_customer_id: 'cus_trial',
      trial_ends_at: '2027-01-04T12:00:00.000Z'
    }),
    url: URL + '#/account/settings'
  });
  await payFail.waitForSelector('#trial-end-now');
  assert.strictEqual(await payFail.$eval('#settings-plan-line', function (el) { return el.textContent; }), 'Master Trainer · 2-week free trial · Ends Jan 4');
  await payFail.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed' }); };
  });
  await payFail.click('#trial-end-now');
  await payFail.waitForSelector('#plan-note');
  assert.ok((await payFail.$eval('#plan-note', function (el) { return el.textContent; })).indexOf("didn't go through") !== -1);
  await payFail.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'requires_action', url: 'https://invoice.stripe.com/i/trial' }); };
  });
  await payFail.click('#trial-end-now');
  await waitHit(payFail, 'https://invoice.stripe.com/i/trial');
  await payFail.close();

  const mid = await open({
    profile: baseProfile({
      membership: 'trainer',
      billing_status: 'trialing',
      stripe_customer_id: 'cus_trial',
      trial_ends_at: '2027-01-04T12:00:00.000Z'
    }),
    url: URL + '#/subscriptions'
  });
  await mid.waitForSelector('#switch-enthusiast');
  assert.deepStrictEqual(await mid.$$eval('#app article.plan h3', function (els) { return els.map(function (el) { return el.textContent; }); }), [
    'Free Client', 'Enthusiast', 'Trainer', 'Master Trainer'
  ]);
  await mid.click('#switch-enthusiast');
  await mid.waitForSelector('#plan-note');
  assert.strictEqual(await mid.$eval('#plan-note', function (el) { return el.textContent; }), 'Cancel your trial first to switch to Enthusiast.');
  assert.strictEqual(await mid.$('#plan-switch'), null);
  await mid.evaluate(function () {
    window.__switch = [];
    window.WBAuth.changePlan = function (plan) {
      window.__switch.push(plan);
      return Promise.resolve({ status: 'ok', membership: plan, billing_status: 'trialing', trial_ends_at: '2027-01-04T12:00:00.000Z' });
    };
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'master_trainer', billing_status: 'trialing',
        stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z', access_approved: true, display_name: 'Ada Coach'
      });
    };
  });
  await mid.click('#switch-master_trainer');
  await mid.waitForSelector('#plan-switch');
  assert.ok((await mid.$eval('#plan-switch-body', function (el) { return el.textContent; })).indexOf('Nothing is charged today') !== -1);
  await mid.click('#plan-switch-yes');
  await mid.waitForFunction(function () { return window.__switch[0] === 'master_trainer' && document.getElementById('current-plan'); });
  await mid.close();

  const activating = await open({
    profile: baseProfile({ membership: 'none', billing_status: null }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await activating.waitForSelector('#checkout-note');
  assert.strictEqual(await activating.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  await activating.screenshot({ path: OUT + '/trial-activating.png' });
  await activating.evaluate(function () {
    window.__polls = 0;
    window.WBAuth.profile = function () {
      window.__polls += 1;
      if (window.__polls < 3) {
        return Promise.resolve({
          id: 'payer', email: 'ada@example.com', membership: 'none', billing_status: null,
          access_approved: true, display_name: 'Ada Coach'
        });
      }
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'trainer', billing_status: 'trialing',
        trial_ends_at: '2027-01-04T12:00:00.000Z', access_approved: true, display_name: 'Ada Coach',
        stripe_customer_id: 'cus_trial'
      });
    };
  });
  await activating.waitForFunction(function () { return window.__polls >= 3; }, { timeout: 8000 });
  await activating.close();

  const rejected = await open({
    profile: baseProfile({ membership: 'none', billing_status: null }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await rejected.waitForSelector('#checkout-note');
  await rejected.evaluate(function () {
    window.WBAuth.profile = function () {
      return Promise.resolve({
        id: 'payer', email: 'ada@example.com', membership: 'none', billing_status: null,
        trial_rejected_at: '2026-12-21T14:00:00.000Z', access_approved: true, display_name: 'Ada Coach'
      });
    };
  });
  await rejected.waitForSelector('#trial-repeat', { timeout: 8000 });
  assert.strictEqual(await rejected.$eval('#trial-repeat h2', function (el) { return el.textContent; }), 'Free trial already used');
  // Brand-new account with no membership yet: bare signed-out look, matching the approved mockup.
  const rejectedView = await rejected.evaluate(function () {
    return {
      back: document.getElementById('trial-repeat-back').textContent,
      barShown: getComputedStyle(document.querySelector('header.bar')).display !== 'none',
      pad: getComputedStyle(document.querySelector('main')).paddingTop,
      scrollHeight: document.documentElement.scrollHeight,
      viewport: window.innerHeight
    };
  });
  assert.strictEqual(rejectedView.back, 'Back to sign in');
  assert.strictEqual(rejectedView.barShown, false);
  assert.strictEqual(rejectedView.pad, '32px');
  assert.ok(rejectedView.scrollHeight <= rejectedView.viewport);
  await rejected.close();

  // Brand-new account (no membership) blocked by 409 on the long trial picker.
  const repeatNone = await open({
    profile: baseProfile({ membership: 'none' }),
    url: URL + '?trial=1'
  });
  await repeatNone.waitForSelector('[data-trial-plan=trainer]');
  await repeatNone.evaluate(function () {
    window.WBAuth.startTrialCheckout = function () {
      var err = new Error('Free trials are one per person and card. You can subscribe as a paid member instead.');
      err.code = 'trial_already_used';
      return Promise.reject(err);
    };
    window.scrollTo(0, 300);
  });
  await repeatNone.click('[data-trial-plan=trainer]');
  await repeatNone.waitForSelector('#trial-repeat');
  const repeatNoneView = await repeatNone.evaluate(function () {
    return {
      back: document.getElementById('trial-repeat-back').textContent,
      barShown: getComputedStyle(document.querySelector('header.bar')).display !== 'none',
      pad: getComputedStyle(document.querySelector('main')).paddingTop,
      bgHeight: document.getElementById('trial-bg').style.height,
      scrollHeight: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
      scrollY: window.scrollY
    };
  });
  assert.strictEqual(repeatNoneView.back, 'Back to sign in');
  assert.strictEqual(repeatNoneView.barShown, false);
  assert.strictEqual(repeatNoneView.pad, '32px');
  assert.strictEqual(repeatNoneView.bgHeight, repeatNoneView.viewport + 'px');
  assert.ok(repeatNoneView.scrollHeight <= repeatNoneView.viewport, 'repeat notice scrollHeight ' + repeatNoneView.scrollHeight);
  assert.strictEqual(repeatNoneView.scrollY, 0);
  await repeatNone.close();

  const paid = await open({
    profile: baseProfile({ membership: 'none' }),
    url: URL + '#/subscriptions'
  });
  await paid.waitForSelector('[data-plan=enthusiast]');
  const paidView = await paid.evaluate(function () {
    return {
      names: Array.prototype.map.call(document.querySelectorAll('#app article.plan h3'), function (el) { return el.textContent; }),
      buttons: Array.prototype.map.call(document.querySelectorAll('[data-plan]'), function (el) { return el.textContent; }),
      foot: document.querySelector('.foot').textContent,
      lede: document.querySelector('.lede').textContent,
      trialBtn: !!document.querySelector('[data-trial-plan]')
    };
  });
  assert.deepStrictEqual(paidView.names, ['Free Client', 'Enthusiast', 'Trainer', 'Master Trainer']);
  assert.deepStrictEqual(paidView.buttons, ['Subscribe', 'Subscribe', 'Subscribe']);
  assert.strictEqual(paidView.foot, "You'll finish payment on Stripe Checkout.");
  assert.strictEqual(paidView.lede, 'Every plan is defined by what you can do, now and as the next features arrive.');
  assert.strictEqual(paidView.trialBtn, false);
  await paid.close();

  const paidSettings = await open({
    profile: baseProfile({
      membership: 'trainer',
      billing_status: 'active',
      stripe_customer_id: 'cus_paid'
    }),
    url: URL + '#/account/settings'
  });
  await paidSettings.waitForSelector('#settings-plan-line');
  assert.strictEqual(await paidSettings.$eval('#settings-plan-line', function (el) { return el.textContent; }), 'Trainer · $19.99 / month');
  assert.strictEqual(await paidSettings.$('#trial-end-now'), null);
  assert.strictEqual(await paidSettings.$('#trial-prompt'), null);
  await paidSettings.close();

  const paidReturn = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'active', stripe_customer_id: 'cus_paid' }),
    url: URL + '#/account?checkout=success'
  });
  await paidReturn.waitForSelector('#checkout-note');
  assert.strictEqual(await paidReturn.$eval('#checkout-note', function (el) { return el.textContent; }), 'Payment received, your plan is activating.');
  await paidReturn.close();


  // ---- Bugbot Round 1 fixes ----
  const Bill = require('../billing.js');
  assert.deepStrictEqual(Bill.switchOutcome({ status: 'payment_failed', trial_ended: true }, 'x'), { status: 'payment_failed', trial_ended: true });
  assert.deepStrictEqual(Bill.switchOutcome({ status: 'payment_failed' }, 'x'), { status: 'payment_failed' });

  // R1-4 + R1-7: failed signed-in trial start clears busy and shows the error on the picker.
  const busy = await open({
    profile: baseProfile({ membership: 'enthusiast', intended_plan: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_e' }),
    url: URL + '?trial=1'
  });
  await busy.waitForSelector('[data-trial-plan=trainer]');
  await busy.evaluate(function () {
    window.__trialCalls = 0;
    window.WBAuth.startTrialCheckout = function () { window.__trialCalls += 1; return Promise.reject(new Error('nope')); };
  });
  await busy.click('[data-trial-plan=trainer]');
  await busy.waitForSelector('#trial-picker #plan-note');
  assert.strictEqual(await busy.$eval('#trial-picker #plan-note', function (el) { return el.textContent; }), 'Checkout could not be started. Please try again.');
  await busy.waitForFunction(function () {
    var b = document.querySelector('[data-trial-plan=trainer]');
    return b && !b.disabled && b.textContent === 'Start 2-week free trial';
  });
  await busy.click('[data-trial-plan=master_trainer]');
  await busy.waitForFunction(function () { return window.__trialCalls === 2; });
  await busy.close();

  // R1-5: once the profile is trialing, the activating notice is gone even with checkout=success&trial=1.
  const settled = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', trial_ends_at: '2027-01-04T12:00:00.000Z', stripe_customer_id: 'cus_t' }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await settled.waitForSelector('#account-card');
  await new Promise(function (resolve) { setTimeout(resolve, 1500); });
  assert.strictEqual(await settled.$('#checkout-note'), null);
  await settled.reload({ waitUntil: 'domcontentloaded' });
  await settled.waitForSelector('#account-card');
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.strictEqual(await settled.$('#checkout-note'), null);
  await settled.close();

  const pendingStill = await open({
    profile: baseProfile({ membership: 'none', billing_status: null }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await pendingStill.waitForSelector('#checkout-note');
  assert.strictEqual(await pendingStill.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  await pendingStill.close();

  // R1-6: leaving the repeat-trial notice clears its flag, so later pages lose trial styling and bare chrome.
  const leave = await open({
    profile: baseProfile({ membership: 'none', billing_status: null, trial_rejected_at: '2026-12-21T14:00:00.000Z' }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await leave.waitForSelector('#trial-repeat');
  assert.strictEqual(await leave.evaluate(function () { return document.body.classList.contains('trial-page'); }), true);
  await leave.evaluate(function () { location.hash = '#/subscriptions'; });
  await leave.waitForFunction(function () { return !document.getElementById('trial-repeat') && location.hash.indexOf('subscriptions') !== -1; });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  const leaveView = await leave.evaluate(function () {
    return { trial: document.body.classList.contains('trial-page'), bare: document.documentElement.classList.contains('wb-bare'), bg: !!document.getElementById('trial-bg') };
  });
  assert.deepStrictEqual(leaveView, { trial: false, bare: false, bg: false });
  await leave.close();

  // R1-2: failed charge that already ended the trial says so; a declined card keeps "still active".
  const ended = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z' }),
    url: URL + '#/account/settings'
  });
  await ended.waitForSelector('#trial-end-now');
  await ended.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed', trial_ended: true }); };
  });
  await ended.click('#trial-end-now');
  await ended.waitForSelector('#plan-note');
  assert.ok((await ended.$eval('#plan-note', function (el) { return el.textContent; })).indexOf('Your trial has ended') !== -1);
  await ended.close();

  const stillActive = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z' }),
    url: URL + '#/account/settings'
  });
  await stillActive.waitForSelector('#trial-end-now');
  await stillActive.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed' }); };
  });
  await stillActive.click('#trial-end-now');
  await stillActive.waitForSelector('#plan-note');
  assert.strictEqual(await stillActive.$eval('#plan-note', function (el) { return el.textContent; }), "Your payment didn't go through. Your trial is still active.");
  await stillActive.close();


  // R2-3: an Enthusiast still active (trial grant not landed) keeps the activating notice.
  const enthPending = await open({
    profile: baseProfile({ membership: 'enthusiast', intended_plan: 'enthusiast', billing_status: 'active', stripe_customer_id: 'cus_e' }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await enthPending.waitForSelector('#checkout-note');
  assert.strictEqual(await enthPending.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  await enthPending.close();

  const canceledPending = await open({
    profile: baseProfile({ membership: 'none', billing_status: 'canceled', stripe_customer_id: 'cus_c' }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await canceledPending.waitForSelector('#checkout-note');
  assert.strictEqual(await canceledPending.$eval('#checkout-note', function (el) { return el.textContent; }), 'Your 2-week free trial is activating.');
  await canceledPending.close();

  const converted = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'active', stripe_customer_id: 'cus_t' }),
    url: URL + '#/account?checkout=success&trial=1'
  });
  await converted.waitForSelector('#account-card');
  await new Promise(function (resolve) { setTimeout(resolve, 1000); });
  assert.strictEqual(await converted.$('#checkout-note'), null);
  await converted.close();

  // R2-4: ended-trial refresh removes the trial prompt even while the profile still says trialing.
  const stale = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z' }),
    url: URL + '#/account/settings'
  });
  await stale.waitForSelector('#trial-end-now');
  await stale.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed', trial_ended: true }); };
  });
  await stale.click('#trial-end-now');
  await stale.waitForSelector('#plan-note');
  await stale.waitForFunction(function () { return !document.getElementById('trial-end-now') && !document.getElementById('trial-prompt'); }, { timeout: 5000 });
  assert.ok((await stale.$eval('#plan-note', function (el) { return el.textContent; })).indexOf('Your trial has ended') !== -1);
  assert.strictEqual((await stale.$eval('#settings-plan-line', function (el) { return el.textContent; })).indexOf('2-week free trial'), -1);
  await stale.close();


  // R3-2: ended trial locally while profile still says trialing shows "Trial ended", not a monthly price.
  const endedLine = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z' }),
    url: URL + '#/account/settings'
  });
  await endedLine.waitForSelector('#trial-end-now');
  await endedLine.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed', trial_ended: true }); };
  });
  await endedLine.click('#trial-end-now');
  await endedLine.waitForSelector('#plan-note');
  await endedLine.waitForFunction(function () { return !document.getElementById('trial-end-now') && !document.getElementById('trial-prompt'); }, { timeout: 5000 });
  const endedLineText = await endedLine.$eval('#settings-plan-line', function (el) { return el.textContent; });
  assert.strictEqual(endedLineText, 'Trainer · Trial ended');
  assert.strictEqual(endedLineText.indexOf('/ month'), -1);
  assert.ok(await endedLine.$('#account-billing'), 'Manage billing stays available');
  await endedLine.close();


  // R4: ended trial locally with a scheduled cancel_at still reads exactly "Trainer · Trial ended" (no Ends date).
  const endedCancel = await open({
    profile: baseProfile({ membership: 'trainer', billing_status: 'trialing', stripe_customer_id: 'cus_trial', trial_ends_at: '2027-01-04T12:00:00.000Z', cancel_at: '2027-02-01T12:00:00.000Z' }),
    url: URL + '#/account/settings'
  });
  await endedCancel.waitForSelector('#trial-end-now');
  await endedCancel.evaluate(function () {
    window.WBAuth.endTrialNow = function () { return Promise.resolve({ status: 'payment_failed', trial_ended: true }); };
  });
  await endedCancel.click('#trial-end-now');
  await endedCancel.waitForSelector('#plan-note');
  await endedCancel.waitForFunction(function () { return !document.getElementById('trial-end-now') && !document.getElementById('trial-prompt'); }, { timeout: 5000 });
  const endedCancelText = await endedCancel.$eval('#settings-plan-line', function (el) { return el.textContent; });
  assert.strictEqual(endedCancelText, 'Trainer · Trial ended');
  assert.strictEqual(endedCancelText.indexOf('Ends'), -1);
  await endedCancel.close();

  assert.deepStrictEqual(errs, []);
  console.log('FREE TRIALS UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
