// Speed Skills Run line numbers, tap note, hold-drag, and turn sync.
// node tests/speed-skills-line-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
const DRILL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CLIENTS = [
  { id: '22222222-2222-4222-8222-222222222222', name: 'Maya Ruiz' },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Jordan Lee' },
  { id: '44444444-4444-4444-8444-444444444444', name: 'Ava Kim' },
  { id: '55555555-5555-4555-8555-555555555555', name: 'Leo Grant' },
  { id: '66666666-6666-4666-8666-666666666666', name: 'Ada Reed' },
  { id: '77777777-7777-4777-8777-777777777777', name: 'Sam Cole' },
  { id: '88888888-8888-4888-8888-888888888888', name: 'Ben Shaw' },
  { id: '99999999-9999-4999-8999-999999999999', name: 'Mia Ford' },
  { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Zoe Hart' },
  { id: 'abababab-abab-4aba-8aba-abababababab', name: 'Leo Gray' },
  { id: 'acacacac-acac-4aca-8aca-acacacacacac', name: 'Nia West' },
  { id: 'adadadad-adad-4ada-8ada-adadadadadad', name: 'Omar Diaz' }
];

function drillRow() {
  return {
    id: DRILL, name: 'Shuttle', unit: 'imperial', sort_order: 0, created_at: '2026-12-01T00:00:00Z',
    data: {
      cones: [{ n: 1, x: 20, y: 20 }, { n: 2, x: 40, y: 20 }, { n: 3, x: 40, y: 35 }],
      segments: [
        { from: 1, to: 2, distance: 20, distanceUnit: 'yd', angle: 0, side: null, event: '' },
        { from: 2, to: 3, distance: 15, distanceUnit: 'yd', angle: 90, side: 'left', event: '' },
        { from: 3, to: 1, distance: 25, distanceUnit: 'yd', angle: 90, side: 'left', event: '' }
      ],
      start: 'left', word: 'lap'
    }
  };
}

async function open(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__errors = errors;
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'master_trainer',
      intended_plan: 'master_trainer', display_name: 'Coach Lee', access_approved: true
    }
  });
  await page.evaluateOnNewDocument(function (row, clients) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true, get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.drills = function () { return Promise.resolve([row]); };
        value.roster = function () { return Promise.resolve({ clients: clients }); };
        value.saveDrillRun = function (payload) {
          window.__savedRuns = window.__savedRuns || [];
          window.__savedRuns.push(payload);
          return Promise.resolve('session-1');
        };
        value.myHistory = function () { return Promise.resolve({ sets: [], sessions: [], exercises: [] }); };
      }
    });
  }, drillRow(), CLIENTS);
  return page;
}

async function addPlayers(page, n) {
  for (var i = 0; i < n; i++) {
    await page.click('[data-pool="0"]');
    await page.waitForFunction(function (count) {
      return document.querySelectorAll('#ss-line-edit .ss-line-row').length === count;
    }, {}, i + 1);
  }
}

async function finishTry(page) {
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Lap'; });
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.getElementById('ss-go').textContent === 'Start'; });
}

async function point(page, sel, dx) {
  return page.$eval(sel, function (el, dx) {
    var r = el.getBoundingClientRect();
    return { x: r.left + (dx == null ? Math.min(24, r.width / 2) : dx), y: r.top + r.height / 2 };
  }, dx);
}

async function showLine(page, sel) {
  await page.$eval(sel, function (el) { el.scrollIntoView({ block: 'center' }); });
}

async function holdDrag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await new Promise(function (resolve) { setTimeout(resolve, 450); });
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await new Promise(function (resolve) { setTimeout(resolve, 120); });
}

async function rowPoint(page, sel) {
  return page.$eval(sel, function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + Math.min(24, r.width / 2), y: r.top + r.height / 2 };
  });
}

function lineNames(sel) {
  return Array.prototype.map.call(document.querySelectorAll(sel + ' .ss-line-name'), function (el) {
    return el.childNodes[0].textContent.trim();
  });
}

