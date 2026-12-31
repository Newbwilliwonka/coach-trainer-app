// App-shell caching rules. No live Supabase, Stripe, or Bunny.
// node tests/sw-cache.test.js
// node tests/sw-cache.test.js http://127.0.0.1:8787/
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ver = require('../scripts/sw-version.js');
const ORIGIN = 'https://coachtrainerapp.com';

assert.strictEqual(ver.current(), ver.hash(), 'run: node scripts/sw-version.js --write');
const hashed = ver.files();
assert.ok(hashed.indexOf('sw.js') !== -1);
assert.ok(hashed.indexOf('app.js') !== -1);
assert.ok(hashed.indexOf('index.html') !== -1);
assert.ok(hashed.every(function (rel) { return rel.indexOf('tests/') !== 0 && rel.indexOf('supabase/') !== 0; }));

function requestFor(url, extras) {
  extras = extras || {};
  const headers = {};
  Object.keys(extras.headers || {}).forEach(function (key) { headers[String(key).toLowerCase()] = extras.headers[key]; });
  return {
    method: extras.method || 'GET',
    url: url,
    mode: extras.mode || 'cors',
    cache: extras.cache || 'default',
    headers: { get: function (name) { return headers[String(name).toLowerCase()] || ''; } }
  };
}

function loadWorker() {
  const listeners = {};
  let skips = 0;
  let claims = 0;
  global.self = {
    location: { origin: ORIGIN },
    addEventListener: function (name, fn) { listeners[name] = fn; },
    skipWaiting: function () { skips += 1; },
    clients: { claim: function () { claims += 1; return Promise.resolve(); } }
  };
  const resolved = require.resolve('../sw.js');
  delete require.cache[resolved];
  const shell = require('../sw.js');
  return {
    shell: shell,
    listeners: listeners,
    skips: function () { return skips; },
    claims: function () { return claims; }
  };
}

function mockCaches() {
  const stores = {};
  function cacheFor(name) {
    if (!stores[name]) stores[name] = new Map();
    const map = stores[name];
    return {
      put: function (key, response) {
        map.set(typeof key === 'string' ? key : key.url, response);
        return Promise.resolve();
      },
      match: function (key) {
        return Promise.resolve(map.get(typeof key === 'string' ? key : key.url));
      }
    };
  }
  return {
    stores: stores,
    open: function (name) { return Promise.resolve(cacheFor(name)); },
    keys: function () { return Promise.resolve(Object.keys(stores)); },
    delete: function (name) { delete stores[name]; return Promise.resolve(true); }
  };
}

function fire(worker, name, event) {
  worker.listeners[name](event);
}

