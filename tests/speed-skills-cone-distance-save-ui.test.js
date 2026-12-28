// Speed Skills setup: auto-filled distances and Save keeps the rotated view.
// node tests/speed-skills-cone-distance-save-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';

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

function heading(cones) {
  var a = cones.filter(function (c) { return c.n === 1; })[0];
  var b = cones.filter(function (c) { return c.n === 2; })[0];
  return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
}
function norm(deg) {
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}
function byN(cones, n) {
  return cones.filter(function (c) { return c.n === n; })[0];
}
function formatNum(n) {
  // Auto-filled cone distances round to at most 1 decimal, dropping a trailing .0.
  return String(Math.round(n * 10) / 10);
}
function measured(cones, from, to, unit) {
  return formatNum(G.distance(byN(cones, from), byN(cones, to), unit));
}

async function openSetup(browser, hash) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: profile(),
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } }
  });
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
        var source = [];
        window.__drillRows = source;
        value.drills = function () {
          return Promise.resolve(JSON.parse(JSON.stringify(source)));
        };
        value.saveDrill = function (row) {
          window.__drillSaves = window.__drillSaves || [];
          window.__drillSaves.push(JSON.parse(JSON.stringify(row)));
          var copy = JSON.parse(JSON.stringify(row));
          if (!copy.id) {
            copy.id = 'dddddddd-dddd-4ddd-8ddd-' + String(source.length + 1).padStart(12, '0');
            copy.sort_order = source.length;
            copy.created_at = '2026-12-27T00:00:00Z';
            source.push(copy);
          } else {
            var found = false;
            source.forEach(function (item, index) {
              if (item.id === copy.id) {
                copy.sort_order = item.sort_order;
                copy.created_at = item.created_at;
                source[index] = copy;
                found = true;
              }
            });
            if (!found) source.push(copy);
          }
          copy.updated_at = '2026-12-27T01:00:00Z';
          return Promise.resolve(JSON.parse(JSON.stringify(copy)));
        };
      }
    });
  });
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + (hash || '#/drills/new'));
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0;
  });
  return page;
}

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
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

async function dragCone(page, n, x, y) {
  await enableCone(page);
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const before = await page.evaluate(function (n) {
    var cone = WBDrills.snapshot().cones.filter(function (c) { return c.n === n; })[0];
    return { x: cone.x, y: cone.y, point: WBDrills.yardToClient(cone.x, cone.y) };
  }, n);
  const to = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
  await page.touchscreen.touchStart(before.point.x, before.point.y);
  for (var step = 1; step <= 6; step++) {
    await page.touchscreen.touchMove(
      before.point.x + (to.x - before.point.x) * step / 6,
      before.point.y + (to.y - before.point.y) * step / 6
    );
  }
  await page.touchscreen.touchEnd();
  await page.waitForFunction(function (n, x, y) {
    var cone = WBDrills.snapshot().cones.filter(function (c) { return c.n === n; })[0];
    return cone && (Math.abs(cone.x - x) > 0.4 || Math.abs(cone.y - y) > 0.4);
  }, {}, n, before.x, before.y);
}

async function distValues(page) {
  return page.$$eval('input.drill-dist', function (nodes) {
    return nodes.map(function (el) { return el.value; });
  });
}