(async function () {
  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await open(browser);
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  assert.strictEqual(await page.$eval('.ss-drag-note', function (el) { return el.textContent; }), 'Tap players into the line');
  await addPlayers(page, 4);

  const ready = await page.evaluate(function () {
    var rows = Array.prototype.map.call(document.querySelectorAll('#ss-line-edit .ss-line-row'), function (row) {
      var kids = Array.prototype.map.call(row.children, function (el) { return el.className.split(' ')[0]; });
      return {
        kids: kids,
        num: row.querySelector('.ss-ord').textContent,
        name: row.querySelector('.ss-line-name').textContent
      };
    });
    var first = document.querySelector('#ss-line-edit .ss-line-row');
    var num = first.querySelector('.ss-ord').getBoundingClientRect();
    var grip = first.querySelector('.ss-grip').getBoundingClientRect();
    var name = first.querySelector('.ss-line-name').getBoundingClientRect();
    return { rows: rows, numX: num.left, gripX: grip.left, nameX: name.left };
  });
  assert.deepStrictEqual(ready.rows.map(function (row) { return row.num + ' ' + row.name; }), ['1 Maya Ruiz', '2 Jordan Lee', '3 Ava Kim', '4 Leo Grant']);
  ready.rows.forEach(function (row) { assert.deepStrictEqual(row.kids.slice(0, 3), ['ss-ord', 'ss-grip', 'ss-line-name']); });
  assert.ok(Math.abs(ready.numX - 16) < 1.5, ready.numX);
  assert.ok(Math.abs(ready.gripX - 36) < 1.5, ready.gripX);
  assert.ok(Math.abs(ready.nameX - 56) < 1.5, ready.nameX);
  assert.notStrictEqual(await page.$eval('#ss-line-edit .ss-line-row', function (el) { return getComputedStyle(el).touchAction; }), 'none');

  await page.evaluate(function () { window.scrollTo(0, 0); });
  const swipeFrom = await point(page, '#ss-line-edit [data-line="1"] .ss-line-name');
  const beforeSwipe = await page.evaluate(function () {
    return { y: window.scrollY || window.pageYOffset || 0, order: Array.prototype.map.call(document.querySelectorAll('#ss-line-edit .ss-line-name'), function (el) { return el.textContent; }) };
  });
  await page.touchscreen.touchStart(swipeFrom.x, swipeFrom.y);
  await page.touchscreen.touchMove(swipeFrom.x, swipeFrom.y - 80);
  await page.touchscreen.touchEnd();
  await new Promise(function (resolve) { setTimeout(resolve, 80); });
  const afterSwipe = await page.evaluate(function () {
    return { y: window.scrollY || window.pageYOffset || 0, order: Array.prototype.map.call(document.querySelectorAll('#ss-line-edit .ss-line-name'), function (el) { return el.textContent; }) };
  });
  assert.ok(afterSwipe.y > beforeSwipe.y, 'swipe on a line row should scroll');
  assert.deepStrictEqual(afterSwipe.order, beforeSwipe.order);
  await showLine(page, '#ss-line-edit');
  await new Promise(function (resolve) { setTimeout(resolve, 50); });

  const readyIcon = await point(page, '#ss-line-edit [data-line="0"] .ss-grip');
  const readyDest = await rowPoint(page, '#ss-line-edit [data-line="1"]');
  const scrollBeforeDrag = await page.evaluate(function () { return window.scrollY || window.pageYOffset || 0; });
  await holdDrag(page, readyIcon, readyDest);
  assert.deepStrictEqual(await page.evaluate(lineNames, '#ss-line-edit'), ['Jordan Lee', 'Maya Ruiz', 'Ava Kim', 'Leo Grant']);
  assert.deepStrictEqual(await page.$$eval('#ss-line-edit .ss-ord', function (els) { return els.map(function (el) { return el.textContent; }); }), ['1', '2', '3', '4']);
  assert.ok(Math.abs((await page.evaluate(function () { return window.scrollY || window.pageYOffset || 0; })) - scrollBeforeDrag) < 8);

  const cancelFrom = await point(page, '#ss-line-edit [data-line="0"] .ss-grip');
  await page.evaluate(function () {
    window.__pid = null;
    document.getElementById('app').addEventListener('pointerdown', function (e) { window.__pid = e.pointerId; }, { once: true });
  });
  await page.mouse.move(cancelFrom.x, cancelFrom.y);
  await page.mouse.down();
  await new Promise(function (resolve) { setTimeout(resolve, 450); });
  await page.evaluate(function () {
    document.getElementById('app').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: window.__pid }));
  });
  await page.mouse.up();
  assert.deepStrictEqual(await page.evaluate(lineNames, '#ss-line-edit'), ['Jordan Lee', 'Maya Ruiz', 'Ava Kim', 'Leo Grant']);

  await page.click('[data-drop="0"]');
  await page.waitForFunction(function () { return document.querySelectorAll('#ss-line-edit .ss-line-row').length === 3; });
  assert.deepStrictEqual(await page.$$eval('#ss-line-edit .ss-ord', function (els) { return els.map(function (el) { return el.textContent; }); }), ['1', '2', '3']);
  await page.click('[data-pool="0"]');
  await page.waitForFunction(function () { return document.querySelectorAll('#ss-line-edit .ss-line-row').length === 4; });

  await page.click('#ss-ready');
  await page.waitForSelector('#drill-run[data-screen="run"]');
  const start = await page.evaluate(function () {
    var row = document.querySelector('#ss-line .ss-line-row');
    var cols = document.querySelector('#ss-line .ss-line-cols');
    return {
      cols: row.style.gridTemplateColumns,
      head: cols.style.gridTemplateColumns,
      nums: Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-ord'), function (el) { return el.textContent; }),
      lead: !!row.querySelector('.ss-line-lead .ss-ord') && !!row.querySelector('.ss-line-lead .ss-grip'),
      watch: document.querySelector('.ss-watch-name').textContent,
      line: document.querySelector('.ss-player-line').textContent,
      now: document.querySelector('.ss-badge.now').parentNode.childNodes[0].textContent.trim()
    };
  });
  assert.strictEqual(start.cols, '36px 1fr 48px 48px 48px 28px');
  assert.strictEqual(start.head, start.cols);
  assert.deepStrictEqual(start.nums, ['1', '2', '3', '4']);
  assert.strictEqual(start.lead, true);

  await showLine(page, '#ss-line');
  const startName = await point(page, '#ss-line [data-line="1"] .ss-line-name');
  const startSlot = await point(page, '#ss-line [data-line="0"] .ss-line-name');
  await holdDrag(page, startName, startSlot);
  const afterStartDrag = await page.evaluate(function () {
    return {
      order: Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-name'), function (el) { return el.childNodes[0].textContent.trim(); }),
      watch: document.querySelector('.ss-watch-name').textContent,
      line: document.querySelector('.ss-player-line').textContent,
      now: (document.querySelector('.ss-badge.now') || {}).parentNode.childNodes[0].textContent.trim(),
      next: (document.querySelector('.ss-badge.next') || {}).parentNode.childNodes[0].textContent.trim()
    };
  });
  assert.strictEqual(afterStartDrag.order[0], afterStartDrag.watch);
  assert.strictEqual(afterStartDrag.watch, afterStartDrag.line);
  assert.strictEqual(afterStartDrag.now, afterStartDrag.watch);
  assert.notStrictEqual(afterStartDrag.watch, start.watch);

  await finishTry(page);
  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.querySelector('.ss-badge.now'); });
  const recorded = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-row'), function (row) {
      return { name: row.querySelector('.ss-line-name').childNodes[0].textContent.trim(), time: row.querySelector('.ss-try').textContent };
    });
  });
  assert.ok(recorded.some(function (row) { return row.name === afterStartDrag.watch && row.time !== '-'; }));
  recorded.filter(function (row) { return row.name !== afterStartDrag.watch; }).forEach(function (row) {
    assert.strictEqual(row.time, '-');
  });

  await finishTry(page);
  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.getElementById('ss-clock').textContent === '0:00.00'; });
  const beforeBetween = await page.evaluate(function () {
    return {
      watch: document.querySelector('.ss-watch-name').textContent,
      nowIndex: Array.prototype.findIndex.call(document.querySelectorAll('#ss-line .ss-line-row'), function (row) { return !!row.querySelector('.ss-badge.now'); })
    };
  });
  await showLine(page, '#ss-line');
  const leo = await point(page, '#ss-line [data-line="3"] .ss-grip');
  const nowRow = await point(page, '#ss-line [data-line="' + beforeBetween.nowIndex + '"] .ss-line-name');
  await holdDrag(page, leo, nowRow);
  const afterBetween = await page.evaluate(function () {
    return {
      watch: document.querySelector('.ss-watch-name').textContent,
      line: document.querySelector('.ss-player-line').textContent,
      now: document.querySelector('.ss-badge.now').parentNode.childNodes[0].textContent.trim(),
      order: Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-name'), function (el) { return el.childNodes[0].textContent.trim(); })
    };
  });
  assert.strictEqual(afterBetween.watch, afterBetween.line);
  assert.strictEqual(afterBetween.now, afterBetween.watch);
  assert.strictEqual(afterBetween.order[beforeBetween.nowIndex], afterBetween.watch);

  await page.click('#ss-go');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Locked during the try') !== -1; });
  const locked = await page.evaluate(function () {
    var row = document.querySelector('#ss-line .ss-line-row');
    return {
      grips: document.querySelectorAll('#ss-line .ss-grip').length,
      nums: Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-ord'), function (el) { return el.textContent; }),
      cols: row.style.gridTemplateColumns,
      first: row.children[0].className
    };
  });
  assert.strictEqual(locked.grips, 0);
  assert.deepStrictEqual(locked.nums, ['1', '2', '3', '4']);
  assert.strictEqual(locked.cols, '28px 1fr 48px 48px 48px');
  assert.strictEqual(locked.first, 'ss-ord');
  await showLine(page, '#ss-line');
  const lockFrom = await point(page, '#ss-line [data-line="0"] .ss-line-name');
  const lockTo = await point(page, '#ss-line [data-line="1"] .ss-line-name');
  const lockedOrder = await page.evaluate(lineNames, '#ss-line');
  await holdDrag(page, lockFrom, lockTo);
  assert.deepStrictEqual(await page.evaluate(lineNames, '#ss-line'), lockedOrder);

  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  await addPlayers(page, 12);
  const wide = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#ss-line-edit .ss-line-row'), function (row) {
      var num = row.querySelector('.ss-ord').getBoundingClientRect();
      var grip = row.querySelector('.ss-grip').getBoundingClientRect();
      var name = row.querySelector('.ss-line-name').getBoundingClientRect();
      return {
        n: row.querySelector('.ss-ord').textContent,
        numW: num.width,
        overlapGrip: num.right > grip.left + 0.5,
        overlapName: grip.right > name.left + 0.5
      };
    });
  });
  assert.strictEqual(wide.length, 12);
  assert.strictEqual(wide[9].n, '10');
  wide.forEach(function (row) {
    assert.ok(row.numW >= 18, row.n + ' width ' + row.numW);
    assert.strictEqual(row.overlapGrip, false);
    assert.strictEqual(row.overlapName, false);
  });

  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.goto(URL + '#/drills/' + DRILL + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#drill-run[data-screen="ready"]');
  await page.click('#ss-tries-minus');
  await page.click('#ss-tries-minus');
  await page.waitForFunction(function () { return document.getElementById('ss-tries-n').textContent === '1'; });
  await addPlayers(page, 2);
  await page.click('#ss-ready');
  await page.waitForSelector('#ss-go');
  await finishTry(page);
  await page.click('#ss-next');
  await page.waitForFunction(function () { return document.querySelector('.ss-watch-name').textContent === 'Jordan Lee'; });
  await showLine(page, '#ss-line');
  await holdDrag(page, await point(page, '#ss-line [data-line="0"] .ss-grip'), await point(page, '#ss-line [data-line="1"] .ss-line-name'));
  const skipped = await page.evaluate(function () {
    return {
      order: Array.prototype.map.call(document.querySelectorAll('#ss-line .ss-line-name'), function (el) { return el.childNodes[0].textContent.trim(); }),
      watch: document.querySelector('.ss-watch-name').textContent,
      now: document.querySelector('.ss-badge.now').parentNode.childNodes[0].textContent.trim()
    };
  });
  assert.deepStrictEqual(skipped.order, ['Jordan Lee', 'Maya Ruiz']);
  assert.strictEqual(skipped.watch, 'Jordan Lee');
  assert.strictEqual(skipped.now, 'Jordan Lee');

  assert.deepStrictEqual(page.__errors, []);
  await browser.close();
  console.log('SPEED SKILLS LINE UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
