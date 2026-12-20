// Collapsible profile map and required badges. No live database.
// node tests/profile-map-frame-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';
const PIN = {
  id: 'pin1',
  slot: 1,
  latitude: 30.2672,
  longitude: -97.7431,
  city: 'Austin',
  region: 'Texas',
  country: 'United States'
};

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const errs = [];

  async function boot(profile) {
    const p = await b.newPage();
    await require('./allow.js').blockLiveSupabase(p);
    p.on('pageerror', function (e) { errs.push(String(e)); });
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument(function (start) {
      window.__profile = start.profile;
      window.__servicePin = start.servicePin || null;
      window.__clientPin = start.clientPin || null;
      window.__mapInvalidations = 0;
      window.__foldChev = function (el) {
        var s = getComputedStyle(el);
        var m = /matrix\(([^)]+)\)/.exec(s.transform);
        var parts = m ? m[1].split(',') : [];
        var deg = parts.length >= 2 ? Math.round(Math.atan2(Number(parts[1]), Number(parts[0])) * 180 / Math.PI) : null;
        return {
          text: el.textContent,
          w: s.width,
          h: s.height,
          border: s.borderRightWidth + ' ' + s.borderRightStyle + ' ' + s.borderRightColor,
          bottom: s.borderBottomWidth + ' ' + s.borderBottomStyle,
          deg: deg
        };
      };
      var placesApi = null;
      Object.defineProperty(window, 'WBPlaces', {
        configurable: true,
        enumerable: true,
        get: function () { return placesApi; },
        set: function (api) {
          if (api && api.invalidateProfilePin && !api.__counted) {
            var orig = api.invalidateProfilePin;
            api.invalidateProfilePin = function () {
              window.__mapInvalidations += 1;
              return orig.apply(this, arguments);
            };
            api.__counted = true;
          }
          placesApi = api;
        }
      });
      var session = { user: { id: '11111111-1111-4111-8111-111111111111', email: 'member@example.com' } };
      var current;
      function patch(api) {
        if (!api || api.__mapFrameStub) return api;
        api.__mapFrameStub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () { return Promise.resolve(session); };
        api.freshSession = function () { return api.session(); };
        api.profile = function () { return Promise.resolve(window.__profile); };
        api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true }); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve({ localId: 'skip', revisedAt: 1 }); };
        api.avatarUrl = function () { return Promise.resolve(''); };
        api.signOut = function () { return Promise.resolve(); };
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

  function person(membership, extra) {
    return Object.assign({
      id: 'map-user',
      email: 'member@example.com',
      membership: membership,
      intended_plan: membership,
      profileReady: true,
      display_name: 'Casey Nguyen',
      access_approved: true,
      listed: membership === 'trainer' || membership === 'master_trainer',
      service_type: membership === 'trainer' || membership === 'master_trainer' ? 'in_person' : '',
      online_only: false,
      bio: ''
    }, extra || {});
  }

  async function openEdit(p) {
    await p.goto(URL + '#/account', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#profile-edit');
    await p.click('#profile-edit');
    await p.waitForSelector('#pin-map-toggle');
  }

  async function frameState(p) {
    return p.evaluate(function () {
      var toggle = document.getElementById('pin-map-toggle');
      var body = document.getElementById('pin-map-body');
      var frame = document.getElementById('pin-frame');
      var save = document.getElementById('profile-save');
      var name = document.getElementById('name-required');
      var pinReq = document.getElementById('pin-required');
      var title = document.getElementById('pin-title');
      var nameLabel = document.querySelector('label[for="profile-name"]');
      var frameBox = frame.getBoundingClientRect();
      var saveBox = save.getBoundingClientRect();
      function inside(id) {
        var el = document.getElementById(id);
        return !!(el && body.contains(el));
      }
      return {
        title: document.getElementById('pin-map-title').textContent,
        expanded: toggle.getAttribute('aria-expanded'),
        chev: window.__foldChev(toggle.querySelector('.chev')),
        bodyHidden: body.hidden,
        sectionTitle: String(title.childNodes[0].textContent || '').replace(/^\s+|\s+$/g, ''),
        nameText: nameLabel.innerText,
        pinText: title.innerText,
        nameHidden: name.hidden,
        pinMissing: !pinReq,
        pinHidden: pinReq ? pinReq.hidden : true,
        placeOutside: !body.contains(document.getElementById('pin-place')),
        noteOutside: !body.contains(document.getElementById('pin-privacy')),
        titleOutside: !body.contains(title),
        searchIn: inside('pin-query') && inside('pin-go'),
        mapIn: inside('pin-map') && inside('pin-loading'),
        attrIn: inside('pin-error') && !!body.querySelector('.pin-attr'),
        removeIn: inside('pin-remove'),
        saveOut: !frame.contains(save),
        backShown: !document.getElementById('back').hidden && !document.getElementById('profile-cancel') && document.getElementById('title').textContent === 'Profile' && document.getElementById('title').getAttribute('role') === 'button',
        gap: Math.round(saveBox.top - frameBox.bottom),
        border: getComputedStyle(frame).borderTopWidth,
        radius: getComputedStyle(frame).borderRadius
      };
    });
  }

  const saved = await boot({
    profile: person('trainer', { display_name: 'Coach Kim', listed: true, service_type: 'in_person' }),
    servicePin: PIN
  });
  await openEdit(saved);
  await saved.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    var place = document.getElementById('pin-place');
    var loading = document.getElementById('pin-loading');
    return toggle && toggle.getAttribute('aria-expanded') === 'false'
      && place.value === 'Austin, Texas'
      && loading.hidden
      && document.getElementById('name-required').hidden
      && document.getElementById('pin-required').hidden;
  });
  const collapsed = await frameState(saved);
  assert.strictEqual(collapsed.title, 'Service map');
  assert.strictEqual(collapsed.expanded, 'false');
  assert.deepStrictEqual(collapsed.chev, {
    text: '',
    w: '8px',
    h: '8px',
    border: '2px solid rgb(107, 114, 128)',
    bottom: '2px solid',
    deg: 45
  });
  assert.strictEqual(collapsed.bodyHidden, true);
  assert.strictEqual(collapsed.sectionTitle, 'Service location');
  assert.strictEqual(collapsed.nameText.indexOf('Required'), -1);
  assert.strictEqual(collapsed.pinText.indexOf('Required'), -1);
  assert.strictEqual(collapsed.nameHidden, true);
  assert.strictEqual(collapsed.pinHidden, true);
  assert.strictEqual(collapsed.placeOutside, true);
  assert.strictEqual(collapsed.noteOutside, true);
  assert.strictEqual(collapsed.titleOutside, true);
  assert.strictEqual(collapsed.saveOut, true);
  assert.strictEqual(collapsed.backShown, true);
  assert.ok(collapsed.gap >= 28, 'save gap ' + collapsed.gap);
  assert.strictEqual(collapsed.border, '1px');
  assert.ok(collapsed.radius.indexOf('14px') === 0);
  await shootCard(saved, ART + '/service-map-collapsed.png');

  await saved.evaluate(function () {
    window.__mapInvalidations = 0;
    var orig = window.WBPlaces.invalidateProfilePin;
    window.WBPlaces.invalidateProfilePin = function () {
      window.__mapInvalidations += 1;
      return orig.apply(this, arguments);
    };
  });
  await saved.click('#pin-map-toggle');
  await saved.waitForFunction(function () {
    var map = document.querySelector('#pin-map.leaflet-container');
    var box = map && map.getBoundingClientRect();
    return window.__mapInvalidations > 0 && box && box.width > 100 && box.height > 100
      && document.getElementById('pin-map-toggle').getAttribute('aria-expanded') === 'true';
  });
  const expanded = await frameState(saved);
  assert.strictEqual(expanded.expanded, 'true');
  assert.deepStrictEqual(expanded.chev, {
    text: '',
    w: '8px',
    h: '8px',
    border: '2px solid rgb(107, 114, 128)',
    bottom: '2px solid',
    deg: -135
  });
  assert.strictEqual(expanded.bodyHidden, false);
  assert.strictEqual(expanded.searchIn, true);
  assert.strictEqual(expanded.mapIn, true);
  assert.strictEqual(expanded.attrIn, true);
  assert.strictEqual(expanded.removeIn, true);
  assert.strictEqual(expanded.placeOutside, true);
  assert.strictEqual(expanded.saveOut, true);
  assert.strictEqual(expanded.nameText.indexOf('Required'), -1);
  assert.strictEqual(expanded.pinText.indexOf('Required'), -1);
  assert.ok(expanded.gap >= 28, 'expanded save gap ' + expanded.gap);
  assert.strictEqual(await saved.$eval('#pin-go', function (el) { return el.textContent; }), 'Search');
  assert.ok((await saved.$eval('.pin-attr', function (el) { return el.textContent; })).indexOf('OpenStreetMap') !== -1);
  await shootCard(saved, ART + '/service-map-expanded.png');

  await saved.click('#pin-remove');
  await saved.waitForFunction(function () {
    return window.__servicePin === null
      && document.getElementById('pin-place').value === ''
      && document.getElementById('pin-required').hidden === false
      && document.getElementById('name-required').hidden === true;
  });
  await saved.close();

  const missing = await boot({
    profile: person('trainer', { display_name: '', listed: true, service_type: 'in_person' })
  });
  await missing.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await missing.waitForFunction(function () {
    var sheet = document.getElementById('profile-sheet');
    var toggle = document.getElementById('pin-map-toggle');
    var loading = document.getElementById('pin-loading');
    return sheet && sheet.getAttribute('data-required') === '1'
      && !document.getElementById('profile-cancel')
      && toggle && toggle.getAttribute('aria-expanded') === 'true'
      && window.__mapInvalidations > 0
      && loading && loading.hidden
      && document.getElementById('name-required').hidden === false
      && document.getElementById('pin-required').hidden === false
      && document.getElementById('pin-map-title').textContent === 'Service map';
  });
  await missing.close();

  const searchOff = await boot({
    profile: person('trainer', { display_name: 'Coach Kim', listed: false, service_type: 'in_person' })
  });
  await openEdit(searchOff);
  await searchOff.waitForFunction(function () {
    var pin = document.getElementById('profile-pin');
    var toggle = document.getElementById('pin-map-toggle');
    return pin && pin.hidden && toggle && toggle.getAttribute('aria-expanded') === 'false' && toggle.querySelector('.chev').textContent === '';
  });
  await searchOff.close();

  const online = await boot({
    profile: person('trainer', { display_name: 'Coach Kim', listed: true, service_type: 'online', online_only: true })
  });
  await openEdit(online);
  await online.waitForFunction(function () {
    var pin = document.getElementById('profile-pin');
    var toggle = document.getElementById('pin-map-toggle');
    return pin && pin.hidden && document.getElementById('profile-service').value === 'online'
      && toggle.getAttribute('aria-expanded') === 'false';
  });
  await online.close();

  const client = await boot({
    profile: person('free_client', { display_name: 'Casey Nguyen', listed: false, service_type: '' })
  });
  await openEdit(client);
  await client.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    var loading = document.getElementById('pin-loading');
    return toggle && toggle.getAttribute('aria-expanded') === 'true'
      && window.__foldChev(toggle.querySelector('.chev')).deg === -135
      && document.getElementById('pin-map-title').textContent === 'Location map'
      && !document.getElementById('pin-required')
      && document.getElementById('name-required').hidden
      && document.getElementById('pin-title').innerText === 'Location'
      && loading.hidden;
  });
  await client.close();

  const clientEmpty = await boot({
    profile: person('free_client', { display_name: '', listed: false, service_type: '' })
  });
  await clientEmpty.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await clientEmpty.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    return document.getElementById('profile-sheet')
      && !document.getElementById('profile-cancel')
      && document.getElementById('name-required').hidden === false
      && !document.getElementById('pin-required')
      && toggle && toggle.getAttribute('aria-expanded') === 'true'
      && document.getElementById('pin-map-title').textContent === 'Location map';
  });
  await clientEmpty.close();

  const fan = await boot({
    profile: person('enthusiast', { display_name: 'Fan', listed: false, service_type: '' }),
    clientPin: PIN
  });
  await openEdit(fan);
  await fan.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    return toggle && toggle.getAttribute('aria-expanded') === 'false'
      && document.getElementById('pin-place').value === 'Austin, Texas'
      && document.getElementById('pin-map-title').textContent === 'Location map'
      && !document.getElementById('pin-required')
      && document.getElementById('name-required').hidden
      && document.getElementById('pin-loading').hidden;
  });
  await fan.close();

  const master = await boot({
    profile: person('master_trainer', { display_name: 'Coach Kim', listed: true, service_type: 'both' }),
    servicePin: PIN
  });
  await openEdit(master);
  await master.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    return toggle && toggle.getAttribute('aria-expanded') === 'false'
      && document.getElementById('pin-map-title').textContent === 'Service map'
      && document.getElementById('pin-place').value === 'Austin, Texas'
      && document.getElementById('name-required').hidden
      && document.getElementById('pin-required').hidden
      && document.getElementById('pin-loading').hidden;
  });
  await master.close();

  const collapse = await boot({
    profile: person('trainer', { display_name: 'Ace', listed: true, service_type: 'in_person' })
  });
  await openEdit(collapse);
  await collapse.waitForFunction(function () {
    var toggle = document.getElementById('pin-map-toggle');
    var loading = document.getElementById('pin-loading');
    return toggle && toggle.getAttribute('aria-expanded') === 'true' && loading && loading.hidden
      && document.getElementById('pin-required').hidden === false;
  });
  await collapse.evaluate(function () {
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
  await collapse.type('#pin-query', 'Austin');
  await collapse.click('#pin-go');
  await collapse.waitForFunction(function () {
    return document.getElementById('pin-place').value === 'Austin, Texas'
      && document.getElementById('pin-map-toggle').getAttribute('aria-expanded') === 'true'
      && document.getElementById('pin-required').hidden === false;
  });
  await collapse.click('#profile-save');
  await collapse.waitForFunction(function () {
    var sheet = document.getElementById('profile-sheet');
    var toggle = document.getElementById('pin-map-toggle');
    return sheet && toggle && toggle.getAttribute('aria-expanded') === 'false' && window.__foldChev(toggle.querySelector('.chev')).deg === 45;
  });
  await collapse.waitForFunction(function () { return !document.getElementById('profile-sheet'); });
  assert.strictEqual(await collapse.evaluate(function () { return window.__saved.display_name; }), 'Ace');
  assert.strictEqual(await collapse.evaluate(function () { return window.__servicePin.city; }), 'Austin');
  await collapse.close();

  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('profile map frame ui ok');

  async function shootCard(page, path) {
    var prev = page.viewport();
    await page.setViewport({ width: 390, height: 1800, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await page.evaluate(function () {
      var sheet = document.getElementById('profile-sheet');
      var card = sheet.querySelector('.pv-sheet-card');
      var scroll = sheet.querySelector('.profile-scroll');
      sheet.dataset.shot = JSON.stringify({
        sheetAlign: sheet.style.alignItems,
        sheetOverflow: sheet.style.overflow,
        cardMax: card.style.maxHeight,
        cardHeight: card.style.height,
        cardOverflow: card.style.overflow,
        scrollOverflow: scroll ? scroll.style.overflow : '',
        scrollMax: scroll ? scroll.style.maxHeight : '',
        scrollFlex: scroll ? scroll.style.flex : ''
      });
      sheet.style.alignItems = 'flex-start';
      sheet.style.overflow = 'visible';
      card.style.maxHeight = 'none';
      card.style.height = 'auto';
      card.style.overflow = 'visible';
      if (scroll) {
        scroll.style.overflow = 'visible';
        scroll.style.maxHeight = 'none';
        scroll.style.flex = 'none';
      }
      if (window.WBPlaces && WBPlaces.invalidateProfilePin) WBPlaces.invalidateProfilePin();
    });
    await new Promise(function (resolve) { setTimeout(resolve, 400); });
    const card = await page.$('#profile-sheet .pv-sheet-card');
    await card.screenshot({ path: path });
    await page.evaluate(function () {
      var sheet = document.getElementById('profile-sheet');
      var card = sheet.querySelector('.pv-sheet-card');
      var scroll = sheet.querySelector('.profile-scroll');
      var prevStyle = JSON.parse(sheet.dataset.shot || '{}');
      sheet.style.alignItems = prevStyle.sheetAlign || '';
      sheet.style.overflow = prevStyle.sheetOverflow || '';
      card.style.maxHeight = prevStyle.cardMax || '';
      card.style.height = prevStyle.cardHeight || '';
      card.style.overflow = prevStyle.cardOverflow || '';
      if (scroll) {
        scroll.style.overflow = prevStyle.scrollOverflow || '';
        scroll.style.maxHeight = prevStyle.scrollMax || '';
        scroll.style.flex = prevStyle.scrollFlex || '';
      }
      delete sheet.dataset.shot;
    });
    await page.setViewport(prev);
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
