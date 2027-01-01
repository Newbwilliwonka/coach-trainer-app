// A failed page module shows the error and can be loaded on a later visit.
// Closing or leaving during the first profile open does not reopen the sheet.
// Queued circuit history is flushed at startup; an empty queue does not load it.
// node tests/load-retry.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '11111111-1111-4111-8111-111111111111';

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  if (fs.existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
  return '/usr/local/bin/google-chrome';
}

function installAccount(page, queued) {
  return page.evaluateOnNewDocument(function (userId, queued) {
    if (queued) {
      localStorage.setItem('wb.circuitRuns.v1', JSON.stringify({
        ownerId: userId,
        payload: { runId: 'run-queued' }
      }));
    } else {
      localStorage.removeItem('wb.circuitRuns.v1');
    }
    var profile = {
      id: userId,
      email: 'kinisiathletics@gmail.com',
      membership: 'enthusiast',
      intended_plan: 'enthusiast',
      profileReady: true,
      display_name: 'Ada Coach',
      access_approved: true,
      city: '',
      state: '',
      online_only: false,
      bio: '',
      avatar_path: ''
    };
    var stub = {
      session: function () { return Promise.resolve({ user: { id: userId, email: profile.email } }); },
      freshSession: function () { return stub.session(); },
      profile: function () { return Promise.resolve(profile); },
      roster: function () { return Promise.resolve({ role: null, clients: [] }); },
      myConnection: function () { return Promise.resolve(null); },
      workoutCopies: function () { return Promise.resolve([]); },
      shareSetting: function () { return Promise.resolve({ on: false, enthusiast: true }); },
      accountPull: function () { return Promise.resolve([]); },
      accountImport: function () { return Promise.resolve({ localId: 'skip', revisedAt: 1 }); },
      avatarUrl: function () { return Promise.resolve(''); },
      avatarUrlSync: function () { return ''; },
      avatarKnown: function () { return true; },
      circuitSaveRun: function () { return Promise.resolve({ ok: true }); }
    };
    var current = stub;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function () { current = stub; }
    });
  }, USER, queued);
}

(async function () {
  const browser = await pp.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setBypassServiceWorker(true);
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });

  let failMessages = true;
  let messageHits = 0;
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (!req.interception || !req.interception.enabled) return;
    if (/supabase\.co|stripe\.com|resend\.com/i.test(url)) {
      req.abort('blockedbyclient');
      return;
    }
    if (url.indexOf('/messages.js') !== -1) {
      messageHits += 1;
      if (failMessages) {
        req.respond({ status: 404, contentType: 'text/javascript', body: '' });
        return;
      }
    }
    req.continue();
  });

  await page.goto(URL, { waitUntil: 'load' });
  await page.evaluate(function () { location.hash = '#/messages'; });
  await page.waitForSelector('#module-error', { timeout: 8000 });
  const failedText = await page.$eval('#module-error', function (el) { return el.textContent; });
  assert.ok(/could not load this page/i.test(failedText));
  const loadedAfterFail = await page.evaluate(function () { return !!window.WBMessages; });
  assert.strictEqual(loadedAfterFail, false);
  const hitsAfterFail = messageHits;
  assert.ok(hitsAfterFail >= 1, 'the failed module was requested');

  failMessages = false;
  await page.evaluate(function () { location.hash = '#/'; });
  await page.waitForFunction(function () { return !document.getElementById('module-error'); });
  await page.evaluate(function () { location.hash = '#/messages'; });
  await page.waitForFunction(function () { return !!window.WBMessages; }, { timeout: 8000 });
  assert.ok(messageHits > hitsAfterFail, 'a later visit loads the module again');
  const errorGone = await page.$('#module-error');
  assert.strictEqual(errorGone, null);

  await page.setRequestInterception(false);
  const profile = await browser.newPage();
  await profile.setBypassServiceWorker(true);
  profile.on('pageerror', function (err) { errors.push(String(err)); });
  await profile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await installAccount(profile, false);
  const held = [];
  let holdPlaces = true;
  await profile.setRequestInterception(true);
  profile.on('request', function (req) {
    if (!req.interception || !req.interception.enabled) return;
    if (/supabase\.co|stripe\.com|resend\.com/i.test(req.url())) {
      req.abort('blockedbyclient');
      return;
    }
    if (holdPlaces && req.url().indexOf('/places.js') !== -1) {
      held.push(req);
      return;
    }
    req.continue();
  });
  await profile.goto(URL + '#/account', { waitUntil: 'load' });
  await profile.waitForSelector('#profile-edit', { timeout: 8000 });
  await profile.click('#profile-edit');
  const started = Date.now();
  while (!held.length && Date.now() - started < 4000) {
    await new Promise(function (resolve) { setTimeout(resolve, 50); });
  }
  assert.ok(held.length >= 1, 'the first profile open waits for the map');
  await profile.evaluate(function () { location.hash = '#/workouts'; });
  await new Promise(function (resolve) { setTimeout(resolve, 200); });
  holdPlaces = false;
  held.forEach(function (req) { req.continue(); });
  await new Promise(function (resolve) { setTimeout(resolve, 600); });
  assert.strictEqual(await profile.$('#profile-sheet'), null, 'leaving during the map load does not reopen the sheet');

  await profile.evaluate(function () { location.hash = '#/account'; });
  await profile.waitForSelector('#profile-edit', { timeout: 8000 });
  await profile.click('#profile-edit');
  await profile.waitForSelector('#profile-sheet', { timeout: 8000 });

  const queued = await browser.newPage();
  await queued.setBypassServiceWorker(true);
  queued.on('pageerror', function (err) { errors.push(String(err)); });
  const circuitHits = [];
  queued.on('request', function (req) {
    if (req.url().indexOf('/circuit-history.js') !== -1) circuitHits.push(req.url());
  });
  await installAccount(queued, true);
  await queued.goto(URL + '#/account', { waitUntil: 'load' });
  const waitCircuit = Date.now();
  while (!circuitHits.length && Date.now() - waitCircuit < 5000) {
    await new Promise(function (resolve) { setTimeout(resolve, 50); });
  }
  assert.ok(circuitHits.length >= 1, 'queued circuit history loads the module at startup');

  const empty = await browser.newPage();
  await empty.setBypassServiceWorker(true);
  empty.on('pageerror', function (err) { errors.push(String(err)); });
  const emptyHits = [];
  empty.on('request', function (req) {
    if (req.url().indexOf('/circuit-history.js') !== -1) emptyHits.push(req.url());
  });
  await installAccount(empty, false);
  await empty.goto(URL + '#/account', { waitUntil: 'load' });
  await empty.waitForSelector('#profile-edit', { timeout: 8000 });
  await new Promise(function (resolve) { setTimeout(resolve, 400); });
  assert.deepStrictEqual(emptyHits, [], 'an empty queue does not load circuit history');

  assert.strictEqual(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('load-retry ok', { messageHits: messageHits, circuitHits: circuitHits.length, pageErrors: errors.length });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
