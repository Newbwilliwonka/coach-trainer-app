// A missing times column is reported, not retried without the times.
// No live database.
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';

(async () => {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const live = [];
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (!/^https?:\/\/(127\.0\.0\.1|localhost)([/:?]|$)/i.test(url) && url.indexOf('data:') !== 0 && url.indexOf('blob:') !== 0) {
      live.push(url);
      console.error('blocked live request ' + url);
      return req.abort('blockedbyclient');
    }
    req.continue();
  });
  await page.evaluateOnNewDocument(function () {
    var current;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (value) {
        current = value;
        if (!value) return;
        value.betaPricing = function () { return Promise.resolve(true); };
      }
    });
  });
  await page.goto(URL.replace(/\/?$/, '/') + '#/signin');
  await page.waitForFunction(function () { return window.WBAuth && window.WBAuth.saveProgramEntry; });
  const result = await page.evaluate(function () {
    var calls = [];
    function fail(message) { return { error: { message: message } }; }
    window.__wbTestDb = {
      from: function () {
        return {
          upsert: function (row) {
            calls.push(row);
            if (row.starts_at) return Promise.resolve(fail("Could not find the 'starts_at' column of 'program_entries' in the schema cache"));
            if (row.invitees) return Promise.resolve(fail("Could not find the 'invitees' column of 'program_entries' in the schema cache"));
            return Promise.resolve({ data: null, error: null });
          }
        };
      }
    };
    return window.WBAuth.saveProgramEntry({
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      id: 'pg-times',
      workoutId: 'push',
      workoutName: 'Push',
      date: '2026-11-25',
      start: '09:00',
      end: '10:00',
      presence: 'solo',
      invites: []
    }).then(function () {
      return { ok: true, calls: calls.length, timed: calls[0] && !!calls[0].starts_at };
    }, function (err) {
      return {
        ok: false,
        message: err && err.message,
        timesLocal: !!(err && err.timesLocal),
        calls: calls.length,
        timed: calls[0] && !!calls[0].starts_at
      };
    });
  });
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.timesLocal, false);
  assert.strictEqual(result.message, 'Couldn\'t save to the server. Check your connection and try again.');
  assert.strictEqual(result.calls, 1, 'missing times column is not retried');
  assert.strictEqual(result.timed, true);
  assert.deepStrictEqual(live.filter(function (url) { return /supabase\.co/i.test(url); }), []);
  await browser.close();
  console.log('ENTRY SAVE OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
