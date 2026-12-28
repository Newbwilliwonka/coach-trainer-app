// Event icon box, picker, runner-line hurdle placement, and save payload.
// node tests/speed-skills-hurdle-event-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const DRILL_ID = 'e3e3e3e3-3333-4333-8333-333333333333';

function profile() {
  return {
    id: 'allow-test',
    email: 'kinisiathletics@gmail.com',
    membership: 'master_trainer',
    intended_plan: 'master_trainer',
    display_name: 'Coach Lee',
    access_approved: true
  };
}

function drillRow() {
  return {
    id: DRILL_ID,
    name: '5-10-5 Pro Agility',
    unit: 'imperial',
    sort_order: 1,
    data: {
      start: 'right',
      word: 'lap',
      // Legs are at least 5 m so hurdles are allowed (5 yd is only about 4.6 m).
      cones: [{ n: 1, x: 30, y: 27.5 }, { n: 2, x: 42, y: 27.5 }, { n: 3, x: 18, y: 27.5 }],
      segments: [
        { from: 1, to: 2, distance: 12, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 24, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
        { from: 3, to: 1, distance: 12, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
      ]
    },
    created_at: '2026-12-27T00:00:00Z',
    updated_at: '2026-12-27T00:00:00Z'
  };
}

async function openSetup(browser, hash, row) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, { profile: profile(), session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } } });
  if (row) {
    await page.evaluateOnNewDocument(function (saved) {
      var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
      if (!desc || !desc.set) return;
      var prev = desc.set;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: desc.get,
        set: function (value) {
          prev.call(window, value);
          if (!value) return;
          value.drills = function () { return Promise.resolve([JSON.parse(JSON.stringify(saved))]); };
          value.saveDrill = function (payload) {
            window.__drillSaves = window.__drillSaves || [];
            window.__drillSaves.push(JSON.parse(JSON.stringify(payload)));
            return Promise.resolve(Object.assign({ id: saved.id }, payload));
          };
        }
      });
    }, row);
  }
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + (hash || '#/drills/new'));
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  return page;
}


// Round 6: a save that finishes after setup was left must not clear the note
// of a newer drill's save.
async function staleSaveCheck(browser, staleOutcome) {
  const ID_A = 'a1a1a1a1-1111-4111-8111-111111111111';
  const ID_B = 'b2b2b2b2-2222-4222-8222-222222222222';
  function oneLeg(id, name) {
    return {
      id: id, name: name, unit: 'imperial', sort_order: 1,
      data: {
        start: 'right', word: 'lap',
        cones: [{ n: 1, x: 15, y: 27.5 }, { n: 2, x: 35, y: 27.5 }],
        segments: [{ from: 1, to: 2, distance: 20, distanceUnit: 'yd', event: 'Hurdle', move: 'sprint', turn: 'auto', eventIcon: 'hurdle', eventSpots: [0.15, 0.5] }]
      },
      created_at: '2026-12-27T00:00:00Z', updated_at: '2026-12-27T00:00:00Z'
    };
  }
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 820, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, { profile: profile(), session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } } });
  await page.evaluateOnNewDocument(function (rows) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true, get: desc.get,
      set: function (value) {
        prev.call(window, value);
        if (!value) return;
        value.drills = function () { return Promise.resolve(JSON.parse(JSON.stringify(rows))); };
        value.saveDrill = function (payload) {
          window.__pendingSaves = window.__pendingSaves || [];
          return new Promise(function (resolve, reject) {
            window.__pendingSaves.push({ id: payload.id, resolve: resolve, reject: reject, payload: JSON.parse(JSON.stringify(payload)) });
          });
        };
      }
    });
  }, [oneLeg(ID_A, 'Drill A'), oneLeg(ID_B, 'Drill B')]);
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function typeDistance(value) {
    await page.$eval('#drill-dist-0', (el) => el.scrollIntoView({ block: 'center' }));
    await page.focus('#drill-dist-0');
    await page.$eval('#drill-dist-0', (el) => el.select());
    await page.keyboard.press('Backspace');
    await page.type('#drill-dist-0', value);
  }
  function note() {
    return page.evaluate(function () {
      var el = document.getElementById('drill-hurdle-note');
      return el ? { text: el.textContent, hidden: el.hidden } : null;
    });
  }
  await page.goto(URL + '#/drills/' + ID_A + '/setup');
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  await sleep(300);
  await typeDistance('10');
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__pendingSaves && window.__pendingSaves.length === 1; });

  // Leave drill A while its save is still pending, and open drill B.
  await page.evaluate(function (id) { location.hash = '#/drills/' + id + '/setup'; }, ID_B);
  await page.waitForFunction(function (id) { var el = document.getElementById('drill-setup'); return el && el.getAttribute('data-drill-id') === id && document.getElementById('drill-canvas'); }, {}, ID_B);
  await sleep(300);
  await typeDistance('10');
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__pendingSaves && window.__pendingSaves.length === 2; });

  // Drill A's stale save finishes now, while drill B's save is still pending.
  await page.evaluate(function (outcome, id) {
    var stale = window.__pendingSaves[0];
    if (outcome === 'reject') stale.reject(new Error('Stale save failed.'));
    else stale.resolve(Object.assign({ id: id }, stale.payload));
  }, staleOutcome, ID_A);
  await sleep(300);

  // Drill B's save succeeds and reopens drill B.
  await page.evaluate(function (id) {
    var b = window.__pendingSaves[1];
    b.resolve(Object.assign({ id: id }, b.payload));
  }, ID_B);
  await sleep(900);
  const result = await page.evaluate(function () {
    var el = document.getElementById('drill-setup');
    var seg = WBDrills.snapshot() ? WBDrills.snapshot().segments[0] : null;
    return { drill: el && el.getAttribute('data-drill-id'), spots: seg ? (seg.eventSpots || []) : null, ids: window.__pendingSaves.map(function (s) { return s.id; }) };
  });
  const n = await note();
  assert.strictEqual(result.drill, ID_B, staleOutcome + ': drill B is open after its save');
  assert.deepStrictEqual(result.spots, [0.5], staleOutcome + ': drill B saved only the hurdle that fits');
  assert.ok(n && !n.hidden, staleOutcome + ': drill B still shows the removal note after the stale save finished');
  assert.strictEqual(n.text, 'Removed 1 hurdle that no longer fits the spacing.');
  assert.deepStrictEqual(errors, []);
  await page.close();
  return { staleOutcome: staleOutcome, note: n, result: result };
}

