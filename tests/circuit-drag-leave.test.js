// Leaving a live circuit mid-drag clears the leftover pointer listeners.
// Dragging inside the circuit still places the client.
// node tests/circuit-drag-leave.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

const TRAINER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ADA = '22222222-2222-4222-8222-222222222222';
const GRID = '11111111-1111-4111-8111-111111111111';

function stations() {
  return ['Squat', 'Lunge', 'Row'].map(function (name, i) {
    return {
      id: 'st_drag' + String(i + 1).padStart(2, '0') + 'ab',
      col: i,
      row: 0,
      exercise: { source: 'manual', name: name }
    };
  });
}

function circuitRow() {
  var list = stations();
  return {
    id: GRID,
    name: 'Drag class',
    data: {
      stations: list,
      order: list.map(function (s) { return s.id; }),
      clock: { workSec: 45, moveSec: 15, rounds: 3 }
    }
  };
}

async function stubTrainer(page) {
  await page.evaluateOnNewDocument(function (ids, grid) {
    window.__ptr = { move: 0, up: 0, cancel: 0 };
    var add = Document.prototype.addEventListener;
    var remove = Document.prototype.removeEventListener;
    Document.prototype.addEventListener = function (type, fn, opt) {
      if (this === document) {
        if (type === 'pointermove') window.__ptr.move += 1;
        if (type === 'pointerup') window.__ptr.up += 1;
        if (type === 'pointercancel') window.__ptr.cancel += 1;
      }
      return add.call(this, type, fn, opt);
    };
    Document.prototype.removeEventListener = function (type, fn, opt) {
      if (this === document) {
        if (type === 'pointermove') window.__ptr.move -= 1;
        if (type === 'pointerup') window.__ptr.up -= 1;
        if (type === 'pointercancel') window.__ptr.cancel -= 1;
      }
      return remove.call(this, type, fn, opt);
    };
    var current;
    function patch(api) {
      if (!api || api.__dragLeaveStub) return api;
      api.__dragLeaveStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: ids.trainer, email: 'coach@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: ids.trainer,
          email: 'coach@example.com',
          membership: 'master_trainer',
          intended_plan: 'master_trainer',
          display_name: 'Coach Lee'
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () {
        return Promise.resolve({ role: 'trainer', clients: [{ id: ids.ada, name: 'Ada Client' }] });
      };
      api.circuits = function () { return Promise.resolve([grid]); };
      api.shareSetting = function () { return Promise.resolve({ on: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.circuitSaveRun = function () { return Promise.resolve({ ok: true }); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (value) { current = patch(value); }
    });
  }, { trainer: TRAINER, ada: ADA }, circuitRow());
}

async function blockLive(page) {
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    if (/supabase\.co|stripe\.com|resend\.com/i.test(req.url())) return req.abort('blockedbyclient');
    req.continue();
  });
}

async function dragToward(page, fromSel, toSel) {
  var box = await page.evaluate(function (fromSel, toSel) {
    var from = document.querySelector(fromSel);
    var to = document.querySelector(toSel);
    if (!from || !to) return null;
    var a = from.getBoundingClientRect();
    var b = to.getBoundingClientRect();
    return {
      x1: a.left + a.width / 2,
      y1: a.top + a.height / 2,
      x2: b.left + b.width / 2,
      y2: b.top + b.height / 2
    };
  }, fromSel, toSel);
  assert.ok(box, 'drag targets missing');
  await page.mouse.move(box.x1, box.y1);
  await page.mouse.down();
  await page.mouse.move(box.x2, box.y2, { steps: 10 });
  return box;
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--host-resolver-rules=MAP *.supabase.co ~NOTFOUND']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await blockLive(page);
  await stubTrainer(page);
  await page.goto(URL + '#/circuits/' + GRID + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-clients [aria-label="Ada Client"]');
  await page.waitForSelector('#circuit-board [data-station="st_drag01ab"]');

  const before = await page.evaluate(function () { return Object.assign({}, window.__ptr); });
  await dragToward(page, '#circuit-clients [aria-label="Ada Client"]', '#circuit-board [data-station="st_drag01ab"]');
  await page.waitForSelector('.wb-ghost.wb-face-ghost');
  const during = await page.evaluate(function () {
    return {
      ptr: Object.assign({}, window.__ptr),
      ghost: !!document.querySelector('.wb-ghost.wb-face-ghost'),
      faceDrag: document.body.classList.contains('is-face-drag')
    };
  });
  assert.strictEqual(during.ghost, true);
  assert.strictEqual(during.faceDrag, true);
  assert.ok(during.ptr.move > before.move, 'drag starts a document pointermove listener');
  assert.ok(during.ptr.up > before.up, 'drag starts a document pointerup listener');
  assert.ok(during.ptr.cancel > before.cancel, 'drag starts a document pointercancel listener');

  await page.evaluate(function () { location.hash = '#/circuits'; });
  await page.waitForSelector('#circuit-new');
  await page.mouse.move(40, 200);
  const afterLeave = await page.evaluate(function () {
    return {
      ptr: Object.assign({}, window.__ptr),
      ghost: !!document.querySelector('.wb-ghost.wb-face-ghost'),
      faceDrag: document.body.classList.contains('is-face-drag'),
      live: !!document.getElementById('circuit-live'),
      dim: !!document.querySelector('.is-dim')
    };
  });
  assert.strictEqual(afterLeave.live, false);
  assert.strictEqual(afterLeave.ghost, false, 'ghost is removed after leaving mid-drag');
  assert.strictEqual(afterLeave.faceDrag, false, 'face-drag class is cleared after leaving mid-drag');
  assert.strictEqual(afterLeave.dim, false);
  assert.strictEqual(afterLeave.ptr.move, before.move, 'pointermove listener is cleared after leaving mid-drag');
  assert.strictEqual(afterLeave.ptr.up, before.up, 'pointerup listener is cleared after leaving mid-drag');
  assert.strictEqual(afterLeave.ptr.cancel, before.cancel, 'pointercancel listener is cleared after leaving mid-drag');
  await page.mouse.up();

  await page.goto(URL + '#/circuits/' + GRID + '/run', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#circuit-clients [aria-label="Ada Client"]');
  await dragToward(page, '#circuit-clients [aria-label="Ada Client"]', '#circuit-board [data-station="st_drag01ab"]');
  await page.mouse.up();
  await page.waitForSelector('#circuit-board [data-station="st_drag01ab"] [aria-label="Ada Client"]');
  assert.strictEqual(await page.evaluate(function () { return !!document.querySelector('.wb-ghost.wb-face-ghost'); }), false);
  assert.strictEqual(await page.evaluate(function () { return document.body.classList.contains('is-face-drag'); }), false);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT DRAG LEAVE OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
