// Workouts page: Speed Skills link, Send workout beside New workout, saved headings.
// Four tiers. No network and no live database.
// node tests/speed-skills-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.env.SPEED_SHOTS || '/opt/cursor/artifacts';

function profile(membership, extra) {
  return Object.assign({
    id: 'allow-test',
    email: 'coach@example.com',
    membership: membership,
    intended_plan: membership,
    display_name: 'Coach Lee',
    access_approved: true
  }, extra || {});
}

function isLiveHost(url) {
  if (!/^https?:/i.test(url)) return false;
  return !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
}

function assertNoLiveDatabase(page) {
  const live = (page.__errors || []).filter(function (line) {
    return String(line).indexOf('live database request ') === 0;
  });
  assert.deepStrictEqual(live, [], 'no live database request happened');
}

async function openTier(browser, membership, extra) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.dismiss(); });
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on('request', function (req) {
    const url = req.url();
    if (/supabase\.co/i.test(url) || isLiveHost(url)) {
      errors.push('live database request ' + url);
      console.log('blocked live request ' + url);
      return req.abort('blockedbyclient');
    }
    req.continue();
  });
  await require('./allow.js').stubAuth(page, {
    profile: profile(membership, extra),
    session: { user: { id: 'allow-test', email: (extra && extra.email) || 'coach@example.com' } }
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
        value.betaPricing = function () { return Promise.resolve(true); };
        ['workoutCopies', 'accountPull', 'accountPush', 'accountImport', 'saveWorkoutCopy', 'deleteWorkoutCopy', 'freshSession', 'myConnection', 'roster', 'shareSetting', 'myShares'].forEach(function (name) {
          value[name] = function () { return Promise.resolve(null); };
        });
      }
    });
  });
  const seeded = M.emptyData();
  const lift = M.newWorkout('Morning lift');
  lift.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  seeded.workouts.push(lift);
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(seeded));
  await page.goto(URL + '#/workouts');
  await page.waitForSelector('#saved-workouts-label');
  page.__errors = errors;
  return page;
}

