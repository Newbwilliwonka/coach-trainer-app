// Group Circuit people bubbles show linked profile photos and fall back to initials.
// node tests/circuit-faces-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

const TRAINER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADA = '22222222-2222-4222-8222-222222222222';
const BEN = '33333333-3333-4333-8333-333333333333';
const CY = '44444444-4444-4444-8444-444444444444';
const MAYA = '55555555-5555-4555-8555-555555555555';
const GRID = '11111111-1111-4111-8111-111111111111';
const LIST = '11111111-1111-4111-8111-111111111112';
// profile.js only shows http/https avatar links, so use a static PNG the app already serves.
const PIXEL = new globalThis.URL('icons/icon-192.png', URL).href;
// A file the app does not serve (404), so the broken-photo fallback is genuinely exercised.
const BROKEN = new globalThis.URL('does-not-exist-avatar.png', URL).href;

function stations() {
  return ['Squat', 'Lunge', 'Row'].map(function (name, i) {
    return {
      id: 'st_face' + String(i + 1).padStart(2, '0') + 'ab',
      col: i,
      row: 0,
      exercise: { source: 'manual', name: name }
    };
  });
}

function circuitRow(id, format) {
  var list = stations();
  return {
    id: id,
    name: format === 'list' ? 'List class' : 'Grid class',
    data: {
      stations: list,
      order: list.map(function (s) { return s.id; }),
      clock: { workSec: 45, moveSec: 15, rounds: 3 },
      format: format
    },
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z'
  };
}

