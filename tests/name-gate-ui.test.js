// First-login name gate, trainer pin, and the city/state field.
// Live hosts are blocked here; badge, welcome, beta, and map calls are stubbed in this file.
// node tests/name-gate-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const PAGE_ORIGIN = new globalThis.URL(URL).origin;
const ART = '/opt/cursor/artifacts';
const TIERS = ['free_client', 'enthusiast', 'trainer', 'master_trainer'];
const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const liveHits = [];

function isPageOrigin(url) {
  try {
    var origin = new globalThis.URL(url).origin;
    if (/supabase\.co/i.test(origin)) return false;
    return origin === PAGE_ORIGIN;
  } catch (e) {
    return false;
  }
}

function isLocalUrl(url) {
  return url.indexOf('data:') === 0
    || url.indexOf('blob:') === 0
    || url.indexOf('about:') === 0
    || isPageOrigin(url)
    || /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(url);
}

function isLiveHost(url) {
  return /supabase\.co|openstreetmap\.org|stripe\.com|googleapis\.com|googletagmanager\.com|google-analytics\.com|b-cdn\.net|bunny\.net|cloudflare\.com|challenges\.cloudflare\.com|coachtrainerapp\.com/i.test(url);
}

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const errs = [];

  async function boot(profile) {
    const p = await b.newPage();
    p.on('pageerror', function (e) { errs.push(String(e)); });
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await p.setRequestInterception(true);
    p.on('request', function (req) {
      const url = req.url();
      if (isLocalUrl(url)) return req.continue();
      if (/tile\.openstreetmap\.org/i.test(url)) {
        return req.respond({ status: 200, contentType: 'image/png', body: PIXEL_PNG });
      }
      if (/nominatim\.openstreetmap\.org/i.test(url)) {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([{
            lat: '30.2672', lon: '-97.7431',
            address: { city: 'Austin', state: 'Texas', country: 'United States' }
          }])
        });
      }
      if (isLiveHost(url) || /^https?:/i.test(url)) {
        liveHits.push(url);
        console.error('blocked live request ' + url);
        return req.abort('blockedbyclient');
      }
      return req.continue();
    });
    await p.evaluateOnNewDocument(function (start) {
      window.__profile = start;
      window.__holdServiceLoad = !!start.holdService;
      window.__servicePin = null;
      window.__clientPin = null;
      var session = { user: { id: '11111111-1111-4111-8111-111111111111', email: 'member@example.com' } };
      var current;
      function patch(api) {
        if (!api || api.__gateStub) return api;
        api.__gateStub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () {
          try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
          return Promise.resolve(session);
        };
        api.freshSession = function () { return api.session(); };
        api.profile = function () { return Promise.resolve(window.__profile); };
        api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true }); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve({ localId: 'skip', revisedAt: 1 }); };
        api.avatarUrl = function () { return Promise.resolve(''); };
        api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0, workouts: 0 }); };
        api.navMarkSeen = function () { return Promise.resolve(null); };
        api.hubWelcomeUnread = function () { return Promise.resolve(null); };
        api.hubMarkPostRead = function () { return Promise.resolve(null); };
        api.betaPricing = function () { return Promise.resolve(true); };
        api.signOut = function () {
          try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
          session = null;
          return Promise.resolve();
        };
        api.saveProfile = function (fields) {
          window.__profile.display_name = fields.display_name;
          window.__profile.bio = fields.bio;
          window.__profile.online_only = fields.online_only;
          window.__profile.listed = fields.listed;
          window.__profile.service_type = fields.service_type;
          window.__profile.profileReady = true;
          window.__saved = Object.assign({}, fields);
          return Promise.resolve(Object.assign({}, window.__profile));
        };
        api.myServiceLocations = function () {
          if (window.__holdServiceLoad) {
            return new Promise(function (resolve, reject) {
              window.__releaseServiceLoad = function (rows, err) {
                if (err) reject(err);
                else resolve(rows || []);
              };
            });
          }
          return Promise.resolve(window.__servicePin ? [window.__servicePin] : []);
        };
        api.saveServiceLocation = function (pin) {
          window.__servicePin = Object.assign({ id: 'svc', slot: 1 }, pin);
          return Promise.resolve(window.__servicePin);
        };
        api.removeServiceLocation = function () {
          window.__servicePin = null;
          return Promise.resolve({ removed: true });
        };
        api.myClientLocation = function () { return Promise.resolve(window.__clientPin); };
        api.saveClientLocation = function (pin) {
          window.__clientPin = Object.assign({ id: 'client' }, pin);
          return Promise.resolve(window.__clientPin);
        };
        api.removeClientLocation = function () {
          window.__clientPin = null;
          return Promise.resolve({ removed: true });
        };
        return api;
      }
      Object.defineProperty(window, 'WBAuth', {
        configurable: true, enumerable: true,
        get: function () { return current; },
        set: function (v) { current = patch(v); }
      });
    }, profile);
    return p;
  }

  function base(membership, extra) {
    return Object.assign({
      id: 'gate-user',
      email: 'member@example.com',
      membership: membership,
      intended_plan: membership,
      profileReady: true,
      display_name: '',
      access_approved: true,
      listed: false,
      service_type: '',
      online_only: false,
      bio: ''
    }, extra || {});
  }

  async function locked(p) {
    await p.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(function () {
      var sheet = document.getElementById('profile-sheet');
      return location.hash.indexOf('#/account') === 0
        && sheet
        && sheet.getAttribute('data-required') === '1'
        && document.getElementById('title').textContent === 'Profile'
        && !document.getElementById('profile-cancel')
        && document.getElementById('back').hidden
        && !document.getElementById('title').getAttribute('role');
    });
  }

  for (var i = 0; i < TIERS.length; i++) {
    const tier = TIERS[i];
    const p = await boot(base(tier));
    await locked(p);
    const view = await p.evaluate(function () {
      var mark = document.querySelector('label[for="profile-name"] .req-mark');
      var nav = document.getElementById('nav-links');
      var link = nav.querySelector('a');
      return {
        mark: mark.textContent,
        size: getComputedStyle(mark).fontSize,
        weight: getComputedStyle(mark).fontWeight,
        color: getComputedStyle(mark).color,
        transform: getComputedStyle(mark).textTransform,
        prompt: !!document.getElementById('profile-prompt'),
        note: !!document.getElementById('account-name-note'),
        warning: document.body.innerText.indexOf('To protect your email account'),
        navHidden: nav.hidden,
        disabled: link.getAttribute('aria-disabled'),
        pointer: getComputedStyle(nav).pointerEvents,
        me: document.getElementById('account-me').getAttribute('aria-disabled'),
        sign: document.getElementById('account-signout').hidden,
        feedback: document.getElementById('feedback-open').hidden
      };
    });
    assert.strictEqual(view.mark, 'Required', tier);
    assert.strictEqual(view.size, '11px', tier);
    assert.ok(view.weight === '700' || view.weight === 'bold', tier);
    assert.strictEqual(view.color, 'rgb(220, 38, 38)', tier);
    assert.strictEqual(view.transform, 'none', tier);
    assert.strictEqual(view.prompt, false, tier);
    assert.strictEqual(view.note, false, tier);
    assert.strictEqual(view.warning, -1, tier);
    assert.strictEqual(view.navHidden, false, tier);
    assert.strictEqual(view.disabled, 'true', tier);
    assert.strictEqual(view.pointer, 'none', tier);
    assert.strictEqual(view.me, 'true', tier);
    assert.strictEqual(view.sign, false, tier);
    assert.strictEqual(view.feedback, false, tier);
    const chrome = await p.evaluate(function () {
      var sheet = document.getElementById('profile-sheet');
      var card = sheet.querySelector('.pv-sheet-card');
      var name = document.getElementById('profile-name');
      var save = document.getElementById('profile-save');
      var search = document.getElementById('pin-go');
      var place = document.getElementById('pin-place');
      var fileBtn = document.querySelector('#profile-sheet .file-btn');
      var sw = document.querySelector('#profile-sheet .switch');
      return {
        r5: document.body.classList.contains('r5-page') && document.body.classList.contains('r5-namegate') && !!document.getElementById('r5-bg'),
        sheetBg: getComputedStyle(sheet).backgroundColor,
        cardBg: getComputedStyle(card).backgroundColor,
        nameRadius: getComputedStyle(name).borderRadius,
        nameEmpty: name.classList.contains('is-empty'),
        saveRadius: getComputedStyle(save).borderRadius,
        searchRadius: search ? getComputedStyle(search).borderRadius : '',
        placeBg: place ? getComputedStyle(place).backgroundColor : '',
        fileRadius: fileBtn ? getComputedStyle(fileBtn).borderRadius : '',
        fileColor: fileBtn ? getComputedStyle(fileBtn).color : '',
        switchRadius: sw ? getComputedStyle(sw).borderRadius : '999px',
        tiles: document.querySelectorAll('#r5-bg .r5-tile').length,
        sheetScroll: card.scrollHeight,
        bgHeight: document.getElementById('r5-bg') ? document.getElementById('r5-bg').scrollHeight : 0
      };
    });
    assert.strictEqual(chrome.r5, true, tier);
    assert.ok(chrome.sheetBg === 'rgba(0, 0, 0, 0)' || chrome.sheetBg === 'transparent', tier);
    assert.ok(chrome.cardBg === 'rgba(0, 0, 0, 0)' || chrome.cardBg === 'transparent', tier);
    assert.strictEqual(chrome.nameRadius, '4px', tier);
    assert.strictEqual(chrome.nameEmpty, true, tier);
    assert.strictEqual(chrome.saveRadius, '4px', tier);
    if (chrome.searchRadius) assert.strictEqual(chrome.searchRadius, '4px', tier);
    if (chrome.placeBg) assert.strictEqual(chrome.placeBg, 'rgb(243, 244, 246)', tier);
    assert.strictEqual(chrome.fileRadius, '4px', tier);
    assert.strictEqual(chrome.fileColor, 'rgb(37, 99, 235)', tier);
    assert.strictEqual(chrome.switchRadius, '999px', tier);
    assert.ok(chrome.tiles >= 1, tier);
    await p.click('#title');
    assert.strictEqual(await p.$eval('#profile-sheet', function (el) { return el.getAttribute('data-required'); }), '1', tier);
    assert.ok((await p.evaluate(function () { return location.hash; })).indexOf('#/account') === 0, tier);
    await p.keyboard.press('Escape');
    assert.strictEqual(await p.$eval('#profile-sheet', function (el) { return el.getAttribute('data-required'); }), '1', tier);
    await p.evaluate(function () { location.hash = '#/hub'; });
    await p.waitForFunction(function () {
      var sheet = document.getElementById('profile-sheet');
      return location.hash === '#/account' && sheet && sheet.getAttribute('data-required') === '1';
    });
    if (tier !== 'free_client') await p.close();
    else {
      await shotLockedClient(p);
      await p.close();
    }
  }

  async function shotLockedClient(p) {
    const hit = await p.evaluate(function () {
      var link = document.getElementById('account-signout');
      var box = link.getBoundingClientRect();
      var el = document.elementFromPoint(Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2));
      var fb = document.getElementById('feedback-open');
      var fbBox = fb.getBoundingClientRect();
      var top = document.elementFromPoint(Math.round(fbBox.left + fbBox.width / 2), Math.round(fbBox.top + fbBox.height / 2));
      return {
        sign: el && el.id,
        feedback: top && (top.id || (top.closest && top.closest('#feedback-open') && 'feedback-open'))
      };
    });
    assert.strictEqual(hit.sign, 'account-signout');
    assert.strictEqual(hit.feedback, 'feedback-open');
    await p.click('#feedback-open');
    await p.waitForSelector('#fb-sheet');
    const above = await p.evaluate(function () {
      return Number(getComputedStyle(document.getElementById('fb-sheet')).zIndex) > Number(getComputedStyle(document.getElementById('profile-sheet')).zIndex);
    });
    assert.strictEqual(above, true);
    await p.keyboard.press('Escape');
    await p.waitForFunction(function () { return !document.getElementById('fb-sheet') && document.getElementById('profile-sheet'); });
    await p.screenshot({ path: ART + '/first-login-client.png' });

    await p.evaluate(function () {
      window.fetch = function (url) {
        var address = String(url);
        if (address.indexOf('nominatim.openstreetmap.org') !== -1 && address.indexOf('/search') !== -1) {
          return Promise.resolve({
            ok: true,
            json: function () {
              return Promise.resolve([{
                lat: '30.2672', lon: '-97.7431',
                address: { city: 'Austin', state: 'Texas', country: 'United States' }
              }]);
            }
          });
        }
        return Promise.resolve({ ok: false, json: function () { return Promise.resolve({}); } });
      };
    });
    await p.type('#pin-query', 'Austin');
    await p.click('#pin-go');
    await p.waitForFunction(function () { return document.getElementById('pin-place').value === 'Austin, Texas'; });
    const picked = await p.evaluate(function () {
      var place = document.getElementById('pin-place');
      return { value: place.value, readOnly: place.readOnly, tab: place.tabIndex, publicLine: !!document.getElementById('pin-public') };
    });
    assert.strictEqual(picked.value, 'Austin, Texas');
    assert.strictEqual(picked.readOnly, true);
    assert.strictEqual(picked.tab, -1);
    assert.strictEqual(picked.publicLine, false);
    await p.evaluate(function () { document.getElementById('pin-title').scrollIntoView({ block: 'start' }); });
    await p.screenshot({ path: ART + '/client-pin-picked.png' });
  }

  // The client search above fills the field before Save pin. Save, then remove, and confirm it clears.
  const clearer = await boot(base('free_client', { display_name: 'Casey' }));
  await clearer.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await clearer.waitForSelector('#profile-edit');
  await clearer.click('#profile-edit');
  await clearer.waitForSelector('#pin-place');
  await stubSearch(clearer, 'Austin', 'Texas');
  await clearer.type('#pin-query', 'Austin');
  await clearer.click('#pin-go');
  await clearer.waitForFunction(function () { return document.getElementById('pin-place').value === 'Austin, Texas'; });
  assert.strictEqual(await clearer.$('#pin-save'), null);
  await clearer.click('#profile-save');
  await clearer.waitForFunction(function () {
    return window.__clientPin && window.__clientPin.city === 'Austin' && !document.getElementById('profile-sheet');
  });
  await clearer.click('#profile-edit');
  await clearer.waitForFunction(function () { return document.getElementById('pin-remove') && !document.getElementById('pin-remove').hidden; });
  if (await clearer.$eval('#pin-map-toggle', function (el) { return el.getAttribute('aria-expanded'); }) !== 'true') {
    await clearer.click('#pin-map-toggle');
  }
  await clearer.click('#pin-remove');
  await clearer.waitForFunction(function () {
    return window.__clientPin === null && document.getElementById('pin-place').value === '' && document.getElementById('pin-remove').hidden;
  });
  await clearer.close();

  const stripe = await boot(base('trainer'));
  await stripe.goto(URL + '#/account?checkout=success', { waitUntil: 'domcontentloaded' });
  await stripe.waitForFunction(function () {
    var sheet = document.getElementById('profile-sheet');
    return sheet && sheet.getAttribute('data-required') === '1' && !document.getElementById('checkout-note') && location.hash.indexOf('checkout=success') !== -1;
  });
  await stripe.type('#profile-name', 'Ada');
  await stripe.click('#profile-save');
  await stripe.waitForFunction(function () {
    var note = document.getElementById('checkout-note');
    return !document.getElementById('profile-sheet') && note && note.textContent === 'Payment received, your plan is activating.';
  });
  await stripe.close();

  const pending = await boot(base('none', { access_approved: false, intended_plan: 'enthusiast', full_access: false }));
  await locked(pending);
  assert.strictEqual(await pending.$('#access-wait'), null);
  await pending.type('#profile-name', 'Late');
  await pending.click('#profile-save');
  await pending.waitForFunction(function () {
    return location.hash.indexOf('#/subscriptions') === 0 && !document.getElementById('access-wait') && !document.getElementById('profile-sheet');
  });
  assert.strictEqual(await pending.evaluate(function () { return document.body.innerText.indexOf('Waiting for access') !== -1; }), false);
  await pending.close();

  const coach = await boot(base('trainer', { listed: true, service_type: 'in_person' }));
  await locked(coach);
  await coach.waitForSelector('#pin-required');
  const beforePin = await coach.evaluate(function () {
    var required = document.getElementById('pin-required');
    var hint = document.getElementById('pin-near-hint');
    var place = document.getElementById('pin-place');
    return {
      required: required.textContent,
      hidden: required.hidden,
      hintHidden: hint.hidden,
      value: place.value,
      holder: place.placeholder,
      readOnly: place.readOnly,
      publicLine: !!document.getElementById('pin-public')
    };
  });
  assert.strictEqual(beforePin.required, 'Required');
  assert.strictEqual(beforePin.hidden, false);
  assert.strictEqual(beforePin.hintHidden, true);
  assert.strictEqual(beforePin.value, '');
  assert.strictEqual(beforePin.holder, 'Pick a pin on the map');
  assert.strictEqual(beforePin.readOnly, true);
  assert.strictEqual(beforePin.publicLine, false);
  await coach.evaluate(function () { document.getElementById('pin-title').scrollIntoView({ block: 'start' }); });
  await coach.screenshot({ path: ART + '/trainer-pin-required.png' });

  await coach.click('#profile-listed');
  const off = await coach.evaluate(function () {
    return {
      placeHidden: document.getElementById('profile-pin').hidden,
      requiredHidden: document.getElementById('pin-required').hidden
    };
  });
  assert.strictEqual(off.placeHidden, true);
  assert.strictEqual(off.requiredHidden, true);
  await coach.click('#profile-listed');
  await coach.select('#profile-service', 'online');
  const online = await coach.evaluate(function () {
    return {
      placeHidden: document.getElementById('profile-pin').hidden,
      requiredHidden: document.getElementById('pin-required').hidden
    };
  });
  assert.strictEqual(online.placeHidden, true);
  assert.strictEqual(online.requiredHidden, true);
  await coach.select('#profile-service', 'both');
  assert.strictEqual(await coach.$eval('#pin-required', function (el) { return el.hidden; }), false);
  assert.strictEqual(await coach.$eval('#pin-near-hint', function (el) { return el.hidden; }), true);
  await coach.select('#profile-service', 'in_person');

  await coach.click('#profile-save');
  await coach.waitForSelector('#profile-error');
  await coach.evaluate(function () {
    var save = document.getElementById('profile-save');
    if (save && save.scrollIntoView) save.scrollIntoView({ block: 'end' });
  });
  await coach.screenshot({ path: ART + '/trainer-required-empty.png' });
  const emptySave = await coach.evaluate(function () {
    var err = document.getElementById('profile-error');
    return {
      text: err.textContent,
      name: document.getElementById('profile-name').classList.contains('is-empty'),
      place: document.getElementById('pin-place').classList.contains('is-empty')
    };
  });
  assert.strictEqual(emptySave.text, 'Please fill in all required fields.');
  assert.strictEqual(emptySave.name, true);
  assert.strictEqual(emptySave.place, true);

  await coach.type('#profile-name', 'Ace');
  await coach.click('#profile-save');
  await coach.waitForSelector('#profile-error');
  const blockedPin = await coach.evaluate(function () {
    var err = document.getElementById('profile-error');
    var place = document.getElementById('pin-place');
    return {
      text: err.textContent,
      shown: !err.hidden,
      place: place.classList.contains('is-empty'),
      name: document.getElementById('profile-name').classList.contains('is-empty')
    };
  });
  assert.strictEqual(blockedPin.text, 'Please fill in all required fields.');
  assert.strictEqual(blockedPin.shown, true);
  assert.strictEqual(blockedPin.place, true);
  assert.strictEqual(blockedPin.name, false);
  assert.ok(await coach.$('#profile-sheet'));
  const hintGone = await coach.evaluate(function () {
    return document.body.innerText.indexOf('You can still save your profile without one');
  });
  assert.strictEqual(hintGone, -1);

  await stubSearch(coach, 'Austin', 'Texas');
  await coach.type('#pin-query', 'Austin Texas');
  await coach.click('#pin-go');
  await coach.waitForFunction(function () { return document.getElementById('pin-place').value === 'Austin, Texas'; });
  await coach.click('#profile-save');
  await coach.waitForFunction(function () {
    return window.__servicePin && window.__servicePin.region === 'Texas' && !document.getElementById('profile-sheet');
  });
  await coach.click('#profile-edit');
  await coach.waitForFunction(function () {
    var place = document.getElementById('pin-place');
    var remove = document.getElementById('pin-remove');
    return place && place.value === 'Austin, Texas' && remove && !remove.hidden && !document.getElementById('pin-save');
  });
  assert.strictEqual(await coach.$eval('#pin-map-toggle', function (el) { return el.getAttribute('aria-expanded'); }), 'false');
  assert.strictEqual(await coach.$eval('#name-required', function (el) { return el.hidden; }), true);
  assert.strictEqual(await coach.$eval('#pin-required', function (el) { return el.hidden; }), true);
  await coach.click('#pin-map-toggle');
  const filled = await coach.evaluate(function () {
    var place = document.getElementById('pin-place');
    var remove = document.getElementById('pin-remove');
    var save = document.getElementById('profile-save');
    remove.scrollIntoView({ block: 'end' });
    save.scrollIntoView({ block: 'end' });
    return {
      value: place.value,
      readOnly: place.readOnly,
      abbr: place.value.indexOf('TX'),
      removeWidth: Math.round(remove.getBoundingClientRect().width),
      sheetWidth: Math.round(document.getElementById('profile-sheet').getBoundingClientRect().width)
    };
  });
  assert.strictEqual(filled.value, 'Austin, Texas');
  assert.strictEqual(filled.readOnly, true);
  assert.strictEqual(filled.abbr, -1);
  assert.ok(filled.removeWidth > filled.sheetWidth * 0.7);
  const headerFeedback = await coach.evaluate(function () {
    var buttons = document.querySelectorAll('#feedback-open, button[aria-label="Feedback"]');
    var feedback = document.getElementById('feedback-open');
    var tools = document.getElementById('header-tools');
    var save = document.getElementById('profile-save');
    var fbBox = feedback.getBoundingClientRect();
    var saveBox = save.getBoundingClientRect();
    var fbHit = document.elementFromPoint(Math.round(fbBox.left + fbBox.width / 2), Math.round(fbBox.top + fbBox.height / 2));
    var saveHit = document.elementFromPoint(Math.round(saveBox.left + saveBox.width / 2), Math.round(saveBox.top + saveBox.height / 2));
    return {
      count: buttons.length,
      inside: !!(tools && feedback && tools.contains(feedback)),
      width: fbBox.width,
      height: fbBox.height,
      feedbackHit: !!(fbHit && (fbHit.id === 'feedback-open' || (fbHit.closest && fbHit.closest('#feedback-open')))),
      saveHit: !!(saveHit && (saveHit.id === 'profile-save' || (saveHit.closest && saveHit.closest('#profile-save')))),
      sheetOpen: !!document.getElementById('profile-sheet')
    };
  });
  assert.strictEqual(headerFeedback.count, 1);
  assert.strictEqual(headerFeedback.inside, true);
  assert.ok(headerFeedback.width >= 44);
  assert.ok(headerFeedback.height >= 44);
  assert.strictEqual(headerFeedback.feedbackHit, true);
  assert.strictEqual(headerFeedback.saveHit, true);
  assert.strictEqual(headerFeedback.sheetOpen, true);
  await coach.screenshot({ path: ART + '/trainer-pin-filled.png' });
  await coach.click('#feedback-open');
  await coach.waitForSelector('#fb-sheet');
  assert.ok(await coach.$('#profile-sheet'));
  await coach.click('#fb-close');
  await coach.waitForFunction(function () { return !document.getElementById('fb-sheet') && document.getElementById('profile-sheet'); });
  await coach.click('#profile-save');
  await coach.waitForFunction(function () {
    return !document.getElementById('profile-sheet') && document.getElementById('title').textContent === 'Account';
  });
  assert.strictEqual(await coach.evaluate(function () { return window.__saved.display_name; }), 'Ace');
  assert.strictEqual(await coach.evaluate(function () { return window.__saved.service_type; }), 'in_person');
  await coach.close();

  const raced = await boot(base('trainer', {
    display_name: 'Ace',
    listed: true,
    service_type: 'in_person',
    holdService: true
  }));
  await raced.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await raced.waitForSelector('#profile-edit');
  await raced.click('#profile-edit');
  await raced.waitForSelector('#pin-loading');
  await raced.evaluate(function () {
    window.__releaseServiceLoad([{
      latitude: 30.2672,
      longitude: -97.7431,
      city: 'Austin',
      region: 'Texas',
      country: 'United States'
    }]);
  });
  await raced.waitForFunction(function () {
    return window.WBPlaces.hasSavedProfilePin() === true
      && document.getElementById('pin-place').value === 'Austin, Texas'
      && document.getElementById('pin-loading').hidden;
  });
  if (await raced.$eval('#pin-map-toggle', function (el) { return el.getAttribute('aria-expanded'); }) !== 'true') {
    await raced.click('#pin-map-toggle');
  }
  await stubSearch(raced, 'Dallas', 'Texas');
  await raced.type('#pin-query', 'Dallas');
  await raced.evaluate(function () { document.getElementById('pin-search').requestSubmit(); });
  await raced.waitForFunction(function () { return document.getElementById('pin-place').value === 'Dallas, Texas'; });
  await raced.click('#profile-save');
  await raced.waitForFunction(function () { return !document.getElementById('profile-sheet'); });
  assert.strictEqual(await raced.evaluate(function () { return window.__saved.display_name; }), 'Ace');
  await raced.close();

  const missed = await boot(base('trainer', {
    display_name: 'Ace',
    listed: true,
    service_type: 'in_person',
    holdService: true
  }));
  await missed.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await missed.waitForSelector('#profile-edit');
  await missed.click('#profile-edit');
  await missed.waitForSelector('#profile-save');
  await missed.evaluate(function () { window.__releaseServiceLoad(null, new Error('Network down')); });
  await missed.waitForFunction(function () { return window.WBPlaces.profilePinReady() && window.WBPlaces.profilePinUnconfirmed(); });
  await missed.click('#profile-save');
  await missed.waitForFunction(function () { return !document.getElementById('profile-sheet'); });
  assert.strictEqual(await missed.evaluate(function () { return window.__saved && window.__saved.display_name; }), 'Ace');
  await missed.close();

  const optional = await boot(base('free_client', { display_name: 'Casey' }));
  await optional.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await optional.waitForSelector('#profile-edit');
  await optional.click('#profile-edit');
  await optional.waitForSelector('#pin-query');
  await stubSearch(optional, 'Austin', 'Texas');
  await optional.type('#pin-query', 'Austin');
  await optional.evaluate(function () { document.getElementById('pin-search').requestSubmit(); });
  await optional.waitForFunction(function () {
    var remove = document.getElementById('pin-remove');
    return document.getElementById('pin-place').value === 'Austin, Texas' && remove && !remove.hidden;
  });
  await optional.evaluate(function () { document.getElementById('pin-remove').scrollIntoView({ block: 'end' }); });
  await optional.screenshot({ path: ART + '/unsaved-pin-remove.png' });
  await optional.click('#pin-remove');
  await optional.waitForFunction(function () {
    return document.getElementById('pin-place').value === '' && document.getElementById('pin-remove').hidden && window.__clientPin == null;
  });
  await optional.type('#pin-query', 'Austin');
  await optional.evaluate(function () {
    window.WBAuth.saveClientLocation = function () { return Promise.reject(new Error('Could not save that pin.')); };
    document.getElementById('pin-search').requestSubmit();
  });
  await optional.waitForFunction(function () { return document.getElementById('pin-place').value === 'Austin, Texas'; });
  await optional.click('#profile-save');
  await optional.waitForFunction(function () {
    var note = document.getElementById('pin-save-note');
    return !document.getElementById('profile-sheet')
      && document.getElementById('account-label')
      && document.getElementById('account-label').textContent.indexOf('Casey') !== -1
      && note
      && note.textContent === 'Your profile was saved, but the location pin didn\'t save. Please try again.';
  });
  await optional.screenshot({ path: ART + '/client-pin-save-failed.png' });
  assert.strictEqual(await optional.evaluate(function () { return window.__saved.display_name; }), 'Casey');
  await optional.close();

  const requiredFail = await boot(base('trainer', { display_name: 'Ace', listed: true, service_type: 'in_person' }));
  await requiredFail.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await requiredFail.waitForSelector('#profile-edit');
  await requiredFail.evaluate(function () {
    window.WBAuth.saveServiceLocation = function () { return Promise.reject(new Error('Could not save that pin.')); };
  });
  await requiredFail.click('#profile-edit');
  await requiredFail.waitForSelector('#pin-query');
  await stubSearch(requiredFail, 'Austin', 'Texas');
  await requiredFail.type('#pin-query', 'Austin');
  await requiredFail.evaluate(function () { document.getElementById('pin-search').requestSubmit(); });
  await requiredFail.waitForFunction(function () { return document.getElementById('pin-place').value === 'Austin, Texas'; });
  await requiredFail.click('#profile-save');
  await requiredFail.waitForFunction(function () {
    var err = document.getElementById('profile-error');
    return document.getElementById('profile-sheet') && err && !err.hidden && err.textContent === 'Could not save that pin.';
  });
  assert.strictEqual(await requiredFail.evaluate(function () { return window.__saved; }), undefined);
  await requiredFail.close();

  const spin = await boot(base('trainer', {
    display_name: 'Ace',
    listed: true,
    service_type: 'in_person',
    holdService: true
  }));
  await spin.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
  await spin.waitForSelector('#profile-edit');
  await spin.click('#profile-edit');
  await spin.waitForSelector('#pin-loading');
  const loading = await spin.evaluate(function () {
    var map = document.getElementById('pin-map');
    var section = document.getElementById('profile-pin');
    return {
      shown: !document.getElementById('pin-loading').hidden,
      spin: !!document.querySelector('#pin-loading .face-spin img[src="img/spinner-face.png"]'),
      query: document.getElementById('pin-query').disabled,
      go: document.getElementById('pin-go').disabled,
      remove: document.getElementById('pin-remove').disabled,
      map: getComputedStyle(map).pointerEvents,
      section: section.classList.contains('is-loading')
    };
  });
  assert.strictEqual(loading.shown, true);
  assert.strictEqual(loading.spin, true);
  assert.strictEqual(loading.query, true);
  assert.strictEqual(loading.go, true);
  assert.strictEqual(loading.remove, true);
  assert.strictEqual(loading.map, 'none');
  assert.strictEqual(loading.section, true);
  await spin.evaluate(function () { document.getElementById('pin-map').scrollIntoView({ block: 'center' }); });
  await spin.screenshot({ path: ART + '/pin-loading-spinner.png' });
  await spin.evaluate(function () { document.getElementById('pin-remove').click(); });
  await spin.evaluate(function () {
    window.__releaseServiceLoad([{
      latitude: 30.2672,
      longitude: -97.7431,
      city: 'Austin',
      region: 'Texas',
      country: 'United States'
    }]);
  });
  await spin.waitForFunction(function () {
    var loading = document.getElementById('pin-loading');
    var place = document.getElementById('pin-place');
    var remove = document.getElementById('pin-remove');
    return loading && loading.hidden && place.value === 'Austin, Texas' && remove && !remove.hidden && !remove.disabled;
  });
  await spin.evaluate(function () {
    var orig = window.WBAuth.saveProfile;
    window.WBAuth.saveProfile = function (fields) {
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(orig(fields)); }, 1200);
      });
    };
  });
  var saveStarted = Date.now();
  await spin.click('#profile-save');
  await spin.waitForSelector('#profile-save .face-spin');
  const saving = await spin.evaluate(function () {
    var sheet = document.getElementById('profile-sheet');
    var save = document.getElementById('profile-save');
    return {
      busy: sheet.classList.contains('is-saving'),
      sheetPointer: getComputedStyle(sheet.querySelector('.pv-sheet-card')).pointerEvents,
      inert: sheet.querySelector('.pv-sheet-card').inert,
      button: save.classList.contains('is-busy'),
      spin: !!save.querySelector('.face-spin.face-spin-sm img[src="img/spinner-face.png"]')
    };
  });
  assert.strictEqual(saving.busy, true);
  assert.strictEqual(saving.sheetPointer, 'none');
  assert.strictEqual(saving.inert, true);
  assert.strictEqual(saving.button, true);
  assert.strictEqual(saving.spin, true);
  await spin.evaluate(function () { document.getElementById('profile-save').scrollIntoView({ block: 'end' }); });
  await spin.screenshot({ path: ART + '/profile-save-spinner.png' });
  await spin.waitForFunction(function () { return !document.getElementById('profile-sheet'); });
  assert.ok(Date.now() - saveStarted >= 900);
  await spin.close();

  const master = await boot(base('master_trainer'));
  await locked(master);
  await master.click('#account-signout');
  await master.waitForFunction(function () {
    return sessionStorage.getItem('wb.testSignedOut') === '1' && location.hash === '#/signin';
  });
  await master.close();

  assert.deepStrictEqual(errs, []);
  assert.deepStrictEqual(liveHits, []);
  await b.close();
  console.log('name gate ui ok');

  function stubSearch(p, city, region) {
    return p.evaluate(function (city, region) {
      window.fetch = function (url) {
        var address = String(url);
        if (address.indexOf('nominatim.openstreetmap.org') !== -1 && address.indexOf('/search') !== -1) {
          return Promise.resolve({
            ok: true,
            json: function () {
              return Promise.resolve([{
                lat: '30.2672', lon: '-97.7431',
                address: { city: city, state: region, country: 'United States' }
              }]);
            }
          });
        }
        return Promise.resolve({ ok: false, json: function () { return Promise.resolve({}); } });
      };
    }, city, region);
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
