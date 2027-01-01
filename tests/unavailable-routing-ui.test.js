// New unavailable wording still opens the unavailable UI. No live project.
// node tests/unavailable-routing-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

async function open(browser, opts) {
  var page = await browser.newPage();
  var errs = [];
  page.on('pageerror', function (e) { errs.push(String(e)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(function (opts) {
    var session = opts.session;
    var profile = opts.profile;
    var reject = opts.reject || {};
    try {
      localStorage.setItem('sb-thyrgloermygnezfareg-auth-token', JSON.stringify({ access_token: 'allow-test-token' }));
    } catch (e) {}
    function fail(message) {
      var err = new Error(message);
      err.code = 'PGRST205';
      return Promise.reject(err);
    }
    var current;
    function patch(api) {
      if (!api || api.__routeStub) return api;
      api.__routeStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      api.freshSession = function () { return Promise.resolve(session); };
      api.profile = function () { return Promise.resolve(profile); };
      api.signOut = function () { return Promise.resolve(); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.myConnection = function () {
        if (profile.membership === 'enthusiast') {
          return Promise.resolve({ trainerId: '11111111-1111-4111-8111-111111111111', trainerEmail: 'coach@example.com' });
        }
        return Promise.resolve(null);
      };
      api.roster = function () {
        if (profile.membership === 'trainer' || profile.membership === 'master_trainer') {
          return Promise.resolve({ role: 'trainer', cap: 15, clientCount: 0, canCreate: true, clients: [], invites: [] });
        }
        return Promise.resolve({ role: null, clients: [], invites: [] });
      };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.accountPull = function () { return Promise.resolve([]); };
      api.hubPosts = function () { return Promise.resolve([]); };
      api.threads = function () { return Promise.resolve({ role: profile.membership === 'trainer' ? 'trainer' : 'client', threads: [] }); };
      api.shareSetting = function () { return Promise.resolve({ on: true }); };
      api.myVerifications = function () { return Promise.resolve([]); };
      api.myClientLocation = function () { return Promise.resolve(null); };
      api.hubReports = function () { return Promise.resolve([]); };
      api.betaPricingStatus = function () { return Promise.resolve({ beta_enabled: true, locked_count: 0, lock_limit: 100 }); };
      api.feedbackList = function () { return Promise.resolve([]); };
      api.verificationQueue = function () { return Promise.resolve([]); };
      Object.keys(reject).forEach(function (key) {
        api[key] = function () { return fail(reject[key]); };
      });
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, opts);
  await page.goto(URL + opts.hash, { waitUntil: 'domcontentloaded' });
  return { page: page, errs: errs };
}

(async function () {
  var browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--hide-scrollbars'] });

  var trainer = {
    session: { user: { id: '11111111-1111-4111-8111-111111111111', email: 'coach@example.com' } },
    profile: {
      id: '11111111-1111-4111-8111-111111111111', email: 'coach@example.com', membership: 'trainer',
      intended_plan: 'trainer', display_name: 'Coach Kim', profileReady: true, full_access: true
    }
  };
  var client = {
    session: { user: { id: '22222222-2222-4222-8222-222222222222', email: 'ada@example.com' } },
    profile: {
      id: '22222222-2222-4222-8222-222222222222', email: 'ada@example.com', membership: 'free_client',
      intended_plan: null, display_name: 'Ada Lee', profileReady: true, full_access: true
    }
  };
  var master = {
    session: { user: { id: '55555555-5555-4555-8555-555555555555', email: 'master@example.com' } },
    profile: {
      id: '55555555-5555-4555-8555-555555555555', email: 'master@example.com', membership: 'master_trainer',
      intended_plan: 'master_trainer', display_name: 'Master Kim', profileReady: true, full_access: true
    }
  };
  var enthusiast = {
    session: { user: { id: '33333333-3333-4333-8333-333333333333', email: 'fan@example.com' } },
    profile: {
      id: '33333333-3333-4333-8333-333333333333', email: 'fan@example.com', membership: 'enthusiast',
      intended_plan: 'enthusiast', display_name: 'Jo Park', profileReady: true, full_access: true
    }
  };
  var admin = {
    session: { user: { id: '44444444-4444-4444-8444-444444444444', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: '44444444-4444-4444-8444-444444444444', email: 'kinisiathletics@gmail.com', membership: 'trainer',
      intended_plan: 'trainer', display_name: 'Kinisi Admin', profileReady: true, full_access: true, access_approved: true
    }
  };

  var hub = await open(browser, Object.assign({}, trainer, {
    hash: '#/hub',
    reject: { hubPosts: "Trainer Hub isn't available right now. Try again later." }
  }));
  await hub.page.waitForSelector('#hub-wait');
  assert.ok((await hub.page.$eval('#hub-wait', function (el) { return el.innerText; })).indexOf("Trainer Hub isn't available right now. Try again later.") !== -1);
  assert.strictEqual(await hub.page.$('#hub-error'), null);
  await hub.page.close();

  var messages = await open(browser, Object.assign({}, client, {
    hash: '#/messages',
    reject: { threads: "Messages aren't available right now. Try again later." }
  }));
  await messages.page.waitForSelector('#messages-wait');
  assert.ok((await messages.page.$eval('#messages-wait', function (el) { return el.innerText; })).indexOf("Messages aren't available right now. Try again later.") !== -1);
  await messages.page.close();

  var sends = await open(browser, Object.assign({}, trainer, {
    hash: '#/send',
    reject: { workoutCopies: "Sending workouts isn't available right now. Try again later." }
  }));
  await sends.page.waitForFunction(function () {
    return document.body.innerText.indexOf("Sending workouts isn't available right now. Try again later.") !== -1;
  });
  assert.ok(await sends.page.evaluate(function () { return document.body.innerText.indexOf('Not available right now') !== -1; }));
  await sends.page.close();

  var share = await open(browser, Object.assign({}, enthusiast, {
    hash: '#/account',
    reject: { shareSetting: "Sharing workouts isn't available right now. Try again later." }
  }));
  await share.page.waitForSelector('#share-wait');
  assert.ok((await share.page.$eval('#share-wait', function (el) { return el.textContent; })).indexOf("Sharing workouts isn't available right now. Try again later.") !== -1);
  await share.page.close();

  var verify = await open(browser, Object.assign({}, master, {
    hash: '#/account',
    reject: { myVerifications: "Verification isn't available right now. Try again later." }
  }));
  await verify.page.waitForSelector('#profile-edit');
  await verify.page.click('#profile-edit');
  await verify.page.waitForSelector('#verify-wait');
  assert.strictEqual(await verify.page.$eval('#verify-wait', function (el) { return el.textContent; }), "Verification isn't available right now. Try again later.");
  await verify.page.close();

  var places = await open(browser, Object.assign({}, client, {
    hash: '#/account',
    reject: { myClientLocation: "Location isn't available right now. Try again later." }
  }));
  await places.page.waitForSelector('#profile-edit');
  await places.page.click('#profile-edit');
  await places.page.waitForSelector('#pin-error');
  await places.page.waitForFunction(function () {
    var el = document.getElementById('pin-error');
    return el && !el.hidden && el.textContent.indexOf("Location isn't available right now. Try again later.") !== -1;
  });
  await places.page.close();

  var reports = await open(browser, Object.assign({}, admin, {
    hash: '#/admin',
    reject: { hubReports: "Trainer Hub isn't available right now. Try again later." }
  }));
  await reports.page.waitForSelector('#hub-reports-wait');
  assert.ok((await reports.page.$eval('#hub-reports-wait', function (el) { return el.innerText; })).indexOf("Trainer Hub isn't available right now. Try again later.") !== -1);
  assert.strictEqual(await reports.page.$('#hub-reports-error'), null);
  await reports.page.close();

  var beta = await open(browser, Object.assign({}, admin, {
    hash: '#/admin',
    reject: { betaPricingStatus: "Beta pricing isn't available right now. Try again later." }
  }));
  await beta.page.waitForSelector('#beta-pricing-wait');
  assert.ok((await beta.page.$eval('#beta-pricing-wait', function (el) { return el.innerText; })).indexOf("Beta pricing isn't available right now. Try again later.") !== -1);
  assert.strictEqual(await beta.page.$('#beta-pricing-error'), null);
  await beta.page.close();

  var feedback = await open(browser, Object.assign({}, admin, {
    hash: '#/admin',
    reject: { feedbackList: "Feedback isn't available right now. Try again later." }
  }));
  await feedback.page.waitForSelector('#feedback-wait');
  assert.ok((await feedback.page.$eval('#feedback-wait', function (el) { return el.innerText; })).indexOf("Feedback isn't available right now. Try again later.") !== -1);
  assert.strictEqual(await feedback.page.$('#feedback-error'), null);
  await feedback.page.close();

  await browser.close();
  console.log('unavailable routing ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
