// Forgot-password and recovery-link screens. node tests/password-reset.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const SENT = 'If that email has an account, a reset link is on its way. Check your inbox and spam.';
const INVALID = 'This reset link is invalid or has expired.';
const src = fs.readFileSync(path.join(__dirname, '../auth.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '../style.css'), 'utf8');
assert.ok(/function r5Batch7Kind\(/.test(appSrc), 'Batch 7 chrome sync is present');
assert.ok(/page === 'reset'\) return 'reset'/.test(appSrc), 'reset page takes the r5 background');
assert.ok(/body\.r5-reset \.gate input/.test(cssSrc), 'reset fields are scoped to the reset page');
assert.ok(cssSrc.indexOf('body.r5-reset .gate button.pri') !== -1, 'reset primary button is scoped');
assert.ok(!/body\.r5-page \.gate input/.test(cssSrc), 'signin join and forgot fields stay unscoped from r5-page');
assert.ok(src.indexOf('resetPasswordForEmail') !== -1, 'resetPasswordForEmail');
assert.ok(src.indexOf('redirectTo: REDIRECT') !== -1, 'reset uses the shared redirect');
assert.ok(src.indexOf("emailRedirectTo: REDIRECT + '?type=signup'") !== -1, 'confirm link keeps its type');
assert.ok(src.indexOf("var REDIRECT = 'https://coachtrainerapp.com/';") !== -1, 'redirect URL');
assert.ok(src.indexOf('updateUser({ password: password })') !== -1, 'updateUser');

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];
  async function open(cfg) {
    const p = await b.newPage();
    p.on('pageerror', e => errs.push(String(e)));
    await p.setViewport({ width: 412, height: 915, isMobile: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(function (cfg) {
      var current;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: function () { return current; },
        set: function (v) {
          if (v) v.TURNSTILE_SITE_KEY = '';
          try {
        if (!sessionStorage.getItem('wb.testReady')) localStorage.removeItem('wb.recovery');
        sessionStorage.setItem('wb.testReady', '1');
      } catch (e) {}
      window.__resetSource = String(v.requestPasswordReset || '');
          v.freshSession = function () {
            try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
            return Promise.resolve(cfg.session || null);
          };
          v.session = function () {
            if (cfg.consumeCode && !window.__consumed) {
              window.__consumed = true;
              try {
                var u = new URL(location.href);
                u.searchParams.delete('code');
                history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + (u.hash || ''));
              } catch (e) {}
            }
            if (cfg.clearHash && !window.__cleared) {
              window.__cleared = true;
              try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
            }
            try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
            var reads = 0;
            try { reads = Number(sessionStorage.getItem('wb.sessionReads') || '0') || 0; } catch (e) {}
            reads += 1;
            try { sessionStorage.setItem('wb.sessionReads', String(reads)); } catch (e) {}
            // A background workout sync also reads the session, so a fixed
            // read number is not the reload. The test marks the next read.
            try {
              if (sessionStorage.getItem('wb.failNext') === '1') {
                sessionStorage.removeItem('wb.failNext');
                return Promise.reject(new Error('Failed to fetch'));
              }
            } catch (e) {}
            if (cfg.failSessionRead && reads === cfg.failSessionRead) return Promise.reject(new Error('Failed to fetch'));
            return Promise.resolve(cfg.session || null);
          };
          v.profile = function () { return Promise.resolve(cfg.profile == null ? null : cfg.profile); };
          v.signOut = function () {
            window.__signedOut = (window.__signedOut || 0) + 1;
            try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
            cfg.session = null;
            return Promise.resolve();
          };
          v.requestPasswordReset = function (email) {
            window.__reset = window.__reset || [];
            window.__reset.push(email);
            if (cfg.resetError) return Promise.reject(new Error(cfg.resetError));
            return Promise.resolve(true);
          };
          v.updatePassword = function (password) {
            window.__updated = password;
            if (cfg.updateError) return Promise.reject(new Error(cfg.updateError));
            return Promise.resolve(true);
          };
          current = v;
        }
      });
    }, cfg || {});
    return p;
  }

  const forgot = await open({});
  await forgot.goto(URL + '#/signin');
  await forgot.waitForSelector('[data-auth=forgot]');
  assert.strictEqual(await forgot.$eval('h2', e => e.textContent), 'Sign in');
  assert.strictEqual(await forgot.$('#invite-code'), null, 'sign in has no invite code');
  assert.ok(await forgot.$('[data-auth=switch]'), 'create account stays on sign in');
  assert.strictEqual(await forgot.$eval('#back', e => e.hidden), true);
  await forgot.click('[data-auth=switch]');
  await forgot.waitForFunction(() => location.hash === '#/join' && document.querySelector('h2').textContent === 'Create your account');
  assert.ok(await forgot.$('#invite-code'), 'create account keeps the invite code');
  assert.ok(!(await forgot.$('[data-auth=forgot]')), 'create account does not gain forgot password');
  await forgot.click('[data-auth=switch]');
  await forgot.waitForSelector('[data-auth=forgot]');
  await forgot.click('[data-auth=forgot]');
  await forgot.waitForFunction(() => location.hash === '#/forgot' && document.querySelector('h2').textContent === 'Forgot password');
  assert.strictEqual(await forgot.$eval('#back', e => e.hidden), true);
  await forgot.click('[data-auth=send-reset]');
  await forgot.waitForFunction(() => document.body.innerText.indexOf('Enter your email.') !== -1);
  assert.deepStrictEqual(await forgot.evaluate(() => window.__reset || []), []);
  await forgot.type('#reset-email', 'ada@example.com');
  await forgot.evaluate(() => { window.__reset = []; });
  await forgot.click('[data-auth=send-reset]');
  await forgot.waitForFunction((sent) => document.querySelector('h2').textContent === 'Check your email' && document.body.innerText.indexOf(sent) !== -1, {}, SENT);
  assert.deepStrictEqual(await forgot.evaluate(() => window.__reset), ['ada@example.com']);
  assert.ok((await forgot.evaluate(() => window.__resetSource)).indexOf('resetPasswordForEmail') !== -1);
  assert.ok(!(await forgot.evaluate(() => document.body.innerText.indexOf('ada@example.com') !== -1)), 'confirmation must not reveal the address');
  await forgot.screenshot({ path: '/opt/cursor/artifacts/forgot_password_sent.png' });
  await forgot.click('[data-auth=back-signin]');
  await forgot.waitForFunction(() => location.hash === '#/signin' && document.querySelector('h2').textContent === 'Sign in');

  const hidden = await open({ resetError: 'User not found' });
  await hidden.goto(URL + '#/forgot');
  await hidden.waitForSelector('#reset-email');
  await hidden.type('#reset-email', 'missing@example.com');
  await hidden.click('[data-auth=send-reset]');
  await hidden.waitForFunction((sent) => document.body.innerText.indexOf(sent) !== -1 && document.body.innerText.indexOf('User not found') === -1, {}, SENT);

  const badEmail = await open({ resetError: 'Unable to validate email address: invalid format' });
  await badEmail.goto(URL + '#/forgot');
  await badEmail.waitForSelector('#reset-email');
  await badEmail.type('#reset-email', 'a@b');
  await badEmail.click('[data-auth=send-reset]');
  await badEmail.waitForFunction(() => document.body.innerText.indexOf('Enter a valid email.') !== -1);
  assert.deepStrictEqual(await badEmail.evaluate(() => window.__reset), ['a@b']);

  const offline = await open({ resetError: 'Failed to fetch' });
  await offline.goto(URL + '#/forgot');
  await offline.waitForSelector('#reset-email');
  await offline.type('#reset-email', 'ada@example.com');
  await offline.click('[data-auth=send-reset]');
  await offline.waitForFunction(() => document.body.innerText.indexOf('Could not send the reset link.') !== -1 && document.querySelector('#reset-email'));

  const expired = await open({});
  await expired.goto(URL + '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expired.waitForFunction((msg) => {
    var h = document.querySelector('h2');
    return h && h.textContent === 'Set a new password' && document.body.innerText.indexOf(msg) !== -1 && location.hash === '#/reset';
  }, {}, INVALID);
  assert.strictEqual(await expired.evaluate(() => location.hash.indexOf('access_token') === -1 && location.hash.indexOf('error=') === -1), true);
  await expired.click('[data-auth=forgot]');
  await expired.waitForFunction(() => location.hash === '#/forgot' && document.querySelector('#reset-email'));

  const code = await open({});
  await code.goto(URL + '?code=reset-code');
  await code.waitForFunction((msg) => document.body.innerText.indexOf(msg) !== -1 && location.hash === '#/reset', {}, INVALID);
  assert.notStrictEqual(await code.$eval('h2', e => e.textContent), 'Sign in');
  await code.screenshot({ path: '/opt/cursor/artifacts/reset_link_expired.png' });

  const none = { membership: 'none', intended_plan: null };
  const setPass = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true
  });
  await setPass.goto(URL + '#access_token=abc&refresh_token=def&type=recovery');
  await setPass.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await setPass.waitForSelector('#new-pass');
  assert.strictEqual(await setPass.$eval('h2', e => e.textContent), 'Set a new password');
  assert.strictEqual(await setPass.evaluate(() => document.body.classList.contains('r5-page') && document.body.classList.contains('r5-reset') && !!document.getElementById('r5-bg')), true);
  assert.strictEqual(await setPass.$eval('#new-pass', e => getComputedStyle(e).borderRadius), '4px');
  assert.strictEqual(await setPass.$eval('[data-auth=update-pass]', e => getComputedStyle(e).borderRadius), '4px');
  assert.strictEqual(await setPass.$eval('.gate .lede', e => getComputedStyle(e).color), 'rgb(55, 65, 81)');
  await setPass.screenshot({ path: '/opt/cursor/artifacts/reset-link-still-works-390.png' });
  assert.strictEqual(await setPass.$eval('#back', e => e.hidden), true);
  assert.strictEqual(await setPass.evaluate(() => location.hash), '#/reset');
  await setPass.screenshot({ path: '/opt/cursor/artifacts/set_new_password.png' });
  async function fill(a, b) {
    await setPass.evaluate((a, b) => {
      document.getElementById('new-pass').value = a;
      document.getElementById('confirm-pass').value = b;
    }, a, b);
  }
  await fill('short', 'short');
  await setPass.click('[data-auth=update-pass]');
  await setPass.waitForFunction(() => document.body.innerText.indexOf('at least 10 characters') !== -1);
  assert.strictEqual(await setPass.evaluate(() => window.__updated || ''), '');
  await fill('secret1234', 'secret99');
  await setPass.click('[data-auth=update-pass]');
  await setPass.waitForFunction(() => document.body.innerText.indexOf('do not match') !== -1);
  await fill('secret1234', 'secret1234');
  await setPass.evaluate(() => {
    window.__sawUpdated = false;
    new MutationObserver(function () {
      if (document.body.innerText.indexOf('Password updated') !== -1) window.__sawUpdated = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await setPass.click('[data-auth=update-pass]');
  await setPass.waitForFunction(() => location.hash === '#/subscriptions' && document.body.innerText.indexOf('Choose how you want to train') !== -1 && !document.querySelector('[data-a=new]'));
  assert.strictEqual(await setPass.evaluate(() => window.__updated), 'secret1234');
  assert.strictEqual(await setPass.evaluate(() => window.__sawUpdated), true);
  await setPass.screenshot({ path: '/opt/cursor/artifacts/password_updated_subscriptions.png' });

  const home = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: { membership: 'enthusiast', intended_plan: 'enthusiast', display_name: 'Ada' },
    clearHash: true
  });
  await home.goto(URL + '#access_token=abc&refresh_token=def&type=recovery');
  await home.waitForSelector('#new-pass');
  await home.type('#new-pass', 'secret1234');
  await home.type('#confirm-pass', 'secret1234');
  await home.click('[data-auth=update-pass]');
  await home.waitForSelector('#account-card');
  assert.strictEqual(await home.evaluate(() => location.hash), '#/account');

  const confirm = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    consumeCode: true
  });
  await confirm.goto(URL + '?code=confirm-code');
  await confirm.waitForFunction(() => location.hash === '#/subscriptions' && document.body.innerText.indexOf('Choose how you want to train') !== -1);
  assert.ok(!(await confirm.evaluate(() => document.body.innerText.indexOf('Set a new password') !== -1 && document.querySelector('#new-pass'))));

  const signupLink = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    consumeCode: true
  });
  await signupLink.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await signupLink.goto(URL + '?type=signup&code=confirm-code');
  await signupLink.waitForFunction(() => location.hash === '#/subscriptions' && document.body.innerText.indexOf('Choose how you want to train') !== -1 && document.body.innerText.indexOf('Set a new password') === -1 && document.body.innerText.indexOf('invalid or has expired') === -1);
  await signupLink.screenshot({ path: '/opt/cursor/artifacts/confirm-email-lands-on-plan-390.png' });

  const signupHash = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true
  });
  await signupHash.goto(URL + '#access_token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig&refresh_token=def&type=signup');
  await signupHash.waitForFunction(() => location.hash === '#/subscriptions' && document.body.innerText.indexOf('Set a new password') === -1);

  const signupMiss = await open({});
  await signupMiss.goto(URL + '?type=signup&code=confirm-code');
  await signupMiss.waitForFunction(() => {
    var h = document.querySelector('h2');
    return location.hash === '#/signin' && h && h.textContent === 'Sign in' && document.body.innerText.indexOf('Set a new password') === -1 && document.body.innerText.indexOf('invalid or has expired') === -1;
  });

  const weak = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true,
    updateError: 'Password should be at least 8 characters'
  });
  await weak.goto(URL + '#type=recovery');
  await weak.waitForSelector('#new-pass');
  await weak.type('#new-pass', 'secret1234');
  await weak.type('#confirm-pass', 'secret1234');
  await weak.click('[data-auth=update-pass]');
  await weak.waitForFunction(() => document.body.innerText.indexOf('at least 8 characters') !== -1 && document.querySelector('#new-pass'));

  const leave = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true
  });
  await leave.goto(URL + '#type=recovery');
  await leave.waitForSelector('[data-auth=back-signin]');
  await leave.evaluate(function () {
    history.replaceState(null, '', location.pathname + '?code=leave-code&type=recovery&token_hash=leave-token' + location.hash);
  });
  await leave.click('[data-auth=back-signin]');
  await leave.waitForFunction(function () {
    var search = location.search || '';
    var heading = document.querySelector('h2');
    return location.hash === '#/signin'
      && search.indexOf('code=') === -1
      && search.indexOf('token_hash=') === -1
      && search.indexOf('type=') === -1
      && heading && heading.textContent === 'Sign in'
      && document.body.innerText.indexOf('Set a new password') === -1
      && document.body.innerText.indexOf('Checking your link') === -1;
  });
  assert.strictEqual(await leave.evaluate(() => window.__signedOut || Number(sessionStorage.getItem('wb.testSignedOut') || 0)), 1);
  assert.strictEqual(await leave.evaluate(() => localStorage.getItem('wb.recovery')), null);
  await leave.evaluate(() => { location.hash = '#/workouts'; });
  await leave.waitForFunction(() => {
    var hash = location.hash;
    var home = hash === '' || hash === '#' || hash === '#/workouts' || hash === '#/signin';
    return home && !document.querySelector('[data-a=new]') && sessionStorage.getItem('wb.testSignedOut') === '1';
  });

  const again = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true
  });
  await again.goto(URL + '#type=recovery');
  await again.waitForSelector('#new-pass');
  assert.strictEqual(await again.evaluate(() => localStorage.getItem('wb.recovery')), '1');
  await again.evaluate(() => { location.hash = '#/workouts'; });
  await again.waitForFunction(() => location.hash === '#/reset' && document.querySelector('#new-pass') && !document.querySelector('[data-a=new]'));
  await again.reload();
  await again.waitForSelector('#new-pass');
  assert.strictEqual(await again.$eval('h2', e => e.textContent), 'Set a new password');
  assert.ok(await again.$('[data-auth=update-pass]:not([disabled])'));
  assert.ok(!(await again.evaluate(() => document.body.innerText.indexOf('Checking your link') !== -1)));

  const UNREAD = 'Could not check your reset link. Try again.';
  const flaky = await open({
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'ada@example.com' } },
    profile: none,
    clearHash: true
  });
  await flaky.goto(URL + '#type=recovery');
  await flaky.waitForSelector('#new-pass');
  await flaky.evaluate(function () { sessionStorage.setItem('wb.failNext', '1'); });
  await flaky.reload();
  await flaky.waitForFunction((msg) => document.body.innerText.indexOf(msg) !== -1 && !document.querySelector('#new-pass') && !document.querySelector('[data-a=new]'), {}, UNREAD);
  assert.strictEqual(await flaky.evaluate(() => localStorage.getItem('wb.recovery')), '1');
  assert.ok(await flaky.evaluate(() => document.body.innerText.indexOf('invalid or has expired') === -1));
  await flaky.evaluate(() => { location.hash = '#/workouts'; });
  await flaky.waitForFunction((msg) => location.hash === '#/reset' && document.body.innerText.indexOf(msg) !== -1 && !document.querySelector('[data-a=new]'), {}, UNREAD);
  await flaky.click('[data-auth=retry-reset]');
  await flaky.waitForSelector('#new-pass');
  assert.strictEqual(await flaky.evaluate(() => localStorage.getItem('wb.recovery')), '1');
  assert.ok(!(await flaky.$('[data-a=new]')));

  const bare = await open({});
  await bare.goto(URL + '#/reset');
  await bare.waitForFunction((msg) => document.body.innerText.indexOf(msg) !== -1 && document.body.innerText.indexOf('Checking your link') === -1 && !document.querySelector('#new-pass'), {}, INVALID);

  assert.deepStrictEqual(errs, []);
  console.log('PASSWORD RESET OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
