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
assert.ok(appSrc.indexOf('if (sharePushDenied(err))') !== -1, 'share_push error handler stops on denied errors');
assert.ok(appSrc.indexOf('if (sharePushDenied(lastSharePushError))') !== -1, 'retrySharePush stops on denied errors');
assert.ok(/status === 401 \|\| status === 403/.test(appSrc), 'denied handler covers HTTP 401 and 403');
assert.ok(appSrc.indexOf("code === '42501'") !== -1, 'denied handler covers Postgres 42501');
assert.ok(authSrc.indexOf('if (!authenticatedShareSession(session)) return { skipped: true };') !== -1, 'pushOwn skips share_push without a real session');
assert.ok(allowSrc.indexOf('api.pushOwn') !== -1, 'stubAuth stubs pushOwn');
assert.ok(allowSrc.indexOf('Network.setBlockedURLs') !== -1, 'UI helper blocks supabase.co at the network level');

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
    window.__shareReady = false;
    var session = cfg.session;
    var current;
    function patch(api) {
      if (!api || api.__guardStub) return api;
      api.__guardStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      api.freshSession = function () { return api.session(); };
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
      api.pushOwn = function (workouts, sessions) {
        window.__pushCalls.push({ workouts: workouts, sessions: sessions, at: Date.now() });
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
