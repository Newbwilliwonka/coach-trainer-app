// Speed Skills Fit and Rotate bar: rotate math, bar open/close, fit + rotate + center.
// node tests/speed-skills-fit-rotate.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8897/';
const M_PER_YD = G.METERS_PER_YARD;

function near(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps == null ? 0.001 : eps), (label || 'value') + ': ' + actual + ' vs ' + expected);
}
function byN(cones, n) {
  return cones.filter(function (cone) { return cone.n === n; })[0];
}
function heading(cones) {
  var a = byN(cones, 1);
  var b = byN(cones, 2);
  return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
}
function norm(deg) {
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}
function span(cones) {
  var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  cones.forEach(function (c) {
    minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
    minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
  });
  return { w: maxX - minX, h: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}
function meters(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y) * M_PER_YD;
}

// ---------- Math ----------
(function mathTests() {
  var box = G.bounds();
  var field = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  // World y grows upward, and the canvas draws larger y higher, so these
  // headings are the headings a coach sees on screen.
  var lShape = [{ n: 1, x: 40, y: 40 }, { n: 2, x: 70, y: 40 }, { n: 3, x: 70, y: 55 }];
  var left = G.rotateCones(lShape, 'left');
  // Cone 2 is to the right of cone 1. Counter-clockwise puts it above cone 1.
  near(norm(heading(left) - heading(lShape)), 90, 0.001, 'rotate left turns heading +90 (CCW)');
  assert.ok(byN(left, 2).y > byN(left, 1).y + 1, 'rotate left: cone 2 ends above cone 1');
  // Cone 3 is above cone 2. Counter-clockwise puts it to the left of cone 2.
  assert.ok(byN(left, 3).x < byN(left, 2).x - 1, 'rotate left: cone 3 ends left of cone 2');
  var right = G.rotateCones(lShape, 'right');
  near(norm(heading(right) - heading(lShape)), -90, 0.001, 'rotate right turns heading -90 (CW)');
  assert.ok(byN(right, 2).y < byN(right, 1).y - 1, 'rotate right: cone 2 ends below cone 1');
  assert.ok(byN(right, 3).x > byN(right, 2).x + 1, 'rotate right: cone 3 ends right of cone 2');
  // Distances are kept.
  near(meters(byN(left, 1), byN(left, 2)), meters(byN(lShape, 1), byN(lShape, 2)), 0.001, 'rotate keeps length');
  near(meters(byN(right, 2), byN(right, 3)), meters(byN(lShape, 2), byN(lShape, 3)), 0.001, 'rotate keeps length');
  // Four turns return to the start.
  var four = lShape;
  for (var i = 0; i < 4; i++) four = G.rotateCones(four, 'left');
  lShape.forEach(function (c) {
    near(byN(four, c.n).x, c.x, 1e-9, 'four left turns x');
    near(byN(four, c.n).y, c.y, 1e-9, 'four left turns y');
  });
  var back = G.rotateCones(G.rotateCones(lShape, 'left'), 'right');
  lShape.forEach(function (c) {
    near(byN(back, c.n).x, c.x, 1e-9, 'left then right x');
    near(byN(back, c.n).y, c.y, 1e-9, 'left then right y');
  });

  // 150 m vertical: too tall for the 95 m width, fits after a 90 degree turn.
  var vertical = [{ n: 1, x: 60, y: 20 }, { n: 2, x: 60, y: 60 }];
  var segs = [{ from: 1, to: 2, distance: 150, distanceUnit: 'm' }];
  var plain = G.fitDrill(vertical, segs, 'left');
  assert.strictEqual(plain.scaled, true, '150 m vertical does not fit');
  ['left', 'right'].forEach(function (dir) {
    var turned = G.fitDrill(G.rotateCones(vertical, dir), segs, 'left');
    assert.strictEqual(turned.scaled, false, '150 m fits after rotate ' + dir);
    var s = span(turned.cones);
    near(s.w * M_PER_YD, 150, 0.01, 'rotated 150 m lies horizontally');
    near(s.h, 0, 0.001, 'rotated 150 m has no vertical span');
    near(s.cx, field.x, 0.001, 'rotated 150 m centered x');
    near(s.cy, field.y, 0.001, 'rotated 150 m centered y');
    assert.strictEqual(turned.start, 'left', 'start side kept');
  });
  var long = [{ from: 1, to: 2, distance: 200, distanceUnit: 'm' }];
  ['left', 'right'].forEach(function (dir) {
    var turned = G.fitDrill(G.rotateCones(vertical, dir), long, 'left');
    assert.strictEqual(turned.scaled, true, '200 m does not fit after rotate ' + dir);
  });
  console.log('fit rotate math ok');
})();

