// Drill setup on a phone. No network and no live database.
// node tests/drill-setup-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.env.SPEED_SHOTS || '/opt/cursor/artifacts';

function profile(membership, extra) {
  return Object.assign({
    id: 'allow-test',
    email: 'coach@example.com',
    membership: membership,
    intended_plan: membership,
    display_name: 'Coach Lee',
    access_approved: true
  }, extra || {});
}

async function openTier(browser, membership, extra) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.dismiss(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: profile(membership, extra),
    session: { user: { id: 'allow-test', email: (extra && extra.email) || 'coach@example.com' } }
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
          function apply() {
            var copy = JSON.parse(JSON.stringify(row));
            if (!copy.id) {
              copy.id = 'dddddddd-dddd-4ddd-8ddd-' + String(source.length + 1).padStart(12, '0');
              copy.sort_order = source.length;
              copy.created_at = '2026-12-06T00:00:0' + source.length + 'Z';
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
            copy.updated_at = '2026-12-06T01:00:00Z';
            return JSON.parse(JSON.stringify(copy));
          }
          if (window.__holdDrillWrite) {
            return new Promise(function (resolve, reject) {
              window.__releaseDrillWrite = function (fail) {
                if (fail) reject(new Error('That drill could not be saved.'));
                else resolve(apply());
              };
            });
          }
          return Promise.resolve(apply());
        };
      }
    });
  });
  const M = require('../model.js');
  const seeded = M.emptyData();
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(seeded));
  await page.goto(URL + '#/workouts');
  await page.waitForFunction(function () {
    return document.getElementById('saved-workouts-label') || document.getElementById('access-wait') || document.getElementById('level-note') || document.getElementById('level-lock');
  });
  page.__errors = errors;
  return page;
}

async function enableCone(page) {
  const on = await page.$eval('#drill-tool-cone', function (el) { return el.getAttribute('aria-pressed') === 'true'; });
  if (!on) await page.tap('#drill-tool-cone');
}