(async function () {
  const worker = loadWorker();
  const shell = worker.shell;
  assert.strictEqual(shell.version, ver.current());
  assert.strictEqual(shell.cache, 'wb-shell-' + shell.version);
  assert.ok(shell.cache.indexOf('wb') === 0, 'sign-out wipes caches whose names start with wb');

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = [];
  html.replace(/<script src="([^"]+)"><\/script>/g, function (_, src) { scripts.push(src); return _; });
  scripts.forEach(function (src) {
    assert.ok(shell.precache.indexOf('/' + src) !== -1, 'precache first screen ' + src);
  });
  assert.ok(shell.precache.indexOf('/style.css') !== -1);
  assert.ok(shell.precache.indexOf('/landing.js') !== -1);
  assert.ok(shell.precache.indexOf('/auth-config.js') !== -1);
  assert.ok(shell.precache.indexOf('/membership.js') !== -1);
  assert.ok(shell.precache.indexOf('/app.js') !== -1);
  assert.ok(shell.precache.indexOf('/') !== -1);
  assert.ok(shell.precache.indexOf('/index.html') !== -1);
  ['/messages.js', '/player.js', '/hub.js', '/preview.js', '/circuits.js', '/sw.js', '/privacy.html', '/terms.html'].forEach(function (src) {
    assert.strictEqual(shell.precache.indexOf(src), -1, src + ' is not precached');
  });
  shell.precache.forEach(function (item) {
    const rel = item === '/' ? 'index.html' : item.replace(/^\//, '');
    assert.ok(fs.existsSync(path.join(root, rel)), 'missing precache file ' + rel);
  });

  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.ok(app.indexOf("indexOf('wb') === 0") !== -1);
  assert.ok(app.indexOf('WBShellBlocked') !== -1);
  assert.ok(app.indexOf('shellUpdateBlocked') !== -1);
  assert.ok(app.indexOf("updateViaCache: 'none'") !== -1);
  assert.ok(app.indexOf("type: 'GET_VERSION'") !== -1);
  assert.strictEqual(app.indexOf('WB_SHELL_VERSION'), -1, 'the reload guard must not read the network worker script');
  assert.ok(app.indexOf("type === 'file' || type === 'image'") !== -1);
  assert.ok(fs.readFileSync(path.join(root, 'circuits.js'), 'utf8').indexOf('unsaved: unsaved') !== -1);

  const foreign = [
    'https://thyrgloermygnezfareg.supabase.co/rest/v1/workouts',
    'https://thyrgloermygnezfareg.supabase.co/auth/v1/token',
    'https://kinisiexercises.b-cdn.net/180/demo.gif',
    'https://api.stripe.com/v1/checkout/sessions',
    'https://accounts.google.com/o/oauth2/v2/auth',
    'https://tile.openstreetmap.org/1/2/3.png',
    'https://nominatim.openstreetmap.org/search?q=gym'
  ];
  foreign.forEach(function (url) {
    assert.strictEqual(shell.shouldHandle(requestFor(url)), false, url);
  });
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/app.js', { method: 'POST' })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/app.js', { headers: { Authorization: 'Bearer secret' } })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/app.js', { headers: { apikey: 'public' } })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/icons/icon-192.png', { headers: { Range: 'bytes=0-10' } })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/sw.js')), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/robots.txt')), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/sitemap.xml')), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/robots.txt', { mode: 'navigate' })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/sitemap.xml', { mode: 'navigate' })), false);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/app.js')), true);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/messages.js')), true);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/style.css')), true);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/privacy.html')), true);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/', { mode: 'navigate' })), true);
  assert.strictEqual(shell.shouldHandle(requestFor(ORIGIN + '/nowhere')), false);

  const caches = mockCaches();
  global.caches = caches;
  const fetched = [];
  global.fetch = function (input) {
    const url = typeof input === 'string' ? input : input.url;
    fetched.push(url);
    return Promise.resolve(new Response('body:' + url, { status: 200 }));
  };
  let installDone;
  fire(worker, 'install', { waitUntil: function (p) { installDone = p; } });
  await installDone;
  assert.strictEqual(worker.skips(), 0, 'install waits for a safe moment');
  assert.strictEqual(fetched.length, shell.precache.length);
  const stored = caches.stores[shell.cache];
  assert.ok(stored);
  assert.ok(stored.has(ORIGIN + '/app.js'));
  assert.ok(stored.has(ORIGIN + '/'));
  assert.ok(!stored.has(ORIGIN + '/messages.js'));

  caches.stores['wb-shell-old'] = new Map();
  caches.stores['notes'] = new Map();
  let activateDone;
  let claimed = false;
  global.self.clients.claim = function () { claimed = true; return Promise.resolve(); };
  fire(worker, 'activate', { waitUntil: function (p) { activateDone = p; } });
  await activateDone;
  assert.strictEqual(claimed, true);
  assert.ok(!caches.stores['wb-shell-old']);
  assert.ok(caches.stores[shell.cache]);
  assert.ok(caches.stores.notes);

  let messageSkips = 0;
  global.self.skipWaiting = function () { messageSkips += 1; };
  fire(worker, 'message', { data: { type: 'SKIP_WAITING' } });
  fire(worker, 'message', { data: { type: 'OTHER' } });
  fire(worker, 'message', { data: null });
  assert.strictEqual(messageSkips, 1);
  let reported = '';
  fire(worker, 'message', {
    data: { type: 'GET_VERSION' },
    ports: [{ postMessage: function (value) { reported = value; } }]
  });
  assert.strictEqual(reported, shell.version);

  let lastWaits = [];
  function respond(request) {
    let promise = null;
    lastWaits = [];
    fire(worker, 'fetch', {
      request: request,
      respondWith: function (p) { promise = p; },
      waitUntil: function (p) { lastWaits.push(p); }
    });
    return promise;
  }
  foreign.forEach(function (url) {
    assert.strictEqual(respond(requestFor(url)), null, url);
  });
  assert.strictEqual(respond(requestFor(ORIGIN + '/app.js', { method: 'POST' })), null);
  assert.strictEqual(respond(requestFor(ORIGIN + '/auth.js', { headers: { Authorization: 'Bearer token' } })), null);

  global.fetch = function () { return Promise.reject(new Error('offline')); };
  const offline = await respond(requestFor(ORIGIN + '/?wbout=1', { mode: 'navigate' }));
  assert.strictEqual(await offline.text(), 'body:' + ORIGIN + '/');

  let networkHits = 0;
  global.fetch = function (input) {
    networkHits += 1;
    const url = typeof input === 'string' ? input : input.url;
    return Promise.resolve(new Response('gen' + networkHits + ':' + url, { status: 200 }));
  };
  const firstJs = await respond(requestFor(ORIGIN + '/player.js'));
  assert.strictEqual(await firstJs.text(), 'gen1:' + ORIGIN + '/player.js');
  const hitsAfterFirst = networkHits;
  const secondJs = await respond(requestFor(ORIGIN + '/player.js'));
  assert.strictEqual(await secondJs.text(), 'gen1:' + ORIGIN + '/player.js', 'return visit serves the cached script');
  assert.strictEqual(lastWaits.length, 1, 'the refresh stays alive after the cached reply');
  await lastWaits[0];
  assert.ok(networkHits > hitsAfterFirst, 'a cached script still revalidates');
  const refreshed = caches.stores[shell.cache].get(ORIGIN + '/player.js');
  assert.strictEqual(await refreshed.text(), 'gen2:' + ORIGIN + '/player.js');

  const url = process.argv[2];
  if (!url) {
    console.log('sw cache ok', { version: shell.version, precache: shell.precache.length });
    return;
  }
  await browserCheck(url, shell);
  console.log('sw cache browser ok', { version: shell.version });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

