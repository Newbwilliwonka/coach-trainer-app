// Batch 11 r5 backgrounds and approved Calendar / circuit surfaces. No live database.
// node tests/batch11-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const M = require('../model.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CIRCUIT_ID = '11111111-1111-4111-8111-111111111111';
const MASTER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLIENT = '22222222-2222-4222-8222-222222222222';

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
}

function circuitData() {
  return {
    stations: [
      { id: 'st_b11a0001', col: 0, row: 0, exercise: { source: 'manual', name: 'Squat' } },
      { id: 'st_b11a0002', col: 1, row: 0, exercise: { source: 'manual', name: 'Lunge' } },
      { id: 'st_b11a0003', col: 2, row: 0, exercise: { source: 'manual', name: 'Row' } }
    ],
    order: ['st_b11a0001', 'st_b11a0002', 'st_b11a0003'],
    clock: { workSec: 45, moveSec: 15, rounds: 3 },
    format: 'grid'
  };
}

async function stub(page, extra) {
  await require('./allow.js').stubAuth(page, { profile: extra.profile, session: extra.session });
  await page.evaluateOnNewDocument(function (extra) {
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
        value.shareSetting = function () { return Promise.resolve(extra.share); };
        value.programEntries = function () { return Promise.resolve(extra.entries || []); };
        value.programEntriesFor = function () { return Promise.resolve([]); };
        value.saveProgramEntry = function () { return Promise.resolve(true); };
        value.roster = function () { return Promise.resolve(extra.roster); };
        value.clientStatus = function (id) { return Promise.resolve((extra.status && extra.status[id]) || { shared: false, enthusiast: false, linked: false }); };
        value.circuits = function () { return Promise.resolve(extra.circuits || []); };
        value.circuitGuestPlacements = function () { return Promise.resolve([]); };
        value.circuitGuestView = function (id, placement) {
          if (placement !== 'pg-sat') return Promise.resolve([]);
          return Promise.resolve([{
            placement_id: 'pg-sat',
            circuit_id: extra.circuit.id,
            circuit_name: extra.circuit.name,
            trainer_name: 'Coach Lee',
            circuit_data: extra.circuit.data
          }]);
        };
      }
    });
  }, extra);
}

async function r5State(page) {
  return page.evaluate(function () {
    var tiles = document.querySelectorAll('#r5-bg .r5-tile');
    var last = tiles[tiles.length - 1];
    var host = document.getElementById('r5-bg');
    var before = getComputedStyle(document.body, '::before');
    var after = getComputedStyle(document.body, '::after');
    return {
      hash: location.hash,
      r5: document.body.classList.contains('r5-page') && !!host,
      calendar: document.body.classList.contains('r5-calendar'),
      setup: document.body.classList.contains('r5-circuitsetup'),
      live: document.body.classList.contains('r5-circuitlive'),
      circuits: document.body.classList.contains('r5-circuits'),
      play: document.body.classList.contains('r5-play'),
      tiles: tiles.length,
      covers: !!(host && last && (last.offsetTop + last.offsetHeight) >= Math.max(document.body.scrollHeight, document.documentElement.clientHeight) - 2),
      beforeContent: before.content,
      afterContent: after.content,
      beforeImg: before.backgroundImage
    };
  });
}

