// Run page holds what Prepare Class used to do. The fixed board does not pan.
// node tests/prepare-board.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ID = '11111111-1111-4111-8111-111111111111';

function stations() {
  return ['Squat', 'Lunge', 'Row', 'Press'].map(function (name, i) {
    return {
      id: 'st_cell' + String(i + 1).padStart(2, '0') + 'ab',
      col: i % 3,
      row: Math.floor(i / 3),
      exercise: { source: 'manual', name: name }
    };
  });
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  var manualN = 0;
  page.on('dialog', function (dialog) {
    manualN += 1;
    dialog.accept(manualN === 1 ? 'Walk-in' : ('Walker ' + manualN));
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const circuit = {
    id: ID,
    name: 'Saturday class',
    data: {
      stations: stations(),
      order: stations().map(function (s) { return s.id; }),
      clock: { workSec: 45, moveSec: 15, rounds: 3 }
    }
  };
  await page.evaluateOnNewDocument(function (circuit) {
    var current;
    function patch(api) {
      if (!api || api.__prepStub) return api;
      api.__prepStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'coach@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          email: 'coach@example.com',
          membership: 'master_trainer',
          intended_plan: 'master_trainer',
          access_approved: true,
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
          clients: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Ada Client' }]
        });
      };
      api.circuits = function () { return Promise.resolve([JSON.parse(JSON.stringify(circuit))]); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, circuit);

  await page.goto(URL + '#/circuits/' + ID + '/prepare?from=calendar', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () {
    return /\/run\?from=calendar$/.test(location.hash) && document.querySelectorAll('#circuit-board .wb-tile').length === 4;
  });
  assert.strictEqual(await page.$('[data-bench]'), null);
  assert.strictEqual(await page.$('.circuit-toolbar'), null);
  assert.strictEqual(await page.$eval('#circuit-hint', function (el) { return el.textContent; }), 'Drag your clients to their station.');
  assert.strictEqual(await page.$eval('[data-act=pause]', function (el) { return el.disabled; }), true);
  const before = await page.$eval('#c-time', function (el) { return el.textContent; });
  assert.strictEqual(before, '0:45');

  await page.click('[data-act=manual-open]');
  await page.waitForSelector('#circuit-clients [aria-label="Walk-in"]');
  const dragged = await page.evaluate(function () {
    var chip = document.querySelector('#circuit-clients [aria-label="Ada Client"]');
    var tile = document.querySelector('#circuit-board .wb-tile');
    var from = chip.getBoundingClientRect();
    var to = tile.getBoundingClientRect();
    return {
      key: chip.getAttribute('data-person'),
      x1: from.left + from.width / 2,
      y1: from.top + from.height / 2,
      x2: to.left + to.width / 2,
      y2: to.top + to.height / 2
    };
  });
  await page.mouse.move(dragged.x1, dragged.y1);
  await page.mouse.down();
  await page.mouse.move(dragged.x1 + 20, dragged.y1, { steps: 3 });
  const ghost = await page.evaluate(function (x, y) {
    var el = document.querySelector('.wb-face-ghost');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, x: x, y: y, w: r.width };
  }, dragged.x1 + 20, dragged.y1);
  assert.ok(ghost, 'face ghost');
  assert.ok(Math.abs(ghost.cx - ghost.x) < 4 && Math.abs(ghost.cy - ghost.y) < 4, JSON.stringify(ghost));
  assert.ok(Math.abs(ghost.w - 34) < 2, JSON.stringify(ghost));
  await page.mouse.move(dragged.x2, dragged.y2, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(function (key) {
    return !!document.querySelector('#circuit-board [data-person="' + key + '"]');
  }, {}, dragged.key);
  await new Promise(function (r) { setTimeout(r, 800); });
  for (var extra = 0; extra < 2; extra++) {
    await page.click('[data-act=manual-open]');
    await page.waitForFunction(function (n) {
      return document.querySelectorAll('#circuit-clients [data-person]').length + document.querySelectorAll('#circuit-board [data-person]').length >= n;
    }, {}, extra + 3);
    const again = await page.evaluate(function () {
      var chips = document.querySelectorAll('#circuit-clients [data-person]');
      var chip = chips[chips.length - 1];
      var tile = document.querySelector('#circuit-board .wb-tile');
      var from = chip.getBoundingClientRect();
      var to = tile.getBoundingClientRect();
      return {
        x1: from.left + from.width / 2,
        y1: from.top + from.height / 2,
        x2: to.left + to.width / 2,
        y2: to.top + to.height / 2
      };
    });
    await page.mouse.move(again.x1, again.y1);
    await page.mouse.down();
    await page.mouse.move(again.x2, again.y2, { steps: 6 });
    await page.mouse.up();
    await new Promise(function (r) { setTimeout(r, 800); });
  }
  await page.waitForSelector('.c-plus');
  assert.strictEqual(await page.$eval('.c-plus', function (el) { return el.textContent; }), '+1');
  await page.click('.c-plus');
  await page.waitForSelector('#circuit-plus');
  assert.strictEqual(await page.$$eval('#circuit-plus .circuit-plus-row', function (nodes) { return nodes.length; }), 3);
  await page.click('#circuit-hint');
  await page.waitForFunction(function () { return !document.getElementById('circuit-plus'); });

  await page.click('[data-act=start]');
  await page.waitForSelector('[data-bench]');
  await page.waitForFunction(function () {
    var pause = document.querySelector('[data-act=pause]');
    return pause && !pause.disabled && document.getElementById('c-time').textContent === '0:45' && !document.getElementById('c-bar');
  });
  await page.click('[data-act=pause]');
  await page.waitForSelector('#c-bar');
  await page.waitForFunction(function () {
    var text = document.getElementById('c-time').textContent;
    return text === '0:05' || text === '0:04' || text === '0:03' || text === '0:02' || text === '0:01';
  });

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('PREPARE BOARD OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
