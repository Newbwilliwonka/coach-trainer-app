// Event icon picker ladders, auto-place, switching, Clear, and save/reload.
// node tests/speed-skills-ladder-event-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const DRILL_ID = 'f4f4f4f4-4444-4444-8444-444444444444';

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
    name: 'Ladder line',
    unit: 'imperial',
    sort_order: 1,
    data: {
      start: 'right',
      word: 'lap',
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
        var source = saved ? [JSON.parse(JSON.stringify(saved))] : [];
        window.__drillRows = source;
        value.drills = function () { return Promise.resolve(JSON.parse(JSON.stringify(source))); };
        value.saveDrill = function (payload) {
          window.__drillSaves = window.__drillSaves || [];
          window.__drillSaves.push(JSON.parse(JSON.stringify(payload)));
          var copy = JSON.parse(JSON.stringify(payload));
          if (!copy.id) copy.id = saved && saved.id ? saved.id : 'f4f4f4f4-4444-4444-8444-444444444444';
          var found = false;
          source.forEach(function (item, index) {
            if (item.id === copy.id) {
              source[index] = Object.assign({}, item, copy);
              found = true;
            }
          });
          if (!found) source.push(copy);
          return Promise.resolve(Object.assign({ id: copy.id }, copy));
        };
      }
    });
  }, row || null);
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + (hash || '#/drills/new'));
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  return page;
}

async function pickerTiles(page) {
  await page.click('[data-event-icon="0"]');
  await page.waitForSelector('#drill-sheet');
  return page.evaluate(function () {
    return {
      title: document.querySelector('.drill-event-sheet-title').textContent.trim(),
      tiles: Array.prototype.map.call(document.querySelectorAll('.drill-event-tile span'), function (el) { return el.textContent.trim(); }),
      picks: Array.prototype.map.call(document.querySelectorAll('.drill-event-tile'), function (el) { return el.getAttribute('data-event-pick'); }),
      elevatedFill: !!document.querySelector('[data-event-pick="agility_ladder_elevated"] polygon'),
      flatFill: !!document.querySelector('[data-event-pick="agility_ladder"] polygon')
    };
  });
}

async function waitForCanvasReady(page) {
  await page.waitForFunction(function () {
    var canvas = document.getElementById('drill-canvas');
    if (!canvas || !window.WBDrills || !WBDrills.snapshot || !(WBDrills.snapshot().zoom > 0)) return false;
    var rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    return canvas.width === Math.round(rect.width * dpr) && canvas.height === Math.round(rect.height * dpr);
  });
}

async function midLeg(page, lap) {
  await waitForCanvasReady(page);
  return page.evaluate(function (index) {
    var snap = WBDrills.snapshot();
    var order = [];
    snap.segments.forEach(function (seg, i) {
      if (!i) order.push(snap.anchors.filter(function (c) { return c.n === seg.from; })[0]);
      order.push(snap.anchors.filter(function (c) { return c.n === seg.to; })[0]);
    });
    var square = snap.zoom >= 4 ? snap.zoom : snap.zoom * 5;
    var plan = WBDrillMath.runnerPlan(order, snap.start, snap.segments.map(function (seg, i) { return i ? (seg.turnChoice || 'auto') : null; }), square);
    var at = WBDrillMath.pointOnConeSpan(plan.legs[index], order[index], order[index + 1], 0.5);
    var canvas = document.getElementById('drill-canvas');
    var rect = canvas.getBoundingClientRect();
    var ctx = canvas.getContext('2d');
    var dpr = canvas.width / rect.width;
    var px = Math.round(at.x * dpr);
    var py = Math.round(at.y * dpr);
    var sample = ctx.getImageData(Math.max(0, px - 2), Math.max(0, py - 2), 5, 5).data;
    var dark = 0;
    var gray = 0;
    for (var i = 0; i < sample.length; i += 4) {
      if (sample[i] < 50 && sample[i + 1] < 50 && sample[i + 2] < 60) dark++;
      if (sample[i] > 180 && sample[i] < 220 && sample[i + 1] > 190 && sample[i + 1] < 230 && sample[i + 2] > 200) gray++;
    }
    return { x: at.x, y: at.y, heading: at.heading, dark: dark, gray: gray, clientX: rect.left + at.x, clientY: rect.top + at.y };
  }, lap);
}

