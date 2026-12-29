// Signed-out Home title row and Start free trial link.
// node tests/home-trial.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const TITLE = 'Professional training tools for managing clients and coaching programs.';
const ROW = '<div class="landing-trial"><h1>' + TITLE + '</h1><div class="landing-trial-slot"><a href="/?trial=1">Start free trial</a></div></div>';

assert.strictEqual(html.split(ROW).length - 1, 1);
assert.ok(html.indexOf('<div class="landing-shell landing-wrap">\n' + ROW + '\n<div class="landing-features">') !== -1);
assert.strictEqual(html.split('href="/?trial=1"').length - 1, 1);
assert.strictEqual(html.indexOf('data-landing-join'), -1);
assert.strictEqual(html.indexOf('data-landing-plan'), -1);

const SITE = process.argv[2];
if (!SITE) {
  console.log('HOME TRIAL OK');
  process.exit(0);
}

const pp = require('puppeteer-core');
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

function gaUrl(url) {
  return /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|google\.com\/g\/collect|google\.com\/ccm\//.test(url);
}

function stubTag() {
  return '(function(){window.__gaHits=window.__gaHits||[];if(window["ga-disable-G-YEWFXLKCVK"])return;var q=window.dataLayer||[];for(var i=0;i<q.length;i++){var row=q[i];if(row)window.__gaHits.push({cmd:row[0]});}})();';
}

function siteUrl(base, extra) {
  const u = new URL(base);
  u.hostname = 'coachtrainerapp.com';
  return u.origin + (extra || '/');
}

async function withPage(browser) {
  const page = await browser.newPage();
  const hits = [];
  const scripts = [];
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (!gaUrl(url)) return req.continue();
    if (/gtag\/js/.test(url)) {
      scripts.push(url);
      return req.respond({ status: 200, contentType: 'application/javascript', body: stubTag() });
    }
    hits.push(url);
    return req.respond({ status: 204, body: '' });
  });
  await page.evaluateOnNewDocument(function () {
    var current;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (v) {
          v.TURNSTILE_SITE_KEY = '';
          v.session = function () { return Promise.resolve(null); };
        }
        current = v;
      }
    });
  });
  return { page: page, hits: hits, scripts: scripts };
}

(async function () {
  const browser = await pp.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--host-resolver-rules=MAP coachtrainerapp.com 127.0.0.1']
  });
  try {
    const home = await withPage(browser);
    await home.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await home.page.waitForFunction(function () {
      return document.querySelector('#landing .landing-trial h1') && (window.__gaHits || []).length > 0;
    });
    const seen = await home.page.evaluate(function (title) {
      var wrap = document.querySelector('.landing-wrap');
      var row = wrap && wrap.querySelector('.landing-trial');
      var features = wrap && wrap.querySelector('.landing-features');
      var h1 = row && row.querySelector('h1');
      var link = row && row.querySelector('a');
      return {
        rows: document.querySelectorAll('#landing .landing-trial').length,
        beforeFeatures: !!(row && features && row.nextElementSibling === features),
        title: h1 ? h1.textContent : '',
        href: link ? link.getAttribute('href') : '',
        landing: !!(row && document.getElementById('landing').contains(row)),
        join: link ? link.hasAttribute('data-landing-join') : true,
        plan: link ? link.hasAttribute('data-landing-plan') : true
      };
    }, TITLE);
    assert.strictEqual(seen.rows, 1);
    assert.strictEqual(seen.beforeFeatures, true);
    assert.strictEqual(seen.title, TITLE);
    assert.strictEqual(seen.href, '/?trial=1');
    assert.strictEqual(seen.landing, true);
    assert.strictEqual(seen.join, false);
    assert.strictEqual(seen.plan, false);

    await home.page.evaluate(function () {
      document.addEventListener('click', function (e) {
        var a = e.target && e.target.closest && e.target.closest('a[href="/?trial=1"]');
        if (a) e.preventDefault();
      });
    });
    await home.page.click('#landing .landing-trial a[href="/?trial=1"]');
    assert.strictEqual(await home.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await home.page.close();

    const trial = await withPage(browser);
    await trial.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await trial.page.waitForSelector('#landing .landing-trial a[href="/?trial=1"]');
    trial.scripts.length = 0;
    trial.hits.length = 0;
    await Promise.all([
      trial.page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      trial.page.click('#landing .landing-trial a[href="/?trial=1"]')
    ]);
    await trial.page.waitForSelector('[data-auth="up"]');
    const trialView = await trial.page.evaluate(function () {
      return {
        search: location.search,
        hash: location.hash,
        button: document.querySelector('[data-auth="up"]').textContent,
        invite: !!document.getElementById('invite-code'),
        scripts: Array.prototype.map.call(document.scripts, function (s) { return s.src; }).filter(function (src) {
          return src.indexOf('googletagmanager.com') !== -1 || src.indexOf('gtag/js') !== -1;
        }),
        hits: window.__gaHits || [],
        eligible: window.__wbGaLanding
      };
    });
    assert.ok(trialView.search.indexOf('trial=1') !== -1);
    assert.strictEqual(trialView.hash, '#/join');
    assert.strictEqual(trialView.button, 'Create account / redeem trial');
    assert.strictEqual(trialView.invite, false);
    assert.strictEqual(trialView.eligible, false);
    assert.strictEqual(trialView.scripts.length, 0);
    assert.strictEqual(trialView.hits.length, 0);
    assert.strictEqual(trial.scripts.length, 0);
    assert.strictEqual(trial.hits.length, 0);
    await trial.page.close();
  } finally {
    await browser.close();
  }
  console.log('HOME TRIAL OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
