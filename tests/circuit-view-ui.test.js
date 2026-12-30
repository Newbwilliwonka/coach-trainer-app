// Simplified circuit View: layout only, inactive Play/Skip, station sheet media.
// node tests/circuit-view-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const CIRCUIT_ID = '11111111-1111-4111-8111-111111111111';
const MASTER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLIENT = '22222222-2222-4222-8222-222222222222';
const ENTHUSIAST = '33333333-3333-4333-8333-333333333333';

function stations() {
  return [
    { id: 'st_view01ab', col: 0, row: 0, exercise: { source: 'library', name: 'Kettlebell swing', libraryId: '0549' } },
    { id: 'st_view02ab', col: 1, row: 0, exercise: { source: 'library', name: 'Push-up', libraryId: '0662' } },
    { id: 'st_view03ab', col: 2, row: 0, exercise: { source: 'library', name: 'Goblet squat', libraryId: '1760' } },
    { id: 'st_view04ab', col: 2, row: 1, exercise: { source: 'manual', name: 'Battle ropes', libraryId: null } },
    { id: 'st_view05ab', col: 1, row: 1, exercise: { source: 'manual', name: 'Box step-up', libraryId: null } },
    { id: 'st_view06ab', col: 0, row: 1, exercise: { source: 'library', name: 'Plank', libraryId: '0464' } }
  ];
}

function circuitRow() {
  var list = stations();
  return {
    id: CIRCUIT_ID,
    name: 'Saturday Boot Camp',
    data: {
      stations: list,
      order: list.map(function (s) { return s.id; }),
      clock: { workSec: 45, moveSec: 15, rounds: 3 },
      format: 'grid'
    },
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z'
  };
}

const PIXEL_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

