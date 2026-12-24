// Custom exercise image shrink, upload, signed URLs, pending retry, and sign-out.
// node tests/exercise-images-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const M = require('../model.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const USER = '11111111-1111-4111-8111-111111111111';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const fileA = '/tmp/wb-ex-image-a.png';
fs.writeFileSync(fileA, png);

const privacy = fs.readFileSync(path.join(__dirname, '../privacy.html'), 'utf8');
assert.ok(privacy.indexOf('Custom images you add to your own exercises are saved privately to your account.') !== -1);
assert.ok(privacy.indexOf('visible to linked clients on workouts you send') !== -1);
assert.ok(privacy.indexOf('linked trainer while sharing is on') !== -1);
assert.ok(privacy.indexOf('when those links end or when the account is deleted') !== -1);
assert.ok(privacy.indexOf('Custom exercise images you add are saved privately to your account.') !== -1);
assert.ok(privacy.indexOf('custom exercise photos') === -1);
assert.ok(privacy.indexOf('not currently uploaded to our servers') === -1);
assert.ok(privacy.indexOf('private custom exercise image storage') !== -1);

(async function () {
  const browser = await pp.launch({ executablePath: process.env.CHROME || '/usr/local/bin/google-chrome', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(page);
  await page.evaluateOnNewDocument(function (userId) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function (imageId, blob) {
        window.__uploads = window.__uploads || [];
        window.__uploads.push({ imageId: imageId, type: blob && blob.type, size: blob && blob.size });
        if (window.__uploadHold) {
          return new Promise(function (resolve, reject) {
            window.__uploadHoldQueue = window.__uploadHoldQueue || [];
            window.__uploadHoldQueue.push({ imageId: imageId, resolve: resolve, reject: reject });
          });
        }
        if (window.__uploadFail || navigator.onLine === false) return Promise.reject(new Error('offline'));
        return Promise.resolve(userId + '/' + imageId + '.webp');
      };
      var tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      api.exerciseImageUrl = function (p) {
        window.__signed = window.__signed || {};
        if (window.__signedMiss) return Promise.resolve('');
        window.__signed[p] = tiny;
        return Promise.resolve(tiny);
      };
      api.exerciseImageUrlSync = function (p) {
        return (window.__signed && window.__signed[p]) || '';
      };
      api.warmExerciseImageUrls = function (paths) {
        var out = {};
        (paths || []).forEach(function (p) {
          out[p] = window.__signedMiss ? '' : tiny;
          window.__signed = window.__signed || {};
          window.__signed[p] = out[p];
        });
        return Promise.resolve(out);
      };
      api.deleteExerciseImage = function (p) {
        window.__deleted = window.__deleted || [];
        window.__deleted.push(p);
        return Promise.resolve([p]);
      };
      api.signOut = function () {
        window.__signedOut = (window.__signedOut || 0) + 1;
        return Promise.resolve();
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch((desc && desc.get && desc.get()) || v);
      }
    });
  }, USER);

  const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  page.on('dialog', function (d) { d.type() === 'prompt' ? d.accept('Image workout') : d.accept(); });

  await page.goto(URL);
  await page.evaluate(function (storageKey) {
    localStorage.removeItem(storageKey);
    localStorage.removeItem('wb.exerciseImagePending.v1');
    return new Promise(function (resolve) {
      var req = indexedDB.deleteDatabase('wb.exercise-images');
      req.onsuccess = req.onerror = req.onblocked = function () { resolve(); };
    });
  }, M.STORAGE_KEY);
  await page.goto(URL + '#/workouts');
  await page.reload();
  await page.waitForSelector('[data-a=new]');

  await page.click('[data-a=new]');
  await page.waitForSelector('[data-a=add]');
  await page.click('[data-a=add]');
  await page.waitForSelector('[data-b=name]');
  await page.click('[data-seg=source][data-v=custom]');
  await page.waitForSelector('#ex-photo');
  await page.type('[data-b=name]', 'Goblet squat');

  const emptyCopy = await page.$eval('.media', function (el) { return el.innerText; });
  assert.ok(emptyCopy.indexOf('Saved privately to your account.') !== -1, emptyCopy);
  assert.ok(emptyCopy.indexOf('Stays on this device only') < 0, emptyCopy);
  assert.ok(!/\bphoto/i.test(emptyCopy), emptyCopy);

  await page.evaluate(function () { window.__uploadHold = true; window.__uploadHoldQueue = []; });
  await (await page.$('#ex-photo')).uploadFile(fileA);
  await page.waitForSelector('.media img');
  await page.waitForSelector('.ex-img-spin .face-spin');
  const uploading = await page.evaluate(function () {
    var spin = document.querySelector('.ex-img-spin .face-spin');
    var box = spin.getBoundingClientRect();
    var wrap = document.querySelector('.ex-img-wrap').getBoundingClientRect();
    var replace = document.querySelector('.wp18b-pair .file-btn');
    var remove = document.querySelector('[data-a=clearphoto]');
    var input = document.getElementById('ex-photo');
    var mute = document.querySelector('.media .mute');
    return {
      w: Math.round(box.width),
      h: Math.round(box.height),
      border: getComputedStyle(spin).borderTopWidth,
      shadow: getComputedStyle(spin).boxShadow,
      bg: getComputedStyle(spin).backgroundColor,
      pointer: getComputedStyle(document.querySelector('.ex-img-spin')).pointerEvents,
      centeredX: Math.abs((box.left + box.width / 2) - (wrap.left + wrap.width / 2)) < 3,
      centeredY: Math.abs((box.top + box.height / 2) - (wrap.top + wrap.height / 2)) < 3,
      mute: mute.textContent,
      muteSize: getComputedStyle(mute).fontSize,
      replaceH: Math.round(replace.getBoundingClientRect().height),
      removeH: Math.round(remove.getBoundingClientRect().height),
      replaceOp: getComputedStyle(replace).opacity,
      removeOp: getComputedStyle(remove).opacity,
      inputDisabled: input.disabled,
      label: spin.getAttribute('aria-label')
    };
  });
  assert.strictEqual(uploading.w, 48);
  assert.strictEqual(uploading.h, 48);
  assert.strictEqual(uploading.border, '4px');
  assert.ok(uploading.shadow.indexOf('rgba(17, 24, 39, 0.35)') !== -1 || uploading.shadow.indexOf('rgba(17,24,39,.35)') !== -1, uploading.shadow);
  assert.strictEqual(uploading.bg, 'rgb(255, 255, 255)');
  assert.strictEqual(uploading.pointer, 'none');
  assert.ok(uploading.centeredX && uploading.centeredY, JSON.stringify(uploading));
  assert.strictEqual(uploading.mute, 'Uploading image…');
  assert.strictEqual(uploading.muteSize, '13px');
  assert.strictEqual(uploading.replaceH, 40);
  assert.strictEqual(uploading.removeH, 40);
  assert.ok(Number(uploading.replaceOp) < 0.5, uploading.replaceOp);
  assert.ok(Number(uploading.removeOp) < 0.5, uploading.removeOp);
  assert.strictEqual(uploading.inputDisabled, true);
  assert.strictEqual(uploading.label, 'Uploading image');

  await page.evaluate(function () {
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
    window.__uploadHoldQueue = [];
  });
  await page.waitForFunction(function () {
    return document.body.innerText.indexOf('Saved privately to your account.') !== -1 && !document.querySelector('.ex-img-spin');
  });
  const savedCopy = await page.$eval('.media', function (el) { return el.innerText; });
  assert.ok(savedCopy.indexOf('Saved privately to your account.') !== -1, savedCopy);
  const uploads = await page.evaluate(function () { return window.__uploads || []; });
  assert.ok(uploads.length >= 1, 'upload starts as soon as an image is picked');
  assert.ok(uploads[0].type === 'image/webp' || uploads[0].type === 'image/jpeg', uploads[0].type);
  assert.ok(uploads[0].size > 0);

  await page.click('[data-a=save]');
  await page.waitForSelector('[data-a=add]');
  const saved = await page.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].items[0]; }, M.STORAGE_KEY);
  assert.strictEqual(saved.media.kind, 'custom');
  assert.ok(saved.media.imagePath && saved.media.imagePath.indexOf(USER + '/') === 0, JSON.stringify(saved.media));
  assert.ok(!JSON.stringify(saved).includes('data:image'));

  await page.goto(URL + '#/play/' + (await page.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].id; }, M.STORAGE_KEY)));
  await page.waitForSelector('.pl-media img');
  const played = await page.$eval('.pl-media img', function (el) { return el.getAttribute('src'); });
  assert.ok(played.indexOf('data:image/png') === 0, played);

  await page.evaluate(function () { location.hash = '#/workouts'; });
  await page.waitForSelector('[data-a=new]');
  await page.evaluate(function () { window.__signedMiss = true; window.__signed = {}; });
  await page.goto(URL + '#/play/' + (await page.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].id; }, M.STORAGE_KEY)));
  await page.waitForSelector('.pl-media img');
  const missPlayer = await page.$eval('.pl-media img', function (el) { return el.getAttribute('src'); });
  assert.ok(missPlayer && missPlayer.indexOf('blob:') === 0, missPlayer);
  const missCarousel = await page.$eval('.pl-ci.cur img', function (el) { return el.getAttribute('src'); });
  assert.ok(missCarousel && missCarousel.indexOf('blob:') === 0, missCarousel);
  await page.evaluate(function () { location.hash = '#/w/' + JSON.parse(localStorage.getItem('wb.data.v1')).workouts[0].id + '/edit'; });
  await page.waitForSelector('[data-a=edit]');
  await page.click('[data-a=edit]');
  await page.waitForSelector('.media img');
  const missEditor = await page.$eval('.media img', function (el) { return el.getAttribute('src'); });
  assert.ok(missEditor && missEditor.indexOf('blob:') === 0, missEditor);
  await page.click('[data-a=cancel]');
  await page.waitForSelector('[data-a=add]');

  // Save during an in-flight upload reuses that upload instead of starting another.
  await page.evaluate(function () {
    window.__signedMiss = false;
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
    window.__uploads = [];
    location.hash = '#/workouts';
  });
  await page.waitForSelector('[data-a=new]');
  await page.click('[data-a=new]');
  await page.waitForSelector('[data-a=add]');
  await page.click('[data-a=add]');
  await page.waitForSelector('[data-b=name]');
  await page.click('[data-seg=source][data-v=custom]');
  await page.waitForSelector('#ex-photo');
  await page.type('[data-b=name]', 'Held squat');
  await (await page.$('#ex-photo')).uploadFile(fileA);
  await page.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await page.click('[data-a=save]');
  await wait(200);
  assert.strictEqual(await page.evaluate(function () { return (window.__uploads || []).length; }), 1, 'Save mid-upload does not start a second upload');
  await page.evaluate(function () {
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
    window.__uploadHoldQueue = [];
  });
  await page.waitForSelector('[data-a=add]');
  assert.strictEqual(await page.evaluate(function () { return (window.__uploads || []).length; }), 1, 'Save still uses the one in-flight upload');
  const held = await page.evaluate(function (k) {
    return JSON.parse(localStorage.getItem(k)).workouts.filter(function (w) { return w.name === 'Image workout' || true; })[0].items.filter(function (it) { return it.name === 'Held squat'; })[0];
  }, M.STORAGE_KEY);
  assert.ok(held && held.media && held.media.imagePath, JSON.stringify(held));

  // Pending queue: failed upload stays local and retries when asked.
  await page.evaluate(function () { window.__signedMiss = false; window.__uploadFail = true; location.hash = '#/workouts'; });
  await page.waitForSelector('[data-a=new]');
  await page.click('[data-a=new]');
  await page.waitForSelector('[data-a=add]');
  await page.click('[data-a=add]');
  await page.waitForSelector('[data-b=name]');
  await page.click('[data-seg=source][data-v=custom]');
  await page.waitForSelector('#ex-photo');
  await page.type('[data-b=name]', 'Pending press');
  await (await page.$('#ex-photo')).uploadFile(fileA);
  await page.waitForSelector('.media img');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  const pending = await page.evaluate(function () { return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]'); });
  assert.ok(pending.length >= 1, 'a failed upload stays queued');
  await page.click('[data-a=save]');
  await page.waitForSelector('[data-a=add]');

  await page.evaluate(function () { window.__uploadFail = false; });
  await page.evaluate(function () { return window.WBAuth && true; });
  await page.evaluate(function () {
    // Retry through the same flush path sign-out uses.
    return new Promise(function (resolve) {
      var ev = new Event('online');
      window.dispatchEvent(ev);
      setTimeout(resolve, 400);
    });
  });
  await wait(500);
  const afterRetry = await page.evaluate(function () { return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]'); });
  assert.strictEqual(afterRetry.length, 0, 'pending uploads retry when the device is back online');

  // Sign-out with no pending uploads proceeds immediately.
  await page.click('#account-me');
  await page.waitForSelector('#account-menu:not([hidden])');
  await page.click('[data-menu=signout]');
  await page.waitForFunction(function () { return (window.__signedOut || 0) >= 1 || location.hash.indexOf('signin') !== -1 || location.search.indexOf('wbout=1') !== -1; });

  // Fresh page for pending sign-out spinner and offline fallback.
  const page2 = await browser.newPage();
  page2.on('pageerror', function (err) { errors.push(String(err)); });
  await page2.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(page2);
  await page2.evaluateOnNewDocument(function (userId) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function (imageId) {
        if (window.__uploadHold) {
          return new Promise(function (resolve) {
            window.__uploadHoldQueue = window.__uploadHoldQueue || [];
            window.__uploadHoldQueue.push({ imageId: imageId, resolve: resolve });
          });
        }
        if (window.__uploadFail) return Promise.reject(new Error('offline'));
        return Promise.resolve(userId + '/' + imageId + '.webp');
      };
      var tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      api.exerciseImageUrl = function () { return Promise.resolve(tiny); };
      api.exerciseImageUrlSync = function () { return ''; };
      api.warmExerciseImageUrls = function (paths) {
        var out = {};
        (paths || []).forEach(function (p) { out[p] = tiny; });
        return Promise.resolve(out);
      };
      api.deleteExerciseImage = function (p) { return Promise.resolve([p]); };
      api.signOut = function () { window.__signedOut = (window.__signedOut || 0) + 1; return Promise.resolve(); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch((desc && desc.get && desc.get()) || v);
      }
    });
  }, USER);
  page2.on('dialog', function (d) { d.type() === 'prompt' ? d.accept('Image workout') : d.accept(); });
  await page2.goto(URL + '#/workouts');
  await page2.waitForSelector('[data-a=new]');
  await page2.evaluate(function () {
    localStorage.setItem('wb.exerciseImagePending.v1', JSON.stringify([{ imageId: 'img_pending', imageKey: 'img_pending' }]));
    return WBMedia.put('img_pending', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }));
  });
  await page2.evaluate(function () { window.__uploadHold = true; window.__uploadHoldQueue = []; });
  await page2.click('#account-me');
  await page2.waitForSelector('#account-menu:not([hidden])');
  await page2.click('[data-menu=signout]');
  await page2.waitForSelector('#img-signout');
  const flush = await page2.evaluate(function () {
    var modal = document.getElementById('img-signout');
    var card = modal.querySelector('.card');
    var spin = modal.querySelector('.face-spin');
    var box = card.getBoundingClientRect();
    var spinBox = spin.getBoundingClientRect();
    return {
      bg: getComputedStyle(modal).backgroundColor,
      w: Math.round(box.width),
      radius: getComputedStyle(card).borderRadius,
      heading: modal.querySelector('h2').textContent,
      body: modal.querySelector('p').textContent,
      spinW: Math.round(spinBox.width),
      spinH: Math.round(spinBox.height),
      spinBorder: getComputedStyle(spin).borderTopWidth,
      buttons: modal.querySelectorAll('button').length,
      label: spin.getAttribute('aria-label')
    };
  });
  assert.strictEqual(flush.bg, 'rgba(17, 24, 39, 0.45)');
  assert.strictEqual(flush.w, 350);
  assert.strictEqual(flush.radius, '4px');
  assert.strictEqual(flush.heading, 'Finishing image upload…');
  assert.strictEqual(flush.body, 'Saving your custom exercise image to your account before signing out.');
  assert.strictEqual(flush.spinW, 64);
  assert.strictEqual(flush.spinH, 64);
  assert.strictEqual(flush.spinBorder, '6px');
  assert.strictEqual(flush.buttons, 0);
  assert.strictEqual(flush.label, 'Finishing image upload');

  await page2.evaluate(function () {
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
  });
  await page2.waitForFunction(function () { return (window.__signedOut || 0) >= 1 || !document.getElementById('img-signout'); });

  const page3 = await browser.newPage();
  page3.on('pageerror', function (err) { errors.push(String(err)); });
  await page3.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(page3);
  await page3.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function () { return Promise.reject(new Error('offline')); };
      api.signOut = function () { window.__signedOut = (window.__signedOut || 0) + 1; return Promise.resolve(); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch((desc && desc.get && desc.get()) || v);
      }
    });
  });
  page3.on('dialog', function (d) { d.type() === 'prompt' ? d.accept('Image workout') : d.accept(); });
  await page3.goto(URL + '#/workouts');
  await page3.waitForSelector('[data-a=new]');
  await page3.evaluate(function () {
    localStorage.setItem('wb.exerciseImagePending.v1', JSON.stringify([{ imageId: 'img_off', imageKey: 'img_off' }]));
    return WBMedia.put('img_off', new Blob([new Uint8Array([9])], { type: 'image/webp' }));
  });
  await page3.click('#account-me');
  await page3.waitForSelector('#account-menu:not([hidden])');
  await page3.click('[data-menu=signout]');
  await page3.waitForSelector('#img-signout .anyway');
  const offline = await page3.evaluate(function () {
    var modal = document.getElementById('img-signout');
    var cancel = modal.querySelector('.cancel');
    var anyway = modal.querySelector('.anyway');
    var c = cancel.getBoundingClientRect();
    var a = anyway.getBoundingClientRect();
    return {
      heading: modal.querySelector('h2').textContent,
      body: modal.querySelector('p').textContent,
      cancel: cancel.textContent,
      anyway: anyway.textContent,
      cancelW: Math.round(c.width),
      cancelH: Math.round(c.height),
      anywayW: Math.round(a.width),
      anywayH: Math.round(a.height),
      cancelBg: getComputedStyle(cancel).backgroundColor,
      cancelColor: getComputedStyle(cancel).color,
      anywayBg: getComputedStyle(anyway).backgroundColor,
      anywayColor: getComputedStyle(anyway).color,
      radius: getComputedStyle(cancel).borderRadius,
      gap: Math.round(a.left - c.right)
    };
  });
  assert.strictEqual(offline.heading, 'Can’t upload image while offline');
  assert.strictEqual(offline.body, '1 custom exercise image hasn’t synced yet. If you sign out now, it will be removed from this device without being saved to your account.');
  assert.strictEqual(offline.cancel, 'Cancel');
  assert.strictEqual(offline.anyway, 'Sign out anyway');
  assert.strictEqual(offline.cancelW, 153);
  assert.strictEqual(offline.cancelH, 40);
  assert.strictEqual(offline.anywayW, 153);
  assert.strictEqual(offline.anywayH, 40);
  assert.strictEqual(offline.cancelBg, 'rgb(219, 234, 254)');
  assert.strictEqual(offline.cancelColor, 'rgb(17, 24, 39)');
  assert.strictEqual(offline.anywayBg, 'rgb(220, 38, 38)');
  assert.strictEqual(offline.anywayColor, 'rgb(255, 255, 255)');
  assert.strictEqual(offline.radius, '4px');
  assert.strictEqual(offline.gap, 12);

  await page3.click('#img-signout .cancel');
  await page3.waitForFunction(function () { return !document.getElementById('img-signout'); });
  assert.strictEqual(await page3.evaluate(function () { return window.__signedOut || 0; }), 0);

  await page3.click('#account-me');
  await page3.waitForSelector('#account-menu:not([hidden])');
  await page3.click('[data-menu=signout]');
  await page3.waitForSelector('#img-signout .anyway');
  await page3.click('#img-signout .anyway');
  await page3.waitForFunction(function () { return (window.__signedOut || 0) >= 1; });

  // Bugbot fixes: pending retries, replacement deletes, data URL migration,
  // blocked uploads, abandoned in-flight files, signed URL fallback, awaited migration.
  const page4 = await browser.newPage();
  page4.on('pageerror', function (err) { errors.push(String(err)); });
  await page4.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(page4);
  await page4.evaluateOnNewDocument(function (userId) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function (imageId, blob) {
        window.__uploads = window.__uploads || [];
        window.__uploads.push({ imageId: imageId, type: blob && blob.type, size: blob && blob.size });
        if (sessionStorage.getItem('wb.testHold') === '1') window.__uploadHold = true;
        if (window.__uploadHold) {
          return new Promise(function (resolve, reject) {
            window.__uploadHoldQueue = window.__uploadHoldQueue || [];
            window.__uploadHoldQueue.push({ imageId: imageId, resolve: resolve, reject: reject });
          });
        }
        if (window.__uploadFail) return Promise.reject(new Error('offline'));
        return Promise.resolve(userId + '/' + imageId + '.webp');
      };
      var tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      api.exerciseImageUrl = function (p) {
        window.__signed = window.__signed || {};
        if (window.__brokenSigned) return Promise.resolve(window.__brokenSigned);
        window.__signed[p] = tiny;
        return Promise.resolve(tiny);
      };
      api.exerciseImageUrlSync = function (p) {
        if (window.__brokenSigned) return window.__brokenSigned;
        return (window.__signed && window.__signed[p]) || '';
      };
      api.warmExerciseImageUrls = function (paths) {
        var out = {};
        (paths || []).forEach(function (p) {
          out[p] = window.__brokenSigned || tiny;
          window.__signed = window.__signed || {};
          window.__signed[p] = out[p];
        });
        return Promise.resolve(out);
      };
      api.deleteExerciseImage = function (p) {
        window.__deleted = window.__deleted || [];
        window.__deleted.push(p);
        return Promise.resolve([p]);
      };
      api.signOut = function () {
        window.__signedOut = (window.__signedOut || 0) + 1;
        return Promise.resolve();
      };
      api.myHistory = function () {
        return Promise.resolve(window.__wbHistoryPayload || { sets: [], sessions: [], exercises: [] });
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch(v);
      }
    });
  }, USER);
  page4.on('dialog', function (d) { d.type() === 'prompt' ? d.accept('Bugbot workout') : d.accept(); });
  await page4.goto(URL);
  await page4.evaluate(function (storageKey) {
    localStorage.removeItem(storageKey);
    localStorage.removeItem('wb.exerciseImagePending.v1');
    return new Promise(function (resolve) {
      var req = indexedDB.deleteDatabase('wb.exercise-images');
      req.onsuccess = req.onerror = req.onblocked = function () { resolve(); };
    });
  }, M.STORAGE_KEY);
  await page4.goto(URL + '#/workouts');
  await page4.reload();
  await page4.waitForSelector('[data-a=new]');

  // 1. Leaving the editor after a failed upload keeps the pending retry.
  await page4.evaluate(function () { window.__uploadFail = true; });
  await page4.click('[data-a=new]');
  await page4.waitForSelector('[data-a=add]');
  await page4.click('[data-a=add]');
  await page4.waitForSelector('[data-b=name]');
  await page4.click('[data-seg=source][data-v=custom]');
  await page4.waitForSelector('#ex-photo');
  await page4.type('[data-b=name]', 'Retry squat');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]');
  await page4.evaluate(function () { location.hash = '#/workouts'; });
  await page4.waitForSelector('[data-a=new]');
  const keptPending = await page4.evaluate(function () { return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]'); });
  assert.ok(keptPending.length >= 1, 'leaving the editor keeps a pending retry for a saved image');

  // 2. Replacing a saved image deletes the previous local and remote copies.
  await page4.evaluate(function () { window.__uploadFail = false; window.__deleted = []; });
  await page4.evaluate(function () {
    window.dispatchEvent(new Event('online'));
  });
  await page4.waitForFunction(function () {
    return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]').length === 0;
  });
  const beforeReplace = await page4.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].items[0]; }, M.STORAGE_KEY);
  assert.ok(beforeReplace.media && beforeReplace.media.imagePath, JSON.stringify(beforeReplace));
  await page4.evaluate(function (k) {
    location.hash = '#/w/' + JSON.parse(localStorage.getItem(k)).workouts[0].id + '/edit';
  }, M.STORAGE_KEY);
  await page4.waitForSelector('[data-a=edit]');
  await page4.click('[data-a=edit]');
  await page4.waitForSelector('#ex-photo');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]');
  const afterReplace = await page4.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].items[0]; }, M.STORAGE_KEY);
  assert.ok(afterReplace.media.imagePath && afterReplace.media.imagePath !== beforeReplace.media.imagePath, JSON.stringify(afterReplace.media));
  const deletedAfterReplace = await page4.evaluate(function () { return window.__deleted || []; });
  assert.ok(deletedAfterReplace.indexOf(beforeReplace.media.imagePath) !== -1, JSON.stringify(deletedAfterReplace));

  // Bugbot round on d6923c1.
  async function openFirstEdit() {
    await page4.evaluate(function (k) {
      window.__deleted = [];
      location.hash = '#/w/' + JSON.parse(localStorage.getItem(k)).workouts[0].id + '/edit';
    }, M.STORAGE_KEY);
    await page4.waitForSelector('[data-a=edit]');
    await page4.click('[data-a=edit]');
    await page4.waitForSelector('#ex-photo');
  }
  function firstItem() {
    return page4.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].items[0]; }, M.STORAGE_KEY);
  }
  function localHas(key) {
    return page4.evaluate(function (k) {
      return new Promise(function (resolve) {
        var req = indexedDB.open('wb.exercise-images');
        req.onsuccess = function () {
          var get = req.result.transaction('images', 'readonly').objectStore('images').get(k);
          get.onsuccess = function () { resolve(!!get.result); };
          get.onerror = function () { resolve(false); };
        };
        req.onerror = function () { resolve(false); };
      });
    }, key);
  }
  async function failNextShrink() {
    await page4.evaluate(function () {
      if (!window.__origShrink) window.__origShrink = WBMedia.shrink;
      WBMedia.shrink = function () { return Promise.reject(new Error('bad image')); };
    });
  }
  async function restoreShrink() {
    await page4.evaluate(function () { if (window.__origShrink) WBMedia.shrink = window.__origShrink; });
  }

  // 1a. A replacement that fails to prepare keeps the saved image when Save is tapped.
  const savedBeforeFail = await firstItem();
  assert.ok(savedBeforeFail.media && savedBeforeFail.media.imagePath, JSON.stringify(savedBeforeFail));
  await openFirstEdit();
  await failNextShrink();
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await wait(400);
  await restoreShrink();
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]');
  await wait(300);
  const afterFailedReplace = await firstItem();
  const deletedFailedReplace = await page4.evaluate(function () { return window.__deleted || []; });
  assert.strictEqual(afterFailedReplace.media && afterFailedReplace.media.imageKey, savedBeforeFail.media.imageKey, 'failed replacement keeps the saved image: ' + JSON.stringify(afterFailedReplace.media));
  assert.strictEqual(afterFailedReplace.media && afterFailedReplace.media.imagePath, savedBeforeFail.media.imagePath, JSON.stringify(afterFailedReplace.media));
  assert.strictEqual(deletedFailedReplace.indexOf(savedBeforeFail.media.imagePath), -1, JSON.stringify(deletedFailedReplace));
  assert.ok(await localHas(savedBeforeFail.media.imageKey), 'failed replacement keeps the saved local copy');

  // 1b. While a replacement is preparing, Save is disabled and does nothing. Once stored (upload still held), Save works right away.
  await openFirstEdit();
  await page4.evaluate(function () {
    if (!window.__origShrink) window.__origShrink = WBMedia.shrink;
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
    WBMedia.shrink = function (file) {
      return new Promise(function (resolve, reject) {
        window.__resolveShrink = function () { window.__origShrink(file).then(resolve, reject); };
        window.__rejectShrink = reject;
      });
    };
  });
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return typeof window.__resolveShrink === 'function'; });
  assert.strictEqual(await page4.$eval('[data-a=save]', function (el) { return el.disabled; }), true, 'Save is disabled while the image is preparing');
  await page4.$eval('[data-a=save]', function (el) { el.click(); });
  await wait(300);
  assert.ok(await page4.$('[data-b=name]'), 'clicking Save while preparing does not save or leave the editor');
  const duringPrep = await firstItem();
  assert.strictEqual(duringPrep.media && duringPrep.media.imageKey, savedBeforeFail.media.imageKey, JSON.stringify(duringPrep.media));
  await page4.evaluate(function () { window.__resolveShrink(); window.__resolveShrink = null; });
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await restoreShrink();
  assert.strictEqual(await page4.$eval('[data-a=save]', function (el) { return el.disabled; }), false, 'Save is enabled once the image is stored, even while the upload runs');
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]', { timeout: 3000 });
  const afterPrepSave = await firstItem();
  const deletedPrepSave = await page4.evaluate(function () { return window.__deleted || []; });
  assert.ok(afterPrepSave.media && afterPrepSave.media.imageKey !== savedBeforeFail.media.imageKey, 'Save stores the replacement: ' + JSON.stringify(afterPrepSave.media));
  assert.ok(deletedPrepSave.indexOf(savedBeforeFail.media.imagePath) !== -1, 'the replaced image is dropped on Save: ' + JSON.stringify(deletedPrepSave));
  // Sign out right after: waits for the held upload and finishes it.
  await page4.evaluate(function (k) {
    window.__signedOut = 0;
    sessionStorage.removeItem('wb.testSnap2');
    var origRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (this === localStorage && key === k && !sessionStorage.getItem('wb.testSnap2')) {
        try { sessionStorage.setItem('wb.testSnap2', localStorage.getItem(k) || ''); } catch (e) {}
      }
      return origRemove.apply(this, arguments);
    };
  }, M.STORAGE_KEY);
  await page4.click('#account-me');
  await page4.waitForSelector('#account-menu:not([hidden])');
  await page4.click('[data-menu=signout]');
  await page4.waitForSelector('#img-signout');
  await wait(300);
  assert.strictEqual(await page4.evaluate(function () { return window.__signedOut || 0; }), 0, 'sign-out waits for the held upload');
  await releaseHeld(page4);
  await page4.waitForFunction(function () { return !!sessionStorage.getItem('wb.testSnap2'); }, { timeout: 15000 });
  let prepSnap = null;
  for (let n = 0; n < 40 && !prepSnap; n++) {
    try { prepSnap = await page4.evaluate(function () { return sessionStorage.getItem('wb.testSnap2'); }); } catch (e) {}
    if (!prepSnap) await wait(250);
  }
  const prepSnapItem = JSON.parse(prepSnap).workouts[0].items[0];
  assert.ok(prepSnapItem.media && prepSnapItem.media.imagePath, 'sign-out finished the held upload: ' + JSON.stringify(prepSnapItem.media));
  await page4.evaluate(function (k, snap) {
    localStorage.setItem(k, snap);
    sessionStorage.removeItem('wb.testSnap2');
  }, M.STORAGE_KEY, prepSnap);
  await page4.goto(URL + '#/workouts');
  await page4.reload();
  await page4.waitForSelector('[data-a=new]');

  // 1d. A replacement that fails while preparing puts back an earlier unsaved pick; Save then drops only the originally saved image.
  const savedBeforeChain = await firstItem();
  await openFirstEdit();
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForSelector('.media img');
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  await failNextShrink();
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await wait(400);
  await restoreShrink();
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]');
  await page4.waitForFunction(function (k) {
    var it = JSON.parse(localStorage.getItem(k)).workouts[0].items[0];
    return it.media && it.media.imagePath;
  }, {}, M.STORAGE_KEY);
  const afterChain = await firstItem();
  const deletedChain = await page4.evaluate(function () { return window.__deleted || []; });
  assert.ok(afterChain.media && afterChain.media.imageKey !== savedBeforeChain.media.imageKey, 'the earlier unsaved pick is kept: ' + JSON.stringify(afterChain.media));
  assert.ok(deletedChain.indexOf(savedBeforeChain.media.imagePath) !== -1, 'the originally saved image is dropped on Save: ' + JSON.stringify(deletedChain));
  assert.strictEqual(deletedChain.indexOf(afterChain.media.imagePath), -1, JSON.stringify(deletedChain));
  assert.ok(await localHas(afterChain.media.imageKey), 'the kept pick stays on this device');

  // 1e. Picking a second replacement after an unsaved first replacement cleans up the first replacement.
  await openFirstEdit();
  const uploadsBefore = await page4.evaluate(function () { return (window.__uploads || []).length; });
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForSelector('.media img');
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  const firstPickId = await page4.evaluate(function (n) { return window.__uploads[n].imageId; }, uploadsBefore);
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function (id) {
    return (window.__deleted || []).indexOf('11111111-1111-4111-8111-111111111111/' + id + '.webp') !== -1;
  }, {}, firstPickId);
  assert.ok(!(await localHas(firstPickId)), 'the abandoned first replacement is removed from this device');
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  await page4.click('[data-a=cancel]');
  await page4.waitForSelector('[data-a=add]');
  await wait(300);

  // 1f. An upload rejection after the image is stored does not roll back the saved image or delete its local copy.
  await page4.evaluate(function () {
    window.__deleted = [];
    window.__origUpload = WBAuth.uploadExerciseImage;
    WBAuth.uploadExerciseImage = function () { throw new Error('upload crashed'); };
  });
  await openFirstEdit();
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForSelector('.media img');
  await wait(400);
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]');
  await wait(400);
  await page4.evaluate(function () { WBAuth.uploadExerciseImage = window.__origUpload; });
  const afterUploadThrow = await firstItem();
  assert.ok(afterUploadThrow.media && afterUploadThrow.media.imageKey && !afterUploadThrow.media.imagePath, JSON.stringify(afterUploadThrow.media));
  assert.ok(await localHas(afterUploadThrow.media.imageKey), 'an upload rejection keeps the stored local copy');
  const pendingAfterThrow = await page4.evaluate(function (key) {
    return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]').some(function (row) { return row.imageKey === key; });
  }, afterUploadThrow.media.imageKey);
  assert.ok(pendingAfterThrow, 'an upload rejection keeps the pending retry row');
  await page4.evaluate(function () { window.dispatchEvent(new Event('online')); });
  await page4.waitForFunction(function (k) {
    var it = JSON.parse(localStorage.getItem(k)).workouts[0].items[0];
    return it.media && it.media.imagePath;
  }, {}, M.STORAGE_KEY);

  // 3. Remove image after a replacement uploaded deletes that unused upload; Cancel keeps the saved image.
  const savedBeforeRemove = await firstItem();
  await openFirstEdit();
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForSelector('.media img');
  await page4.waitForFunction(function () { return document.body.innerText.indexOf('Uploading image') < 0; });
  await page4.click('[data-a=clearphoto]');
  await page4.waitForFunction(function (k) {
    return (window.__deleted || []).some(function (pth) { return pth !== k; });
  }, {}, savedBeforeRemove.media.imagePath);
  const deletedOnRemove = await page4.evaluate(function () { return window.__deleted || []; });
  assert.strictEqual(deletedOnRemove.indexOf(savedBeforeRemove.media.imagePath), -1, 'Remove does not delete the saved image before Save: ' + JSON.stringify(deletedOnRemove));
  await page4.click('[data-a=cancel]');
  await page4.waitForSelector('[data-a=add]');
  await wait(200);
  const afterRemoveCancel = await firstItem();
  const deletedAfterRemoveCancel = await page4.evaluate(function () { return window.__deleted || []; });
  assert.strictEqual(afterRemoveCancel.media && afterRemoveCancel.media.imagePath, savedBeforeRemove.media.imagePath, 'Cancel after Remove keeps the saved image: ' + JSON.stringify(afterRemoveCancel.media));
  assert.strictEqual(deletedAfterRemoveCancel.indexOf(savedBeforeRemove.media.imagePath), -1, JSON.stringify(deletedAfterRemoveCancel));

  // 5. Cancel during an in-flight upload deletes the remote object once it finishes.
  await page4.evaluate(function (k) {
    window.__deleted = [];
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
    location.hash = '#/w/' + JSON.parse(localStorage.getItem(k)).workouts[0].id + '/edit';
  }, M.STORAGE_KEY);
  await page4.waitForSelector('[data-a=add]');
  await page4.click('[data-a=add]');
  await page4.waitForSelector('[data-b=name]');
  await page4.click('[data-seg=source][data-v=custom]');
  await page4.waitForSelector('#ex-photo');
  await page4.type('[data-b=name]', 'Abandoned row');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  const heldId = await page4.evaluate(function () { return window.__uploadHoldQueue[0].imageId; });
  await page4.click('[data-a=cancel]');
  await page4.waitForSelector('[data-a=add]');
  await page4.evaluate(function () {
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
    window.__uploadHoldQueue = [];
  });
  await page4.waitForFunction(function (id) {
    return (window.__deleted || []).indexOf('11111111-1111-4111-8111-111111111111/' + id + '.webp') !== -1;
  }, {}, heldId);

  // 6. A cached signed URL that fails falls back to the local IndexedDB image.
  await page4.evaluate(function () { window.__brokenSigned = 'http://127.0.0.1:8787/missing-exercise-image.png'; });
  await page4.goto(URL + '#/play/' + (await page4.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].id; }, M.STORAGE_KEY)));
  await page4.waitForSelector('.pl-media img');
  await page4.waitForFunction(function () {
    var img = document.querySelector('.pl-media img');
    return img && img.getAttribute('src') && img.getAttribute('src').indexOf('blob:') === 0;
  });
  const brokenPlayer = await page4.$eval('.pl-media img', function (el) { return el.getAttribute('src'); });
  assert.ok(brokenPlayer && brokenPlayer.indexOf('blob:') === 0, brokenPlayer);

  function releaseHeld(pg) {
    return pg.evaluate(function () {
      window.__uploadHold = false;
      (window.__uploadHoldQueue || []).forEach(function (row) {
        row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
      });
      window.__uploadHoldQueue = [];
    });
  }
  async function openNewCustom(pg, name) {
    await pg.click('[data-a=add]');
    await pg.waitForSelector('[data-b=name]');
    await pg.click('[data-seg=source][data-v=custom]');
    await pg.waitForSelector('#ex-photo');
    await pg.type('[data-b=name]', name);
  }
  function itemByName(pg, name) {
    return pg.evaluate(function (k, n) {
      var items = JSON.parse(localStorage.getItem(k)).workouts[0].items;
      return items.filter(function (it) { return it.name === n; })[0] || null;
    }, M.STORAGE_KEY, name);
  }

  // History fallback replaces the failed signed image instead of stacking a second picture.
  const historyItem = await page4.evaluate(function (k) { return JSON.parse(localStorage.getItem(k)).workouts[0].items[0]; }, M.STORAGE_KEY);
  await page4.evaluate(function (item) {
    window.__wbHistoryPayload = {
      sets: [{
        sessionId: 'img-hist', localDate: '2026-12-20', startedAt: Date.now(), workoutName: 'Bugbot workout',
        exerciseName: item.name, personalExerciseId: item.id, stableKey: item.id, mode: 'reps',
        setNumber: 1, status: 'completed', displayUnit: 'lb', plannedReps: 5, actualReps: 5,
        plannedWeightKg: 40, actualWeightKg: 40, removed: false, plannedBodyweight: false, actualBodyweight: false,
        actualLaps: [], actualEvents: []
      }],
      sessions: [{ id: 'img-hist', localDate: '2026-12-20', startedAt: Date.now(), workoutName: 'Bugbot workout' }],
      exercises: []
    };
  }, historyItem);
  await page4.goto(URL + '#/tracking');
  await page4.waitForSelector('#history-by-exercise');
  await page4.click('#history-by-exercise');
  await page4.waitForSelector('.hx-thumb.is-upload img');
  await page4.waitForFunction(function () {
    var imgs = document.querySelectorAll('.hx-thumb.is-upload img');
    return imgs.length === 1 && imgs[0].getAttribute('src') && imgs[0].getAttribute('src').indexOf('blob:') === 0;
  });
  await wait(300);
  const historyFallback = await page4.evaluate(function () {
    var thumbs = document.querySelectorAll('.hx-thumb.is-upload');
    var imgs = document.querySelectorAll('.hx-thumb.is-upload img');
    return { thumbs: thumbs.length, count: imgs.length, src: imgs[0] ? imgs[0].getAttribute('src') : '' };
  });
  assert.strictEqual(historyFallback.count, 1, JSON.stringify(historyFallback));
  assert.ok(historyFallback.src.indexOf('blob:') === 0, historyFallback.src);

  // Save while the upload is still running saves right away and keeps the image through later navigation.
  await page4.evaluate(function (k) {
    window.__brokenSigned = '';
    window.__wbHistoryPayload = null;
    window.__deleted = [];
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
    location.hash = '#/w/' + JSON.parse(localStorage.getItem(k)).workouts[0].id + '/edit';
  }, M.STORAGE_KEY);
  await page4.waitForSelector('[data-a=add]');
  await openNewCustom(page4, 'Saved while leaving');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]', { timeout: 3000 });
  const savedEarly = await itemByName(page4, 'Saved while leaving');
  assert.ok(savedEarly && savedEarly.media && savedEarly.media.kind === 'custom' && savedEarly.media.imageKey, 'Save stores the exercise before the upload finishes: ' + JSON.stringify(savedEarly));
  await page4.evaluate(function () { location.hash = '#/workouts'; });
  await page4.waitForSelector('[data-a=new]');
  await releaseHeld(page4);
  await wait(400);
  assert.strictEqual(await page4.evaluate(function () { return location.hash; }), '#/workouts', 'finishing the upload does not move the user');
  assert.ok(!(await page4.$('[data-b=name]')), 'finishing the upload does not reopen the editor');
  await page4.waitForFunction(function (k) {
    var items = JSON.parse(localStorage.getItem(k)).workouts[0].items;
    return items.some(function (it) { return it.name === 'Saved while leaving' && it.media && it.media.imagePath; });
  }, {}, M.STORAGE_KEY);
  const leftDuringSave = await itemByName(page4, 'Saved while leaving');
  const deletedAfterLeft = await page4.evaluate(function () { return window.__deleted || []; });
  assert.ok(leftDuringSave.media.imagePath, JSON.stringify(leftDuringSave));
  assert.strictEqual(deletedAfterLeft.indexOf(leftDuringSave.media.imagePath), -1, JSON.stringify(deletedAfterLeft));
  const keptLocal = await page4.evaluate(function (key) {
    return new Promise(function (resolve) {
      var req = indexedDB.open('wb.exercise-images');
      req.onsuccess = function () {
        var db = req.result;
        var names = Array.prototype.slice.call(db.objectStoreNames);
        if (!names.length) { resolve(false); return; }
        var tx = db.transaction(names[0], 'readonly');
        var get = tx.objectStore(names[0]).get(key);
        get.onsuccess = function () { resolve(!!get.result); };
        get.onerror = function () { resolve(false); };
      };
      req.onerror = function () { resolve(false); };
    });
  }, leftDuringSave.media.imageKey);
  assert.ok(keptLocal, 'the local copy stays on this device after leaving');
  await page4.evaluate(function (k) {
    location.hash = '#/w/' + JSON.parse(localStorage.getItem(k)).workouts[0].id + '/edit';
  }, M.STORAGE_KEY);
  await page4.waitForSelector('[data-a=add]');
  await page4.click('[data-a=add]');
  await page4.waitForSelector('[data-b=name]');
  const nextEditorName = await page4.$eval('[data-b=name]', function (el) { return el.value; });
  assert.strictEqual(nextEditorName, '', 'the next editor starts blank');
  await page4.click('[data-a=cancel]');
  await page4.waitForSelector('[data-a=add]');

  // Two saves in a row while both uploads are running keep both images and fill in both paths.
  await page4.evaluate(function () {
    window.__deleted = [];
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
  });
  await openNewCustom(page4, 'Back to back A');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]', { timeout: 3000 });
  await openNewCustom(page4, 'Back to back B');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 2; });
  await page4.click('[data-a=save]');
  await page4.waitForSelector('[data-a=add]', { timeout: 3000 });
  await releaseHeld(page4);
  await page4.waitForFunction(function (k) {
    var items = JSON.parse(localStorage.getItem(k)).workouts[0].items;
    return ['Back to back A', 'Back to back B'].every(function (n) {
      return items.some(function (it) { return it.name === n && it.media && it.media.imagePath; });
    });
  }, {}, M.STORAGE_KEY);
  const btbA = await itemByName(page4, 'Back to back A');
  const btbB = await itemByName(page4, 'Back to back B');
  assert.notStrictEqual(btbA.media.imagePath, btbB.media.imagePath, 'each save keeps its own image');
  const deletedBtb = await page4.evaluate(function () { return window.__deleted || []; });
  assert.strictEqual(deletedBtb.indexOf(btbA.media.imagePath), -1, JSON.stringify(deletedBtb));
  assert.strictEqual(deletedBtb.indexOf(btbB.media.imagePath), -1, JSON.stringify(deletedBtb));

  // Save right after picking, before the image is shrunk, still keeps the image; sign-out right after waits for it.
  await page4.evaluate(function () {
    window.__deleted = [];
    window.__signedOut = 0;
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
  });
  await openNewCustom(page4, 'Quick save');
  await (await page4.$('#ex-photo')).uploadFile(fileA);
  // Save waits only until the image is stored on this device; the upload is still held.
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await page4.$eval('[data-a=save]', function (el) { el.click(); });
  await page4.waitForSelector('[data-a=add]', { timeout: 3000 });
  const quick = await itemByName(page4, 'Quick save');
  assert.ok(quick && quick.media && quick.media.imageKey, 'quick Save keeps the picked image: ' + JSON.stringify(quick));
  // Sign-out wipes this device afterwards, so keep a copy of the saved workouts as they are wiped.
  await page4.evaluate(function (k) {
    window.__snap = null;
    sessionStorage.removeItem('wb.testSnap');
    window.__deleted = [];
    var origClear = Storage.prototype.clear;
    var origRemove = Storage.prototype.removeItem;
    Storage.prototype.clear = function () {
      if (this === localStorage && !window.__snap) window.__snap = { data: localStorage.getItem(k), deleted: (window.__deleted || []).slice() };
      try { sessionStorage.setItem('wb.testSnap', JSON.stringify(window.__snap)); } catch (e) {}
      return origClear.apply(this, arguments);
    };
    Storage.prototype.removeItem = function (key) {
      if (this === localStorage && key === k && !window.__snap) window.__snap = { data: localStorage.getItem(k), deleted: (window.__deleted || []).slice() };
      try { sessionStorage.setItem('wb.testSnap', JSON.stringify(window.__snap)); } catch (e) {}
      return origRemove.apply(this, arguments);
    };
  }, M.STORAGE_KEY);
  await page4.click('#account-me');
  await page4.waitForSelector('#account-menu:not([hidden])');
  await page4.click('[data-menu=signout]');
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1 || !!document.getElementById('img-signout'); });
  await wait(300);
  assert.strictEqual(await page4.evaluate(function () { return window.__signedOut || 0; }), 0, 'sign-out waits for the held upload');
  await releaseHeld(page4);
  // The signed-out reload resets window state, so wait for the saved snapshot instead.
  await page4.waitForFunction(function () { return !!sessionStorage.getItem('wb.testSnap'); }, { timeout: 15000 });
  let quickSnap = null;
  for (let i = 0; i < 40 && !quickSnap; i++) {
    try { quickSnap = await page4.evaluate(function () { return JSON.parse(sessionStorage.getItem('wb.testSnap') || 'null'); }); } catch (e) {}
    if (!quickSnap) await wait(250);
  }
  const quickAfter = JSON.parse(quickSnap.data || '{}').workouts[0].items.filter(function (it) { return it.name === 'Quick save'; })[0];
  assert.ok(quickAfter && quickAfter.media && quickAfter.media.imagePath, 'sign-out finished the quick-save upload: ' + JSON.stringify(quickAfter));
  assert.strictEqual((quickSnap.deleted || []).length, 0, JSON.stringify(quickSnap.deleted));

  // 3 and 7. Data URL migration writes the generated key, attaches the path, and records pending before upload.
  const tinyUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  // Put back the workouts that sign-out wiped, then continue signed in.
  await page4.evaluate(function (k) {
    var snap = JSON.parse(sessionStorage.getItem('wb.testSnap') || 'null');
    if (snap && snap.data) localStorage.setItem(k, snap.data);
    sessionStorage.removeItem('wb.testSnap');
  }, M.STORAGE_KEY);
  await page4.goto(URL + '#/workouts');
  await page4.reload();
  await page4.waitForSelector('[data-a=new]');
  await page4.evaluate(function (payload) {
    var data = JSON.parse(localStorage.getItem(payload.key));
    var w = data.workouts[0];
    w.items.push({
      id: 'legacy-ex',
      name: 'Legacy press',
      source: 'custom',
      media: { kind: 'custom', dataUrl: payload.url }
    });
    localStorage.setItem(payload.key, JSON.stringify(data));
    sessionStorage.setItem('wb.testHold', '1');
    window.__brokenSigned = '';
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
  }, { key: M.STORAGE_KEY, url: tinyUrl });
  await page4.goto(URL + '#/workouts');
  await page4.reload();
  await page4.waitForSelector('[data-a=new]');
  await page4.evaluate(function () { window.dispatchEvent(new Event('online')); });
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  const migrating = await page4.evaluate(function (k) {
    return {
      item: JSON.parse(localStorage.getItem(k)).workouts[0].items.filter(function (it) { return it.id === 'legacy-ex'; })[0],
      pending: JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]')
    };
  }, M.STORAGE_KEY);
  assert.ok(migrating.item && migrating.item.media && migrating.item.media.imageKey, JSON.stringify(migrating.item));
  assert.ok(migrating.pending.length >= 1, 'migration records pending before the upload finishes');
  await page4.evaluate(function () {
    sessionStorage.removeItem('wb.testHold');
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
    window.__uploadHoldQueue = [];
  });
  await page4.waitForFunction(function (k) {
    var items = JSON.parse(localStorage.getItem(k)).workouts[0].items;
    var legacy = items.filter(function (it) { return it.id === 'legacy-ex'; })[0];
    return legacy && legacy.media && legacy.media.imagePath;
  }, {}, M.STORAGE_KEY);
  const migrated = await page4.evaluate(function (k) {
    return JSON.parse(localStorage.getItem(k)).workouts[0].items.filter(function (it) { return it.id === 'legacy-ex'; })[0];
  }, M.STORAGE_KEY);
  assert.ok(migrated.media.imageKey, JSON.stringify(migrated.media));
  assert.ok(migrated.media.imagePath && migrated.media.imagePath.indexOf(USER + '/') === 0, JSON.stringify(migrated.media));

  await page4.evaluate(function (payload) {
    var data = JSON.parse(localStorage.getItem(payload.key));
    data.workouts[0].items.push({
      id: 'legacy-ex-2',
      name: 'Legacy row',
      source: 'custom',
      media: { kind: 'custom', dataUrl: payload.url }
    });
    localStorage.setItem(payload.key, JSON.stringify(data));
    sessionStorage.setItem('wb.testHold', '1');
    window.__uploadHold = true;
    window.__uploadHoldQueue = [];
  }, { key: M.STORAGE_KEY, url: tinyUrl });
  await page4.reload();
  await page4.waitForSelector('[data-a=new]');
  await page4.evaluate(function () { window.dispatchEvent(new Event('online')); });
  await page4.waitForFunction(function () { return (window.__uploadHoldQueue || []).length >= 1; });
  await page4.click('#account-me');
  await page4.waitForSelector('#account-menu:not([hidden])');
  await page4.click('[data-menu=signout]');
  await page4.waitForSelector('#img-signout');
  const migrateFlush = await page4.$eval('#img-signout', function (el) { return el.innerText; });
  assert.ok(migrateFlush.indexOf('Finishing image upload') !== -1, migrateFlush);
  await page4.evaluate(function () {
    sessionStorage.removeItem('wb.testHold');
    window.__uploadHold = false;
    (window.__uploadHoldQueue || []).forEach(function (row) {
      row.resolve('11111111-1111-4111-8111-111111111111/' + row.imageId + '.webp');
    });
    window.__uploadHoldQueue = [];
  });
  await page4.waitForFunction(function () { return (window.__signedOut || 0) >= 1 || !document.getElementById('img-signout'); });

  // 4. Accounts that cannot upload do not trap sign-out with a pending row.
  const page6 = await browser.newPage();
  page6.on('pageerror', function (err) { errors.push(String(err)); });
  await page6.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js').stubAuth(page6, {
    profile: { id: USER, email: 'client@example.com', membership: 'free_client', intended_plan: 'free_client' }
  });
  await page6.evaluateOnNewDocument(function (userId) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function (imageId) {
        window.__uploads = (window.__uploads || 0) + 1;
        return Promise.resolve(userId + '/' + imageId + '.webp');
      };
      api.signOut = function () { window.__signedOut = (window.__signedOut || 0) + 1; return Promise.resolve(); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch(v);
      }
    });
  }, USER);
  page6.on('dialog', function (d) { d.type() === 'prompt' ? d.accept('Client workout') : d.accept(); });
  await page6.goto(URL);
  await page6.evaluate(function (storageKey) {
    localStorage.removeItem(storageKey);
    localStorage.setItem('wb.exerciseImagePending.v1', JSON.stringify([{ imageId: 'img_blocked', imageKey: 'img_blocked' }]));
  }, M.STORAGE_KEY);
  await page6.goto(URL + '#/workouts');
  await page6.reload();
  await page6.waitForSelector('[data-a=new]');
  await page6.click('#account-me');
  await page6.waitForSelector('#account-menu:not([hidden])');
  await page6.click('[data-menu=signout]');
  await page6.waitForFunction(function () {
    return (window.__signedOut || 0) >= 1 || location.hash.indexOf('signin') !== -1 || !document.getElementById('img-signout');
  });
  assert.strictEqual(await page6.evaluate(function () { return !!document.getElementById('img-signout'); }), false, 'blocked uploads do not trap sign-out');
  const blockedPending = await page6.evaluate(function () { return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]'); });
  assert.strictEqual(blockedPending.length, 0, 'accounts that cannot upload drop pending rows');

  // 2. A profile that has not loaded keeps pending rows and makes sign-out warn instead of wiping.
  const page7 = await browser.newPage();
  page7.on('pageerror', function (err) { errors.push(String(err)); });
  await page7.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js').stubAuth(page7, { profile: null });
  await page7.evaluateOnNewDocument(function () {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.profile = function () { return Promise.resolve(null); };
      api.signOut = function () { window.__signedOut = (window.__signedOut || 0) + 1; return Promise.resolve(); };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch(v);
      }
    });
  });
  await page7.goto(URL);
  await page7.evaluate(function (storageKey) {
    localStorage.removeItem(storageKey);
    localStorage.setItem('wb.exerciseImagePending.v1', JSON.stringify([{ imageId: 'img_unloaded', imageKey: 'img_unloaded' }]));
  }, M.STORAGE_KEY);
  await page7.goto(URL + '#/workouts');
  await page7.reload();
  await wait(1500);
  const unloadedBefore = await page7.evaluate(function () { return JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]'); });
  assert.strictEqual(unloadedBefore.length, 1, 'an unloaded profile keeps pending rows on load: ' + JSON.stringify(unloadedBefore));
  const levelSignOut = await page7.evaluate(function () {
    var el = document.getElementById('level-signout');
    if (!el || !el.getClientRects().length) return false;
    el.click();
    return true;
  });
  assert.ok(levelSignOut, 'the level page offers Sign out');
  await wait(1500);
  const unloadedState = await page7.evaluate(function () {
    return { modal: !!document.getElementById('img-signout'), signedOut: window.__signedOut || 0, hash: location.hash,
      pending: JSON.parse(localStorage.getItem('wb.exerciseImagePending.v1') || '[]').length };
  });
  assert.strictEqual(unloadedState.signedOut, 0, 'sign-out does not proceed while the profile is unknown: ' + JSON.stringify(unloadedState));
  assert.ok(unloadedState.modal, 'sign-out warns while the profile is unknown: ' + JSON.stringify(unloadedState));
  assert.strictEqual(unloadedState.pending, 1, 'pending rows stay while the profile is unknown: ' + JSON.stringify(unloadedState));

  // 4. An intended plan without an active membership does not try to upload.
  const page8 = await browser.newPage();
  page8.on('pageerror', function (err) { errors.push(String(err)); });
  await page8.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js').stubAuth(page8, {
    profile: { id: USER, email: 'pending@example.com', membership: 'none', intended_plan: 'trainer' }
  });
  await page8.evaluateOnNewDocument(function (userId) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    var current;
    function patch(api) {
      if (!api || api.__exImgStub) return api;
      api.__exImgStub = true;
      api.uploadExerciseImage = function (imageId) {
        window.__uploads = (window.__uploads || 0) + 1;
        return Promise.resolve(userId + '/' + imageId + '.webp');
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) {
        if (desc && desc.set) desc.set(v);
        current = patch(v);
      }
    });
  }, USER);
  page8.on('dialog', function (dlg) { dlg.type() === 'prompt' ? dlg.accept('Intended workout') : dlg.accept(); });
  await page8.goto(URL);
  await page8.evaluate(function (storageKey) {
    localStorage.removeItem(storageKey);
    localStorage.removeItem('wb.exerciseImagePending.v1');
  }, M.STORAGE_KEY);
  await page8.goto(URL + '#/workouts');
  await page8.reload();
  await page8.waitForSelector('[data-a=new]');
  await page8.click('[data-a=new]');
  await page8.waitForSelector('[data-a=add]');
  await page8.click('[data-a=add]');
  await page8.waitForSelector('[data-b=name]');
  await page8.click('[data-seg=source][data-v=custom]');
  await page8.waitForSelector('#ex-photo');
  await page8.type('[data-b=name]', 'Intended only');
  await (await page8.$('#ex-photo')).uploadFile(fileA);
  await page8.waitForSelector('.media img');
  await wait(600);
  await page8.click('[data-a=save]');
  await page8.waitForSelector('[data-a=add]');
  await wait(400);
  assert.strictEqual(await page8.evaluate(function () { return window.__uploads || 0; }), 0, 'intended_plan alone does not upload');

  assert.deepStrictEqual(errors, []);
  console.log('EXERCISE IMAGES UI OK');
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
