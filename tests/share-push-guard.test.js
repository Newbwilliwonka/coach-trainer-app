// share_push stays off without a real session, and UI tests never reach live Supabase.
// node tests/share-push-guard.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const allow = require('./allow.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const authSrc = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
const allowSrc = fs.readFileSync(path.join(__dirname, 'allow.js'), 'utf8');

assert.ok(appSrc.indexOf('function authenticatedShareSession(session)') !== -1, 'app.js checks for a real share session');
assert.ok(appSrc.indexOf('if (!authenticatedShareSession(session)) return { skipped: true };') !== -1, 'app.js skips share_push without a real session');
assert.ok(appSrc.indexOf('function sharePushDenied(err)') !== -1, 'app.js recognizes denied share_push errors');
assert.ok(appSrc.indexOf('function sharePushAuthExpired(err)') !== -1, 'app.js recognizes expired share_push auth');
assert.ok(appSrc.indexOf('if (sharePushDenied(err))') !== -1, 'share_push error handler stops on denied errors before offline retry');
assert.ok(appSrc.indexOf('if (sharePushDeadAuth(err) || sharePushAuthExpired(err))') !== -1, 'share_push error handler stops on dead or expired auth');
assert.ok(appSrc.indexOf('return refreshAndRetrySharePush(body, gen, expectedUserId || pushShareUser);') !== -1, 'share_push 401 recovery forces one refresh and retries');
assert.ok(appSrc.indexOf('WBAuth.freshSession || WBAuth.session') !== -1, 'share_push reads a refreshable session');
assert.ok(appSrc.indexOf('WBAuth.forceRefreshSession') !== -1, 'share_push 401 recovery forces a real session refresh');
assert.ok(appSrc.indexOf('function sharePushTemporary(err)') !== -1, 'temporary share_push failures stay retryable');
assert.ok(appSrc.indexOf("event === 'TOKEN_REFRESHED'") !== -1, 'TOKEN_REFRESHED retries a pending share push');
assert.ok(appSrc.indexOf("event === 'SIGNED_IN'") !== -1, 'SIGNED_IN resumes sharing after a same-tab sign-in');
assert.ok(appSrc.indexOf("event === 'SIGNED_OUT'") !== -1, 'SIGNED_OUT resets share_push auth state');
assert.ok(appSrc.indexOf('if (pushAuthStopped || !pushAuthDeferred) return;') !== -1, 'TOKEN_REFRESHED does not restart stopped or idle share pushes');
assert.ok(appSrc.indexOf("var pushAuthDeferred = false, pushAuthStopped = false, pushShareUser = '', pushGen = 0;") !== -1, 'share_push keeps retry-later, stopped, last user, and generation state');
assert.ok(appSrc.indexOf('if (pushFlight) { pushPending = true; return; }') !== -1, 'overlapping share_push waits for the in-flight push or refresh');
assert.ok(appSrc.indexOf('var sameUser = !!(nextUser && pushShareUser && nextUser === pushShareUser);') !== -1, 'repeat SIGNED_IN compares the event user with the last known user');
assert.ok(appSrc.indexOf('if (sharePushTemporary(err))') !== -1, 'offline and temporary failures stay retryable');
assert.ok(appSrc.indexOf('resumeSharePushIfNeeded()') !== -1, 'online and visibility resume a deferred share push');
assert.ok(authSrc.indexOf('forceRefreshSession: function ()') !== -1, 'auth can force a session refresh after a rejected token');
assert.ok(authSrc.indexOf("name === 'AuthRetryableFetchError'") !== -1, 'forceRefreshSession treats retryable fetch errors as offline');
assert.ok(authSrc.indexOf("again.error.name === 'AuthRefreshDiscardedError'") !== -1, 'forceRefreshSession rereads the session after a discarded refresh');
assert.ok(appSrc.indexOf("code === '42501'") !== -1, 'denied handler covers Postgres 42501');
assert.ok(authSrc.indexOf('if (!authenticatedShareSession(session)) return { skipped: true };') !== -1, 'pushOwn skips share_push without a real session');
assert.ok(authSrc.indexOf('var read = api.freshSession || api.session;') !== -1, 'pushOwn refreshes the session before share_push');
assert.ok(allowSrc.indexOf('api.pushOwn') !== -1, 'stubAuth stubs pushOwn');
assert.ok(allowSrc.indexOf('Network.setBlockedURLs') !== -1, 'UI helper blocks supabase.co at the network level');
assert.ok(appSrc.indexOf('pushAuthEpoch') === -1, 'share_push no longer tracks an auth epoch');
assert.ok(appSrc.indexOf('pushAuthRefreshFlight') === -1, 'share_push no longer tracks a separate refresh flight');
assert.ok(appSrc.indexOf('pushAuthRefreshTried') === -1, 'share_push no longer tracks a refresh-tried flag');

