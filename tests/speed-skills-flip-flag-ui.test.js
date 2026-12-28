// Flip button, flag adjust/clamp/reset, rotate/flip offsets, save/reload.
// node tests/speed-skills-flip-flag-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const DRILL_ID = 'f1a9f1a9-1111-4111-8111-111111111111';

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

function drillRow(extra) {
  return {
    id: DRILL_ID,
    name: '5-10-5 Pro Agility',
    unit: 'imperial',
    sort_order: 1,
    data: Object.assign({
      start: 'right',
      word: 'lap',
      cones: [{ n: 1, x: 40, y: 40 }, { n: 2, x: 50, y: 40 }, { n: 3, x: 30, y: 40 }],
      segments: [
        { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 20, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
        { from: 3, to: 1, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
      ]
    }, extra || {}),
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
        window.__drillRows = source;
        value.drills = function () { return Promise.resolve(JSON.parse(JSON.stringify(source))); };
        value.saveDrill = function (payload) {
          window.__drillSaves = window.__drillSaves || [];
          window.__drillSaves.push(JSON.parse(JSON.stringify(payload)));
          var copy = JSON.parse(JSON.stringify(payload));
          copy.id = copy.id || (saved && saved.id) || 'f1a9f1a9-1111-4111-8111-111111111111';
          copy.sort_order = 1;
          copy.created_at = '2026-12-28T00:00:00Z';
          copy.updated_at = '2026-12-28T01:00:00Z';
          source[0] = copy;
          return Promise.resolve(JSON.parse(JSON.stringify(copy)));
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

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

async function drag(page, from, to) {
  await page.touchscreen.touchStart(from.x, from.y);
  for (var step = 1; step <= 8; step++) {
    await page.touchscreen.touchMove(
      from.x + (to.x - from.x) * step / 8,
      from.y + (to.y - from.y) * step / 8
    );
  }
  await page.touchscreen.touchEnd();
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow());
  const ui = await page.evaluate(function () {
    var bar = document.getElementById('drill-fit-bar');
    var ids = Array.prototype.map.call(bar.querySelectorAll('button'), function (b) { return b.id; });
    var tools = Array.prototype.map.call(document.querySelectorAll('.drill-tools button'), function (el) {
      return (el.innerText || '').replace(/\s+/g, ' ').trim();
    });
    var flip = document.getElementById('drill-flip');
    var start = document.getElementById('drill-flag-start');
    var finish = document.getElementById('drill-flag-finish');
    var cone = document.getElementById('drill-tool-cone');
    return {
      ids: ids,
      tools: tools,
      startSide: !!document.getElementById('drill-start-side'),
      flipLabel: flip.getAttribute('aria-label'),
      flipW: flip.getBoundingClientRect().width,
      barW: bar.getBoundingClientRect().width,
      barH: bar.getBoundingClientRect().height,
      toolsH: document.querySelector('.drill-tools').getBoundingClientRect().height,
      startPressed: start.getAttribute('aria-pressed'),
      finishPressed: finish.getAttribute('aria-pressed'),
      conePressed: cone.getAttribute('aria-pressed'),
      hint: !!document.getElementById('drill-flag-hint'),
      startIcon: start.querySelector('svg').getBoundingClientRect().width,
      finishIcon: finish.querySelector('svg').getBoundingClientRect().width
    };
  });
  assert.deepStrictEqual(ui.ids, ['drill-replay', 'drill-fit-apply', 'drill-rotate-left', 'drill-rotate-right', 'drill-flip']);
  assert.deepStrictEqual(ui.tools, ['Cone', 'Start flag', 'Finish flag']);
  assert.strictEqual(ui.startSide, false, 'Start side removed');
  assert.strictEqual(ui.flipLabel, 'Flip start side');
  assert.ok(Math.abs(ui.flipW - 60) <= 1, 'flip width ' + ui.flipW);
  assert.ok(Math.abs(ui.barW - 326) <= 1, 'bar width ' + ui.barW);
  assert.ok(Math.abs(ui.barH - 44) <= 1, 'bar height ' + ui.barH);
  assert.ok(Math.abs(ui.toolsH - 44) <= 1, 'tools height ' + ui.toolsH);
  assert.strictEqual(ui.startPressed, 'false');
  assert.strictEqual(ui.finishPressed, 'false');
  assert.strictEqual(ui.conePressed, 'false');
  assert.strictEqual(ui.hint, false, 'no hint until a flag is selected');
  assert.ok(Math.abs(ui.startIcon - 15) <= 1, 'start flag icon 15px');
  assert.ok(Math.abs(ui.finishIcon - 15) <= 1, 'finish flag icon 15px');

  const startBefore = (await snap(page)).start;
  await page.tap('#drill-flip');
  await page.waitForFunction(function (prev) { return WBDrills.snapshot().start !== prev; }, {}, startBefore);
  assert.strictEqual((await snap(page)).flagAdjust, '');
  await page.tap('#drill-flip');
  await page.waitForFunction(function (prev) { return WBDrills.snapshot().start === prev; }, {}, startBefore);

  await page.tap('#drill-flag-start');
  await page.waitForSelector('#drill-flag-hint');
  let selected = await page.evaluate(function () {
    var btn = document.getElementById('drill-flag-start');
    var hint = document.getElementById('drill-flag-hint');
    return {
      pressed: btn.getAttribute('aria-pressed'),
      bg: getComputedStyle(btn).backgroundColor,
      color: getComputedStyle(btn).color,
      hint: hint.textContent.replace(/\s+/g, ' ').trim(),
      hintH: hint.getBoundingClientRect().height,
      cone: document.getElementById('drill-tool-cone').getAttribute('aria-pressed'),
      finish: document.getElementById('drill-flag-finish').getAttribute('aria-pressed'),
      adjust: WBDrills.snapshot().flagAdjust
    };
  });
  assert.strictEqual(selected.pressed, 'true');
  assert.strictEqual(selected.bg, 'rgb(37, 99, 235)');
  assert.strictEqual(selected.color, 'rgb(255, 255, 255)');
  assert.ok(selected.hint.indexOf('Drag Start flag within the 2-square circle.') === 0, selected.hint);
  assert.ok(Math.abs(selected.hintH - 33) <= 1, 'hint height ' + selected.hintH);
  assert.strictEqual(selected.cone, 'false');
  assert.strictEqual(selected.finish, 'false');
  assert.strictEqual(selected.adjust, 'start');

  const beforeDrag = await snap(page);
  async function canvasBoxNow() {
    return page.$eval('#drill-canvas', function (el) {
      el.scrollIntoView({ block: 'center' });
      var r = el.getBoundingClientRect();
      return { left: r.left, top: r.top };
    });
  }
  let canvasBox = await canvasBoxNow();
  const from = {
    x: canvasBox.left + beforeDrag.startFlag.x,
    y: canvasBox.top + beforeDrag.startFlag.y
  };
  await drag(page, from, { x: from.x + 18, y: from.y - 10 });
  await page.waitForFunction(function () {
    var off = WBDrills.snapshot().startFlagOffset;
    return off && (Math.abs(off.dx) > 0.05 || Math.abs(off.dy) > 0.05);
  });
  let moved = await snap(page);
  assert.ok(moved.startFlagOffset, 'start offset stored');
  assert.ok(Math.hypot(moved.startFlagOffset.dx, moved.startFlagOffset.dy) <= 2.000001, 'offset stays in radius 2');
  assert.ok(Math.hypot(moved.startFlag.x - moved.startFlagAnchor.x, moved.startFlag.y - moved.startFlagAnchor.y) > 2, 'flag moved off the default anchor');

  await drag(page, {
    x: canvasBox.left + moved.startFlag.x,
    y: canvasBox.top + moved.startFlag.y
  }, {
    x: canvasBox.left + moved.startFlagAnchor.x + 80,
    y: canvasBox.top + moved.startFlagAnchor.y
  });
  await new Promise(function (r) { setTimeout(r, 80); });
  const clamped = await snap(page);
  assert.ok(Math.hypot(clamped.startFlagOffset.dx, clamped.startFlagOffset.dy) <= 2.000001, 'drag outside the circle clamps');

  await page.$eval('#drill-flag-reset', function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.click('#drill-flag-reset');
  await page.waitForFunction(function () { return !WBDrills.snapshot().startFlagOffset; });
  const reset = await snap(page);
  nearFlag(reset.startFlag, reset.startFlagAnchor, 'reset returns the start flag to its default anchor');
  assert.strictEqual(reset.flagAdjust, 'start', 'reset stays in adjust mode');

  await page.click('#drill-flag-start');
  await page.waitForFunction(function () { return !document.getElementById('drill-flag-hint'); });
  assert.strictEqual((await snap(page)).flagAdjust, '');

  await page.click('#drill-flag-finish');
  await page.waitForSelector('#drill-flag-hint');
  assert.ok((await page.$eval('#drill-flag-hint', function (el) { return el.textContent; })).indexOf('Finish flag') !== -1);
  await page.click('#drill-tool-cone');
  await page.waitForFunction(function () { return !document.getElementById('drill-flag-hint'); });
  assert.strictEqual((await snap(page)).flagAdjust, '', 'Cone exits flag adjust');

  // Place a start offset, then rotate and flip.
  await page.click('#drill-tool-cone');
  await page.click('#drill-flag-start');
  await page.waitForSelector('#drill-flag-hint');
  canvasBox = await canvasBoxNow();
  const ready = await snap(page);
  await drag(page, {
    x: canvasBox.left + ready.startFlag.x,
    y: canvasBox.top + ready.startFlag.y
  }, {
    x: canvasBox.left + ready.startFlag.x + 12,
    y: canvasBox.top + ready.startFlag.y - 8
  });
  await page.waitForFunction(function () { return !!WBDrills.snapshot().startFlagOffset; });
  const beforeRotate = (await snap(page)).startFlagOffset;
  await page.click('#drill-flag-start');
  await page.click('#drill-rotate-left');
  await new Promise(function (r) { setTimeout(r, 120); });
  const afterRotate = (await snap(page)).startFlagOffset;
  const expectRotate = G.rotateFlagOffset(beforeRotate, 'left');
  assert.ok(afterRotate, 'rotate keeps a start offset');
  assert.ok(Math.abs(afterRotate.dx - expectRotate.dx) < 1e-6 && Math.abs(afterRotate.dy - expectRotate.dy) < 1e-6, 'rotate left turns the offset');

  const beforeFlip = await snap(page);
  const c1 = beforeFlip.cones.filter(function (c) { return c.n === 1; })[0];
  const c2 = beforeFlip.cones.filter(function (c) { return c.n === beforeFlip.segments[0].to; })[0];
  await page.click('#drill-flip');
  await new Promise(function (r) { setTimeout(r, 150); });
  const afterFlip = (await snap(page)).startFlagOffset;
  const expectFlip = G.reflectFlagOffset(beforeFlip.startFlagOffset, { x: c2.x - c1.x, y: c2.y - c1.y });
  assert.ok(afterFlip, 'flip keeps a start offset');
  assert.ok(Math.abs(afterFlip.dx - expectFlip.dx) < 1e-6 && Math.abs(afterFlip.dy - expectFlip.dy) < 1e-6, 'flip reflects the offset across leg 1');

  await page.click('#drill-save');
  await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length; });
  const saved = await page.evaluate(function () { return window.__drillSaves[window.__drillSaves.length - 1]; });
  assert.ok(saved.data.startFlag, 'non-zero start offset is saved');
  assert.strictEqual(saved.data.finishFlag, undefined, 'zero finish offset is omitted');
  assert.ok(!(saved.data.startFlag.dx === 0 && saved.data.startFlag.dy === 0), 'saved start offset is not zero');
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  const reload = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow({
    startFlag: { dx: 0.75, dy: -0.5 },
    finishFlag: { dx: -0.25, dy: 0.4 }
  }));
  const loaded = await snap(reload);
  assert.deepStrictEqual(loaded.startFlagOffset, { dx: 0.75, dy: -0.5 });
  assert.deepStrictEqual(loaded.finishFlagOffset, { dx: -0.25, dy: 0.4 });
  assert.ok(Math.hypot(loaded.startFlag.x - loaded.startFlagAnchor.x, loaded.startFlag.y - loaded.startFlagAnchor.y) > 1, 'setup draws the saved start offset');
  assert.ok(Math.hypot(loaded.finishFlag.x - loaded.finishFlagAnchor.x, loaded.finishFlag.y - loaded.finishFlagAnchor.y) > 1, 'setup draws the saved finish offset');

  await reload.evaluate(function () { WBDrills.showDot('start'); });
  const playStart = await snap(reload);
  assert.ok(Math.hypot(playStart.startFlag.x - playStart.startFlagAnchor.x, playStart.startFlag.y - playStart.startFlagAnchor.y) > 1, 'Play keeps the saved start offset');
  await reload.click('#drill-replay');
  await reload.waitForFunction(function () {
    var b = document.getElementById('drill-replay');
    return b && b.getAttribute('aria-label') === 'Stop';
  });
  const playing = await snap(reload);
  assert.ok(Math.hypot(playing.finishFlag.x - playing.finishFlagAnchor.x, playing.finishFlag.y - playing.finishFlagAnchor.y) > 1, 'Play/Run keeps the saved finish offset');
  await reload.click('#drill-replay');

  await reload.$eval('[data-del-lap="2"]', function (el) { el.scrollIntoView({ block: 'center' }); });
  await reload.click('[data-del-lap="2"]');
  await reload.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const afterDel = await snap(reload);
  assert.ok(afterDel.startFlag && afterDel.finishFlag, 'delete still places both flags');
  assert.ok(afterDel.startFlagAnchor && afterDel.finishFlagAnchor, 'delete still computes flag anchors');
  assert.deepStrictEqual(afterDel.startFlagOffset, { dx: 0.75, dy: -0.5 }, 'delete keeps the start offset');
  assert.strictEqual(reload.__errors.length, 0, reload.__errors.join('\n'));
  await reload.close();

  const blank = await openSetup(browser, '#/drills/new');
  await blank.tap('#drill-tool-cone');
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  async function tapYard(x, y) {
    await blank.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
    const p = await blank.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
    await blank.touchscreen.tap(p.x, p.y);
  }
  await tapYard(cx - 12, cy);
  await blank.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await tapYard(cx + 12, cy);
  await blank.waitForFunction(function () { return WBDrills.snapshot().cones.length === 2; });
  await blank.evaluate(function () {
    var nameBtn = document.getElementById('drill-name-btn');
    if (nameBtn) nameBtn.click();
  });
  await blank.waitForSelector('#drill-name-input');
  await blank.$eval('#drill-name-input', function (el) { el.value = 'Two cone'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await blank.click('#drill-save');
  await blank.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length; });
  const blankSave = await blank.evaluate(function () { return window.__drillSaves[0]; });
  assert.strictEqual(blankSave.data.startFlag, undefined, 'default save omits startFlag');
  assert.strictEqual(blankSave.data.finishFlag, undefined, 'default save omits finishFlag');
  assert.strictEqual(blank.__errors.length, 0, blank.__errors.join('\n'));
  await blank.close();

  await browser.close();
  console.log('speed skills flip flag ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

function nearFlag(flag, anchor, label) {
  assert.ok(flag && anchor, label);
  assert.ok(Math.hypot(flag.x - anchor.x, flag.y - anchor.y) < 0.6, label);
}