async function typeDistance(page, index, value) {
  await page.$eval('#drill-dist-' + index, function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.evaluate(function (index) {
    var el = document.getElementById('drill-dist-' + index);
    el.focus();
    el.select();
  }, index);
  await page.keyboard.type(String(value));
}

async function nameDrill(page, name) {
  await page.tap('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.type('#drill-name-input', name);
  await page.keyboard.press('Enter');
  await page.waitForFunction(function (name) { return WBDrills.snapshot().name === name; }, {}, name);
}

async function saveAndWait(page) {
  const before = await page.evaluate(function () { return (window.__drillSaves || []).length; });
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function (before) {
    return window.__drillSaves && window.__drillSaves.length === before + 1
      && location.hash.indexOf('/setup') !== -1
      && document.getElementById('drill-canvas')
      && WBDrills.snapshot() && WBDrills.snapshot().zoom > 0;
  }, {}, before);
  return page.evaluate(function () { return window.__drillSaves[window.__drillSaves.length - 1]; });
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;

  try {
    // Yards: placing cone 2 fills the first distance box, and it stays editable.
    let page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 24, cy], [cx + 8, cy]]);
    let s = await snap(page);
    let boxes = await distValues(page);
    assert.strictEqual(boxes.length, 1);
    assert.strictEqual(boxes[0], measured(s.cones, 1, 2, 'yd'), 'yard placement fills the measured distance');
    assert.strictEqual(s.segments[0].distanceText, boxes[0]);
    assert.strictEqual(await page.$eval('.drill-meters', function (el) { return el.textContent; }), 'Yards');
    assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.readOnly || el.disabled; }), false);

    await tapYard(page, cx + 8, cy + 22);
    await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 3; });
    s = await snap(page);
    boxes = await distValues(page);
    assert.strictEqual(boxes[1], measured(s.cones, 2, 3, 'yd'), 'placing cone 3 fills the new leg');
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'auto-filled placement distance has at most 1 decimal and no trailing .0: ' + value);
    });

    // Tap the auto-filled box (do not pre-select) and type 15. The tap should
    // highlight the number so 15 replaces it instead of appending (301).
    await page.$eval('#drill-dist-0', function (el) { el.scrollIntoView({ block: 'center' }); });
    const beforeTap = (await distValues(page))[0];
    await page.tap('#drill-dist-0');
    const selection = await page.$eval('#drill-dist-0', function (el) {
      return { start: el.selectionStart, end: el.selectionEnd, len: String(el.value).length, value: el.value, active: document.activeElement === el };
    });
    assert.strictEqual(selection.active, true, 'tapping the distance box focuses it');
    assert.strictEqual(selection.value, beforeTap);
    assert.strictEqual(selection.start, 0, 'tap selects from the start of the distance');
    assert.strictEqual(selection.end, selection.len, 'tap selects the whole distance');
    await page.keyboard.type('15');
    assert.strictEqual((await distValues(page))[0], '15', 'typing 15 after tapping an auto-filled distance replaces it');
    await page.evaluate(function () { document.activeElement.blur(); });


    const beforeDrag = boxes.slice();
    await dragCone(page, 2, cx + 18, cy + 6);
    s = await snap(page);
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], measured(s.cones, 1, 2, 'yd'), 'dragging cone 2 updates 1→2');
    assert.strictEqual(boxes[1], measured(s.cones, 2, 3, 'yd'), 'dragging cone 2 updates 2→3');
    assert.notStrictEqual(boxes[0], beforeDrag[0]);
    assert.notStrictEqual(boxes[1], beforeDrag[1]);
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'auto-filled drag distance has at most 1 decimal and no trailing .0: ' + value);
    });
    assert.ok(boxes.some(function (value) { return value.indexOf('.') !== -1; }), 'a dragged diagonal keeps one decimal: ' + boxes.join(', '));

    // A mouse click on the dragged auto-filled box also selects the whole number,
    // so typing 15 replaces it instead of appending.
    await page.$eval('#drill-dist-1', function (el) { el.scrollIntoView({ block: 'center' }); });
    const clickBox = await (await page.$('#drill-dist-1')).boundingBox();
    await page.mouse.click(clickBox.x + clickBox.width / 2, clickBox.y + clickBox.height / 2);
    const clickSel = await page.$eval('#drill-dist-1', function (el) {
      return { start: el.selectionStart, end: el.selectionEnd, len: String(el.value).length };
    });
    assert.strictEqual(clickSel.start, 0, 'click selects from the start of the distance');
    assert.strictEqual(clickSel.end, clickSel.len, 'click selects the whole distance');
    await page.keyboard.type('15');
    assert.strictEqual((await distValues(page))[1], '15', 'typing 15 after clicking an auto-filled distance replaces it');
    await page.evaluate(function () { document.activeElement.blur(); });

    await typeDistance(page, 0, '12');
    await typeDistance(page, 1, '9');
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '12', 'manual yard edit is kept');
    assert.strictEqual(boxes[1], '9');
    await page.tap('#drill-fit-apply');
    await page.waitForFunction(function () {
      var snap = WBDrills.snapshot();
      return Math.abs(WBDrillMath.yardsBetween(snap.cones[0], snap.cones[1]) - 12) < 0.05;
    });
    s = await snap(page);
    assert.ok(Math.abs(G.yardsBetween(byN(s.cones, 2), byN(s.cones, 3)) - 9) < 0.05, 'Fit uses the typed distances');
    await nameDrill(page, 'Yard fill');
    let saved = await saveAndWait(page);
    assert.strictEqual(saved.data.segments[0].distance, 12);
    assert.strictEqual(saved.data.segments[1].distance, 9);
    assert.strictEqual((await snap(page)).segments[0].distanceText, '12');
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();

    // Meters: placement and a multi-leg drag fill Meter boxes.
    page = await openSetup(browser, '#/drills/new');
    await page.tap('button[data-unit="metric"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
    await placeCones(page, [[cx - 22, cy - 8], [cx + 10, cy - 8], [cx + 10, cy + 16]]);
    s = await snap(page);
    boxes = await distValues(page);
    assert.strictEqual(await page.$eval('.drill-meters', function (el) { return el.textContent; }), 'Meters');
    assert.strictEqual(boxes[0], measured(s.cones, 1, 2, 'm'), 'meter placement fills cone 2');
    assert.strictEqual(boxes[1], measured(s.cones, 2, 3, 'm'), 'meter placement fills cone 3');
    await dragCone(page, 2, cx + 20, cy);
    s = await snap(page);
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], measured(s.cones, 1, 2, 'm'), 'meter drag updates 1→2');
    assert.strictEqual(boxes[1], measured(s.cones, 2, 3, 'm'), 'meter drag updates 2→3');
    await typeDistance(page, 1, '7.5');
    assert.strictEqual((await distValues(page))[1], '7.5', 'manual meter edit is kept');
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();

    // Return lap: dragging a shared cone updates the revisit row too.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 20, cy], [cx + 16, cy]]);
    await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('#drill-add-lap');
    await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
    await dragCone(page, 2, cx + 24, cy + 8);
    s = await snap(page);
    boxes = await distValues(page);
    assert.strictEqual(s.segments[1].from, 2);
    assert.strictEqual(s.segments[1].to, 1);
    assert.strictEqual(boxes[0], measured(s.cones, 1, 2, 'yd'));
    assert.strictEqual(boxes[1], measured(s.cones, 2, 1, 'yd'), 'return row updates with the dragged cone');
    await page.close();

    // Shortening a hurdle leg by dragging still drops hurdles that no longer fit.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 28, cy], [cx + 20, cy]]);
    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="hurdle"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const hurdleTap = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var a = snap.anchors.filter(function (c) { return c.n === 1; })[0];
      var b = snap.anchors.filter(function (c) { return c.n === 2; })[0];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    });
    const canvasBox = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { left: r.left, top: r.top };
    });
    await page.touchscreen.tap(canvasBox.left + hurdleTap.x, canvasBox.top + hurdleTap.y);
    await page.waitForFunction(function () {
      var spots = WBDrills.snapshot().segments[0].eventSpots;
      return spots && spots.length === 1;
    });
    await dragCone(page, 2, cx - 24, cy);
    const afterShort = await page.evaluate(function () {
      var note = document.getElementById('drill-hurdle-note');
      return {
        spots: WBDrills.snapshot().segments[0].eventSpots || [],
        note: note ? note.textContent : '',
        hidden: note ? note.hidden : true,
        dist: document.getElementById('drill-dist-0').value
      };
    });
    assert.strictEqual(afterShort.spots.length, 0, 'shortened leg drops the hurdle');
    assert.ok(!afterShort.hidden, 'red hurdle note is shown');
    assert.ok(afterShort.note.indexOf('no longer fit') !== -1, afterShort.note);
    s = await snap(page);
    assert.strictEqual(afterShort.dist, measured(s.cones, 1, 2, 'yd'), 'shortened leg also refills the distance');
    await page.close();

    // Save keeps 90° turns, freehand heading, start side, and hurdles.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 24, cy - 10], [cx + 12, cy - 10], [cx + 12, cy + 16]]);
    await page.click('[data-event-icon="0"]');
    await page.waitForSelector('#drill-sheet');
    await page.click('[data-event-pick="hurdle"]');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
    const mid = await page.evaluate(function () {
      var snap = WBDrills.snapshot();
      var a = snap.anchors.filter(function (c) { return c.n === 1; })[0];
      var b = snap.anchors.filter(function (c) { return c.n === 2; })[0];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    });
    const canvas2 = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { left: r.left, top: r.top };
    });
    await page.touchscreen.tap(canvas2.left + mid.x, canvas2.top + mid.y);
    await page.waitForFunction(function () {
      var spots = WBDrills.snapshot().segments[0].eventSpots;
      return spots && spots.length === 1;
    });
    const startSide = (await snap(page)).start;
    const beforeTurn = heading((await snap(page)).cones);
    await page.tap('#drill-rotate-left');
    await page.waitForFunction(function (prev) {
      var cones = WBDrills.snapshot().cones;
      var a = cones.filter(function (c) { return c.n === 1; })[0];
      var b = cones.filter(function (c) { return c.n === 2; })[0];
      var now = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      var delta = now - prev;
      while (delta > 180) delta -= 360;
      while (delta <= -180) delta += 360;
      return Math.abs(delta) > 45;
    }, {}, beforeTurn);
    s = await snap(page);
    const turnedHeading = heading(s.cones);
    await nameDrill(page, 'Left turn');
    saved = await saveAndWait(page);
    assert.ok(Math.abs(norm(heading(saved.data.cones) - turnedHeading)) < 1, 'save keeps the left-turned heading');
    assert.strictEqual(saved.data.start, startSide);
    assert.strictEqual(saved.data.segments[0].eventIcon, 'hurdle');
    assert.ok(saved.data.segments[0].eventSpots && saved.data.segments[0].eventSpots.length === 1);
    s = await snap(page);
    assert.ok(Math.abs(norm(heading(s.cones) - turnedHeading)) < 1, 'reopened drill keeps the left-turned heading');
    assert.strictEqual(s.start, startSide);
    assert.strictEqual(s.segments[0].eventIcon, 'hurdle');
    assert.ok(s.segments[0].eventSpots && s.segments[0].eventSpots.length === 1);
    await page.close();

    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 20, cy], [cx + 16, cy]]);
    await page.tap('#drill-rotate-right');
    await page.tap('#drill-rotate-right');
    await new Promise(function (r) { setTimeout(r, 150); });
    s = await snap(page);
    const twoRight = heading(s.cones);
    await nameDrill(page, 'Two right');
    saved = await saveAndWait(page);
    assert.ok(Math.abs(norm(heading(saved.data.cones) - twoRight)) < 1, 'two right turns stay after Save');
    s = await snap(page);
    assert.ok(Math.abs(norm(heading(s.cones) - twoRight)) < 1, 'two right turns stay after reopen');
    await page.close();

    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 20, cy], [cx + 16, cy]]);
    await page.tap('#drill-rotate-left');
    await page.tap('#drill-rotate-left');
    await page.tap('#drill-rotate-left');
    await new Promise(function (r) { setTimeout(r, 150); });
    s = await snap(page);
    const threeLeft = heading(s.cones);
    await nameDrill(page, 'Three left');
    saved = await saveAndWait(page);
    assert.ok(Math.abs(norm(heading(saved.data.cones) - threeLeft)) < 1, 'three left turns stay after Save');
    await page.close();

    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 18, cy - 12], [cx + 14, cy + 12]]);
    s = await snap(page);
    const freehand = heading(s.cones);
    assert.ok(Math.abs(norm(freehand)) > 5, 'freehand drill is not axis-aligned');
    await nameDrill(page, 'Freehand');
    saved = await saveAndWait(page);
    assert.ok(Math.abs(norm(heading(saved.data.cones) - freehand)) < 1, 'freehand heading stays after Save');
    s = await snap(page);
    assert.ok(Math.abs(norm(heading(s.cones) - freehand)) < 1, 'freehand heading stays after reopen');
    await page.close();

    // An upright drill longer than the 95 m width is rejected on Save.
    page = await openSetup(browser, '#/drills/new');
    await page.tap('button[data-unit="metric"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
    await placeCones(page, [[cx, cy - 28], [cx, cy + 28]]);
    await typeDistance(page, 0, '100');
    await nameDrill(page, 'Too tall');
    await page.evaluate(function () { document.getElementById('drill-save').click(); });
    await page.waitForFunction(function () {
      var e = document.getElementById('drill-error');
      return e && !e.hidden;
    });
    const err = await page.$eval('#drill-error', function (el) { return el.textContent.trim(); });
    assert.strictEqual(err, 'That drill does not fit on the field.');
    assert.strictEqual(await page.evaluate(function () { return (window.__drillSaves || []).length; }), 0);
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();


    // Closed return: dragged cones keep 1-decimal boxes, and Fit/Save use the real gap.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 22, cy - 4], [cx + 18, cy - 4], [cx + 4, cy + 22]]);
    async function dragConeMouse(n, x, y) {
      await enableCone(page);
      await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
      const from = await page.evaluate(function (n) {
        var cone = WBDrills.snapshot().cones.filter(function (c) { return c.n === n; })[0];
        return WBDrills.yardToClient(cone.x, cone.y);
      }, n);
      const to = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (var step = 1; step <= 16; step++) {
        await page.mouse.move(from.x + (to.x - from.x) * step / 16, from.y + (to.y - from.y) * step / 16);
      }
      await page.mouse.up();
      await new Promise(function (resolve) { setTimeout(resolve, 250); });
    }
    s = await snap(page);
    let c1 = byN(s.cones, 1);
    await dragConeMouse(2, c1.x + 7, c1.y);
    s = await snap(page);
    let c2 = byN(s.cones, 2);
    const rad = 52.5 * Math.PI / 180;
    await dragConeMouse(3, c2.x + 7.25 * Math.cos(rad), c2.y + 7.25 * Math.sin(rad));
    await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('#drill-add-lap');
    await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 3; });
    s = await snap(page);
    boxes = await distValues(page);
    assert.deepStrictEqual(s.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 3], [3, 1]]);
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'closed-return auto distance stays at most 1 decimal: ' + value);
    });
    const closedMeasured = s.segments.map(function (seg) {
      return G.distance(byN(s.cones, seg.from), byN(s.cones, seg.to), 'yd');
    });
    const closedRounded = closedMeasured.map(function (n) { return Math.round(n * 10) / 10; });
    const roundedClosed = G.fitDrill(s.cones, s.segments.map(function (seg, i) {
      return { from: seg.from, to: seg.to, distance: closedRounded[i], distanceUnit: 'yd' };
    }), s.start || 'right');
    assert.strictEqual(roundedClosed.mismatch, true, 'this closed return would fail if Fit used the rounded boxes');
    assert.ok(closedMeasured.some(function (n, i) { return Math.abs(n - closedRounded[i]) > 0.02; }), 'dragged closed return has rounding drift');

    async function errorText() {
      return page.$eval('#drill-error', function (el) { return { hidden: el.hidden, text: (el.textContent || '').trim() }; });
    }
    async function tapFit() {
      await page.$eval('#drill-fit-apply', function (el) { el.scrollIntoView({ block: 'center' }); });
      await page.tap('#drill-fit-apply');
      await new Promise(function (resolve) { setTimeout(resolve, 300); });
    }
    await tapFit();
    let fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'closed return with auto-filled distances passes Fit: ' + fitErr.text);
    assert.notStrictEqual(fitErr.text, 'That return does not match the cones.');

    await page.$eval('button[data-unit="metric"]', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('button[data-unit="metric"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
    boxes = await distValues(page);
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'unit switch keeps 1-decimal auto distances: ' + value);
    });
    await tapFit();
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'closed return still passes Fit after switching to meters: ' + fitErr.text);
    await page.tap('button[data-unit="imperial"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
    await tapFit();
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'closed return still passes Fit after switching back to yards: ' + fitErr.text);

    await page.$eval('#drill-rotate-left', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('#drill-rotate-left');
    await new Promise(function (resolve) { setTimeout(resolve, 300); });
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'closed return still passes after rotate: ' + fitErr.text);
    boxes = await distValues(page);
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'rotate keeps 1-decimal auto distances: ' + value);
    });

    await nameDrill(page, 'Closed return');
    const closedSaved = await saveAndWait(page);
    assert.ok(closedSaved && closedSaved.data && closedSaved.data.segments.length === 3, 'closed return saves');
    boxes = await distValues(page);
    boxes.forEach(function (value) {
      assert.ok(/^\d+(\.\d)?$/.test(value), 'reopened closed return shows at most 1 decimal: ' + value);
    });
    await tapFit();
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'reopened closed return still passes Fit: ' + fitErr.text);

    await typeDistance(page, 2, '4');
    await page.evaluate(function () { if (document.activeElement) document.activeElement.blur(); });
    await tapFit();
    fitErr = await errorText();
    assert.strictEqual(fitErr.text, 'That return does not match the cones.', 'a manually typed impossible return still fails Fit');
    await page.evaluate(function () { document.getElementById('drill-save').click(); });
    await page.waitForFunction(function () {
      var e = document.getElementById('drill-error');
      return e && !e.hidden && e.textContent.indexOf('does not match') !== -1;
    });
    fitErr = await errorText();
    assert.strictEqual(fitErr.text, 'That return does not match the cones.', 'a manually typed impossible return still fails Save');
    await page.close();

    // Tiny leg: dragging connected cones closer than 0.05 yards shows 0.1, not 0.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 20, cy], [cx + 16, cy]]);
    s = await snap(page);
    c1 = byN(s.cones, 1);
    await dragConeMouse(2, c1.x + 1.2, c1.y);
    await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
    const canvasRect = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const pinch = await page.target().createCDPSession();
    const midX = canvasRect.x + canvasRect.w / 2;
    const midY = canvasRect.y + canvasRect.h / 2;
    for (var round = 0; round < 3; round++) {
      await pinch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: midX - 15, y: midY }, { x: midX + 15, y: midY }] });
      for (var i = 1; i <= 10; i++) {
        var spread = 15 + i * 14;
        await pinch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: midX - spread, y: midY }, { x: midX + spread, y: midY }] });
      }
      await pinch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await new Promise(function (resolve) { setTimeout(resolve, 150); });
    }
    const coneOn = await page.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed') === 'true'; });
    if (coneOn) await page.tap('#drill-tool-cone');
    await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
    const rectPan = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const conePt = await page.evaluate(function () {
      var c = WBDrills.snapshot().cones.filter(function (cone) { return cone.n === 1; })[0];
      return WBDrills.yardToClient(c.x, c.y);
    });
    const panStartX = rectPan.x + 30;
    const panStartY = rectPan.y + rectPan.h / 2;
    await page.mouse.move(panStartX, panStartY);
    await page.mouse.down();
    await page.mouse.move(panStartX + (rectPan.x + rectPan.w / 2 - conePt.x), panStartY + (rectPan.y + rectPan.h / 2 - conePt.y), { steps: 12 });
    await page.mouse.up();
    await new Promise(function (resolve) { setTimeout(resolve, 200); });
    s = await snap(page);
    c1 = byN(s.cones, 1);
    await dragConeMouse(2, c1.x + 0.03, c1.y);
    s = await snap(page);
    boxes = await distValues(page);
    const tinyMeasured = G.distance(byN(s.cones, 1), byN(s.cones, 2), 'yd');
    assert.ok(tinyMeasured > 0 && tinyMeasured < 0.05, 'connected cones were dragged closer than 0.05 yards: ' + tinyMeasured);
    assert.notStrictEqual(boxes[0], '0', 'tiny leg does not auto-fill 0');
    assert.strictEqual(boxes[0], '0.1', 'tiny positive leg shows 0.1');
    await tapFit();
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'tiny auto-filled leg passes Fit: ' + fitErr.text);
    assert.notStrictEqual(fitErr.text, 'Enter a valid distance.');
    await nameDrill(page, 'Tiny leg');
    const tinySaved = await saveAndWait(page);
    assert.ok(tinySaved && tinySaved.data.segments[0].distance > 0, 'tiny auto-filled leg saves its measured length');
    assert.ok(tinySaved.data.segments[0].distance < 0.05, 'saved tiny leg keeps the real short length');
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '0.1', 'reopened tiny leg still shows 0.1, not 0');
    await tapFit();
    fitErr = await errorText();
    assert.ok(fitErr.hidden || fitErr.text === '', 'reopened tiny leg passes Fit: ' + fitErr.text);
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();

    // Distance boxes allow at most 1 decimal. Typing or pasting 10.25 stops at 10.2.
    page = await openSetup(browser, '#/drills/new');
    await placeCones(page, [[cx - 16, cy], [cx + 16, cy]]);
    await typeDistance(page, 0, '10.25');
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '10.2', 'typing 10.25 caps at 10.2: ' + boxes[0]);
    await page.evaluate(function () {
      var el = document.getElementById('drill-dist-0');
      el.focus();
      el.select();
      el.value = '10.25';
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: '10.25' }));
    });
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '10.2', 'pasting 10.25 caps at 10.2: ' + boxes[0]);

    await typeDistance(page, 0, '10.5');
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '10.5', 'a typed 1-decimal distance stays 10.5: ' + boxes[0]);
    await page.$eval('button[data-unit="metric"]', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('button[data-unit="metric"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'metric'; });
    boxes = await distValues(page);
    assert.ok(/^\d+(\.\d)?$/.test(boxes[0]), 'yards to meters shows at most 1 decimal: ' + boxes[0]);
    assert.strictEqual(boxes[0], '9.6', '10.5 yd converts to 9.6 m: ' + boxes[0]);
    await page.tap('button[data-unit="imperial"]');
    await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
    boxes = await distValues(page);
    assert.ok(/^\d+(\.\d)?$/.test(boxes[0]), 'meters to yards shows at most 1 decimal: ' + boxes[0]);
    await nameDrill(page, 'Typed tenth');
    const typedSaved = await saveAndWait(page);
    assert.ok(typedSaved && typedSaved.data.segments[0], 'typed 1-decimal distance saves');
    boxes = await distValues(page);
    assert.strictEqual(boxes[0], '10.5', 'typed 10.5 reopens unchanged: ' + boxes[0]);
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();

    // An older saved manual distance with 2 decimals stays readable and does not break setup.
    page = await openSetup(browser, '#/drills/new');
    await page.evaluate(function () {
      window.__drillRows.push({
        id: 'dddddddd-dddd-4ddd-8ddd-000000000274',
        name: 'Older decimals',
        unit: 'imperial',
        sort_order: 8,
        created_at: '2026-12-06T00:00:09Z',
        updated_at: '2026-12-06T01:00:00Z',
        data: {
          start: 'right',
          cones: [{ n: 1, x: 20, y: 27.5 }, { n: 2, x: 50, y: 27.5 }],
          segments: [{ from: 1, to: 2, distance: 10.25, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }]
        }
      });
      location.hash = '#/drills/dddddddd-dddd-4ddd-8ddd-000000000274/setup';
    });
    await page.waitForSelector('#drill-dist-0');
    await page.waitForFunction(function () { return WBDrills.snapshot() && WBDrills.snapshot().name === 'Older decimals'; });
    const older = await page.evaluate(function () {
      var err = document.getElementById('drill-error');
      return {
        value: document.getElementById('drill-dist-0').value,
        error: err ? { hidden: err.hidden, text: (err.textContent || '').trim() } : null
      };
    });
    assert.ok(older.value === '10.25' || older.value === '10.3' || older.value === '10.2', 'older saved distance stays a readable number: ' + older.value);
    assert.ok(!older.error || older.error.hidden || older.error.text === '', 'older saved distance does not show an error: ' + (older.error && older.error.text));
    assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
    await page.close();

    console.log('speed skills cone distance and save heading ui ok');
  } finally {
    await browser.close();
  }
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