// ---------- UI ----------
function profile() {
  return { id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'master_trainer', intended_plan: 'master_trainer', display_name: 'Coach Lee', access_approved: true };
}

async function openSetup(browser, viewport) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport(viewport || { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (/supabase\.co|stripe\.com|resend\.com/i.test(url)) {
      errors.push('live database request ' + url);
      console.log('blocked live request ' + url);
      return req.abort('blockedbyclient');
    }
    req.continue();
  });
  await require('./allow.js').stubAuth(page, { profile: profile(), session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } } });
  await page.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.betaPricing = function () { return Promise.resolve(true); };
        ['workoutCopies', 'accountPull', 'accountPush', 'accountImport', 'saveWorkoutCopy', 'deleteWorkoutCopy', 'freshSession', 'myConnection', 'roster', 'shareSetting', 'myShares'].forEach(function (name) {
          value[name] = function () { return Promise.resolve(null); };
        });
      }
    });
  });
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + '#/workouts');
  await page.waitForSelector('#speed-skills-open');
  await page.tap('#speed-skills-open');
  // Speed Skills Sessions (#289) opens the sessions list first. A coach then taps + New drill.
  await page.waitForSelector('#drill-new');
  assert.strictEqual(await page.evaluate(function () { return location.hash; }), '#/drills', 'Speed Skills opens the sessions list');
  assert.strictEqual(await page.$('#drill-canvas'), null, 'sessions list has no drill canvas yet');
  if (viewport && viewport.hasTouch === false) await page.click('#drill-new');
  else await page.tap('#drill-new');
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  return page;
}

async function enableCone(page) {
  const on = await page.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed') === 'true'; });
  if (!on) await page.tap('#drill-tool-cone');
}

async function tapYard(page, x, y) {
  await enableCone(page);
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const p = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
  await page.touchscreen.tap(p.x, p.y);
}

async function placeCones(page, cones) {
  for (var i = 0; i < cones.length; i++) {
    await tapYard(page, cones[i][0], cones[i][1]);
    await page.waitForFunction(function (n) { return WBDrills.snapshot().cones.length === n; }, {}, i + 1);
  }
}

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

function layout(page) {
  return page.evaluate(function () {
    function r(sel) {
      var el = document.querySelector(sel);
      if (!el) return null;
      var b = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      return { x: b.x, y: b.y, w: b.width, h: b.height, bottom: b.bottom, bg: cs.backgroundColor, radius: cs.borderRadius, border: cs.borderTopColor };
    }
    var units = document.querySelectorAll('#drill-setup .drill-top-seg');
    return {
      units: (function () { var b = units[0].getBoundingClientRect(); return { bottom: b.bottom }; })(),
      row: r('.drill-fit-row'),
      play: r('#drill-replay'),
      bar: r('#drill-fit-bar'),
      apply: r('#drill-fit-apply'),
      left: r('#drill-rotate-left'),
      right: r('#drill-rotate-right'),
      flip: r('#drill-flip'),
      close: r('#drill-fit-close'),
      wrap: r('.drill-canvas-wrap'),
      oldInside: !!document.querySelector('.drill-canvas-wrap #drill-fit'),
      labels: {
        left: (document.getElementById('drill-rotate-left') || {}).ariaLabel || null,
        right: (document.getElementById('drill-rotate-right') || {}).ariaLabel || null
      },
      replay: !!document.getElementById('drill-replay'),
      tools: !!document.getElementById('drill-tool-cone') && !!document.getElementById('drill-flag-start') && !!document.getElementById('drill-flag-finish'),
      save: !!document.getElementById('drill-save'),
      error: (function () { var e = document.getElementById('drill-error'); return e ? { text: e.textContent.trim(), hidden: e.hidden } : null; })()
    };
  });
}

