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

  await page.click('[data-a=play]');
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
  await page.evaluate(function () { location.hash = '#/w/' + JSON.parse(localStorage.getItem('wb.data.v1')).workouts[0].id; });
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

  assert.deepStrictEqual(errors, []);
  console.log('EXERCISE IMAGES UI OK');
  await browser.close();
})().catch(function (e) { console.error(e); process.exit(1); });