fs.readdirSync(__dirname).forEach(function (name) {
  if (!/\.js$/.test(name) || name === 'allow.js' || name === 'history-fixture.js') return;
  var src = fs.readFileSync(path.join(__dirname, name), 'utf8');
  if (src.indexOf('puppeteer') === -1) return;
  assert.ok(src.indexOf('blockLiveSupabase') !== -1, name + ' blocks live Supabase');
});

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  if (fs.existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
  return '/usr/local/bin/google-chrome';
}

function workoutData() {
  return JSON.stringify({
    version: 4,
    workouts: [{
      id: 'wo_guard',
      name: 'Guard day',
      items: [{ id: 'ex1', name: 'Squat', sets: 3, weight: { unit: 'lb', value: 95 } }],
      createdAt: 1,
      updatedAt: 5
    }],
    sessions: [],
    programs: []
  });
}

async function installShareStub(page, cfg) {
  await page.evaluateOnNewDocument(function (cfg) {
    window.__pushCalls = [];
    window.__refreshCalls = 0;
    window.__forceRefreshCalls = 0;
    window.__shareReady = false;
    window.__authWatchers = [];
    var session = cfg.session;
    var current;
    if (cfg.offline) {
      window.__wbOnline = false;
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return window.__wbOnline !== false; } });
    }
    function patch(api) {
      if (!api || api.__guardStub) return api;
      api.__guardStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      window.__setShareSession = function (next) { session = next; };
      api.freshSession = function () {
        window.__refreshCalls += 1;
        if (cfg.holdSession && !window.__sessionReleased) {
          return new Promise(function (resolve) {
            window.__sessionWaiters = window.__sessionWaiters || [];
            window.__sessionWaiters.push(resolve);
            window.__releaseSession = function () {
              window.__sessionReleased = true;
              var waiters = window.__sessionWaiters.splice(0);
              waiters.forEach(function (done) { done(session); });
            };
          });
        }
        if (cfg.refresh === 'fail-before-push') {
          var early = new Error('Sign in again');
          early.auth = true;
          return Promise.reject(early);
        }
        if (cfg.refresh === 'offline-retry' && window.__pushCalls.length >= 1) {
          var later = new Error('Sign in again');
          later.auth = true;
          later.name = 'AuthApiError';
          return Promise.reject(later);
        }
        if (cfg.refresh === 'fail' && window.__pushCalls.length >= 1) {
          var failed = new Error('Sign in again');
          failed.auth = true;
          return Promise.reject(failed);
        }
        var shouldRefresh = cfg.refresh === 'ok' && session && session.access_token === 'expired-token';
        if (shouldRefresh) {
          session = {
            user: session.user,
            access_token: 'fresh-token',
            expires_at: Math.floor(Date.now() / 1000) + 3600
          };
        }
        return Promise.resolve(session);
      };
      api.forceRefreshSession = function () {
        window.__forceRefreshCalls = (window.__forceRefreshCalls || 0) + 1;
        if (cfg.refresh === 'offline' || cfg.refresh === 'offline-retry') {
          var offline = new Error('Failed to fetch');
          offline.offline = true;
          offline.name = 'AuthRetryableFetchError';
          return Promise.reject(offline);
        }
        if (cfg.refresh === 'fail' || cfg.refresh === 'fail-before-push') {
          var failed = new Error('Sign in again');
          failed.auth = true;
          return Promise.reject(failed);
        }
        function finish() {
          if (cfg.refresh === 'after-fail' || cfg.refresh === 'ok' || cfg.refresh === 'force' || cfg.refresh === 'hold') {
            session = {
              user: session.user,
              access_token: 'fresh-token',
              expires_at: Math.floor(Date.now() / 1000) + 3600
            };
          }
          return session;
        }
        if (cfg.refresh === 'hold') {
          return new Promise(function (resolve, reject) {
            window.__releaseRefresh = function (fail) {
              if (fail) {
                var failed = new Error('Sign in again');
                failed.auth = true;
                reject(failed);
                return;
              }
              resolve(finish());
            };
          });
        }
        return Promise.resolve(finish());
      };
      api.onAuth = function (fn) {
        if (typeof fn === 'function') {
          window.__authWatchers.push(function (event, nextSession) {
            fn(event, arguments.length > 1 ? nextSession : session);
          });
        }
      };
      api.profile = function () {
        return Promise.resolve({
          id: (session && session.user && session.user.id) || 'guard-user',
          email: 'guard@example.com',
          membership: 'enthusiast',
          intended_plan: 'enthusiast',
          access_approved: true,
          display_name: 'Guard'
        });
      };
      api.shareSetting = function () {
        window.__shareReady = true;
        return Promise.resolve({ on: true, enthusiast: true, linked: false });
      };
      api.pushOwn = function (workouts, sessions, expectedUserId) {
        if (expectedUserId && (!session || !session.user || session.user.id !== expectedUserId)) {
          return Promise.resolve({ stale: true });
        }
        window.__pushCalls.push({
          workouts: workouts,
          sessions: sessions,
          token: session && session.access_token,
          user: session && session.user && session.user.id,
          expectedUserId: expectedUserId || '',
          at: Date.now()
        });
        if (cfg.holdPush && window.__pushCalls.length === 1) {
          return new Promise(function (resolve, reject) {
            window.__releasePush = function (fail) {
              if (fail) {
                var held = new Error(fail.message || 'permission denied for function share_push');
                if (fail.status) held.status = fail.status;
                if (fail.code) held.code = fail.code;
                reject(held);
                return;
              }
              resolve({ ok: true, workouts: (workouts || []).length, sessions: (sessions || []).length });
            };
          });
        }
        if (cfg.pushErrorUntilRefresh && (!session || session.access_token !== 'fresh-token')) {
          var expired = new Error(cfg.pushErrorUntilRefresh.message);
          if (cfg.pushErrorUntilRefresh.status) expired.status = cfg.pushErrorUntilRefresh.status;
          if (cfg.pushErrorUntilRefresh.code) expired.code = cfg.pushErrorUntilRefresh.code;
          return Promise.reject(expired);
        }
        if (cfg.pushError) {
          var err = new Error(cfg.pushError.message);
          if (cfg.pushError.status) err.status = cfg.pushError.status;
          if (cfg.pushError.code) err.code = cfg.pushError.code;
          return Promise.reject(err);
        }
        return Promise.resolve({ ok: true, workouts: (workouts || []).length, sessions: (sessions || []).length });
      };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.accountPull = function () { return Promise.resolve([]); };
      api.programEntries = function () { return Promise.resolve([]); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, cfg);
}

