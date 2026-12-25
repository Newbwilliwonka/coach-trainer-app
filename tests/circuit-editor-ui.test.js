// New/Edit circuit page, card swap, and the calendar drag rule.
// node tests/circuit-editor-ui.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js').stubAuth(page, {
    profile: {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'coach@example.com',
      membership: 'master_trainer',
      intended_plan: 'master_trainer',
      display_name: 'Coach Lee'
    },
    session: { user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'coach@example.com' } }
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
        value.roster = function () { return Promise.resolve({ role: 'trainer', clients: [] }); };
        value.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: false }); };
        value.programEntries = function () { return Promise.resolve([]); };
        value.programEntriesFor = function () { return Promise.resolve([]); };
        value.saveProgramEntry = function () { return Promise.resolve(true); };
        value.deleteProgramEntry = function () { return Promise.resolve(true); };
        value.clientStatus = function () { return Promise.resolve(null); };
        value.calendarSessions = function () { return Promise.resolve([]); };
      }
    });
  });

  await page.goto(URL + '#/circuits/new', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-hint');
  const header = await page.evaluate(function () {
    var hint = document.getElementById('circuit-hint');
    var hintStyle = getComputedStyle(hint);
    var board = document.querySelector('.circuit-board');
    var boardStyle = getComputedStyle(board);
    var modes = document.querySelector('.circuit-modes');
    var before = getComputedStyle(document.body, '::before');
    return {
      order: ['Work', 'Move', 'Rounds'].map(function (label) {
        var phase = document.querySelector('.circuit-phase.' + label.toLowerCase());
        return phase ? phase.querySelector('.kicker').textContent.replace(/[✎\s]/g, '') : '';
      }),
      pencils: document.querySelectorAll('.circuit-pen').length,
      track: !!document.getElementById('circuit-track'),
      hintBg: hintStyle.backgroundColor,
      hintBorder: hintStyle.borderTopWidth,
      buttons: modes.innerText.replace(/\s+/g, ' ').trim(),
      clearDisabled: document.getElementById('circuit-clear').disabled,
      boardImage: boardStyle.backgroundImage,
      photo: before.backgroundImage,
      r5: document.body.classList.contains('r5-page') && !!document.getElementById('r5-bg'),
      tile: (document.querySelector('#r5-bg .r5-tile') && getComputedStyle(document.querySelector('#r5-bg .r5-tile')).backgroundImage) || '',
      editing: document.body.classList.contains('circuit-edit')
    };
  });
  assert.deepStrictEqual(header.order, ['Work', 'Move', 'Rounds']);
  assert.strictEqual(header.pencils, 3);
  assert.strictEqual(header.track, false);
  assert.strictEqual(header.hintBg, 'rgba(0, 0, 0, 0)');
  assert.strictEqual(header.hintBorder, '0px');
  assert.strictEqual(header.buttons, 'Grid List + Add station Clear order');
  assert.strictEqual(header.clearDisabled, true);
  assert.strictEqual(header.boardImage, 'none');
  assert.strictEqual(header.r5, true);
  assert.ok(header.tile.indexOf('app-bg-phone') !== -1, header.tile);
  assert.ok(header.photo === 'none' || header.photo.indexOf('app-bg-phone') === -1, header.photo);
  assert.strictEqual(header.editing, true);
  const pens = await page.evaluate(function () {
    return ['work', 'move', 'rounds'].map(function (kind) {
      var phase = document.querySelector('.circuit-phase.' + kind);
      var label = phase.querySelector('.circuit-kicker-label, .circuit-pill');
      var pen = phase.querySelector('.circuit-pen');
      var time = phase.querySelector('.time');
      var pr = phase.getBoundingClientRect();
      var lr = label.getBoundingClientRect();
      var tr = time.getBoundingClientRect();
      var nr = pen.getBoundingClientRect();
      var gapPill = nr.left - lr.right;
      var gapEdge = pr.right - nr.right;
      return {
        clear: gapPill > 4,
        inGap: Math.abs(gapPill - gapEdge) < 1.5,
        labelCenter: Math.abs((lr.left + lr.right) / 2 - (pr.left + pr.right) / 2) < 10,
        timeCenter: Math.abs((tr.left + tr.right) / 2 - (pr.left + pr.right) / 2) < 12
      };
    });
  });
  pens.forEach(function (row) {
    assert.strictEqual(row.clear, true);
    assert.strictEqual(row.inGap, true);
    assert.strictEqual(row.labelCenter, true);
    assert.strictEqual(row.timeCenter, true);
  });

  const names = ['Goblet squat', 'Push-up'];
  for (var i = 0; i < names.length; i++) {
    await page.click('[data-act=add]');
    await page.waitForSelector('#circuit-ex-name');
    await page.type('#circuit-ex-name', names[i]);
    await page.click('[data-act=manual-exercise]');
    await page.waitForFunction(function (name) {
      return Array.prototype.some.call(document.querySelectorAll('.circuit-name'), function (el) {
        return el.textContent === name;
      });
    }, {}, names[i]);
  }
  for (var t = 0; t < names.length; t++) {
    await page.evaluate(function (name) {
      var tile = null;
      document.querySelectorAll('.wb-tile').forEach(function (el) {
        var label = el.querySelector('.circuit-name');
        if (label && label.textContent === name) tile = el;
      });
      var rect = tile.getBoundingClientRect();
      var x = rect.left + 20;
      var y = rect.top + 30;
      tile.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
      tile.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: x, clientY: y, pointerId: 1, button: 0 }));
    }, names[t]);
  }
  await page.waitForFunction(function () {
    return document.querySelectorAll('.circuit-num:not(.is-open)').length === 2;
  });

  await page.evaluate(function () {
    document.querySelector('.wb-tile').scrollIntoView({ block: 'center' });
  });
  const from = await page.evaluate(function () {
    var tile = document.querySelector('.wb-tile');
    var rect = tile.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      id: tile.getAttribute('data-grid-id'),
      num: tile.querySelector('.circuit-num').textContent
    };
  });
  const target = await page.evaluate(function (id) {
    var tile = document.querySelector('.wb-tile:not([data-grid-id="' + id + '"])');
    var rect = tile.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      id: tile.getAttribute('data-grid-id'),
      num: tile.querySelector('.circuit-num').textContent
    };
  }, from.id);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 24, from.y + 16, { steps: 3 });
  await page.mouse.move(target.x, target.y, { steps: 6 });
  const mid = await page.evaluate(function (x, y) {
    var hit = document.elementFromPoint(x, y);
    var ghost = document.querySelector('.wb-card-ghost');
    var style = ghost ? getComputedStyle(ghost) : null;
    var open = document.querySelector('.wb-cell.wb-open');
    var over = document.querySelector('.wb-cell.wb-over');
    var openStyle = open ? getComputedStyle(open) : null;
    var overStyle = over ? getComputedStyle(over) : null;
    return {
      hit: hit ? hit.className + ' ' + hit.tagName : '',
      ghosts: document.querySelectorAll('.wb-ghost').length,
      left: ghost ? parseFloat(ghost.style.left) : null,
      top: ghost ? parseFloat(ghost.style.top) : null,
      transform: style ? style.transform : '',
      chip: document.querySelector('.wb-swap-chip') ? document.querySelector('.wb-swap-chip').textContent : '',
      openDash: openStyle ? openStyle.outlineStyle : '',
      overColor: overStyle ? overStyle.outlineColor : '',
      x: x,
      y: y
    };
  }, target.x, target.y);
  assert.ok(Math.abs(mid.left - target.x) < 2, JSON.stringify(mid));
  assert.ok(Math.abs(mid.top - target.y) < 2, 'ghost top ' + mid.top);
  assert.ok(mid.transform && mid.transform !== 'none');
  assert.strictEqual(mid.chip, '⇄ Swap cards');
  assert.strictEqual(mid.openDash, 'dashed');
  assert.strictEqual(mid.overColor, 'rgb(11, 92, 62)');
  await page.mouse.up();
  await page.waitForFunction(function (id, name) {
    var tile = document.querySelector('.wb-tile[data-grid-id="' + id + '"]');
    var label = tile && tile.querySelector('.circuit-name');
    return label && label.textContent === name;
  }, {}, from.id, 'Push-up');
  const after = await page.evaluate(function (a, b) {
    function read(id) {
      var tile = document.querySelector('.wb-tile[data-grid-id="' + id + '"]');
      var cell = tile.closest('.wb-cell');
      return {
        name: tile.querySelector('.circuit-name').textContent,
        num: tile.querySelector('.circuit-num').textContent,
        col: cell.getAttribute('data-col'),
        row: cell.getAttribute('data-row')
      };
    }
    return { a: read(a.id), b: read(b.id) };
  }, from, target);
  assert.strictEqual(after.a.name, 'Push-up');
  assert.strictEqual(after.b.name, 'Goblet squat');
  assert.strictEqual(after.a.num, from.num);
  assert.strictEqual(after.b.num, target.num);
  assert.strictEqual(after.a.col + ',' + after.a.row, '0,0');
  assert.strictEqual(after.b.col + ',' + after.b.row, '1,0');

  const radius = await page.$eval('.wb-tile', function (el) { return getComputedStyle(el).borderRadius; });
  assert.strictEqual(radius, '4px');

  await page.click('[data-format=list]');
  await page.waitForSelector('#circuit-list');
  const list = await page.evaluate(function () {
    return {
      names: Array.prototype.map.call(document.querySelectorAll('.circuit-list .circuit-name'), function (el) { return el.textContent; }),
      drops: document.querySelectorAll('.circuit-drop').length,
      clearDisabled: document.getElementById('circuit-clear').disabled,
      grid: !!document.getElementById('circuit-grid')
    };
  });
  assert.deepStrictEqual(list.names, ['Push-up', 'Goblet squat']);
  assert.strictEqual(list.drops, 2);
  assert.strictEqual(list.clearDisabled, true);
  assert.strictEqual(list.grid, false);
  await page.click('.circuit-list [data-act=down]');
  await page.waitForFunction(function () {
    var names = document.querySelectorAll('.circuit-list .circuit-name');
    return names[0] && names[0].textContent === 'Goblet squat' && names[1].textContent === 'Push-up';
  });
  assert.strictEqual(await page.$eval('.circuit-list [data-act=up]', function (el) { return el.disabled; }), true);

  await page.goto(URL + '#/circuits', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-new');
  const listPage = await page.evaluate(function () {
    return {
      editing: document.body.classList.contains('circuit-edit'),
      photo: getComputedStyle(document.body, '::before').backgroundImage
    };
  });
  assert.strictEqual(listPage.editing, false);
  assert.strictEqual(listPage.photo, 'none');

  const lift = workout('Morning lift');
  const base = M.emptyData();
  base.workouts.push(lift);
  const today = new Date();
  const day = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  base.programs.push({
    id: 'pg-drag',
    ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    workoutId: lift.id,
    workoutName: lift.name,
    items: lift.items,
    date: day,
    presence: 'solo',
    start: '09:00',
    end: '10:00',
    updatedAt: Date.now()
  });
  await page.evaluate(function (key, value) {
    localStorage.setItem(key, value);
  }, M.STORAGE_KEY, JSON.stringify(base));
  await page.setViewport({ width: 1100, height: 800 });
  await page.goto(URL + 'index.html#/programs', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pv-session[data-drag]');
  const drag = await page.evaluate(function () {
    var card = document.querySelector('.pv-session[data-drag]');
    var rect = card.getBoundingClientRect();
    var days = Array.prototype.filter.call(document.querySelectorAll('.pv-day[data-date], .pv-cell[data-date]'), function (el) {
      return el.getAttribute('data-date') && el.getAttribute('data-date') !== card.closest('[data-date]')?.getAttribute('data-date');
    });
    var dayEl = days[0];
    var box = dayEl.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + 24,
      dx: box.left + box.width / 2,
      dy: box.top + box.height / 2,
      date: dayEl.getAttribute('data-date')
    };
  });
  await page.mouse.move(drag.x, drag.y);
  await page.mouse.down();
  await page.mouse.move(drag.x + 20, drag.y + 16, { steps: 3 });
  await page.mouse.move(drag.dx, drag.dy, { steps: 8 });
  const cal = await page.evaluate(function (x, y) {
    var floatEl = document.getElementById('pv-float');
    var style = floatEl ? getComputedStyle(floatEl) : null;
    var over = document.querySelector('.pv-over');
    var other = document.querySelector('body.pv-dragging .pv-day:not(.pv-over), body.pv-dragging .pv-cell[data-date]:not(.pv-over)');
    var otherStyle = other ? getComputedStyle(other) : null;
    var overStyle = null;
    if (over) {
      var head = over.querySelector('.pv-day-h') || over;
      overStyle = getComputedStyle(head).boxShadow;
    }
    return {
      left: floatEl ? parseFloat(floatEl.style.left) : null,
      top: floatEl ? parseFloat(floatEl.style.top) : null,
      transform: style ? style.transform : '',
      over: over ? over.getAttribute('data-date') : '',
      overShadow: overStyle || '',
      dash: otherStyle ? otherStyle.outlineStyle : '',
      x: x,
      y: y
    };
  }, drag.dx, drag.dy);
  assert.ok(Math.abs(cal.left - drag.dx) < 2, 'calendar chip left ' + cal.left);
  assert.ok(Math.abs(cal.top - drag.dy) < 2, 'calendar chip top ' + cal.top);
  assert.ok(cal.transform && cal.transform !== 'none');
  assert.strictEqual(cal.over, drag.date);
  assert.ok(cal.overShadow.indexOf('rgb(11, 92, 62)') !== -1, cal.overShadow);
  assert.strictEqual(cal.dash, 'dashed');
  await page.mouse.up();
  await page.waitForFunction(function (date, key) {
    var data = JSON.parse(localStorage.getItem(key) || '{}');
    var row = (data.programs || []).filter(function (item) { return item && item.id === 'pg-drag'; })[0];
    return row && row.date === date;
  }, {}, drag.date, M.STORAGE_KEY);

  await page.setViewport({ width: 390, height: 420, isMobile: true, hasTouch: true });
  await page.goto(URL + '#/circuits/new', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-act=add]');
  await page.evaluate(function () { window.scrollTo(0, 0); });
  const scrollBeforeAdd = await page.evaluate(function () { return window.scrollY; });
  await page.evaluate(function () { document.querySelector('[data-act=add]').click(); });
  await page.waitForSelector('#circuit-lib-q');
  const added = await page.evaluate(function () {
    return {
      y: window.scrollY,
      active: document.activeElement ? document.activeElement.id : ''
    };
  });
  assert.notStrictEqual(added.active, 'circuit-lib-q', 'adding a station focused the library field');
  assert.ok(Math.abs(added.y - scrollBeforeAdd) < 2, 'adding a station scrolled the page ' + scrollBeforeAdd + ' -> ' + added.y);
  await page.click('.wb-tile .circuit-change');
  await page.waitForFunction(function () { return !document.getElementById('circuit-lib-q'); });
  await page.click('.wb-tile .circuit-change');
  await page.waitForSelector('#circuit-lib-q');
  assert.strictEqual(await page.evaluate(function () {
    return document.activeElement ? document.activeElement.id : '';
  }), 'circuit-lib-q');
  await page.click('#circuit-name');
  await page.waitForSelector('#circuit-name-input');
  assert.strictEqual(await page.evaluate(function () {
    return document.activeElement ? document.activeElement.id : '';
  }), 'circuit-name-input');

  const editId = '11111111-1111-4111-8111-111111111111';
  await page.evaluate(function (row) {
    window.WBAuth.circuits = function () { return Promise.resolve([row]); };
  }, {
    id: editId,
    name: 'Yup',
    data: {
      stations: [{ id: 'st_edit001', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat', libraryId: null } }],
      order: ['st_edit001'],
      clock: { workSec: 45, moveSec: 15, rounds: 1 }
    }
  });
  await page.evaluate(function (id) { location.hash = '#/circuits/' + id; }, editId);
  await page.waitForSelector('.wb-tile .circuit-name');
  await page.waitForFunction(function () {
    var name = document.querySelector('.wb-tile .circuit-name');
    return name && name.textContent === 'Squat';
  });
  await page.evaluate(function () { window.scrollTo(0, 0); });
  const editBefore = await page.evaluate(function () { return window.scrollY; });
  await page.evaluate(function () { document.querySelector('[data-act=add]').click(); });
  await page.waitForSelector('#circuit-lib-q');
  const editAdded = await page.evaluate(function () {
    return {
      y: window.scrollY,
      active: document.activeElement ? document.activeElement.id : ''
    };
  });
  assert.notStrictEqual(editAdded.active, 'circuit-lib-q', 'editing a circuit focused the library field');
  assert.ok(Math.abs(editAdded.y - editBefore) < 2, 'editing a circuit scrolled the page ' + editBefore + ' -> ' + editAdded.y);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT EDITOR UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
