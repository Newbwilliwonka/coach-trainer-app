// Bugbot round on PR #275: unit switch rescales flag offsets, Start flag adjusts
// with cones but no lap, and tapping an already selected button clears flag mode.
// node tests/speed-skills-flag-bugbot-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const DRILL_ID = 'f1a9f1a9-2222-4222-8222-222222222222';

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

function drillRow(extra, data) {
  return {
    id: DRILL_ID,
    name: 'Flag drill',
    unit: 'imperial',
    sort_order: 1,
    data: Object.assign({
      start: 'right',
      word: 'lap',
      cones: [{ n: 1, x: 40, y: 40 }, { n: 2, x: 50, y: 40 }, { n: 3, x: 30, y: 40 }],
      segments: [
        { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 20, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
      ]
    }, data || {}, extra || {}),
    created_at: '2026-12-28T00:00:00Z',
    updated_at: '2026-12-28T00:00:00Z'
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
        value.drills = function () { return Promise.resolve(JSON.parse(JSON.stringify(source))); };
        value.saveDrill = function (payload) { return Promise.resolve(JSON.parse(JSON.stringify(payload))); };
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

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

async function drag(page, from, to) {
  await page.touchscreen.touchStart(from.x, from.y);
  for (var step = 1; step <= 8; step++) {
    await page.touchscreen.touchMove(from.x + (to.x - from.x) * step / 8, from.y + (to.y - from.y) * step / 8);
  }
  await page.touchscreen.touchEnd();
}

async function canvasBox(page) {
  return page.$eval('#drill-canvas', function (el) {
    el.scrollIntoView({ block: 'center' });
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
}

// Count bluish pixels (#2563eb dashed circle / light blue fill) on a ring around the anchor.
function ringBlue(page, anchor, radius) {
  return page.evaluate(function (anchor, radius) {
    var canvas = document.getElementById('drill-canvas');
    var ctx = canvas.getContext('2d');
    var dpr = canvas.width / canvas.clientWidth;
    var hits = 0;
    for (var i = 0; i < 72; i++) {
      var a = i * Math.PI * 2 / 72;
      var x = Math.round((anchor.x + Math.cos(a) * radius) * dpr);
      var y = Math.round((anchor.y + Math.sin(a) * radius) * dpr);
      if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) continue;
      var px = ctx.getImageData(x, y, 1, 1).data;
      if (px[2] > px[0] + 25 && px[2] > px[1] + 10) hits++;
    }
    return hits;
  }, anchor, radius);
}

function flagMode(page) {
  return page.evaluate(function () {
    return {
      hint: !!document.getElementById('drill-flag-hint'),
      start: document.getElementById('drill-flag-start').getAttribute('aria-pressed'),
      finish: document.getElementById('drill-flag-finish').getAttribute('aria-pressed'),
      adjust: WBDrills.snapshot().flagAdjust
    };
  });
}

function close(a, b, eps, label) {
  assert.ok(a && b, label + ' missing');
  assert.ok(Math.abs(a.dx - b.dx) < (eps || 1e-5) && Math.abs(a.dy - b.dy) < (eps || 1e-5), label + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // 1. Yard -> Meter -> Yard converts both flag offsets.
  const u = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow({
    startFlag: { dx: 1, dy: -0.5 },
    finishFlag: { dx: -0.25, dy: 0.75 }
  }));
  let s = await snap(u);
  assert.strictEqual(s.unit, 'imperial');
  const yardsBefore = Math.hypot(s.startFlag.x - s.startFlagAnchor.x, s.startFlag.y - s.startFlagAnchor.y) / s.zoom;
  await u.$eval('[data-unit="metric"]', function (el) { el.scrollIntoView({ block: 'center' }); });
  await u.click('[data-unit="metric"]');
  await u.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await new Promise(function (r) { setTimeout(r, 150); });
  s = await snap(u);
  close(s.startFlagOffset, { dx: 1 * G.METERS_PER_YARD, dy: -0.5 * G.METERS_PER_YARD }, 1e-5, 'Yard -> Meter scales start offset by 0.9144');
  close(s.finishFlagOffset, { dx: -0.25 * G.METERS_PER_YARD, dy: 0.75 * G.METERS_PER_YARD }, 1e-5, 'Yard -> Meter scales finish offset by 0.9144');
  const yardsAfter = Math.hypot(s.startFlag.x - s.startFlagAnchor.x, s.startFlag.y - s.startFlagAnchor.y) / s.zoom;
  assert.ok(Math.abs(yardsAfter - yardsBefore) < 0.02, 'start flag stays the same real distance after switching to Meter: ' + yardsBefore + ' vs ' + yardsAfter);

  await u.click('[data-unit="imperial"]');
  await u.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
  s = await snap(u);
  close(s.startFlagOffset, { dx: 1, dy: -0.5 }, 1e-4, 'Meter -> Yard restores start offset');
  close(s.finishFlagOffset, { dx: -0.25, dy: 0.75 }, 1e-4, 'Meter -> Yard restores finish offset');
  assert.strictEqual(u.__errors.length, 0, u.__errors.join('\n'));
  await u.close();

  // 1b. A flag at the 2-meter edge clamps to radius 2 when switching to Yard.
  const c = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', Object.assign(drillRow({
    startFlag: { dx: 0, dy: 2 },
    finishFlag: { dx: -1.2, dy: 1.6 }
  }), { unit: 'metric' }));
  s = await snap(c);
  assert.strictEqual(s.unit, 'metric');
  await c.click('[data-unit="imperial"]');
  await c.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
  s = await snap(c);
  assert.ok(Math.hypot(s.startFlagOffset.dx, s.startFlagOffset.dy) <= 2.000001, 'start offset clamps to radius 2');
  close(s.startFlagOffset, { dx: 0, dy: 2 }, 1e-5, 'edge start flag clamps to (0, 2)');
  assert.ok(Math.hypot(s.finishFlagOffset.dx, s.finishFlagOffset.dy) <= 2.000001, 'finish offset clamps to radius 2');
  close(s.finishFlagOffset, { dx: -1.2, dy: 1.6 }, 1e-5, 'finish flag at radius 2 m clamps onto radius 2 yd');
  assert.strictEqual(c.__errors.length, 0, c.__errors.join('\n'));
  await c.close();

  // 2. Cones but no lap: Start flag adjustment works.
  async function checkNoLap(page, label) {
    s = await snap(page);
    assert.strictEqual(s.segments.length, 0, label + ': no laps');
    assert.ok(s.cones.length >= 1, label + ': has cones');
    assert.ok(s.startFlag, label + ': start flag drawn');
    await page.click('#drill-flag-start');
    await page.waitForSelector('#drill-flag-hint');
    await new Promise(function (r) { setTimeout(r, 150); });
    s = await snap(page);
    assert.strictEqual(s.flagAdjust, 'start', label + ': start adjust on');
    assert.ok(s.startFlagAnchor, label + ': start anchor reported');
    const unitPx = s.zoom;
    const before = await ringBlue(page, s.startFlagAnchor, 2 * unitPx);
    assert.ok(before >= 12, label + ': dashed 2-square circle drawn around the start anchor (' + before + ' blue samples)');

    const box = await canvasBox(page);
    await drag(page, { x: box.left + s.startFlag.x, y: box.top + s.startFlag.y }, { x: box.left + s.startFlag.x + 14, y: box.top + s.startFlag.y - 9 });
    await page.waitForFunction(function () { return !!WBDrills.snapshot().startFlagOffset; });
    const moved = await snap(page);
    assert.ok(Math.hypot(moved.startFlagOffset.dx, moved.startFlagOffset.dy) <= 2.000001, label + ': stays in radius 2');
    assert.ok(Math.hypot(moved.startFlag.x - moved.startFlagAnchor.x, moved.startFlag.y - moved.startFlagAnchor.y) > 2, label + ': start flag moved off its anchor');

    const box2 = await canvasBox(page);
    await drag(page, { x: box2.left + moved.startFlag.x, y: box2.top + moved.startFlag.y }, { x: box2.left + moved.startFlagAnchor.x + 90, y: box2.top + moved.startFlagAnchor.y - 60 });
    await new Promise(function (r) { setTimeout(r, 100); });
    const far = await snap(page);
    assert.ok(Math.hypot(far.startFlagOffset.dx, far.startFlagOffset.dy) <= 2.000001, label + ': drag outside clamps');

    await page.$eval('#drill-flag-reset', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.click('#drill-flag-reset');
    await page.waitForFunction(function () { return !WBDrills.snapshot().startFlagOffset; });
    const reset = await snap(page);
    assert.ok(Math.hypot(reset.startFlag.x - reset.startFlagAnchor.x, reset.startFlag.y - reset.startFlagAnchor.y) < 0.6, label + ': reset returns start flag to its anchor');
    assert.strictEqual(reset.flagAdjust, 'start', label + ': reset stays in adjust mode');

    // Finish flag with no lap: no crash and no stray circle.
    await page.click('#drill-flag-finish');
    await new Promise(function (r) { setTimeout(r, 150); });
    const fin = await snap(page);
    assert.strictEqual(fin.flagAdjust, 'finish', label + ': finish adjust on');
    assert.strictEqual(fin.finishFlagAnchor, null, label + ': no finish anchor without a lap');
    const stray = await ringBlue(page, fin.startFlagAnchor, 2 * fin.zoom);
    assert.ok(stray < 12, label + ': no stray circle for finish flag without a lap (' + stray + ')');
    const box3 = await canvasBox(page);
    await drag(page, { x: box3.left + fin.startFlag.x, y: box3.top + fin.startFlag.y }, { x: box3.left + fin.startFlag.x + 20, y: box3.top + fin.startFlag.y });
    await new Promise(function (r) { setTimeout(r, 100); });
    const afterFin = await snap(page);
    assert.strictEqual(afterFin.startFlagOffset, null, label + ': finish drag without a lap does not move the start flag');
    assert.strictEqual(afterFin.finishFlagOffset, null, label + ': finish drag without a lap stores nothing');
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  }

  const one = await openSetup(browser, '#/drills/new');
  await one.tap('#drill-tool-cone');
  const b = G.bounds();
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  await one.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const p1 = await one.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, cx, cy);
  await one.touchscreen.tap(p1.x, p1.y);
  await one.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await checkNoLap(one, '1 cone, 0 laps');
  await one.close();

  const two = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow({}, {
    cones: [{ n: 1, x: 40, y: 40 }, { n: 2, x: 55, y: 40 }],
    segments: []
  }));
  await checkNoLap(two, '2 cones, 0 laps');
  await two.close();

  // 3. Tapping the already selected Yard or Lap clears flag adjustment.
  const n = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow());
  async function staleCheck(selector, label) {
    await n.click('#drill-flag-start');
    await n.waitForSelector('#drill-flag-hint');
    let m = await flagMode(n);
    assert.strictEqual(m.adjust, 'start');
    assert.strictEqual(m.start, 'true');
    await n.$eval(selector, function (el) { el.scrollIntoView({ block: 'center' }); });
    await n.click(selector);
    await new Promise(function (r) { setTimeout(r, 150); });
    m = await flagMode(n);
    assert.strictEqual(m.adjust, '', label + ': flag adjust off');
    assert.strictEqual(m.hint, false, label + ': hint strip cleared');
    assert.strictEqual(m.start, 'false', label + ': Start flag button no longer pressed');
    const st = await snap(n);
    const ring = await ringBlue(n, st.startFlagAnchor, 2 * st.zoom);
    assert.ok(ring < 12, label + ': dashed circle cleared (' + ring + ')');
  }
  await staleCheck('[data-unit="imperial"]', 'already selected Yard');
  await staleCheck('[data-word="lap"]', 'already selected Lap');
  await n.click('[data-unit="metric"]');
  await n.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await n.click('[data-word="leg"]');
  await staleCheck('[data-unit="metric"]', 'already selected Meter');
  await staleCheck('[data-word="leg"]', 'already selected Leg');

  // Switching to the other unit while adjusting still clears the mode and converts.
  await n.click('#drill-flag-start');
  await n.waitForSelector('#drill-flag-hint');
  await n.click('[data-unit="imperial"]');
  await n.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
  let m = await flagMode(n);
  assert.strictEqual(m.hint, false, 'switching Meter -> Yard clears hint');
  assert.strictEqual(m.start, 'false');
  assert.strictEqual(n.__errors.length, 0, n.__errors.join('\n'));
  await n.close();

  await browser.close();
  console.log('speed skills flag bugbot ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
