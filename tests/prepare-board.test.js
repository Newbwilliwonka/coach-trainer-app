// Prepare Class map: pan, zoom, delayed drag, edge pan, gap drop, 12-station tray.
// node tests/prepare-board.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ID = '11111111-1111-4111-8111-111111111111';
const NAMES = ['Squat', 'Lunge', 'Row', 'Press', 'Plank', 'Jump', 'Curl', 'Raise', 'Bridge', 'March', 'Twist', 'Hold'];
const CLIENTS = ['Mia Cole', 'Leo Park', 'Ava Chen', 'Noah Brooks', 'Ivy Shah', 'Owen Blake', 'Ruby Lane', 'Eli Ward', 'Nina Cho', 'Jude Hale', 'Cora Diaz', 'Finn Moss'];

function stations() {
  return NAMES.map(function (name, i) {
    var row = Math.floor(i / 3);
    var col = i % 3;
    if (row % 2 === 1) col = 2 - col;
    return {
      id: 'st_cell' + String(i + 1).padStart(2, '0') + 'ab',
      col: col,
      row: row,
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
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () { return Promise.resolve({ role: 'trainer', clients: [] }); };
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
  var names = CLIENTS.slice();
  page.on('dialog', function (dialog) { dialog.accept(names.shift() || 'Guest'); });
  await page.goto(URL + '#/circuits/' + ID + '/prepare', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () {
    return document.querySelectorAll('#circuit-board .wb-tile').length === 12;
  });
  for (var i = 0; i < CLIENTS.length; i++) {
    await page.click('[data-act=manual-open]');
    await page.waitForFunction(function (n) {
      return document.querySelectorAll('#circuit-prepare-clients [data-person]').length >= n;
    }, {}, i + 1);
  }
  await page.evaluate(function () {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { requestAnimationFrame(resolve); });
    });
  });

  const layout = await page.evaluate(function () {
    var board = document.getElementById('circuit-board');
    var box = board.getBoundingClientRect();
    var outside = 0;
    document.querySelectorAll('#circuit-board .wb-tile').forEach(function (tile) {
      var r = tile.getBoundingClientRect();
      if (r.top < box.top - 1 || r.bottom > box.bottom + 1) outside++;
    });
    var empty = 0;
    var rows = {};
    document.querySelectorAll('#circuit-board .wb-cell').forEach(function (cell) {
      rows[cell.getAttribute('data-row')] = 1;
      if (!cell.querySelector('.wb-tile')) empty++;
    });
    var grid = getComputedStyle(document.querySelector('#circuit-prepare .wb-grid'));
    var tray = document.getElementById('circuit-prepare-clients').getBoundingClientRect();
    var bench = document.querySelector('[data-bench]').getBoundingClientRect();
    var start = document.querySelector('[data-act=start-class]').getBoundingClientRect();
    var stage = board.querySelector('[data-board-stage]');
    function tileNamed(name) {
      var found = null;
      document.querySelectorAll('#circuit-board .wb-tile').forEach(function (tile) {
        var label = tile.querySelector('.circuit-name');
        if (label && label.textContent === name) found = tile;
      });
      return found;
    }
    var one = tileNamed('Squat');
    var hold = tileNamed('Hold');
    var scale = stage.getBoundingClientRect().width / stage.offsetWidth;
    var stageBox = stage.getBoundingClientRect();
    var oneBox = one.getBoundingClientRect();
    var holdBox = hold.getBoundingClientRect();
    var localLeft = (oneBox.left - stageBox.left) / scale;
    var localBottom = (oneBox.bottom - stageBox.top) / scale;
    var holdLeft = (holdBox.left - stageBox.left) / scale;
    var holdMid = (holdBox.top + holdBox.height / 2 - stageBox.top) / scale;
    var line = stage.querySelector('.flow-back-line');
    var pts = (line.getAttribute('points') || '').split(' ').filter(Boolean).map(function (pair) {
      var bits = pair.split(',');
      return [Number(bits[0]), Number(bits[1])];
    });
    var startsOnCard = Math.abs(pts[0][0] - holdLeft) < 2 && Math.abs(pts[0][1] - holdMid) < 2;
    var straight = pts.slice(1).every(function (p) { return Math.abs(p[0] - pts[1][0]) < 0.8; });
    var arrowOut = pts.slice(1).every(function (p) { return p[0] < localLeft - 4; });
    var tip = pts[pts.length - 1];
    var people = document.querySelectorAll('#circuit-prepare .circuit-people .c-person');
    var bands = {};
    Array.prototype.forEach.call(people, function (el) {
      bands[Math.round(el.getBoundingClientRect().top)] = (bands[Math.round(el.getBoundingClientRect().top)] || 0) + 1;
    });
    var counts = Object.keys(bands).map(function (key) { return bands[key]; });
    return {
      tiles: document.querySelectorAll('#circuit-board .wb-tile').length,
      cells: document.querySelectorAll('#circuit-board .wb-cell').length,
      empty: empty,
      rows: Object.keys(rows).length,
      outside: outside,
      colGap: grid.columnGap,
      rowGap: grid.rowGap,
      trayBottom: tray.bottom,
      benchTop: bench.top,
      startBottom: start.bottom,
      inner: window.innerHeight,
      arrowStart: startsOnCard,
      arrowStraight: straight,
      arrowOutside: arrowOut,
      arrowTip: Math.abs(tip[1] - localBottom) < 12,
      arrowCurl: tip[0] >= localLeft,
      numbers: document.querySelectorAll('#circuit-prepare .circuit-num').length,
      trayNames: document.querySelectorAll('#circuit-prepare .circuit-people .c-name').length,
      trayRows: counts.length,
      traySix: counts.every(function (n) { return n === 6; }),
      tileW: one.offsetWidth,
      tileH: one.offsetHeight,
      boardH: box.height,
      firstTop: oneBox.top,
      boardTop: box.top,
      scale: window.WBBoard.view(board).scale
    };
  });
  assert.strictEqual(layout.tiles, 12);
  assert.strictEqual(layout.cells, 12);
  assert.strictEqual(layout.empty, 0, 'extra empty grid row');
  assert.strictEqual(layout.rows, 4);
  assert.strictEqual(layout.outside, 0, 'a station is outside the fitted board');
  assert.strictEqual(layout.colGap, '28px');
  assert.strictEqual(layout.rowGap, '28px');
  assert.ok(layout.trayBottom <= layout.inner + 1, 'tray below the fold ' + layout.trayBottom);
  assert.ok(layout.benchTop < layout.inner, 'bench below the fold');
  assert.ok(layout.startBottom <= layout.inner + 1, 'start below the fold ' + layout.startBottom);
  assert.strictEqual(layout.arrowStart, true, 'return arrow does not start on the last card');
  assert.strictEqual(layout.arrowStraight, true, 'return arrow is not a straight vertical line');
  assert.strictEqual(layout.arrowOutside, true, 'return arrow is not on the outside left edge');
  assert.strictEqual(layout.arrowTip, true, 'return arrow does not end at the first station bottom');
  assert.strictEqual(layout.arrowCurl, false, 'return arrow curls into the station');
  assert.strictEqual(layout.numbers, 12);
  assert.strictEqual(layout.trayNames, 12);
  assert.strictEqual(layout.trayRows, 2);
  assert.strictEqual(layout.traySix, true);
  assert.ok(layout.tileW < 92 && layout.tileW > 60, 'card width ' + layout.tileW);
  assert.ok(layout.tileH < 108 && layout.tileH > 40, 'card height ' + layout.tileH);

  const aligned = await page.evaluate(function () {
    var board = document.getElementById('circuit-board');
    var stage = board.querySelector('[data-board-stage]');
    var box = board.getBoundingClientRect();
    window.WBBoard.zoomAt(board, 1.8, box.left + box.width / 2, box.top + 48);
    var scale = stage.getBoundingClientRect().width / stage.offsetWidth;
    function tileNamed(name) {
      var found = null;
      document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
        var label = el.querySelector('.circuit-name');
        if (label && label.textContent === name) found = el;
      });
      return found;
    }
    var squat = tileNamed('Squat');
    var lunge = tileNamed('Lunge');
    var stageBox = stage.getBoundingClientRect();
    var gapX = ((squat.getBoundingClientRect().right + lunge.getBoundingClientRect().left) / 2 - stageBox.left) / scale;
    var poly = stage.querySelector('.flow-gap').getAttribute('points').split(' ').map(function (pair) {
      return Number(pair.split(',')[0]);
    });
    var arrowX = poly.reduce(function (sum, x) { return sum + x; }, 0) / poly.length;
    var chip = document.querySelector('#circuit-prepare-clients [data-person]');
    window.WBBoard.fit(board);
    return {
      scale: scale,
      arrowX: arrowX,
      gapX: gapX,
      touch: getComputedStyle(chip).touchAction
    };
  });
  assert.ok(aligned.scale > 1.4, 'zoom scale ' + aligned.scale);
  assert.ok(Math.abs(aligned.arrowX - aligned.gapX) < 16, 'zoomed arrow ' + aligned.arrowX + ' vs gap ' + aligned.gapX);
  assert.strictEqual(aligned.touch, 'none');

  const capture = await page.evaluate(function () {
    var log = [];
    var orig = Element.prototype.setPointerCapture;
    Element.prototype.setPointerCapture = function (id) {
      log.push(id);
      return orig.apply(this, arguments);
    };
    var chip = document.querySelector('#circuit-prepare-clients [data-person]');
    var r = chip.getBoundingClientRect();
    var x = r.left + r.width / 2;
    var y = r.top + r.height / 2;
    function fire(type, dx) {
      var ev = new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 3, clientX: x + dx, clientY: y, button: 0
      });
      chip.dispatchEvent(ev);
      return ev.defaultPrevented;
    }
    var downBlocked = fire('pointerdown', 0);
    var smallBlocked = fire('pointermove', 4);
    var early = { downBlocked: downBlocked, smallBlocked: smallBlocked, captures: log.length, ghost: !!document.querySelector('.wb-ghost') };
    var bigBlocked = fire('pointermove', 20);
    var late = { bigBlocked: bigBlocked, captures: log.length, ghost: !!document.querySelector('.wb-ghost') };
    fire('pointerup', 20);
    Element.prototype.setPointerCapture = orig;
    return { early: early, late: late, ghostAfter: !!document.querySelector('.wb-ghost') };
  });
  assert.strictEqual(capture.early.downBlocked, false);
  assert.strictEqual(capture.early.smallBlocked, false);
  assert.strictEqual(capture.early.captures, 0);
  assert.strictEqual(capture.early.ghost, false);
  assert.strictEqual(capture.late.bigBlocked, true);
  assert.ok(capture.late.captures >= 1);
  assert.strictEqual(capture.late.ghost, true);
  assert.strictEqual(capture.ghostAfter, false);

  const panZoom = await page.evaluate(function () {
    var board = document.getElementById('circuit-board');
    var view = window.WBBoard.view(board);
    var box = board.getBoundingClientRect();
    var cx = box.left + box.width / 2;
    var cy = box.top + box.height / 2;
    function fire(type, px, py, id) {
      board.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: id, clientX: px, clientY: py, button: 0
      }));
    }
    var fitted = view.scale;
    fire('pointerdown', cx - 24, cy, 21);
    fire('pointerdown', cx + 24, cy, 22);
    fire('pointermove', cx - 70, cy, 21);
    fire('pointermove', cx + 70, cy, 22);
    var pinched = view.scale;
    fire('pointerup', cx - 70, cy, 21);
    fire('pointerup', cx + 70, cy, 22);
    window.WBBoard.zoomAt(board, Math.max(pinched, fitted * 1.8), cx, cy);
    var zoomed = { x: view.x, y: view.y, scale: view.scale };
    fire('pointerdown', cx, cy, 11);
    fire('pointermove', cx + 48, cy + 20, 11);
    var panned = { x: view.x, y: view.y, scale: view.scale };
    fire('pointerup', cx + 48, cy + 20, 11);
    window.WBBoard.fit(board);
    return { fitted: fitted, pinched: pinched, zoomed: zoomed, panned: panned };
  });
  assert.ok(panZoom.pinched > panZoom.fitted + 0.05, 'pinch did not zoom ' + JSON.stringify(panZoom));
  assert.ok(Math.abs(panZoom.panned.x - panZoom.zoomed.x) > 8 || Math.abs(panZoom.panned.y - panZoom.zoomed.y) > 8, 'empty board did not pan ' + JSON.stringify(panZoom));
  assert.strictEqual(panZoom.panned.scale, panZoom.zoomed.scale);

  const toFirst = await page.evaluate(function () {
    var chip = document.querySelector('#circuit-prepare-clients [aria-label="Mia Cole"]');
    var tile = null;
    document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
      var label = el.querySelector('.circuit-name');
      if (label && label.textContent === 'Squat') tile = el;
    });
    var a = chip.getBoundingClientRect();
    var b = tile.getBoundingClientRect();
    return {
      key: chip.getAttribute('data-person'),
      x1: a.left + a.width / 2,
      y1: a.top + a.height / 2,
      x2: b.left + b.width / 2,
      y2: b.top + b.height / 2
    };
  });
  await page.mouse.move(toFirst.x1, toFirst.y1);
  await page.mouse.down();
  await page.mouse.move(toFirst.x2, toFirst.y2, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(function (key) {
    var tile = null;
    document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
      var label = el.querySelector('.circuit-name');
      if (label && label.textContent === 'Squat') tile = el;
    });
    return tile && tile.querySelector('[data-person="' + key + '"]');
  }, {}, toFirst.key);
  const seated = await page.evaluate(function () {
    function tileNamed(name) {
      var found = null;
      document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
        var label = el.querySelector('.circuit-name');
        if (label && label.textContent === name) found = el;
      });
      return found;
    }
    var placed = tileNamed('Squat');
    var empty = tileNamed('Lunge');
    var chip = placed.querySelector('[data-person]');
    var exercise = placed.querySelector('.circuit-name');
    var circle = chip.querySelector('.c-ava');
    var cr = circle.getBoundingClientRect();
    var er = exercise.getBoundingClientRect();
    var tr = placed.getBoundingClientRect();
    return {
      initialsOnly: !chip.querySelector('.c-name') && !!circle,
      exercise: exercise.textContent,
      nameClear: er.bottom <= cr.top + 1 && er.height > 8,
      inside: cr.left >= tr.left - 1 && cr.right <= tr.right + 1 && cr.bottom <= tr.bottom + 1,
      emptyPlain: !empty.querySelector('[data-person]'),
      numbers: document.querySelectorAll('#circuit-prepare .circuit-num').length
    };
  });
  assert.strictEqual(seated.initialsOnly, true);
  assert.strictEqual(seated.exercise, 'Squat');
  assert.strictEqual(seated.nameClear, true);
  assert.strictEqual(seated.inside, true);
  assert.strictEqual(seated.emptyPlain, true);
  assert.strictEqual(seated.numbers, 12);

  names.push('Bartholomew Wellington');
  await page.click('[data-act=manual-open]');
  await page.waitForSelector('#circuit-prepare-clients [aria-label="Bartholomew Wellington"]');
  assert.strictEqual(await page.$eval('#circuit-prepare-clients [aria-label="Bartholomew Wellington"] .c-name', function (el) { return el.textContent; }), 'Bartholomew');
  const longDrag = await page.evaluate(function () {
    var chip = document.querySelector('#circuit-prepare-clients [aria-label="Bartholomew Wellington"]');
    var tile = null;
    document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
      var label = el.querySelector('.circuit-name');
      if (label && label.textContent === 'Row' && !el.querySelector('[data-person]')) tile = el;
    });
    var a = chip.getBoundingClientRect();
    var b = tile.getBoundingClientRect();
    return {
      x1: a.left + a.width / 2,
      y1: a.top + a.height / 2,
      x2: b.left + b.width / 2,
      y2: b.top + b.height / 2
    };
  });
  await page.mouse.move(longDrag.x1, longDrag.y1);
  await page.mouse.down();
  await page.mouse.move(longDrag.x2, longDrag.y2, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(function () {
    return !!document.querySelector('#circuit-board [aria-label="Bartholomew Wellington"]');
  });
  const longName = await page.evaluate(function () {
    var tile = document.querySelector('#circuit-board [aria-label="Bartholomew Wellington"]').closest('.wb-tile');
    var circle = tile.querySelector('.c-ava');
    var exercise = tile.querySelector('.circuit-name');
    var cr = circle.getBoundingClientRect();
    var tr = tile.getBoundingClientRect();
    var er = exercise.getBoundingClientRect();
    return {
      initialsOnly: !tile.querySelector('.c-name') && !!circle,
      inside: cr.left >= tr.left - 1 && cr.right <= tr.right + 1 && cr.top >= tr.top - 1 && cr.bottom <= tr.bottom + 1,
      exercise: exercise.textContent,
      exerciseClear: er.height > 8 && er.bottom <= cr.top + 1
    };
  });
  assert.strictEqual(longName.initialsOnly, true);
  assert.strictEqual(longName.inside, true, JSON.stringify(longName));
  assert.strictEqual(longName.exercise, 'Row');
  assert.strictEqual(longName.exerciseClear, true);

  const gap = await page.evaluate(function () {
    var chip = document.querySelector('#circuit-prepare-clients [aria-label="Leo Park"]');
    var first = null;
    document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
      var label = el.querySelector('.circuit-name');
      if (label && label.textContent === 'Squat') first = el;
    });
    var a = chip.getBoundingClientRect();
    var b = first.getBoundingClientRect();
    return {
      key: chip.getAttribute('data-person'),
      station: first.getAttribute('data-station'),
      x1: a.left + a.width / 2,
      y1: a.top + a.height / 2,
      x2: b.right + 8,
      y2: b.top + b.height / 2
    };
  });
  await page.mouse.move(gap.x1, gap.y1);
  await page.mouse.down();
  await page.mouse.move(gap.x2, gap.y2, { steps: 12 });
  await page.mouse.up();
  await page.waitForFunction(function (key, station) {
    var tile = document.querySelector('#circuit-board .wb-tile[data-station="' + station + '"]');
    return tile && tile.querySelector('[data-person="' + key + '"]');
  }, {}, gap.key, gap.station);

  const paceResult = await page.evaluate(function () {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () { requestAnimationFrame(function () {
      var board = document.getElementById('circuit-board');
      var box = board.getBoundingClientRect();
      var right = null;
      document.querySelectorAll('#circuit-board .wb-tile').forEach(function (el) {
        var label = el.querySelector('.circuit-name');
        if (label && label.textContent === 'Row') right = el;
      });
      var focus = right.getBoundingClientRect();
      window.WBBoard.zoomAt(board, 2.2, focus.left + focus.width / 2, focus.top + focus.height / 2);
      box = board.getBoundingClientRect();
      var chip = document.querySelector('#circuit-prepare-clients [data-person]');
      var from = chip.getBoundingClientRect();
      var x = from.left + from.width / 2;
      var y = from.top + from.height / 2;
      var edgeX = box.left + 8;
      function fire(type, px, py) {
        chip.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 9, clientX: px, clientY: py, button: 0
        }));
      }
      fire('pointerdown', x, y);
      fire('pointermove', edgeX, box.top + box.height / 2);
      var view = window.WBBoard.view(board);
      var samples = [];
      var started = performance.now();
      function sample() {
        samples.push({ t: performance.now() - started, x: view.x });
        if (samples.length < 3) setTimeout(sample, 350);
        else {
          fire('pointerup', edgeX, box.top + box.height / 2);
          resolve(samples);
        }
      }
      setTimeout(sample, 350);
      }); });
    });
  });
  var pace = paceResult;
  var rates = [];
  for (var s = 1; s < pace.length; s++) {
    var dt = (pace[s].t - pace[s - 1].t) / 1000;
    rates.push((pace[s].x - pace[s - 1].x) / dt);
  }
  rates.forEach(function (rate) {
    assert.ok(rate > 60 && rate < 200, 'edge pace ' + rate + ' from ' + JSON.stringify(pace));
  });
  assert.ok(Math.abs(rates[0] - rates[1]) < 40, 'pace was not steady ' + rates.join(','));

  assert.deepStrictEqual(errors, []);
  console.log('PREPARE BOARD OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