async function stubTrainer(page) {
  await page.evaluateOnNewDocument(function (ids, pixel, broken, grid, list) {
    var current;
    var known = {};
    var urls = {};
    function patch(api) {
      if (!api || api.__faceStub) return api;
      api.__faceStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: ids.trainer, email: 'coach@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: ids.trainer,
          email: 'coach@example.com',
          membership: 'master_trainer',
          intended_plan: 'master_trainer',
          display_name: 'Coach Lee'
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () {
        return Promise.resolve({
          role: 'trainer',
          clients: [
            { id: ids.ada, name: 'Ada Client', avatarPath: 'ada/avatar.jpg' },
            { id: ids.ben, name: 'Ben Ortiz', avatarPath: '' },
            { id: ids.cy, name: 'Cy Broken', avatarPath: 'gone/avatar.jpg' }
          ]
        });
      };
      api.circuits = function () { return Promise.resolve([grid, list]); };
      api.shareSetting = function () { return Promise.resolve({ on: true, enthusiast: true, linked: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.circuitSaveRun = function () { return Promise.resolve({ ok: true }); };
      api.avatarUrl = function (path) {
        path = String(path || '');
        known[path] = 1;
        if (path === 'ada/avatar.jpg') urls[path] = pixel;
        else if (path === 'gone/avatar.jpg') urls[path] = broken;
        else urls[path] = '';
        return Promise.resolve(urls[path]);
      };
      api.avatarUrlSync = function (path) { return urls[String(path || '')] || ''; };
      api.avatarUrls = function (paths) {
        var list = Array.isArray(paths) ? paths : [];
        return Promise.all(list.map(function (p) { return api.avatarUrl(p); })).then(function () {
          var out = {};
          list.forEach(function (p) { p = String(p || ''); out[p] = urls[p] || ''; });
          return out;
        });
      };
      api.avatarKnown = function (path) { return !!known[String(path || '')]; };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (value) { current = patch(value); }
    });
  }, { trainer: TRAINER, ada: ADA, ben: BEN, cy: CY }, PIXEL, BROKEN, circuitRow(GRID, 'grid'), circuitRow(LIST, 'list'));
}

// Avatar signing is held until the test releases it, so a drag can start before photos arrive.
async function stubSlowTrainer(page) {
  await page.evaluateOnNewDocument(function (ids, pixel, grid) {
    var current;
    var known = {};
    var urls = {};
    var waiting = [];
    window.__releaseAvatars = function () {
      var list = waiting;
      waiting = [];
      list.forEach(function (fn) { fn(); });
    };
    function patch(api) {
      if (!api || api.__slowFaceStub) return api;
      api.__slowFaceStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: ids.trainer, email: 'coach@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: ids.trainer,
          email: 'coach@example.com',
          membership: 'master_trainer',
          intended_plan: 'master_trainer',
          display_name: 'Coach Lee'
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () {
        return Promise.resolve({
          role: 'trainer',
          clients: [
            { id: ids.ada, name: 'Ada Client', avatarPath: 'ada/avatar.jpg' },
            { id: ids.ben, name: 'Ben Ortiz', avatarPath: '' }
          ]
        });
      };
      api.circuits = function () { return Promise.resolve([grid]); };
      api.shareSetting = function () { return Promise.resolve({ on: true, enthusiast: true, linked: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.circuitSaveRun = function () { return Promise.resolve({ ok: true }); };
      api.avatarUrl = function (path) {
        path = String(path || '');
        return new Promise(function (resolve) {
          waiting.push(function () {
            known[path] = 1;
            urls[path] = path === 'ada/avatar.jpg' ? pixel : '';
            resolve(urls[path]);
          });
        });
      };
      api.avatarUrlSync = function (path) { return urls[String(path || '')] || ''; };
      api.avatarUrls = function (paths) {
        var list = Array.isArray(paths) ? paths : [];
        return Promise.all(list.map(function (p) { return api.avatarUrl(p); })).then(function () {
          var out = {};
          list.forEach(function (p) { p = String(p || ''); out[p] = urls[p] || ''; });
          return out;
        });
      };
      api.avatarKnown = function (path) { return !!known[String(path || '')]; };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (value) { current = patch(value); }
    });
  }, { trainer: TRAINER, ada: ADA, ben: BEN }, PIXEL, circuitRow(GRID, 'grid'));
}

async function stubGuest(page, photo) {
  await page.evaluateOnNewDocument(function (ids, pixel, withPhoto, grid) {
    var current;
    var known = {};
    var urls = {};
    function patch(api) {
      if (!api || api.__guestFaceStub) return api;
      api.__guestFaceStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: ids.maya, email: 'maya@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: ids.maya,
          email: 'maya@example.com',
          membership: 'enthusiast',
          intended_plan: 'enthusiast',
          access_approved: true,
          display_name: 'Maya Shah',
          avatar_path: withPhoto ? 'maya/avatar.jpg' : ''
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () { return Promise.resolve({ role: 'client', clients: [] }); };
      api.circuits = function () { return Promise.resolve([]); };
      api.shareSetting = function () { return Promise.resolve({ on: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.circuitGuestView = function (id, placement) {
        if (placement !== 'pg-sat') return Promise.resolve([]);
        return Promise.resolve([{
          placement_id: 'pg-sat',
          circuit_id: grid.id,
          circuit_name: 'Saturday class',
          trainer_name: 'Coach Lee',
          circuit_data: grid.data
        }]);
      };
      api.avatarUrl = function (path) {
        path = String(path || '');
        known[path] = 1;
        urls[path] = path === 'maya/avatar.jpg' ? pixel : '';
        return Promise.resolve(urls[path]);
      };
      api.avatarUrlSync = function (path) { return urls[String(path || '')] || ''; };
      api.avatarUrls = function (paths) {
        var list = Array.isArray(paths) ? paths : [];
        return Promise.all(list.map(function (p) { return api.avatarUrl(p); })).then(function () {
          var out = {};
          list.forEach(function (p) { p = String(p || ''); out[p] = urls[p] || ''; });
          return out;
        });
      };
      api.avatarKnown = function (path) { return !!known[String(path || '')]; };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (value) { current = patch(value); }
    });
  }, { maya: MAYA }, PIXEL, photo, circuitRow(GRID, 'grid'));
}

function faceState(page, selector) {
  return page.$eval(selector, function (el) {
    var ava = el.querySelector('.c-ava') || el;
    var img = ava.querySelector('img');
    return {
      text: (ava.textContent || '').replace(/\s+/g, ''),
      src: img ? img.getAttribute('src') : '',
      photo: !!(img && img.naturalWidth > 0),
      broken: !!(img && img.naturalWidth === 0 && img.complete),
      manual: ava.classList.contains('is-manual'),
      html: ava.innerHTML
    };
  });
}

async function waitPhoto(page, selector) {
  await page.waitForFunction(function (sel) {
    var host = document.querySelector(sel);
    var img = host && host.querySelector('.c-ava img');
    return !!(img && img.complete && img.naturalWidth > 0);
  }, {}, selector);
}

async function dragTo(page, fromSel, toSel) {
  var box = await page.evaluate(function (fromSel, toSel) {
    var from = document.querySelector(fromSel);
    var to = document.querySelector(toSel);
    if (!from || !to) return null;
    var a = from.getBoundingClientRect();
    var b = to.getBoundingClientRect();
    return {
      x1: a.left + a.width / 2,
      y1: a.top + a.height / 2,
      x2: b.left + b.width / 2,
      y2: b.top + b.height / 2
    };
  }, fromSel, toSel);
  assert.ok(box, 'drag targets missing: ' + fromSel + ' -> ' + toSel);
  await page.mouse.move(box.x1, box.y1);
  await page.mouse.down();
  await page.mouse.move(box.x2, box.y2, { steps: 10 });
  return box;
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });
  const errors = [];

  const page = await browser.newPage();
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) {
    if (dialog.type() === 'prompt') dialog.accept('Walk-in');
    else dialog.accept();
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await stubTrainer(page);
  await page.goto(URL + '#/circuits/' + GRID + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-clients [aria-label="Ada Client"]');
  await waitPhoto(page, '#circuit-clients [aria-label="Ada Client"]');

  const clients = await page.evaluate(function () {
    function read(label) {
      var chip = document.querySelector('#circuit-clients [aria-label="' + label + '"]');
      var ava = chip && chip.querySelector('.c-ava');
      var img = ava && ava.querySelector('img');
      return {
        text: ava ? (ava.textContent || '').replace(/\s+/g, '') : '',
        src: img ? img.getAttribute('src') : '',
        photo: !!(img && img.naturalWidth > 0),
        broken: !!(img && img.complete && img.naturalWidth === 0),
        manual: !!(ava && ava.classList.contains('is-manual'))
      };
    }
    return { ada: read('Ada Client'), ben: read('Ben Ortiz'), cy: read('Cy Broken') };
  });
  assert.strictEqual(clients.ada.photo, true, 'Ada photo in Clients box');
  assert.strictEqual(clients.ada.src, PIXEL, 'Ada photo uses the signed http avatar URL');
  assert.strictEqual(clients.ben.photo, false);
  assert.strictEqual(clients.ben.text, 'BO');
  assert.strictEqual(clients.ben.broken, false);
  await page.waitForFunction(function () {
    var ava = document.querySelector('#circuit-clients [aria-label="Cy Broken"] .c-ava');
    return ava && !ava.querySelector('img') && (ava.textContent || '').replace(/\s+/g, '') === 'CB';
  });

  await page.click('[data-act=manual-open]');
  await page.waitForSelector('#circuit-clients [aria-label="Walk-in"]');
  const walk = await faceState(page, '#circuit-clients [aria-label="Walk-in"]');
  assert.strictEqual(walk.manual, true);
  assert.strictEqual(walk.photo, false);
  assert.ok(walk.text.length > 0);
  assert.strictEqual(walk.html.indexOf('<img'), -1);

  const ghostDrag = await dragTo(page, '#circuit-clients [aria-label="Ada Client"]', '#circuit-board [data-station="st_face01ab"]');
  await page.waitForSelector('.wb-ghost.wb-face-ghost .c-ava img');
  const ghost = await faceState(page, '.wb-ghost.wb-face-ghost');
  assert.strictEqual(ghost.photo, true, 'drag ghost keeps Ada photo');
  await page.mouse.up();
  await page.waitForSelector('#circuit-board [data-station="st_face01ab"] [aria-label="Ada Client"]');
  await waitPhoto(page, '#circuit-board [aria-label="Ada Client"]');

  await dragTo(page, '#circuit-clients [aria-label="Ben Ortiz"]', '#circuit-board [data-station="st_face01ab"]');
  await page.mouse.up();
  await page.waitForSelector('#circuit-board [aria-label="Ben Ortiz"]');
  await dragTo(page, '#circuit-clients [aria-label="Walk-in"]', '#circuit-board [data-station="st_face01ab"]');
  await page.mouse.up();
  await page.waitForSelector('#circuit-board .c-plus');
  await waitPhoto(page, '#circuit-board [aria-label="Ada Client"]');
  const stationBen = await faceState(page, '#circuit-board [aria-label="Ben Ortiz"]');
  assert.strictEqual(stationBen.text, 'BO');
  assert.strictEqual(stationBen.photo, false);

  await new Promise(function (r) { setTimeout(r, 800); });
  await page.click('#circuit-board .c-plus');
  await page.waitForSelector('#circuit-plus');
  await waitPhoto(page, '#circuit-plus [aria-label="Ada Client"]');
  const plus = await page.evaluate(function () {
    function read(label) {
      var row = document.querySelector('#circuit-plus [aria-label="' + label + '"]');
      var ava = row && row.querySelector('.c-ava');
      var img = ava && ava.querySelector('img');
      return {
        text: ava ? (ava.textContent || '').replace(/\s+/g, '') : '',
        photo: !!(img && img.naturalWidth > 0),
        manual: !!(ava && ava.classList.contains('is-manual'))
      };
    }
    return { ada: read('Ada Client'), ben: read('Ben Ortiz'), walk: read('Walk-in') };
  });
  assert.strictEqual(plus.ada.photo, true, 'Ada photo in +N popup');
  assert.strictEqual(plus.ben.text, 'BO');
  assert.strictEqual(plus.walk.manual, true);
  assert.strictEqual(plus.walk.photo, false);

  await page.click('[data-act=start]');
  await page.waitForSelector('.circuit-bench');
  await waitPhoto(page, '#circuit-board [aria-label="Ada Client"]');
  await page.waitForFunction(function () {
    var ava = document.querySelector('.circuit-bench [aria-label="Cy Broken"] .c-ava');
    return ava && !ava.querySelector('img') && (ava.textContent || '').replace(/\s+/g, '') === 'CB';
  });
  const benchCy = await faceState(page, '.circuit-bench [aria-label="Cy Broken"]');
  assert.strictEqual(benchCy.photo, false);
  assert.strictEqual(benchCy.broken, false);

  await page.evaluate(function () {
    var bench = document.querySelector('[data-bench]');
    if (bench) bench.removeAttribute('data-bench');
  });
  await page.click('[data-act=end]');
  await page.waitForSelector('#circuit-summary');
  await page.waitForFunction(function () {
    var cards = document.querySelectorAll('#circuit-summary .circuit-sum');
    for (var i = 0; i < cards.length; i++) {
      var name = cards[i].querySelector('.circuit-sum-who span:last-child');
      var img = cards[i].querySelector('.c-ava img');
      if (name && name.textContent === 'Ada Client') return !!(img && img.complete && img.naturalWidth > 0);
    }
    return false;
  });
  const summary = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#circuit-summary .circuit-sum'), function (card) {
      var name = card.querySelector('.circuit-sum-who span:last-child');
      var ava = card.querySelector('.c-ava');
      var img = ava && ava.querySelector('img');
      return {
        name: name ? name.textContent : '',
        text: ava ? (ava.textContent || '').replace(/\s+/g, '') : '',
        photo: !!(img && img.naturalWidth > 0),
        broken: !!(img && img.complete && img.naturalWidth === 0),
        manual: !!(ava && ava.classList.contains('is-manual'))
      };
    });
  });
  const adaSum = summary.filter(function (row) { return row.name === 'Ada Client'; })[0];
  const benSum = summary.filter(function (row) { return row.name === 'Ben Ortiz'; })[0];
  const cySum = summary.filter(function (row) { return row.name === 'Cy Broken'; })[0];
  const walkSum = summary.filter(function (row) { return row.name === 'Walk-in'; })[0];
  assert.ok(adaSum && adaSum.photo, 'Ada photo in summary');
  assert.ok(benSum && benSum.text === 'BO' && !benSum.photo);
  assert.ok(cySum && cySum.text === 'CB' && !cySum.photo && !cySum.broken);
  assert.ok(walkSum && walkSum.manual && !walkSum.photo);

  // A broken photo that fell back to initials stays as initials after later repaints.
  const cyChip = '#circuit-clients [aria-label="Cy Broken"]';
  const fresh = await browser.newPage();
  fresh.on('pageerror', function (err) { errors.push('fresh ' + err); });
  fresh.on('dialog', function (dialog) { if (dialog.type() === 'prompt') dialog.accept('Walk-in'); else dialog.accept(); });
  await fresh.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stubTrainer(fresh);
  await fresh.goto(URL + '#/circuits/' + GRID + '/run', { waitUntil: 'domcontentloaded' });
  await fresh.waitForSelector(cyChip + ' .c-ava');
  await fresh.waitForFunction(function (sel) {
    var ava = document.querySelector(sel + ' .c-ava');
    return ava && !ava.querySelector('img') && (ava.textContent || '').replace(/\s+/g, '') === 'CB';
  }, {}, cyChip);
  const cyFailed = await fresh.$eval(cyChip + ' .c-ava', function (ava) {
    return { path: ava.getAttribute('data-avatar-path'), html: ava.innerHTML };
  });
  assert.strictEqual(cyFailed.path, null, 'failed bubble drops data-avatar-path');
  // Repaint in place, then force a full board redraw by adding a walk-in.
  await fresh.evaluate(function () {
    if (window.WBProfile && WBProfile.fillAvatars) WBProfile.fillAvatars(document.getElementById('app'));
  });
  await new Promise(function (r) { setTimeout(r, 300); });
  await fresh.click('[data-act=manual-open]');
  await fresh.waitForSelector('#circuit-clients [aria-label="Walk-in"]');
  await new Promise(function (r) { setTimeout(r, 500); });
  const cyAfter = await faceState(fresh, cyChip);
  assert.strictEqual(cyAfter.html.indexOf('<img'), -1, 'failed photo is not put back after a repaint');
  assert.strictEqual(cyAfter.text, 'CB', 'failed photo keeps initials after a repaint');
  const cyPathAfter = await fresh.$eval(cyChip + ' .c-ava', function (ava) { return ava.getAttribute('data-avatar-path'); });
  assert.strictEqual(cyPathAfter, null);

  // Photos finishing while a client is being dragged must not rebuild the board or drop the drag.
  const slow = await browser.newPage();
  slow.on('pageerror', function (err) { errors.push('slow ' + err); });
  slow.on('dialog', function (dialog) { dialog.accept(); });
  await slow.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stubSlowTrainer(slow);
  await slow.goto(URL + '#/circuits/' + GRID + '/run', { waitUntil: 'domcontentloaded' });
  await slow.waitForSelector('#circuit-clients [aria-label="Ada Client"]');
  await slow.waitForSelector('#circuit-board [data-station="st_face01ab"]');
  await new Promise(function (r) { setTimeout(r, 300); });
  const adaBefore = await faceState(slow, '#circuit-clients [aria-label="Ada Client"]');
  assert.strictEqual(adaBefore.photo, false, 'Ada photo is still pending before release');
  await slow.evaluate(function () {
    window.__adaChip = document.querySelector('#circuit-clients [aria-label="Ada Client"]');
    window.__board = document.getElementById('circuit-board');
    window.__live = document.getElementById('circuit-live');
  });
  await dragTo(slow, '#circuit-clients [aria-label="Ada Client"]', '#circuit-board [data-station="st_face01ab"]');
  await slow.waitForSelector('.wb-ghost.wb-face-ghost');
  assert.strictEqual(await slow.evaluate(function () { return document.body.classList.contains('is-face-drag'); }), true);
  await slow.evaluate(function () { window.__releaseAvatars(); });
  await new Promise(function (r) { setTimeout(r, 800); });
  const during = await slow.evaluate(function () {
    var chip = document.querySelector('#circuit-clients [aria-label="Ada Client"]');
    var img = chip && chip.querySelector('.c-ava img');
    var ghostImg = document.querySelector('.wb-ghost.wb-face-ghost .c-ava img');
    return {
      sameChip: chip === window.__adaChip && chip.isConnected,
      sameBoard: document.getElementById('circuit-board') === window.__board,
      sameLive: document.getElementById('circuit-live') === window.__live,
      dragging: document.body.classList.contains('is-face-drag'),
      dim: !!(chip && chip.classList.contains('is-dim')),
      ghost: !!document.querySelector('.wb-ghost.wb-face-ghost'),
      chipPhoto: !!(img && img.complete && img.naturalWidth > 0),
      ghostPhoto: !!(ghostImg && ghostImg.complete && ghostImg.naturalWidth > 0)
    };
  });
  assert.strictEqual(during.sameChip, true, 'board is not rebuilt when photos arrive mid-drag');
  assert.strictEqual(during.sameBoard, true, 'board node survives photos arriving mid-drag');
  assert.strictEqual(during.sameLive, true, 'circuit view survives photos arriving mid-drag');
  assert.strictEqual(during.dragging, true, 'is-face-drag stays while photos arrive');
  assert.strictEqual(during.dim, true, 'dragged chip stays dimmed while photos arrive');
  assert.strictEqual(during.ghost, true, 'drag ghost stays while photos arrive');
  assert.strictEqual(during.chipPhoto, true, 'Ada photo fills in place while dragging');
  await slow.mouse.up();
  await slow.waitForSelector('#circuit-board [data-station="st_face01ab"] [aria-label="Ada Client"]');
  await waitPhoto(slow, '#circuit-board [aria-label="Ada Client"]');

  const list = await browser.newPage();
  list.on('pageerror', function (err) { errors.push('list ' + err); });
  list.on('dialog', function (dialog) { dialog.accept(); });
  await list.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stubTrainer(list);
  await list.goto(URL + '#/circuits/' + LIST + '/run', { waitUntil: 'domcontentloaded' });
  await list.waitForSelector('#circuit-run-list');
  await waitPhoto(list, '#circuit-clients [aria-label="Ada Client"]');
  await dragTo(list, '#circuit-clients [aria-label="Ada Client"]', '.circuit-facebox[data-station="st_face01ab"]');
  await list.mouse.up();
  await list.waitForSelector('.circuit-facebox [aria-label="Ada Client"]');
  await waitPhoto(list, '.circuit-facebox [aria-label="Ada Client"]');
  await dragTo(list, '#circuit-clients [aria-label="Ben Ortiz"]', '.circuit-facebox[data-station="st_face01ab"]');
  await list.mouse.up();
  await dragTo(list, '#circuit-clients [aria-label="Cy Broken"]', '.circuit-facebox[data-station="st_face01ab"]');
  await list.mouse.up();
  await list.waitForSelector('.circuit-facebox .c-plus');
  await new Promise(function (r) { setTimeout(r, 800); });
  await list.click('.circuit-facebox .c-plus');
  await list.waitForSelector('#circuit-plus [aria-label="Ada Client"]');
  await waitPhoto(list, '#circuit-plus [aria-label="Ada Client"]');
  await list.click('[data-act=start]');
  await list.waitForSelector('.circuit-bench');
  await waitPhoto(list, '.circuit-facebox [aria-label="Ada Client"]');

  const guest = await browser.newPage();
  guest.on('pageerror', function (err) { errors.push('guest ' + err); });
  await guest.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stubGuest(guest, true);
  await guest.goto(URL + '#/circuits/guest/view?placement=pg-sat&from=calendar', { waitUntil: 'domcontentloaded' });
  await guest.waitForSelector('#circuit-clients .c-person');
  await waitPhoto(guest, '#circuit-clients .c-person');
  const you = await guest.evaluate(function () {
    return {
      heading: document.querySelector('#circuit-clients h2').textContent,
      label: document.querySelector('#circuit-clients .c-name').textContent,
      aria: document.querySelector('#circuit-clients .c-person').getAttribute('aria-label'),
      manual: !!document.querySelector('[data-act=manual-open]'),
      people: document.querySelectorAll('#circuit-clients [data-person]').length,
      text: document.getElementById('app').innerText,
      photo: !!(document.querySelector('#circuit-clients .c-ava img') || {}).naturalWidth
    };
  });
  assert.strictEqual(you.heading, 'You');
  assert.strictEqual(you.label, 'Maya');
  assert.strictEqual(you.aria, 'Maya Shah');
  assert.strictEqual(you.manual, false);
  assert.strictEqual(you.people, 1);
  assert.strictEqual(you.photo, true, 'You bubble shows the viewing client photo');
  assert.ok(you.text.indexOf('Ada') === -1 && you.text.indexOf('Ben') === -1 && you.text.indexOf('@') === -1);

  const plain = await browser.newPage();
  plain.on('pageerror', function (err) { errors.push('plain ' + err); });
  await plain.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await stubGuest(plain, false);
  await plain.goto(URL + '#/circuits/guest/view?placement=pg-sat&from=calendar', { waitUntil: 'domcontentloaded' });
  await plain.waitForSelector('#circuit-clients .c-ava');
  const plainYou = await faceState(plain, '#circuit-clients .c-person');
  assert.strictEqual(plainYou.photo, false);
  assert.strictEqual(plainYou.text, 'MS');
  assert.strictEqual(plainYou.html.indexOf('<img'), -1);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT FACES UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
