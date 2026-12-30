// Run and View page: pinned row, list format, +N names, guest calendar view.
// node tests/circuit-run-ui.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ID = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';

function stations() {
  return ['Squat', 'Lunge', 'Row'].map(function (name, i) {
    return {
      id: 'st_run' + String(i + 1).padStart(2, '0') + 'ab',
      col: i,
      row: 0,
      exercise: { source: 'manual', name: name }
    };
  });
}

(async function () {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) {
    var n = (page.__manual = (page.__manual || 0) + 1);
    dialog.accept('Guest ' + n);
  });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const body = {
    stations: stations(),
    order: stations().map(function (s) { return s.id; }),
    clock: { workSec: 45, moveSec: 15, rounds: 3 },
    format: 'list'
  };
  await page.evaluateOnNewDocument(function (circuit, clientId) {
    var current;
    function patch(api) {
      if (!api || api.__runStub) return api;
      api.__runStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        return Promise.resolve({ user: { id: clientId, email: 'maya@example.com' } });
      };
      api.profile = function () {
        return Promise.resolve({
          id: clientId,
          email: 'maya@example.com',
          membership: 'enthusiast',
          intended_plan: 'enthusiast',
          access_approved: true,
          display_name: 'Maya Shah'
        });
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.roster = function () { return Promise.resolve({ role: 'client', clients: [] }); };
      api.circuits = function () { return Promise.resolve([]); };
      api.shareSetting = function () { return Promise.resolve({ on: false }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.circuitGuestView = function (id, placement) {
        window.__guestView = { id: id, placement: placement };
        if (placement !== 'pg-sat') return Promise.resolve([]);
        return Promise.resolve([{
          placement_id: 'pg-sat',
          circuit_id: circuit.id,
          circuit_name: 'Saturday class',
          trainer_name: 'Coach Lee',
          circuit_data: circuit.data
        }]);
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, { id: ID, data: body }, CLIENT);

  await page.goto(URL + '#/circuits/guest/view?placement=pg-missing&from=calendar', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () {
    return document.getElementById('app') && document.getElementById('app').innerText.indexOf('That circuit is not available.') !== -1;
  });
  assert.strictEqual(await page.$('#level-note'), null);
  await page.click('#circuit-back-miss');
  await page.waitForFunction(function () { return location.hash.indexOf('#/programs') === 0; });

  await page.evaluate(function () { location.hash = '#/circuits/guest/view?placement=pg-sat&from=calendar'; });
  await page.waitForSelector('#circuit-run-list');
  const guest = await page.evaluate(function () {
    var top = getComputedStyle(document.querySelector('.circuit-top'));
    return {
      title: document.getElementById('title').textContent,
      you: !!document.getElementById('circuit-clients'),
      start: !!document.querySelector('[data-act=start]'),
      hint: !!document.getElementById('circuit-hint'),
      rows: document.querySelectorAll('.circuit-run-row .circuit-name').length,
      faces: document.querySelectorAll('.circuit-facebox').length,
      sticky: top.position,
      top: top.top,
      pause: document.querySelector('[data-act=pause]').disabled,
      skip: document.querySelector('[data-act=skip]').disabled,
      tag: !!document.getElementById('pv-not-tracked'),
      called: window.__guestView
    };
  });
  assert.strictEqual(guest.title, 'Saturday class');
  assert.strictEqual(guest.you, false);
  assert.strictEqual(guest.start, false);
  assert.strictEqual(guest.hint, false);
  assert.strictEqual(guest.rows, 3);
  assert.strictEqual(guest.faces, 0);
  assert.strictEqual(guest.sticky, 'sticky');
  assert.strictEqual(guest.top, '52px');
  assert.strictEqual(guest.pause, true);
  assert.strictEqual(guest.skip, true);
  assert.strictEqual(guest.tag, false);
  assert.strictEqual(guest.called.placement, 'pg-sat');
  assert.strictEqual(guest.called.id, CLIENT);

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('CIRCUIT RUN UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