(async () => {
  const browser = await pp.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  async function open(cfg) {
    const page = await browser.newPage();
    await allow.blockLiveSupabase(page);
    const live = [];
    const finished = [];
    const denied = [];
    page.on('request', function (req) {
      if (/supabase\.co/i.test(req.url())) live.push(req.url());
    });
    page.on('requestfinished', function (req) {
      if (/supabase\.co/i.test(req.url())) finished.push(req.url());
    });
    page.on('response', function (res) {
      var url = res.url();
      if (/supabase\.co/i.test(url) && /share_push/.test(url) && (res.status() === 401 || res.status() === 403)) {
        denied.push(url + ' ' + res.status());
      }
    });
    page.__live = live;
    page.__finished = finished;
    page.__denied = denied;
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await installShareStub(page, cfg);
    await page.evaluateOnNewDocument(function (key, value) {
      localStorage.setItem(key, value);
    }, 'wb.data.v1', workoutData());
    await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-a="open"][data-id="wo_guard"]', { timeout: 8000 });
    return page;
  }

  const blocked = await browser.newPage();
  await allow.blockLiveSupabase(blocked);
  const blockedHits = [];
  blocked.on('requestfinished', function (req) {
    if (/supabase\.co/i.test(req.url())) blockedHits.push(req.url());
  });
  await blocked.goto(URL, { waitUntil: 'domcontentloaded' });
  const blockedResult = await blocked.evaluate(function () {
    return fetch('https://thyrgloermygnezfareg.supabase.co/rest/v1/rpc/share_push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    }).then(function () { return 'reached'; }, function () { return 'blocked'; });
  });
  assert.strictEqual(blockedResult, 'blocked', 'live supabase.co fetch is blocked in UI tests');
  assert.deepStrictEqual(blockedHits, [], 'blocked supabase.co requests never finish');
  await blocked.close();

  const fake = await open({
    session: { user: { id: 'guard-user', email: 'guard@example.com' } }
  });
  await fake.waitForFunction(function () { return window.__shareReady === true; });
  await fake.evaluate(function () {
    var input = document.querySelector('[data-a="open"][data-id="wo_guard"]');
    if (input) input.click();
  });
  await fake.waitForSelector('#wo-name');
  await new Promise(function (resolve) { setTimeout(resolve, 1200); });
  assert.deepStrictEqual(await fake.evaluate(function () { return window.__pushCalls; }), [], 'fake session does not call pushOwn');
  assert.deepStrictEqual(fake.__finished, [], 'fake session UI test finishes zero supabase.co requests');
  assert.deepStrictEqual(fake.__denied, [], 'fake session UI test emits zero share_push 401 calls');
  await fake.close();

  const anon = await open({
    session: { user: { id: 'anon-user', role: 'anon', email: '' }, access_token: 'anon-token' }
  });
  await anon.waitForFunction(function () { return window.__shareReady === true; });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.deepStrictEqual(await anon.evaluate(function () { return window.__pushCalls; }), [], 'anon session does not call pushOwn');
  await anon.close();

  const denied = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    },
    pushError: { message: 'permission denied for function share_push', status: 401, code: '42501' }
  });
  await denied.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.strictEqual(await denied.evaluate(function () { return window.__pushCalls.length; }), 1, '401/42501 does not retry share_push');
  await denied.evaluate(function () {
    var stored = JSON.parse(localStorage.getItem('wb.data.v1'));
    stored.workouts[0].name = 'Guard renamed';
    stored.workouts[0].updatedAt = Date.now();
    localStorage.setItem('wb.data.v1', JSON.stringify(stored));
  });
  await denied.reload({ waitUntil: 'domcontentloaded' });
  await denied.waitForSelector('[data-a="open"][data-id="wo_guard"]');
  await new Promise(function (resolve) { setTimeout(resolve, 1200); });
  const afterReload = await denied.evaluate(function () { return window.__pushCalls.length; });
  assert.ok(afterReload <= 2, 'a later save may try once more, then still stops on 401');
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.strictEqual(await denied.evaluate(function () { return window.__pushCalls.length; }), afterReload, 'permission denied still does not loop');
  assert.deepStrictEqual(denied.__denied, [], 'denied share_push never reaches live Supabase');
  await denied.close();

  const ok = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    }
  });
  await ok.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  assert.deepStrictEqual(ok.__finished, [], 'authenticated stub push stays off live Supabase');
  await ok.close();

  const refreshed = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'expired-token',
      expires_at: Math.floor(Date.now() / 1000) - 30
    },
    refresh: 'ok',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await refreshed.waitForFunction(function () {
    return window.__pushCalls.length >= 1 && window.__pushCalls[window.__pushCalls.length - 1].token === 'fresh-token';
  }, { timeout: 8000 });
  const refreshedCalls = await refreshed.evaluate(function () { return window.__pushCalls; });
  assert.ok(refreshedCalls.length >= 1, 'expired token still reaches a share push after refresh');
  assert.strictEqual(refreshedCalls[refreshedCalls.length - 1].token, 'fresh-token');
  await new Promise(function (resolve) { setTimeout(resolve, 1500); });
  assert.strictEqual(await refreshed.evaluate(function () { return window.__pushCalls.length; }), refreshedCalls.length, 'successful refresh does not keep retrying');
  assert.deepStrictEqual(refreshed.__denied, [], 'refreshed share_push never reaches live Supabase');
  await refreshed.close();

  const retried = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'after-fail',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await retried.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.token === 'fresh-token'; });
  }, { timeout: 8000 });
  const retriedCalls = await retried.evaluate(function () { return window.__pushCalls; });
  assert.ok(retriedCalls.length >= 2, 'expired share_push refreshes and retries');
  assert.strictEqual(retriedCalls[0].token, 'stale-token');
  assert.strictEqual(retriedCalls[retriedCalls.length - 1].token, 'fresh-token');
  await new Promise(function (resolve) { setTimeout(resolve, 1500); });
  assert.strictEqual(await retried.evaluate(function () { return window.__pushCalls.length; }), retriedCalls.length, 'retry after refresh does not loop');
  await retried.close();

  const forced = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'force',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await forced.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.token === 'fresh-token'; });
  }, { timeout: 8000 });
  assert.ok(await forced.evaluate(function () { return window.__forceRefreshCalls >= 1; }), '401 recovery forces a real session refresh');
  const forcedCalls = await forced.evaluate(function () { return window.__pushCalls; });
  assert.strictEqual(forcedCalls[0].token, 'stale-token');
  assert.strictEqual(forcedCalls[forcedCalls.length - 1].token, 'fresh-token');
  await forced.close();

  const refreshFail = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'expired-token',
      expires_at: Math.floor(Date.now() / 1000) - 30
    },
    refresh: 'fail-before-push'
  });
  await refreshFail.waitForFunction(function () { return window.__shareReady === true; });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.deepStrictEqual(await refreshFail.evaluate(function () { return window.__pushCalls; }), [], 'failed refresh never calls pushOwn');
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.deepStrictEqual(await refreshFail.evaluate(function () { return window.__pushCalls; }), [], 'failed refresh does not loop share_push');
  await refreshFail.close();

  const idleRefresh = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    }
  });
  await idleRefresh.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await idleRefresh.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('TOKEN_REFRESHED'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.strictEqual(await idleRefresh.evaluate(function () { return window.__pushCalls.length; }), 1, 'routine TOKEN_REFRESHED does not upload shared workouts');
  await idleRefresh.close();

  const signedIn = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    }
  });
  await signedIn.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await signedIn.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_IN'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.strictEqual(await signedIn.evaluate(function () { return window.__pushCalls.length; }), 1, 'repeat SIGNED_IN for the same user does not upload again');
  await signedIn.close();

  const signedInAnon = await open({
    session: { user: { id: 'anon-user', role: 'anon', email: '' }, access_token: 'anon-token' }
  });
  await signedInAnon.waitForFunction(function () { return window.__shareReady === true; });
  await signedInAnon.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_IN'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.deepStrictEqual(await signedInAnon.evaluate(function () { return window.__pushCalls; }), [], 'SIGNED_IN does not push for an anonymous session');
  await signedInAnon.close();

  const overlap = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'hold',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await overlap.waitForFunction(function () { return window.__forceRefreshCalls >= 1; }, { timeout: 8000 });
  await overlap.click('[data-a="open"][data-id="wo_guard"]');
  await overlap.waitForSelector('#wo-name');
  await overlap.click('#wo-name');
  await overlap.waitForSelector('#wo-name-input');
  await overlap.evaluate(function () {
    var input = document.getElementById('wo-name-input');
    input.value = 'Guard overlap';
    input.blur();
  });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  await overlap.evaluate(function () { window.__releaseRefresh(); });
  await overlap.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.token === 'fresh-token'; });
  }, { timeout: 8000 });
  await overlap.close();

  const signInDuringRefresh = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'hold',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await signInDuringRefresh.waitForFunction(function () { return window.__forceRefreshCalls >= 1; }, { timeout: 8000 });
  await signInDuringRefresh.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_IN'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  assert.strictEqual(await signInDuringRefresh.evaluate(function () { return window.__forceRefreshCalls; }), 1, 'repeat SIGNED_IN during refresh does not start a second refresh');
  await signInDuringRefresh.evaluate(function () { window.__releaseRefresh(); });
  await signInDuringRefresh.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.token === 'fresh-token'; });
  }, { timeout: 8000 });
  await signInDuringRefresh.close();

  const offlineRefresh = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'offline',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await offlineRefresh.waitForFunction(function () { return window.__pushCalls.length >= 1; }, { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.ok(await offlineRefresh.evaluate(function () { return window.__pushCalls.length >= 2; }), 'offline refresh failure retries instead of stopping sharing');
  await offlineRefresh.close();

  const stoppedRefresh = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    },
    pushError: { message: 'permission denied for function share_push', status: 401, code: '42501' }
  });
  await stoppedRefresh.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await stoppedRefresh.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('TOKEN_REFRESHED'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.strictEqual(await stoppedRefresh.evaluate(function () { return window.__pushCalls.length; }), 1, 'TOKEN_REFRESHED does not restart a permanently stopped share push');
  await stoppedRefresh.close();

  const unrefreshable = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'expired-token'
    },
    refresh: 'fail',
    pushError: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await unrefreshable.waitForFunction(function () { return window.__pushCalls.length >= 1; }, { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  const stopped = await unrefreshable.evaluate(function () { return window.__pushCalls.length; });
  assert.ok(stopped <= 2, 'unrefreshable expired auth tries at most the original push and one refresh retry');
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.strictEqual(await unrefreshable.evaluate(function () { return window.__pushCalls.length; }), stopped, 'unrefreshable 401 does not loop');
  assert.deepStrictEqual(unrefreshable.__finished, [], 'unrefreshable 401 finishes zero supabase.co requests');
  assert.deepStrictEqual(unrefreshable.__denied, [], 'unrefreshable 401 emits zero live share_push 401 calls');
  await unrefreshable.close();

  const deferredOffline = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'offline-retry',
    offline: true,
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await deferredOffline.waitForFunction(function () { return window.__pushCalls.length >= 1; }, { timeout: 8000 });
  await deferredOffline.waitForFunction(function () { return window.__refreshCalls >= 2; }, { timeout: 8000 });
  const deferredRefreshCalls = await deferredOffline.evaluate(function () { return window.__refreshCalls; });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.ok(await deferredOffline.evaluate(function (before) {
    return window.__refreshCalls > before;
  }, deferredRefreshCalls), 'offline refresh failure during a deferred retry keeps sharing retryable');
  await deferredOffline.close();

  const sameUserRefresh = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'stale-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    },
    refresh: 'hold',
    pushErrorUntilRefresh: { message: 'JWT expired', status: 401, code: 'PGRST301' }
  });
  await sameUserRefresh.waitForFunction(function () { return window.__forceRefreshCalls >= 1; }, { timeout: 8000 });
  await sameUserRefresh.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_IN'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 500); });
  assert.strictEqual(await sameUserRefresh.evaluate(function () { return window.__forceRefreshCalls; }), 1, 'repeat SIGNED_IN for the same user during refresh does not start a second refresh');
  await sameUserRefresh.evaluate(function () { window.__releaseRefresh(); });
  await sameUserRefresh.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.token === 'fresh-token'; });
  }, { timeout: 8000 });
  await sameUserRefresh.close();

  const newSignIn = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    },
    pushError: { message: 'permission denied for function share_push', status: 401, code: '42501' }
  });
  await newSignIn.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await newSignIn.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_IN'); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  assert.strictEqual(await newSignIn.evaluate(function () { return window.__pushCalls.length; }), 1, 'repeat SIGNED_IN for the same user does not resume a stopped share push');
  await newSignIn.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_OUT', null); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  await newSignIn.evaluate(function () {
    window.__setShareSession({
      user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    });
    window.WBAuth.pushOwn = function (workouts, sessions) {
      window.__pushCalls.push({
        workouts: workouts,
        sessions: sessions,
        token: 'real-looking-token',
        at: Date.now()
      });
      return Promise.resolve({ ok: true, workouts: (workouts || []).length, sessions: (sessions || []).length });
    };
    (window.__authWatchers || []).forEach(function (fn) {
      fn('SIGNED_IN', {
        user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
        access_token: 'real-looking-token'
      });
    });
  });
  await newSignIn.waitForFunction(function () { return window.__pushCalls.length === 2; }, { timeout: 8000 });
  assert.strictEqual(await newSignIn.evaluate(function () { return window.__pushCalls.length; }), 2, 'a real new sign-in after sharing stopped resumes sharing');
  await newSignIn.close();

  const staleAccount = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'account-a-token'
    },
    holdPush: true
  });
  await staleAccount.waitForFunction(function () { return window.__pushCalls.length === 1 && typeof window.__releasePush === 'function'; }, { timeout: 8000 });
  await staleAccount.evaluate(function () {
    (window.__authWatchers || []).forEach(function (fn) { fn('SIGNED_OUT', null); });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 50); });
  await staleAccount.evaluate(function () {
    window.__setShareSession({
      user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
      access_token: 'account-b-token'
    });
    (window.__authWatchers || []).forEach(function (fn) {
      fn('SIGNED_IN', {
        user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
        access_token: 'account-b-token'
      });
    });
  });
  await staleAccount.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.user === 'guard-user-2' && row.token === 'account-b-token'; });
  }, { timeout: 8000 });
  const beforeRelease = await staleAccount.evaluate(function () { return window.__pushCalls.length; });
  await staleAccount.evaluate(function () {
    window.__releasePush({ message: 'permission denied for function share_push', status: 403, code: '42501' });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 800); });
  await staleAccount.click('[data-a="open"][data-id="wo_guard"]');
  await staleAccount.waitForSelector('#wo-name');
  await staleAccount.click('#wo-name');
  await staleAccount.waitForSelector('#wo-name-input');
  await staleAccount.evaluate(function () {
    var input = document.getElementById('wo-name-input');
    input.value = 'Account B save';
    input.blur();
  });
  await staleAccount.waitForFunction(function (before) {
    return window.__pushCalls.length > before;
  }, { timeout: 8000 }, beforeRelease);
  const staleCalls = await staleAccount.evaluate(function () { return window.__pushCalls; });
  assert.ok(staleCalls.some(function (row) { return row.user === 'guard-user-2'; }), 'account switch still shares for the new user');
  assert.ok(staleCalls.filter(function (row) { return row.user === 'guard-user'; }).length === 1, 'the stale account A push is not retried after the account switch');
  assert.ok(staleCalls.every(function (row) {
    return row.user !== 'guard-user-2' || row.token === 'account-b-token';
  }), 'a stale account A push does not retry account A under account B');
  await staleAccount.close();

  const offlineDenied = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'real-looking-token'
    },
    offline: true,
    pushError: { message: 'permission denied for function share_push', status: 403, code: '42501' }
  });
  await offlineDenied.waitForFunction(function () { return window.__pushCalls.length === 1; }, { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 2500); });
  assert.strictEqual(await offlineDenied.evaluate(function () { return window.__pushCalls.length; }), 1, 'offline 403/42501 stops sharing instead of retrying');
  await offlineDenied.close();

  const switchedBeforeRpc = await browser.newPage();
  await allow.blockLiveSupabase(switchedBeforeRpc);
  await switchedBeforeRpc.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prevSet = desc.set;
    var prevGet = desc.get;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: prevGet,
      set: function (value) {
        var realPush = value && value.pushOwn;
        prevSet(value);
        var api = prevGet();
        if (api && realPush) api.pushOwn = realPush;
      }
    });
  });
  await switchedBeforeRpc.evaluateOnNewDocument(function () {
    window.__rpcCalls = [];
    window.__liveSession = {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'account-a-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    };
    window.__wbTestDb = {
      auth: {
        getSession: function () {
          if (window.__holdSession) {
            return new Promise(function (resolve) {
              window.__releaseSession = function () {
                window.__holdSession = false;
                resolve({ data: { session: window.__liveSession }, error: null });
              };
            });
          }
          return Promise.resolve({ data: { session: window.__liveSession }, error: null });
        },
        onAuthStateChange: function () {
          return { data: { subscription: { unsubscribe: function () {} } } };
        }
      },
      rpc: function (name, args) {
        window.__rpcCalls.push({
          name: name,
          args: args,
          user: window.__liveSession && window.__liveSession.user && window.__liveSession.user.id
        });
        return Promise.resolve({ data: { ok: true }, error: null, status: 200 });
      }
    };
  });
  await switchedBeforeRpc.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await switchedBeforeRpc.waitForFunction(function () { return !!(window.WBAuth && WBAuth.pushOwn); }, { timeout: 8000 });
  const stalePush = switchedBeforeRpc.evaluate(function () {
    window.__holdSession = true;
    return WBAuth.pushOwn(
      [{ id: 'wo_guard', name: 'Guard day' }],
      [],
      'guard-user'
    );
  });
  await switchedBeforeRpc.waitForFunction(function () { return typeof window.__releaseSession === 'function'; }, { timeout: 8000 });
  await switchedBeforeRpc.evaluate(function () {
    window.__liveSession = {
      user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
      access_token: 'account-b-token',
      expires_at: Math.floor(Date.now() / 1000) + 3600
    };
    window.__releaseSession();
  });
  assert.deepStrictEqual(await stalePush, { stale: true }, 'pushOwn aborts when the live session switches before share_push');
  assert.deepStrictEqual(await switchedBeforeRpc.evaluate(function () {
    return (window.__rpcCalls || []).filter(function (row) { return row.name === 'share_push'; });
  }), [], 'share_push is never called with the previous account workouts');
  await switchedBeforeRpc.close();

  const signedInDuringFlight = await open({
    session: {
      user: { id: 'guard-user', email: 'guard@example.com', role: 'authenticated' },
      access_token: 'account-a-token'
    },
    holdSession: true,
    holdPush: true
  });
  await signedInDuringFlight.waitForFunction(function () { return typeof window.__releaseSession === 'function'; }, { timeout: 8000 });
  await signedInDuringFlight.evaluate(function () {
    window.__setShareSession({
      user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
      access_token: 'account-b-token'
    });
    (window.__authWatchers || []).forEach(function (fn) {
      fn('SIGNED_IN', {
        user: { id: 'guard-user-2', email: 'guard2@example.com', role: 'authenticated' },
        access_token: 'account-b-token'
      });
    });
  });
  await new Promise(function (resolve) { setTimeout(resolve, 50); });
  await signedInDuringFlight.evaluate(function () { window.__releaseSession(); });
  await signedInDuringFlight.waitForFunction(function () {
    return window.__pushCalls.some(function (row) { return row.user === 'guard-user-2' && row.token === 'account-b-token'; });
  }, { timeout: 8000 });
  await signedInDuringFlight.evaluate(function () {
    if (typeof window.__releasePush === 'function') window.__releasePush();
  });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  const beforeSignedInSave = await signedInDuringFlight.evaluate(function () { return window.__pushCalls.length; });
  await signedInDuringFlight.click('[data-a="open"][data-id="wo_guard"]');
  await signedInDuringFlight.waitForSelector('#wo-name');
  await signedInDuringFlight.click('#wo-name');
  await signedInDuringFlight.waitForSelector('#wo-name-input');
  await signedInDuringFlight.evaluate(function () {
    var input = document.getElementById('wo-name-input');
    input.value = 'Account B after SIGNED_IN';
    input.blur();
  });
  await signedInDuringFlight.waitForFunction(function (before) {
    return window.__pushCalls.length > before;
  }, { timeout: 8000 }, beforeSignedInSave);
  const signedInCalls = await signedInDuringFlight.evaluate(function () { return window.__pushCalls; });
  assert.ok(signedInCalls.every(function (row) { return row.user === 'guard-user-2'; }), 'SIGNED_IN during an unrecorded in-flight push shares only as the new user');
  await signedInDuringFlight.close();

  const leak = await browser.newPage();
  await allow.stubAuth(leak, {
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } }
  });
  const leakLive = [];
  const leakDenied = [];
  leak.on('requestfinished', function (req) {
    if (/supabase\.co/i.test(req.url())) leakLive.push(req.url());
  });
  leak.on('response', function (res) {
    if (/share_push/.test(res.url()) && res.status() === 401) leakDenied.push(res.url());
  });
  await leak.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        var api = desc.get();
        if (!api) return;
        api.shareSetting = function () { return Promise.resolve({ on: true, enthusiast: true, linked: false }); };
      }
    });
  });
  await leak.evaluateOnNewDocument(function (value) {
    localStorage.setItem('wb.data.v1', value);
  }, workoutData());
  await leak.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await leak.waitForSelector('[data-a="open"][data-id="wo_guard"]', { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 1500); });
  assert.deepStrictEqual(leakLive, [], 'stubAuth UI tests finish zero live supabase.co requests');
  assert.deepStrictEqual(leakDenied, [], 'stubAuth UI tests emit zero share_push 401 calls');
  await leak.close();

  await browser.close();
  console.log('SHARE PUSH GUARD OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
