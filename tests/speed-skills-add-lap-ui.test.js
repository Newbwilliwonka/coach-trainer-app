// Speed Skills setup: + lap / + leg, destination picker, Delete, and v5 layout.
// node tests/speed-skills-add-lap-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const DRILL_ID = 'd2d2d2d2-2222-4222-8222-222222222222';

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
  return Object.assign({
    id: DRILL_ID,
    name: '5-10-5 Pro Agility',
    unit: 'metric',
    sort_order: 1,
    data: {
      start: 'right',
      cones: [{ n: 1, x: 40, y: 27.5 }, { n: 2, x: 45, y: 27.5 }, { n: 3, x: 35, y: 27.5 }],
      segments: [
        { from: 1, to: 2, distance: 4.572, distanceUnit: 'm', event: '', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 9.144, distanceUnit: 'm', event: 'Coach note', move: 'sprint', turn: 'auto' }
      ]
    },
    created_at: '2026-12-26T00:00:00Z',
    updated_at: '2026-12-26T00:00:00Z'
  }, extra || {});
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

function snap(page) {
  return page.evaluate(function () { return WBDrills.snapshot(); });
}

async function tapYard(page, x, y) {
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const p = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
  await page.touchscreen.tap(p.x, p.y);
}

async function tapSel(page, sel) {
  await page.$eval(sel, function (el) { el.scrollIntoView({ block: 'center' }); });
  await page.tap(sel);
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  let page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow());
  const top = await page.evaluate(function () {
    var row = document.querySelector('.drill-top-row');
    var segs = Array.prototype.map.call(document.querySelectorAll('.drill-top-seg'), function (el) {
      var r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, text: el.innerText.replace(/\s+/g, ' ').trim() };
    });
    var labels = Array.prototype.map.call(document.querySelectorAll('.drill-top-col label'), function (el) {
      return el.textContent.trim();
    });
    return {
      labels: labels,
      segs: segs,
      gap: segs.length === 2 ? segs[1].w && (document.querySelectorAll('.drill-top-seg')[1].getBoundingClientRect().left - document.querySelectorAll('.drill-top-seg')[0].getBoundingClientRect().right) : 0,
      yard: !!document.querySelector('button[data-unit="imperial"]'),
      meterOn: document.querySelector('button[data-unit="metric"]').classList.contains('on'),
      lapOn: document.querySelector('button[data-word="lap"]').classList.contains('on'),
      word: WBDrills.snapshot().word,
      imperialLong: document.body.innerText.indexOf('Imperial (yards, feet)'),
      metricLong: document.body.innerText.indexOf('Metric (meters)')
    };
  });
  assert.deepStrictEqual(top.labels, ['Units', 'Lap / Leg']);
  assert.strictEqual(top.segs.length, 2);
  assert.ok(Math.abs(top.segs[0].w - 165) <= 2, 'Yard|Meter width ' + top.segs[0].w);
  assert.ok(Math.abs(top.segs[1].w - 165) <= 2, 'Lap|Leg width ' + top.segs[1].w);
  assert.ok(Math.abs(top.segs[0].h - 44) <= 1);
  assert.ok(Math.abs(top.gap - 12) <= 2, 'top gap ' + top.gap);
  assert.strictEqual(top.segs[0].text, 'Yard Meter');
  assert.strictEqual(top.segs[1].text, 'Lap Leg');
  assert.strictEqual(top.meterOn, true);
  assert.strictEqual(top.lapOn, true, 'missing word defaults to Lap');
  assert.strictEqual(top.word, 'lap');
  assert.strictEqual(top.imperialLong, -1);
  assert.strictEqual(top.metricLong, -1);

  const rowUi = await page.evaluate(function () {
    var group = document.querySelector('.drill-lap-group');
    var dest = group.querySelector('.drill-dest');
    var move = group.querySelector('.drill-move');
    var dist = group.querySelector('.drill-dist');
    var meters = group.querySelector('.drill-meters');
    var turn = group.querySelector('.drill-turn');
    var icon = group.querySelector('.drill-event-icon');
    var event = group.querySelector('.drill-event');
    var del = group.querySelector('.drill-del');
    var moveCs = getComputedStyle(move);
    var delCs = getComputedStyle(del);
    var distCs = getComputedStyle(dist);
    function box(el) {
      var r = el.getBoundingClientRect();
      return { w: r.width, h: r.height, x: r.left, right: r.right };
    }
    return {
      dest: box(dest),
      destText: dest.innerText.replace(/\s+/g, ''),
      move: box(move),
      moveBg: moveCs.backgroundColor,
      moveBorder: moveCs.borderTopWidth,
      moveShadow: moveCs.boxShadow,
      dist: box(dist),
      distBorderRight: distCs.borderRightWidth,
      distRadius: distCs.borderRadius,
      meters: meters ? meters.textContent.trim() : '',
      metersBlue: !!group.querySelector('.drill-lap-dist .seg'),
      turn: box(turn),
      icon: box(icon),
      iconText: icon.textContent.trim(),
      eventValue: event.value,
      eventPlaceholder: event.getAttribute('placeholder'),
      savedEvent: document.getElementById('drill-event-1').value,
      del: box(del),
      delBg: delCs.backgroundColor,
      delColor: delCs.color,
      add: document.getElementById('drill-add-lap') ? document.getElementById('drill-add-lap').textContent.trim() : '',
      head: document.querySelector('.drill-lap-head').innerText.replace(/\s+/g, ' ').trim()
    };
  });
  assert.ok(Math.abs(rowUi.dest.w - 42) <= 1, 'dest picker width ' + rowUi.dest.w);
  assert.ok(Math.abs(rowUi.dest.h - 44) <= 1);
  assert.ok(rowUi.destText.indexOf('2') !== -1);
  assert.ok(Math.abs(rowUi.move.w - 28) <= 1, 'move width ' + rowUi.move.w);
  assert.ok(rowUi.moveBg === 'rgba(0, 0, 0, 0)' || rowUi.moveBg === 'transparent');
  assert.strictEqual(rowUi.moveBorder, '0px');
  assert.ok(Math.abs(rowUi.dist.w - 54) <= 1, 'distance width ' + rowUi.dist.w);
  assert.strictEqual(rowUi.distBorderRight, '1px');
  assert.strictEqual(rowUi.meters, 'Meters');
  assert.strictEqual(rowUi.metersBlue, false);
  assert.ok(Math.abs(rowUi.turn.w - 82) <= 1, 'turn width ' + rowUi.turn.w);
  assert.ok(Math.abs(rowUi.icon.w - 56) <= 1);
  assert.strictEqual(rowUi.iconText, '');
  assert.strictEqual(rowUi.eventValue, '');
  assert.strictEqual(rowUi.eventPlaceholder, 'Event (optional)');
  assert.strictEqual(rowUi.savedEvent, 'Coach note', 'saved user event stays');
  assert.strictEqual(rowUi.delBg, 'rgb(229, 231, 235)');
  assert.strictEqual(rowUi.delColor, 'rgb(17, 24, 39)');
  assert.strictEqual(rowUi.add, '+ lap');
  assert.ok(rowUi.head.indexOf('LAP') !== -1);

  await tapSel(page, 'button[data-word="leg"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().word === 'leg'; });
  const legUi = await page.evaluate(function () {
    return {
      head: document.querySelector('.drill-lap-head span').textContent.trim(),
      add: document.getElementById('drill-add-lap').textContent.trim(),
      segs: WBDrills.snapshot().segments.map(function (seg) { return [seg.from, seg.to]; })
    };
  });
  assert.strictEqual(legUi.head, 'LEG');
  assert.strictEqual(legUi.add, '+ leg');
  assert.deepStrictEqual(legUi.segs, [[1, 2], [2, 3]], 'Lap | Leg only changes wording');

  const conesBefore = JSON.stringify((await snap(page)).cones);
  await tapSel(page, '#drill-add-lap');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 3; });
  let afterAdd = await snap(page);
  assert.deepStrictEqual(afterAdd.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 3], [3, 1]]);
  assert.strictEqual(JSON.stringify(afterAdd.cones), conesBefore, '+ leg does not move cones');
  assert.strictEqual(afterAdd.segments[2].distanceText, '4.6', 'return distance auto-fills at 1 decimal: ' + afterAdd.segments[2].distanceText);
  assert.strictEqual(afterAdd.segments[2].event, '');
  assert.strictEqual(afterAdd.segments[2].move, 'sprint');
  const lastTurn = await page.evaluate(function () {
    return {
      finish: !!document.querySelector('.drill-finish'),
      prevTurn: document.getElementById('drill-angle-1') ? document.getElementById('drill-angle-1').textContent.replace(/\s+/g, ' ').trim() : '',
      addCount: document.querySelectorAll('#drill-add-lap').length
    };
  });
  assert.strictEqual(lastTurn.finish, true);
  assert.ok(lastTurn.prevTurn.indexOf('180') !== -1, lastTurn.prevTurn);
  assert.strictEqual(lastTurn.addCount, 1);

  await tapSel(page, '[data-dest-open="1"]');
  await tapSel(page, '[data-dest-pick="1"][data-to="1"]');
  await page.waitForFunction(function () {
    var segs = WBDrills.snapshot().segments;
    return segs[1].to === 1 && segs[2].from === 1 && segs[2].to === 3;
  });
  let cascaded = await snap(page);
  assert.deepStrictEqual(cascaded.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 1], [1, 3]]);
  assert.strictEqual(JSON.stringify(cascaded.cones), conesBefore, 'destination edits do not move cones');
  assert.ok(cascaded.segments.every(function (seg) { return seg.from !== seg.to; }));
  const zeroTurn = await page.evaluate(function () {
    var btn = document.getElementById('drill-angle-1');
    var path = btn ? btn.querySelector('path') : null;
    return {
      text: btn ? btn.textContent.replace(/\s+/g, ' ').trim() : '',
      d: path ? path.getAttribute('d') : ''
    };
  });
  assert.ok(zeroTurn.text.indexOf('0°') !== -1, zeroTurn.text);
  assert.ok(zeroTurn.d.indexOf('M12 19V5') !== -1, '0° uses a straight upward arrow: ' + zeroTurn.d);

  await page.evaluate(function () {
    document.querySelector('[data-move="1"]').click();
  });
  await page.waitForSelector('#drill-sheet');
  await page.click('[data-set-move="shuffle"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments[1].move === 'shuffle'; });
  const shuffle = await page.$eval('[data-move="1"] path', function (el) { return el.getAttribute('d'); });
  assert.strictEqual(shuffle, 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4');
  await page.click('#drill-turn-done');

  await tapSel(page, '[data-del-lap="2"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  let afterDel = await snap(page);
  assert.deepStrictEqual(afterDel.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 1]]);
  assert.strictEqual(afterDel.cones.length, 2, 'unused cone removed');
  assert.ok(await page.$('.drill-finish'));

  await tapSel(page, 'button[data-unit="imperial"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().unit === 'imperial'; });
  const imperial = await page.evaluate(function () {
    var groups = Array.prototype.slice.call(document.querySelectorAll('.drill-lap-dist'));
    return {
      labels: groups.map(function (g) {
        var label = g.querySelector('.drill-meters');
        return label ? label.textContent.trim() : '';
      }),
      toggles: document.querySelectorAll('.drill-lap-dist .seg, [data-du]').length,
      feetText: Array.prototype.some.call(document.querySelectorAll('#drill-setup button'), function (b) {
        return b.textContent.trim() === 'Feet';
      }),
      distBorderRight: groups.length ? getComputedStyle(groups[0].querySelector('.drill-dist')).borderRightWidth : '',
      distRadius: groups.length ? getComputedStyle(groups[0].querySelector('.drill-dist')).borderTopRightRadius : '',
      labelGap: groups.length ? getComputedStyle(groups[0].querySelector('.drill-meters')).marginLeft : '',
      topUnits: Array.prototype.map.call(document.querySelectorAll('button[data-unit]'), function (b) { return b.textContent.trim(); }).join('|')
    };
  });
  assert.ok(imperial.labels.length > 0, 'imperial rows exist');
  imperial.labels.forEach(function (label) { assert.strictEqual(label, 'Yards'); });
  assert.strictEqual(imperial.toggles, 0, 'no Yards | Feet toggle in Yard mode');
  assert.strictEqual(imperial.feetText, false, 'no Feet button in Yard mode');
  assert.strictEqual(imperial.distBorderRight, '1px', 'Yard distance box matches the Metric box');
  assert.strictEqual(imperial.distRadius, '4px');
  assert.strictEqual(imperial.labelGap, '8px');
  assert.strictEqual(imperial.topUnits, 'Yard|Meter');

  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length === 1; });
  const saved = await page.evaluate(function () { return window.__drillSaves[0]; });
  assert.strictEqual(saved.data.word, 'leg');
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  // New drill: tapping an existing cone does not add a lap; + lap does.
  page = await openSetup(browser, '#/drills/new');
  const box = G.bounds();
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  await page.tap('#drill-tool-cone');
  await tapYard(page, cx - 10, cy);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await tapYard(page, cx + 10, cy);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 2; });
  assert.strictEqual(await page.$('#drill-add-lap') !== null, true);
  const cone1 = await page.evaluate(function () {
    var c = WBDrills.snapshot().cones.filter(function (item) { return item.n === 1; })[0];
    return WBDrills.yardToClient(c.x, c.y);
  });
  await page.touchscreen.tap(cone1.x, cone1.y);
  await new Promise(function (r) { setTimeout(r, 150); });
  assert.strictEqual((await snap(page)).segments.length, 1, 'tap existing cone does not add a lap');
  await tapSel(page, '#drill-add-lap');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const added = await snap(page);
  assert.strictEqual(added.segments[1].from, 2);
  assert.strictEqual(added.segments[1].to, 1);
  assert.ok(added.segments[1].distanceText);

  await tapSel(page, '[data-del-lap="0"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 1; });
  await tapSel(page, '[data-del-lap="0"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 0 && WBDrills.snapshot().cones.length === 0; });
  assert.strictEqual(await page.$('#drill-add-lap'), null);
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  // An older Yard drill saved with a leg in feet opens as the same distance in yards.
  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', drillRow({
    unit: 'imperial',
    data: {
      start: 'right',
      word: 'lap',
      cones: [{ n: 1, x: 40, y: 27.5 }, { n: 2, x: 45, y: 27.5 }, { n: 3, x: 35, y: 27.5 }],
      segments: [
        { from: 1, to: 2, distance: 15, distanceUnit: 'ft', event: '', move: 'sprint', turn: 'auto' },
        { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
      ]
    }
  }));
  const feetSaved = await page.evaluate(function () {
    return {
      unit: WBDrills.snapshot().unit,
      values: Array.prototype.map.call(document.querySelectorAll('input.drill-dist'), function (el) { return el.value; }),
      units: WBDrills.snapshot().segments.map(function (seg) { return seg.distanceUnit; }),
      labels: Array.prototype.map.call(document.querySelectorAll('.drill-lap-dist .drill-meters'), function (el) { return el.textContent.trim(); }),
      feet: Array.prototype.some.call(document.querySelectorAll('#drill-setup button'), function (b) { return b.textContent.trim() === 'Feet'; })
    };
  });
  assert.strictEqual(feetSaved.unit, 'imperial');
  assert.deepStrictEqual(feetSaved.values, ['5', '10'], 'feet leg shows as yards: ' + feetSaved.values.join(','));
  assert.deepStrictEqual(feetSaved.units, ['yd', 'yd']);
  assert.deepStrictEqual(feetSaved.labels, ['Yards', 'Yards']);
  assert.strictEqual(feetSaved.feet, false);
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length === 1; });
  const feetResaved = await page.evaluate(function () { return window.__drillSaves[0]; });
  assert.deepStrictEqual(feetResaved.data.segments.map(function (seg) { return [seg.distance, seg.distanceUnit]; }), [[5, 'yd'], [10, 'yd']]);
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();


  // Bugbot fixes: decimal typing, Delete keeps typed distances, stale turns reset, stepper stays in range.
  function fourConeRow(segments) {
    return drillRow({
      unit: 'imperial',
      data: {
        start: 'right',
        word: 'lap',
        cones: [
          { n: 1, x: 30, y: 27.5 },
          { n: 2, x: 40, y: 27.5 },
          { n: 3, x: 50, y: 27.5 },
          { n: 4, x: 60, y: 27.5 }
        ],
        segments: segments
      }
    });
  }
  const threeLaps = [
    { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
    { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
    { from: 3, to: 4, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
  ];

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(threeLaps));
  await page.click('#drill-dist-0', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.type('#drill-dist-0', '3.');
  const typedDot = await page.$eval('#drill-dist-0', function (el) { return el.value; });
  assert.strictEqual(typedDot, '3.', 'trailing decimal stays while typing: ' + typedDot);
  await page.type('#drill-dist-0', '5');
  const typedDecimal = await page.$eval('#drill-dist-0', function (el) { return el.value; });
  assert.strictEqual(typedDecimal, '3.5', 'decimal digit follows the point: ' + typedDecimal);
  await page.evaluate(function () { document.getElementById('drill-dist-0').blur(); });
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length === 1; });
  const decimalSave = await page.evaluate(function () { return window.__drillSaves[0].data.segments[0].distance; });
  assert.strictEqual(decimalSave, 3.5, '3.5 saves as 3.5');
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(threeLaps));
  await page.click('#drill-dist-0', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.type('#drill-dist-0', '3.');
  assert.strictEqual(await page.$eval('#drill-dist-0', function (el) { return el.value; }), '3.');
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForFunction(function () { return window.__drillSaves && window.__drillSaves.length === 1; });
  const trailingSave = await page.evaluate(function () { return window.__drillSaves[0].data.segments[0].distance; });
  assert.strictEqual(trailingSave, 3, 'leaving 3. saves as 3');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(threeLaps));
  await page.click('#drill-dist-0', { clickCount: 3 });
  await page.type('#drill-dist-0', '12');
  await tapSel(page, '[data-del-lap="2"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const keptLast = await snap(page);
  assert.strictEqual(keptLast.segments[0].distanceText, '12', 'deleting the last lap keeps Lap 1 typed 12');
  assert.deepStrictEqual(keptLast.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 3]]);
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(threeLaps));
  await page.click('#drill-dist-0', { clickCount: 3 });
  await page.type('#drill-dist-0', '12');
  await page.click('#drill-dist-2', { clickCount: 3 });
  await page.type('#drill-dist-2', '7');
  await tapSel(page, '[data-del-lap="1"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const keptMiddle = await snap(page);
  assert.deepStrictEqual(keptMiddle.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 3]], 'unused cone 3 is removed and cone 4 is renumbered to 3');
  assert.strictEqual(keptMiddle.segments[0].distanceText, '12', 'deleting the middle lap keeps unchanged Lap 1 typed 12');
  assert.notStrictEqual(keptMiddle.segments[1].distanceText, '7', 'reconnected lap does not keep the old typed distance');
  assert.ok(Math.abs(Number(keptMiddle.segments[1].distanceText) - 20) < 0.01, 'reconnected lap refills from the new cone spacing: ' + keptMiddle.segments[1].distanceText);
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow([
    { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'left' },
    { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'right' },
    { from: 3, to: 4, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
  ]));
  await tapSel(page, '[data-del-lap="1"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const turnMiddle = await snap(page);
  assert.strictEqual(turnMiddle.segments[0].turnChoice, 'auto', 'Lap 1 turn resets when the next lap destination changes');
  assert.strictEqual(turnMiddle.segments[1].turnChoice, 'auto', 'reconnected lap turn resets');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow([
    { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'left' },
    { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'right' },
    { from: 3, to: 4, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
  ]));
  await tapSel(page, '[data-del-lap="2"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const turnLast = await snap(page);
  assert.strictEqual(turnLast.segments[0].turnChoice, 'left', 'unchanged Lap 1 keeps its turn when the last lap is deleted');
  assert.strictEqual(turnLast.segments[1].turnChoice, 'auto', 'lap that becomes Finish resets its turn');
  await page.close();

  // Bugbot round 2: a changed corner also forgets the remembered turn side.
  async function rememberLeft(page, index) {
    await tapSel(page, '[data-turn="' + index + '"]');
    await page.waitForSelector('#drill-sheet');
    await tapSel(page, '[data-set-turn="left"]');
    await tapSel(page, '#drill-turn-done');
    await page.waitForFunction(function () { return !document.getElementById('drill-sheet'); });
  }
  const leftTurns = [
    { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
    { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' },
    { from: 3, to: 4, distance: 10, distanceUnit: 'yd', event: '', move: 'sprint', turn: 'auto' }
  ];

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(leftTurns));
  await rememberLeft(page, 0);
  await rememberLeft(page, 1);
  let sideBefore = await snap(page);
  assert.strictEqual(sideBefore.segments[0].lastTurnSide, 'left', 'Lap 1 remembers left before Delete');
  assert.strictEqual(sideBefore.segments[1].lastTurnSide, 'left', 'Lap 2 remembers left before Delete');
  await tapSel(page, '[data-del-lap="2"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const sideLast = await snap(page);
  assert.strictEqual(sideLast.segments[0].lastTurnSide, 'left', 'unchanged Lap 1 keeps its remembered side when the last lap is deleted');
  assert.strictEqual(sideLast.segments[1].lastTurnSide, null, 'lap that becomes Finish forgets its remembered side');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(leftTurns));
  await rememberLeft(page, 0);
  await rememberLeft(page, 1);
  await tapSel(page, '[data-del-lap="1"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  const sideMiddle = await snap(page);
  assert.strictEqual(sideMiddle.segments[0].lastTurnSide, null, 'Lap 1 forgets its remembered side when the next lap destination changes');
  assert.strictEqual(sideMiddle.segments[1].lastTurnSide, null, 'reconnected lap forgets its remembered side');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(leftTurns));
  await rememberLeft(page, 0);
  await rememberLeft(page, 1);
  await tapSel(page, '[data-dest-open="1"]');
  await page.waitForSelector('[data-dest-pick="1"][data-to="4"]');
  await tapSel(page, '[data-dest-pick="1"][data-to="4"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments[1].to === 4; });
  const sideDest = await snap(page);
  assert.strictEqual(sideDest.segments[0].lastTurnSide, null, 'Lap 1 forgets its remembered side when Lap 2 changes destination');
  assert.strictEqual(sideDest.segments[1].lastTurnSide, null, 'lap whose destination changed forgets its remembered side');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(leftTurns));
  await rememberLeft(page, 0);
  await rememberLeft(page, 1);
  sideBefore = await snap(page);
  assert.strictEqual(sideBefore.segments[1].lastTurnSide, 'left', 'Lap 2 remembers left before + lap');
  await tapSel(page, '#drill-add-lap');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 4; });
  const sideAdd = await snap(page);
  assert.strictEqual(sideAdd.segments[0].lastTurnSide, 'left', 'unchanged Lap 1 keeps its remembered side after + lap');
  assert.strictEqual(sideAdd.segments[2].lastTurnSide, null, 'old Finish lap forgets its remembered side after + lap');
  await page.close();

  page = await openSetup(browser, '#/drills/' + DRILL_ID + '/setup', fourConeRow(threeLaps));
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.reload();
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () { return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().segments.length === 3; });
  await tapSel(page, '#drill-step-next');
  await tapSel(page, '#drill-step-next');
  await tapSel(page, '#drill-step-next');
  const stepped = await page.$eval('#drill-step-count', function (el) { return el.textContent.trim(); });
  assert.strictEqual(stepped, '3/3', 'stepped to the last lap: ' + stepped);
  await tapSel(page, '[data-del-lap="2"]');
  await page.waitForFunction(function () { return WBDrills.snapshot().segments.length === 2; });
  await page.waitForFunction(function () {
    var el = document.getElementById('drill-step-count');
    return el && el.textContent.trim() !== '0/0';
  });
  const afterStepDel = await page.$eval('#drill-step-count', function (el) { return el.textContent.trim(); });
  assert.strictEqual(afterStepDel, '2/2', 'step counter stays within the shorter route: ' + afterStepDel);
  await tapSel(page, '#drill-step-prev');
  const afterPrev = await page.$eval('#drill-step-count', function (el) { return el.textContent.trim(); });
  assert.strictEqual(afterPrev, '1/2', 'Previous moves back one lap after Delete: ' + afterPrev);
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await page.close();

  await browser.close();
  console.log('speed skills add lap ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
