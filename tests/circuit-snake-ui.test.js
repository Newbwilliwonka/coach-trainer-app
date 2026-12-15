// A custom rotation order stays in the cells the trainer placed. Save does not
// slide the cards into a snake, and the live grid draws those same cells.
// node tests/circuit-snake-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const SHOT = '/opt/cursor/artifacts/circuit-snake-live.jpg';

const JO = '66666666-6666-4666-8666-666666666666';
const SOL = '77777777-7777-4777-8777-777777777777';
const CHR = '88888888-8888-4888-8888-888888888888';
const DAV = '99999999-9999-4999-8999-999999999999';
const NAMES = ['Squat', 'Lunge', 'Row', 'Press', 'Plank', 'Jacks'];
const CLIENTS = [
  { id: JO, name: 'Jo Park' },
  { id: SOL, name: 'Solange Martin' },
  { id: CHR, name: 'Christoph Frei' },
  { id: DAV, name: 'David Nguyen' }
];

function cellOf(list, id) {
  var found = null;
  list.forEach(function (s) { if (s && s.id === id) found = s; });
  return found.col + ',' + found.row;
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(function (clients) {
    var current;
    var rows = [];
    function patch(api) {
      if (!api || api.__snakeStub) return api;
      api.__snakeStub = true;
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
          display_name: 'Coach Lee'
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () { return Promise.resolve({ role: 'trainer', clients: clients }); };
      api.circuits = function () { return Promise.resolve(rows.map(function (row) { return JSON.parse(JSON.stringify(row)); })); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.saveCircuit = function (row) {
        var saved = {
          id: row.id || '11111111-1111-4111-8111-111111111111',
          name: row.name,
          data: JSON.parse(JSON.stringify(row.data)),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        var at = -1;
        rows.forEach(function (item, i) { if (item.id === saved.id) at = i; });
        if (at >= 0) rows[at] = saved;
        else rows.unshift(saved);
        window.__circuits = rows;
        return Promise.resolve(saved);
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, CLIENTS);

  await page.goto(URL + '#/circuits/new', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-name');
  await page.click('#circuit-name');
  await page.waitForSelector('#circuit-name-input');
  await page.evaluate(function () {
    var el = document.getElementById('circuit-name-input');
    el.focus();
    el.value = 'Group class';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.keyboard.press('Enter');
  await page.waitForSelector('button#circuit-name');

  for (var i = 0; i < NAMES.length; i++) {
    await page.click('[data-act=add]');
    await page.waitForSelector('#circuit-ex-name');
    await page.type('#circuit-ex-name', NAMES[i]);
    await page.click('[data-act=manual-exercise]');
    await page.waitForFunction(function (name) {
      return Array.prototype.some.call(document.querySelectorAll('.circuit-name'), function (el) { return el.textContent === name; });
    }, {}, NAMES[i]);
  }

  // Tap top-middle, top-left, bottom-right, top-right, bottom-middle, bottom-left.
  var custom = ['Lunge', 'Squat', 'Press', 'Row', 'Plank', 'Jacks'];
  for (var t = 0; t < custom.length; t++) {
    await page.evaluate(function (label) {
      var tile = null;
      Array.prototype.forEach.call(document.querySelectorAll('.wb-tile'), function (el) {
        var name = el.querySelector('.circuit-name');
        if (name && name.textContent === label) tile = el;
      });
      var nameEl = tile.querySelector('.circuit-name');
      var rect = nameEl.getBoundingClientRect();
      var x = rect.left + Math.min(12, rect.width / 2);
      var y = rect.top + Math.min(8, rect.height / 2);
      tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
      tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
    }, custom[t]);
    await page.waitForFunction(function (n) {
      return document.querySelectorAll('.circuit-num:not(.is-open)').length === n;
    }, {}, t + 1);
  }
  var whileTapping = await page.evaluate(function () {
    var out = {};
    Array.prototype.forEach.call(document.querySelectorAll('.wb-tile'), function (tile) {
      var cell = tile.closest('.wb-cell');
      out[tile.querySelector('.circuit-name').textContent] = cell.getAttribute('data-col') + ',' + cell.getAttribute('data-row');
    });
    return out;
  });
  assert.deepStrictEqual(whileTapping, {
    Squat: '0,0', Lunge: '1,0', Row: '2,0', Press: '2,1', Plank: '1,1', Jacks: '0,1'
  });

  await page.click('[data-act=save]');
  await page.waitForSelector('#circuit-new');
  var saved = await page.evaluate(function () { return window.__circuits[0]; });
  var byName = {};
  saved.data.stations.forEach(function (s) { byName[s.exercise.name] = s; });
  assert.strictEqual(cellOf(saved.data.stations, byName.Squat.id), '0,0');
  assert.strictEqual(cellOf(saved.data.stations, byName.Lunge.id), '1,0');
  assert.strictEqual(cellOf(saved.data.stations, byName.Row.id), '2,0');
  assert.strictEqual(cellOf(saved.data.stations, byName.Press.id), '2,1');
  assert.strictEqual(cellOf(saved.data.stations, byName.Plank.id), '1,1');
  assert.strictEqual(cellOf(saved.data.stations, byName.Jacks.id), '0,1');

  await page.click('[data-act=run]');
  await page.waitForSelector('#circuit-prepare');
  await page.waitForFunction(function () { return document.querySelectorAll('#circuit-board .wb-tile').length === 6; });
  var seats = [
    ['Jo Park', 'Lunge'],
    ['Solange Martin', 'Squat'],
    ['Christoph Frei', 'Press'],
    ['David Nguyen', 'Row']
  ];
  for (var c = 0; c < seats.length; c++) {
    await page.evaluate(function (person, station) {
      var chip = document.querySelector('#circuit-prepare-clients [aria-label="' + person + '"]');
      var tile = null;
      Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .wb-tile'), function (el) {
        var name = el.querySelector('.circuit-name');
        if (name && name.textContent === station) tile = el;
      });
      var from = chip.getBoundingClientRect();
      var to = tile.getBoundingClientRect();
      var x1 = from.left + from.width / 2;
      var y1 = from.top + from.height / 2;
      var x2 = to.left + to.width / 2;
      var y2 = to.top + to.height / 2;
      function fire(type, x, y) {
        chip.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 7, clientX: x, clientY: y, button: 0
        }));
      }
      fire('pointerdown', x1, y1);
      document.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, cancelable: true, pointerId: 7, clientX: x1 + 24, clientY: y1, button: 0
      }));
      document.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true, cancelable: true, pointerId: 7, clientX: x2, clientY: y2, button: 0
      }));
      document.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true, cancelable: true, pointerId: 7, clientX: x2, clientY: y2, button: 0
      }));
    }, seats[c][0], seats[c][1]);
    await page.waitForFunction(function (person, station) {
      var tile = null;
      Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .wb-tile'), function (el) {
        var name = el.querySelector('.circuit-name');
        if (name && name.textContent === station) tile = el;
      });
      return tile && tile.querySelector('[aria-label="' + person + '"]');
    }, {}, seats[c][0], seats[c][1]);
  }
  await page.click('[data-act=start-class]');
  await page.waitForSelector('#circuit-live #c-time');
  await page.waitForFunction(function () {
    return document.querySelectorAll('#circuit-live #circuit-board .wb-tile').length === 6
      && document.querySelectorAll('#circuit-board .circuit-arrows polygon, #circuit-board .circuit-arrows polyline').length > 0;
  });
  await page.click('[data-act=pause]');

  var live = await page.evaluate(function () {
    var spots = {};
    var nums = {};
    Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .wb-tile'), function (tile) {
      var cell = tile.closest('.wb-cell');
      var key = cell.getAttribute('data-col') + ',' + cell.getAttribute('data-row');
      spots[key] = tile.querySelector('.circuit-name').textContent;
      nums[key] = tile.querySelector('.circuit-num').textContent;
    });
    var inside = 0;
    function hit(x, y, rect) {
      return x > rect.left + 1 && x < rect.right - 1 && y > rect.top + 1 && y < rect.bottom - 1;
    }
    var tiles = Array.prototype.map.call(document.querySelectorAll('#circuit-board .wb-tile'), function (el) {
      return el.getBoundingClientRect();
    });
    var svg = document.querySelector('#circuit-board .circuit-arrows').getBoundingClientRect();
    Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .flow-gap, #circuit-board .flow-back'), function (poly) {
      var pts = poly.getAttribute('points').trim().split(/\s+/).map(function (pair) {
        var xy = pair.split(',');
        return { x: svg.left + Number(xy[0]), y: svg.top + Number(xy[1]) };
      });
      var cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
      var cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
      tiles.forEach(function (rect) { if (hit(cx, cy, rect)) inside++; });
    });
    var people = {};
    Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .wb-tile'), function (tile) {
      var name = tile.querySelector('.circuit-name').textContent;
      people[name] = Array.prototype.map.call(tile.querySelectorAll('[aria-label]'), function (el) {
        return el.getAttribute('aria-label');
      });
    });
    return { spots: spots, nums: nums, inside: inside, people: people, list: !!document.querySelector('#circuit-loop') };
  });
  assert.deepStrictEqual(live.spots, {
    '0,0': 'Squat', '1,0': 'Lunge', '2,0': 'Row',
    '0,1': 'Jacks', '1,1': 'Plank', '2,1': 'Press'
  });
  assert.deepStrictEqual(live.nums, {
    '0,0': '2', '1,0': '1', '2,0': '4',
    '0,1': '6', '1,1': '5', '2,1': '3'
  });
  assert.strictEqual(live.inside, 0);
  assert.deepStrictEqual(live.people.Lunge, ['Jo Park']);
  assert.deepStrictEqual(live.people.Squat, ['Solange Martin']);
  assert.deepStrictEqual(live.people.Press, ['Christoph Frei']);
  assert.deepStrictEqual(live.people.Row, ['David Nguyen']);
  assert.ok(await page.$('.circuit-bench'));
  await page.click('[data-act=view][data-view=list]');
  await page.waitForSelector('#circuit-loop');
  var listed = await page.$$eval('#circuit-loop .circuit-name', function (nodes) {
    return nodes.map(function (el) { return el.textContent; });
  });
  assert.deepStrictEqual(listed, ['Lunge', 'Squat', 'Press', 'Row', 'Plank', 'Jacks']);
  await page.click('[data-act=view][data-view=grid]');
  await page.waitForFunction(function () {
    return document.querySelectorAll('#circuit-board .wb-tile').length === 6;
  });
  await page.evaluate(function () {
    var toast = document.getElementById('toast');
    if (!toast) return;
    toast.classList.remove('show');
    toast.style.transition = 'none';
    toast.style.opacity = '0';
    toast.textContent = '';
  });
  fs.mkdirSync(path.dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT, type: 'jpeg', quality: 85 });

  await page.evaluate(function () { location.hash = '#/circuits/11111111-1111-4111-8111-111111111111'; });
  await page.waitForSelector('#circuit-clear');
  await page.waitForFunction(function () {
    return document.querySelectorAll('.circuit-num').length === 6;
  });
  var opened = await page.evaluate(function () {
    var out = {};
    Array.prototype.forEach.call(document.querySelectorAll('.wb-tile'), function (tile) {
      var cell = tile.closest('.wb-cell');
      out[tile.querySelector('.circuit-name').textContent] = cell.getAttribute('data-col') + ',' + cell.getAttribute('data-row');
    });
    return out;
  });
  assert.deepStrictEqual(opened, {
    Squat: '0,0', Lunge: '1,0', Row: '2,0', Press: '2,1', Plank: '1,1', Jacks: '0,1'
  });

  await page.click('[data-act=clear]');
  await page.waitForFunction(function () { return document.querySelectorAll('.circuit-num.is-open').length === 6; });
  var fresh = ['Squat', 'Lunge', 'Row', 'Press', 'Plank', 'Jacks'];
  for (var n = 0; n < fresh.length; n++) {
    await page.evaluate(function (label) {
      var tile = null;
      Array.prototype.forEach.call(document.querySelectorAll('.wb-tile'), function (el) {
        var name = el.querySelector('.circuit-name');
        if (name && name.textContent === label) tile = el;
      });
      var nameEl = tile.querySelector('.circuit-name');
      var rect = nameEl.getBoundingClientRect();
      var x = rect.left + Math.min(12, rect.width / 2);
      var y = rect.top + Math.min(8, rect.height / 2);
      tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 4, button: 0 }));
      tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerId: 4, button: 0 }));
    }, fresh[n]);
    await page.waitForFunction(function (count) {
      return document.querySelectorAll('.circuit-num:not(.is-open)').length === count;
    }, {}, n + 1);
  }
  var held = await page.evaluate(function () {
    var out = {};
    Array.prototype.forEach.call(document.querySelectorAll('.wb-tile'), function (tile) {
      var cell = tile.closest('.wb-cell');
      out[tile.querySelector('.circuit-name').textContent] = cell.getAttribute('data-col') + ',' + cell.getAttribute('data-row');
    });
    return out;
  });
  assert.deepStrictEqual(held, opened);

  await page.click('[data-act=save]');
  await page.waitForSelector('#circuit-new');
  var again = await page.evaluate(function () { return window.__circuits[0]; });
  var againBy = {};
  again.data.stations.forEach(function (s) { againBy[s.exercise.name] = s; });
  assert.strictEqual(cellOf(again.data.stations, againBy.Squat.id), '0,0');
  assert.strictEqual(cellOf(again.data.stations, againBy.Lunge.id), '1,0');
  assert.strictEqual(cellOf(again.data.stations, againBy.Row.id), '2,0');
  assert.strictEqual(cellOf(again.data.stations, againBy.Press.id), '2,1');
  assert.strictEqual(cellOf(again.data.stations, againBy.Plank.id), '1,1');
  assert.strictEqual(cellOf(again.data.stations, againBy.Jacks.id), '0,1');

  // An older circuit keeps the cells it was saved with. Opening it does not slide them into a snake.
  await page.evaluate(function () {
    var row = window.__circuits[0];
    var stations = row.data.stations;
    var squat = stations.filter(function (s) { return s.exercise.name === 'Squat'; })[0];
    var lunge = stations.filter(function (s) { return s.exercise.name === 'Lunge'; })[0];
    squat.col = 1; squat.row = 0;
    lunge.col = 0; lunge.row = 0;
    row.data.order = stations.map(function (s) { return s.id; });
    localStorage.setItem('wb.circuit.class', JSON.stringify({
      circuitId: row.id,
      clients: [
        { source: 'linked', id: '66666666-6666-4666-8666-666666666666', name: 'Jo Park' },
        { source: 'linked', id: '77777777-7777-4777-8777-777777777777', name: 'Solange Martin' }
      ],
      assigned: {
        'l:66666666-6666-4666-8666-666666666666': { stationId: squat.id },
        'l:77777777-7777-4777-8777-777777777777': { stationId: lunge.id }
      }
    }));
    location.hash = '#/circuits/' + row.id + '/run';
  });
  await page.waitForFunction(function () {
    var tiles = document.querySelectorAll('#circuit-live #circuit-board .wb-tile');
    if (tiles.length !== 6) return false;
    var first = null;
    var second = null;
    Array.prototype.forEach.call(tiles, function (tile) {
      var cell = tile.closest('.wb-cell');
      if (cell.getAttribute('data-col') === '0' && cell.getAttribute('data-row') === '0') first = tile;
      if (cell.getAttribute('data-col') === '1' && cell.getAttribute('data-row') === '0') second = tile;
    });
    return first && first.querySelector('.circuit-name').textContent === 'Lunge'
      && second && second.querySelector('.circuit-name').textContent === 'Squat'
      && second.querySelector('.circuit-num').textContent === '1';
  });

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT SNAKE UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
