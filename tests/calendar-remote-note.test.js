// Calendar save notes hide raw database text and keep a P0001 message.
// Fake sign-in, no live database. node tests/calendar-remote-note.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '11111111-1111-4111-8111-111111111111';

async function saveNote(fail) {
  const browser = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (!/^https?:\/\/(127\.0\.0\.1|localhost)([/:?]|$)/i.test(url) && url.indexOf('data:') !== 0 && url.indexOf('blob:') !== 0) {
      return req.abort('blockedbyclient');
    }
    req.continue();
  });
  await page.evaluateOnNewDocument(function (user, fail) {
    localStorage.setItem('wb.data.v1', JSON.stringify({
      version: 4,
      workouts: [{ id: 'push', name: 'Push Day', items: [], updatedAt: 1 }],
      sessions: [],
      programs: []
    }));
    var profile = {
      id: user, email: 'member@example.com', membership: 'trainer', intended_plan: 'trainer',
      display_name: 'Coach Kim', listed: true, service_type: 'online', banned_at: null,
      full_access: true, profileReady: true
    };
    function result(data, error) { return Promise.resolve({ data: data, error: error || null }); }
    function builder(table) {
      var state = { op: 'select' };
      var chain = {
        select: function () { return chain; },
        upsert: function () { state.op = 'upsert'; return chain; },
        eq: function () { return chain; }, in: function () { return chain; }, order: function () { return chain; },
        limit: function () { return chain; }, gt: function () { return chain; }, not: function () { return chain; },
        maybeSingle: function () { return run(true); }, single: function () { return run(true); },
        then: function (ok, bad) { return run(false).then(ok, bad); }
      };
      function run(one) {
        if (table === 'program_entries' && state.op === 'upsert') return result(null, fail);
        if (table === 'program_entries') return result([], null);
        if (table === 'profiles') return result(profile, null);
        return result(one ? null : [], null);
      }
      return chain;
    }
    window.__wbTestDb = {
      auth: { getSession: function () { return Promise.resolve({ data: { session: { user: { id: user, email: profile.email } } }, error: null }); } },
      from: builder,
      rpc: function (name) {
        if (name === 'account_access') return Promise.resolve({ data: { full_access: true, can_join_free_client: false }, error: null });
        return Promise.resolve({ data: [], error: null });
      }
    };
  }, USER, fail);
  await page.goto(URL.replace(/\/?$/, '/') + '#/programs', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-day="2027-01-01"]');
  await page.click('[data-day="2027-01-01"]');
  await page.waitForSelector('[data-sheet="add-day"]');
  await page.click('[data-sheet="add-day"]');
  await page.waitForSelector('[data-pick="push"]');
  await page.click('[data-pick="push"]');
  await page.click('input[name="pv-presence"][value="solo"]');
  await page.evaluate(function () {
    document.getElementById('pv-start-h').value = '09';
    document.getElementById('pv-start-m').value = '00';
    document.getElementById('pv-end-h').value = '10';
    document.getElementById('pv-end-m').value = '00';
  });
  await page.click('[data-sheet="save"]');
  await page.waitForFunction(function () {
    var note = document.getElementById('pv-remote');
    return note && note.textContent;
  });
  const note = await page.evaluate(function () { return document.getElementById('pv-remote').textContent; });
  await browser.close();
  return note;
}

(async function () {
  const raw = await saveNote({
    code: '23505',
    message: 'duplicate key value violates unique constraint "program_entries_owner_id_local_id_key"'
  });
  assert.strictEqual(raw, 'Couldn\'t save to the server. Check your connection and try again.');
  assert.ok(raw.indexOf('duplicate key') === -1);

  const known = await saveNote({ code: 'P0001', message: 'Invite only linked clients.' });
  assert.strictEqual(known, 'Invite only linked clients.');
  console.log('calendar remote note ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