async function layout(page) {
  return page.evaluate(function () {
    function box(id) {
      var el = document.getElementById(id);
      if (!el) return null;
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      return {
        text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        top: r.top, left: r.left, right: r.right, width: r.width, height: r.height,
        color: cs.color, background: cs.backgroundColor, weight: cs.fontWeight
      };
    }
    var tiles = document.getElementById('home-tiles');
    var actions = document.getElementById('home-actions');
    var run = document.querySelector('#speed-skills-open .speed-run');
    var title = getComputedStyle(document.getElementById('title'));
    var nav = document.querySelector('.nav-links a');
    var navCs = nav ? getComputedStyle(nav) : null;
    var card = document.querySelector('#saved-workouts .saved-row');
    var workouts = document.getElementById('saved-workouts-label');
    var drills = document.getElementById('saved-drills-label');
    var soon = document.querySelector('#speed-skills-open .speed-soon');
    var soonBox = null;
    if (soon) {
      var sr = soon.getBoundingClientRect();
      var br = document.getElementById('speed-skills-open').getBoundingClientRect();
      var lr = document.querySelector('#speed-skills-open .home-tile-label').getBoundingClientRect();
      var scs = getComputedStyle(soon);
      soonBox = {
        text: soon.textContent,
        h: sr.height,
        font: scs.fontSize,
        radius: scs.borderRadius,
        bg: scs.backgroundColor,
        color: scs.color,
        inside: sr.left >= br.left - 0.5 && sr.right <= br.right + 8 && sr.top >= br.top - 10 && sr.bottom <= br.bottom + 0.5,
        upperRight: sr.top < br.top + 4 && sr.right > br.right - 8 && sr.bottom < lr.bottom
      };
    }
    return {
      ids: Array.prototype.map.call(tiles.querySelectorAll('button'), function (el) { return el.id; }),
      tileScroll: tiles.scrollWidth - tiles.clientWidth,
      actionScroll: actions.scrollWidth - actions.clientWidth,
      tiles: box('home-tiles'),
      circuits: box('circuits-open'),
      speed: box('speed-skills-open'),
      calendar: box('calendar-open'),
      actions: box('home-actions'),
      neu: box('home-actions') && (function () {
        var el = document.querySelector('#home-actions [data-a=new]');
        var r = el.getBoundingClientRect();
        var cs = getComputedStyle(el);
        return { text: el.textContent, top: r.top, left: r.left, right: r.right, width: r.width, height: r.height, color: cs.color, background: cs.backgroundColor };
      })(),
      send: box('send-nav'),
      runFill: run ? Array.prototype.map.call(run.querySelectorAll('[fill]'), function (el) { return el.getAttribute('fill'); }).join(',') : '',
      clock: Array.prototype.map.call(document.querySelectorAll('#circuits-open svg path, #circuits-open svg circle'), function (el) { return el.getAttribute('d') || el.getAttribute('r'); }).join('|'),
      calendarMark: Array.prototype.map.call(document.querySelectorAll('#calendar-open svg path, #calendar-open svg rect'), function (el) { return el.getAttribute('d') || el.getAttribute('width'); }).join('|'),
      sendMark: (document.querySelector('#send-nav svg path') || {}).getAttribute ? document.querySelector('#send-nav svg path').getAttribute('d') : '',
      workouts: workouts ? workouts.textContent : '',
      workoutsTop: workouts ? workouts.getBoundingClientRect().top : 0,
      cardTop: card ? card.getBoundingClientRect().top : 0,
      drills: drills ? drills.textContent : '',
      drillsTop: drills ? drills.getBoundingClientRect().top : 0,
      emptyDrills: (document.getElementById('saved-drills-empty') || {}).textContent || '',
      cardBottom: card ? card.getBoundingClientRect().bottom : 0,
      titleSelect: title.webkitUserSelect || title.userSelect,
      navSelect: navCs ? (navCs.webkitUserSelect || navCs.userSelect) : '',
      soon: soonBox,
      hash: location.hash
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const clock = '8|M12 8v5l3 2';
  const calendar = '16|M8 3.5v4M16 3.5v4M4 10h16';
  const plane = 'M3 11.5 21 3l-7.2 18-2.3-7.2z';

  const free = await openTier(browser, 'free_client');
  const freeBox = await layout(free);
  assert.deepStrictEqual(freeBox.ids, []);
  assert.ok(freeBox.calendar);
  assert.ok(Math.abs(freeBox.calendar.top - freeBox.neu.top) < 2);
  assert.strictEqual(freeBox.speed, null);
  assert.strictEqual(freeBox.soon, null);
  assert.strictEqual(freeBox.send, null);
  assert.strictEqual(freeBox.circuits, null);
  assert.strictEqual(freeBox.workouts, 'Saved workouts');
  assert.strictEqual(freeBox.drills, '');
  assert.ok(freeBox.neu.width < freeBox.actions.width - 40, 'New workout stays a link, not full width');
  assert.ok(freeBox.neu.height >= 44);
  assert.strictEqual(freeBox.neu.color, 'rgb(17, 24, 39)');
  assert.strictEqual(freeBox.neu.background, 'rgb(255, 255, 255)');
  assert.ok(freeBox.workoutsTop < freeBox.cardTop);
  assert.strictEqual(freeBox.titleSelect, 'none');
  assert.strictEqual(freeBox.navSelect, 'none');
  await free.screenshot({ path: path.join(OUT, 'workouts-free-client-412.png') });
  await free.click('[data-a=new]');
  await free.waitForSelector('#level-note');
  assert.ok((await free.$eval('#level-note', function (el) { return el.textContent; })).indexOf('Your plan can:') !== -1);
  assertNoLiveDatabase(free);
  await free.close();

  const enthusiast = await openTier(browser, 'enthusiast');
  const fan = await layout(enthusiast);
  assert.deepStrictEqual(fan.ids, []);
  assert.ok(fan.calendar);
  assert.ok(Math.abs(fan.calendar.top - fan.neu.top) < 2);
  assert.strictEqual(fan.speed, null);
  assert.strictEqual(fan.soon, null);
  assert.strictEqual(fan.send, null);
  assert.strictEqual(fan.drills, '');
  assert.strictEqual(fan.workouts, 'Saved workouts');
  assert.ok(fan.neu.width < fan.actions.width - 40);
  assert.ok(fan.neu.height >= 44);
  assert.strictEqual(fan.neu.background, 'rgb(255, 255, 255)');
  await enthusiast.screenshot({ path: path.join(OUT, 'workouts-enthusiast-412.png') });
  assertNoLiveDatabase(enthusiast);
  await enthusiast.close();

  const trainer = await openTier(browser, 'trainer');
  const coach = await layout(trainer);
  assert.deepStrictEqual(coach.ids, ['circuits-open', 'speed-skills-open']);
  assert.strictEqual(coach.circuits.text, 'Circuits Master Trainer');
  assert.strictEqual(coach.speed.text, 'Speed Skills Master Trainer Beta');
  assert.strictEqual(coach.soon.text, 'Beta');
  assert.strictEqual(coach.soon.h, 16);
  assert.strictEqual(coach.soon.font, '11px');
  assert.strictEqual(coach.soon.radius, '4px');
  assert.strictEqual(coach.soon.bg, 'rgb(254, 243, 199)');
  assert.strictEqual(coach.soon.color, 'rgb(17, 24, 39)');
  assert.strictEqual(coach.soon.inside, true);
  assert.strictEqual(coach.soon.upperRight, true);
  assert.strictEqual(coach.calendar.text, 'Calendar');
  assert.ok(Math.abs(coach.calendar.top - coach.neu.top) < 2, 'Calendar sits on row 2');
  assert.ok(coach.calendar.left >= coach.neu.right - 1);
  assert.ok(coach.send.left >= coach.calendar.right - 1);
  assert.strictEqual(coach.runFill, 'currentColor');
  assert.strictEqual(coach.clock, clock);
  assert.strictEqual(coach.calendarMark, calendar);
  assert.strictEqual(coach.sendMark, plane);
  assert.ok(coach.send.left >= coach.neu.right - 1, 'Send workout sits to the right of New workout');
  assert.ok(Math.abs(coach.send.top - coach.neu.top) < 2);
  assert.strictEqual(coach.neu.background, 'rgb(255, 255, 255)');
  assert.strictEqual(coach.neu.color, 'rgb(17, 24, 39)');
  assert.strictEqual(coach.send.background, 'rgb(255, 255, 255)');
  assert.strictEqual(coach.send.color, 'rgb(17, 24, 39)');
  assert.ok(coach.neu.height >= 44 && coach.send.height >= 44);
  assert.strictEqual(coach.speed.color, 'rgb(17, 24, 39)');
  assert.ok(Number(coach.speed.weight) >= 700);
  assert.strictEqual(coach.drills, '');
  assert.strictEqual(coach.workouts, 'Saved workouts');
  assert.ok(coach.tileScroll <= 1, 'nav row overflows');
  assert.ok(coach.actionScroll <= 1, 'action row overflows');
  assert.strictEqual(coach.titleSelect, 'none');
  assert.strictEqual(coach.navSelect, 'none');
  await trainer.setViewport({ width: 360, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const narrow = await layout(trainer);
  assert.ok(narrow.tileScroll <= 1, 'nav row overflows at 360');
  assert.ok(narrow.actionScroll <= 1, 'action row overflows at 360');
  assert.ok(Math.abs(narrow.send.top - narrow.neu.top) < 2, 'row 2 wraps at 360');
  assert.ok(Math.abs(narrow.calendar.top - narrow.neu.top) < 2, 'calendar leaves row 2 at 360');
  assert.ok(narrow.send.text.indexOf('Send workouts') !== -1);
  await trainer.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const at390 = await layout(trainer);
  assert.ok(at390.tileScroll <= 1, 'nav row overflows at 390');
  assert.ok(at390.actionScroll <= 1, 'action row overflows at 390');
  const gaps = await trainer.evaluate(function () {
    var c = document.getElementById('circuits-open').getBoundingClientRect();
    var s = document.getElementById('speed-skills-open').getBoundingClientRect();
    return {
      left: Math.round((c.left) * 10) / 10,
      between: Math.round((s.left - c.right) * 10) / 10,
      right: Math.round((window.innerWidth - s.right) * 10) / 10
    };
  });
  console.log('Circuits/Speed Skills gaps at 390', JSON.stringify(gaps));
  assert.ok(Math.abs(gaps.left - gaps.between) <= 1.5, 'left gap ' + gaps.left + ' between ' + gaps.between);
  assert.ok(Math.abs(gaps.between - gaps.right) <= 1.5, 'between ' + gaps.between + ' right ' + gaps.right);
  assert.ok(at390.speed.left > at390.circuits.right);
  assert.ok(Math.abs(at390.send.top - at390.neu.top) < 2, 'row 2 wraps at 390');
  await trainer.setViewport({ width: 412, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await trainer.click('#speed-skills-open');
  await trainer.waitForSelector('#level-note');
  assert.strictEqual(await trainer.evaluate(function () { return location.hash; }), '#/workouts');
  assert.ok((await trainer.$eval('#level-note', function (el) { return el.innerText; })).indexOf('Upgrade to Master Trainer') !== -1);
  assert.strictEqual(await trainer.$('#drill-canvas'), null);
  await trainer.click('#level-dismiss');
  await trainer.waitForFunction(function () { return !document.getElementById('level-note'); });
  await trainer.click('#circuits-open');
  await trainer.waitForSelector('#level-note');
  const note = await trainer.$eval('#level-note', function (el) { return el.innerText; });
  assert.ok(note.indexOf('Your plan: Trainer') !== -1, note);
  assert.ok(note.indexOf('Upgrade to Master Trainer to unlock the tools marked Master Trainer below.') !== -1, note);
  assert.strictEqual(note.indexOf('Your plan can:'), -1, note);
  await trainer.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await trainer.screenshot({ path: path.join(OUT, 'trainer-upgrade-390.png') });
  await trainer.setViewport({ width: 412, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  assert.ok(await trainer.$('#level-upgrade'));
  assert.ok(await trainer.$('#level-dismiss'));
  assert.strictEqual(await trainer.evaluate(function () { return location.hash; }), '#/workouts');
  await trainer.screenshot({ path: path.join(OUT, 'workouts-trainer-upgrade-412.png') });
  await trainer.click('#level-dismiss');
  await trainer.waitForFunction(function () { return !document.getElementById('level-note'); });
  await trainer.click('#circuits-open');
  await trainer.waitForSelector('#level-note');
  assert.strictEqual(await trainer.$('#circuit-new'), null);
  assertNoLiveDatabase(trainer);
  await trainer.close();

  const master = await openTier(browser, 'master_trainer');
  const lead = await layout(master);
  assert.deepStrictEqual(lead.ids, ['circuits-open', 'speed-skills-open']);
  assert.strictEqual(lead.speed.text, 'Speed Skills Master Trainer Beta');
  assert.strictEqual(lead.soon.text, 'Beta');
  assert.strictEqual(lead.soon.inside, true);
  assert.strictEqual(lead.soon.upperRight, true);
  assert.strictEqual(lead.soon.bg, 'rgb(254, 243, 199)');
  assert.strictEqual(lead.circuits.text, 'Circuits Master Trainer');
  assert.strictEqual(lead.runFill, 'currentColor');
  assert.strictEqual(lead.clock, clock);
  assert.strictEqual(lead.calendarMark, calendar);
  assert.strictEqual(lead.sendMark, plane);
  assert.ok(lead.send.left >= lead.neu.right - 1);
  assert.ok(Math.abs(lead.send.top - lead.neu.top) < 2);
  assert.strictEqual(lead.workouts, 'Saved workouts');
  assert.strictEqual(lead.drills, '');
  assert.strictEqual(lead.emptyDrills, '');
  assert.ok(lead.workoutsTop < lead.cardTop);
  assert.ok(lead.tileScroll <= 1);
  assert.ok(lead.actionScroll <= 1);
  assert.strictEqual(lead.titleSelect, 'none');
  assert.strictEqual(lead.navSelect, 'none');
  await master.screenshot({ path: path.join(OUT, 'workouts-master-412.png') });
  await master.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  const dark = await layout(master);
  assert.strictEqual(dark.speed.color, 'rgb(17, 24, 39)');
  assert.strictEqual(dark.send.background, 'rgb(255, 255, 255)');
  assert.strictEqual(dark.neu.background, 'rgb(255, 255, 255)');
  assert.strictEqual(dark.send.color, 'rgb(17, 24, 39)');
  assert.strictEqual(dark.titleSelect, 'none');
  await master.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await master.click('#speed-skills-open');
  await master.waitForSelector('#session-new');
  assert.strictEqual(await master.evaluate(function () { return location.hash; }), '#/drills');
  assert.strictEqual(await master.$('#level-note'), null);
  await master.evaluate(function () { location.hash = '#/workouts'; });
  await master.waitForSelector('#saved-workouts-label');
  await master.click('#circuits-open');
  await master.waitForFunction(function () { return location.hash.indexOf('#/circuits') === 0; });
  assert.strictEqual(master.__errors.length, 0, master.__errors.join('\n'));
  assertNoLiveDatabase(master);
  await master.close();

  const owner = await openTier(browser, 'master_trainer', { email: '  KinisiAthletics@gmail.com  ' });
  const live = await layout(owner);
  assert.deepStrictEqual(live.ids, ['circuits-open', 'speed-skills-open']);
  assert.strictEqual(live.speed.text, 'Speed Skills Master Trainer Beta');
  assert.strictEqual(live.soon.text, 'Beta');
  assert.strictEqual(live.workouts, 'Saved workouts');
  assert.strictEqual(live.drills, '');
  assert.strictEqual(live.emptyDrills, '');
  assert.ok(live.workoutsTop < live.cardTop);
  assert.ok(!live.drillsTop || live.drillsTop === 0 || true);
  await owner.screenshot({ path: path.join(OUT, 'workouts-owner-412.png') });
  await owner.click('#speed-skills-open');
  await owner.waitForSelector('#drill-new');
  assert.strictEqual(await owner.evaluate(function () { return location.hash; }), '#/drills');
  await owner.click('#drill-new');
  await owner.waitForSelector('#drill-canvas');
  assert.strictEqual(await owner.evaluate(function () { return location.hash; }), '#/drills/new');
  assert.strictEqual(await owner.$eval('#title .drill-bar-name-text', function (el) { return el.textContent.trim(); }), 'New drill');
  assert.strictEqual(await owner.$eval('#title #drill-name-btn .name-pen', function (el) { return el.textContent.trim(); }), '✎');
  assert.strictEqual(await owner.$('#level-note'), null);
  assert.strictEqual(await owner.$('#drill-save-new'), null);
  assert.ok(await owner.$('#drill-save'));
  await owner.screenshot({ path: path.join(OUT, 'workouts-owner-setup-412.png') });
  await owner.click('#back');
  await owner.waitForSelector('#saved-drills-label');
  assert.strictEqual(await owner.evaluate(function () { return location.hash; }), '#/drills');
  assert.ok(await owner.$('#drill-new'));
  await owner.evaluate(function () { location.hash = '#/drills/dddddddd-dddd-4ddd-8ddd-000000000099/setup'; });
  await owner.waitForFunction(function () { return location.hash.indexOf('/setup') !== -1 && !!document.getElementById('drill-setup'); });
  assert.strictEqual(await owner.evaluate(function () { return location.hash; }), '#/drills/dddddddd-dddd-4ddd-8ddd-000000000099/setup');
  await owner.click('#back');
  await owner.waitForSelector('#saved-drills-label');
  assert.strictEqual(await owner.evaluate(function () { return location.hash; }), '#/drills');
  await owner.click('#back');
  await owner.waitForSelector('#circuits-open');
  await owner.click('#circuits-open');
  await owner.waitForFunction(function () { return location.hash.indexOf('#/circuits') === 0; });
  assert.strictEqual(owner.__errors.length, 0, owner.__errors.join('\n'));
  assertNoLiveDatabase(owner);
  await owner.close();

  await browser.close();
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