async function browserCheck(url, shell) {
  const pp = require('puppeteer-core');
  const M = require('../model.js');
  const swPath = path.join(root, 'sw.js');
  const originalSw = fs.readFileSync(swPath);
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const art = '/opt/cursor/artifacts';
  fs.mkdirSync(art, { recursive: true });
  const mk = function (o) { return M.normalizeExercise(M.newExercise(o)); };
  const workout = M.newWorkout('Morning');
  workout.items = [mk({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 } })];
  const data = M.emptyData();
  data.workouts.push(workout);
  const tiers = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  try {
    await checkOfflineShell(browser, url, errors);
    for (let i = 0; i < tiers.length; i++) {
      await checkTier(browser, url, tiers[i], data, errors, art, swPath, originalSw);
    }
    assert.deepStrictEqual(errors, []);
    assert.ok(storedSame(originalSw, fs.readFileSync(swPath)));
  } finally {
    fs.writeFileSync(swPath, originalSw);
    await browser.close();
  }
  assert.strictEqual(require('../scripts/sw-version.js').current(), shell.version);
}

function storedSame(a, b) {
  return Buffer.compare(a, b) === 0;
}

function tierProfile(membership) {
  const paid = membership !== 'free_client';
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'ada@example.com',
    membership: membership,
    intended_plan: paid ? membership : null,
    access_approved: true,
    profileReady: true,
    display_name: 'Ada Coach',
    complimentary: false,
    billing_status: paid ? 'active' : null,
    stripe_customer_id: paid ? 'cus_test' : null
  };
}

