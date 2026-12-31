// Public landing Google Analytics: eligibility, one cleaned page view, and stop.
// Unit checks never contact Google. Browser checks stub the tag and mock auth.
// node tests/analytics.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const landing = fs.readFileSync(path.join(root, 'landing.js'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

assert.strictEqual(html.indexOf('googletagmanager.com'), -1);
assert.strictEqual(html.indexOf('google-analytics.com'), -1);
assert.strictEqual(html.indexOf('G-YEWFXLKCVK'), -1);
assert.ok(html.indexOf('window.__wbGaLanding') !== -1);
assert.ok(html.indexOf("location.hostname === 'coachtrainerapp.com'") !== -1);
assert.ok(app.indexOf('WBLanding.bareHash()') !== -1);
assert.ok(app.indexOf('function go(h) { stopPublicAnalytics(); location.hash = h; }') !== -1);
assert.ok(app.indexOf('function hideLanding() {\n    stopPublicAnalytics();') !== -1);
assert.ok(app.indexOf('function goTrialPicker() {\n    stopPublicAnalytics();') !== -1);
assert.strictEqual(app.indexOf('stopPublicAnalytics();\n      var joinBtn'), -1);
assert.ok(landing.indexOf('a[href^="#/"], [data-landing-join], [data-landing-plan], a[href="/?trial=1"]') !== -1);
assert.ok(landing.indexOf('} catch (e) { stopPublicAnalytics(); }') !== -1);
assert.ok(html.indexOf('Object.create(null)') !== -1);
assert.ok(landing.indexOf('Object.create(null)') !== -1);
assert.ok(landing.indexOf("origin === 'null'") !== -1);
assert.ok(app.indexOf('startPublicAnalytics();') !== -1);
assert.ok(app.indexOf('function showLanding() {\n    if (!landingEl) return;\n    document.documentElement.classList.remove') !== -1);
assert.strictEqual(app.slice(app.indexOf('function showLanding()'), app.indexOf('function showRepeatTrialNotice()')).indexOf('startPublicAnalytics'), -1);
assert.ok(landing.indexOf("page_location: 'https://coachtrainerapp.com/'") !== -1);
assert.ok(landing.indexOf('allow_google_signals: false') !== -1);
assert.ok(landing.indexOf('allow_ad_personalization_signals: false') !== -1);
assert.ok(landing.indexOf("ad_storage: 'denied'") !== -1);
assert.ok(landing.indexOf("WBAuth.onAuth") !== -1);
assert.ok(privacy.indexOf('We do not use advertising cookies. We use Google Analytics only on our public home page') !== -1);
assert.ok(privacy.indexOf('https://policies.google.com/technologies/partner-sites') !== -1);
assert.ok(privacy.indexOf('Google Analytics keeps visit-event data for 2 months and visitor-level data for up to 14 months.') !== -1);
assert.ok(privacy.indexOf('For visitors in the European Economic Area, the United Kingdom, and Switzerland, Google Analytics cookies are turned off, and Google Analytics receives only limited visit signals without those cookies.') !== -1);
assert.ok(landing.indexOf("analytics_storage: 'denied'") !== -1);
assert.strictEqual(landing.indexOf('url_passthrough'), -1);
assert.strictEqual(app.indexOf('function gaBareHash('), -1);
assert.strictEqual(app.indexOf('function startPublicAnalytics() {\n    try {'), -1);
assert.ok(sw.indexOf('url.origin !== self.location.origin') !== -1);

function loadHead(state) {
  const start = html.indexOf('(function () {');
  const end = html.indexOf('})();', start);
  const src = html.slice(start, end + 5);
  const store = state.store || {};
  const localStorage = {
    get length() {
      if (state.throwStore) throw new Error('blocked');
      return Object.keys(store).length;
    },
    key: function (i) { return Object.keys(store)[i] || null; },
    getItem: function (k) {
      if (state.throwStore) throw new Error('blocked');
      return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null;
    }
  };
  const window = { __wbGaLanding: false };
  const document = { documentElement: { classList: { add: function () {} } } };
  const location = {
    search: state.search || '',
    hash: state.hash || '',
    hostname: state.hostname || 'coachtrainerapp.com',
    pathname: state.pathname || '/'
  };
  vm.runInNewContext(src, { window: window, document: document, location: location, localStorage: localStorage });
  return window.__wbGaLanding;
}