async function tapYard(page, x, y) {
  await enableCone(page);
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  await new Promise(function (r) { setTimeout(r, 50); });
  const point = await page.evaluate(function (x, y) {
    var canvas = document.getElementById('drill-canvas').getBoundingClientRect();
    var p = WBDrills.yardToClient(x, y);
    return { x: p.x, y: p.y, on: p.x >= canvas.left && p.x <= canvas.right && p.y >= canvas.top && p.y <= canvas.bottom };
  }, x, y);
  assert.ok(point && point.on, 'yard is on screen');
  await page.touchscreen.tap(point.x, point.y);
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const free = await openTier(browser, 'free_client');
  assert.strictEqual(await free.$('#speed-skills-open'), null);
  await free.screenshot({ path: path.join(OUT, 'setup-free-390.png') });
  await free.evaluate(function () { location.hash = '#/drills/new'; });
  await free.waitForFunction(function () { return location.hash === '#/workouts' && !!document.getElementById('saved-workouts-label'); });
  assert.strictEqual(await free.$('#drill-canvas'), null);
  await free.close();

  const enthusiast = await openTier(browser, 'enthusiast');
  assert.strictEqual(await enthusiast.$('#speed-skills-open'), null);
  await enthusiast.screenshot({ path: path.join(OUT, 'setup-enthusiast-390.png') });
  await enthusiast.evaluate(function () { location.hash = '#/drills/new'; });
  await enthusiast.waitForFunction(function () { return location.hash === '#/workouts' && !!document.getElementById('saved-workouts-label'); });
  assert.strictEqual(await enthusiast.$('#drill-canvas'), null);
  await enthusiast.close();

  const trainer = await openTier(browser, 'trainer');
  await trainer.waitForSelector('#speed-skills-open');
  await trainer.screenshot({ path: path.join(OUT, 'setup-trainer-390.png') });
  await trainer.tap('#speed-skills-open');
  await trainer.waitForFunction(function () {
    var toast = document.getElementById('toast');
    return toast && toast.classList.contains('show') && toast.textContent === 'Speed Skills is coming soon';
  });
  assert.strictEqual(await trainer.evaluate(function () { return location.hash; }), '#/workouts');
  assert.strictEqual(await trainer.$('#drill-canvas'), null);
  assert.strictEqual(await trainer.$('#level-note'), null);
  assert.ok(await trainer.$('#speed-skills-open .speed-soon'));
  await trainer.evaluate(function () { location.hash = '#/drills/new'; });
  await trainer.waitForFunction(function () { return location.hash === '#/workouts' && !!document.getElementById('saved-workouts-label'); });
  assert.strictEqual(await trainer.$('#drill-canvas'), null);
  await trainer.screenshot({ path: path.join(OUT, 'setup-trainer-upgrade-390.png') });
  await trainer.close();

  const waiting = await openTier(browser, 'none', { intended_plan: 'master_trainer', full_access: false });
  await waiting.waitForFunction(function () { return location.hash.indexOf('#/subscriptions') === 0 && !document.getElementById('access-wait'); });
  assert.strictEqual(await waiting.$('#drill-canvas'), null);
  assert.strictEqual(await waiting.$('#speed-skills-open'), null);
  await waiting.screenshot({ path: path.join(OUT, 'setup-waiting-390.png') });
  await waiting.close();

  const otherMaster = await openTier(browser, 'master_trainer');
  await otherMaster.waitForSelector('#speed-skills-open');
  assert.ok(await otherMaster.$('#speed-skills-open .speed-soon'));
  await otherMaster.tap('#speed-skills-open');
  await otherMaster.waitForFunction(function () {
    var toast = document.getElementById('toast');
    return toast && toast.classList.contains('show') && toast.textContent === 'Speed Skills is coming soon';
  });
  assert.strictEqual(await otherMaster.evaluate(function () { return location.hash; }), '#/workouts');
  assert.strictEqual(await otherMaster.$('#saved-drills'), null);
  await otherMaster.evaluate(function () { location.hash = '#/drills/new'; });
  await otherMaster.waitForFunction(function () { return location.hash === '#/workouts' && !!document.getElementById('saved-workouts-label'); });
  assert.strictEqual(await otherMaster.$('#drill-canvas'), null);
  await otherMaster.evaluate(function () { location.hash = '#/drills/dddddddd-dddd-4ddd-8ddd-000000000099/setup'; });
  await otherMaster.waitForFunction(function () { return location.hash === '#/workouts' && !!document.getElementById('saved-workouts-label'); });
  assert.strictEqual(await otherMaster.$('#drill-canvas'), null);
  await otherMaster.close();

  const admin = await openTier(browser, 'trainer', { email: 'kinisiathletics@gmail.com' });
  await admin.waitForSelector('#speed-skills-open');
  assert.strictEqual(await admin.$('#speed-skills-open .speed-soon'), null);
  await admin.tap('#speed-skills-open');
  await admin.waitForSelector('#drill-canvas');
  assert.strictEqual(await admin.evaluate(function () { return location.hash; }), '#/drills/new');
  assert.strictEqual(await admin.$('#level-note'), null);
  await admin.close();

  const page = await openTier(browser, 'master_trainer', { email: 'kinisiathletics@gmail.com' });
  await page.waitForSelector('#speed-skills-open');
  assert.strictEqual(await page.$('#speed-skills-open .speed-soon'), null);
  await page.tap('#speed-skills-open');
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0;
  });
  const controls = await page.evaluate(function () {
    function box(id) {
      var el = document.getElementById(id);
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      return { h: r.height, select: cs.webkitUserSelect || cs.userSelect, bg: cs.backgroundColor };
    }
    return { fit: box('drill-fit-apply'), bar: box('drill-fit-bar'), save: box('drill-save'), name: box('drill-name-btn') };
  });
  assert.ok(controls.bar.h >= 44, 'fit target');
  assert.ok(controls.save.h >= 44, 'save target');
  assert.ok(controls.name.h >= 40, 'name target');
  assert.strictEqual(controls.fit.select, 'none');
  assert.strictEqual(controls.save.bg, 'rgb(37, 99, 235)');
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const zoomBefore = await page.evaluate(function () { return WBDrills.snapshot().zoom; });

  await tapYard(page, 30, 20);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await tapYard(page, 55, 20);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 2; });

  const draggedFrom = await page.evaluate(function () {
    var cone = WBDrills.snapshot().cones[1];
    return { cone: cone, point: WBDrills.yardToClient(cone.x, cone.y) };
  });
  const draggedTo = await page.evaluate(function (x, y) {
    return WBDrills.yardToClient(x, y);
  }, draggedFrom.cone.x + 8, draggedFrom.cone.y + 5);
  await enableCone(page);
  await page.touchscreen.touchStart(draggedFrom.point.x, draggedFrom.point.y);
  for (var step = 1; step <= 6; step++) {
    await page.touchscreen.touchMove(
      draggedFrom.point.x + (draggedTo.x - draggedFrom.point.x) * step / 6,
      draggedFrom.point.y + (draggedTo.y - draggedFrom.point.y) * step / 6
    );
  }
  await page.touchscreen.touchEnd();
  await page.waitForFunction(function (before) {
    var cone = WBDrills.snapshot().cones[1];
    return Math.abs(cone.x - before.x) > 1 || Math.abs(cone.y - before.y) > 1;
  }, {}, draggedFrom.cone);

  const box = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const client = await page.createCDPSession();
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: box.x - 28, y: box.y, id: 1 },
      { x: box.x + 28, y: box.y, id: 2 }
    ]
  });
  for (var spread = 40; spread <= 100; spread += 15) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: box.x - spread, y: box.y, id: 1 },
        { x: box.x + spread, y: box.y, id: 2 }
      ]
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
  await page.waitForFunction(function (before) {
    return WBDrills.snapshot().zoom > before + 0.2;
  }, {}, zoomBefore);
  await page.tap('#drill-fit-apply');

  const third = await page.evaluate(function () {
    var snap = WBDrills.snapshot();
    var cone = snap.cones.filter(function (item) { return item.n === 2; })[0];
    var clear = Math.max(14, 36 / Math.max(snap.zoom, 1));
    return { x: cone.x - clear, y: cone.y + clear };
  });
  await tapYard(page, third.x, third.y);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 3; });
  await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap('#drill-add-lap');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 3; });
  await page.$eval('[data-dest-open="2"]', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap('[data-dest-open="2"]');
  await page.tap('[data-dest-pick="2"][data-to="2"]');
  await page.waitForFunction(function () {
    var snap = WBDrills.snapshot();
    return snap.segments.length === 3 && snap.segments[2].to === 2 && snap.segments[2].degrees === 180;
  });
  const fourth = await page.evaluate(function () {
    var snap = WBDrills.snapshot();
    var cone = snap.cones.filter(function (item) { return item.n === 2; })[0];
    var clear = Math.max(14, 36 / Math.max(snap.zoom, 1));
    return { x: cone.x + clear, y: cone.y + clear };
  });
  await tapYard(page, fourth.x, fourth.y);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 4; });
  const built = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.strictEqual(built.cones.length, 4);
  assert.strictEqual(built.segments.length, 4);
  assert.strictEqual(built.segments[2].to, 2);
  assert.strictEqual(built.segments[2].degrees, 180);
  assert.ok(built.segments[2].side === 'left' || built.segments[2].side === 'right');
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'setup-built-390.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-midbuild-390.png') });
  const lapUi = await page.evaluate(function () {
    var head = document.querySelector('.drill-lap-head');
    var labels = Array.prototype.map.call(document.querySelectorAll('#drill-setup .drill-top-col label'), function (el) {
      return (el.textContent || '').replace(/\s+/g, ' ').trim();
    });
    var events = Array.prototype.map.call(document.querySelectorAll('#drill-setup [data-event]'), function (el) {
      return { placeholder: el.getAttribute('placeholder'), value: el.value, label: el.getAttribute('aria-label') };
    });
    var tools = Array.prototype.map.call(document.querySelectorAll('.drill-tools button'), function (el) {
      return (el.innerText || '').replace(/\s+/g, ' ').trim();
    });
    var dist = document.getElementById('drill-dist-0');
    return {
      heads: document.querySelectorAll('.drill-lap-head').length,
      head: head ? Array.prototype.map.call(head.children, function (el) { return el.textContent.trim(); }).filter(Boolean).join(' ') : '',
      labels: labels,
      events: events,
      tools: tools,
      plant: document.body.innerText.indexOf('Plant and cut'),
      example: document.body.innerText.indexOf('e.g.'),
      dist: dist ? dist.getBoundingClientRect().width : 0,
      distAlign: dist ? getComputedStyle(dist).textAlign : '',
      distH: dist ? dist.getBoundingClientRect().height : 0
    };
  });
  assert.strictEqual(lapUi.heads, 1);
  assert.strictEqual(lapUi.head, 'LAP Distance Turn');
  assert.deepStrictEqual(lapUi.labels, ['Units', 'Lap / Leg']);
  assert.deepStrictEqual(lapUi.tools, ['Cone', 'Start flag', 'Finish flag']);
  assert.ok(lapUi.events.length >= 1);
  lapUi.events.forEach(function (event) {
    assert.strictEqual(event.placeholder, 'Event (optional)');
    assert.strictEqual(event.value, '');
    assert.ok(event.label.indexOf('Event from cone ') === 0);
  });
  assert.strictEqual(lapUi.plant, -1);
  assert.strictEqual(lapUi.example, -1);
  assert.ok(Math.abs(lapUi.dist - 54) <= 2, 'distance box is 54px, was ' + lapUi.dist);
  assert.strictEqual(lapUi.distAlign, 'center');
  assert.ok(Math.abs(lapUi.distH - 44) <= 2, 'distance box is 44px tall');
  const routeClear = await page.evaluate(function () {
    var snap = WBDrills.snapshot();
    var bad = 0;
    (snap.route || []).forEach(function (seg) {
      (snap.anchors || []).forEach(function (cone) {
        if (WBDrillMath.segmentHitsLowerHalf(seg.a, seg.b, cone)) bad += 1;
      });
    });
    var order = [];
    (snap.segments || []).forEach(function (seg, i) {
      if (!i) order.push((snap.anchors || []).filter(function (c) { return c.n === seg.from; })[0]);
      order.push((snap.anchors || []).filter(function (c) { return c.n === seg.to; })[0]);
    });
    var square = snap.zoom >= 4 ? snap.zoom : snap.zoom * 5;
    var plan = order.length > 1 ? WBDrillMath.runnerPlan(order, snap.start, null, square) : null;
    var edgeGap = plan ? Math.hypot(plan.startFlag.x - plan.start.x, plan.startFlag.y - plan.start.y) - WBDrillMath.DOT_R : 99;
    var fin = order.length ? order[order.length - 1] : null;
    return {
      bad: bad,
      segments: (snap.route || []).length,
      edgeGap: edgeGap,
      half: square * 0.5,
      finishHit: !!(plan && fin && WBDrillMath.flagHitsCone(plan.finishFlag, fin))
    };
  });
  assert.ok(routeClear.segments > 0, 'shuttle route is drawn');
  assert.strictEqual(routeClear.bad, 0);
  assert.ok(Math.abs(routeClear.edgeGap - routeClear.half) < 1.5, 'start pole is half a square behind the dot edge ' + routeClear.edgeGap);
  assert.strictEqual(routeClear.finishHit, false);

  await page.tap('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.type('#drill-name-input', 'Shuttle');
  await page.keyboard.press('Enter');
  const distances = ['20', '15', '15', '12'];
  for (var i = 0; i < distances.length; i++) {
    await page.evaluate(function (n) {
      var el = document.getElementById('drill-dist-' + n);
      el.focus();
      el.select();
    }, i);
    await page.keyboard.type(distances[i]);
  }
  await page.evaluate(function () { window.__holdDrillWrite = true; });
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForSelector('#drill-wait img[src="img/spinner-face.png"]');
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  assert.strictEqual(await page.evaluate(function () { return window.__drillSaves.length; }), 1);
  const saved = await page.evaluate(function () { return window.__drillSaves[0]; });
  assert.strictEqual(saved.name, 'Shuttle');
  assert.strictEqual(saved.unit, 'imperial');
  assert.strictEqual(saved.data.start, 'right');
  assert.strictEqual(saved.data.cones.length, 4);
  assert.strictEqual(saved.data.segments.length, 4);
  assert.ok(saved.data.segments.some(function (seg) { return seg.angle === 180; }));
  assert.ok(saved.data.segments.some(function (seg) { return seg.from === 3 && seg.to === 2; }));
  const by = {};
  saved.data.cones.forEach(function (cone) { by[cone.n] = cone; });
  assert.ok(Math.abs(G.yardsBetween(by[1], by[2]) - 20) < 0.05);
  assert.ok(saved.data.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));
  await page.evaluate(function () {
    window.__holdDrillWrite = false;
    window.__releaseDrillWrite(false);
  });
  await page.waitForSelector('#drill-save-new');
  await page.waitForFunction(function () {
    return location.hash.indexOf('/setup') !== -1
      && WBDrills.snapshot().name === 'Shuttle'
      && window.WBDrills && WBDrills.snapshot().zoom > 0;
  });
  const fitted = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.ok(fitted.zoom > 0);
  assert.strictEqual(fitted.segments[0].distanceText, '20');
  const savedEvents = await page.$$eval('#drill-setup [data-event]', function (nodes) {
    return nodes.map(function (el) { return el.value + '|' + el.getAttribute('placeholder'); });
  });
  savedEvents.forEach(function (row) { assert.strictEqual(row, '|Event (optional)'); });
  assert.strictEqual(await page.evaluate(function () { return document.body.innerText.indexOf('Plant and cut'); }), -1);
  await page.evaluate(function () {
    window.scrollTo(0, 0);
    var toast = document.getElementById('toast');
    if (toast) toast.classList.remove('show');
  });
  const lapGap = await page.evaluate(function () {
    var tools = document.querySelector('.drill-tools');
    var head = document.querySelector('.drill-lap-head');
    var row = document.querySelector('.drill-lap');
    var chat = document.getElementById('feedback-open');
    var angle = document.getElementById('drill-angle-1');
    var eventBox = document.getElementById('drill-event-1');
    var dist = document.getElementById('drill-dist-1');
    function box(el) { var r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }
    function hit(a, b) { return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom); }
    return {
      above: head.getBoundingClientRect().top - tools.getBoundingClientRect().bottom,
      below: row.getBoundingClientRect().top - head.getBoundingClientRect().bottom,
      chatCoversAngle: !!(chat && angle && hit(box(chat), box(angle))),
      chatCoversEvent: !!(chat && eventBox && hit(box(chat), box(eventBox))),
      chatCoversDist: !!(chat && dist && hit(box(chat), box(dist))),
      angleTop: angle ? angle.getBoundingClientRect().top : -1,
      angleBottom: angle ? angle.getBoundingClientRect().bottom : -1,
      view: window.innerHeight
    };
  });
  assert.ok(Math.abs(lapGap.above - 24) <= 3, 'header space above was ' + lapGap.above);
  assert.ok(Math.abs(lapGap.below - 6) <= 3, 'header space below was ' + lapGap.below);
  assert.strictEqual(lapGap.chatCoversAngle, false);
  assert.strictEqual(lapGap.chatCoversEvent, false);
  assert.strictEqual(lapGap.chatCoversDist, false);
  assert.ok(lapGap.angleTop >= 0 && lapGap.angleBottom <= lapGap.view, '2 to 3 angle is on the first screen');
  await page.screenshot({ path: path.join(OUT, 'setup-shuttle-first.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-shuttle-180.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-shuttle-390.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-shuttle-full.png'), fullPage: true });
  await page.screenshot({ path: path.join(OUT, 'setup-full-390.png'), fullPage: true });
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.screenshot({ path: path.join(OUT, 'route-shuttle.png') });
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'setup-saved-390.png') });

  await page.tap('#back');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Shuttle') !== -1 && !!document.getElementById('saved-drills-label'); });
  await page.tap('[data-a="drill-open"]');
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot() && WBDrills.snapshot().name === 'Shuttle' && WBDrills.snapshot().cones.length === 4;
  });
  await page.tap('#drill-save-new');
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot() && WBDrills.snapshot().name === 'Shuttle (edited)' && location.hash.indexOf('/setup') !== -1;
  });
  const copies = await page.evaluate(function () { return window.__drillSaves.map(function (row) { return row.name; }); });
  assert.deepStrictEqual(copies, ['Shuttle', 'Shuttle (edited)']);
  await page.tap('#back');
  await page.waitForFunction(function () {
    var text = document.body.innerText;
    return text.indexOf('Shuttle (edited)') !== -1 && !!document.getElementById('saved-drills-label');
  });
  const names = await page.$$eval('#saved-drills .drill-row .name', function (nodes) {
    return nodes.map(function (el) { return el.textContent; });
  });
  assert.ok(names.indexOf('Shuttle') !== -1);
  assert.ok(names.indexOf('Shuttle (edited)') !== -1);
  assert.strictEqual(await page.$$eval('#saved-drills button', function (nodes) {
    return nodes.map(function (el) { return el.textContent.trim(); }).indexOf('Duplicate');
  }), -1);
  await page.screenshot({ path: path.join(OUT, 'setup-both-drills-390.png') });

  async function freshDrill() {
    await page.evaluate(function () { location.hash = '#/workouts'; });
    await page.waitForSelector('#speed-skills-open');
    await page.evaluate(function () { location.hash = '#/drills/new'; });
    await page.waitForFunction(function () {
      var snap = window.WBDrills && WBDrills.snapshot && WBDrills.snapshot();
      return snap && snap.cones.length === 0 && snap.zoom > 0;
    });
  }
  async function addLapTo(dest) {
    const before = await page.evaluate(function () { return WBDrills.snapshot().segments.length; });
    await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
    await page.tap('#drill-add-lap');
    await page.waitForFunction(function (n) { return WBDrills.snapshot().segments.length === n; }, {}, before + 1);
    const last = before;
    const current = await page.evaluate(function (i) { return WBDrills.snapshot().segments[i].to; }, last);
    if (dest && current !== dest) {
      await page.$eval('[data-dest-open="' + last + '"]', function (el) { el.scrollIntoView({ block: 'center' }); });
      await page.tap('[data-dest-open="' + last + '"]');
      await page.tap('[data-dest-pick="' + last + '"][data-to="' + dest + '"]');
      await page.waitForFunction(function (i, to) { return WBDrills.snapshot().segments[i].to === to; }, {}, last, dest);
    }
  }
  async function place(x, y) {
    const before = await page.evaluate(function () { return WBDrills.snapshot().cones.length; });
    await tapYard(page, x, y);
    await page.waitForFunction(function (n) {
      return WBDrills.snapshot().cones.length === n;
    }, {}, before + 1);
  }
  function routeOk(label) {
    return page.evaluate(function (label) {
      var snap = WBDrills.snapshot();
      var bad = [];
      (snap.route || []).forEach(function (seg, index) {
        (snap.anchors || []).forEach(function (cone) {
          if (WBDrillMath.segmentHitsLowerHalf(seg.a, seg.b, cone)) bad.push(label + ' seg ' + index + ' cone ' + cone.n);
        });
      });
      var cone1 = (snap.anchors || []).filter(function (cone) { return cone.n === 1; })[0];
      var cone2 = (snap.anchors || []).filter(function (cone) { return cone.n === 2; })[0];
      var behind = false;
      if (snap.startFlag && cone1 && cone2) {
        var dx = cone2.x - cone1.x;
        var dy = cone2.y - cone1.y;
        var fx = snap.startFlag.x - cone1.x;
        var fy = snap.startFlag.y - cone1.y;
        behind = fx * dx + fy * dy < 0;
      }
      return {
        bad: bad,
        flagHit: !!(snap.startFlag && cone1 && WBDrillMath.flagHitsCone(snap.startFlag, cone1)),
        behind: behind,
        kinds: (snap.segments || []).map(function (seg) { return seg.from + '>' + seg.to; }).join(' ')
      };
    }, label);
  }
  async function showMap(file) {
    await page.evaluate(function () {
      var toast = document.getElementById('toast');
      if (toast) toast.classList.remove('show');
      var canvas = document.getElementById('drill-canvas');
      var y = canvas.getBoundingClientRect().top + window.scrollY - 90;
      window.scrollTo(0, Math.max(0, y));
    });
    await page.screenshot({ path: path.join(OUT, file) });
  }

  await freshDrill();
  await place(40, 14);
  await place(40, 34);
  await place(24, 34);
  await place(56, 34);
  await addLapTo(2);
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 4; });
  var upFlag = await routeOk('up');
  assert.deepStrictEqual(upFlag.bad, []);
  assert.strictEqual(upFlag.flagHit, false);
  assert.strictEqual(upFlag.behind, true);
  await showMap('flag-tdrill.png');

  await freshDrill();
  await place(58, 16);
  await place(36, 36);
  var diag = await routeOk('diagonal');
  assert.deepStrictEqual(diag.bad, []);
  assert.strictEqual(diag.flagHit, false);
  assert.strictEqual(diag.behind, true);
  await showMap('flag-diagonal.png');

  await freshDrill();
  await place(70, 28);
  await place(36, 42);
  var rtl = await routeOk('right-to-left');
  assert.deepStrictEqual(rtl.bad, []);
  assert.strictEqual(rtl.flagHit, false);
  assert.strictEqual(rtl.behind, true);
  await showMap('flag-right-to-left.png');

  await freshDrill();
  await place(46, 28);
  await place(16, 42);
  await addLapTo(1);
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  await place(72, 48);
  await addLapTo(1);
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 4; });
  var tee = await routeOk('t');
  assert.deepStrictEqual(tee.bad, []);
  assert.strictEqual(tee.kinds, '1>2 2>1 1>3 3>1');
  await showMap('route-tdrill.png');

  await freshDrill();
  await place(30, 22);
  await place(52, 22);
  await page.evaluate(function () {
    var el = document.getElementById('drill-dist-0');
    el.focus();
    el.select();
  });
  await page.keyboard.type('1234');
  assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.value; }), '123');
  await page.evaluate(function () { document.getElementById('drill-dist-0').scrollIntoView({ block: 'center' }); });
  await page.screenshot({ path: path.join(OUT, 'distance-4digit.png') });
  await page.evaluate(function () {
    var el = document.getElementById('drill-dist-0');
    el.focus();
    el.value = '9999';
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: '9999' }));
  });
  assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.value; }), '999');

  await page.evaluate(function () {
    window.__drillRows.push({
      id: 'dddddddd-dddd-4ddd-8ddd-000000000099',
      name: 'Legacy distance',
      unit: 'imperial',
      sort_order: 9,
      created_at: '2026-12-06T00:00:09Z',
      updated_at: '2026-12-06T01:00:00Z',
      data: {
        start: 'left',
        cones: [{ n: 1, x: 20, y: 20 }, { n: 2, x: 40, y: 20 }],
        segments: [{ from: 1, to: 2, distance: 1500, distanceUnit: 'yd', event: '', angle: 0, side: null }]
      }
    });
    location.hash = '#/drills/dddddddd-dddd-4ddd-8ddd-000000000099/setup';
  });
  await page.waitForFunction(function () {
    var el = document.getElementById('drill-dist-0');
    var err = document.getElementById('drill-error');
    return el && el.value === '1500' && (!err || err.hidden || !err.textContent);
  });
  await freshDrill();
  await place(40, 14);
  await place(40, 34);
  await place(22, 34);
  await place(58, 34);
  await addLapTo(2);
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 4; });
  await addLapTo(1);
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 5; });
  await page.tap('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = 'T-drill'; });
  await page.keyboard.press('Enter');
  const rightChip = await page.$eval('#drill-angle-0', function (el) { return el.textContent.replace(/\s+/g, ' ').trim(); });
  assert.ok(rightChip.indexOf('90') !== -1, rightChip);
  await page.tap('#drill-fit-apply');
  await page.evaluate(function () {
    WBDrills.showDot('finish');
    window.scrollTo(0, 0);
    var bar = document.querySelector('#drill-setup .drill-savebar');
    if (bar) bar.style.position = 'static';
  });
  await page.screenshot({ path: path.join(OUT, 'tdrill-finish-full-390.png'), fullPage: true });
  await page.evaluate(function () {
    document.getElementById('drill-canvas').scrollIntoView({ block: 'center' });
  });
  const tBox = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const tRaw = path.join(OUT, 'tdrill-finish-map-2x-raw.png');
  await page.screenshot({ path: tRaw, clip: tBox });
  require('child_process').execFileSync('ffmpeg', ['-y', '-i', tRaw, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path.join(OUT, 'tdrill-finish-map-2x.png')], { stdio: 'ignore' });
  await page.evaluate(function () { WBDrills.showDot('start'); });
  await page.click('#drill-replay');
  function depthHit() {
    var snap = WBDrills.snapshot();
    if (!snap || !snap.dot) return null;
    function segDist(px, py, ax, ay, bx, by) {
      var dx = bx - ax;
      var dy = by - ay;
      var l2 = dx * dx + dy * dy || 1;
      var t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    }
    var best = null;
    (snap.anchors || []).forEach(function (cone) {
      var tip = { x: cone.x, y: cone.y - 7 };
      var left = { x: cone.x - 5.5, y: cone.y + 5 };
      var right = { x: cone.x + 5.5, y: cone.y + 5 };
      var gap = Math.min(
        segDist(snap.dot.x, snap.dot.y, tip.x, tip.y, left.x, left.y),
        segDist(snap.dot.x, snap.dot.y, tip.x, tip.y, right.x, right.y),
        segDist(snap.dot.x, snap.dot.y, left.x, left.y, right.x, right.y)
      );
      var behind = WBDrillMath.coneCoversDot(cone.y, snap.dot.y);
      if (!best || gap < best.gap) best = { n: cone.n, gap: Math.round(gap * 10) / 10, behind: behind, x: snap.dot.x, y: snap.dot.y };
    });
    return best;
  }
  async function depthShot(name) {
    const box = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const raw = path.join(OUT, name + '-raw.png');
    await page.screenshot({ path: raw, clip: box });
    require('child_process').execFileSync('ffmpeg', ['-y', '-i', raw, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path.join(OUT, name + '.png')], { stdio: 'ignore' });
  }
  var samples = [];
  var deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    var hit = await page.evaluate(depthHit);
    if (hit) samples.push(hit);
    await new Promise(function (r) { setTimeout(r, 20); });
  }
  function closest(wantBehind) {
    var best = null;
    samples.forEach(function (hit) {
      if (hit.behind !== wantBehind) return;
      if (!best || hit.gap < best.gap) best = hit;
    });
    return best;
  }
  var behindTarget = closest(true);
  var frontTarget = closest(false);
  console.log('depth closest', JSON.stringify({ behind: behindTarget, front: frontTarget, samples: samples.length }));
  await page.evaluate(function () { WBDrills.showDot('start'); });
  await page.click('#drill-replay');
  var needBehind = !!behindTarget;
  var needFront = !!frontTarget;
  deadline = Date.now() + 8000;
  while (Date.now() < deadline && (needBehind || needFront)) {
    var now = await page.evaluate(depthHit);
    if (needBehind && now && Math.hypot(now.x - behindTarget.x, now.y - behindTarget.y) < 4) {
      await depthShot('tdrill-dot-behind-2x');
      needBehind = false;
    } else if (needFront && now && Math.hypot(now.x - frontTarget.x, now.y - frontTarget.y) < 4) {
      await depthShot('tdrill-dot-in-front-2x');
      needFront = false;
    }
    await new Promise(function (r) { setTimeout(r, 16); });
  }
  await page.evaluate(function () {
    WBDrills.showDot('start');
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: path.join(OUT, 'tdrill-start-full-390.png'), fullPage: true });
  await page.evaluate(function () {
    document.getElementById('drill-canvas').scrollIntoView({ block: 'center' });
  });
  const tStartBox = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const tStartRaw = path.join(OUT, 'tdrill-start-map-2x-raw.png');
  await page.screenshot({ path: tStartRaw, clip: tStartBox });
  require('child_process').execFileSync('ffmpeg', ['-y', '-i', tStartRaw, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path.join(OUT, 'tdrill-start-map-2x.png')], { stdio: 'ignore' });
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'setup-tdrill-right.png') });
  await page.tap('#drill-flip');
  await page.waitForFunction(function () { return WBDrills.snapshot().start === 'left'; });
  const leftChip = await page.$eval('#drill-angle-0', function (el) { return el.textContent.replace(/\s+/g, ' ').trim(); });
  assert.ok(leftChip.indexOf('90') !== -1, leftChip);
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'setup-tdrill-left.png') });
  const finishSides = await page.evaluate(function () {
    function side(start) {
      var snap = WBDrills.snapshot();
      var pts = snap.anchors.slice().sort(function (a, b) { return a.n - b.n; });
      var order = [];
      snap.segments.forEach(function (seg, i) {
        if (!i) order.push(pts.filter(function (c) { return c.n === seg.from; })[0]);
        order.push(pts.filter(function (c) { return c.n === seg.to; })[0]);
      });
      var square = snap.zoom >= 4 ? snap.zoom : snap.zoom * 5;
      var plan = WBDrillMath.runnerPlan(order, start, null, square);
      var c1 = order[0];
      var c2 = order[1];
      var len = Math.hypot(c2.x - c1.x, c2.y - c1.y) || 1;
      var ux = (c2.x - c1.x) / len;
      var uy = (c2.y - c1.y) / len;
      var along = (plan.startFlag.x - plan.start.x) * ux + (plan.startFlag.y - plan.start.y) * uy;
      var cross = (plan.startFlag.x - plan.start.x) * -uy + (plan.startFlag.y - plan.start.y) * ux;
      return { along: along, cross: cross, turn: plan.turns[1] && plan.turns[1].kind };
    }
    var now = WBDrills.snapshot().start;
    return { now: now, here: side(now) };
  });
  assert.ok(finishSides.here.along < -4, JSON.stringify(finishSides));
  assert.ok(Math.abs(finishSides.here.cross) < 1.5, JSON.stringify(finishSides));
  assert.strictEqual(finishSides.here.turn, finishSides.now === 'left' ? 'right' : 'left');
  await page.tap('[data-turn="1"]');
  await page.waitForSelector('#drill-sheet');
  await page.screenshot({ path: path.join(OUT, 'setup-turn-sheet.png') });
  const sheet = await page.evaluate(function () {
    return {
      auto: document.body.innerText.indexOf('Auto') !== -1,
      disabledTurns: document.querySelectorAll('#drill-sheet [data-set-turn]:disabled').length,
      back: document.body.innerText.indexOf('Pass and back') !== -1,
      event: document.querySelector('.drill-event').getAttribute('placeholder')
    };
  });
  assert.strictEqual(sheet.auto, false);
  assert.strictEqual(sheet.disabledTurns, 0);
  assert.strictEqual(sheet.back, true);
  assert.strictEqual(sheet.event, 'Event (optional)');
  await page.evaluate(function () { document.getElementById('drill-turn-done').click(); });

  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForSelector('#feedback-open:not([hidden])');
  await page.evaluate(function () {
    var names = document.querySelectorAll('#saved-drills .name');
    var i;
    for (i = 0; i < names.length; i++) {
      if (names[i].textContent === 'Shuttle') { names[i].click(); return; }
    }
  });
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot() && document.getElementById('drill-canvas') && WBDrills.snapshot().name === 'Shuttle' && document.querySelector('.drill-turn');
  });
  await page.evaluate(function () {
    var el = document.getElementById('drill-dist-0');
    el.value = '3.333';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.value; }), '3.3');
  await page.focus('#drill-dist-0');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.value; }), '3.');
  const turnIndex = await page.evaluate(function () {
    var chips = document.querySelectorAll('.drill-turn');
    var i;
    for (i = 0; i < chips.length; i++) {
      if (chips[i].textContent.indexOf('180') !== -1) return chips[i].getAttribute('data-turn');
    }
    return '';
  });
  assert.ok(turnIndex !== '', 'shuttle has a 180 turn');
  await page.click('[data-turn="' + turnIndex + '"]');
  await page.waitForSelector('#drill-sheet');
  await page.click('[data-set-move="shuffle"]');
  await page.click('[data-set-turn="back"]');
  await page.click('#drill-turn-done');
  await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
  await page.screenshot({ path: path.join(OUT, 'reload-before.png') });
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot() && document.getElementById('drill-canvas') && WBDrills.snapshot().name === 'Shuttle'
      && !document.getElementById('drill-wait');
  });
  const stored = await page.evaluate(function () {
    var rows = window.__drillSaves || [];
    return rows[rows.length - 1];
  });
  const storedLap = stored.data.segments.filter(function (seg) { return seg.turn === 'back'; })[0];
  assert.ok(storedLap, 'saved lap keeps the turn');
  assert.strictEqual(storedLap.move, 'shuffle');
  assert.strictEqual(storedLap.turn, 'back');
  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForSelector('#saved-drills .name');
  await page.evaluate(function () {
    var names = document.querySelectorAll('#saved-drills .name');
    var i;
    for (i = 0; i < names.length; i++) {
      if (names[i].textContent === 'Shuttle') { names[i].click(); return; }
    }
  });
  await page.waitForFunction(function () {
    return document.querySelector('.drill-move[aria-label="Shuffle"]')
      && document.querySelector('.drill-turn')
      && document.body.innerText.indexOf('180°') !== -1;
  });
  const reloaded = await page.evaluate(function () {
    var move = document.querySelector('.drill-move[aria-label="Shuffle"]');
    var chip = document.querySelector('.drill-turn');
    var chips = document.querySelectorAll('.drill-turn');
    var text = '';
    var i;
    for (i = 0; i < chips.length; i++) {
      if (chips[i].textContent.indexOf('180') !== -1) text = chips[i].textContent.replace(/\s+/g, ' ').trim();
    }
    return { shuffle: !!move, chip: text };
  });
  assert.strictEqual(reloaded.shuffle, true);
  assert.ok(reloaded.chip.indexOf('180') !== -1, reloaded.chip);
  const lapRows = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('.drill-lap-group'), function (g) {
      var name = g.querySelector('.drill-lap-name');
      var dest = g.querySelector('.drill-dest span');
      var dist = g.querySelector('.drill-dist');
      var unit = g.querySelector('.drill-meters');
      var turn = g.querySelector('.drill-turn');
      var move = g.querySelector('.drill-move');
      return {
        lap: name ? name.textContent.replace(/\s+/g, ' ').trim() : '',
        dest: dest ? dest.textContent.trim() : '',
        distance: dist ? dist.value : '',
        unit: unit ? unit.textContent.trim() : '',
        turn: turn ? turn.textContent.replace(/\s+/g, ' ').trim() : 'finish',
        move: move ? move.getAttribute('aria-label') : ''
      };
    });
  });
  assert.deepStrictEqual(lapRows.map(function (row) { return row.lap; }), ['1 →', '2 →', '3 →', '2 →']);
  await page.evaluate(function () {
    window.scrollTo(0, 0);
    var bar = document.querySelector('#drill-setup .drill-savebar');
    if (bar) bar.style.position = 'static';
  });
  await page.screenshot({ path: path.join(OUT, 'reload-after.png') });
  await page.screenshot({ path: path.join(OUT, 'shuttle-finish-390.png') });
  await page.screenshot({ path: path.join(OUT, 'shuttle-finish-full-390.png'), fullPage: true });
  async function mapZoom(name) {
    await page.evaluate(function () {
      document.getElementById('drill-canvas').scrollIntoView({ block: 'center' });
    });
    const box = await page.$eval('#drill-canvas', function (el) {
      var r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    const raw = path.join(OUT, name + '-raw.png');
    await page.screenshot({ path: raw, clip: box });
    const { execFileSync } = require('child_process');
    execFileSync('ffmpeg', ['-y', '-i', raw, '-vf', 'scale=iw*2:ih*2:flags=neighbor', path.join(OUT, name + '.png')], { stdio: 'ignore' });
  }
  await page.evaluate(function () { WBDrills.showDot('start'); });
  await mapZoom('shuttle-flags-map-2x');
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'shuttle-flags-full-390.png'), fullPage: true });
  await page.evaluate(function () { WBDrills.showDot('finish'); });
  await mapZoom('shuttle-flags-finish-map-2x');
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'shuttle-flags-finish-full-390.png'), fullPage: true });
  await page.evaluate(function () { WBDrills.showDot('start'); });
  await page.evaluate(function () {
    document.getElementById('drill-canvas').scrollIntoView({ block: 'center' });
  });
  const slip = await page.evaluate(function () {
    var snap = WBDrills.snapshot();
    var canvas = document.getElementById('drill-canvas').getBoundingClientRect();
    var box = WBDrillMath.flagHitBox(snap.finishFlag);
    var cone = snap.anchors.filter(function (a) { return a.n === 1; })[0];
    var next = snap.anchors.filter(function (a) { return a.n === 2; })[0];
    var dirx = next.x - cone.x;
    var diry = next.y - cone.y;
    var len = Math.hypot(dirx, diry) || 1;
    dirx /= len;
    diry /= len;
    var ox = snap.start === 'right' ? diry : -diry;
    var oy = snap.start === 'right' ? -dirx : dirx;
    var dest = { x: cone.x + ox * 48, y: cone.y + oy * 48 };
    return {
      fromX: canvas.left + (box.left + box.right) / 2,
      fromY: canvas.top + (box.top + box.bottom) / 2,
      toX: canvas.left + dest.x,
      toY: canvas.top + dest.y,
      before: snap.start,
      expect: WBDrillMath.sideOfRun(dirx, diry, dest.x - cone.x, dest.y - cone.y)
    };
  });
  assert.notStrictEqual(slip.expect, slip.before, 'finish-flag drag aims at the other side');
  await enableCone(page);
  await page.mouse.move(slip.fromX, slip.fromY);
  await page.mouse.down();
  await page.mouse.move(slip.toX, slip.toY, { steps: 6 });
  await page.mouse.up();
  assert.strictEqual(await page.evaluate(function () { return WBDrills.snapshot().start; }), slip.expect, 'dragging the finish flag sets the start side');
  const cone3 = await page.evaluate(function () {
    var cone = WBDrills.snapshot().anchors.filter(function (item) { return item.n === 3; })[0];
    var canvas = document.getElementById('drill-canvas').getBoundingClientRect();
    return { x: canvas.left + cone.x, y: canvas.top + cone.y };
  });
  await page.mouse.move(cone3.x, cone3.y);
  await page.mouse.down();
  await page.mouse.move(cone3.x + 70, cone3.y + 50, { steps: 5 });
  await page.mouse.up();
  const turned = await page.$eval('#drill-angle-0', function (el) {
    var span = el.querySelector('span');
    return { text: span ? span.textContent.replace(/\s+/g, '') : '', html: el.innerHTML };
  });
  if (turned.text === '180°') {
    assert.ok(turned.html.indexOf('M9 16V7') !== -1, 'a 180 keeps the reversal arrow');
  } else {
    assert.ok(turned.html.indexOf('M9 16V7') === -1, 'the turn arrow follows the new angle');
    assert.ok(turned.html.indexOf('M12 20') !== -1, 'the turn arrow is redrawn');
    assert.ok(turned.text.length > 0, 'the degree text is still there');
  }
  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForSelector('#feedback-open:not([hidden])');
  await page.evaluate(function () {
    var full = document.getElementById('fullscreen-btn');
    full.hidden = false;
  });
  const gaps = await page.evaluate(function () {
    function mid(id) { var r = document.getElementById(id).getBoundingClientRect(); return r.left + r.width / 2; }
    var full = mid('fullscreen-btn');
    var feed = mid('feedback-open');
    var me = mid('account-me');
    return {
      fullToFeed: Math.round((feed - full) * 10) / 10,
      feedToMe: Math.round((me - feed) * 10) / 10
    };
  });
  assert.ok(Math.abs(gaps.fullToFeed - gaps.feedToMe) <= 1, JSON.stringify(gaps));
  console.log('Header icon center-to-center at 390', JSON.stringify(gaps));
  await page.screenshot({ path: path.join(OUT, 'header-main-390.png') });
  await page.click('#feedback-open');
  await page.waitForSelector('#fb-sheet');
  await page.screenshot({ path: path.join(OUT, 'feedback-form-390.png') });
  await page.click('#fb-close');
  await page.evaluate(function () {
    document.body.classList.add('playing');
    document.getElementById('fullscreen-btn').hidden = false;
  });
  const playerGap = await page.evaluate(function () {
    var full = document.getElementById('fullscreen-btn').getBoundingClientRect();
    var feed = document.getElementById('feedback-open').getBoundingClientRect();
    return Math.round((feed.left - full.right) * 10) / 10;
  });
  console.log('Player header gap at 390', playerGap);
  await page.screenshot({ path: path.join(OUT, 'header-player-390.png') });
  assert.strictEqual(await page.$('button#feedback-open[style*="fixed"], button.fb-fab'), null);

  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await browser.close();
  console.log('drill setup ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