async function stub(page, extra) {
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    if (String(req.url()).indexOf('https://cdn.example.test/exercises/') === 0) {
      req.respond({ status: 200, contentType: 'image/gif', body: PIXEL_GIF });
      return;
    }
    req.continue();
  });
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
        value.gifBase = 'https://cdn.example.test/exercises';
        value.roster = function () { return Promise.resolve(extra.roster); };
        value.circuits = function () { return Promise.resolve(extra.circuits || []); };
        value.shareSetting = function () { return Promise.resolve(extra.share || { on: false }); };
        value.circuitGuestPlacements = function () { return Promise.resolve([]); };
        value.circuitGuestView = function (id, placement) {
          window.__guestView = { id: id, placement: placement };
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

async function viewState(page) {
  return page.evaluate(function () {
    var pause = document.querySelector('[data-act=pause]');
    var skip = document.querySelector('[data-act=skip]');
    return {
      title: document.getElementById('title').textContent,
      preview: !!document.getElementById('pv-not-tracked'),
      hint: !!document.getElementById('circuit-hint'),
      clients: !!document.getElementById('circuit-clients'),
      manual: !!document.querySelector('[data-act=manual-open]'),
      start: !!document.querySelector('[data-act=start]'),
      faces: document.querySelectorAll('.c-ava, [data-person], .circuit-facebox').length,
      tiles: document.querySelectorAll('#circuit-board .wb-tile').length,
      arrows: !!document.querySelector('#circuit-board .circuit-arrows'),
      work: (document.getElementById('c-time') || {}).textContent || '',
      move: (document.getElementById('c-move') || {}).textContent || '',
      round: (document.getElementById('c-round') || {}).textContent || '',
      pauseDisabled: !!(pause && pause.disabled),
      skipDisabled: !!(skip && skip.disabled),
      pauseVisible: !!(pause && getComputedStyle(pause).visibility !== 'hidden' && getComputedStyle(pause).display !== 'none'),
      skipVisible: !!(skip && getComputedStyle(skip).visibility !== 'hidden' && getComputedStyle(skip).display !== 'none'),
      gap: (function () {
        var top = document.getElementById('circuit-top');
        var tile = document.querySelector('#circuit-board .wb-tile');
        if (!top || !tile) return 0;
        return Math.round(tile.getBoundingClientRect().top - top.getBoundingClientRect().bottom);
      })()
    };
  });
}

function assertSimplified(state, title) {
  assert.strictEqual(state.title, title);
  assert.strictEqual(state.preview, false);
  assert.strictEqual(state.hint, false);
  assert.strictEqual(state.clients, false);
  assert.strictEqual(state.manual, false);
  assert.strictEqual(state.start, false);
  assert.strictEqual(state.faces, 0);
  assert.strictEqual(state.tiles, 6);
  assert.strictEqual(state.arrows, true);
  assert.strictEqual(state.work, '0:45');
  assert.strictEqual(state.move, '0:15');
  assert.strictEqual(state.round, 'Round 1/3');
  assert.strictEqual(state.pauseDisabled, true);
  assert.strictEqual(state.skipDisabled, true);
  assert.strictEqual(state.pauseVisible, true);
  assert.strictEqual(state.skipVisible, true);
  assert.ok(state.gap >= 30 && state.gap <= 36, 'View stations stay about 34px under the timer bar, got ' + state.gap);
}

(async function () {
  const browser = await pp.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });
  const errors = [];
  const circuit = circuitRow();

  const master = await browser.newPage();
  master.on('pageerror', function (err) { errors.push('master ' + err); });
  await master.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await stub(master, {
    profile: { id: MASTER, email: 'coach@example.com', membership: 'master_trainer', intended_plan: 'master_trainer', access_approved: true, display_name: 'Coach Lee' },
    session: { user: { id: MASTER, email: 'coach@example.com' } },
    roster: { role: 'trainer', clients: [{ id: CLIENT, name: 'Ada Client' }] },
    circuits: [circuit],
    circuit: circuit
  });
  await master.goto(URL + '#/circuits/' + CIRCUIT_ID + '/view?from=list', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#circuit-live[data-track="0"] .wb-tile');
  assertSimplified(await viewState(master), 'Saturday Boot Camp');

  const beforeTap = await master.evaluate(function () {
    return {
      work: document.getElementById('c-time').textContent,
      live: localStorage.getItem('wb.circuit.live')
    };
  });
  await master.evaluate(function () {
    document.querySelector('[data-act=pause]').click();
    document.querySelector('[data-act=skip]').click();
  });
  assert.strictEqual(await master.$eval('#c-time', function (el) { return el.textContent; }), beforeTap.work);
  assert.strictEqual(await master.$('#circuit-summary'), null);
  assert.strictEqual(await master.$('[data-act=start]'), null);

  await master.click('#circuit-board [data-station="st_view02ab"] .wb-tile, #circuit-board .wb-tile[data-station="st_view02ab"]');
  await master.waitForSelector('#circuit-ex-sheet');
  const sheet = await master.evaluate(function () {
    var img = document.querySelector('#circuit-ex-sheet img.ex-gif');
    var close = document.querySelector('#circuit-ex-sheet [data-circuit-sheet="close"]');
    var media = document.querySelector('#circuit-ex-sheet .pl-screen');
    var titleEl = document.querySelector('#circuit-ex-sheet h3');
    var card = document.getElementById('circuit-ex-sheet');
    var titleCs = titleEl ? getComputedStyle(titleEl) : null;
    return {
      title: titleEl ? titleEl.textContent : '',
      src: img ? img.getAttribute('src') : '',
      mediaH: media ? Math.round(media.getBoundingClientRect().height) : 0,
      close: close ? close.textContent : '',
      comingSoon: document.getElementById('circuit-ex-sheet').innerText.indexOf('Exercise media coming soon') !== -1,
      tracked: !!document.querySelector('#circuit-ex-sheet #pv-not-tracked'),
      sheetTop: card ? Math.round(card.getBoundingClientRect().top) : 0,
      sheetH: card ? Math.round(card.getBoundingClientRect().height) : 0,
      titleSize: titleCs ? titleCs.fontSize : '',
      titleWeight: titleCs ? titleCs.fontWeight : ''
    };
  });
  assert.strictEqual(sheet.title, 'Push-up');
  assert.strictEqual(sheet.src, 'https://cdn.example.test/exercises/180/0662.gif');
  assert.strictEqual(sheet.mediaH, 240);
  assert.strictEqual(sheet.close, 'Close');
  assert.strictEqual(sheet.comingSoon, false);
  assert.strictEqual(sheet.tracked, false);
  assert.strictEqual(sheet.sheetTop, 418);
  assert.strictEqual(sheet.sheetH, 414);
  assert.strictEqual(sheet.titleSize, '20px');
  assert.strictEqual(sheet.titleWeight, '800');
  await master.click('#circuit-ex-sheet [data-circuit-sheet="close"]');
  await master.waitForFunction(function () { return !document.getElementById('pv-sheet'); });

  await master.click('#circuit-board .wb-tile[data-station="st_view04ab"]');
  await master.waitForSelector('#circuit-ex-sheet');
  const handmade = await master.evaluate(function () {
    return {
      title: (document.querySelector('#circuit-ex-sheet h3') || {}).textContent || '',
      text: document.getElementById('circuit-ex-sheet').innerText,
      img: !!document.querySelector('#circuit-ex-sheet img.ex-gif'),
      sheetTop: Math.round(document.getElementById('circuit-ex-sheet').getBoundingClientRect().top),
      titleSize: getComputedStyle(document.querySelector('#circuit-ex-sheet h3')).fontSize,
      titleWeight: getComputedStyle(document.querySelector('#circuit-ex-sheet h3')).fontWeight
    };
  });
  assert.strictEqual(handmade.title, 'Battle ropes');
  assert.ok(handmade.text.indexOf('No Image Provided') !== -1, handmade.text);
  assert.ok(handmade.text.indexOf('Exercise media coming soon') === -1, handmade.text);
  assert.strictEqual(handmade.img, false);
  assert.strictEqual(handmade.sheetTop, 418);
  assert.strictEqual(handmade.titleSize, '20px');
  assert.strictEqual(handmade.titleWeight, '800');
  await master.click('#circuit-ex-sheet [data-circuit-sheet="close"]');
  await master.waitForFunction(function () { return !document.getElementById('pv-sheet'); });

  await master.goto(URL + '#/circuits/' + CIRCUIT_ID + '/run?from=list', { waitUntil: 'domcontentloaded' });
  await master.waitForSelector('#circuit-clients');
  const run = await master.evaluate(function () {
    return {
      title: document.getElementById('title').textContent,
      hint: (document.getElementById('circuit-hint') || {}).textContent || '',
      clients: (document.querySelector('#circuit-clients h2') || {}).textContent || '',
      start: !!document.querySelector('[data-act=start]'),
      preview: !!document.getElementById('pv-not-tracked'),
      track: document.getElementById('circuit-live') && document.getElementById('circuit-live').getAttribute('data-track')
    };
  });
  assert.strictEqual(run.title, 'Group Circuit Training');
  assert.strictEqual(run.hint, 'Drag your clients to their station.');
  assert.strictEqual(run.clients, 'Clients');
  assert.strictEqual(run.start, true);
  assert.strictEqual(run.preview, false);
  assert.strictEqual(run.track, null);
  assert.strictEqual(await master.evaluate(function () {
    var top = document.getElementById('circuit-top');
    var tile = document.querySelector('#circuit-board .wb-tile');
    return Math.round(tile.getBoundingClientRect().top - top.getBoundingClientRect().bottom);
  }), 8);
  await master.click('[data-act=start]');
  await master.waitForSelector('.circuit-bench, [data-act=end]');
  assert.ok(await master.$('[data-act=pause]'));
  assert.strictEqual(await master.$eval('[data-act=pause]', function (el) { return el.disabled; }), false);

  const client = await browser.newPage();
  client.on('pageerror', function (err) { errors.push('client ' + err); });
  await client.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await stub(client, {
    profile: { id: CLIENT, email: 'sam@example.com', membership: 'free_client', intended_plan: 'free_client', access_approved: true, display_name: 'Sam' },
    session: { user: { id: CLIENT, email: 'sam@example.com' } },
    roster: { role: 'client', clients: [] },
    circuits: [],
    circuit: circuit
  });
  await client.goto(URL + '#/circuits/guest/view?placement=pg-sat&from=calendar', { waitUntil: 'domcontentloaded' });
  await client.waitForSelector('#circuit-live[data-track="0"] .wb-tile');
  assertSimplified(await viewState(client), 'Saturday Boot Camp');
  assert.strictEqual(await client.evaluate(function () { return window.__guestView && window.__guestView.placement; }), 'pg-sat');

  const enthusiast = await browser.newPage();
  enthusiast.on('pageerror', function (err) { errors.push('enthusiast ' + err); });
  await enthusiast.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await stub(enthusiast, {
    profile: { id: ENTHUSIAST, email: 'dana@example.com', membership: 'enthusiast', intended_plan: 'enthusiast', access_approved: true, display_name: 'Dana' },
    session: { user: { id: ENTHUSIAST, email: 'dana@example.com' } },
    roster: { role: 'client', clients: [] },
    share: { on: false, enthusiast: true, linked: true },
    circuits: [],
    circuit: circuit
  });
  await enthusiast.goto(URL + '#/circuits/guest/view?placement=pg-sat&from=calendar', { waitUntil: 'domcontentloaded' });
  await enthusiast.waitForSelector('#circuit-live[data-track="0"] .wb-tile');
  assertSimplified(await viewState(enthusiast), 'Saturday Boot Camp');

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT VIEW UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
