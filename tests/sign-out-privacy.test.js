// Sign-out uploads this account, then wipes the phone. A failed upload stays signed in.
// The next account must not see the previous account's workouts, sessions, or calendar.
// node tests/sign-out-privacy.test.js [url]
const assert = require('assert');
const pp = require('puppeteer-core');
const M = require('../model.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function exercise() {
  return {
    id: 'ex_1',
    name: 'Press',
    sets: 3,
    weight: { unit: 'lb', value: 95 },
    mode: 'reps',
    modeConfig: { repsType: 'number', count: 8, restSec: 0 },
    notes: '',
    groupId: null,
    media: null
  };
}

(async () => {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(function (a, b, storageKey, workout, session, program) {
    var who = 'A';
    try { who = sessionStorage.getItem('wb.testWho') || new URLSearchParams(location.search).get('who') || 'A'; } catch (e) {}
    var id = who === 'B' ? b : a;
    var boots = Number(sessionStorage.getItem('wb.boots') || '0') + 1;
    try { sessionStorage.setItem('wb.boots', String(boots)); } catch (e) {}
    if (who === 'A' && !sessionStorage.getItem('wb.seededA')) {
      try { sessionStorage.setItem('wb.seededA', '1'); } catch (e) {}
      var body = { version: 4, workouts: [workout], sessions: [session], programs: [program] };
      localStorage.setItem(storageKey, JSON.stringify(body));
      localStorage.setItem('wb.libraryOwner.v1', a);
      localStorage.setItem('wb.ownSessions.v1', JSON.stringify([session]));
      localStorage.setItem('wb.device-note', 'alpha-flag');
    }
    var signedOut = false;
    var current;
    function patch(api) {
      if (!api || api.__signOutStub) return api;
      api.__signOutStub = true;
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () {
        try { if (sessionStorage.getItem('wb.testSignedOut') === '1' && who !== 'B') return Promise.resolve(null); } catch (e) {}
        if (signedOut) return Promise.resolve(null);
        return Promise.resolve({ user: { id: id, email: who === 'B' ? 'b@example.com' : 'a@example.com' } });
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () {
        return Promise.resolve({
          id: id,
          email: who === 'B' ? 'b@example.com' : 'a@example.com',
          membership: 'enthusiast',
          intended_plan: 'enthusiast',
          access_approved: true,
          display_name: who === 'B' ? 'Bea' : 'Ada'
        });
      };
      api.signOut = function () {
        window.__signedOut = (window.__signedOut || 0) + 1;
        signedOut = true;
        try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
        return Promise.resolve();
      };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true }); };
      api.programEntries = function () { return Promise.resolve([]); };
      api.programEntriesFor = function () { return Promise.resolve([]); };
      api.calendarSessions = function () { return Promise.resolve([]); };
      api.circuits = function () { return Promise.resolve([]); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.accountPull = function () {
        if (who === 'B') {
          return Promise.resolve([{
            localId: 'wo_beta',
            name: 'Beta workout',
            items: [{ name: 'Row', sets: 1 }],
            revisedAt: 9,
            deleted: false,
            createdAt: 8
          }]);
        }
        return Promise.resolve([]);
      };
      function upload(name, payload) {
        window.__uploads = window.__uploads || [];
        window.__uploads.push(name);
        if (window.__upload === 'fail') return Promise.reject(new Error('Failed to fetch'));
        if (name === 'program') {
          var saved = [];
          try { saved = JSON.parse(sessionStorage.getItem('wb.testPrograms') || '[]'); } catch (e) {}
          saved.push(payload && payload.workoutName);
          try { sessionStorage.setItem('wb.testPrograms', JSON.stringify(saved)); } catch (e2) {}
          window.__programs = saved;
        }
        return Promise.resolve(name === 'import' || name === 'push'
          ? { localId: payload && (payload.localId || payload.id), revisedAt: 3, deleted: false, name: payload && payload.name, items: payload && payload.items }
          : true);
      }
      api.accountImport = function (change) { return upload('import', change); };
      api.accountPush = function (change) { return upload('push', change); };
      api.saveProgramEntry = function (entry) { return upload('program', entry); };
      api.deleteProgramEntry = function () { return upload('program-delete', null); };
      api.pushOwn = function () { return upload('share', null); };
      api.saveWorkoutCopy = function () { return upload('copy', null); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, A, B, M.STORAGE_KEY, {
    id: 'wo_alpha',
    name: 'Alpha workout',
    items: [exercise()],
    createdAt: 1000,
    updatedAt: 1000
  }, {
    id: 'se_alpha',
    workoutId: 'wo_alpha',
    workoutName: 'Alpha tracked',
    ownWork: true,
    programId: 'pg_alpha',
    startedAt: 1000,
    endedAt: 2000,
    results: [{ id: 'r1' }]
  }, {
    id: 'pg_alpha',
    ownerId: A,
    workoutId: 'wo_alpha',
    workoutName: 'Alpha calendar',
    date: '2026-11-29',
    presence: 'solo',
    items: [],
    pending: true,
    updatedAt: 1000
  });

  async function wbKeys() {
    return page.evaluate(function () {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('wb.') === 0) keys.push(key);
      }
      return keys.sort();
    });
  }
  async function signOut() {
    await page.evaluate(function () { location.hash = '#/account'; });
    await page.waitForSelector('#account-me');
    await page.click('#account-me');
    await page.waitForSelector('#menu-signout');
    await page.click('#menu-signout');
  }

  await page.goto(URL + '?who=A#/workouts');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await page.evaluate(function () { window.__upload = 'fail'; });

  await page.setOfflineMode(true);
  await signOut();
  await page.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    return err && err.textContent.indexOf("Couldn't save your data") !== -1;
  });
  assert.strictEqual(await page.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await wbKeys()).indexOf('wb.device-note') !== -1);
  assert.ok((await page.evaluate(function () { return localStorage.getItem('wb.data.v1'); })).indexOf('Alpha workout') !== -1);
  assert.ok((await page.evaluate(function () { return localStorage.getItem('wb.data.v1'); })).indexOf('Alpha tracked') !== -1);
  assert.ok((await page.evaluate(function () { return localStorage.getItem('wb.data.v1'); })).indexOf('Alpha calendar') !== -1);

  await page.setOfflineMode(false);
  await signOut();
  await page.waitForFunction(function () {
    return document.getElementById('signout-save-err') && (window.__signedOut || 0) === 0;
  });
  assert.ok((await wbKeys()).indexOf('wb.data.v1') !== -1, 'a failed upload keeps the saved data');

  await page.evaluate(function () { window.__upload = 'ok'; });
  await signOut();
  await page.waitForFunction(function () { return location.hash === '#/signin'; });
  const wiped = await page.evaluate(function () {
    var blob = '';
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i) || '';
      if (key.indexOf('wb.') === 0) blob += localStorage.getItem(key) || '';
    }
    return blob;
  });
  assert.ok(wiped.indexOf('Alpha workout') === -1, wiped);
  assert.ok(wiped.indexOf('Alpha calendar') === -1, wiped);
  assert.ok(wiped.indexOf('alpha-flag') === -1, wiped);
  const savedPrograms = await page.evaluate(function () {
    try { return JSON.parse(sessionStorage.getItem('wb.testPrograms') || '[]'); } catch (e) { return []; }
  });
  assert.ok(savedPrograms.indexOf('Alpha calendar') !== -1, 'the calendar row is uploaded before sign-out');

  await page.evaluate(function () {
    sessionStorage.setItem('wb.testWho', 'B');
    sessionStorage.removeItem('wb.testSignedOut');
    location.replace(location.pathname + '?who=B#/workouts');
  });
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Beta workout') !== -1; });
  const after = await page.evaluate(function () {
    return {
      text: document.body.innerText,
      stored: localStorage.getItem('wb.data.v1') || ''
    };
  });
  assert.ok(after.text.indexOf('Alpha workout') === -1, after.text);
  assert.ok(after.text.indexOf('Alpha tracked') === -1, after.text);
  assert.ok(after.text.indexOf('Alpha calendar') === -1, after.text);
  assert.ok(after.stored.indexOf('Alpha workout') === -1, after.stored);
  assert.ok(after.stored.indexOf('Alpha tracked') === -1, after.stored);
  assert.ok(after.stored.indexOf('Alpha calendar') === -1, after.stored);
  await page.evaluate(function () { location.hash = '#/programs'; });
  await page.waitForSelector('#pv-root, #pv-schedule-hint, .pv-day');
  const calendar = await page.evaluate(function () { return document.body.innerText; });
  assert.ok(calendar.indexOf('Alpha workout') === -1, calendar);
  assert.ok(calendar.indexOf('Alpha tracked') === -1, calendar);
  assert.ok(calendar.indexOf('Alpha calendar') === -1, calendar);

  async function openCase(name) {
    var extra = await browser.newPage();
    extra.on('pageerror', function (err) { errors.push(name + ' ' + String(err)); });
    await extra.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    return extra;
  }
  function install(extra, mode) {
    return extra.evaluateOnNewDocument(function (a, b, storageKey, workout, mode) {
      var id = a;
      if (!sessionStorage.getItem('wb.caseSeeded')) {
        sessionStorage.setItem('wb.caseSeeded', '1');
        if (mode === 'signout-hang' || mode === 'signout-fail') localStorage.setItem('sb-test-auth-token', '1');
        if (mode !== 'nosession') localStorage.setItem('wb.libraryOwner.v1', a);
        var body = { version: 4, workouts: [workout], sessions: [], programs: [] };
        localStorage.setItem(storageKey, JSON.stringify(body));
        localStorage.setItem('wb.device-note', 'keep');
        if (mode === 'share' || mode === 'refresh' || mode === 'free' || mode === 'hung' || mode === 'error' || mode === 'enable') {
          localStorage.setItem('wb.ownSessions.v1', JSON.stringify([{
            id: 'se_alpha', workoutId: 'wo_alpha', workoutName: 'Alpha tracked', ownWork: true,
            startedAt: 1000, endedAt: 2000, results: [{ id: 'r1' }]
          }]));
        }
      }
      var current;
      function patch(api) {
        if (!api || api.__caseStub) return api;
        api.__caseStub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () {
          try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
          if ((mode === 'signout-hang' || mode === 'signout-fail') && !localStorage.getItem('sb-test-auth-token')) return Promise.resolve(null);
          if (mode === 'refresh' && window.__expire) return Promise.reject(new Error('JWT expired'));
          return Promise.resolve({ user: { id: id, email: 'a@example.com' } });
        };
        api.freshSession = function () {
          window.__refreshed = (window.__refreshed || 0) + 1;
          try { sessionStorage.setItem('wb.testRefreshed', String(window.__refreshed)); } catch (e) {}
          try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e2) {}
          if ((mode === 'signout-hang' || mode === 'signout-fail') && !localStorage.getItem('sb-test-auth-token')) return Promise.resolve(null);
          if (mode === 'upload-hang' && window.__blockUpload) {
            window.__uploadHung = true;
            return new Promise(function () {});
          }
          if (mode === 'nosession') return Promise.resolve(null);
          if (mode === 'switch') return Promise.resolve({ user: { id: b, email: 'b@example.com' } });
          return Promise.resolve({ user: { id: id, email: 'a@example.com' } });
        };
        api.profile = function () {
          var free = mode === 'free';
          return Promise.resolve({
            id: id, email: 'a@example.com',
            membership: free ? 'free_client' : 'enthusiast',
            intended_plan: free ? null : 'enthusiast',
            access_approved: true, display_name: 'Ada'
          });
        };
        api.signOut = function () {
          window.__signOutStarted = (window.__signOutStarted || 0) + 1;
          try { sessionStorage.setItem('wb.signOutStarted', String(window.__signOutStarted)); } catch (e0) {}
          if (mode === 'signout-hang') return new Promise(function () {});
          if (mode === 'signout-fail') return Promise.reject(new Error('sign out failed'));
          window.__signedOut = (window.__signedOut || 0) + 1;
          try {
            sessionStorage.setItem('wb.testSignedOut', '1');
            sessionStorage.setItem('wb.testShare', window.__sharePushed ? '1' : '0');
            sessionStorage.setItem('wb.testRefreshed', String(window.__refreshed || 0));
          } catch (e) {}
          return Promise.resolve();
        };
        api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
        api.myConnection = function () {
          if (mode === 'enable') return Promise.resolve({ trainerId: '11111111-1111-4111-8111-111111111111', trainerName: 'Coach' });
          return Promise.resolve(null);
        };
        api.setShare = function () {
          if (mode !== 'enable') return Promise.resolve({ on: false, enthusiast: true });
          return new Promise(function (resolve) {
            window.__releaseSetShare = function () { resolve({ on: true, enthusiast: true }); };
          });
        };
        api.programEntries = function () { return Promise.resolve([]); };
        api.programEntriesFor = function () { return Promise.resolve([]); };
        api.calendarSessions = function () { return Promise.resolve([]); };
        api.circuits = function () { return Promise.resolve([]); };
        api.shareSetting = function () {
          window.__shareCalls = (window.__shareCalls || 0) + 1;
          if (mode === 'hung' && window.__shareCalls === 1) return new Promise(function () {});
          if (mode === 'error') return Promise.resolve({});
          if (mode === 'share') {
            return new Promise(function (resolve) {
              window.__releaseShare = function () {
                resolve({ on: true, enthusiast: true });
              };
            });
          }
          if (mode === 'free') return Promise.resolve({ on: false, enthusiast: false });
          return Promise.resolve({ on: false, enthusiast: true });
        };
        api.pushOwn = function () {
          window.__sharePushed = true;
          try { sessionStorage.setItem('wb.testShare', '1'); } catch (e) {}
          return Promise.resolve(true);
        };
        api.accountPull = function () {
          if (mode !== 'inflight' && mode !== 'sync-hang') return Promise.resolve([]);
          window.__pullWaiting = true;
          return new Promise(function (resolve) {
            window.__releasePull = function () {
              resolve([{
                localId: 'wo_late', name: 'Late workout', items: [{ name: 'Row', sets: 1 }],
                revisedAt: 9, deleted: false, createdAt: 8
              }]);
            };
          });
        };
        api.accountImport = function (change) {
          window.__imports = (window.__imports || 0) + 1;
          return Promise.resolve({ localId: change && change.localId, revisedAt: 3, deleted: false });
        };
        api.accountPush = function (change) {
          window.__pushed = (window.__pushed || 0) + 1;
          return Promise.resolve({ localId: change && change.localId, revisedAt: 4, deleted: false, name: change && change.name, items: change && change.items });
        };
        api.saveProgramEntry = function () { return Promise.resolve(true); };
        api.deleteProgramEntry = function () { return Promise.resolve(true); };
        return api;
      }
      Object.defineProperty(window, 'WBAuth', {
        configurable: true, enumerable: true,
        get: function () { return current; },
        set: function (v) { current = patch(v); }
      });
    }, A, B, M.STORAGE_KEY, {
      id: 'wo_alpha', name: 'Alpha workout', items: [exercise()], createdAt: 1000, updatedAt: 1000
    }, mode);
  }
  async function leftover(extra) {
    return extra.evaluate(function () {
      var blob = '';
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('wb.') === 0) blob += localStorage.getItem(key) || '';
      }
      return blob;
    });
  }
  async function clickOut(extra) {
    await extra.evaluate(function () { location.hash = '#/account'; });
    await extra.waitForSelector('#account-me');
    await extra.click('#account-me');
    await extra.waitForSelector('#menu-signout');
    await extra.click('#menu-signout');
  }

  var inflight = await openCase('inflight');
  await install(inflight, 'inflight');
  await inflight.goto(URL + '?case=inflight#/workouts');
  await inflight.waitForFunction(function () { return window.__pullWaiting === true; });
  await clickOut(inflight);
  await new Promise(function (r) { setTimeout(r, 300); });
  assert.strictEqual(await inflight.evaluate(function () { return window.__signedOut || 0; }), 0);
  await inflight.evaluate(function () { window.__releasePull(); });
  await inflight.waitForFunction(function () { return location.hash === '#/signin'; });
  await new Promise(function (r) { setTimeout(r, 200); });
  var inflightLeft = await leftover(inflight);
  assert.ok(inflightLeft.indexOf('Late workout') === -1, inflightLeft);
  assert.ok(inflightLeft.indexOf('Alpha workout') === -1, inflightLeft);
  assert.ok(inflightLeft.indexOf('keep') === -1, inflightLeft);

  var missing = await openCase('nosession');
  await install(missing, 'nosession');
  await missing.goto(URL + '?case=nosession#/workouts');
  await missing.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await clickOut(missing);
  await missing.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    return err && err.textContent.indexOf("Couldn't save your data") !== -1;
  });
  assert.strictEqual(await missing.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await leftover(missing)).indexOf('keep') !== -1);
  assert.ok((await missing.evaluate(function () { return localStorage.getItem('wb.data.v1') || ''; })).indexOf('Alpha workout') !== -1);

  var mismatch = await openCase('mismatch');
  await install(mismatch, 'mismatch');
  await mismatch.goto(URL + '?case=mismatch#/workouts');
  await mismatch.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await mismatch.evaluate(function () { location.hash = '#/account'; });
  await mismatch.waitForSelector('#account-card');
  await mismatch.evaluate(function (owner) {
    localStorage.setItem('wb.libraryOwner.v1', owner);
    document.getElementById('account-signout').click();
  }, B);
  await mismatch.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    return err && err.textContent.indexOf("Couldn't save your data") !== -1;
  });
  assert.strictEqual(await mismatch.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await mismatch.evaluate(function () { return localStorage.getItem('wb.data.v1') || ''; })).indexOf('Alpha workout') !== -1);

  var share = await openCase('share');
  await install(share, 'share');
  await share.goto(URL + '?case=share#/workouts');
  await share.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await clickOut(share);
  await new Promise(function (r) { setTimeout(r, 200); });
  assert.strictEqual(await share.evaluate(function () { return window.__signedOut || 0; }), 0);
  await share.evaluate(function () { window.__releaseShare(); });
  await share.waitForFunction(function () {
    return location.hash === '#/signin' && sessionStorage.getItem('wb.testShare') === '1';
  });
  assert.ok((await leftover(share)).indexOf('Alpha workout') === -1);

  var refresh = await openCase('refresh');
  await install(refresh, 'refresh');
  await refresh.goto(URL + '?case=refresh#/workouts');
  await refresh.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await refresh.evaluate(function () { location.hash = '#/account'; });
  await refresh.waitForSelector('#account-card');
  await refresh.evaluate(function () {
    window.__expire = true;
    document.getElementById('account-signout').click();
  });
  await refresh.waitForFunction(function () {
    return location.hash === '#/signin' && Number(sessionStorage.getItem('wb.testRefreshed') || '0') > 0;
  });
  assert.ok((await leftover(refresh)).indexOf('Alpha workout') === -1);

  var free = await openCase('free');
  await install(free, 'free');
  await free.goto(URL + '?case=free#/workouts');
  await free.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await clickOut(free);
  await free.waitForFunction(function () { return location.hash === '#/signin'; });
  assert.notStrictEqual(await free.evaluate(function () { return sessionStorage.getItem('wb.testShare'); }), '1');
  assert.ok((await leftover(free)).indexOf('Alpha workout') === -1);

  var badShare = await openCase('error');
  await install(badShare, 'error');
  await badShare.goto(URL + '?case=error#/workouts');
  await badShare.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await clickOut(badShare);
  await badShare.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    return err && err.textContent.indexOf("Couldn't save your data") !== -1;
  });
  assert.strictEqual(await badShare.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await badShare.evaluate(function () { return localStorage.getItem('wb.ownSessions.v1') || ''; })).indexOf('Alpha tracked') !== -1);
  assert.ok((await leftover(badShare)).indexOf('Alpha workout') !== -1);

  var hung = await openCase('hung');
  await install(hung, 'hung');
  await hung.goto(URL + '?case=hung#/workouts');
  await hung.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await clickOut(hung);
  await hung.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    return err && err.textContent.indexOf("Couldn't save your data") !== -1;
  }, { timeout: 12000 });
  assert.strictEqual(await hung.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await hung.evaluate(function () { return localStorage.getItem('wb.data.v1') || ''; })).indexOf('Alpha workout') !== -1);
  await clickOut(hung);
  await hung.waitForFunction(function () { return location.hash === '#/signin'; }, { timeout: 12000 });
  assert.ok((await leftover(hung)).indexOf('Alpha workout') === -1);

  var enable = await openCase('enable');
  await install(enable, 'enable');
  await enable.goto(URL + '?case=enable#/workouts');
  await enable.waitForFunction(function () { return document.body.innerText.indexOf('Alpha workout') !== -1; });
  await enable.evaluate(function () { location.hash = '#/account'; });
  await enable.waitForFunction(function () {
    var sw = document.getElementById('share-account');
    return sw && !sw.disabled && sw.getAttribute('aria-checked') === 'false';
  });
  await enable.click('#share-account');
  await enable.waitForFunction(function () {
    var sw = document.getElementById('share-account');
    return sw && sw.disabled;
  });
  await enable.click('#account-me');
  await enable.waitForSelector('#menu-signout');
  await enable.click('#menu-signout');
  await enable.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    var blocked = err && (err.textContent.indexOf("Couldn't save your data") !== -1 || err.textContent.indexOf('Try again in a moment') !== -1);
    var done = location.hash === '#/signin' && sessionStorage.getItem('wb.testShare') === '1';
    return blocked || done;
  }, { timeout: 12000 });
  if (await enable.evaluate(function () { return location.hash === '#/signin'; })) {
    assert.strictEqual(await enable.evaluate(function () { return sessionStorage.getItem('wb.testShare'); }), '1');
    assert.ok((await leftover(enable)).indexOf('Alpha tracked') === -1);
    assert.ok((await leftover(enable)).indexOf('Alpha workout') === -1);
  } else {
    assert.strictEqual(await enable.evaluate(function () { return window.__signedOut || 0; }), 0);
    assert.ok((await enable.evaluate(function () { return localStorage.getItem('wb.ownSessions.v1') || ''; })).indexOf('Alpha tracked') !== -1);
    assert.ok((await leftover(enable)).indexOf('Alpha workout') !== -1);
    await enable.evaluate(function () { window.__releaseSetShare(); });
    await enable.waitForFunction(function () {
      var sw = document.getElementById('share-account');
      return sw && !sw.disabled && sw.getAttribute('aria-checked') === 'true';
    });
    await enable.click('#account-me');
  await enable.waitForSelector('#menu-signout');
  await enable.click('#menu-signout');
    await enable.waitForFunction(function () {
      return location.hash === '#/signin' && sessionStorage.getItem('wb.testShare') === '1';
    });
    assert.ok((await leftover(enable)).indexOf('Alpha tracked') === -1);
    assert.ok((await leftover(enable)).indexOf('Alpha workout') === -1);
  }

  // Trainer copies already on this device must not be uploaded just because
  // sign-out runs before the background pull fills copyStamp. A real edit still is.
  const COPY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  async function installCopy(extra, mode) {
    await extra.evaluateOnNewDocument(function (userId, storageKey, workout, mode) {
      if (!sessionStorage.getItem('wb.caseSeeded')) {
        sessionStorage.setItem('wb.caseSeeded', '1');
        localStorage.setItem('wb.libraryOwner.v1', userId);
        localStorage.setItem(storageKey, JSON.stringify({ version: 4, workouts: [workout], sessions: [], programs: [] }));
      }
      var current;
      function patch(api) {
        if (!api || api.__copyStub) return api;
        api.__copyStub = true;
        api.TURNSTILE_SITE_KEY = '';
        api.session = function () {
          try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
          return Promise.resolve({ user: { id: userId, email: 'a@example.com' } });
        };
        api.freshSession = function () { return api.session(); };
        api.profile = function () {
          var free = mode === 'free';
          return Promise.resolve({
            id: userId,
            email: 'a@example.com',
            membership: free ? 'free_client' : 'enthusiast',
            intended_plan: free ? null : 'enthusiast',
            access_approved: true,
            display_name: 'Ada'
          });
        };
        api.signOut = function () {
          window.__signedOut = (window.__signedOut || 0) + 1;
          try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
          return Promise.resolve();
        };
        api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
        api.workoutCopies = function () { return new Promise(function () {}); };
        api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: mode !== 'free' }); };
        api.programEntries = function () { return Promise.resolve([]); };
        api.programEntriesFor = function () { return Promise.resolve([]); };
        api.calendarSessions = function () { return Promise.resolve([]); };
        api.circuits = function () { return Promise.resolve([]); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function (change) {
          return Promise.resolve({ localId: change && change.localId, revisedAt: 3, deleted: false });
        };
        api.accountPush = function (change) {
          return Promise.resolve({
            localId: change && change.localId, revisedAt: 4, deleted: false,
            name: change && change.name, items: change && change.items
          });
        };
        api.saveProgramEntry = function () { return Promise.resolve(true); };
        api.deleteProgramEntry = function () { return Promise.resolve(true); };
        api.pushOwn = function () { return Promise.resolve(true); };
        api.saveWorkoutCopy = function (id, name, items) {
          var row = { id: String(id || ''), name: String(name || ''), count: (items || []).length };
          var saved = [];
          try { saved = JSON.parse(sessionStorage.getItem('wb.copySaves') || '[]'); } catch (e) {}
          saved.push(row);
          try { sessionStorage.setItem('wb.copySaves', JSON.stringify(saved)); } catch (e2) {}
          return Promise.resolve({ id: id, name: name, updatedAt: Date.now() });
        };
        return api;
      }
      Object.defineProperty(window, 'WBAuth', {
        configurable: true, enumerable: true,
        get: function () { return current; },
        set: function (v) { current = patch(v); }
      });
    }, A, M.STORAGE_KEY, {
      id: COPY_ID,
      name: 'From coach',
      items: [exercise()],
      sourceTrainerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      createdAt: 1000,
      updatedAt: 1000
    }, mode);
  }
  async function copySaves(extra) {
    return extra.evaluate(function () {
      try { return JSON.parse(sessionStorage.getItem('wb.copySaves') || '[]'); } catch (e) { return []; }
    });
  }
  async function signOutFromAccount(extra) {
    await extra.waitForSelector('#account-card');
    await extra.click('#account-me');
    await extra.waitForSelector('#menu-signout');
    await extra.click('#menu-signout');
    await extra.waitForFunction(function () { return location.hash === '#/signin'; });
    assert.strictEqual(await extra.$('#signout-save-err'), null);
  }

  // A hung sync or upload must release the busy flag and show Try again on the
  // page the person is on now. A hung or failed sign-out still clears this device.
  async function waitSignOutError(extra) {
    await extra.waitForFunction(function () {
      var err = document.getElementById('signout-save-err');
      var retry = document.getElementById('signout-retry');
      return err && retry && retry.textContent === 'Try again'
        && err.textContent.indexOf("Couldn't save your data") !== -1
        && window.__signOutBusy === false
        && (window.__signedOut || 0) === 0;
    }, { timeout: 18000 });
  }

  var syncHang = await openCase('sync-hang');
  await install(syncHang, 'sync-hang');
  await syncHang.goto(URL + '?case=sync-hang#/workouts');
  await syncHang.waitForFunction(function () { return window.__pullWaiting === true; });
  await clickOut(syncHang);
  await syncHang.evaluate(function () { location.hash = '#/workouts'; });
  await waitSignOutError(syncHang);
  assert.strictEqual(await syncHang.evaluate(function () { return location.hash; }), '#/workouts');
  assert.ok((await syncHang.evaluate(function () { return localStorage.getItem('wb.data.v1') || ''; })).indexOf('Alpha workout') !== -1);
  await syncHang.evaluate(function () { window.__releasePull(); });
  await syncHang.waitForFunction(function () {
    var err = document.getElementById('signout-save-err');
    var retry = document.getElementById('signout-retry');
    var stored = localStorage.getItem('wb.data.v1') || '';
    return err && retry && window.__signOutBusy === false && (window.__signedOut || 0) === 0
      && stored.indexOf('Alpha workout') !== -1 && stored.indexOf('Late workout') === -1;
  });
  await syncHang.click('#signout-retry');
  await syncHang.waitForFunction(function () {
    return location.hash === '#/signin' && window.__signOutBusy === false;
  }, { timeout: 18000 });
  assert.ok((await leftover(syncHang)).indexOf('Alpha workout') === -1);

  var uploadHang = await openCase('upload-hang');
  await install(uploadHang, 'upload-hang');
  await uploadHang.goto(URL + '?case=upload-hang#/workouts');
  await uploadHang.waitForFunction(function () {
    return document.body.innerText.indexOf('Alpha workout') !== -1 && ((window.__pushed || 0) >= 1 || (window.__imports || 0) >= 1);
  });
  await uploadHang.evaluate(function () { location.hash = '#/account'; });
  await uploadHang.waitForSelector('#account-card');
  await uploadHang.waitForFunction(function () {
    var mark = String(window.__pushed || 0) + ':' + String(window.__imports || 0) + ':' + String(window.__refreshed || 0);
    var now = Date.now();
    if (window.__quietMark !== mark) {
      window.__quietMark = mark;
      window.__quietAt = now;
      return false;
    }
    return now - window.__quietAt > 400;
  });
  await uploadHang.click('#account-me');
  await uploadHang.waitForSelector('#menu-signout');
  await uploadHang.evaluate(function () {
    window.__blockUpload = true;
    document.getElementById('menu-signout').click();
  });
  await waitSignOutError(uploadHang);
  assert.strictEqual(await uploadHang.evaluate(function () { return window.__uploadHung === true; }), true);
  assert.ok((await uploadHang.evaluate(function () { return localStorage.getItem('wb.data.v1') || ''; })).indexOf('Alpha workout') !== -1);
  await uploadHang.evaluate(function () { window.__blockUpload = false; });
  await uploadHang.click('#signout-retry');
  await uploadHang.waitForFunction(function () {
    return location.hash === '#/signin' && window.__signOutBusy === false;
  }, { timeout: 18000 });
  assert.ok((await leftover(uploadHang)).indexOf('Alpha workout') === -1);

  async function localSignOut(extra, mode) {
    await install(extra, mode);
    await extra.goto(URL + '?case=' + mode + '#/workouts');
    await extra.waitForFunction(function () {
      return document.body.innerText.indexOf('Alpha workout') !== -1 && !!localStorage.getItem('sb-test-auth-token');
    });
    await clickOut(extra);
  }
  var signHang = await openCase('signout-hang');
  await localSignOut(signHang, 'signout-hang');
  await signHang.waitForFunction(function () {
    return location.hash === '#/signin' && !localStorage.getItem('sb-test-auth-token') && window.__signOutBusy === false;
  }, { timeout: 22000 });
  assert.strictEqual(await signHang.evaluate(function () { return sessionStorage.getItem('wb.signOutStarted'); }), '1');
  assert.strictEqual(await signHang.evaluate(function () { return window.__signedOut || 0; }), 0);
  assert.ok((await leftover(signHang)).indexOf('Alpha workout') === -1, 'a hung sign-out still clears this device');
  assert.strictEqual(await signHang.$('#signout-save-err'), null);

  var signFail = await openCase('signout-fail');
  await localSignOut(signFail, 'signout-fail');
  await signFail.waitForFunction(function () {
    return location.hash === '#/signin' && !localStorage.getItem('sb-test-auth-token') && window.__signOutBusy === false;
  }, { timeout: 8000 });
  assert.strictEqual(await signFail.evaluate(function () { return sessionStorage.getItem('wb.signOutStarted'); }), '1');
  assert.ok((await leftover(signFail)).indexOf('Alpha workout') === -1, 'a failed sign-out still clears this device');
  assert.deepStrictEqual(errors, []);

  var copyFree = await openCase('copy-free');
  await installCopy(copyFree, 'free');
  await copyFree.goto(URL + '?case=copy-free#/account');
  await signOutFromAccount(copyFree);
  assert.deepStrictEqual(await copySaves(copyFree), []);
  assert.ok((await leftover(copyFree)).indexOf('From coach') === -1, 'free client signs out without keeping the trainer copy on the device');

  var copyClean = await openCase('copy-clean');
  await installCopy(copyClean, 'clean');
  await copyClean.goto(URL + '?case=copy-clean#/account');
  await signOutFromAccount(copyClean);
  assert.deepStrictEqual(await copySaves(copyClean), [], 'an unedited trainer copy is not uploaded');
  assert.ok((await leftover(copyClean)).indexOf('From coach') === -1);

  var copyEdit = await openCase('copy-edit');
  await installCopy(copyEdit, 'edited');
  await copyEdit.goto(URL + '?case=copy-edit#/w/' + COPY_ID);
  await copyEdit.waitForSelector('#wo-name');
  await copyEdit.click('#wo-name');
  await copyEdit.waitForSelector('#wo-name-input');
  await copyEdit.evaluate(function () {
    var input = document.getElementById('wo-name-input');
    input.value = 'Coach edited';
    input.blur();
  });
  await copyEdit.waitForFunction(function () { return document.body.innerText.indexOf('Coach edited') !== -1; });
  await copyEdit.evaluate(function () { location.hash = '#/account'; });
  await signOutFromAccount(copyEdit);
  var editedSaves = await copySaves(copyEdit);
  assert.ok(editedSaves.length >= 1, JSON.stringify(editedSaves));
  assert.ok(editedSaves.every(function (row) {
    return row.id === COPY_ID && row.name === 'Coach edited';
  }), JSON.stringify(editedSaves));
  assert.ok((await leftover(copyEdit)).indexOf('From coach') === -1);
  assert.ok((await leftover(copyEdit)).indexOf('Coach edited') === -1);


  assert.deepStrictEqual(errors, []);
  console.log('SIGN OUT PRIVACY OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