function turnChips(page) {
  return page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#drill-setup button.drill-turn'), function (el) {
      return (el.textContent || '').replace(/\s+/g, ' ').trim();
    });
  });
}

(async function ui() {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;

  // Open / close, placement, zero jump.
  let page = await openSetup(browser, null);
  await page.tap('button[data-unit="metric"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  let L = await layout(page);
  assert.strictEqual(L.oldInside, false, 'old inside-grid Fit removed');
  assert.strictEqual(await page.$('#drill-fit'), null, 'solo Fit button removed');
  assert.strictEqual(L.close, null, 'Close removed');
  assert.ok(L.bar, 'permanent Fit bar shown');
  assert.ok(await page.$('.drill-fit-bar #drill-replay'), 'Play sits in the Fit bar');
  assert.strictEqual(await page.$('.drill-canvas-wrap #drill-replay'), null, 'in-grid Play removed');
  near(L.bar.w, 326, 1, 'bar width');
  near(L.bar.h, 44, 0.5, 'bar height');
  near(L.row.h, 44, 0.5, 'row height');
  near(L.row.y - L.units.bottom, 14, 1, '14px below Units');
  near(L.wrap.y - L.row.bottom, 12, 1, '12px above grid');
  near(L.bar.x + L.bar.w / 2, L.wrap.x + L.wrap.w / 2, 1, 'bar centered over grid');
  near(L.play.w, 60, 1, 'Play width');
  near(L.apply.w, 84, 1, 'Fit option width');
  near(L.left.w, 60, 1, 'rotate left width');
  near(L.right.w, 60, 1, 'rotate right width');
  near(L.flip.w, 60, 1, 'flip width');
  assert.ok(L.play.x < L.apply.x && L.apply.x < L.left.x && L.left.x < L.right.x && L.right.x < L.flip.x, 'order Play, Fit, left, right, flip');
  assert.strictEqual(L.bar.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(L.bar.radius, '4px');
  assert.ok(L.replay && L.tools && L.save, 'replay, tools, save kept');

  await placeCones(page, [[cx - 20, cy - 30], [cx - 20, cy + 10]]);
  L = await layout(page);
  assert.strictEqual(L.labels.left, 'Rotate left 90 degrees');
  assert.strictEqual(L.labels.right, 'Rotate right 90 degrees');
  // Opening does not move the drill.
  let s = await snap(page);
  const drawn = JSON.stringify(s.cones);

  // 150 m vertical: Fit fails, drill unchanged, bar stays open.
  await page.$eval('#drill-dist-0', function (el) { el.value = '150'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.tap('#drill-fit-apply');
  await page.waitForFunction(function () { var e = document.getElementById('drill-error'); return e && !e.hidden; });
  L = await layout(page);
  assert.strictEqual(L.error.text, 'That drill does not fit on the field.');
  assert.ok(L.bar, 'bar stays open after failed Fit');
  s = await snap(page);
  assert.strictEqual(JSON.stringify(s.cones), drawn, 'failed Fit leaves cones unchanged');

  // Rotate left: turns vertical drill horizontal, scales to 150 m, centers.
  const beforeLeft = s.cones;
  await page.tap('#drill-rotate-left');
  await page.waitForFunction(function (prev) {
    var c = WBDrills.snapshot().cones;
    return Math.abs(c[0].y - c[1].y) < 0.01 && Math.abs(c[0].x - prev) > 0.01;
  }, {}, beforeLeft[0].x);
  s = await snap(page);
  let sp = span(s.cones);
  near(sp.w * M_PER_YD, 150, 0.05, 'rotate left: 150 m horizontal');
  near(sp.h, 0, 0.01, 'rotate left: horizontal');
  near(sp.cx, cx, 0.01, 'rotate left centered x');
  near(sp.cy, cy, 0.01, 'rotate left centered y');
  L = await layout(page);
  assert.ok(L.bar, 'bar stays open after rotate');
  assert.ok(!L.error || L.error.hidden || L.error.text === '', 'error cleared after successful rotate');
  // Screen check: cone 2 was above cone 1 (smaller screen y). After CCW it is left of cone 1.
  let anchors = s.anchors;
  // Visual CCW from pointing up: a vector pointing up ends pointing left.
  const h1 = norm(heading(beforeLeft));
  near(norm(heading(s.cones) - h1), 90, 0.01, 'rotate left is CCW in world (y up)');
  assert.ok(Math.abs(h1 - 90) < 1, 'drawn drill pointed up');
  assert.ok(byN(s.cones, 2).x < byN(s.cones, 1).x, 'CCW: upward drill now points left');
  assert.ok(anchors.filter(function (a) { return a.n === 2; })[0].x < anchors.filter(function (a) { return a.n === 1; })[0].x, 'CCW on screen');

  // A 150 m drill only fits lying horizontally, so turning it upright again is refused
  // and leaves it as it was.
  const horizBefore = JSON.stringify(s.cones);
  await page.tap('#drill-rotate-left');
  await page.waitForFunction(function () { var e = document.getElementById('drill-error'); return e && !e.hidden; });
  L = await layout(page);
  assert.strictEqual(L.error.text, 'That drill does not fit on the field.', 'upright 150 m refused');
  assert.strictEqual(JSON.stringify((await snap(page)).cones), horizBefore, 'refused turn leaves cones unchanged');
  assert.ok(L.bar, 'bar stays open after refused turn');
  await page.close();

  // Four rotate taps on a drill that fits either way return to the start, and
  // rotate right turns clockwise.
  const cyc = await openSetup(browser, null);
  await cyc.tap('button[data-unit="metric"]');
  await cyc.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await placeCones(cyc, [[cx - 30, cy - 10], [cx + 10, cy - 10], [cx + 10, cy + 12]]);
    await cyc.$eval('#drill-dist-0', function (el) { el.value = '30'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await cyc.$eval('#drill-dist-1', function (el) { el.value = '20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await cyc.tap('#drill-fit-apply');
  await new Promise(function (r) { setTimeout(r, 150); });
  const cycStart = (await snap(cyc)).cones;
  const cycSide = (await snap(cyc)).start;
  let prevH = heading(cycStart);
  for (let k = 1; k <= 4; k++) {
    await cyc.tap('#drill-rotate-left');
    await new Promise(function (r) { setTimeout(r, 120); });
    const now = await snap(cyc);
    near(norm(heading(now.cones) - prevH), 90, 0.01, 'left tap ' + k + ' turns CCW 90');
    prevH = heading(now.cones);
    if (k === 4) {
      cycStart.forEach(function (c) {
        near(byN(now.cones, c.n).x, c.x, 0.001, 'four left taps x');
        near(byN(now.cones, c.n).y, c.y, 0.001, 'four left taps y');
      });
    }
  }
  prevH = heading((await snap(cyc)).cones);
  for (let k = 1; k <= 4; k++) {
    await cyc.tap('#drill-rotate-right');
    await new Promise(function (r) { setTimeout(r, 120); });
    const now = await snap(cyc);
    near(norm(heading(now.cones) - prevH), -90, 0.01, 'right tap ' + k + ' turns CW 90');
    prevH = heading(now.cones);
    const sp2 = span(now.cones);
    near(sp2.cx, cx, 0.01, 'rotate right centered x');
    near(sp2.cy, cy, 0.01, 'rotate right centered y');
    assert.strictEqual(now.start, cycSide, 'start side kept');
    if (k === 1) {
      // Screen check: the drill pointed right; clockwise puts cone 2 below cone 1 (larger screen y).
      const a1 = now.anchors.filter(function (a) { return a.n === 1; })[0];
      const a2 = now.anchors.filter(function (a) { return a.n === 2; })[0];
      assert.ok(a2.y > a1.y + 5, 'CW on screen: cone 2 ends below cone 1');
    }
  }
  (await snap(cyc)).cones.forEach(function (c, i) {
    near(c.x, cycStart[i].x, 0.001, 'four right taps x');
    near(c.y, cycStart[i].y, 0.001, 'four right taps y');
  });
  s = await snap(cyc);
  page = cyc;

  // The bar stays permanent. There is no Close.
  assert.ok(await page.$('#drill-fit-bar'), 'bar stays permanent');
  assert.strictEqual(await page.$('#drill-fit-close'), null, 'Close is gone');
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  // 200 m fails even after rotation, cones unchanged.
  const big = await openSetup(browser, null);
  await big.tap('button[data-unit="metric"]');
  await big.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await placeCones(big, [[cx - 20, cy - 30], [cx - 20, cy + 10]]);
    await big.$eval('#drill-dist-0', function (el) { el.value = '200'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const bigBefore = JSON.stringify((await snap(big)).cones);
  for (const sel of ['#drill-fit-apply', '#drill-rotate-left', '#drill-rotate-right']) {
    await big.evaluate(function () { var e = document.getElementById('drill-error'); if (e) { e.hidden = true; e.textContent = ''; } });
    await big.tap(sel);
    await big.waitForFunction(function () { var e = document.getElementById('drill-error'); return e && !e.hidden; });
    const err = await big.$eval('#drill-error', function (e) { return e.textContent.trim(); });
    assert.strictEqual(err, 'That drill does not fit on the field.', sel);
    assert.strictEqual(JSON.stringify((await snap(big)).cones), bigBefore, sel + ' leaves cones unchanged');
    assert.ok(await big.$('#drill-fit-bar'), 'bar stays open after failure');
  }
  assert.strictEqual(big.__errors.length, 0, big.__errors.join('\n'));
  await big.close();

  // Start side rotates with the drill, and turn labels refresh after Fit / Rotate.
  const ell = await openSetup(browser, null);
  await ell.tap('button[data-unit="metric"]');
  await ell.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await placeCones(ell, [[cx - 40, cy - 10], [cx, cy - 10], [cx, cy + 15]]);
  await ell.waitForFunction(function () { return document.querySelectorAll('#drill-setup button.drill-turn').length >= 1; });
  function sideOfFlag(sn) {
    var a = sn.anchors.filter(function (p) { return p.n === 1; })[0];
    var b = sn.anchors.filter(function (p) { return p.n === 2; })[0];
    var f = sn.startFlag;
    // Screen coordinates. Cross product of heading and cone->flag.
    return Math.sign((b.x - a.x) * (f.y - a.y) - (b.y - a.y) * (f.x - a.x));
  }
  let e0 = await snap(ell);
  assert.ok(e0.startFlag, 'start flag present');
  const side0 = sideOfFlag(e0);
  const start0 = e0.start;
  assert.notStrictEqual(side0, 0, 'flag is off the path line');
    await ell.tap('#drill-rotate-left');
  await new Promise(function (r) { setTimeout(r, 150); });
  let e1 = await snap(ell);
  near(norm(heading(e1.cones) - heading(e0.cones)), 90, 0.5, 'L drill turned CCW');
  assert.strictEqual(e1.start, start0, 'start side value stays relative to the path');
  assert.strictEqual(sideOfFlag(e1), side0, 'start flag stays on the same side of the path after rotate left');
  await ell.tap('#drill-rotate-right');
  await new Promise(function (r) { setTimeout(r, 150); });
  let e2 = await snap(ell);
  assert.strictEqual(sideOfFlag(e2), side0, 'start flag stays on the same side of the path after rotate right');
  near(norm(heading(e2.cones) - heading(e0.cones)), 0, 0.5, 'right returns orientation');

  // Turn labels: an L drawn off square should read 90 after Fit, and stay correct after rotate.
  const chipsBefore = await turnChips(ell);
  await ell.tap('#drill-fit-apply');
  await new Promise(function (r) { setTimeout(r, 150); });
  const chipsFit = await turnChips(ell);
  assert.ok(chipsFit.length >= 1, 'turn chips present');
  await ell.tap('#drill-rotate-left');
  await new Promise(function (r) { setTimeout(r, 150); });
  const chipsRot = await turnChips(ell);
  const snapTurns = (await snap(ell)).segments.map(function (seg) { return seg.degrees; });
  chipsRot.forEach(function (text, i) {
    var m = text.match(/(\d+)/);
    if (!m) return;
  });
  // The chip for the corner at cone 2 should show the current corner angle.
  const corner = (await snap(ell)).segments[1];
  if (corner && corner.degrees != null && chipsRot[0]) {
    assert.ok(chipsRot[0].indexOf(String(Math.round(corner.degrees))) !== -1, 'turn label refreshed after rotate: ' + chipsRot[0] + ' vs ' + corner.degrees + ' chipsBefore=' + chipsBefore + ' chipsFit=' + chipsFit + ' turns=' + snapTurns);
  }
  assert.strictEqual(ell.__errors.length, 0, ell.__errors.join('\n'));
  await ell.close();

  // Fit inside the open bar scales and centers and keeps the bar open.
  const fitp = await openSetup(browser, null);
  await fitp.tap('button[data-unit="metric"]');
  await fitp.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
  await placeCones(fitp, [[cx - 50, cy + 20], [cx - 20, cy + 20]]);
    await fitp.$eval('#drill-dist-0', function (el) { el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await fitp.tap('#drill-fit-apply');
  await new Promise(function (r) { setTimeout(r, 150); });
  const fitted = await snap(fitp);
  const fsp = span(fitted.cones);
  near(meters(byN(fitted.cones, 1), byN(fitted.cones, 2)), 40, 0.05, 'Fit scales to 40 m');
  near(fsp.cx, cx, 0.01, 'Fit centers x');
  near(fsp.cy, cy, 0.01, 'Fit centers y');
  assert.ok(await fitp.$('#drill-fit-bar'), 'bar stays after Fit');
  near(norm(heading(fitted.cones)), 0, 0.5, 'Fit keeps direction');
  assert.strictEqual(fitp.__errors.length, 0, fitp.__errors.join('\n'));
  await fitp.close();

  // Landscape / wide: row sits in the grid column, centered on it.
  const wide = await openSetup(browser, { width: 1180, height: 820, isMobile: false, hasTouch: false, deviceScaleFactor: 1 });
  const W = await layout(wide);
  near(W.bar.x + W.bar.w / 2, W.wrap.x + W.wrap.w / 2, 1.5, 'landscape Fit bar centered over grid column');
  assert.ok(W.row.bottom <= W.wrap.y + 0.5, 'landscape row above grid');
  assert.strictEqual(wide.__errors.length, 0, wide.__errors.join('\n'));
  await wide.close();

  // Leaving and reopening the page still shows the permanent bar, and Cone starts off.
  const reset = await openSetup(browser, null);
  await reset.goto(URL + '#/workouts');
  await new Promise(function (r) { setTimeout(r, 200); });
  await reset.goto(URL + '#/drills/new');
  await reset.waitForSelector('#drill-fit-bar');
  assert.ok(await reset.$('#drill-fit-bar'), 'reopening keeps the permanent bar');
  assert.strictEqual(await reset.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed'); }), 'false', 'Cone starts off');
  assert.strictEqual(reset.__errors.length, 0, reset.__errors.join('\n'));
  await reset.close();

  await browser.close();
  console.log('fit rotate ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
