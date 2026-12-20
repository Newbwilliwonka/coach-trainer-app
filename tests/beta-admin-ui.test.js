// Admin Beta pricing card and the turn-off confirmation. No live project.
// node tests/beta-admin-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = '/opt/cursor/artifacts';

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const page = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(page);
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await stubAuth(page, {
    session: { user: { id: 'admin-1', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: 'admin-1',
      email: 'kinisiathletics@gmail.com',
      membership: 'trainer',
      intended_plan: 'trainer',
      access_approved: true,
      profileReady: true,
      display_name: 'Kinisi Admin'
    }
  });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(function () {
    window.WBAuth.verificationQueue = function () { return Promise.resolve([]); };
    window.WBAuth.accessAccounts = function () { return Promise.resolve([]); };
    window.WBAuth.hubReports = function () { return Promise.resolve([]); };
    window.WBAuth.betaPricing = function () { return Promise.resolve(true); };
    window.WBAuth.betaPricingStatus = function () {
      return Promise.resolve({ beta_enabled: true, locked_count: 12, lock_limit: 100 });
    };
    window.WBAuth.setBetaMode = function () {
      window.__betaSet = true;
      return Promise.resolve({ beta_enabled: false, moved: 0 });
    };
    location.hash = '#/admin';
  });
  await page.waitForFunction(function () {
    var status = document.getElementById('beta-pricing-status');
    var count = document.getElementById('beta-locked-count');
    return status && status.textContent === 'On' && count && count.textContent === 'Locked Beta 12 / 100';
  });
  await page.click('#beta-pricing-toggle');
  await page.waitForSelector('#beta-off-confirm');
  const shown = await page.evaluate(function () {
    return {
      status: document.getElementById('beta-pricing-status').textContent,
      count: document.getElementById('beta-locked-count').textContent,
      title: document.getElementById('beta-off-title').textContent,
      body: document.querySelector('#beta-off-confirm p').textContent,
      yes: document.getElementById('beta-off-yes').textContent,
      no: document.getElementById('beta-off-no').textContent,
      keep: document.body.innerText.indexOf('Keep my plan')
    };
  });
  assert.strictEqual(shown.status, 'On');
  assert.strictEqual(shown.count, 'Locked Beta 12 / 100');
  assert.strictEqual(shown.title, 'Turn Beta pricing off?');
  assert.ok(shown.body.indexOf('next renewal') !== -1);
  assert.ok(shown.body.indexOf('no mid-cycle charge') !== -1);
  assert.ok(shown.body.indexOf('Locked Beta-for-life members keep their rate') !== -1);
  assert.strictEqual(shown.yes, 'Turn Beta off');
  assert.strictEqual(shown.no, 'Cancel');
  assert.strictEqual(shown.keep, -1);
  await page.screenshot({ path: OUT + '/admin-beta-pricing.png' });
  await page.click('#beta-off-no');
  await page.waitForFunction(function () { return !document.getElementById('beta-off-confirm'); });
  assert.strictEqual(await page.evaluate(function () { return window.__betaSet || null; }), null);
  await page.click('#beta-pricing-toggle');
  await page.waitForSelector('#beta-off-yes');
  await page.click('#beta-off-yes');
  await page.waitForFunction(function () { return window.__betaSet === true; });
  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('beta admin ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