(async function () {
  const browser = await pp.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-gpu']
  });
  try {
    const fresh = await openSetup(browser, '#/drills/new');
    const blank = await fresh.evaluate(function () {
      return { canvas: !!document.getElementById('drill-canvas'), laps: WBDrills.snapshot().segments.length };
    });
    assert.ok(blank.canvas, 'new drill opens setup');
    await fresh.close();

    const page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow());
    const picker = await pickerTiles(page);
    assert.strictEqual(picker.title, 'Event icon');
    assert.deepStrictEqual(picker.tiles, ['Clear', 'Hurdle', 'Agility ladder', 'Agility ladder (elevated)']);
    assert.deepStrictEqual(picker.picks, ['clear', 'hurdle', 'agility_ladder', 'agility_ladder_elevated']);
    assert.ok(picker.elevatedFill, 'elevated tile fills the interior');
    assert.ok(!picker.flatFill, 'flat ladder tile stays open');

    await page.click('[data-event-pick="agility_ladder"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const flat = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var box = document.querySelector('[data-event-icon="0"]');
      return {
        icon: snap.segments[0].eventIcon,
        spots: snap.segments[0].eventSpots,
        event: snap.segments[0].event,
        field: document.getElementById('drill-event-0').value,
        placeOn: box.classList.contains('is-on'),
        flagAdjust: snap.flagAdjust,
        svg: box.innerHTML,
        editable: !document.getElementById('drill-event-0').readOnly
      };
    });
    assert.strictEqual(flat.icon, 'agility_ladder');
    assert.ok(!flat.spots, 'picking a ladder stores no eventSpots');
    assert.strictEqual(flat.event, 'Agility ladder');
    assert.strictEqual(flat.field, 'Agility ladder');
    assert.ok(flat.editable, 'Event text stays editable');
    assert.ok(!flat.placeOn, 'ladder pick does not enter hurdle tap-placement');
    assert.strictEqual(flat.flagAdjust, '');
    assert.ok(flat.svg.indexOf('18.50') !== -1, 'row box shows the flat ladder');
    assert.ok(flat.svg.indexOf('#cbd5e1') === -1, 'flat ladder box has no interior fill');

    await page.$eval('#drill-event-0', function (el) { el.focus(); el.select(); });
    await page.keyboard.type('Ladder drill');
    const edited = await page.evaluate(function () { return document.getElementById('drill-event-0').value; });
    assert.strictEqual(edited, 'Ladder drill');
    await page.$eval('#drill-event-0', function (el) { el.value = 'Agility ladder'; el.dispatchEvent(new Event('input', { bubbles: true })); });

    const placed = await midLeg(page, 0);
    assert.ok(placed.dark > 0, 'flat ladder is drawn on the center of the runner line');

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="agility_ladder_elevated"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const elevated = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var box = document.querySelector('[data-event-icon="0"]');
      return {
        icon: snap.segments[0].eventIcon,
        spots: snap.segments[0].eventSpots,
        event: document.getElementById('drill-event-0').value,
        fill: box.innerHTML.indexOf('#cbd5e1') !== -1
      };
    });
    assert.strictEqual(elevated.icon, 'agility_ladder_elevated');
    assert.ok(!elevated.spots);
    assert.strictEqual(elevated.event, 'Agility ladder (elevated)');
    assert.ok(elevated.fill, 'elevated row box uses the light-gray interior');
    const elevatedDraw = await midLeg(page, 0);
    assert.ok(elevatedDraw.dark > 0, 'elevated ladder is drawn on the center of the runner line');

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="hurdle"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const toHurdle = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      return {
        icon: snap.segments[0].eventIcon,
        spots: snap.segments[0].eventSpots,
        event: snap.segments[0].event,
        on: document.querySelector('[data-event-icon="0"]').classList.contains('is-on')
      };
    });
    assert.strictEqual(toHurdle.icon, 'hurdle');
    assert.ok(!toHurdle.spots, 'switching ladder to hurdle clears eventSpots');
    assert.strictEqual(toHurdle.event, 'Hurdle');
    assert.ok(toHurdle.on, 'picking Hurdle still turns placement on');

    const hurdleTap = await midLeg(page, 0);
    await page.touchscreen.tap(hurdleTap.clientX, hurdleTap.clientY);
    const withHurdle = await page.evaluate(function () { return WBDrills.snapshot().segments[0]; });
    assert.ok(withHurdle.eventSpots && withHurdle.eventSpots.length === 1, 'hurdle tap still places a spot');
    const far = await page.evaluate(function () {
      var rect = document.getElementById('drill-canvas').getBoundingClientRect();
      return { x: rect.left + 8, y: rect.top + 8 };
    });
    await page.touchscreen.tap(far.x, far.y);

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="agility_ladder"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const backToLadder = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      return {
        icon: snap.segments[0].eventIcon,
        spots: snap.segments[0].eventSpots,
        event: snap.segments[0].event,
        on: document.querySelector('[data-event-icon="0"]').classList.contains('is-on')
      };
    });
    assert.strictEqual(backToLadder.icon, 'agility_ladder');
    assert.ok(!backToLadder.spots, 'switching hurdle to ladder clears eventSpots');
    assert.strictEqual(backToLadder.event, 'Agility ladder');
    assert.ok(!backToLadder.on);

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="clear"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    await waitForCanvasReady(page);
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
    assert.ok(cleared.plus, 'Clear restores the plus icon');
    const afterClear = await midLeg(page, 0);
    assert.strictEqual(afterClear.dark, 0, 'Clear removes the ladder from the grid');

    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="agility_ladder_elevated"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    await page.click('#drill-save');
    await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length; });
    const saved = await page.evaluate(function () { return window.__drillSaves[0]; });
    assert.strictEqual(saved.data.segments[0].eventIcon, 'agility_ladder_elevated');
    assert.strictEqual(saved.data.segments[0].event, 'Agility ladder (elevated)');
    assert.ok(!('eventSpots' in saved.data.segments[0]), 'saved ladder omits eventSpots');
    assert.deepStrictEqual(page.__errors, []);

    const savedRow = {
      id: DRILL_ID,
      name: saved.name,
      unit: saved.unit,
      sort_order: 1,
      data: saved.data,
      created_at: '2026-12-27T00:00:00Z',
      updated_at: '2026-12-27T00:00:00Z'
    };
    await page.close();
    const reopened = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', savedRow);
    const reloaded = await reopened.evaluate(function () {
      var snap = WBDrills.snapshot();
      return {
        icon: snap.segments[0].eventIcon,
        spots: snap.segments[0].eventSpots,
        event: document.getElementById('drill-event-0').value,
        fill: document.querySelector('[data-event-icon="0"]').innerHTML.indexOf('#cbd5e1') !== -1
      };
    });
    assert.strictEqual(reloaded.icon, 'agility_ladder_elevated');
    assert.ok(!reloaded.spots);
    assert.strictEqual(reloaded.event, 'Agility ladder (elevated)');
    assert.ok(reloaded.fill);
    const reloadedDraw = await midLeg(reopened, 0);
    assert.ok(reloadedDraw.dark > 0, 'reloaded ladder is drawn again');
    assert.deepStrictEqual(reopened.__errors, []);
    await reopened.close();
    console.log('speed skills ladder event ui ok');
  } finally {
    await browser.close();
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