assert.strictEqual(loadHead({}), true);
assert.strictEqual(loadHead({ search: '?utm_source=news&utm_medium=email' }), true);
assert.strictEqual(loadHead({ hostname: 'www.coachtrainerapp.com' }), false);
assert.strictEqual(loadHead({ pathname: '/privacy.html' }), false);
assert.strictEqual(loadHead({ hash: '#/signin' }), false);
assert.strictEqual(loadHead({ hash: '#access_token=tok' }), false);
assert.strictEqual(loadHead({ search: '?invite=ABCD2345' }), false);
assert.strictEqual(loadHead({ search: '?code=reset-code' }), false);
assert.strictEqual(loadHead({ search: '?token_hash=abc' }), false);
assert.strictEqual(loadHead({ search: '?trial=1' }), false);
assert.strictEqual(loadHead({ search: '?wbout=1' }), false);
assert.strictEqual(loadHead({ search: '?foo=1' }), false);
assert.strictEqual(loadHead({ search: '?toString=1' }), false);
assert.strictEqual(loadHead({ search: '?utm_source=bad value' }), false);
assert.strictEqual(loadHead({ store: { 'sb-thyrgloermygnezfareg-auth-token': '{"access_token":"abc"}' } }), false);
assert.strictEqual(loadHead({ throwStore: true }), false);

const SITE = process.argv[2];
if (!SITE) {
  console.log('ANALYTICS OK');
  process.exit(0);
}

const pp = require('puppeteer-core');
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

function gaUrl(url) {
  return /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|google\.com\/g\/collect|google\.com\/ccm\//.test(url);
}

function stubTag() {
  return [
    '(function(){',
    'window.__gaHits = window.__gaHits || [];',
    'var id = "G-YEWFXLKCVK";',
    'if (window["ga-disable-" + id]) return;',
    'var q = window.dataLayer || [];',
    'for (var i = 0; i < q.length; i++) {',
    '  var row = q[i];',
    '  if (!row) continue;',
    '  window.__gaHits.push({ cmd: row[0], a: row[1], b: row[2] || null });',
    '}',
    '})();'
  ].join('');
}

async function withPage(browser, setup) {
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
        if (v && !v.__gaStub) {
          v.__gaStub = true;
          v.TURNSTILE_SITE_KEY = '';
          if (!v.__keepSession) v.session = function () { return Promise.resolve(null); };
        }
        current = v;
      }
    });
  });
  if (setup) await setup(page);
  return { page: page, hits: hits, scripts: scripts };
}

function siteUrl(base, extra) {
  const u = new URL(base);
  u.hostname = 'coachtrainerapp.com';
  return u.origin + (extra || '/');
}

