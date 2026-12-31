// Home must show standard prices when Beta was already read as off
// before fillLandingPlans runs again.
// node tests/home-pricing-beta-off.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const landingSrc = fs.readFileSync(path.join(__dirname, '..', 'landing.js'), 'utf8');
const fillStart = landingSrc.indexOf('function fillPlans(');
const fillEnd = landingSrc.indexOf('function trialStoreRemove(');
assert.ok(fillStart > 0 && fillEnd > fillStart);
const fill = landingSrc.slice(fillStart, fillEnd);
assert.ok(fill.indexOf('paint();') !== -1);
assert.strictEqual(fill.indexOf('childElementCount'), -1, 'fillPlans always paints the current Beta state');
assert.ok(fill.indexOf('bindPlanClicks()') !== -1);
assert.ok(fill.indexOf('refreshBetaPricing(') !== -1);
assert.ok(appSrc.indexOf('WBLanding.fillPlans()') !== -1);

const SITE = process.argv[2];
if (!SITE) {
  console.log('HOME PRICING BETA OFF OK');
  process.exit(0);
}

const pp = require('puppeteer-core');
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

function liveUrl(url) {
  return /supabase\.co|stripe\.com|stripe\.network|googletagmanager\.com|google-analytics\.com/.test(url);
}

(async function () {
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', function (req) {
      if (!liveUrl(req.url())) return req.continue();
      return req.respond({ status: 204, body: '' });
    });
    await page.evaluateOnNewDocument(function () {
      var current;
      window.__session = { user: { id: 'payer', email: 'ada@example.com' } };
      window.__profile = {
        id: 'payer',
        email: 'ada@example.com',
        membership: 'trainer',
        intended_plan: 'trainer',
        billing_status: 'active',
        access_approved: true
      };
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: function () { return current; },
        set: function (v) {
          if (v) {
            v.TURNSTILE_SITE_KEY = '';
            v.session = function () { return Promise.resolve(window.__session); };
            v.profile = function () { return Promise.resolve(window.__profile); };
            v.trainerRequestCount = function () { return Promise.resolve(0); };
            v.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
            var calls = 0;
            v.betaPricing = function () {
              calls += 1;
              window.__betaCalls = calls;
              if (calls === 1) {
                return new Promise(function (resolve) {
                  window.__releaseBeta = function () { resolve(false); };
                });
              }
              return Promise.resolve(false);
            };
          }
          current = v;
        }
      });
    });
    await page.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 1 });
    await page.goto(SITE.replace(/\/?$/, '/') + '#/subscriptions', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(function () {
      var note = document.querySelector('#app .beta-note');
      return location.hash.indexOf('#/subscriptions') === 0 && note && note.textContent === 'Standard monthly pricing.';
    });
    await page.evaluate(function () { window.__releaseBeta(); });
    await page.evaluate(function () {
      window.__session = null;
      window.__profile = null;
      location.hash = '';
    });
    await page.waitForFunction(function () {
      var landing = document.getElementById('landing');
      return (location.hash === '' || location.hash === '#') && landing && getComputedStyle(landing).display !== 'none' && document.querySelector('#landing-plans .plan');
    });
    await new Promise(function (resolve) { setTimeout(resolve, 300); });
    const seen = await page.evaluate(function () {
      return {
        note: (document.querySelector('#landing-plans .beta-note') || {}).textContent || '',
        now: Array.prototype.map.call(document.querySelectorAll('#landing-plans .now'), function (el) { return el.textContent; }),
        was: Array.prototype.map.call(document.querySelectorAll('#landing-plans .was'), function (el) { return el.textContent; }),
        betaPills: document.querySelectorAll('#landing-plans .pill.amber').length,
        lifetime: document.body.innerText.indexOf('Lifetime beta pricing for the first 100 subscribers') !== -1
      };
    });
    assert.deepStrictEqual(seen.now, ['Free', '$19.99', '$39.99', '$59.99']);
    assert.deepStrictEqual(seen.was, []);
    assert.strictEqual(seen.betaPills, 0);
    assert.strictEqual(seen.note, 'Standard monthly pricing.');
    assert.strictEqual(seen.lifetime, false);
  } finally {
    await browser.close();
  }
  console.log('HOME PRICING BETA OFF OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