async function preparePage(browser, url, profile, storageKey, storageValue) {
  const page = await browser.newPage();
  page.on('pageerror', function (err) { page.__errors.push(String(err)); });
  page.__errors = [];
  page.on('dialog', function (dialog) { dialog.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36');
  await page.evaluateOnNewDocument(function (profile, storageKey, storageValue) {
    var n = Number(sessionStorage.getItem('wb.boots') || '0') + 1;
    try { sessionStorage.setItem('wb.boots', String(n)); } catch (e) {}
    try { localStorage.setItem(storageKey, storageValue); } catch (e2) {}
    var signed = false;
    var current;
    function patch(api) {
      if (!api || api.__shellStub) return api;
      api.__shellStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        if (!signed) return Promise.resolve(null);
        return Promise.resolve({ user: { id: profile.id, email: profile.email } });
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () { return Promise.resolve(profile); };
      api.signIn = function () {
        signed = true;
        return Promise.resolve({ user: { id: profile.id, email: profile.email } });
      };
      api.signOut = function () { signed = false; return Promise.resolve(); };
      api.onAuth = function () {};
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
      api.clientInfo = function () { return Promise.resolve(null); };
      api.biometrics = function () { return Promise.resolve(null); };
      api.accountImport = function () { return Promise.resolve([]); };
      api.accountPush = function () { return Promise.resolve({}); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: profile.membership === 'enthusiast' }); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, profile, storageKey, storageValue);
  await page.goto(url + '#/signin', { waitUntil: 'domcontentloaded' });
  return page;
}

async function cacheUrls(page) {
  return page.evaluate(function () {
    return caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        return caches.open(name).then(function (cache) {
          return cache.keys().then(function (reqs) {
            return reqs.map(function (req) { return name + ' ' + req.url; });
          });
        });
      })).then(function (groups) {
        var flat = [];
        groups.forEach(function (rows) { rows.forEach(function (row) { flat.push(row); }); });
        return flat;
      });
    });
  });
}

