// Permanent Speed Skills Fit bar and Cone on/off toggle.
// node tests/speed-skills-fit-bar-cone.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8897/';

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

async function openSetup(browser, hash) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, { profile: profile(), session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } } });
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + (hash || '#/drills/new'));
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  return page;
}

function coneState(page) {
  return page.$eval('#drill-tool-cone', function (el) {
    var cs = getComputedStyle(el);
    return {
      pressed: el.getAttribute('aria-pressed'),
      on: el.classList.contains('on'),
      bg: cs.backgroundColor,
      color: cs.color
    };
  });
}

async function setCone(page, on) {
  const now = await page.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed') === 'true'; });
  if (now !== on) await page.tap('#drill-tool-cone');
  const after = await page.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed') === 'true'; });
  assert.strictEqual(after, on, 'cone mode ' + on);
}

async function tapYard(page, x, y) {
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const p = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
  await page.touchscreen.tap(p.x, p.y);
}

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

async function drag(page, from, to) {
  await page.touchscreen.touchStart(from.x, from.y);
  for (var step = 1; step <= 6; step++) {
    await page.touchscreen.touchMove(
      from.x + (to.x - from.x) * step / 6,
      from.y + (to.y - from.y) * step / 6
    );
  }
  await page.touchscreen.touchEnd();
}

