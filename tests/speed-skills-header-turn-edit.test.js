
// Speed Skills setup: header rename pencil and editable Move / Turn / Degrees sheet.
// node tests/speed-skills-header-turn-edit.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8897/';
const DRILL_ID = 'd1d1d1d1-1111-4111-8111-111111111111';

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
    unit: 'metric',
    sort_order: 1,
    data: {
      start: 'right',
      cones: [{ n: 1, x: 40, y: 27.5 }, { n: 2, x: 45, y: 27.5 }, { n: 3, x: 35, y: 27.5 }],
      segments: [
        { from: 1, to: 2, distance: 5, distanceUnit: 'yd', event: 'Touch line', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: 'Touch line', move: 'sprint', turn: 'auto' }
      ]
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

async function openSetup(browser, hash) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, { profile: profile(), session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } } });
  const row = drillRow();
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
      }
    });
  }, row);
  const M = require('../model.js');
  await page.evaluateOnNewDocument(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await page.goto(URL + hash);
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  return page;
}

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

function angleAt(cones, a, b, c) {
  function by(n) { return cones.filter(function (x) { return x.n === n; })[0]; }
  return G.turn(by(a), by(b), by(c)).degrees;
}

function dist(cones, a, b) {
  function by(n) { return cones.filter(function (x) { return x.n === n; })[0]; }
  return Math.hypot(by(a).x - by(b).x, by(a).y - by(b).y);
}

async function headerInfo(page) {
  return page.evaluate(function () {
    var btn = document.getElementById('drill-name-btn');
    var pen = btn && btn.querySelector('.name-pen');
    var text = btn && btn.querySelector('.drill-bar-name-text');
    var fs = document.querySelector('.bar [aria-label*="ull"], .bar .fs-btn, #fullscreen-toggle');
    var bb = btn.getBoundingClientRect();
    var pb = pen.getBoundingClientRect();
    return {
      label: btn.textContent.replace(/\s+/g, ' ').trim().replace(/\s*✎$/, ' ✎'),
      pen: pen.textContent,
      penVisible: pb.width > 0 && pb.left >= bb.left - 0.5 && pb.right <= bb.right + 0.5 && getComputedStyle(pen).visibility !== 'hidden',
      penRight: pb.right,
      btnRight: bb.right,
      textClipped: text.scrollWidth > text.clientWidth + 1,
      bodyName: !!document.getElementById('drill-name'),
      bodyLabel: !!document.querySelector('label[for="drill-name"]'),
      back: !document.getElementById('back').hidden
    };
  });
}

async function openSheet(page, index) {
  await page.click('[data-turn="' + index + '"]');
  await page.waitForSelector('#drill-sheet');
}

