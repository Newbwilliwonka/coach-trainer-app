// Bottom-sheet swipe to dismiss, snap-back, and pull-to-refresh locks.
// node tests/sheet-drag-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const M = require('../model.js');
const drag = require('../sheet-drag.js');
const download = require('../download-data.js');
const profile = require('../profile.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.strictEqual(drag.shouldDismiss(47, 400, 0.1), false);
assert.strictEqual(drag.shouldDismiss(48, 0, 0), true);
assert.strictEqual(drag.shouldDismiss(80, 10, 0), true);
assert.strictEqual(drag.shouldDismiss(36, 40, 0.9), true);
assert.strictEqual(drag.shouldDismiss(24, 40, 0.6), true);
assert.strictEqual(drag.shouldDismiss(36, 40, 0.59), false);
assert.strictEqual(drag.shouldDismiss(36, 15, 2), false);
assert.strictEqual(drag.shouldDismiss(36, 281, 2), false);
assert.strictEqual(drag.shouldDismiss(23, 40, 2), false);

assert.ok(html.indexOf('src="sheet-drag.js"') !== -1 || fs.readFileSync(path.join(root, 'app.js'), 'utf8').indexOf("'sheet-drag.js'") !== -1);
assert.ok(/html\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/body\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/\.pv-sheet\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/\.pv-sheet-card\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/\.fb-sheet\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/\.fb-card\{[^}]*overscroll-behavior-y:contain/.test(css));
assert.ok(/\.pv-grab\{[^}]*touch-action:none/.test(css));
assert.ok(/\.pv-grab\{[^}]*height:36px/.test(css));
assert.ok(/\.pv-grab::before\{[^}]*width:36px/.test(css));
assert.ok(/\.pv-grab::before\{[^}]*height:4px/.test(css));
assert.ok(/\.pv-grab::before\{[^}]*background:#d1d5db/.test(css));
assert.ok(css.indexOf('#profile-sheet .pv-sheet-card::before{display:none}') !== -1);

['free_client', 'enthusiast', 'trainer', 'master_trainer'].forEach(function (tier) {
  const sheet = download.sheetHtml({ membership: tier });
  assert.ok(sheet.indexOf('data-sheet-grab="1"') !== -1, tier);
  assert.ok(sheet.indexOf('class="pv-grab"') !== -1, tier);
  assert.ok(sheet.indexOf('id="download-data-sheet"') !== -1, tier);
});
const profileSheet = profile.sheetHtml({ display_name: 'Ada Coach', required: false });
assert.strictEqual(profileSheet.indexOf('data-sheet-grab'), -1);
assert.strictEqual(profileSheet.indexOf('pv-grab'), -1);
assert.ok(profileSheet.indexOf('id="profile-sheet"') !== -1);

function workout(name) {
  const w = M.newWorkout(name);
  w.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  return w;
}

(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  const page = await browser.newPage();
  await require('./allow.js').blockLiveSupabase(page);
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 780, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: {
      id: 'allow-test',
      email: 'kinisiathletics@gmail.com',
      membership: 'enthusiast',
      intended_plan: 'enthusiast',
      access_approved: true,
      profileReady: true,
      display_name: 'Ada Coach'
    },
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } }
  });
  await page.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    var prevGet = desc.get;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return prevGet ? prevGet() : undefined; },
      set: function (value) {
        prev(value);
        var api = prevGet ? prevGet() : value;
        if (!api) return;
        api.programEntries = function () { return Promise.resolve([]); };
        api.saveProgramEntry = function () { return Promise.resolve(true); };
        api.deleteProgramEntry = function () { return Promise.resolve(true); };
        api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true, linked: false }); };
        api.roster = function () { return Promise.resolve({ role: null, clients: [], invites: [] }); };
        api.clientStatus = function () { return Promise.resolve({ shared: false, enthusiast: false, linked: false }); };
        api.myConnection = function () { return Promise.resolve(null); };
        api.clientInfo = function () { return Promise.resolve(null); };
        api.biometrics = function () { return Promise.resolve(null); };
        api.freshSession = function () { return api.session(); };
        api.accountIsAdmin = function () { return Promise.resolve(false); };
        api.accountPull = function () { return Promise.resolve([]); };
        api.accountImport = function () { return Promise.resolve([]); };
        api.accountPush = function () { return Promise.resolve({}); };
        api.workoutCopies = function () { return Promise.resolve([]); };
        api.submitFeedback = function (pageName, type, message) {
          window.__submitted = { page: pageName, type: type, message: message };
          return Promise.resolve({ id: 'fb-sent', status: 'new' });
        };
      }
    });
  });

  const base = M.emptyData();
  for (let i = 0; i < 8; i++) base.workouts.push(workout('Lift ' + (i + 1)));
  await page.goto(URL + '#/workouts', { waitUntil: 'domcontentloaded' });
  await page.evaluate(function (key, value) {
    var data = JSON.parse(value);
    var now = new Date();
    var day = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    var at = Date.now();
    data.programs = [{
      id: 'pg1', ownerId: 'allow-test', workoutId: data.workouts[0].id, workoutName: 'Lift 1',
      items: data.workouts[0].items, date: day, presence: 'solo', start: '09:00', end: '10:00', updatedAt: at
    }];
    data.sessions = [
      {
        id: 'ses-scheduled', workoutId: data.workouts[0].id, workoutName: 'Lift 1', programId: 'pg1',
        localDate: day, startedAt: at - 1000, endedAt: at, results: [{ logged: true, name: 'Press' }]
      },
      {
        id: 'ses-extra', workoutId: data.workouts[1].id, workoutName: 'Lift 2', programId: '',
        localDate: day, startedAt: at - 2000, endedAt: at - 1000, results: [{ logged: true, name: 'Press' }]
      }
    ];
    localStorage.setItem(key, JSON.stringify(data));
  }, M.STORAGE_KEY, JSON.stringify(base));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForSelector('.pv-day.today .pv-day-h');

  async function gesture(rootSelector, dy, opts) {
    opts = opts || {};
    return page.evaluate(function (rootSelector, dy, opts) {
      var root = document.querySelector(rootSelector);
      var grab = root.querySelector('[data-sheet-grab]');
      var card = grab.closest('.pv-sheet-card, .fb-card');
      var box = grab.getBoundingClientRect();
      var cardBox = card.getBoundingClientRect();
      var x = box.left + box.width / 2;
      var y = box.top + Math.min(18, box.height / 2);
      var id = opts.pointerId || 1;
      var calls = [];
      var orig = Element.prototype.setPointerCapture;
      Element.prototype.setPointerCapture = function (pid) {
        calls.push(pid);
        try { return orig.apply(this, arguments); } catch (e) { calls.push('threw'); }
      };
      var clock = 1000;
      window.WBSheetDrag.now = opts.clock ? function () { return clock; } : null;
      function fire(type, target, clientY) {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: clientY,
          pointerId: id,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          buttons: type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture' ? 0 : 1
        }));
      }
      fire('pointerdown', grab, y);
      if (opts.clock) clock += opts.dt || 40;
      var during = '';
      if (!opts.downOnly) {
        fire('pointermove', document, y + dy);
        during = card.isConnected ? card.style.transform : '';
        if (opts.cancel) fire('pointercancel', document, y + dy);
        else if (opts.lost) {
          grab.dispatchEvent(new PointerEvent('lostpointercapture', {
            bubbles: true,
            cancelable: false,
            clientX: x,
            clientY: y + dy,
            pointerId: id
          }));
        } else fire('pointerup', document, y + dy);
      } else {
        fire('pointermove', document, y + dy);
        during = card.isConnected ? card.style.transform : '';
      }
      Element.prototype.setPointerCapture = orig;
      window.WBSheetDrag.now = null;
      var open = document.querySelector(rootSelector);
      return {
        calls: calls,
        during: during,
        transform: card.isConnected ? card.style.transform : '',
        connected: !!(open && card.isConnected),
        label: open ? ((open.querySelector('.pv-sheet-card, .fb-card') || {}).getAttribute ? (open.querySelector('[aria-label]') || open).getAttribute('aria-label') || '' : '') : '',
        title: open && open.querySelector('h2, h3') ? open.querySelector('h2, h3').textContent : '',
        gesture: window.WBSheetDrag.lastGesture,
        grabH: Math.round(box.height),
        grabW: Math.round(box.width),
        cardW: Math.round(cardBox.width),
        grabTop: Math.round(box.top),
        cardTop: Math.round(cardBox.top),
        sheetGone: !open
      };
    }, rootSelector, dy, opts);
  }

  async function settled(selector) {
    await page.waitForFunction(function (selector) {
      var card = document.querySelector(selector);
      return card && !card.style.transform && !card.style.transition;
    }, {}, selector);
  }

  await page.click('.pv-day.today .pv-day-h');
  await page.waitForSelector('#pv-day-sheet [data-sheet-grab]');
  const metrics = await page.evaluate(function () {
    var grab = document.querySelector('#pv-day-sheet [data-sheet-grab]');
    var card = document.getElementById('pv-day-sheet');
    var sheet = document.getElementById('pv-sheet');
    var pill = getComputedStyle(grab, '::before');
    var bar = getComputedStyle(card, '::before');
    var grabStyle = getComputedStyle(grab);
    return {
      html: getComputedStyle(document.documentElement).overscrollBehaviorY,
      body: getComputedStyle(document.body).overscrollBehaviorY,
      sheet: getComputedStyle(sheet).overscrollBehaviorY,
      card: getComputedStyle(card).overscrollBehaviorY,
      touch: grabStyle.touchAction,
      grabH: Math.round(grab.getBoundingClientRect().height),
      grabW: Math.round(grab.getBoundingClientRect().width),
      cardW: Math.round(card.getBoundingClientRect().width),
      pillW: pill.width,
      pillH: pill.height,
      pillBg: pill.backgroundColor,
      pillRadius: pill.borderTopLeftRadius,
      barDisplay: bar.display,
      label: card.getAttribute('aria-label')
    };
  });
  assert.strictEqual(metrics.label, 'This day');
  assert.strictEqual(metrics.html, 'contain');
  assert.strictEqual(metrics.body, 'contain');
  assert.strictEqual(metrics.sheet, 'contain');
  assert.strictEqual(metrics.card, 'contain');
  assert.strictEqual(metrics.touch, 'none');
  assert.ok(metrics.grabH >= 36, 'grab height ' + metrics.grabH);
  assert.ok(metrics.grabW >= metrics.cardW * 0.8, 'grab width ' + metrics.grabW + ' card ' + metrics.cardW);
  assert.strictEqual(metrics.pillW, '36px');
  assert.strictEqual(metrics.pillH, '4px');
  assert.strictEqual(metrics.pillBg, 'rgb(209, 213, 219)');
  assert.strictEqual(metrics.pillRadius, '3px');
  assert.strictEqual(metrics.barDisplay, 'none');

  const snap = await gesture('#pv-sheet', 20);
  assert.strictEqual(snap.gesture.dismiss, false, JSON.stringify(snap.gesture));
  assert.ok(snap.gesture.dy > 0 && snap.gesture.dy < 48, JSON.stringify(snap.gesture));
  assert.ok(snap.calls.length >= 1, 'setPointerCapture was not called');
  assert.ok(snap.during.indexOf('translate3d') !== -1, snap.during);
  assert.strictEqual(snap.sheetGone, false);
  await settled('#pv-day-sheet');
  assert.strictEqual(await page.$eval('#pv-day-sheet', function (el) { return el.getAttribute('aria-label'); }), 'This day');

  const upward = await gesture('#pv-sheet', -70, { pointerId: 2 });
  assert.strictEqual(upward.gesture.dismiss, false);
  assert.ok(upward.gesture.dy < 1, JSON.stringify(upward.gesture));
  await settled('#pv-day-sheet');

  const cancelled = await gesture('#pv-sheet', 80, { cancel: true, pointerId: 3 });
  assert.strictEqual(cancelled.gesture.dismiss, false, JSON.stringify(cancelled.gesture));
  assert.ok(cancelled.gesture.dy >= 48);
  await settled('#pv-day-sheet');
  assert.ok(await page.$('#pv-day-sheet'));

  const dayClose = await gesture('#pv-sheet', 90, { pointerId: 4 });
  assert.strictEqual(dayClose.gesture.dismiss, true);
  await page.waitForFunction(function () { return !document.getElementById('pv-sheet'); });

  await page.click('.pv-day.today .pv-day-h');
  await page.waitForSelector('#pv-day-sheet .pv-day-row:not(.is-extra)');
  await page.click('#pv-day-sheet .pv-day-row:not(.is-extra)');
  await page.waitForFunction(function () {
    var card = document.getElementById('pv-day-sheet');
    return card && card.getAttribute('aria-label') === 'This workout' && card.querySelector('[data-view-wo], [data-run]');
  });
  const scheduled = await gesture('#pv-sheet', 96, { pointerId: 5 });
  assert.strictEqual(scheduled.gesture.dismiss, true);
  await page.waitForFunction(function () {
    var card = document.getElementById('pv-day-sheet');
    return card && card.getAttribute('aria-label') === 'This day';
  });

  await page.waitForSelector('#pv-day-sheet .pv-day-row.is-extra');
  await page.click('#pv-day-sheet .pv-day-row.is-extra');
  await page.waitForFunction(function () {
    var card = document.getElementById('pv-day-sheet');
    return card && card.getAttribute('aria-label') === 'This workout' && /not scheduled/i.test(card.innerText);
  });
  const logged = await gesture('#pv-sheet', 0, { lost: true, pointerId: 6, clock: true, dt: 40 });
  // A lost capture with no downward travel snaps back. A real downward lost-capture closes.
  assert.strictEqual(logged.gesture.dismiss, false);
  await settled('#pv-day-sheet');
  const loggedClose = await gesture('#pv-sheet', 70, { lost: true, pointerId: 7 });
  assert.strictEqual(loggedClose.gesture.dismiss, true, JSON.stringify(loggedClose.gesture));
  await page.waitForFunction(function () {
    var card = document.getElementById('pv-day-sheet');
    return card && card.getAttribute('aria-label') === 'This day';
  });

  await page.click('[data-sheet=add-day]');
  await page.waitForSelector('#pv-sheet .pv-picks');
  const scroll = await page.evaluate(function () {
    var card = document.querySelector('#pv-sheet .pv-sheet-card');
    var picks = document.querySelector('#pv-sheet .pv-picks');
    var grab = card.querySelector('[data-sheet-grab]');
    var picksRoom = picks.scrollHeight - picks.clientHeight;
    var cardRoom = card.scrollHeight - card.clientHeight;
    picks.scrollTop = Math.max(1, Math.round(picksRoom * 0.5));
    if (cardRoom > 0) card.scrollTop = Math.max(1, Math.round(cardRoom * 0.4));
    var title = card.querySelector('h3');
    var box = title.getBoundingClientRect();
    title.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 8, pointerId: 8, button: 0 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 100, pointerId: 8 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 100, pointerId: 8 }));
    return {
      picksRoom: picksRoom,
      cardRoom: cardRoom,
      picks: picks.scrollTop,
      cardTop: card.scrollTop,
      label: card.getAttribute('aria-label'),
      transform: card.style.transform,
      picksTouch: getComputedStyle(picks).touchAction,
      grabTouch: getComputedStyle(grab).touchAction,
      cardOverscroll: getComputedStyle(card).overscrollBehaviorY
    };
  });
  assert.ok(scroll.picksRoom > 20, 'picks overflow ' + scroll.picksRoom);
  assert.ok(scroll.picks > 0, 'picks scroll ' + scroll.picks);
  assert.strictEqual(scroll.label, 'Add a workout');
  assert.strictEqual(scroll.transform, '');
  assert.notStrictEqual(scroll.picksTouch, 'none');
  assert.strictEqual(scroll.grabTouch, 'none');
  assert.strictEqual(scroll.cardOverscroll, 'contain');
  if (scroll.cardRoom > 0) assert.ok(scroll.cardTop > 0, 'card scroll ' + scroll.cardTop);

  const addSnap = await gesture('#pv-sheet', 16, { pointerId: 9 });
  assert.strictEqual(addSnap.gesture.dismiss, false);
  await settled('#pv-sheet .pv-sheet-card');
  assert.strictEqual(await page.$eval('#pv-sheet .pv-sheet-card', function (el) { return el.getAttribute('aria-label'); }), 'Add a workout');

  const flicked = await gesture('#pv-sheet', 36, { clock: true, dt: 40, pointerId: 10 });
  assert.strictEqual(flicked.gesture.dismiss, true, JSON.stringify(flicked.gesture));
  assert.ok(flicked.gesture.dy < 48, JSON.stringify(flicked.gesture));
  await page.waitForFunction(function () {
    var card = document.getElementById('pv-day-sheet');
    return card && card.getAttribute('aria-label') === 'This day';
  });

  await page.evaluate(function () { document.getElementById('pv-sheet').click(); });
  await page.waitForFunction(function () { return !document.getElementById('pv-sheet'); });
  await page.click('#pv-gcal');
  await page.waitForSelector('#pv-gcal-sheet [data-sheet-grab]');
  const gcalBar = await page.evaluate(function () {
    var card = document.getElementById('pv-gcal-sheet');
    return {
      label: card.getAttribute('aria-label'),
      bar: getComputedStyle(card, '::before').display,
      overscroll: getComputedStyle(card).overscrollBehaviorY,
      modalGrab: document.querySelectorAll('.pl-modal [data-sheet-grab]').length
    };
  });
  assert.strictEqual(gcalBar.label, 'Google Calendar');
  assert.strictEqual(gcalBar.bar, 'none');
  assert.strictEqual(gcalBar.overscroll, 'contain');
  assert.strictEqual(gcalBar.modalGrab, 0);
  const gcal = await gesture('#pv-sheet', 88, { pointerId: 11 });
  assert.strictEqual(gcal.gesture.dismiss, true);
  await page.waitForFunction(function () { return !document.getElementById('pv-gcal-sheet'); });

  await page.evaluate(function () { location.hash = '#/account/settings'; });
  await page.waitForSelector('#settings-download');
  await page.click('#settings-download');
  await page.waitForSelector('#download-data-sheet [data-sheet-grab]');
  const downloadMetrics = await page.evaluate(function () {
    var sheet = document.getElementById('download-data-sheet');
    var card = sheet.querySelector('.pv-sheet-card');
    var grab = card.querySelector('[data-sheet-grab]');
    return {
      overscroll: getComputedStyle(sheet).overscrollBehaviorY,
      touch: getComputedStyle(grab).touchAction,
      h: Math.round(grab.getBoundingClientRect().height),
      title: document.getElementById('download-data-title').textContent
    };
  });
  assert.strictEqual(downloadMetrics.title, 'Download my data');
  assert.strictEqual(downloadMetrics.overscroll, 'contain');
  assert.strictEqual(downloadMetrics.touch, 'none');
  assert.ok(downloadMetrics.h >= 36);
  const downloadClose = await gesture('#download-data-sheet', 100, { pointerId: 12 });
  assert.strictEqual(downloadClose.gesture.dismiss, true);
  await page.waitForFunction(function () { return !document.getElementById('download-data-sheet'); });

  await page.click('#settings-delete');
  await page.waitForSelector('#delete-account-sheet [data-sheet-grab]');
  const deleteSnap = await gesture('#delete-account-sheet', 22, { pointerId: 13 });
  assert.strictEqual(deleteSnap.gesture.dismiss, false);
  await settled('#delete-account-sheet .pv-sheet-card');
  assert.ok(await page.$('#delete-account-title'));
  const deleteClose = await gesture('#delete-account-sheet', 110, { pointerId: 14 });
  assert.strictEqual(deleteClose.gesture.dismiss, true);
  await page.waitForFunction(function () { return !document.getElementById('delete-account-sheet'); });

  await page.waitForSelector('#feedback-open:not([hidden])');
  await page.click('#feedback-open');
  await page.waitForSelector('#fb-sheet [data-sheet-grab]');
  const feedbackCss = await page.evaluate(function () {
    var sheet = document.getElementById('fb-sheet');
    var card = document.getElementById('fb-card');
    var grab = card.querySelector('[data-sheet-grab]');
    var pill = getComputedStyle(grab, '::before');
    return {
      sheet: getComputedStyle(sheet).overscrollBehaviorY,
      card: getComputedStyle(card).overscrollBehaviorY,
      touch: getComputedStyle(grab).touchAction,
      bar: getComputedStyle(card, '::before').display,
      pillW: pill.width,
      pillH: pill.height,
      title: document.getElementById('fb-title').textContent,
      h: Math.round(grab.getBoundingClientRect().height),
      w: Math.round(grab.getBoundingClientRect().width),
      cardW: Math.round(card.getBoundingClientRect().width)
    };
  });
  assert.strictEqual(feedbackCss.title, 'Send feedback');
  assert.strictEqual(feedbackCss.sheet, 'contain');
  assert.strictEqual(feedbackCss.card, 'contain');
  assert.strictEqual(feedbackCss.touch, 'none');
  assert.strictEqual(feedbackCss.bar, 'none');
  assert.strictEqual(feedbackCss.pillW, '36px');
  assert.strictEqual(feedbackCss.pillH, '4px');
  assert.ok(feedbackCss.h >= 36);
  assert.ok(feedbackCss.w >= feedbackCss.cardW * 0.8);
  const feedbackSnap = await gesture('#fb-sheet', 18, { pointerId: 15 });
  assert.strictEqual(feedbackSnap.gesture.dismiss, false);
  await settled('#fb-card');
  assert.strictEqual(await page.$eval('#fb-title', function (el) { return el.textContent; }), 'Send feedback');
  const feedbackClose = await gesture('#fb-sheet', 84, { pointerId: 16 });
  assert.strictEqual(feedbackClose.gesture.dismiss, true);
  await page.waitForFunction(function () {
    var btn = document.getElementById('feedback-open');
    return !document.getElementById('fb-sheet') && btn && !btn.hidden;
  });

  await page.click('#feedback-open');
  await page.waitForSelector('#fb-message');
  await page.click('[data-fb-type="idea"]');
  await page.type('#fb-message', 'The sheet should swipe closed.');
  await page.click('#fb-send');
  await page.waitForFunction(function () {
    return document.getElementById('fb-title') && document.getElementById('fb-title').textContent === 'Thank you' && document.querySelector('#fb-card [data-sheet-grab]');
  });
  const thanks = await gesture('#fb-sheet', 92, { pointerId: 17 });
  assert.strictEqual(thanks.gesture.dismiss, true);
  await page.waitForFunction(function () {
    var btn = document.getElementById('feedback-open');
    return !document.getElementById('fb-sheet') && btn && !btn.hidden;
  });

  await page.evaluate(function () { location.hash = '#/account'; });
  await page.waitForSelector('#profile-edit');
  await page.click('#profile-edit');
  await page.waitForSelector('#profile-sheet .pv-sheet-card');
  const profileView = await page.evaluate(function () {
    var sheet = document.getElementById('profile-sheet');
    var card = sheet.querySelector('.pv-sheet-card');
    var before = getComputedStyle(card, '::before');
    var box = card.getBoundingClientRect();
    card.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + 8, pointerId: 18, button: 0 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + 120, pointerId: 18 }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: box.left + box.width / 2, clientY: box.top + 120, pointerId: 18 }));
    return {
      grab: sheet.querySelectorAll('[data-sheet-grab]').length,
      bar: before.display,
      paddingTop: getComputedStyle(card).paddingTop,
      open: !!document.getElementById('profile-sheet'),
      transform: card.style.transform,
      overscroll: getComputedStyle(sheet).overscrollBehaviorY
    };
  });
  assert.strictEqual(profileView.grab, 0);
  assert.strictEqual(profileView.bar, 'none');
  assert.strictEqual(profileView.paddingTop, '16px');
  assert.strictEqual(profileView.open, true);
  assert.strictEqual(profileView.transform, '');
  assert.strictEqual(profileView.overscroll, 'contain');

  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForSelector('#calendar-open');
  await page.click('#calendar-open');
  await page.waitForSelector('.pv-day.today .pv-day-h');
  await page.click('.pv-day.today .pv-day-h');
  await page.waitForSelector('#pv-day-sheet [data-sheet-grab]');
  const touch = await page.evaluate(function () {
    window.__caps = [];
    var orig = Element.prototype.setPointerCapture;
    window.__origCap = orig;
    Element.prototype.setPointerCapture = function (id) {
      window.__caps.push(id);
      try { return orig.apply(this, arguments); } catch (e) { window.__caps.push(String(e && e.name || e)); }
    };
    var grab = document.querySelector('#pv-day-sheet [data-sheet-grab]');
    var box = grab.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await page.touchscreen.touchStart(touch.x, touch.y);
  await page.touchscreen.touchMove(touch.x, touch.y + 30);
  const mid = await page.evaluate(function () {
    var card = document.getElementById('pv-day-sheet');
    return card ? card.style.transform : '';
  });
  await page.touchscreen.touchMove(touch.x, touch.y + 120);
  await page.touchscreen.touchEnd();
  await page.waitForFunction(function () { return !document.getElementById('pv-sheet'); });
  const caps = await page.evaluate(function () {
    var seen = window.__caps.slice();
    if (window.__origCap) Element.prototype.setPointerCapture = window.__origCap;
    return seen;
  });
  assert.ok(mid.indexOf('translate3d') !== -1, 'touch drag did not move the sheet: ' + mid);
  assert.ok(caps.length >= 1, 'trusted touch did not call setPointerCapture');

  assert.deepStrictEqual(errors, []);
  console.log('SHEET DRAG UI OK');
  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
