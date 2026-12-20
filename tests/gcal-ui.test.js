// Google Calendar sheet: not connected, connected, and disconnect confirm.
// node tests/gcal-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const shots = process.argv[3] || '/opt/cursor/artifacts';
const INFO = 'We\'ll create a separate Coach Trainer calendar in your Google Calendar and keep your scheduled workouts updated automatically \u2014 without touching your personal calendar.';
const DISCONNECT_NOTE = 'Disconnecting stops syncing and removes the Coach Trainer calendar from Google Calendar.';
const CONNECT_FAIL = 'Couldn\'t connect Google Calendar. Please try again.';
const RECONNECT = 'Google Calendar needs to be connected again.';

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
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
        value.programEntries = function () { return Promise.resolve([]); };
        value.saveProgramEntry = function () { return Promise.resolve(true); };
        value.deleteProgramEntry = function () { return Promise.resolve(true); };
        value.shareSetting = function () { return Promise.resolve(extra.share); };
        value.roster = function () { return Promise.resolve(extra.roster); };
        value.clientStatus = function () { return Promise.resolve({ shared: false, enthusiast: false, linked: false }); };
        value.calendarFeed = function () {
          var err = new Error('local');
          err.local = true;
          return Promise.reject(err);
        };
        value.resetCalendarFeed = value.calendarFeed;
        value.googleCalendarStatus = function () {
          return Promise.resolve(extra.google);
        };
        value.connectGoogleCalendar = function () {
          window.__gcalConnects = (window.__gcalConnects || 0) + 1;
          if (extra.connect === 'hang') return new Promise(function () {});
          if (extra.connect === 'error') return Promise.reject(new Error('Couldn\'t connect Google Calendar. Please try again.'));
          return Promise.resolve({ url: 'https://accounts.google.com/o/oauth2/v2/auth?scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fcalendar.app.created' });
        };
        value.disconnectGoogleCalendar = function () {
          window.__gcalDisconnects = (window.__gcalDisconnects || 0) + 1;
          if (extra.disconnect === 'hang') return new Promise(function () {});
          return Promise.resolve({ ok: true });
        };
      }
    });
  }, extra);
}

function person(google) {
  return {
    profile: { id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'enthusiast', intended_plan: 'enthusiast' },
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } },
    share: { on: false, enthusiast: true, linked: false },
    roster: { role: null, clients: [] },
    google: google
  };
}

async function openPrograms(page) {
  const base = M.emptyData();
  base.workouts.push(workout('Morning lift'));
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.evaluate(function (key, value) {
    localStorage.setItem(key, value);
  }, M.STORAGE_KEY, JSON.stringify(base));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForSelector('#pv-gcal');
}

async function sheetText(page) {
  return page.evaluate(function () {
    return document.getElementById('pv-gcal-sheet').innerText.replace(/\s+/g, ' ').trim();
  });
}

