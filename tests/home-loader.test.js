// Home loads only landing code on a plain signed-out visit.
// Other entries load the full app first. Local stubs only.
// node tests/home-loader.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const landing = fs.readFileSync(path.join(root, 'landing.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

assert.ok(html.indexOf('window.__wbLoadAppNow') !== -1);
assert.ok(html.indexOf("['auth-config.js', 'membership.js', 'landing.js']") !== -1);
assert.ok(html.indexOf('vendor/supabase.js') !== -1);
assert.ok(landing.indexOf('function paint() { host.innerHTML = landingPlansHtml(); }') !== -1);
assert.strictEqual(landing.indexOf('if (!host.childElementCount) paint();'), -1);
assert.ok(landing.indexOf('function loadApp(') !== -1);
assert.ok(landing.indexOf('if (loadPromise) return loadPromise') !== -1);
assert.ok(landing.indexOf('loadPromise = null') !== -1);
assert.ok(sw.indexOf("'/landing.js'") !== -1);
assert.ok(sw.indexOf("'/auth-config.js'") !== -1);
assert.strictEqual(landing.indexOf('thyrgloermygnezfareg.supabase.co'), -1);
assert.strictEqual(landing.indexOf('sb_publishable_'), -1);
const full = [
  'auth-config.js',
  'vendor/supabase.js',
  'model.js',
  'membership.js',
  'landing.js',
  'spinner.js',
  'profile.js',
  'invites.js',
  'sharing.js',
  'library.js',
  'media.js',
  'delete-account.js',
  'feedback.js',
  'billing.js',
  'download-data.js',
  'sheet-drag.js',
  'auth.js',
  'app.js'
];
const htmlFull = html.match(/\? \[([^\]]+)\]/);
assert.ok(htmlFull, 'index.html full script list');
const htmlScripts = [];
htmlFull[1].replace(/'([^']+)'/g, function (_, src) { htmlScripts.push(src); return _; });
assert.deepStrictEqual(htmlScripts, full);
const landFull = landing.match(/var APP_SCRIPTS = \[([\s\S]*?)\];/);
assert.ok(landFull, 'landing.js APP_SCRIPTS');
const landScripts = [];
landFull[1].replace(/'([^']+)'/g, function (_, src) { landScripts.push(src); return _; });
assert.deepStrictEqual(landScripts, full);
full.forEach(function (src) {
  assert.ok(sw.indexOf("'/" + src + "'") !== -1, 'sw precache ' + src);
});

const SITE = process.argv[2];
if (!SITE) {
  console.log('HOME LOADER OK');
  process.exit(0);
}

const pp = require('puppeteer-core');
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const stubAuth = require('./allow.js').stubAuth;

function scriptName(url) {
  try { return new URL(url).pathname.replace(/^\//, ''); } catch (e) { return url; }
}

async function withPage(browser, setup, opts) {
  opts = opts || {};
  const page = await browser.newPage();
  const scripts = [];
  const searches = [];
  page.on('request', function (req) {
    if (req.resourceType() === 'script') scripts.push(scriptName(req.url()));
  });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (/supabase\.co/.test(url)) {
      searches.push({ url: url, page: '' });
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
      };
      if (req.method() === 'OPTIONS') {
        return req.respond({ status: 204, headers: cors, body: '' });
      }
      if (/beta_mode_enabled/.test(url)) {
        return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: opts.beta === false ? 'false' : 'true' });
      }
      return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: '{}' });
    }
    if (/stripe\.com|googletagmanager|google-analytics|kinisiexercises/.test(url)) {
      return req.respond({ status: 204, body: '' });
    }
    req.continue();
  });
  if (setup) await setup(page);
  page.__scripts = scripts;
  return page;
}

function loadedApp(scripts) {
  return scripts.indexOf('app.js') !== -1 && scripts.indexOf('vendor/supabase.js') !== -1 && scripts.indexOf('auth.js') !== -1;
}