async function typeDegrees(page, value) {
  await page.click('#drill-deg-input');
  await page.evaluate(function () {
    var el = document.getElementById('drill-deg-input');
    el.value = '';
  });
  await page.keyboard.type(value);
  await page.keyboard.press('Enter');
  await new Promise(function (r) { setTimeout(r, 150); });
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // 1. Header rename on an existing drill.
  let page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
  let loaded = (await snap(page)).name;
  if (loaded !== '5-10-5 Pro Agility') {
    console.log('saved drill not loaded through stub, name =', JSON.stringify(loaded), 'hash', await page.evaluate(function () { return location.hash; }));
  }
  assert.strictEqual(loaded, '5-10-5 Pro Agility', 'existing drill loads');
  let head = await headerInfo(page);
  assert.strictEqual(head.bodyName, false, 'drill name input removed from body');
  assert.strictEqual(head.bodyLabel, false, 'Drill name label removed');
  assert.strictEqual(head.label, '5-10-5 Pro Agility ✎');
  assert.strictEqual(head.penVisible, true, 'pencil visible at 390px');
  assert.strictEqual(head.back, true, 'Back stays');
  const units = await page.evaluate(function () {
    var labels = Array.prototype.map.call(document.querySelectorAll('#drill-setup .drill-top-col label'), function (el) { return el.textContent.trim(); });
    var u = document.getElementById('drill-units-label').getBoundingClientRect();
    var nav = document.getElementById('nav-links').getBoundingClientRect();
    return { labels: labels, gap: u.top - nav.bottom };
  });
  assert.deepStrictEqual(units.labels, ['Units', 'Lap / Leg'], 'Units and Lap / Leg sit on the top row');
  assert.ok(units.gap >= 14 && units.gap <= 22, 'Units sits about 18px below the tabs: ' + units.gap);

  // Rename with Enter.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  assert.strictEqual(await page.$eval('#drill-name-input', function (el) { return el.maxLength; }), 80);
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.type('Pro shuttle');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#drill-name-btn');
  assert.strictEqual((await snap(page)).name, 'Pro shuttle');
  assert.strictEqual((await headerInfo(page)).label, 'Pro shuttle ✎');

  // Escape cancels.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.type('Discard me');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#drill-name-btn');
  assert.strictEqual((await snap(page)).name, 'Pro shuttle', 'Escape cancels rename');

  // Blur saves.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.type('Blur name');
  await page.evaluate(function () { document.getElementById('drill-name-input').blur(); });
  await page.waitForSelector('#drill-name-btn');
  assert.strictEqual((await snap(page)).name, 'Blur name', 'blur saves rename');

  // Long name keeps the pencil visible.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.type('Very long drill name for a forty yard shuttle run');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#drill-name-btn');
  head = await headerInfo(page);
  assert.strictEqual(head.penVisible, true, 'pencil visible with a long name');
  assert.strictEqual(head.textClipped, true, 'long name shortens with ellipsis');

  // Empty name on Save shows the message and opens the header rename.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.press('Enter');
  await page.waitForSelector('#drill-name-btn');
  await page.click('#drill-save');
  await page.waitForSelector('#drill-name-input');
  assert.strictEqual(await page.$eval('#drill-error', function (el) { return el.textContent; }), 'Name this drill.');
  await page.keyboard.press('Escape');
  assert.deepStrictEqual(page.__errors, []);
  await page.close();

  // New drill header.
  page = await openSetup(browser, '#/drills/new');
  head = await headerInfo(page);
  assert.strictEqual(head.label, 'New drill ✎');
  assert.strictEqual(head.penVisible, true);
  assert.strictEqual(head.bodyName, false);
  await page.close();

  // 2. Turn sheet: no Auto, all three enabled, standard pre-selected, tap changes badge and route.
  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
  await openSheet(page, 0);
  const sheet = await page.evaluate(function () {
    var card = document.querySelector('.drill-sheet-card');
    var turns = Array.prototype.map.call(card.querySelectorAll('[data-set-turn]'), function (b) {
      return { kind: b.getAttribute('data-set-turn'), text: b.textContent.trim(), on: b.classList.contains('on'), disabled: b.disabled };
    });
    return {
      text: card.innerText,
      auto: !!card.querySelector('.drill-auto') || /\bAuto\b/.test(card.innerText),
      turns: turns,
      radius: getComputedStyle(card).borderRadius,
      doneRadius: getComputedStyle(document.getElementById('drill-turn-done')).borderRadius,
      help: card.querySelector('.drill-deg-help').textContent,
      deg: document.getElementById('drill-deg-input').value,
      mode: document.getElementById('drill-deg-input').getAttribute('inputmode'),
      minus: (function () { var r = document.getElementById('drill-deg-minus').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
      input: (function () { var r = document.getElementById('drill-deg-input').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()
    };
  });
  assert.strictEqual(sheet.auto, false, 'no Auto label');
  assert.deepStrictEqual(sheet.turns.map(function (t) { return t.disabled; }), [false, false, false], 'all turn options enabled');
  assert.deepStrictEqual(sheet.turns.map(function (t) { return t.text; }), ['Around left', 'Around right', 'Pass and back']);
  assert.strictEqual(sheet.turns.filter(function (t) { return t.on; })[0].kind, 'back', 'standard turn pre-selected');
  assert.strictEqual(sheet.radius, '4px 4px 0px 0px');
  assert.strictEqual(sheet.doneRadius, '4px');
  assert.strictEqual(sheet.help, '0°–180° · −/+ steps 7.5°');
  assert.strictEqual(sheet.deg, '180°');
  assert.strictEqual(sheet.mode, 'decimal');
  assert.deepStrictEqual(sheet.minus, [56, 48]);
  assert.deepStrictEqual(sheet.input, [112, 48]);

  await new Promise(function (r) { setTimeout(r, 300); });
  const routeBefore = JSON.stringify((await snap(page)).route);
  const conesBeforeTurn = (await snap(page)).cones;
  await page.click('[data-set-turn="left"]');
  await page.waitForFunction(function () { return document.querySelector('[data-set-turn="left"]').classList.contains('on'); });
  await new Promise(function (r) { setTimeout(r, 300); });
  let after = await snap(page);
  assert.notStrictEqual(JSON.stringify(after.route), routeBefore, 'route changes when another turn is tapped');
  const badge = await page.$eval('[data-turn="0"]', function (el) { return { text: el.textContent.trim(), label: el.getAttribute('aria-label') }; });
  assert.strictEqual(badge.text, '180°', 'Around left at 180 stays 180: ' + badge.text);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 180) < 0.01, 'cones stay at 180');
  assert.strictEqual(JSON.stringify(after.cones), JSON.stringify(conesBeforeTurn), 'cones do not move');
  assert.ok(Math.abs(dist(after.cones, 2, 3) - dist(conesBeforeTurn, 2, 3)) < 0.001, 'segment length kept');
  assert.strictEqual(await page.$eval('[data-set-turn="back"]', function (el) { return el.classList.contains('on'); }), false);
  await page.click('[data-set-turn="back"]');
  await page.waitForFunction(function () { return document.querySelector('[data-set-turn="back"]').classList.contains('on'); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 180) < 0.01, 'Pass and back returns to 180');
  await page.click('#drill-turn-done');
  await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });

  // 3. Exact typed degrees rotate the next cone; +/- step 7.5.
  await openSheet(page, 0);
  const lenBefore = dist((await snap(page)).cones, 2, 3);
  await typeDegrees(page, '62');
  after = await snap(page);
  assert.strictEqual(await page.$eval('#drill-deg-input', function (el) { return el.value; }), '62°');
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 62) < 0.01, 'typed 62 stays exact: ' + angleAt(after.cones, 1, 2, 3));
  assert.ok(Math.abs(dist(after.cones, 2, 3) - lenBefore) < 0.001, 'outgoing length kept');
  assert.strictEqual(await page.$eval('[data-turn="0"]', function (el) { return el.textContent.trim(); }), '62°');

  await typeDegrees(page, '37.5');
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 37.5) < 0.01, 'typed 37.5');
  await typeDegrees(page, '41');
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 41) < 0.01, 'typed 41 is not snapped to 37.5 or 45: ' + angleAt(after.cones, 1, 2, 3));
  assert.strictEqual(await page.$eval('#drill-deg-input', function (el) { return el.value; }), '41°');

  await page.click('#drill-deg-plus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 48.5) < 0.01, '+ steps 7.5: ' + angleAt(after.cones, 1, 2, 3));
  await page.click('#drill-deg-minus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 41) < 0.01, '- steps 7.5');

  await typeDegrees(page, '250');
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 180) < 0.01, 'typed value clamps to 180');
  await page.click('#drill-deg-plus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 180) < 0.01, '+ stops at 180');
  await page.click('#drill-deg-minus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 172.5) < 0.01, '- from 180 goes to 172.5: ' + angleAt(after.cones, 1, 2, 3));

  await typeDegrees(page, '0');
  after = await snap(page);
  assert.ok(angleAt(after.cones, 1, 2, 3) < 0.01, 'typed 0');
  await page.click('#drill-deg-minus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(angleAt(after.cones, 1, 2, 3) < 0.01, '- stops at 0');
  await page.click('#drill-deg-plus');
  await new Promise(function (r) { setTimeout(r, 100); });
  after = await snap(page);
  assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - 7.5) < 0.01, '+ from 0 goes to 7.5: ' + angleAt(after.cones, 1, 2, 3));
  assert.deepStrictEqual(page.__errors, []);
  await page.close();

  // Cone drag still snaps to 7.5.
  page = await openSetup(browser, '#/drills/new');
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  await page.tap('#drill-tool-cone');
  async function tapYard(x, y) {
    await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
    const p = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
    await page.touchscreen.tap(p.x, p.y);
    await new Promise(function (r) { setTimeout(r, 200); });
  }
  await tapYard(cx - 30, cy);
  await tapYard(cx, cy);
  await tapYard(cx - 28, cy + 23);
  let cones = (await snap(page)).cones;
  assert.strictEqual(cones.length, 3);
  const c3 = await page.evaluate(function () { return WBDrills.yardToClient(WBDrills.snapshot().cones[2].x, WBDrills.snapshot().cones[2].y); });
  const c2 = await page.evaluate(function () { return WBDrills.yardToClient(WBDrills.snapshot().cones[1].x, WBDrills.snapshot().cones[1].y); });
  await page.touchscreen.touchStart(c3.x, c3.y - 10);
  for (var step = 1; step <= 8; step++) {
    await page.touchscreen.touchMove(c3.x + (c2.x - 30 - c3.x) * step / 8, c3.y - 10 + (c2.y + 34 - (c3.y - 10)) * step / 8);
  }
  await page.touchscreen.touchEnd();
  await new Promise(function (r) { setTimeout(r, 200); });
  cones = (await snap(page)).cones;
  const dragged = angleAt(cones, 1, 2, 3);
  const snapped = Math.round(dragged / 7.5) * 7.5;
  assert.ok(Math.abs(dragged - snapped) < 0.05, 'cone drag snaps to 7.5: ' + dragged);
  assert.deepStrictEqual(page.__errors, []);
  await page.close();


  function sideAt(cones, a, b, c) {
    function by(n) { return cones.filter(function (x) { return x.n === n; })[0]; }
    return G.turn(by(a), by(b), by(c)).side;
  }

  // Bugbot 1: leaving setup while the header rename is focused must not throw
  // or carry the abandoned name into the next drill.
  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.evaluate(function () { document.getElementById('drill-name-input').value = ''; });
  await page.keyboard.type('Abandoned name');
  // Moving straight to another setup keeps the header, so the old rename blur lands there.
  await page.evaluate(function () { location.hash = '#/drills/new'; });
  await page.waitForSelector('#drill-name-btn');
  await new Promise(function (r) { setTimeout(r, 800); });
  assert.deepStrictEqual(page.__errors, [], 'leaving during rename does not throw');
  await page.evaluate(function () { location.hash = '#/drills/new'; });
  await page.waitForSelector('#drill-name-btn');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0; });
  await new Promise(function (r) { setTimeout(r, 300); });
  assert.strictEqual((await snap(page)).name, '', 'abandoned rename does not reach the next drill');
  assert.strictEqual(await page.$eval('#title .drill-bar-name-text', function (el) { return el.textContent.trim(); }), 'New drill');
  assert.deepStrictEqual(page.__errors, []);
  // Rename still works afterwards.
  await page.click('#drill-name-btn');
  await page.waitForSelector('#drill-name-input');
  await page.keyboard.type('Kept');
  await page.evaluate(function () { document.getElementById('drill-name-input').blur(); });
  await page.waitForSelector('#drill-name-btn');
  assert.strictEqual((await snap(page)).name, 'Kept');
  await page.close();

  // Bugbot 2: Enter followed by blur keeps the failure note visible.
  page = await openSetup(browser, '#/drills/new');
  await page.tap('#drill-tool-cone');
  async function tapYard2(x, y) {
    await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
    const p = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
    await page.touchscreen.tap(p.x, p.y);
    await new Promise(function (r) { setTimeout(r, 200); });
  }
  const box2 = G.bounds();
  const cx2 = (box2.minX + box2.maxX) / 2;
  const cy2 = (box2.minY + box2.maxY) / 2;
  await tapYard2(cx2 - 30, cy2);
  await tapYard2(cx2, cy2);
  await page.$eval('#drill-add-lap', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap('#drill-add-lap');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  let snapNow = await snap(page);
  assert.strictEqual(snapNow.segments.length, 2, '+ lap makes a there-and-back lap');
  assert.strictEqual(snapNow.segments[1].to, 1);
  await openSheet(page, 0);
  await page.click('#drill-deg-input');
  await page.evaluate(function () { document.getElementById('drill-deg-input').value = ''; });
  await page.keyboard.type('62');
  await page.keyboard.press('Enter');
  await new Promise(function (r) { setTimeout(r, 200); });
  let note = await page.$eval('#drill-sheet-note', function (el) { return { text: el.textContent, hidden: el.hidden }; });
  assert.strictEqual(note.hidden, false, 'failed degrees edit shows a note after Enter');
  assert.ok(note.text.length > 0, 'note has text');
  assert.ok(Math.abs(angleAt((await snap(page)).cones, 1, 2, 1) - 180) < 0.01, 'cones stay put');
  // Invalid typed text on Enter also keeps its note.
  await page.click('#drill-deg-input');
  await page.evaluate(function () { document.getElementById('drill-deg-input').value = 'abc'; });
  await page.keyboard.press('Enter');
  await new Promise(function (r) { setTimeout(r, 200); });
  note = await page.$eval('#drill-sheet-note', function (el) { return { text: el.textContent, hidden: el.hidden }; });
  assert.strictEqual(note.hidden, false, 'invalid degrees note stays after Enter');
  assert.strictEqual(note.text, 'Enter degrees from 0 to 180.');
  assert.deepStrictEqual(page.__errors, []);
  await page.close();

  // Bugbot 3: going to 180 and back keeps the same left/right side.
  for (const pick of ['right', 'left']) {
    page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
    await openSheet(page, 0);
    await page.click('[data-set-turn="' + pick + '"]');
    await new Promise(function (r) { setTimeout(r, 200); });
    let side = (await snap(page)).segments[0].lastTurnSide;
    assert.strictEqual(side, pick, 'chosen side ' + pick + ' got ' + side);
    assert.ok(Math.abs(angleAt((await snap(page)).cones, 1, 2, 3) - 180) < 0.01, 'Around at 180 keeps 180');
    await typeDegrees(page, '180');
    assert.ok(Math.abs(angleAt((await snap(page)).cones, 1, 2, 3) - 180) < 0.01, 'reaches 180');
    await typeDegrees(page, '60');
    let conesNow = (await snap(page)).cones;
    assert.ok(Math.abs(angleAt(conesNow, 1, 2, 3) - 60) < 0.01, 'back to 60');
    side = sideAt(conesNow, 1, 2, 3);
    assert.strictEqual(side, pick, 'side stays ' + pick + ' after leaving 180, got ' + side);
    await page.click('#drill-deg-minus');
    await new Promise(function (r) { setTimeout(r, 100); });
    assert.strictEqual(sideAt((await snap(page)).cones, 1, 2, 3), pick, 'step keeps side');
    assert.deepStrictEqual(page.__errors, []);
    await page.close();
  }


  // Around left / Around right at 180° keep 180° and loop around the far side.
  function routePoints(snapShot) {
    const pts = [];
    snapShot.route.forEach(function (seg) { pts.push(seg.a); pts.push(seg.b); });
    return pts;
  }
  function anchorOf(snapShot, n) {
    return snapShot.anchors.filter(function (a) { return a.n === n; })[0];
  }
  for (const pick of ['left', 'right']) {
    page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
    const beforePick = await snap(page);
    await openSheet(page, 0);
    await page.click('[data-set-turn="' + pick + '"]');
    await new Promise(function (r) { setTimeout(r, 300); });
    let st = await snap(page);
    assert.strictEqual(await page.$eval('#drill-deg-input', function (el) { return el.value; }), '180°', pick + ' keeps 180');
    assert.strictEqual(JSON.stringify(st.cones), JSON.stringify(beforePick.cones), pick + ' keeps cones');
    assert.strictEqual(st.segments[0].turnChoice, pick);
    assert.strictEqual(st.segments[0].lastTurnSide, pick);
    // Far side of cone 2 is past it along the incoming direction (cone 1 -> cone 2).
    const c1 = anchorOf(st, 1);
    const c2 = anchorOf(st, 2);
    const len = Math.hypot(c2.x - c1.x, c2.y - c1.y);
    const dir = { x: (c2.x - c1.x) / len, y: (c2.y - c1.y) / len };
    const pts = routePoints(st);
    const far = pts.some(function (p) {
      const along = (p.x - c2.x) * dir.x + (p.y - c2.y) * dir.y;
      const across = Math.abs(-(p.x - c2.x) * dir.y + (p.y - c2.y) * dir.x);
      return along > 8 && across < 3;
    });
    assert.ok(far, pick + ' route passes the far side of cone 2');
    // Return leg runs on the opposite side of the incoming lane.
    const c3 = anchorOf(st, 3);
    const incomingSide = pts.filter(function (p) {
      return p.x >= c1.x - 0.5 && p.x <= c2.x + 0.5;
    }).map(function (p) { return p.y - c2.y; }).filter(function (v) { return Math.abs(v) > 6; });
    const returnSide = pts.filter(function (p) {
      return p.x >= c3.x - 0.5 && p.x <= c2.x + 0.5;
    }).map(function (p) { return p.y - c2.y; }).filter(function (v) { return Math.abs(v) > 6; });
    assert.ok(incomingSide.length && returnSide.length, 'lanes found ' + JSON.stringify({ c1: c1, c2: c2, c3: c3, pts: pts }));
    // Around left exits above the return line (negative screen y); Around right exits below.
    const exitSign = Math.sign(returnSide[returnSide.length - 1]);
    assert.strictEqual(exitSign, pick === 'left' ? -1 : 1, pick + ' exits on its own side, got ' + exitSign);
    // Re-entering 180 keeps the Around choice.
    await typeDegrees(page, '180');
    st = await snap(page);
    assert.strictEqual(st.segments[0].turnChoice, pick, 'choice kept after re-entering 180');
    assert.strictEqual(await page.$eval('[data-set-turn="' + pick + '"]', function (el) { return el.classList.contains('on'); }), true);
    assert.deepStrictEqual(page.__errors, []);
    await page.close();
  }


  // 180° Around left and Around right draw distinct routes, exits, and finishes.
  (function () {
    const pts = [{ n: 1, x: 0, y: 0 }, { n: 2, x: 100, y: 0 }, { n: 3, x: -80, y: 0 }];
    function lower(anchor) {
      const midY = anchor.y - 7 + 6;
      return [
        { x: anchor.x - 2.75, y: midY },
        { x: anchor.x + 2.75, y: midY },
        { x: anchor.x + 5.5, y: anchor.y + 5 },
        { x: anchor.x - 5.5, y: anchor.y + 5 }
      ];
    }
    function orient(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
    function onSeg(a, b, p) {
      return p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 &&
        p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
    }
    function crosses(a, b, c, d) {
      const sgn = function (v) { return v > 1e-6 ? 1 : (v < -1e-6 ? -1 : 0); };
      const o1 = sgn(orient(a, b, c)), o2 = sgn(orient(a, b, d)), o3 = sgn(orient(c, d, a)), o4 = sgn(orient(c, d, b));
      if (o1 !== o2 && o3 !== o4) return true;
      if (o1 === 0 && onSeg(a, b, c)) return true;
      if (o2 === 0 && onSeg(a, b, d)) return true;
      if (o3 === 0 && onSeg(c, d, a)) return true;
      if (o4 === 0 && onSeg(c, d, b)) return true;
      return false;
    }
    function inside(p, poly) {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const pi = poly[i], pj = poly[j];
        if (((pi.y > p.y) !== (pj.y > p.y)) && (p.x < (pj.x - pi.x) * (p.y - pi.y) / (pj.y - pi.y) + pi.x)) c = !c;
      }
      return c;
    }
    function hitsBase(a, b, cone) {
      const poly = lower(cone);
      if (inside(a, poly) || inside(b, poly)) return true;
      for (let i = 0; i < poly.length; i++) if (crosses(a, b, poly[i], poly[(i + 1) % poly.length])) return true;
      return false;
    }
    function exitY(plan) {
      const ys = plan.lane.filter(function (p) { return p.x < -20 && p.x > -90 && Math.abs(p.y) > 6; }).map(function (p) { return p.y; });
      return ys[ys.length - 1];
    }
    function sweepSign(plan) {
      // Order of the far-side point relative to the entry: left decreases screen angle.
      const cone = pts[1];
      const arc = plan.lane.filter(function (p) { return Math.hypot(p.x - cone.x, p.y - cone.y) > 12 && Math.hypot(p.x - cone.x, p.y - cone.y) < 18 && p.x >= cone.x - 1; });
      const far = arc.filter(function (p) { return p.x > cone.x + 8; })[0];
      const before = arc[0];
      return Math.sign(far.y - before.y) || Math.sign(before.y);
    }
    for (const start of ['right', 'left']) {
      const left = G.runnerPlan(pts, start, [null, 'left'], 24);
      const right = G.runnerPlan(pts, start, [null, 'right'], 24);
      assert.ok(exitY(left) < -6, start + ' Around left exits above, got ' + exitY(left));
      assert.ok(exitY(right) > 6, start + ' Around right exits below, got ' + exitY(right));
      assert.ok(Math.sign(left.finish.y) !== Math.sign(right.finish.y), start + ' finish dots are on opposite sides');
      assert.ok(left.finish.y < 0, start + ' Around left finish follows the left exit');
      assert.ok(right.finish.y > 0, start + ' Around right finish follows the right exit');
      assert.notStrictEqual(JSON.stringify(left.lane), JSON.stringify(right.lane), start + ' routes differ');
      [left, right].forEach(function (plan, idx) {
        for (let i = 1; i < plan.lane.length; i++) {
          pts.forEach(function (cone) {
            assert.ok(!hitsBase(plan.lane[i - 1], plan.lane[i], cone), start + ' ' + (idx ? 'right' : 'left') + ' crosses cone ' + cone.n + ' base');
          });
        }
      });
    }
  })();

  // Start side flips the remembered side too.
  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
  await openSheet(page, 0);
  await page.click('[data-set-turn="left"]');
  await new Promise(function (r) { setTimeout(r, 200); });
  await page.click('#drill-turn-done');
  await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
  let beforeSide = (await snap(page)).segments[0];
  assert.strictEqual(beforeSide.lastTurnSide, 'left');
  await page.click('#drill-start-side');
  await new Promise(function (r) { setTimeout(r, 300); });
  let afterSide = (await snap(page)).segments[0];
  assert.strictEqual(afterSide.turnChoice, 'right', 'start side flips turn choice');
  assert.strictEqual(afterSide.lastTurnSide, 'right', 'start side flips remembered side');
  assert.deepStrictEqual(page.__errors, []);
  await page.close();

  // Dragging a cone updates the remembered side used by a later Degrees edit.
  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
  await openSheet(page, 0);
  await page.click('[data-set-turn="left"]');
  await new Promise(function (r) { setTimeout(r, 200); });
  await typeDegrees(page, '90');
  await page.click('#drill-turn-done');
  await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
  let st0 = await snap(page);
  assert.strictEqual(st0.segments[0].lastTurnSide, 'left', 'left side remembered');
  await page.tap('#drill-tool-cone');
  // Drag cone 3 across to the other side of the incoming line.
  const a3 = await page.evaluate(function () { const s = WBDrills.snapshot(); const c = s.cones[2]; return WBDrills.yardToClient(c.x, c.y); });
  const a2 = await page.evaluate(function () { const s = WBDrills.snapshot(); const c = s.cones[1]; return WBDrills.yardToClient(c.x, c.y); });
  const a1 = await page.evaluate(function () { const s = WBDrills.snapshot(); const c = s.cones[0]; return WBDrills.yardToClient(c.x, c.y); });
  // Reflect cone 3 across the line through cones 1 and 2 (screen).
  const lx = a2.x - a1.x;
  const ly = a2.y - a1.y;
  const ll = lx * lx + ly * ly;
  const tt = ((a3.x - a1.x) * lx + (a3.y - a1.y) * ly) / ll;
  const proj = { x: a1.x + tt * lx, y: a1.y + tt * ly };
  const target = { x: 2 * proj.x - a3.x, y: 2 * proj.y - a3.y };
  await page.touchscreen.touchStart(a3.x, a3.y - 8);
  for (let step = 1; step <= 10; step++) {
    await page.touchscreen.touchMove(a3.x + (target.x - a3.x) * step / 10, a3.y - 8 + (target.y - (a3.y - 8)) * step / 10);
  }
  await page.touchscreen.touchEnd();
  await new Promise(function (r) { setTimeout(r, 300); });
  let st1 = await snap(page);
  const draggedSide = sideAt(st1.cones, 1, 2, 3);
  console.log('drag sides', st0.segments[0].lastTurnSide, draggedSide, st1.segments[0].lastTurnSide, angleAt(st1.cones, 1, 2, 3));
  assert.ok(draggedSide === 'left' || draggedSide === 'right', 'drag ends on a clear side');
  assert.strictEqual(st1.segments[0].lastTurnSide, draggedSide, 'drag updates remembered side');
  await openSheet(page, 0);
  await typeDegrees(page, '180');
  await typeDegrees(page, '60');
  const afterDeg = await snap(page);
  assert.strictEqual(sideAt(afterDeg.cones, 1, 2, 3), draggedSide, 'later Degrees edit uses the side from the drag');
  assert.deepStrictEqual(page.__errors, []);
  await page.close();


  // Tapping a Turn option never moves cones. Degrees edits still rotate them.
  for (const deg of ['0', '90', '165', '180']) {
    page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup');
    await openSheet(page, 0);
    await typeDegrees(page, deg);
    const before = await snap(page);
    const beforeCones = JSON.stringify(before.cones);
    const beforeAngle = angleAt(before.cones, 1, 2, 3);
    for (const pick of ['left', 'right', 'back']) {
      await page.click('[data-set-turn="' + pick + '"]');
      await new Promise(function (r) { setTimeout(r, 200); });
      const after = await snap(page);
      assert.strictEqual(JSON.stringify(after.cones), beforeCones, deg + '° tap ' + pick + ' moved cones');
      assert.ok(Math.abs(angleAt(after.cones, 1, 2, 3) - beforeAngle) < 0.05, deg + '° tap ' + pick + ' changed angle');
      assert.strictEqual(after.segments[0].turnChoice, pick, deg + '° stores ' + pick);
      if (pick === 'back') {
        const shown = await page.$eval('#drill-deg-input', function (el) { return el.value; });
        const expect = Math.round(beforeAngle * 1000) / 1000;
        assert.ok(Math.abs(parseFloat(shown) - beforeAngle) < 0.2, 'Pass and back shows geometric degrees ' + shown + ' vs ' + beforeAngle);
      }
    }
    const conesNow = JSON.stringify((await snap(page)).cones);
    await typeDegrees(page, deg === '90' ? '45' : '90');
    const rotated = await snap(page);
    assert.notStrictEqual(JSON.stringify(rotated.cones), conesNow, 'editing Degrees rotates cones from ' + deg);
    assert.deepStrictEqual(page.__errors, []);
    await page.close();
  }

  // Straight 0° corner: tapping Around left or Around right keeps the cones straight.
  (function () {
    const pts = [{ n: 1, x: 0, y: 0 }, { n: 2, x: 100, y: 0 }, { n: 3, x: 200, y: 0 }];
    const left = G.runnerPlan(pts, 'right', [null, 'left'], 24);
    const right = G.runnerPlan(pts, 'right', [null, 'right'], 24);
    assert.strictEqual(left.turns[1].degrees, 0);
    assert.strictEqual(right.turns[1].degrees, 0);
    assert.ok(left.lane.length > 2 && right.lane.length > 2, 'straight routes draw');
  })();

  // Side-switch into a 180° Around turn advances forward and does not step back.
  (function () {
    function check(pts, start, pick, label) {
      const plan = G.runnerPlan(pts, start, [null, pick], 24);
      const prev = pts[0];
      const cone = pts[1];
      const len = Math.hypot(cone.x - prev.x, cone.y - prev.y);
      const dir = { x: (cone.x - prev.x) / len, y: (cone.y - prev.y) / len };
      const along = function (p) { return (p.x - prev.x) * dir.x + (p.y - prev.y) * dir.y; };
      // Start of the incoming leg: first point beside the previous cone on the lane.
      let startIdx = 0;
      for (let i = 0; i < plan.lane.length; i++) {
        if (Math.abs(along(plan.lane[i])) < 1.2) startIdx = i;
      }
      let endIdx = plan.lane.length - 1;
      for (let i = startIdx; i < plan.lane.length; i++) {
        if (along(plan.lane[i]) > len + 1) { endIdx = i; break; }
      }
      let prevAlong = along(plan.lane[startIdx]);
      for (let i = startIdx; i <= endIdx; i++) {
        const a = along(plan.lane[i]);
        assert.ok(a >= -0.6, label + ' stays ahead of previous cone: ' + JSON.stringify(plan.lane[i]));
        assert.ok(a + 0.6 >= prevAlong, label + ' does not step back along the leg: ' + prevAlong.toFixed(2) + ' -> ' + a.toFixed(2) + ' at ' + JSON.stringify(plan.lane[i]));
        if (a < len + 1) assert.ok(a <= len + 1.2, label + ' stays before the far side');
        prevAlong = Math.max(prevAlong, a);
      }
      return plan;
    }
    const short = [{ n: 1, x: 0, y: 0 }, { n: 2, x: 12, y: 0 }, { n: 3, x: -40, y: 0 }];
    check(short, 'right', 'right', 'short leg');
    const long = [{ n: 1, x: 0, y: 0 }, { n: 2, x: 100, y: 0 }, { n: 3, x: -80, y: 0 }];
    const right = check(long, 'right', 'right', 'long Around right');
    const left = check(long, 'right', 'left', 'long Around left');
    assert.notStrictEqual(JSON.stringify(left.lane), JSON.stringify(right.lane), 'Around left and Around right stay distinct');
    assert.ok(Math.sign(left.finish.y) !== Math.sign(right.finish.y), 'finish dots stay on opposite sides');
    const beforeArc = right.lane.filter(function (p) { return p.x > 1 && p.x < 99 && p.y > 6; });
    assert.strictEqual(beforeArc.length, 0, 'diagonal crossover leaves the old side before reaching the cone: ' + JSON.stringify(beforeArc));
  })();


  // Very short incoming leg: side-switch must not cross either cone base.
  (function () {
    function lower(anchor) {
      const midY = anchor.y - 7 + 6;
      return [
        { x: anchor.x - 2.75, y: midY },
        { x: anchor.x + 2.75, y: midY },
        { x: anchor.x + 5.5, y: anchor.y + 5 },
        { x: anchor.x - 5.5, y: anchor.y + 5 }
      ];
    }
    function orient(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
    function onSeg(a, b, p) {
      return p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 &&
        p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
    }
    function crosses(a, b, c, d) {
      const sgn = function (v) { return v > 1e-6 ? 1 : (v < -1e-6 ? -1 : 0); };
      const o1 = sgn(orient(a, b, c)), o2 = sgn(orient(a, b, d)), o3 = sgn(orient(c, d, a)), o4 = sgn(orient(c, d, b));
      if (o1 !== o2 && o3 !== o4) return true;
      if (o1 === 0 && onSeg(a, b, c)) return true;
      if (o2 === 0 && onSeg(a, b, d)) return true;
      if (o3 === 0 && onSeg(c, d, a)) return true;
      if (o4 === 0 && onSeg(c, d, b)) return true;
      return false;
    }
    function inside(p, poly) {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const pi = poly[i], pj = poly[j];
        if (((pi.y > p.y) !== (pj.y > p.y)) && (p.x < (pj.x - pi.x) * (p.y - pi.y) / (pj.y - pi.y) + pi.x)) c = !c;
      }
      return c;
    }
    function hitsBase(a, b, cone) {
      const poly = lower(cone);
      if (inside(a, poly) || inside(b, poly)) return true;
      for (let i = 0; i < poly.length; i++) if (crosses(a, b, poly[i], poly[(i + 1) % poly.length])) return true;
      return false;
    }
    for (const len of [5, 8, 12]) {
      const pts = [{ n: 1, x: 0, y: 0 }, { n: 2, x: len, y: 0 }, { n: 3, x: -60, y: 40 }];
      for (const [startSide, pick] of [['right', 'right'], ['left', 'left']]) {
        const plan = G.runnerPlan(pts, startSide, [null, pick], 24);
        for (let i = 1; i < plan.lane.length; i++) {
          [pts[0], pts[1]].forEach(function (cone) {
            assert.ok(!hitsBase(plan.lane[i - 1], plan.lane[i], cone), len + 'px ' + pick + ' crosses cone ' + cone.n + ' base between ' + JSON.stringify(plan.lane[i - 1]) + ' and ' + JSON.stringify(plan.lane[i]));
          });
        }
      }
    }
  })();

  await browser.close();
  console.log('speed-skills-header-turn-edit: ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