(async function () {
  const origin = new URL(SITE).origin;
  const browser = await pp.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--host-resolver-rules=MAP coachtrainerapp.com 127.0.0.1']
  });
  try {
    const clean = await withPage(browser);
    await clean.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await clean.page.waitForFunction(function () {
      return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1;
    });
    await clean.page.waitForFunction(function () { return (window.__gaHits || []).length > 0; });
    const sent = await clean.page.evaluate(function () {
      return {
        eligible: window.__wbGaLanding,
        disable: window['ga-disable-G-YEWFXLKCVK'] === true,
        hits: window.__gaHits || [],
        scripts: Array.prototype.map.call(document.scripts, function (s) { return s.src; }).filter(function (src) { return src.indexOf('gtag/js') !== -1; })
      };
    });
    assert.strictEqual(sent.eligible, true);
    assert.strictEqual(sent.disable, false);
    assert.strictEqual(sent.scripts.length, 1);
    const configs = sent.hits.filter(function (row) { return row.cmd === 'config'; });
    assert.strictEqual(configs.length, 1);
    assert.strictEqual(configs[0].a, 'G-YEWFXLKCVK');
    assert.strictEqual(configs[0].b.page_location, 'https://coachtrainerapp.com/');
    assert.strictEqual(configs[0].b.allow_google_signals, false);
    assert.strictEqual(configs[0].b.allow_ad_personalization_signals, false);
    assert.strictEqual(configs[0].b.page_title, 'Coach Trainer App | Build, Run, and Track Client Training');
    const consents = sent.hits.filter(function (row) { return row.cmd === 'consent'; });
    const consent = consents[0];
    assert.ok(consent);
    assert.strictEqual(consent.b.ad_storage, 'denied');
    assert.strictEqual(consent.b.ad_user_data, 'denied');
    assert.strictEqual(consent.b.ad_personalization, 'denied');
    assert.strictEqual(consents.length, 2);
    const configAt = sent.hits.findIndex(function (row) { return row.cmd === 'config'; });
    const consentAts = sent.hits.map(function (row, i) { return row.cmd === 'consent' ? i : -1; }).filter(function (i) { return i >= 0; });
    assert.ok(consentAts[0] < configAt && consentAts[1] < configAt);
    assert.strictEqual(consents[1].b.analytics_storage, 'denied');
    ['GB', 'CH', 'DE', 'GR', 'NO'].forEach(function (code) {
      assert.ok(consents[1].b.region.indexOf(code) !== -1, code);
    });
    assert.strictEqual(consents[1].b.region.indexOf('US'), -1);
    assert.strictEqual(clean.hits.length, 0);
    await clean.page.close();

    async function noScript(setup, extra) {
      const ctx = await withPage(browser, setup);
      await ctx.page.goto(siteUrl(SITE, extra || '/'), { waitUntil: 'domcontentloaded' });
      await ctx.page.waitForFunction(function () { return document.getElementById('landing') || document.getElementById('app'); });
      await new Promise(function (r) { setTimeout(r, 400); });
      const state = await ctx.page.evaluate(function () {
        return {
          eligible: window.__wbGaLanding,
          scripts: Array.prototype.map.call(document.scripts, function (s) { return s.src; }).filter(function (src) { return src.indexOf('googletagmanager.com') !== -1 || src.indexOf('gtag/js') !== -1; }),
          hits: window.__gaHits || []
        };
      });
      assert.strictEqual(state.scripts.length, 0, extra + ' loaded a Google script');
      assert.strictEqual(state.hits.length, 0, extra + ' processed tag commands');
      assert.strictEqual(ctx.scripts.length, 0, extra + ' requested gtag');
      await ctx.page.close();
      return state;
    }

    await noScript(function (page) {
      return page.evaluateOnNewDocument(function () {
        localStorage.setItem('sb-thyrgloermygnezfareg-auth-token', '{"access_token":"abc"}');
      });
    }, '/');
    await noScript(function (page) {
      return page.evaluateOnNewDocument(function () {
        var store = window.localStorage;
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get: function () {
            return {
              get length() { throw new Error('blocked'); },
              key: function (i) { return store.key(i); },
              getItem: function () { throw new Error('blocked'); },
              setItem: function (k, v) { return store.setItem(k, v); },
              removeItem: function (k) { return store.removeItem(k); },
              clear: function () { return store.clear(); }
            };
          }
        });
      });
    }, '/');
    await noScript(null, '/?invite=ABCD2345');
    await noScript(null, '/?code=reset-code');
    await noScript(null, '/#access_token=tok');
    await noScript(null, '/?token_hash=abc');
    await noScript(null, '/?trial=1');
    await noScript(null, '/?wbout=1');
    await noScript(null, '/?foo=1');
    await noScript(null, '/?toString=1');

    const signed = await withPage(browser, function (page) {
      return page.evaluateOnNewDocument(function () {
        var current;
        Object.defineProperty(window, 'WBAuth', {
          configurable: true,
          enumerable: true,
          get: function () { return current; },
          set: function (v) {
            if (v) {
              v.TURNSTILE_SITE_KEY = '';
              v.session = function () { return Promise.resolve({ user: { id: 'u1', email: 'a@example.com' } }); };
              v.profile = function () { return Promise.resolve({ id: 'u1', email: 'a@example.com', membership: 'trainer', intended_plan: 'trainer' }); };
            }
            current = v;
          }
        });
      });
    });
    await signed.page.evaluateOnNewDocument(function () {
      localStorage.setItem('sb-thyrgloermygnezfareg-auth-token', '{"access_token":"abc"}');
    });
    await signed.page.goto(siteUrl(SITE, '/'), { waitUntil: 'domcontentloaded' });
    await signed.page.waitForSelector('#account-card', { timeout: 10000 });
    assert.strictEqual(signed.scripts.length, 0);
    await signed.page.close();

    await noScript(null, '/#/workouts');
    await noScript(null, '/#/signin');

    const stay = await withPage(browser);
    await stay.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await stay.page.waitForFunction(function () { return (window.__gaHits || []).some(function (row) { return row.cmd === 'config'; }); });
    await stay.page.click('.landing-feature h2');
    assert.strictEqual(await stay.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), false);
    await stay.page.close();

    const stop = await withPage(browser);
    await stop.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await stop.page.waitForFunction(function () { return (window.__gaHits || []).some(function (row) { return row.cmd === 'config'; }); });
    await stop.page.click('.landing-bar a[href="#/signin"]');
    await stop.page.waitForFunction(function () { return location.hash === '#/signin'; });
    assert.strictEqual(await stop.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await stop.page.evaluate(function () { location.hash = ''; });
    await stop.page.waitForFunction(function () {
      var landing = document.getElementById('landing');
      return (location.hash === '' || location.hash === '#') && landing && getComputedStyle(landing).display !== 'none';
    });
    assert.strictEqual(await stop.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await stop.page.close();

    const join = await withPage(browser);
    await join.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await join.page.waitForSelector('[data-landing-join]');
    await join.page.click('[data-landing-join]');
    await join.page.waitForFunction(function () { return location.hash === '#/join'; });
    assert.strictEqual(await join.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await join.page.close();

    const appNav = await withPage(browser);
    await appNav.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await appNav.page.waitForFunction(function () { return (window.__gaHits || []).length > 0; });
    await appNav.page.evaluate(function () { location.hash = '#/workouts'; });
    await appNav.page.waitForFunction(function () { return location.hash.indexOf('#/') === 0; });
    assert.strictEqual(await appNav.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await appNav.page.close();

    const otherTab = await withPage(browser);
    await otherTab.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await otherTab.page.waitForFunction(function () { return (window.__gaHits || []).length > 0; });
    await otherTab.page.evaluate(function () {
      window.dispatchEvent(new StorageEvent('storage', { key: 'sb-thyrgloermygnezfareg-auth-token', newValue: '{"access_token":"abc"}' }));
    });
    assert.strictEqual(await otherTab.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await otherTab.page.close();

    const authStop = await withPage(browser, function (page) {
      return page.evaluateOnNewDocument(function () {
        window.__gaAuthFns = [];
        var current;
        var prev = Object.getOwnPropertyDescriptor(window, 'WBAuth');
        Object.defineProperty(window, 'WBAuth', {
          configurable: true,
          enumerable: true,
          get: function () { return current; },
          set: function (v) {
            if (prev && typeof prev.set === 'function') prev.set(v);
            current = prev && typeof prev.get === 'function' ? prev.get() : v;
            if (current && typeof current.onAuth === 'function' && !current.__gaAuthWrapped) {
              var orig = current.onAuth.bind(current);
              current.onAuth = function (fn) {
                window.__gaAuthFns.push(fn);
                return orig(fn);
              };
              current.__gaAuthWrapped = true;
            }
          }
        });
      });
    });
    await authStop.page.goto(siteUrl(SITE, '/'), { waitUntil: 'networkidle0' });
    await authStop.page.waitForFunction(function () { return (window.__gaHits || []).some(function (row) { return row.cmd === 'config'; }); });
    await authStop.page.evaluate(function () { return window.WBLanding.loadApp(); });
    await authStop.page.waitForFunction(function () { return (window.__gaAuthFns || []).length > 0; });
    await authStop.page.evaluate(function () {
      (window.__gaAuthFns || []).forEach(function (fn) {
        fn('SIGNED_IN', { user: { id: 'u2', email: 'b@example.com' } });
      });
    });
    assert.strictEqual(await authStop.page.evaluate(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; }), true);
    await authStop.page.close();

    const delayed = await browser.newPage();
    let release;
    const held = new Promise(function (resolve) { release = resolve; });
    await delayed.setRequestInterception(true);
    delayed.on('request', function (req) {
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
      if (/gtag\/js/.test(url)) {
        held.then(function () {
          req.respond({ status: 200, contentType: 'application/javascript', body: stubTag() });
        });
        return;
      }
      if (gaUrl(url)) return req.respond({ status: 204, body: '' });
      req.continue();
    });
    await delayed.evaluateOnNewDocument(function () {
      var current;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true, enumerable: true,
        get: function () { return current; },
        set: function (v) {
          if (v) { v.TURNSTILE_SITE_KEY = ''; v.session = function () { return Promise.resolve(null); }; }
          current = v;
        }
      });
    });
    await delayed.goto(siteUrl(SITE, '/'), { waitUntil: 'domcontentloaded' });
    await delayed.waitForFunction(function () {
      return Array.prototype.some.call(document.scripts, function (s) { return s.src.indexOf('gtag/js') !== -1; });
    });
    await delayed.click('.landing-bar a[href="#/signin"]');
    await delayed.waitForFunction(function () { return window['ga-disable-G-YEWFXLKCVK'] === true; });
    const queued = await delayed.evaluate(function () { return (window.dataLayer || []).length; });
    assert.strictEqual(queued, 0);
    release();
    await new Promise(function (r) { setTimeout(r, 300); });
    assert.strictEqual(await delayed.evaluate(function () { return (window.__gaHits || []).length; }), 0);
    await delayed.close();

    const ref = await withPage(browser);
    await ref.page.goto(siteUrl(SITE, '/privacy.html?from=secret&email=a@b.c'), { waitUntil: 'domcontentloaded' });
    await Promise.all([
      ref.page.waitForNavigation({ waitUntil: 'networkidle0' }),
      ref.page.$eval('a[href="./"]', function (a) { a.click(); })
    ]);
    await ref.page.waitForFunction(function () { return (window.__gaHits || []).some(function (row) { return row.cmd === 'config'; }); });
    const referrer = await ref.page.evaluate(function () {
      var row = (window.__gaHits || []).filter(function (hit) { return hit.cmd === 'config'; })[0];
      return { sent: row && row.b && row.b.page_referrer, raw: document.referrer };
    });
    assert.ok(referrer.raw.indexOf('?from=secret') !== -1, referrer.raw);
    assert.strictEqual(referrer.sent, new URL(siteUrl(SITE, '/')).origin);
    await ref.page.close();
  } finally {
    await browser.close();
  }
  console.log('ANALYTICS OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
