// Signed-out Home title row and Start free trial link.
// node tests/home-trial.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const TITLE = 'Professional training tools for managing clients and coaching programs.';
const ROW = '<div class="landing-trial"><h1>' + TITLE + '</h1><div class="landing-trial-slot"><a href="/?trial=1"><span class="trial-label">Start free trial</span></a></div></div>';

assert.strictEqual(html.split(ROW).length - 1, 1);
assert.ok(html.indexOf('<div class="landing-shell landing-wrap">\n' + ROW + '\n<div class="landing-features">') !== -1);
assert.strictEqual(html.split('href="/?trial=1"').length - 1, 1);
assert.strictEqual(ROW.indexOf('data-landing-join'), -1);
assert.strictEqual(ROW.indexOf('data-landing-plan'), -1);
assert.ok(css.indexOf('.landing-trial a,.landing-trial a:visited{display:inline-flex;flex:none;align-items:center;justify-content:center;position:relative;box-sizing:border-box;width:100px;height:30px;padding:0 6px;border:0;border-radius:4px;background:#2563eb;color:#fff;font-size:12px;line-height:16px;font-weight:700') !== -1);
assert.ok(css.indexOf('.landing-trial .trial-label{display:inline-block;transform:translateY(.5px)}') !== -1);
assert.ok(css.indexOf('.landing-trial a::after{content:"";position:absolute;left:0;right:0;top:50%;height:44px;transform:translateY(-50%)}') !== -1);
assert.ok(css.indexOf('#landing .landing-trial h1{flex:0 1 auto;width:100%;max-width:20em;min-width:0;margin:0;padding:0;font-size:clamp(35px,calc(35px + (100vw - 900px) * 5 / 96),40px);line-height:calc(48 / 44)') !== -1);
assert.ok(css.indexOf('#landing .landing-trial a,#landing .landing-trial a:visited{display:inline-flex;position:relative;box-sizing:border-box;width:161.125px;height:48px;padding:0 24px;') !== -1);
assert.ok(css.indexOf('font-size:16px;line-height:20px;font-weight:700;letter-spacing:0') !== -1);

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
    if (/supabase\.co/.test(url)) {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
      };
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors, body: '' });
      if (/beta_mode_enabled/.test(url)) {
        return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: 'true' });
      }
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: '{}' });
    }
    if (/stripe\.com|stripe\.network|kinisiexercises/.test(url)) {
      return req.respond({ status: 204, body: '' });
    }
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

    async function trialMetrics(page, width, height) {
      await page.setViewport({ width: width, height: height, deviceScaleFactor: 1 });
      return page.evaluate(function () {
        var h1 = document.querySelector('#landing .landing-trial h1');
        var btn = document.querySelector('#landing .landing-trial a[href="/?trial=1"]');
        var box = btn.getBoundingClientRect();
        var style = getComputedStyle(h1);
        var line = parseFloat(style.lineHeight);
        return {
          width: box.width,
          height: box.height,
          fontSize: getComputedStyle(btn).fontSize,
          titleSize: style.fontSize,
          titleLines: Math.round(h1.getBoundingClientRect().height / line)
        };
      });
    }
    const phoneSize = await trialMetrics(home.page, 390, 844);
    assert.ok(Math.abs(phoneSize.width - 100) < 0.1, 'phone button width ' + phoneSize.width);
    assert.ok(Math.abs(phoneSize.height - 30) < 0.1, 'phone button height ' + phoneSize.height);
    assert.strictEqual(phoneSize.fontSize, '12px');
    assert.strictEqual(phoneSize.titleSize, '12.5px');
    assert.strictEqual(phoneSize.titleLines, 2);
    const deskSize = await trialMetrics(home.page, 1280, 800);
    assert.ok(Math.abs(deskSize.width - 161.125) < 0.1, 'desktop button width ' + deskSize.width);
    assert.ok(Math.abs(deskSize.height - 48) < 0.1, 'desktop button height ' + deskSize.height);
    assert.strictEqual(deskSize.fontSize, '16px');
    assert.strictEqual(deskSize.titleSize, '40px');
    assert.strictEqual(deskSize.titleLines, 2);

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

    async function backHome(page, open) {
      await open(page);
      await page.waitForSelector('#app .gate a.back-home');
      const link = await page.evaluate(function () {
        var a = document.querySelector('#app .gate a.back-home');
        var sw = document.querySelector('[data-auth="switch"]');
        return { href: a.getAttribute('href'), text: a.textContent, afterSwitch: !!(sw && sw.nextElementSibling === a), auth: a.hasAttribute('data-auth') };
      });
      assert.strictEqual(link.href, '/');
      assert.strictEqual(link.text, 'Back to Home');
      assert.strictEqual(link.afterSwitch, true);
      assert.strictEqual(link.auth, false);
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
        page.click('#app .gate a.back-home')
      ]);
      await page.waitForFunction(function () {
        var landing = document.getElementById('landing');
        return location.pathname === '/' && location.search === '' && (location.hash === '' || location.hash === '#') && landing && getComputedStyle(landing).display !== 'none';
      });
    }

    await backHome(trial.page, function (page) { return page.goto(siteUrl(SITE, '/?trial=1'), { waitUntil: 'domcontentloaded' }); });
    await trial.page.click('.landing-bar a[href="#/signin"]');
    await trial.page.waitForFunction(function () { return location.hash === '#/signin' && location.search === '' && document.querySelector('[data-auth="in"]'); });
    assert.strictEqual(await trial.page.evaluate(function () { return document.getElementById('title').textContent; }), 'Sign in');
    await trial.page.close();

    const join = await withPage(browser);
    await backHome(join.page, function (page) { return page.goto(siteUrl(SITE, '/#/join'), { waitUntil: 'domcontentloaded' }); });
    await join.page.close();

    const signin = await withPage(browser);
    await backHome(signin.page, function (page) { return page.goto(siteUrl(SITE, '/#/signin'), { waitUntil: 'domcontentloaded' }); });
    await signin.page.close();

    const trialIn = await withPage(browser);
    await trialIn.page.goto(siteUrl(SITE, '/?trial=1'), { waitUntil: 'domcontentloaded' });
    await trialIn.page.waitForSelector('[data-auth="switch"]');
    await trialIn.page.click('[data-auth="switch"]');
    await trialIn.page.waitForFunction(function () { return location.hash === '#/signin' && location.search.indexOf('trial=1') !== -1 && document.querySelector('[data-auth="in"]'); });
    assert.strictEqual(await trialIn.page.evaluate(function () { return document.querySelector('.trial-callout') && document.querySelector('.trial-callout').textContent; }), 'Sign in to continue your 2-week free trial. $0 today.');
    await backHome(trialIn.page, function () { return Promise.resolve(); });
    await trialIn.page.close();

    const flow = await withPage(browser);
    await flow.page.goto(siteUrl(SITE, '/?trial=1'), { waitUntil: 'domcontentloaded' });
    await flow.page.waitForSelector('[data-auth="up"]');
    assert.strictEqual(await flow.page.$eval('[data-auth="up"]', function (el) { return el.textContent; }), 'Create account / redeem trial');
    await flow.page.click('[data-auth="switch"]');
    await flow.page.waitForFunction(function () { return location.hash === '#/signin' && location.search.indexOf('trial=1') !== -1 && document.querySelector('[data-auth="in"]'); });
    await flow.page.click('[data-auth="forgot"]');
    await flow.page.waitForFunction(function () { return location.hash === '#/forgot' && document.getElementById('title') && document.getElementById('title').textContent === 'Forgot password'; });
    assert.strictEqual(await flow.page.$('#app .gate a.back-home'), null);
    await flow.page.close();
  } finally {
    await browser.close();
  }
  console.log('HOME TRIAL OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