(async () => {
  const browser = await pp.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  const data = M.emptyData();
  data.workouts.push(workout('Upper Body Strength'), workout('Leg Day'));
  const circuit = { id: CIRCUIT_ID, name: 'Saturday class', data: circuitData() };

  async function openSigned(page, extra) {
    page.on('pageerror', function (err) { errors.push(String(err)); });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await stub(page, extra);
    await page.goto(URL + '#/workouts');
    await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));
    await page.reload();
  }

  const trainer = await browser.newPage();
  await openSigned(trainer, {
    profile: { id: 'trainer-1', email: 'kinisiathletics@gmail.com', membership: 'trainer', intended_plan: 'trainer', display_name: 'Coach Lee' },
    session: { user: { id: 'trainer-1', email: 'kinisiathletics@gmail.com' } },
    share: null,
    roster: { role: 'trainer', clients: [{ id: 'sam', display_name: 'Sam Pike', plan: 'Free Client' }] },
    status: { sam: { shared: true, enthusiast: false, linked: true } },
    circuits: []
  });
  await trainer.goto(URL + '#/programs');
  await trainer.waitForSelector('#pv-cal');
  await trainer.waitForSelector('#pv-client');
  await trainer.waitForSelector('#pv-schedule-hint');
  await trainer.waitForSelector('#pv-workouts .pv-pick-card');
  let r5 = await r5State(trainer);
  assert.strictEqual(r5.r5, true, 'direct open of Calendar gets r5');
  assert.strictEqual(r5.calendar, true);
  assert.ok(r5.tiles >= 1);
  assert.strictEqual(r5.covers, true, 'Calendar r5 covers the page');
  const trainerCal = await trainer.evaluate(function () {
    var pick = document.querySelector('.client-pill');
    var day = document.querySelector('.pv-day');
    var card = document.querySelector('.pv-pick-card');
    var hint = document.getElementById('pv-schedule-hint');
    var hs = hint ? getComputedStyle(hint) : null;
    return {
      note: !!document.getElementById('pv-role-note'),
      pickBg: pick ? getComputedStyle(pick).backgroundColor : '',
      pickRadius: pick ? getComputedStyle(pick).borderRadius : '',
      dayBg: day ? getComputedStyle(day).backgroundColor : '',
      dayRadius: day ? getComputedStyle(day).borderRadius : '',
      dayBorder: day ? getComputedStyle(day).borderTopWidth : '',
      cardBg: card ? getComputedStyle(card).backgroundColor : '',
      cardRadius: card ? getComputedStyle(card).borderRadius : '',
      hint: hint ? hint.textContent : '',
      hintBg: hs ? hs.backgroundColor : '',
      hintRadius: hs ? hs.borderRadius : '',
      hintSize: hs ? hs.fontSize : '',
      hintColor: hs ? hs.color : '',
      week: !!document.querySelector('#pv-range-switch'),
      gcal: !!document.getElementById('pv-gcal')
    };
  });
  assert.strictEqual(trainerCal.note, false);
  assert.strictEqual(trainerCal.pickBg, 'rgb(255, 255, 255)');
  assert.strictEqual(trainerCal.pickRadius, '4px');
  assert.strictEqual(trainerCal.dayBg, 'rgb(255, 255, 255)');
  assert.strictEqual(trainerCal.dayRadius, '4px');
  assert.strictEqual(trainerCal.dayBorder, '0px');
  assert.strictEqual(trainerCal.cardBg, 'rgb(255, 255, 255)');
  assert.strictEqual(trainerCal.cardRadius, '4px');
  assert.strictEqual(trainerCal.hint, 'Drag a workout or tap a day to schedule.');
  assert.strictEqual(trainerCal.hintBg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(trainerCal.hintRadius, '4px');
  assert.strictEqual(trainerCal.hintSize, '15px');
  assert.strictEqual(trainerCal.hintColor, 'rgb(17, 24, 39)');
  assert.strictEqual(trainerCal.week, true);
  assert.strictEqual(trainerCal.gcal, true);
  const hintFits = await trainer.$eval('#pv-schedule-hint', function (el) {
    return el.scrollWidth <= el.clientWidth + 1;
  });
  assert.strictEqual(hintFits, true, 'trimmed helper note fits on one line at 390px');

  await trainer.click('[data-cal=month]');
  await trainer.waitForSelector('.pv-month');
  r5 = await r5State(trainer);
  assert.strictEqual(r5.calendar, true, 'Month view keeps Calendar r5');
  assert.strictEqual(r5.covers, true);
  const month = await trainer.evaluate(function () {
    var cell = document.querySelector('button.pv-cell');
    var out = document.querySelector('button.pv-cell.is-out');
    var today = document.querySelector('button.pv-cell.today');
    return {
      bg: cell ? getComputedStyle(cell).backgroundColor : '',
      radius: cell ? getComputedStyle(cell).borderRadius : '',
      border: cell ? getComputedStyle(cell).borderTopColor : '',
      out: out ? getComputedStyle(out).opacity : '',
      today: today ? getComputedStyle(today).boxShadow : '',
      hint: document.getElementById('pv-schedule-hint').textContent
    };
  });
  assert.strictEqual(month.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(month.radius, '4px');
  assert.ok(month.border.indexOf('229, 231, 235') !== -1);
  if (month.out) assert.strictEqual(month.out, '0.4');
  if (month.today) assert.ok(month.today.indexOf('37, 99, 235') !== -1 || month.today.indexOf('rgb(37, 99, 235)') !== -1);
  assert.strictEqual(month.hint, 'Drag a workout or tap a day to schedule.');
  const todayDrop = await trainer.evaluate(function () {
    var today = document.querySelector('button.pv-cell.today');
    if (!today) return null;
    var before = getComputedStyle(today).boxShadow;
    today.classList.add('pv-over');
    var over = getComputedStyle(today).boxShadow;
    today.classList.remove('pv-over');
    var after = getComputedStyle(today).boxShadow;
    return { before: before, over: over, after: after };
  });
  assert.ok(todayDrop, 'Month view has a today cell');
  assert.ok(todayDrop.before.indexOf('37, 99, 235') !== -1, 'today ring stays blue when not a drop target: ' + todayDrop.before);
  assert.ok(todayDrop.over.indexOf('11, 92, 62') !== -1, 'dragging over today shows the green drop highlight: ' + todayDrop.over);
  assert.ok(todayDrop.after.indexOf('37, 99, 235') !== -1, 'today ring returns to blue after the drop highlight: ' + todayDrop.after);

  await trainer.reload();
  await trainer.waitForSelector('#pv-cal');
  r5 = await r5State(trainer);
  assert.strictEqual(r5.r5, true, 'reload of Calendar keeps r5');
  assert.strictEqual(r5.calendar, true);

  await trainer.goto(URL + '#/workouts');
  await trainer.waitForSelector('#saved-workouts, #home-tiles, #calendar-open');
  r5 = await r5State(trainer);
  assert.strictEqual(r5.calendar, false, 'leaving Calendar drops r5-calendar');

  const enthusiast = await browser.newPage();
  await openSigned(enthusiast, {
    profile: { id: 'en-1', email: 'kinisiathletics@gmail.com', membership: 'enthusiast', intended_plan: 'enthusiast', display_name: 'Joy' },
    session: { user: { id: 'en-1', email: 'kinisiathletics@gmail.com' } },
    share: { on: true, enthusiast: true, linked: true },
    roster: { role: null, clients: [] },
    status: {}
  });
  await enthusiast.goto(URL + '#/programs');
  await enthusiast.waitForSelector('#pv-role-note');
  const enNoteLive = await enthusiast.evaluate(function () {
    var el = document.getElementById('pv-role-note');
    var s = getComputedStyle(el);
    return { bg: s.backgroundColor, radius: s.borderRadius, size: s.fontSize, color: s.color, text: el.innerText, pad: s.padding };
  });
  assert.ok(enNoteLive.text.indexOf('Your trainer can also edit this calendar') !== -1);
  assert.strictEqual(enNoteLive.bg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(enNoteLive.radius, '4px');
  assert.strictEqual(enNoteLive.size, '15px');
  assert.strictEqual(enNoteLive.color, 'rgb(17, 24, 39)');

  const client = await browser.newPage();
  await openSigned(client, {
    profile: { id: 'fc-1', email: 'kinisiathletics@gmail.com', membership: 'free_client', display_name: 'Ada' },
    session: { user: { id: 'fc-1', email: 'kinisiathletics@gmail.com' } },
    share: null,
    roster: { role: null, clients: [] },
    status: {}
  });
  await client.goto(URL + '#/programs');
  await client.waitForSelector('#pv-role-note');
  const fc = await client.evaluate(function () {
    var note = document.getElementById('pv-role-note');
    var hint = document.getElementById('pv-schedule-hint');
    var ns = getComputedStyle(note);
    return {
      text: note.innerText,
      bg: ns.backgroundColor,
      radius: ns.borderRadius,
      hint: hint.textContent,
      r5: document.body.classList.contains('r5-calendar')
    };
  });
  assert.ok(fc.text.indexOf('Your trainer schedules your program') !== -1);
  assert.strictEqual(fc.bg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(fc.radius, '4px');
  assert.strictEqual(fc.hint, 'Tap a day to view scheduled workouts.');
  assert.strictEqual(fc.r5, true);

  const master = await browser.newPage();
  await openSigned(master, {
    profile: { id: MASTER, email: 'coach@example.com', membership: 'master_trainer', intended_plan: 'master_trainer', display_name: 'Coach Lee' },
    session: { user: { id: MASTER, email: 'coach@example.com' } },
    share: null,
    roster: { role: 'trainer', clients: [{ id: CLIENT, display_name: 'Ada Client', name: 'Ada Client' }] },
    status: {},
    circuits: [circuit],
    circuit: circuit
  });

  await master.goto(URL + '#/circuits/new');
  await master.waitForSelector('#circuit-hint');
  r5 = await r5State(master);
  assert.strictEqual(r5.r5, true, 'direct open of New circuit gets r5');
  assert.strictEqual(r5.setup, true);
  assert.ok(r5.tiles >= 1);
  assert.strictEqual(r5.covers, true);
  const setup = await master.evaluate(function () {
    var pills = Array.prototype.map.call(document.querySelectorAll('.circuit-toprow .circuit-pill, .circuit-toprow .circuit-kicker-label'), function (el) {
      return { text: el.textContent.replace(/[✎\s]/g, ''), radius: getComputedStyle(el).borderRadius };
    });
    var tile = document.querySelector('.wb-tile');
    return {
      work: (document.querySelector('.circuit-phase.work .kicker') || {}).textContent || '',
      pills: pills,
      pencils: document.querySelectorAll('.circuit-pen').length,
      tileBg: tile ? getComputedStyle(tile).backgroundColor : '',
      tileRadius: tile ? getComputedStyle(tile).borderRadius : '',
      nums: document.querySelectorAll('.circuit-num').length,
      grid: !!document.querySelector('[data-format=grid]'),
      add: !!document.querySelector('[data-act=add]'),
      save: !!document.querySelector('[data-act=save]'),
      cancel: !!document.querySelector('[data-act=cancel]')
    };
  });
  assert.ok(setup.work.indexOf('Work') !== -1);
  assert.strictEqual(setup.pencils, 3);
  assert.strictEqual(setup.grid, true);
  assert.strictEqual(setup.add, true);
  assert.strictEqual(setup.save, true);
  assert.strictEqual(setup.cancel, true);
  const setupBg = await master.evaluate(function () { return getComputedStyle(document.body).backgroundColor; });
  assert.strictEqual(setupBg, 'rgba(0, 0, 0, 0)', 'New circuit body is transparent so the r5 photo shows');

  await master.goto(URL + '#/circuits/' + CIRCUIT_ID);
  await master.waitForSelector('.wb-tile');
  r5 = await r5State(master);
  assert.strictEqual(r5.setup, true, 'direct open of Edit circuit gets r5');
  assert.strictEqual(r5.covers, true);
  const edit = await master.evaluate(function () {
    var tile = document.querySelector('.wb-tile');
    var num = tile && tile.querySelector('.circuit-num');
    return {
      tiles: document.querySelectorAll('.wb-tile').length,
      tileBg: getComputedStyle(tile).backgroundColor,
      tileRadius: getComputedStyle(tile).borderRadius,
      numDisplay: num ? getComputedStyle(num).display : '',
      num: num ? num.textContent : '',
      pencils: document.querySelectorAll('.wb-tile .circuit-change').length
    };
  });
  assert.strictEqual(edit.tiles, 3);
  assert.strictEqual(edit.tileBg, 'rgb(255, 255, 255)');
  assert.strictEqual(edit.tileRadius, '4px');
  assert.notStrictEqual(edit.numDisplay, 'none');
  assert.strictEqual(edit.num, '1');
  assert.strictEqual(edit.pencils, 3);
  const editLook = await master.evaluate(function () {
    var tag = document.querySelector('.wb-tile .circuit-tag');
    var pill = document.querySelector('.circuit-toprow .circuit-pill, .circuit-pill');
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      tagDisplay: tag ? getComputedStyle(tag).display : 'missing',
      tag: tag ? tag.textContent : '',
      pillRadius: pill ? getComputedStyle(pill).borderRadius : ''
    };
  });
  assert.strictEqual(editLook.bodyBg, 'rgba(0, 0, 0, 0)', 'Edit circuit body is transparent so the r5 photo shows');
  assert.notStrictEqual(editLook.tagDisplay, 'none', 'Set up circuit keeps the Manual label');
  assert.strictEqual(editLook.tag, 'Manual');
  assert.strictEqual(editLook.pillRadius, '999px');

  await master.click('[data-act=add]');
  await master.waitForSelector('#circuit-ex-name');
  await master.type('#circuit-ex-name', 'Burpee');
  await master.click('[data-act=manual-exercise]');
  await master.waitForFunction(function () { return document.querySelectorAll('.wb-tile').length === 4; });
  r5 = await r5State(master);
  assert.strictEqual(r5.setup, true, 'adding a station keeps setup r5');
  assert.strictEqual(r5.covers, true, 'setup r5 grows with page height');

  await master.click('[data-format=list]');
  await master.waitForSelector('#circuit-list');
  r5 = await r5State(master);
  assert.strictEqual(r5.setup, true, 'List view keeps setup r5');
  assert.strictEqual(r5.covers, true);
  await master.click('[data-format=grid]');
  await master.waitForSelector('.wb-tile');

  await master.reload();
  await master.waitForSelector('.wb-tile');
  r5 = await r5State(master);
  assert.strictEqual(r5.setup, true, 'reload of Edit circuit keeps r5');

  await master.goto(URL + '#/circuits/' + CIRCUIT_ID + '/run');
  await master.waitForSelector('#circuit-live');
  r5 = await r5State(master);
  assert.strictEqual(r5.r5, true, 'direct open of Run gets r5');
  assert.strictEqual(r5.live, true);
  assert.strictEqual(r5.covers, true);
  const run = await master.evaluate(function () {
    var tile = document.querySelector('.wb-tile');
    var num = tile && tile.querySelector('.circuit-num');
    var tag = tile && tile.querySelector('.circuit-tag');
    var clients = document.getElementById('circuit-clients');
    var pill = document.querySelector('.circuit-toprow .circuit-pill');
    return {
      tileBg: tile ? getComputedStyle(tile).backgroundColor : '',
      tileRadius: tile ? getComputedStyle(tile).borderRadius : '',
      numDisplay: num ? getComputedStyle(num).display : 'missing',
      tagDisplay: tag ? getComputedStyle(tag).display : 'missing',
      tag: tag ? tag.textContent : '',
      bodyBg: getComputedStyle(document.body).backgroundColor,
      clientsBg: clients ? getComputedStyle(clients).backgroundColor : '',
      clientsRadius: clients ? getComputedStyle(clients).borderRadius : '',
      manualBtn: !!document.querySelector('[data-act=manual-open]'),
      start: !!document.querySelector('[data-act=start]'),
      pillRadius: pill ? getComputedStyle(pill).borderRadius : '',
      editPen: !!document.querySelector('.wb-tile .circuit-change')
    };
  });
  assert.strictEqual(run.tileBg, 'rgb(255, 255, 255)');
  assert.strictEqual(run.tileRadius, '4px');
  assert.strictEqual(run.numDisplay, 'none');
  assert.strictEqual(run.tagDisplay, 'none', 'Run hides the Manual label');
  assert.strictEqual(run.bodyBg, 'rgba(0, 0, 0, 0)', 'Run body is transparent so the r5 photo shows');
  assert.strictEqual(run.clientsBg, 'rgb(255, 255, 255)');
  assert.strictEqual(run.clientsRadius, '4px');
  assert.strictEqual(run.manualBtn, true);
  assert.strictEqual(run.start, true);
  assert.strictEqual(run.pillRadius, '999px');
  assert.strictEqual(run.editPen, false);
  const clockBar = await master.evaluate(function () {
    var top = document.querySelector('.circuit-top');
    var before = getComputedStyle(top, '::before');
    return {
      content: before.content,
      height: parseFloat(before.height) || 0,
      bg: before.backgroundImage,
      position: getComputedStyle(top).position,
      overflow: getComputedStyle(top).overflow
    };
  });
  assert.strictEqual(clockBar.position, 'sticky');
  assert.strictEqual(clockBar.overflow, 'hidden');
  assert.notStrictEqual(clockBar.content, 'none', 'sticky Work / Move / Round bar keeps its scroll backdrop');
  assert.ok(clockBar.height > 100, 'scroll backdrop is tall enough to cover the sticky bar: ' + clockBar.height);
  assert.ok(clockBar.bg.indexOf('app-bg-phone') !== -1, 'scroll backdrop uses the r5 photo: ' + clockBar.bg);

  await master.goto(URL + '#/circuits/' + CIRCUIT_ID + '/view');
  await master.waitForSelector('#circuit-live');
  r5 = await r5State(master);
  assert.strictEqual(r5.live, true, 'Trainer View gets r5');
  const view = await master.evaluate(function () {
    var num = document.querySelector('.wb-tile .circuit-num');
    return {
      preview: !!document.getElementById('pv-not-tracked'),
      numDisplay: num ? getComputedStyle(num).display : 'missing',
      clients: (document.querySelector('#circuit-clients h2') || {}).textContent || '',
      manualBtn: !!document.querySelector('[data-act=manual-open]')
    };
  });
  assert.strictEqual(view.preview, true);
  assert.strictEqual(view.numDisplay, 'none');
  assert.strictEqual(view.clients, 'Clients');
  assert.strictEqual(view.manualBtn, true);
  const viewLook = await master.evaluate(function () {
    var tag = document.querySelector('.wb-tile .circuit-tag, .circuit-run-list .circuit-tag');
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      tagDisplay: tag ? getComputedStyle(tag).display : 'missing'
    };
  });
  assert.strictEqual(viewLook.bodyBg, 'rgba(0, 0, 0, 0)', 'Trainer View body is transparent so the r5 photo shows');
  assert.strictEqual(viewLook.tagDisplay, 'none', 'Trainer View hides the Manual label');
  await master.waitForSelector('[data-act=start]');
  await master.click('[data-act=start]');
  await master.waitForSelector('.circuit-bench, [data-act=end]');
  r5 = await r5State(master);
  assert.strictEqual(r5.live, true, 'Preview keeps r5 after Start when Clients becomes Bench');
  assert.strictEqual(r5.covers, true);
  const bench = await master.evaluate(function () {
    var box = document.querySelector('.circuit-bench');
    var num = document.querySelector('.wb-tile .circuit-num');
    return {
      bg: box ? getComputedStyle(box).backgroundColor : '',
      radius: box ? getComputedStyle(box).borderRadius : '',
      numDisplay: num ? getComputedStyle(num).display : 'missing'
    };
  });
  assert.strictEqual(bench.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(bench.radius, '4px');
  assert.strictEqual(bench.numDisplay, 'none');
  const benchLook = await master.evaluate(function () {
    var tag = document.querySelector('.wb-tile .circuit-tag, .circuit-run-list .circuit-tag');
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      tagDisplay: tag ? getComputedStyle(tag).display : 'missing'
    };
  });
  assert.strictEqual(benchLook.bodyBg, 'rgba(0, 0, 0, 0)', 'After Start the body stays transparent');
  assert.strictEqual(benchLook.tagDisplay, 'none', 'After Start the Manual label stays hidden');

  const guest = await browser.newPage();
  await openSigned(guest, {
    profile: { id: CLIENT, email: 'maya@example.com', membership: 'enthusiast', intended_plan: 'enthusiast', display_name: 'Maya Shah' },
    session: { user: { id: CLIENT, email: 'maya@example.com' } },
    share: { on: false, enthusiast: true, linked: false },
    roster: { role: 'client', clients: [] },
    status: {},
    circuits: [],
    circuit: circuit
  });
  await guest.goto(URL + '#/circuits/guest/view?placement=pg-sat&from=calendar');
  await guest.waitForSelector('#circuit-live');
  r5 = await r5State(guest);
  assert.strictEqual(r5.r5, true, 'direct open of Client View gets r5');
  assert.strictEqual(r5.live, true);
  const you = await guest.evaluate(function () {
    var num = document.querySelector('.wb-tile .circuit-num, .circuit-run-list .circuit-num');
    var box = document.getElementById('circuit-clients');
    return {
      you: (document.querySelector('#circuit-clients h2') || {}).textContent || '',
      preview: !!document.getElementById('pv-not-tracked'),
      manualBtn: !!document.querySelector('[data-act=manual-open]'),
      numDisplay: num ? getComputedStyle(num).display : 'missing',
      boxBg: box ? getComputedStyle(box).backgroundColor : '',
      boxRadius: box ? getComputedStyle(box).borderRadius : '',
      names: Array.prototype.map.call(document.querySelectorAll('#circuit-clients .c-name'), function (el) { return el.textContent; })
    };
  });
  assert.strictEqual(you.you, 'You');
  assert.strictEqual(you.preview, true);
  assert.strictEqual(you.manualBtn, false);
  assert.strictEqual(you.numDisplay, 'none');
  const youLook = await guest.evaluate(function () {
    var tag = document.querySelector('.wb-tile .circuit-tag, .circuit-run-list .circuit-tag');
    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      tagDisplay: tag ? getComputedStyle(tag).display : 'missing'
    };
  });
  assert.strictEqual(youLook.bodyBg, 'rgba(0, 0, 0, 0)', 'Client View body is transparent so the r5 photo shows');
  assert.strictEqual(youLook.tagDisplay, 'none', 'Client View hides the Manual label');
  assert.strictEqual(you.boxBg, 'rgb(255, 255, 255)');
  assert.strictEqual(you.boxRadius, '4px');
  you.names.forEach(function (name) {
    assert.ok(name === 'Maya' || name === 'Maya Shah' || name === 'You' || !name, 'Client View does not show other names: ' + name);
  });

  await guest.goto(URL + '#/programs');
  await guest.waitForSelector('#pv-cal');
  r5 = await r5State(guest);
  assert.strictEqual(r5.calendar, true);
  assert.strictEqual(r5.live, false);

  await master.goto(URL + '#/circuits');
  await master.waitForSelector('#circuit-new');
  r5 = await r5State(master);
  assert.strictEqual(r5.circuits, true, 'Circuits list keeps Batch 5 r5');
  assert.strictEqual(r5.setup, false);
  assert.strictEqual(r5.live, false);

  await master.goto(URL + '#/no-such-page');
  await master.waitForFunction(function () { return location.hash.indexOf('#/no-such-page') === 0 || location.hash.indexOf('#/workouts') === 0 || location.hash.indexOf('#/account') === 0; });
  r5 = await r5State(master);
  assert.strictEqual(r5.calendar, false);
  assert.strictEqual(r5.setup, false);
  assert.strictEqual(r5.live, false);

  const gated = await browser.newPage();
  await openSigned(gated, {
    profile: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', email: 'coach@example.com', membership: 'trainer', intended_plan: 'trainer', display_name: 'Coach' },
    session: { user: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', email: 'coach@example.com' } },
    share: null,
    roster: { role: 'trainer', clients: [] },
    status: {},
    circuits: []
  });
  await gated.goto(URL + '#/circuits/new');
  await gated.waitForSelector('#level-note');
  r5 = await r5State(gated);
  assert.strictEqual(r5.r5, false, 'Trainer plan gate on New circuit stays off r5');
  assert.strictEqual(r5.setup, false);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('BATCH 11 UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