async function pageScripts(page) {
  const fromDom = await page.evaluate(function () {
    return Array.prototype.map.call(document.scripts, function (s) {
      var src = s.getAttribute('src') || '';
      return src.replace(/^\//, '');
    }).filter(Boolean);
  });
  const seen = (page.__scripts || []).concat(fromDom);
  return seen;
}

(async function () {
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--host-resolver-rules=MAP coachtrainerapp.com 127.0.0.1'] });
  try {
    const home = await withPage(browser, function (page) {
      return stubAuth(page, { session: null });
    });
    await home.goto(SITE, { waitUntil: 'domcontentloaded' });
    await home.waitForFunction(function () {
      return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1;
    });
    assert.deepStrictEqual(home.__scripts.filter(function (src) {
      return /^(vendor\/supabase|model|spinner|profile|invites|sharing|library|media|delete-account|feedback|billing|download-data|sheet-drag|auth|app)\.js$/.test(src);
    }), []);
    assert.ok(home.__scripts.indexOf('auth-config.js') !== -1);
    assert.ok(home.__scripts.indexOf('membership.js') !== -1);
    assert.ok(home.__scripts.indexOf('landing.js') !== -1);
    const homeText = await home.evaluate(function () { return document.getElementById('landing').innerText; });
    assert.ok(homeText.indexOf('Simple Plans for Every Coach') !== -1);
    assert.ok(homeText.indexOf('Join with invite code') !== -1);
    assert.ok(homeText.indexOf('Subscribe') !== -1);
    await home.close();

    async function opensApp(url, ready, setup) {
      const page = await withPage(browser, setup || function (p) { return stubAuth(p, { session: null }); });
      const seen = { search: '', hash: '' };
      await page.evaluateOnNewDocument(function () {
        window.__wbSupabaseHref = '';
        var desc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
      });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(ready);
      const scripts = await pageScripts(page);
      if (!seen.search) seen.search = await page.evaluate(function () { return window.__wbArrivalHref || location.href; });
      assert.ok(loadedApp(scripts), url + ' did not load the full app: ' + scripts.join(','));
      const state = await page.evaluate(function () {
        return { href: location.href, search: location.search, hash: location.hash, text: document.body.innerText };
      });
      await page.close();
      return { state: state, seen: seen, scripts: page.__scripts };
    }

    async function codeKept(extra, token) {
      const page = await withPage(browser, function (p) {
        return p.evaluateOnNewDocument(function () {
          window.__wbArrivalHref = location.href;
        }).then(function () { return stubAuth(p, { session: null }); });
      });
      await page.goto(SITE + extra, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(function () { return !!window.WBAuth; });
      const href = await page.evaluate(function () { return window.__wbArrivalHref || ''; });
      const scripts = await pageScripts(page);
      assert.ok(loadedApp(scripts), extra + ' did not load the full app');
      assert.ok(href.indexOf(token) !== -1, token + ' missing at first paint: ' + href);
      await page.close();
    }
    await codeKept('?type=recovery&code=reset-code', 'code=reset-code');
    await codeKept('?code=confirm-code&type=signup', 'code=confirm-code');
    await codeKept('?code=magic-code&type=magiclink', 'code=magic-code');

    await opensApp(SITE + '?invite=ABCD2345', function () {
      var h = document.querySelector('h2');
      var code = document.getElementById('invite-code');
      return h && h.textContent === 'Create your account' && code && /ABCD-?2345/.test(code.value);
    });
    await opensApp(SITE + '?invite=ABCD2345#/join', function () {
      var h = document.querySelector('h2');
      return h && h.textContent === 'Create your account';
    });
    await opensApp(SITE + '?trial=1', function () {
      return !!document.querySelector('[data-auth="up"]') || document.body.innerText.indexOf('Create your account') !== -1;
    });

    const signin = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await signin.goto(SITE, { waitUntil: 'domcontentloaded' });
    await signin.waitForFunction(function () { return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1; });
    assert.strictEqual((await pageScripts(signin)).indexOf('app.js'), -1);
    await signin.click('.landing-bar a[href="#/signin"]');
    await signin.waitForFunction(function () {
      var h = document.querySelector('h2');
      return h && h.textContent === 'Sign in';
    });
    assert.ok(loadedApp(await pageScripts(signin)));
    await signin.close();

    const signup = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await signup.goto(SITE, { waitUntil: 'domcontentloaded' });
    await signup.waitForSelector('.landing-end a[href="#/signin"]');
    await signup.click('.landing-end a[href="#/signin"]');
    await signup.waitForFunction(function () {
      var h = document.querySelector('h2');
      return h && (h.textContent === 'Sign in' || h.textContent === 'Create your account');
    });
    await signup.evaluate(function () { location.hash = '#/join'; });
    await signup.waitForFunction(function () {
      var h = document.querySelector('h2');
      return h && h.textContent === 'Create your account';
    });
    assert.ok(loadedApp(await pageScripts(signup)));
    await signup.close();

    const plans = ['enthusiast', 'trainer', 'master_trainer'];
    for (var i = 0; i < plans.length; i++) {
      const page = await withPage(browser, function (p) { return stubAuth(p, { session: null }); });
      await page.goto(SITE, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-landing-plan="' + plans[i] + '"]');
      await page.click('[data-landing-plan="' + plans[i] + '"]');
      await page.waitForFunction(function () {
        var h = document.querySelector('h2');
        return location.hash === '#/join' && h && h.textContent === 'Create your account';
      });
      const pick = await page.evaluate(function () { return sessionStorage.getItem('wb.plan.pick'); });
      assert.strictEqual(pick, plans[i]);
      assert.ok(loadedApp(await pageScripts(page)), plans[i]);
      await page.close();
    }

    const join = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await join.goto(SITE, { waitUntil: 'domcontentloaded' });
    await join.waitForSelector('[data-landing-join]');
    await join.click('[data-landing-join]');
    await join.waitForFunction(function () {
      var h = document.querySelector('h2');
      return location.hash === '#/join' && h && h.textContent === 'Create your account';
    });
    assert.ok(loadedApp(await pageScripts(join)));
    await join.close();

    const twice = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await twice.goto(SITE, { waitUntil: 'domcontentloaded' });
    await twice.waitForSelector('.landing-bar a[href="#/signin"]');
    await twice.evaluate(function () {
      var a = document.querySelector('.landing-bar a[href="#/signin"]');
      a.click();
      a.click();
    });
    await twice.waitForFunction(function () {
      var h = document.querySelector('h2');
      return h && h.textContent === 'Sign in';
    });
    const twiceScripts = await twice.evaluate(function () {
      return Array.prototype.map.call(document.scripts, function (s) { return s.getAttribute('src') || ''; });
    });
    const appLoads = twiceScripts.filter(function (src) { return src === 'app.js'; }).length;
    const supabaseLoads = twiceScripts.filter(function (src) { return src === 'vendor/supabase.js'; }).length;
    assert.strictEqual(appLoads, 1, 'double tap loaded app.js ' + appLoads + ' times');
    assert.strictEqual(supabaseLoads, 1, 'double tap loaded supabase ' + supabaseLoads + ' times');
    await twice.close();

    async function staleBetaPaint(betaOn) {
      const page = await withPage(browser, function (p) {
        return stubAuth(p, { session: null });
      }, { beta: betaOn });
      await page.goto(SITE, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(function (on) {
        return window.WBLanding && WBLanding.betaOn() === on && document.querySelector('#landing-plans .plan');
      }, {}, betaOn);
      await page.evaluate(function () {
        document.getElementById('landing-plans').innerHTML = '<article class="card plan"><span class="pill amber">Beta</span><div class="price"><span class="was">$19.99</span><span class="now">$9.99</span></div></article>';
        WBLanding.fillPlans();
      });
      const view = await page.evaluate(function () {
        var host = document.getElementById('landing-plans');
        return {
          text: host.innerText,
          pills: host.querySelectorAll('.pill.amber').length,
          was: host.querySelectorAll('.price .was').length,
          beta: WBLanding.betaOn()
        };
      });
      await page.close();
      return view;
    }
    const betaOff = await staleBetaPaint(false);
    assert.strictEqual(betaOff.beta, false);
    assert.ok(betaOff.text.indexOf('$19.99') !== -1);
    assert.ok(betaOff.text.indexOf('$39.99') !== -1);
    assert.ok(betaOff.text.indexOf('$59.99') !== -1);
    assert.ok(betaOff.text.indexOf('Standard monthly pricing.') !== -1);
    assert.strictEqual(betaOff.pills, 0);
    assert.strictEqual(betaOff.was, 0);
    const betaOn = await staleBetaPaint(true);
    assert.strictEqual(betaOn.beta, true);
    assert.ok(betaOn.text.indexOf('$9.99') !== -1);
    assert.ok(betaOn.text.indexOf('Lifetime beta pricing for the first 100 subscribers') !== -1);
    assert.ok(betaOn.pills > 0);
    assert.ok(betaOn.was > 0);

    const tap = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await tap.goto(SITE, { waitUntil: 'domcontentloaded' });
    await tap.waitForSelector('[data-landing-plan="trainer"]');
    await tap.evaluate(function () {
      window.__joinHash = 0;
      window.addEventListener('hashchange', function () {
        if (location.hash === '#/join') window.__joinHash += 1;
      });
      WBLanding.fillPlans();
      WBLanding.fillPlans();
    });
    await tap.click('[data-landing-plan="trainer"]');
    await tap.waitForFunction(function () { return location.hash === '#/join' && window.__joinHash === 1; });
    assert.strictEqual(await tap.evaluate(function () { return window.__joinHash; }), 1);
    await tap.close();

    async function routeOnce(page, open) {
      await page.evaluateOnNewDocument(function () {
        window.__appPaints = 0;
        function watch() {
          var app = document.getElementById('app');
          if (!app) return setTimeout(watch, 0);
          if (app.__watched) return;
          app.__watched = true;
          new MutationObserver(function () { window.__appPaints += 1; }).observe(app, { childList: true });
        }
        watch();
      });
      await open(page);
      await page.waitForFunction(function () {
        var h = document.querySelector('h2');
        return h && h.textContent === 'Sign in';
      });
      await new Promise(function (resolve) { setTimeout(resolve, 300); });
      return page.evaluate(function () { return window.__appPaints; });
    }
    const lazy = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    const lazyPaints = await routeOnce(lazy, async function (page) {
      await page.goto(SITE, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(function () { return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1; });
      await page.evaluate(function () {
        window.__appPaints = 0;
        location.hash = '#/signin';
      });
    });
    assert.strictEqual(lazyPaints, 1, 'lazy #/signin painted the app ' + lazyPaints + ' times');
    await lazy.close();

    const direct = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    const directPaints = await routeOnce(direct, function (page) {
      return page.goto(SITE + '#/signin', { waitUntil: 'domcontentloaded' });
    });
    assert.strictEqual(directPaints, 1, 'full load #/signin painted the app ' + directPaints + ' times');
    await direct.close();

    const hashed = await withPage(browser, function (page) { return stubAuth(page, { session: null }); });
    await hashed.goto(SITE, { waitUntil: 'domcontentloaded' });
    await hashed.waitForFunction(function () { return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1; });
    await hashed.evaluate(function () { location.hash = '#/signin'; });
    await hashed.waitForFunction(function () {
      var h = document.querySelector('h2');
      return h && h.textContent === 'Sign in';
    });
    assert.ok(loadedApp(await pageScripts(hashed)));
    await hashed.close();

    await opensApp(SITE + '#/account?checkout=success', function () {
      return !!window.WB && !!window.WBAuth;
    });
    await opensApp(SITE + '#/subscriptions?checkout=cancel', function () {
      return !!window.WB && !!window.WBAuth;
    });

    function gaSite(extra) {
      const u = new URL(SITE);
      u.hostname = 'coachtrainerapp.com';
      return u.origin + (extra || '/');
    }
    async function analyticsOff(setup) {
      const page = await withPage(browser, setup);
      await page.goto(gaSite('/'), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(function () {
        return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1 || !!window.WB;
      });
      await new Promise(function (resolve) { setTimeout(resolve, 400); });
      const state = await page.evaluate(function () {
        return {
          gtag: Array.prototype.some.call(document.scripts, function (s) { return (s.src || '').indexOf('gtag/js') !== -1; }),
          layer: (window.dataLayer || []).length,
          light: !window.WB
        };
      });
      await page.close();
      return state;
    }
    const inviteGa = await analyticsOff(function (page) {
      return page.evaluateOnNewDocument(function () {
        sessionStorage.setItem('wb.invite', 'ABCD2345');
      }).then(function () { return stubAuth(page, { session: null }); });
    });
    assert.strictEqual(inviteGa.light, true, 'pending invite still shows the light Home');
    assert.strictEqual(inviteGa.gtag, false, 'pending invite started analytics');
    assert.strictEqual(inviteGa.layer, 0, 'pending invite queued a page view');

    const throwGa = await analyticsOff(function (page) {
      return page.evaluateOnNewDocument(function () {
        var get = Storage.prototype.getItem;
        Storage.prototype.getItem = function (key) {
          if (key === 'wb.invite' || key === 'wb.recovery') throw new Error('blocked');
          return get.call(this, key);
        };
      }).then(function () { return stubAuth(page, { session: null }); });
    });
    assert.strictEqual(throwGa.gtag, false, 'throwing storage started analytics');
    assert.strictEqual(throwGa.layer, 0, 'throwing storage queued a page view');

    const recovery = await withPage(browser, function (page) {
      return page.evaluateOnNewDocument(function () {
        localStorage.setItem('wb.recovery', '1');
      }).then(function () { return stubAuth(page, { session: null }); });
    });
    await recovery.goto(SITE, { waitUntil: 'domcontentloaded' });
    await recovery.waitForFunction(function () {
      return !!window.WB && document.body.innerText.indexOf('Set a new password') !== -1;
    });
    const recoveryView = await recovery.evaluate(function () {
      var landing = document.getElementById('landing');
      return {
        light: getComputedStyle(landing).display !== 'none',
        app: document.documentElement.classList.contains('wb-app'),
        text: document.body.innerText
      };
    });
    assert.strictEqual(recoveryView.light, false, 'recovery lock showed the light Home');
    assert.strictEqual(recoveryView.app, true);
    assert.ok(loadedApp(await pageScripts(recovery)));
    assert.ok(recoveryView.text.indexOf('Set a new password') !== -1);
    await recovery.close();

    const failed = await browser.newPage();
    await failed.setBypassServiceWorker(true);
    await failed.evaluateOnNewDocument(function () {
      var n = Number(sessionStorage.getItem('wb.testDocs') || '0') + 1;
      sessionStorage.setItem('wb.testDocs', String(n));
    });
    await failed.setRequestInterception(true);
    failed.on('request', function (req) {
      if (/\/app\.js(?:\?|$)/.test(req.url())) return req.abort('failed');
      req.continue();
    });
    await failed.goto(SITE, { waitUntil: 'domcontentloaded' });
    await failed.waitForFunction(function () {
      return document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1;
    });
    const docsAfterHome = await failed.evaluate(function () { return Number(sessionStorage.getItem('wb.testDocs') || '0'); });
    await failed.evaluate(function () {
      function mark(name, value) { sessionStorage.setItem(name, value); }
      return WBLanding.loadApp().then(function () {
        mark('wb.testLoad1', 'resolved');
      }, function () {
        mark('wb.testLoad1', 'rejected');
        location.hash = '#/signin';
        return WBLanding.loadApp().then(function () {
          mark('wb.testLoad2', 'resolved');
        }, function () {
          mark('wb.testLoad2', 'rejected');
          location.hash = '#/join';
          return WBLanding.loadApp().then(function () {
            mark('wb.testLoad3', 'resolved');
          }, function () {
            mark('wb.testLoad3', 'rejected');
          });
        });
      });
    }).catch(function () {});
    await failed.waitForFunction(function () {
      return sessionStorage.getItem('wb.testLoad1') && sessionStorage.getItem('wb.testLoad2') && sessionStorage.getItem('wb.testLoad3');
    });
    assert.strictEqual(await failed.evaluate(function () { return sessionStorage.getItem('wb.testLoad1'); }), 'rejected', 'failed app.js resolved as loaded');
    assert.strictEqual(await failed.evaluate(function () { return sessionStorage.getItem('wb.testLoad2'); }), 'rejected', 'second load resolved loadApp as loaded');
    assert.strictEqual(await failed.evaluate(function () { return sessionStorage.getItem('wb.testLoad3'); }), 'rejected', 'hash change resolved loadApp as loaded');
    await new Promise(function (resolve) { setTimeout(resolve, 400); });
    const reloads = await failed.evaluate(function (start) {
      return Number(sessionStorage.getItem('wb.testDocs') || '0') - start;
    }, docsAfterHome);
    assert.ok(reloads <= 2, 'reload ran more than once per hash change: ' + reloads);
    await failed.close();

    const signed = await withPage(browser, function (page) {
      return page.evaluateOnNewDocument(function () {
        localStorage.setItem('sb-thyrgloermygnezfareg-auth-token', '{"access_token":"abc"}');
      }).then(function () { return stubAuth(page); });
    });
    await signed.goto(SITE, { waitUntil: 'domcontentloaded' });
    await signed.waitForSelector('#account-card');
    assert.ok(loadedApp(await pageScripts(signed)));
    await signed.close();
  } finally {
    await browser.close();
  }
  console.log('HOME LOADER OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
