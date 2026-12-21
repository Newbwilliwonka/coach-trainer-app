// Admin profile image races (Bugbot round 1 on the Hub/Admin profile images PR).
// 1. A slow Admin reports paint must not overwrite a newer reports list.
// 2. Opening a member while a member search is still loading must still open the card.
// 4-5. (Bugbot round 2) A late member search must not steal focus or clear a member load error.
// 3. The opened member card keeps the profile image from the member list, even though
//    admin_moderation_history does not return avatarPath.
// No live project. node tests/admin-avatar-race-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');
const stubAuth = require('./allow.js').stubAuth;

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setBypassServiceWorker(true);
  await page.setCacheEnabled(false);
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await stubAuth(page, {
    session: { user: { id: 'admin-1', email: 'kinisiathletics@gmail.com' } },
    profile: {
      id: 'admin-1',
      email: 'kinisiathletics@gmail.com',
      membership: 'trainer',
      intended_plan: 'trainer',
      access_approved: true,
      profileReady: true,
      display_name: 'Kinisi Admin'
    }
  });
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(function () {
    window.WBAuth.verificationQueue = function () { return Promise.resolve([]); };
    window.WBAuth.accessAccounts = function () { return Promise.resolve([]); };
    // The old report's faces wait for signing until the test releases them.
    window.__avatarWait = [];
    window.WBAuth.avatarUrls = function (paths) {
      if ((paths || []).indexOf('ada/avatar.jpg') !== -1) {
        return new Promise(function (resolve) { window.__avatarWait.push(resolve); });
      }
      return Promise.resolve({});
    };
    window.__releaseAvatars = function () {
      var list = window.__avatarWait.splice(0);
      list.forEach(function (resolve) { resolve({}); });
      return list.length;
    };
    window.__reports = [];
    window.WBAuth.hubReports = function () { return Promise.resolve(window.__reports.slice()); };
    window.__memberDelay = 0;
    window.WBAuth.adminModerationMembers = function () {
      var rows = [{
        id: 'm1', displayName: 'Jo Park', avatarPath: 'jo/avatar.jpg', email: 'jo@example.com',
        membership: 'enthusiast', warningCount: 0
      }];
      var delay = window.__memberDelay;
      return new Promise(function (resolve) { setTimeout(function () { resolve({ members: rows, total: rows.length }); }, delay); });
    };
        // Round 2: hold the member search until the test releases it.
    window.__holdSearch = false;
    window.__searchHeld = [];
    var realMembers = window.WBAuth.adminModerationMembers;
    window.WBAuth.adminModerationMembers = function () {
      var p = realMembers.apply(this, arguments);
      if (!window.__holdSearch) return p;
      return p.then(function (data) {
        return new Promise(function (resolve) { window.__searchHeld.push(function () { resolve(data); }); });
      });
    };
    window.__releaseSearch = function () {
      var list = window.__searchHeld.splice(0);
      list.forEach(function (resolve) { resolve(); });
      return list.length;
    };
    // Round 2: make the next member history load fail.
    window.__historyFail = false;
    // admin_moderation_history does not return avatarPath on live Supabase.
    window.WBAuth.adminModerationHistory = function (id) {
      var data = {
        user: { id: id, displayName: 'Jo Park', email: 'jo@example.com', membership: 'enthusiast', warningCount: 0 },
        actions: []
      };
      var fail = window.__historyFail;
      return new Promise(function (resolve, reject) {
        setTimeout(function () { if (fail) reject(new Error('Could not load that member.')); else resolve(data); }, 400);
      });
    };
  });

  async function openAdmin() {
    await page.evaluate(function () {
      window.__avatarWait = [];
      if (location.hash === '#/admin') location.hash = '#/home';
    });
    await sleep(150);
    await page.evaluate(function () { location.hash = '#/admin'; });
    await page.waitForSelector('#hub-reports-body');
    await page.waitForSelector('#moderation-search');
  }

  // The Admin page does not load hub.js itself; load it so report cards can render.
  await page.evaluate(function () {
    if (window.WBHub) return;
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'hub.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  });
  assert.ok(await page.evaluate(function () { return !!window.WBHub; }), 'hub.js loaded');

  // 1. Stale reports paint.
  await page.evaluate(function () {
    window.__reports = [{
      id: 'r1', postId: 'p1', kind: 'post', createdAt: new Date().toISOString(),
      title: 'Old report', body: 'Old body', authorName: 'Ada Coach', authorRole: 'Trainer',
      authorAvatarPath: 'ada/avatar.jpg', reporterName: 'Jo Park', reporterAvatarPath: 'jo/avatar.jpg'
    }];
  });
  await openAdmin();
  await page.waitForFunction(function () { return window.__avatarWait.length > 0; });
  // A newer Admin render on the same page loads an empty reports list while the first paint still waits.
  await page.evaluate(function () {
    window.__reports = [];
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await page.waitForSelector('#hub-reports-empty', { timeout: 5000 });
  const released = await page.evaluate(function () { return window.__releaseAvatars(); });
  assert.ok(released > 0, 'the first reports paint was waiting on avatar signing');
  await sleep(300);
  const reportsHtml = await page.$eval('#hub-reports-body', (el) => el.innerHTML);
  assert.ok(reportsHtml.indexOf('hub-reports-empty') !== -1, 'a slow older reports paint must not bring back a dismissed report: ' + reportsHtml.slice(0, 200));
  assert.ok(reportsHtml.indexOf('Old report') === -1, 'dismissed report stayed hidden');

  // 2 + 3. Search refresh while opening a member, and the card keeps the list photo.
  await page.evaluate(function () { window.__reports = []; });
  await openAdmin();
  await page.type('#moderation-search', 'jo');
  await page.waitForSelector('[data-mod-pick="m1"]', { timeout: 5000 });
  await page.evaluate(function () {
    window.__memberDelay = 700;
    var box = document.getElementById('moderation-search');
    box.value = 'jo ';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(40); // click before the 200 ms debounce starts the refreshed search
  await page.evaluate(function () { document.querySelector('[data-mod-pick="m1"]').click(); });
  await sleep(1400); // history (400 ms) and the slow search (200 + 700 ms) both finish
  await page.waitForSelector('#moderation-card', { timeout: 5000 });
  const face = await page.$eval('#moderation-card .mod-head', (el) => el.innerHTML);
  assert.ok(face.indexOf('data-avatar-path="jo/avatar.jpg"') !== -1, 'the opened member card keeps the profile image from the member list: ' + face.slice(0, 300));

  // 4. Round 2: a member search still in flight when a member is clicked must not
  //    move focus back to the search box once it finishes.
  await page.evaluate(function () { window.__reports = []; window.__memberDelay = 0; window.__historyFail = false; window.__holdSearch = false; });
  await openAdmin();
  await page.type('#moderation-search', 'jo');
  await page.waitForSelector('[data-mod-pick="m1"]', { timeout: 5000 });
  await page.evaluate(function () {
    window.__holdSearch = true;
    var box = document.getElementById('moderation-search');
    box.value = 'jo ';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(function () { return window.__searchHeld.length > 0; }, { timeout: 5000 });
  await page.evaluate(function () { document.querySelector('[data-mod-pick="m1"]').click(); });
  await page.waitForSelector('#moderation-card', { timeout: 5000 });
  await page.evaluate(function () { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
  const releasedSearch = await page.evaluate(function () { window.__holdSearch = false; return window.__releaseSearch(); });
  assert.ok(releasedSearch > 0, 'the member search was held in flight');
  await sleep(500);
  assert.ok(await page.$('#moderation-card'), 'the member card stays open after the late search finishes');
  const focusAfterLate = await page.evaluate(function () { return document.activeElement ? document.activeElement.id : ''; });
  assert.notStrictEqual(focusAfterLate, 'moderation-search', 'a late member search must not move focus back to the search box');

  // 5. Round 2: if the member history fails, a late search must not clear that error.
  await openAdmin();
  await page.type('#moderation-search', 'jo');
  await page.waitForSelector('[data-mod-pick="m1"]', { timeout: 5000 });
  await page.evaluate(function () {
    window.__holdSearch = true;
    window.__historyFail = true;
    var box = document.getElementById('moderation-search');
    box.value = 'jo ';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForFunction(function () { return window.__searchHeld.length > 0; }, { timeout: 5000 });
  await page.evaluate(function () { document.querySelector('[data-mod-pick="m1"]').click(); });
  await page.waitForSelector('#moderation-error', { timeout: 5000 });
  const errBefore = await page.$eval('#moderation-error', (el) => el.textContent);
  assert.ok(errBefore.indexOf('Could not load that member.') !== -1, 'member load error shown: ' + errBefore);
  await page.evaluate(function () { window.__holdSearch = false; window.__releaseSearch(); });
  await sleep(500);
  const errAfter = await page.$eval('#moderation-error', (el) => el.textContent).catch(() => '');
  assert.ok(errAfter.indexOf('Could not load that member.') !== -1, 'a late search must not clear the member load error: ' + errAfter);
  const focusAfterErr = await page.evaluate(function () { return document.activeElement ? document.activeElement.id : ''; });
  assert.notStrictEqual(focusAfterErr, 'moderation-search', 'a late search must not focus the search box after a member load error');
  await page.evaluate(function () { window.__historyFail = false; });

  assert.deepStrictEqual(errors, [], 'no page errors');
  await browser.close();
  console.log('admin avatar race ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
