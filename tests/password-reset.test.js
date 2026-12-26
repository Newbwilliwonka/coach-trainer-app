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
assert.ok(src.indexOf("kind: 'recovery-held'") !== -1, 'recovery token_hash is held');
assert.ok(src.indexOf('arrival.tokenHash') !== -1, 'classify uses captured tokenHash');
assert.ok(!/localStorage\.setItem\([^)]*token_hash/.test(src + appSrc), 'token_hash is never stored');
assert.ok(!/sessionStorage\.setItem\([^)]*token_hash/.test(src + appSrc), 'token_hash is never stored in sessionStorage');
assert.ok(appSrc.indexOf('holdUnsentForSignOut()') !== -1, 'shared-phone reset preserves unsent work');
assert.ok(cssSrc.indexOf('.gate .reset-signout-note') !== -1, 'sign-out note styles');
assert.ok(cssSrc.indexOf('text-wrap:wrap') !== -1, 'note wraps on the full inner width');
assert.ok(cssSrc.indexOf('.gate.has-reset-signout .lede{margin-bottom:0}') !== -1, 'lede gap only when the note is shown');

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];
  async function open(cfg) {
    const p = cfg && cfg.isolated ? await (await b.createBrowserContext()).newPage() : await b.newPage();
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
            try {
              if (sessionStorage.getItem('wb.sessionGone') === '1') return Promise.resolve(null);
              var rejectMsg = sessionStorage.getItem('wb.sessionReject');
              if (rejectMsg) return Promise.reject(new Error(rejectMsg));
            } catch (e) {}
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
            try {
              if (sessionStorage.getItem('wb.sessionGone') === '1') return Promise.resolve(null);
              var rejectMsg = sessionStorage.getItem('wb.sessionReject');
              if (rejectMsg) return Promise.reject(new Error(rejectMsg));
            } catch (e) {}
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
            try {
              if (!window.__searchAtSession) window.__searchAtSession = location.search || '';
            } catch (e) {}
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
            if (cfg.hangUpdate) {
              window.__updateCalls = (window.__updateCalls || 0) + 1;
              return new Promise(function (resolve, reject) {
                window.__finishUpdate = function (err) { if (err) reject(new Error(err)); else resolve(true); };
              });
            }
            window.__updateCalls = (window.__updateCalls || 0) + 1;
            window.__order = window.__order || [];
            window.__order.push('updateUser');
            try { window.__holdAtUpdate = localStorage.getItem('wb.signOutHold.v1'); } catch (e) {}
            if (cfg.updateError) {
              var updateErr = new Error(typeof cfg.updateError === 'string' ? cfg.updateError : (cfg.updateError.message || 'Could not update the password.'));
              if (cfg.updateError && cfg.updateError.code) updateErr.code = cfg.updateError.code;
              return Promise.reject(updateErr);
            }
            return Promise.resolve(true);
          };
          v.exchangeHeldRecovery = function () {
            window.__verifyCalls = (window.__verifyCalls || 0) + 1;
            if (cfg.hangVerify) {
              // The server switches the session as soon as the token is verified;
              // the response just has not arrived yet.
              if (cfg.verifySession) cfg.session = cfg.verifySession;
              return new Promise(function (resolve) {
                window.__finishVerify = function () {
                  resolve(cfg.session || null);
                };
              });
            }
            window.__order = window.__order || [];
            window.__order.push('verifyOtp');
            try { window.__holdAtVerify = localStorage.getItem('wb.signOutHold.v1'); } catch (e) {}
            if (cfg.verifyFailOnce && window.__verifyCalls === 1) {
              var once = new Error((cfg.verifyFailOnce && cfg.verifyFailOnce.message) || 'Failed to fetch');
              if (cfg.verifyFailOnce && cfg.verifyFailOnce.code) once.code = cfg.verifyFailOnce.code;
              return Promise.reject(once);
            }
            if (cfg.verifyError) {
              var verifyErr = new Error(typeof cfg.verifyError === 'string' ? cfg.verifyError : (cfg.verifyError.message || 'Email link is invalid or has expired'));
              if (cfg.verifyError && cfg.verifyError.code) verifyErr.code = cfg.verifyError.code;
              return Promise.reject(verifyErr);
            }
            if (cfg.verifySession) cfg.session = cfg.verifySession;
            if (v.dropHeldRecovery) v.dropHeldRecovery();
            return Promise.resolve(cfg.session || cfg.verifySession || null);
          };
          if (cfg.rpcMock) {
            v.accountPull = function () {
              window.__pulls = (window.__pulls || 0) + 1;
              return Promise.resolve({ workouts: [] });
            };
            v.accountImport = function () { return Promise.resolve({}); };
            v.accountPush = function () { return Promise.resolve({}); };
          }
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
  assert.ok((await code.evaluate(() => window.__searchAtSession || '')).indexOf('code=reset-code') !== -1, '?code= is still present when the session is first read');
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

  const NOTE = 'You\'re currently signed into an account on this device. Setting a new password will sign it out.';
  const USER_X = '11111111-1111-4111-8111-111111111111';
  const USER_Y = '22222222-2222-4222-8222-222222222222';
  const heldOut = await open({});
  await heldOut.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await heldOut.goto(URL + '?token_hash=held-token-1&type=recovery&code=keep-code');
  await heldOut.waitForSelector('#new-pass');
  assert.strictEqual(await heldOut.$eval('h2', e => e.textContent), 'Set a new password');
  assert.strictEqual(await heldOut.$('.reset-signout-note'), null, 'signed-out reset does not show the note');
  assert.strictEqual(await heldOut.evaluate(() => location.search.indexOf('token_hash=') === -1 && location.search.indexOf('type=') === -1), true);
  assert.ok((await heldOut.evaluate(() => location.search)).indexOf('code=keep-code') !== -1, 'held cleanup does not strip ?code=');
  assert.strictEqual(await heldOut.evaluate(() => location.hash), '#/reset');
  assert.strictEqual(await heldOut.evaluate(() => localStorage.getItem('wb.recovery')), null, 'held token does not lock recovery');
  assert.strictEqual(await heldOut.evaluate(() => window.WBAuth.heldRecovery && window.WBAuth.heldRecovery()), 'held-token-1');
  assert.ok(!(await heldOut.evaluate(() => {
    var dump = JSON.stringify(localStorage) + JSON.stringify(sessionStorage);
    return dump.indexOf('held-token-1') !== -1 || dump.indexOf('token_hash') !== -1;
  })));
  assert.strictEqual(await heldOut.$eval('#back', e => e.hidden), true);
  assert.strictEqual(await heldOut.evaluate(() => document.documentElement.classList.contains('wb-bare')), true);
  await heldOut.screenshot({ path: '/opt/cursor/artifacts/reset-held-signed-out-390.png' });
  await heldOut.type('#new-pass', 'secret1234');
  await heldOut.type('#confirm-pass', 'secret1234');
  await heldOut.click('[data-auth=update-pass]');
  await heldOut.waitForFunction(() => window.__updated === 'secret1234');
  assert.strictEqual(await heldOut.evaluate(() => window.__verifyCalls), 1);
  assert.deepStrictEqual(await heldOut.evaluate(() => window.__order), ['verifyOtp', 'updateUser']);

  const heldIn = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } }
  });
  await heldIn.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
  await heldIn.evaluateOnNewDocument(function (owner) {
    localStorage.setItem('wb.libraryOwner.v1', owner);
    localStorage.setItem('wb.data.v1', JSON.stringify({
      version: 4,
      workouts: [{ id: 'wo_x', name: 'X workout', items: [{ id: 'ex_1', name: 'Press', sets: 1 }], createdAt: 1, updatedAt: 2 }],
      sessions: [],
      programs: []
    }));
  }, USER_X);
  await heldIn.goto(URL + '?token_hash=held-token-2&type=recovery');
  await heldIn.waitForSelector('#new-pass');
  assert.strictEqual(await heldIn.$eval('.reset-signout-note', e => e.textContent), NOTE);
  assert.strictEqual(await heldIn.$eval('.reset-signout-note', e => e.getAttribute('role')), 'note');
  const noteStyle = await heldIn.$eval('.reset-signout-note', function (el) {
    var s = getComputedStyle(el);
    var field = document.getElementById('new-pass');
    var lede = document.querySelector('.gate .lede');
    var label = document.querySelector('label[for="new-pass"]');
    return {
      bg: s.backgroundColor,
      radius: s.borderRadius,
      left: s.borderLeftColor,
      leftW: s.borderLeftWidth,
      wrap: s.textWrap || s.getPropertyValue('text-wrap'),
      weight: s.fontWeight,
      size: s.fontSize,
      color: s.color,
      width: Math.round(el.getBoundingClientRect().width),
      fieldW: Math.round(field.getBoundingClientRect().width),
      ledeGap: Math.round(el.getBoundingClientRect().top - lede.getBoundingClientRect().bottom),
      labelGap: Math.round(label.getBoundingClientRect().top - el.getBoundingClientRect().bottom),
      ledeMargin: getComputedStyle(lede).marginBottom
    };
  });
  assert.strictEqual(noteStyle.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(noteStyle.radius, '4px');
  assert.strictEqual(noteStyle.leftW, '4px');
  assert.notStrictEqual(noteStyle.wrap, 'balance');
  assert.strictEqual(noteStyle.weight, '600');
  assert.strictEqual(noteStyle.size, '15px');
  assert.strictEqual(noteStyle.color, 'rgb(15, 23, 42)');
  assert.strictEqual(noteStyle.width, noteStyle.fieldW);
  assert.strictEqual(noteStyle.ledeGap, 16);
  assert.strictEqual(noteStyle.labelGap, 16);
  assert.strictEqual(noteStyle.ledeMargin, '0px');
  await heldIn.screenshot({ path: '/opt/cursor/artifacts/reset-held-signed-in-390.png' });
  await heldIn.click('[data-auth=back-signin]');
  await heldIn.waitForFunction(() => document.getElementById('account-card') || location.hash.indexOf('#/account') === 0 || location.hash.indexOf('#/subscriptions') === 0);
  assert.strictEqual(await heldIn.evaluate(() => window.__signedOut || 0), 0, 'abandoning a held token does not sign out');
  assert.strictEqual(await heldIn.evaluate(() => sessionStorage.getItem('wb.testSignedOut')), null);
  assert.strictEqual(await heldIn.evaluate(() => window.WBAuth.heldRecovery()), '');
  assert.strictEqual(await heldIn.evaluate(() => window.WBAuth.recoveryHoldsToken()), false);
  assert.ok(!(await heldIn.evaluate(() => document.body.innerText.indexOf('Sign in') !== -1 && document.querySelector('#acct-email'))));

  const heldSubmit = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'none', intended_plan: null },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } }
  });
  await heldSubmit.evaluateOnNewDocument(function (owner) {
    localStorage.setItem('wb.libraryOwner.v1', owner);
    localStorage.setItem('wb.data.v1', JSON.stringify({
      version: 4,
      workouts: [{ id: 'wo_x', name: 'X workout', items: [{ id: 'ex_1', name: 'Press', sets: 1 }], createdAt: 1, updatedAt: 2 }],
      sessions: [],
      programs: []
    }));
  }, USER_X);
  await heldSubmit.goto(URL + '?token_hash=held-token-3&type=recovery');
  await heldSubmit.waitForSelector('.reset-signout-note');
  await heldSubmit.type('#new-pass', 'secret1234');
  await heldSubmit.type('#confirm-pass', 'secret1234');
  await heldSubmit.click('[data-auth=update-pass]');
  await heldSubmit.waitForFunction(() => window.__updated === 'secret1234');
  assert.deepStrictEqual(await heldSubmit.evaluate(() => window.__order), ['verifyOtp', 'updateUser']);
  assert.strictEqual(await heldSubmit.evaluate(() => window.__holdAtVerify), null, 'holdUnsentForSignOut waits until verifyOtp succeeds');
  assert.ok(await heldSubmit.evaluate((owner) => {
    var raw = window.__holdAtUpdate || '';
    return raw.indexOf(owner) !== -1 && raw.indexOf('wo_x') !== -1;
  }, USER_X), 'holdUnsentForSignOut runs after verifyOtp and before account adopt/sync');

  const heldExpired = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifyError: { code: 'otp_expired', message: 'Email link is invalid or has expired' }
  });
  await heldExpired.goto(URL + '?token_hash=held-token-4&type=recovery');
  await heldExpired.waitForSelector('.reset-signout-note');
  await heldExpired.type('#new-pass', 'secret1234');
  await heldExpired.type('#confirm-pass', 'secret1234');
  await heldExpired.click('[data-auth=update-pass]');
  await heldExpired.waitForFunction((msg) => document.body.innerText.indexOf(msg) !== -1 && !document.querySelector('#new-pass'), {}, INVALID);
  assert.strictEqual(await heldExpired.evaluate(() => window.__signedOut || 0), 0);
  assert.strictEqual(await heldExpired.evaluate(() => localStorage.getItem('wb.recovery')), null);
  assert.strictEqual(await heldExpired.evaluate(() => window.__updated || ''), '');
  assert.strictEqual(await heldExpired.evaluate(() => window.WBAuth.heldRecovery()), '');
  assert.strictEqual(await heldExpired.evaluate(() => window.WBAuth.recoveryHoldsToken()), false);
  const stillX = await heldExpired.evaluate(() => window.WBAuth.session());
  assert.strictEqual(stillX && stillX.user && stillX.user.id, USER_X);

  const heldRefresh = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' }
  });
  await heldRefresh.goto(URL + '?token_hash=held-token-5&type=recovery');
  await heldRefresh.waitForSelector('#new-pass');
  assert.strictEqual(await heldRefresh.evaluate(() => localStorage.getItem('wb.recovery')), null);
  await heldRefresh.reload();
  await heldRefresh.waitForFunction((msg) => document.body.innerText.indexOf(msg) !== -1 && !document.querySelector('#new-pass'), {}, INVALID);
  assert.strictEqual(await heldRefresh.evaluate(() => localStorage.getItem('wb.recovery')), null);
  assert.strictEqual(await heldRefresh.evaluate(() => window.__signedOut || 0), 0);
  assert.ok(!(await heldRefresh.evaluate(() => {
    var dump = JSON.stringify(localStorage) + JSON.stringify(sessionStorage);
    return dump.indexOf('held-token-5') !== -1;
  })));
  const refreshSession = await heldRefresh.evaluate(() => window.WBAuth.session());
  assert.strictEqual(refreshSession && refreshSession.user && refreshSession.user.id, USER_X);

  const heldWeak = await open({
    session: { user: { id: USER_Y, email: 'y@example.com' } },
    profile: none,
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    updateError: { code: 'weak_password', message: 'Password is known to be weak' }
  });
  await heldWeak.goto(URL + '?token_hash=held-token-6&type=recovery');
  await heldWeak.waitForSelector('#new-pass');
  await heldWeak.type('#new-pass', 'secret1234');
  await heldWeak.type('#confirm-pass', 'secret1234');
  await heldWeak.click('[data-auth=update-pass]');
  await heldWeak.waitForFunction(() => document.body.innerText.indexOf('stronger password') !== -1 && document.querySelector('#new-pass'));
  assert.strictEqual(await heldWeak.evaluate(() => window.__verifyCalls), 1);
  assert.strictEqual(await heldWeak.evaluate(() => localStorage.getItem('wb.recovery')), '1');
  await heldWeak.evaluate(() => { window.__updated = ''; });
  await heldWeak.click('[data-auth=update-pass]');
  await heldWeak.waitForFunction(() => window.__updateCalls === 2);
  assert.strictEqual(await heldWeak.evaluate(() => window.__verifyCalls), 1, 'retry after verifyOtp calls only updateUser');

  const heldSame = await open({
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    updateError: { code: 'same_password', message: 'New password should be different from the old password.' }
  });
  await heldSame.goto(URL + '?token_hash=held-token-7&type=recovery');
  await heldSame.waitForSelector('#new-pass');
  await heldSame.type('#new-pass', 'secret1234');
  await heldSame.type('#confirm-pass', 'secret1234');
  await heldSame.click('[data-auth=update-pass]');
  await heldSame.waitForFunction(() => document.body.innerText.indexOf('different password') !== -1 && document.querySelector('#new-pass'));
  await heldSame.click('[data-auth=update-pass]');
  await heldSame.waitForFunction(() => window.__updateCalls === 2);
  assert.strictEqual(await heldSame.evaluate(() => window.__verifyCalls), 1);

  const heldRetry = await open({
    verifyFailOnce: { message: 'Failed to fetch' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    profile: none
  });
  await heldRetry.goto(URL + '?token_hash=held-token-8&type=recovery');
  await heldRetry.waitForSelector('#new-pass');
  await heldRetry.type('#new-pass', 'secret1234');
  await heldRetry.type('#confirm-pass', 'secret1234');
  await heldRetry.click('[data-auth=update-pass]');
  await heldRetry.waitForFunction(() => document.querySelector('#new-pass') && document.body.innerText.indexOf('Try again') !== -1);
  assert.strictEqual(await heldRetry.evaluate(() => window.WBAuth.heldRecovery && window.WBAuth.heldRecovery()), 'held-token-8');
  assert.strictEqual(await heldRetry.evaluate(() => localStorage.getItem('wb.recovery')), null);
  await heldRetry.click('[data-auth=update-pass]');
  await heldRetry.waitForFunction(() => window.__updated === 'secret1234');
  assert.strictEqual(await heldRetry.evaluate(() => window.__verifyCalls), 2);

  const heldRate = await open({
    verifyError: { code: 'over_request_rate_limit', message: 'Request rate limit reached' }
  });
  await heldRate.goto(URL + '?token_hash=held-token-9&type=recovery');
  await heldRate.waitForSelector('#new-pass');
  await heldRate.type('#new-pass', 'secret1234');
  await heldRate.type('#confirm-pass', 'secret1234');
  await heldRate.click('[data-auth=update-pass]');
  await heldRate.waitForFunction(() => document.querySelector('#new-pass') && document.body.innerText.indexOf('Too many attempts') !== -1);
  assert.strictEqual(await heldRate.evaluate(() => window.WBAuth.heldRecovery && window.WBAuth.heldRecovery()), 'held-token-9');


  // Fix 1: Back to sign in is disabled and ignored while Update password is submitting.
  const busyBack = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    hangUpdate: true
  });
  await busyBack.goto(URL + '?token_hash=held-token-10&type=recovery');
  await busyBack.waitForSelector('.reset-signout-note');
  assert.strictEqual(await busyBack.$eval('[data-auth=back-signin]', e => e.disabled), false);
  await busyBack.type('#new-pass', 'secret1234');
  await busyBack.type('#confirm-pass', 'secret1234');
  await busyBack.click('[data-auth=update-pass]');
  await busyBack.waitForFunction(() => window.__updateCalls === 1);
  assert.strictEqual(await busyBack.$eval('[data-auth=back-signin]', e => e.disabled), true, 'Back to sign in is disabled while submitting');
  assert.strictEqual(await busyBack.$eval('[data-auth=update-pass]', e => e.disabled), true);
  const busyHash = await busyBack.evaluate(() => location.hash);
  await busyBack.$eval('[data-auth=back-signin]', e => e.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await new Promise(r => setTimeout(r, 300));
  assert.strictEqual(await busyBack.evaluate(() => location.hash), busyHash, 'Back to sign in is ignored while submitting');
  assert.ok(await busyBack.$('#new-pass'), 'reset form stays while submitting');
  assert.strictEqual(await busyBack.evaluate(() => window.WBAuth.recoveryHoldsToken()), false);
  await busyBack.evaluate(() => window.__finishUpdate());
  await busyBack.waitForFunction(() => !document.querySelector('#new-pass'));
  assert.strictEqual(await busyBack.evaluate(() => localStorage.getItem('wb.recovery')), null, 'reset finished instead of being abandoned mid-submit');
  assert.ok(!(await busyBack.$('#acct-email')), 'reset was not abandoned to the sign-in form');
  assert.strictEqual(await busyBack.evaluate(() => window.__signedOut || 0), 0);
  const busyBackFail = await open({
    verifyFailOnce: { message: 'Failed to fetch' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    profile: none
  });
  await busyBackFail.goto(URL + '?token_hash=held-token-11&type=recovery');
  await busyBackFail.waitForSelector('#new-pass');
  await busyBackFail.type('#new-pass', 'secret1234');
  await busyBackFail.type('#confirm-pass', 'secret1234');
  await busyBackFail.click('[data-auth=update-pass]');
  await busyBackFail.waitForFunction(() => document.querySelector('#new-pass') && document.body.innerText.indexOf('Try again') !== -1);
  assert.strictEqual(await busyBackFail.$eval('[data-auth=back-signin]', e => e.disabled), false, 'Back to sign in is enabled again after a failed submit');
  await busyBackFail.click('[data-auth=back-signin]');
  await busyBackFail.waitForFunction(() => !document.querySelector('#new-pass'));

  // Fix 2: a background account sync during the held exchange cannot adopt Account Y and wipe Account X's unsent work.
  const seedX = function (owner) {
    localStorage.setItem('wb.libraryOwner.v1', owner);
    localStorage.setItem('wb.data.v1', JSON.stringify({
      version: 4,
      workouts: [{ id: 'wo_x', name: 'X workout', items: [{ id: 'ex_1', name: 'Press', sets: 1 }], createdAt: 1, updatedAt: 2 }],
      sessions: [],
      programs: []
    }));
  };
  const raceSync = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    hangVerify: true,
    rpcMock: true,
    isolated: true
  });
  await raceSync.evaluateOnNewDocument(seedX, USER_X);
  await raceSync.goto(URL + '?token_hash=held-token-12&type=recovery');
  await raceSync.waitForSelector('.reset-signout-note');
  await raceSync.type('#new-pass', 'secret1234');
  await raceSync.type('#confirm-pass', 'secret1234');
  await raceSync.click('[data-auth=update-pass]');
  await raceSync.waitForFunction(() => typeof window.__finishVerify === 'function');
  const pullsBefore = await raceSync.evaluate(() => window.__pulls || 0);
  await raceSync.evaluate(() => {
    window.__wbLibraryResumeMs = 0;
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
  });
  await new Promise(r => setTimeout(r, 500));
  assert.strictEqual(await raceSync.evaluate(() => window.__pulls || 0), pullsBefore, 'background sync is paused while the held reset link is exchanged');
  assert.strictEqual(await raceSync.evaluate(() => localStorage.getItem('wb.libraryOwner.v1')), USER_X, 'background sync does not adopt the new account mid-exchange');
  await raceSync.evaluate(() => window.__finishVerify());
  await raceSync.waitForFunction(() => window.__updated === 'secret1234');
  assert.ok(await raceSync.evaluate((owner) => {
    var raw = window.__holdAtUpdate || '';
    return raw.indexOf(owner) !== -1 && raw.indexOf('wo_x') !== -1;
  }, USER_X), 'Account X unsent work is held after a background sync tried to run mid-exchange');

  // Fix 3: Account X's session expired while the reset form was open; the hold still uses the saved local owner.
  const goneSession = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    isolated: true
  });
  await goneSession.evaluateOnNewDocument(seedX, USER_X);
  await goneSession.goto(URL + '?token_hash=held-token-13&type=recovery');
  await goneSession.waitForSelector('.reset-signout-note');
  await goneSession.evaluate(() => sessionStorage.setItem('wb.sessionGone', '1'));
  await goneSession.type('#new-pass', 'secret1234');
  await goneSession.type('#confirm-pass', 'secret1234');
  await goneSession.click('[data-auth=update-pass]');
  await goneSession.waitForFunction(() => window.__updated === 'secret1234');
  assert.ok(await goneSession.evaluate((owner) => {
    var raw = window.__holdAtUpdate || '';
    return raw.indexOf(owner) !== -1 && raw.indexOf('wo_x') !== -1;
  }, USER_X), 'expired Account X session still holds its unsent work via the saved owner');

  // Fix 4: a failed pre-exchange session read keeps the held link and completes the reset.
  const readFail = await open({
    session: { user: { id: USER_X, email: 'x@example.com' } },
    profile: { id: USER_X, membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Xavier' },
    verifySession: { user: { id: USER_Y, email: 'y@example.com' } },
    isolated: true
  });
  await readFail.evaluateOnNewDocument(seedX, USER_X);
  await readFail.goto(URL + '?token_hash=held-token-14&type=recovery');
  await readFail.waitForSelector('.reset-signout-note');
  await readFail.evaluate(() => sessionStorage.setItem('wb.sessionReject', 'Auth session missing!'));
  await readFail.type('#new-pass', 'secret1234');
  await readFail.type('#confirm-pass', 'secret1234');
  await readFail.click('[data-auth=update-pass]');
  await readFail.waitForFunction(() => window.__updated === 'secret1234' || document.body.innerText.indexOf('invalid or has expired') !== -1);
  assert.strictEqual(await readFail.evaluate(() => document.body.innerText.indexOf('invalid or has expired') !== -1), false, 'failed session read does not mark the held link invalid');
  assert.strictEqual(await readFail.evaluate(() => window.__verifyCalls), 1, 'held link is still exchanged after a failed session read');
  assert.strictEqual(await readFail.evaluate(() => window.__updated), 'secret1234');
  assert.ok(await readFail.evaluate((owner) => {
    var raw = window.__holdAtUpdate || '';
    return raw.indexOf(owner) !== -1 && raw.indexOf('wo_x') !== -1;
  }, USER_X), 'failed session read still holds Account X unsent work');

  const signupToken = await open({
    session: { user: { id: USER_X, email: 'ada@example.com' } },
    profile: none
  });
  await signupToken.goto(URL + '?token_hash=signup-token&type=signup');
  await signupToken.waitForFunction(() => document.body.innerText.indexOf('Set a new password') === -1);
  assert.ok(!(await signupToken.$('#new-pass')));

  assert.deepStrictEqual(errs, []);
  console.log('PASSWORD RESET OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