(async function () {
  const browser = await pp.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu']
  });
  try {
    const page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow());
    const empty = await page.evaluate(function () {
      var box = document.querySelector('[data-event-icon="0"]');
      var r = box.getBoundingClientRect();
      return {
        w: r.width,
        h: r.height,
        plus: !!box.querySelector('svg path'),
        event: document.getElementById('drill-event-0').value,
        placeholder: document.getElementById('drill-event-0').placeholder
      };
    });
    assert.ok(Math.abs(empty.w - 56) <= 1, 'icon box width ' + empty.w);
    assert.ok(Math.abs(empty.h - 44) <= 1, 'icon box height ' + empty.h);
    assert.ok(empty.plus, 'empty box shows a plus');
    assert.strictEqual(empty.event, '');
    assert.strictEqual(empty.placeholder, 'Event (optional)');

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    const picker = await page.evaluate(function () {
      return {
        title: document.querySelector('.drill-event-sheet-title').textContent.trim(),
        tiles: Array.prototype.map.call(document.querySelectorAll('.drill-event-tile span'), function (el) { return el.textContent.trim(); }),
        done: document.getElementById('drill-event-done').textContent.trim()
      };
    });
    assert.strictEqual(picker.title, 'Event icon');
    assert.deepStrictEqual(picker.tiles, ['Clear', 'Hurdle', 'Agility ladder', 'Agility ladder (elevated)']);
    assert.strictEqual(picker.done, 'Done');

    await page.click('[data-event-pick="hurdle"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const picked = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var box = document.querySelector('[data-event-icon="0"]');
      return {
        icon: snap.segments[0].eventIcon,
        event: snap.segments[0].event,
        on: box.classList.contains('is-on'),
        spots: snap.segments[0].eventSpots || []
      };
    });
    assert.strictEqual(picked.icon, 'hurdle');
    assert.strictEqual(picked.event, 'Hurdle');
    assert.ok(picked.on, 'picking Hurdle turns placement on');
    assert.deepStrictEqual(picked.spots, []);

    const tap = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var order = [];
      snap.segments.forEach(function (seg, i) {
        if (!i) order.push(snap.anchors.filter(function (c) { return c.n === seg.from; })[0]);
        order.push(snap.anchors.filter(function (c) { return c.n === seg.to; })[0]);
      });
      var square = snap.zoom >= 4 ? snap.zoom : snap.zoom * 5;
      var plan = WBDrillMath.runnerPlan(order, snap.start, snap.segments.map(function (seg, i) { return i ? (seg.turnChoice || 'auto') : null; }), square);
      var at = WBDrillMath.pointOnLeg(plan.legs[0], 0.5);
      var canvas = document.getElementById('drill-canvas');
      var rect = canvas.getBoundingClientRect();
      return { x: rect.left + at.x, y: rect.top + at.y, farX: rect.left + 8, farY: rect.top + 8 };
    });
    await page.touchscreen.tap(tap.x, tap.y);
    const placed = await page.evaluate(function () { return WBDrills.snapshot().segments[0]; });
    assert.strictEqual(placed.eventIcon, 'hurdle');
    assert.ok(placed.eventSpots && placed.eventSpots.length === 1, 'tap on the runner line places a hurdle');
    assert.ok(placed.eventSpots[0] > 0.001 && placed.eventSpots[0] < 0.999);
    await new Promise(function (r) { setTimeout(r, 150); });
    const stillOn = await page.evaluate(function () {
      return document.querySelector('[data-event-icon="0"]').classList.contains('is-on');
    });
    assert.ok(stillOn, 'placing a hurdle keeps the lap icon box active');

    const tap2 = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var order = [];
      snap.segments.forEach(function (seg, i) {
        if (!i) order.push(snap.anchors.filter(function (c) { return c.n === seg.from; })[0]);
        order.push(snap.anchors.filter(function (c) { return c.n === seg.to; })[0]);
      });
      var square = snap.zoom >= 4 ? snap.zoom : snap.zoom * 5;
      var plan = WBDrillMath.runnerPlan(order, snap.start, snap.segments.map(function (seg, i) { return i ? (seg.turnChoice || 'auto') : null; }), square);
      var at = WBDrillMath.pointOnLeg(plan.legs[0], 0.3);
      var rect = document.getElementById('drill-canvas').getBoundingClientRect();
      return { x: rect.left + at.x, y: rect.top + at.y };
    });
    await page.touchscreen.tap(tap2.x, tap2.y);
    await new Promise(function (r) { setTimeout(r, 150); });
    const second = await page.evaluate(function () {
      return {
        on: document.querySelector('[data-event-icon="0"]').classList.contains('is-on'),
        spots: WBDrills.snapshot().segments[0].eventSpots || []
      };
    });
    assert.strictEqual(second.spots.length, 2, 'a second tap on the runner line places a second hurdle without re-picking Hurdle');
    assert.ok(second.on, 'placement stays active after the second hurdle');

    await page.touchscreen.tap(tap.farX, tap.farY);
    const afterFar = await page.evaluate(function () {
      return {
        on: document.querySelector('[data-event-icon="0"]').classList.contains('is-on'),
        spots: WBDrills.snapshot().segments[0].eventSpots
      };
    });
    assert.strictEqual(afterFar.on, false, 'a far tap turns placement off');
    assert.strictEqual(afterFar.spots.length, 2, 'a far tap adds no hurdle');

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="clear"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const cleared = await page.evaluate(function () {
      var seg = WBDrills.snapshot().segments[0];
      return {
        icon: seg.eventIcon,
        spots: seg.eventSpots,
        event: document.getElementById('drill-event-0').value,
        plus: !!document.querySelector('[data-event-icon="0"] svg path')
      };
    });
    assert.ok(!cleared.icon);
    assert.ok(!cleared.spots);
    assert.strictEqual(cleared.event, '');
    assert.ok(cleared.plus);

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="hurdle"]');
    await page.touchscreen.tap(tap.x, tap.y);
    await page.click('#drill-save');
    await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length; });
    const saved = await page.evaluate(function () { return window.__drillSaves[0]; });
    assert.strictEqual(saved.data.segments[0].eventIcon, 'hurdle');
    assert.ok(saved.data.segments[0].eventSpots && saved.data.segments[0].eventSpots.length === 1);
    assert.ok(!('eventIcon' in saved.data.segments[1]));
    assert.ok(!('eventSpots' in saved.data.segments[1]));
    assert.deepStrictEqual(page.__errors, []);
    await staleSaveCheck(browser, 'resolve');
    await staleSaveCheck(browser, 'reject');
    console.log('speed skills hurdle event ui ok');
  } finally {
    await browser.close();
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