async function checkOfflineShell(browser, url, errors) {
  const page = await preparePage(browser, url, tierProfile('trainer'), 'wb.data.v1', JSON.stringify({ version: 4, workouts: [], sessions: [], programs: [] }));
  try {
    await page.waitForFunction(function () { return navigator.serviceWorker.controller; }, { timeout: 15000 });
    await page.waitForFunction(function () {
      return caches.keys().then(function (names) {
        return Promise.all(names.map(function (name) {
          return caches.open(name).then(function (cache) { return cache.match('/app.js'); });
        })).then(function (hits) { return hits.some(Boolean); });
      });
    }, { timeout: 15000 });
    await page.evaluate(function () {
      return Promise.all([
        fetch('https://thyrgloermygnezfareg.supabase.co/rest/v1/workouts', { headers: { Authorization: 'Bearer test', apikey: 'test' } }).catch(function () {}),
        fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST' }).catch(function () {}),
        fetch('https://kinisiexercises.b-cdn.net/180/x.gif').catch(function () {}),
        fetch('https://tile.openstreetmap.org/1/0/0.png').catch(function () {}),
        fetch('https://nominatim.openstreetmap.org/search?q=gym').catch(function () {})
      ]);
    });
    const urls = await cacheUrls(page);
    urls.forEach(function (row) {
      assert.ok(row.indexOf('supabase.co') === -1, row);
      assert.ok(row.indexOf('stripe.com') === -1, row);
      assert.ok(row.indexOf('b-cdn.net') === -1, row);
      assert.ok(row.indexOf('openstreetmap.org') === -1, row);
      assert.ok(row.indexOf('google.com') === -1, row);
      assert.ok(row.indexOf('/sw.js') === -1, row);
    });
    assert.ok(urls.some(function (row) { return /\/app\.js$/.test(row); }), urls.join('\n'));
    await page.setOfflineMode(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const offline = await page.evaluate(function () {
      return {
        app: !!document.getElementById('app'),
        controlled: !!navigator.serviceWorker.controller,
        text: document.body ? document.body.innerText.slice(0, 80) : ''
      };
    });
    assert.strictEqual(offline.app, true, offline.text);
    assert.strictEqual(offline.controlled, true);
    await page.setOfflineMode(false);
    errors.push.apply(errors, page.__errors);
  } finally {
    await page.close();
  }
}

async function clearWorkers(page) {
  await page.evaluate(function () {
    return navigator.serviceWorker.getRegistrations().then(function (regs) {
      return Promise.all(regs.map(function (reg) { return reg.unregister(); }));
    }).then(function () {
      return caches.keys().then(function (names) {
        return Promise.all(names.map(function (name) { return caches.delete(name); }));
      });
    });
  });
}

async function checkTier(browser, url, membership, data, errors, art, swPath, originalSw) {
  const page = await preparePage(browser, url, tierProfile(membership), 'wb.data.v1', JSON.stringify(data));
  try {
    await page.waitForSelector('#acct-email', { timeout: 15000 });
    if (membership === 'free_client') {
      const fileBlocks = await page.evaluate(function () {
        var input = document.createElement('input');
        input.type = 'file';
        document.body.appendChild(input);
        var empty = window.WBShellBlocked();
        var transfer = new DataTransfer();
        transfer.items.add(new File(['x'], 'photo.png', { type: 'image/png' }));
        input.files = transfer.files;
        var chosen = window.WBShellBlocked();
        input.remove();
        return { empty: empty, chosen: chosen, value: input.value };
      });
      assert.strictEqual(fileBlocks.empty, false, 'empty file input');
      assert.strictEqual(fileBlocks.chosen, true, 'a chosen photo blocks the shell reload');
    }
    await page.screenshot({ path: path.join(art, 'shell-' + membership + '-signin.png') });
    await page.type('#acct-email', 'ada@example.com');
    await page.type('#acct-pass', 'secret12');
    assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), true, membership + ' sign-in form');
    await page.click('[data-auth=in]');
    await page.waitForFunction(function () {
      return location.hash.indexOf('#/account') === 0 && !document.getElementById('acct-pass');
    }, { timeout: 15000 });
    await page.evaluate(function () { location.hash = '#/workouts'; });
    await page.waitForSelector('[data-a=run]', { timeout: 15000 });
    assert.strictEqual(await page.evaluate(function () { return window.WBShellBlocked(); }), false, membership + ' workout list');
    await page.click('[data-a=run]');
    await page.waitForSelector('.pl-screen', { timeout: 15000 });
    assert.strictEqual(await page.$eval('.pl-info .pl-name', function (el) { return el.textContent; }), 'Curl');
    assert.ok(await page.evaluate(function () { return window.WBShellBlocked() && document.body.classList.contains('playing'); }));
    await page.screenshot({ path: path.join(art, 'shell-' + membership + '-run.png') });
    const before = await page.evaluate(function () { return Number(sessionStorage.getItem('wb.boots') || '0'); });
    const bumped = originalSw.toString('utf8').replace(/var WB_SHELL_VERSION = '([^']*)';/, function (_, v) {
      return "var WB_SHELL_VERSION = '" + v + '-' + membership + "';";
    });
    fs.writeFileSync(swPath, bumped);
    // Python's static server answers 304 from a 1-second mtime. A deploy check
    // in the same second would miss the new worker, so move the stamp forward.
    const stamped = new Date(Date.now() + 10000);
    fs.utimesSync(swPath, stamped, stamped);
    await page.evaluate(function () {
      return navigator.serviceWorker.getRegistration().then(function (reg) { return reg ? reg.update() : null; });
    });
    const deadline = Date.now() + 15000;
    let sawWaiting = false;
    let last = null;
    while (Date.now() < deadline) {
      last = await page.evaluate(function () {
        return navigator.serviceWorker.getRegistration().then(function (reg) {
          return {
            boots: Number(sessionStorage.getItem('wb.boots') || '0'),
            hash: location.hash,
            playing: document.body.classList.contains('playing'),
            blocked: typeof WBShellBlocked === 'function' ? WBShellBlocked() : null,
            waiting: !!(reg && reg.waiting),
            installing: reg && reg.installing ? reg.installing.state : '',
            active: !!(reg && reg.active)
          };
        });
      });
      if (last.boots !== before) throw new Error(membership + ' reloaded during the workout ' + JSON.stringify(last));
      if (last.waiting) { sawWaiting = true; break; }
      await new Promise(function (resolve) { setTimeout(resolve, 200); });
    }
    if (!sawWaiting) throw new Error(membership + ' no waiting worker ' + JSON.stringify(last));
    await new Promise(function (resolve) { setTimeout(resolve, 800); });
    assert.strictEqual(await page.evaluate(function () { return Number(sessionStorage.getItem('wb.boots') || '0'); }), before, membership + ' reloaded during the workout');
    assert.ok(await page.$('.pl-screen'), membership + ' left the workout early');
    await page.click('.pl-endw');
    await page.waitForSelector('[data-p=exit]', { timeout: 10000 });
    await page.click('[data-p=exit]');
    await page.waitForFunction(function (n) {
      return Number(sessionStorage.getItem('wb.boots') || '0') > n;
    }, { timeout: 15000 }, before);
    assert.ok(await page.evaluate(function () { return !document.body.classList.contains('playing'); }));
    errors.push.apply(errors, page.__errors);
  } finally {
    try { await clearWorkers(page); } catch (e) {}
    fs.writeFileSync(swPath, originalSw);
    await page.close();
  }
}