function anchor(s, n) {
  return s.anchors.filter(function (a) { return a.n === n; })[0];
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;

  const page = await openSetup(browser, '#/drills/new');
  const bar = await page.evaluate(function () {
    var ids = Array.prototype.map.call(document.querySelectorAll('#drill-fit-bar button'), function (b) { return b.id; });
    var replay = document.getElementById('drill-replay');
    var barEl = document.getElementById('drill-fit-bar');
    var wrap = document.querySelector('.drill-canvas-wrap');
    var rb = barEl.getBoundingClientRect();
    var wb = wrap.getBoundingClientRect();
    return {
      ids: ids,
      solo: !!document.getElementById('drill-fit'),
      close: !!document.getElementById('drill-fit-close'),
      inGrid: !!document.querySelector('.drill-canvas-wrap #drill-replay'),
      label: replay.getAttribute('aria-label'),
      width: rb.width,
      height: rb.height,
      center: (rb.x + rb.width / 2) - (wb.x + wb.width / 2),
      radius: getComputedStyle(barEl).borderRadius,
      border: getComputedStyle(barEl).borderTopColor,
      stepperHidden: document.getElementById('drill-stepper').hidden
    };
  });
  assert.deepStrictEqual(bar.ids, ['drill-replay', 'drill-fit-apply', 'drill-rotate-left', 'drill-rotate-right', 'drill-flip']);
  assert.strictEqual(bar.solo, false, 'solo Fit removed');
  assert.strictEqual(bar.close, false, 'Close removed');
  assert.strictEqual(bar.inGrid, false, 'in-grid Play removed');
  assert.strictEqual(bar.label, 'Replay');
  assert.ok(Math.abs(bar.width - 326) <= 1, 'bar width ' + bar.width);
  assert.ok(Math.abs(bar.height - 44) <= 1, 'bar height ' + bar.height);
  assert.ok(Math.abs(bar.center) <= 1, 'bar centered ' + bar.center);
  assert.strictEqual(bar.radius, '4px');
  assert.strictEqual(bar.border, 'rgb(107, 114, 128)');
  assert.strictEqual(bar.stepperHidden, true, 'stepper hidden unless reduced motion');

  let cone = await coneState(page);
  assert.strictEqual(cone.pressed, 'false', 'Cone starts unselected');
  assert.strictEqual(cone.on, false);
  assert.strictEqual(cone.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(cone.color, 'rgb(17, 24, 39)');

  // Default: tapping the grid does not place a cone.
  await tapYard(page, cx, cy);
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.strictEqual((await snap(page)).cones.length, 0, 'tap with Cone off does not add a cone');

  await page.tap('#drill-tool-cone');
  cone = await coneState(page);
  assert.strictEqual(cone.pressed, 'true');
  assert.strictEqual(cone.on, true);
  assert.strictEqual(cone.bg, 'rgb(37, 99, 235)');
  assert.strictEqual(cone.color, 'rgb(255, 255, 255)');

  await tapYard(page, cx - 16, cy);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await tapYard(page, cx + 16, cy);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 2; });

  // Flip start side without changing Cone.
  const startBefore = (await snap(page)).start;
  await page.tap('#drill-flip');
  await page.waitForFunction(function (prev) { return WBDrills.snapshot().start !== prev; }, {}, startBefore);
  cone = await coneState(page);
  assert.strictEqual(cone.pressed, 'true', 'Flip leaves Cone on');

  // Cone on: tapping an existing cone no longer adds a return lap.
  const cone1 = await page.evaluate(function () {
    var c = WBDrills.snapshot().cones.filter(function (item) { return item.n === 1; })[0];
    return WBDrills.yardToClient(c.x, c.y);
  });
  const segsBefore = (await snap(page)).segments.length;
  await page.touchscreen.tap(cone1.x, cone1.y);
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.strictEqual((await snap(page)).segments.length, segsBefore, 'tap on existing cone does not add a return lap');
  await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap('#drill-add-lap');
  await page.waitForFunction(function (n) { return WBDrills.snapshot().segments.length === n; }, {}, segsBefore + 1);

  // Cone on: dragging a cone moves it.
  const beforeMove = (await snap(page)).cones.filter(function (c) { return c.n === 2; })[0];
  const from2 = await page.evaluate(function () {
    var c = WBDrills.snapshot().cones.filter(function (item) { return item.n === 2; })[0];
    return WBDrills.yardToClient(c.x, c.y);
  });
  const to2 = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, beforeMove.x + 6, beforeMove.y + 4);
  await drag(page, from2, to2);
  await page.waitForFunction(function (before) {
    var c = WBDrills.snapshot().cones.filter(function (item) { return item.n === 2; })[0];
    return Math.abs(c.x - before.x) > 0.5 || Math.abs(c.y - before.y) > 0.5;
  }, {}, beforeMove);

  await page.tap('#drill-tool-cone');
  cone = await coneState(page);
  assert.strictEqual(cone.pressed, 'false', 'second tap turns Cone off');
  assert.strictEqual(cone.bg, 'rgb(255, 255, 255)');

  const startAfterOff = (await snap(page)).start;
  await page.$eval('#drill-flip', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap('#drill-flip');
  await page.waitForFunction(function (prev) { return WBDrills.snapshot().start !== prev; }, {}, startAfterOff);
  cone = await coneState(page);
  assert.strictEqual(cone.pressed, 'false', 'Flip leaves Cone off');

  const beforePan = await snap(page);
  const conesJson = JSON.stringify(beforePan.cones);
  const segsJson = JSON.stringify(beforePan.segments.map(function (s) { return [s.from, s.to]; }));
  const a1 = anchor(beforePan, 1);

  // Tap existing cone while Cone is off: no revisit.
  const cone1b = await page.evaluate(function () {
    var c = WBDrills.snapshot().anchors.filter(function (item) { return item.n === 1; })[0];
    var canvas = document.getElementById('drill-canvas').getBoundingClientRect();
    return { x: canvas.left + c.x, y: canvas.top + c.y };
  });
  await page.touchscreen.tap(cone1b.x, cone1b.y);
  await new Promise(function (r) { setTimeout(r, 150); });
  let afterTap = await snap(page);
  assert.strictEqual(JSON.stringify(afterTap.segments.map(function (s) { return [s.from, s.to]; })), segsJson, 'tap on cone with Cone off does not revisit');
  assert.strictEqual(afterTap.cones.length, beforePan.cones.length);

  // Drag starting on a cone pans the view and does not move the cone.
  const canvasBox = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
  await drag(page, { x: canvasBox.left + a1.x, y: canvasBox.top + a1.y }, { x: canvasBox.left + a1.x + 36, y: canvasBox.top + a1.y + 18 });
  await new Promise(function (r) { setTimeout(r, 150); });
  let panned = await snap(page);
  assert.strictEqual(JSON.stringify(panned.cones), conesJson, 'pan does not move cones');
  assert.strictEqual(panned.cones.length, beforePan.cones.length, 'pan does not add cones');
  assert.strictEqual(JSON.stringify(panned.segments.map(function (s) { return [s.from, s.to]; })), segsJson, 'pan does not add a revisit');
  const movedAnchor = anchor(panned, 1);
  assert.ok(Math.abs(movedAnchor.x - a1.x) > 8 || Math.abs(movedAnchor.y - a1.y) > 8, 'one-thumb drag pans the grid');

  // Drag empty grid also pans.
  const empty = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width * 0.75, y: r.top + r.height * 0.75 };
  });
  const beforeEmpty = anchor(await snap(page), 1);
  await drag(page, empty, { x: empty.x - 28, y: empty.y - 12 });
  await new Promise(function (r) { setTimeout(r, 120); });
  const afterEmpty = anchor(await snap(page), 1);
  assert.ok(Math.abs(afterEmpty.x - beforeEmpty.x) > 6 || Math.abs(afterEmpty.y - beforeEmpty.y) > 6, 'empty-grid drag pans');
  assert.strictEqual((await snap(page)).cones.length, beforePan.cones.length);

  // Pinch still zooms while Cone is off.
  const zoomBefore = (await snap(page)).zoom;
  const mid = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const client = await page.createCDPSession();
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: mid.x - 24, y: mid.y, id: 1 }, { x: mid.x + 24, y: mid.y, id: 2 }]
  });
  for (var spread = 36; spread <= 90; spread += 12) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: mid.x - spread, y: mid.y, id: 1 }, { x: mid.x + spread, y: mid.y, id: 2 }]
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
  await page.waitForFunction(function (before) { return WBDrills.snapshot().zoom > before + 0.15; }, {}, zoomBefore);

  // Play / Stop in the bar.
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.tap('#drill-fit-apply');
  await page.waitForTimeout ? null : null;
  await new Promise(function (r) { setTimeout(r, 200); });
  const replayLabel = await page.$eval('#drill-replay', function (el) { return el.getAttribute('aria-label'); });
  if (replayLabel === 'Stop') await page.click('#drill-replay');
  await page.click('#drill-replay');
  await page.waitForFunction(function () {
    var b = document.getElementById('drill-replay');
    return b && b.getAttribute('aria-label') === 'Stop';
  });
  await page.click('#drill-replay');
  await page.waitForFunction(function () {
    var b = document.getElementById('drill-replay');
    return b && b.getAttribute('aria-label') === 'Replay';
  });

  // Under Reduce Motion, Play/Stop stays visible in the permanent 5-button Fit bar and works on manual tap while auto-play stays off.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.click('#drill-replay');
  await page.waitForFunction(function () {
    var b = document.getElementById('drill-replay');
    return b && b.getAttribute('aria-label') === 'Stop';
  });
  var rmState = await page.evaluate(function () {
    var b = document.getElementById('drill-replay');
    var s = document.getElementById('drill-stepper');
    var bar = document.getElementById('drill-fit-bar');
    return {
      replayHidden: !b || b.hidden || getComputedStyle(b).display === 'none',
      barButtons: bar ? Array.from(bar.querySelectorAll('button')).filter(function (x) { return !x.hidden && getComputedStyle(x).display !== 'none'; }).length : 0,
      stepperVisible: !!(s && !s.hidden && getComputedStyle(s).display !== 'none')
    };
  });
  assert.strictEqual(rmState.replayHidden, false, 'Play/Stop stays visible under Reduce Motion');
  assert.strictEqual(rmState.barButtons, 5, 'Fit bar keeps all 5 buttons under Reduce Motion');
  assert.strictEqual(rmState.stepperVisible, true, 'reduced-motion lap stepper stays visible');
  await page.click('#drill-step-next');
  await page.waitForFunction(function () {
    var b = document.getElementById('drill-replay');
    var c = document.getElementById('drill-step-count');
    return b && b.getAttribute('aria-label') === 'Replay' && c && c.textContent.startsWith('1/');
  });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);

  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  // Existing drill setup also starts with Cone off and the permanent bar.
  await browser.close();
  console.log('fit bar cone toggle ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