(async function () {
  fs.mkdirSync(shots, { recursive: true });
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const errors = [];
  function watch(page) {
    page.on('pageerror', function (err) { errors.push(String(err)); });
  }
  const phone = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

  const off = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(off);
  watch(off);
  await off.setViewport(phone);
  await off.setUserAgent(ua);
  await stub(off, person({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false }));
  await openPrograms(off);
  await off.click('#pv-gcal');
  await off.waitForSelector('#pv-gcal-connect:not([disabled])');
  const offText = await sheetText(off);
  assert.ok(offText.indexOf('Google Calendar') === 0, offText);
  assert.ok(offText.indexOf(INFO) !== -1, offText);
  assert.ok(offText.indexOf('Connect Google Calendar') !== -1, offText);
  assert.ok(offText.indexOf('APPLE CALENDAR OR OUTLOOK') !== -1, offText);
  assert.ok(offText.indexOf('Copy link') !== -1 && offText.indexOf('Send the link') !== -1, offText);
  assert.ok(offText.indexOf('Reset link') !== -1 && offText.indexOf('Close') !== -1, offText);
  assert.strictEqual(offText.indexOf('Sync now'), -1);
  assert.strictEqual(await off.$('#pv-gcal-sync, #pv-gcal-status, #pv-gcal-disconnect'), null);
  const connectBox = await off.evaluate(function () {
    var button = document.getElementById('pv-gcal-connect');
    var close = document.querySelector('#pv-gcal-sheet [data-sheet=cancel]');
    var style = getComputedStyle(button);
    return {
      bg: style.backgroundColor,
      width: Math.abs(button.getBoundingClientRect().width - close.getBoundingClientRect().width) < 2
    };
  });
  assert.strictEqual(connectBox.bg, 'rgb(37, 99, 235)');
  assert.strictEqual(connectBox.width, true);
  await off.screenshot({ path: path.join(shots, 'gcal-not-connected.png') });

  const hang = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(hang);
  watch(hang);
  await hang.setViewport(phone);
  await hang.setUserAgent(ua);
  await stub(hang, Object.assign(person({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false }), { connect: 'hang' }));
  await openPrograms(hang);
  await hang.click('#pv-gcal');
  await hang.waitForSelector('#pv-gcal-connect:not([disabled])');
  await hang.click('#pv-gcal-connect');
  await hang.waitForSelector('#pv-gcal-connect[disabled] img[src="img/spinner-face.png"]');
  await hang.evaluate(function () { document.getElementById('pv-gcal-connect').click(); });
  assert.strictEqual(await hang.evaluate(function () { return window.__gcalConnects; }), 1);

  const on = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(on);
  watch(on);
  await on.setViewport(phone);
  await on.setUserAgent(ua);
  await stub(on, person({ connected: true, calendar_summary: 'Coach Trainer', needs_reconnect: false }));
  await openPrograms(on);
  await on.click('#pv-gcal');
  await on.waitForSelector('#pv-gcal-status');
  const onText = await sheetText(on);
  assert.ok(onText.indexOf('Connected · Coach Trainer') !== -1, onText);
  assert.ok(onText.indexOf('Scheduled workouts sync automatically.') !== -1, onText);
  assert.ok(onText.indexOf(DISCONNECT_NOTE) !== -1, onText);
  assert.strictEqual(onText.indexOf('Sync now'), -1);
  assert.strictEqual(await on.$('#pv-gcal-sync, #pv-gcal-connect'), null);
  assert.ok(onText.indexOf('APPLE CALENDAR OR OUTLOOK') !== -1);
  const outline = await on.evaluate(function () {
    var button = document.getElementById('pv-gcal-disconnect');
    var style = getComputedStyle(button);
    return { text: button.textContent, color: style.color, border: style.borderTopColor };
  });
  assert.strictEqual(outline.text, 'Disconnect');
  assert.strictEqual(outline.color, 'rgb(220, 38, 38)');
  assert.strictEqual(outline.border, 'rgb(220, 38, 38)');
  await on.screenshot({ path: path.join(shots, 'gcal-connected.png') });

  await on.click('#pv-gcal-disconnect');
  await on.waitForSelector('#pv-gcal-disconnect-confirm');
  const modal = await on.evaluate(function () {
    var box = document.getElementById('pv-gcal-disconnect-confirm');
    var yes = document.getElementById('pv-gcal-disconnect-yes');
    var cancel = document.getElementById('pv-gcal-disconnect-cancel');
    var yesStyle = getComputedStyle(yes);
    return {
      title: box.querySelector('h3').textContent,
      body: box.querySelector('p').textContent,
      cancel: cancel.textContent,
      yes: yes.textContent,
      yesBg: yesStyle.backgroundColor,
      yesColor: yesStyle.color,
      sync: document.body.innerText.indexOf('Sync now')
    };
  });
  assert.strictEqual(modal.title, 'Disconnect Google Calendar?');
  assert.strictEqual(modal.body, DISCONNECT_NOTE);
  assert.strictEqual(modal.cancel, 'Cancel');
  assert.strictEqual(modal.yes, 'Disconnect');
  assert.strictEqual(modal.yesBg, 'rgb(220, 38, 38)');
  assert.strictEqual(modal.yesColor, 'rgb(255, 255, 255)');
  assert.strictEqual(modal.sync, -1);
  await on.screenshot({ path: path.join(shots, 'gcal-disconnect-confirm.png') });
  await on.click('#pv-gcal-disconnect-cancel');
  await on.waitForFunction(function () { return !document.getElementById('pv-gcal-disconnect-confirm'); });
  assert.strictEqual(await on.evaluate(function () { return window.__gcalDisconnects || 0; }), 0);
  await on.click('#pv-gcal-disconnect');
  await on.waitForSelector('#pv-gcal-disconnect-yes');
  await on.click('#pv-gcal-disconnect-yes');
  await on.waitForSelector('#pv-gcal-connect');
  assert.strictEqual(await on.evaluate(function () { return window.__gcalDisconnects; }), 1);
  assert.strictEqual(await on.$('#pv-gcal-status'), null);

  const again = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(again);
  watch(again);
  await again.setViewport(phone);
  await again.setUserAgent(ua);
  await stub(again, person({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: true }));
  await openPrograms(again);
  await again.click('#pv-gcal');
  await again.waitForSelector('#pv-gcal-error');
  assert.strictEqual(await again.$eval('#pv-gcal-error', function (el) { return el.textContent; }), RECONNECT);
  assert.strictEqual(await again.$('#pv-gcal-status'), null);
  assert.ok((await sheetText(again)).indexOf('Connect Google Calendar') !== -1);

  const returned = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(returned);
  watch(returned);
  await returned.setViewport(phone);
  await returned.setUserAgent(ua);
  await stub(returned, person({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false }));
  await returned.evaluateOnNewDocument(function (key, value) {
    localStorage.setItem(key, value);
  }, M.STORAGE_KEY, JSON.stringify(M.emptyData()));
  await returned.goto(URL + '#/programs?gcal=error', { waitUntil: 'domcontentloaded' });
  await returned.waitForSelector('#pv-gcal-error');
  assert.strictEqual(await returned.$eval('#pv-gcal-error', function (el) { return el.textContent; }), CONNECT_FAIL);
  assert.ok((await returned.evaluate(function () { return location.hash; })).indexOf('gcal=') === -1);

  assert.strictEqual(errors.length, 0, errors.join('\n'));
  await browser.close();
  console.log('gcal ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
