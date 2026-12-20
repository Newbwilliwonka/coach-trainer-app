/* Images the user adds for their own exercises. Local cache in IndexedDB; account copies live in private Storage. */
(function (root) {
  'use strict';
  var DB_NAME = 'wb.exercise-images';
  var STORE = 'images';
  var cache = {};
  var generation = {};

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!root.indexedDB) { reject(new Error('Images are not available in this browser')); return; }
      var req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('Could not open image storage')); };
    });
  }
  // A replaced blob must not keep the previous object URL. That URL would keep showing the old image.
  function forgetUrl(key) {
    generation[key] = (generation[key] || 0) + 1;
    if (!cache[key]) return;
    try { root.URL.revokeObjectURL(cache[key]); } catch (e) {}
    delete cache[key];
  }
  function put(key, blob) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, key);
        tx.oncomplete = function () { db.close(); forgetUrl(key); resolve(); };
        tx.onerror = function () { db.close(); reject(tx.error || new Error('Could not save the image')); };
        tx.onabort = function () { db.close(); reject(tx.error || new Error('Could not save the image')); };
      });
    });
  }
  function get(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).get(key);
        req.onsuccess = function () { db.close(); resolve(req.result || null); };
        req.onerror = function () { db.close(); reject(req.error || new Error('Could not read the image')); };
      });
    });
  }
  function remove(key) {
    if (!key) return Promise.resolve();
    forgetUrl(key);
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function () { db.close(); reject(tx.error || new Error('Could not remove the image')); };
        tx.onabort = function () { db.close(); reject(tx.error || new Error('Could not remove the image')); };
      });
    }).catch(function () {});
  }
  function copy(fromKey, toKey) {
    if (!fromKey || !toKey || fromKey === toKey) return Promise.resolve(false);
    return get(fromKey).then(function (blob) {
      if (!blob) return false;
      return put(toKey, blob).then(function () { return true; });
    });
  }
  function peek(key) { return key && cache[key] ? cache[key] : ''; }
  function url(key, attempt) {
    if (!key) return Promise.resolve('');
    if (cache[key]) return Promise.resolve(cache[key]);
    if ((attempt || 0) > 4) return Promise.resolve('');
    var gen = generation[key] || 0;
    return get(key).then(function (blob) {
      if ((generation[key] || 0) !== gen) return url(key, (attempt || 0) + 1);
      if (cache[key]) return cache[key];
      if (!blob) return '';
      var u = root.URL.createObjectURL(blob);
      if ((generation[key] || 0) !== gen || cache[key]) {
        try { root.URL.revokeObjectURL(u); } catch (e) {}
        if ((generation[key] || 0) !== gen) return url(key, (attempt || 0) + 1);
        return cache[key];
      }
      cache[key] = u;
      return u;
    });
  }
  function imgClass(el) {
    if (el && el.closest && (el.closest('.pl-ci') || el.closest('.pl-stillbox'))) return 'pl-still';
    return 'ex-gif';
  }
  function hideEmpty(el) {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function placeImg(el, src) {
    if (!el || !el.isConnected) return;
    if (!src) { hideEmpty(el); return; }
    var img = document.createElement('img');
    img.className = imgClass(el);
    img.alt = '';
    img.src = src;
    img.addEventListener('error', function () {
      var key = img.getAttribute('data-local-img') || '';
      if (key) {
        url(key).then(function (u) {
          if (!img.isConnected) return;
          if (u) { img.src = u; return; }
          hideEmpty(img);
        }).catch(function () { if (img.isConnected) hideEmpty(img); });
        return;
      }
      hideEmpty(img);
    });
    if (el.getAttribute && el.getAttribute('data-local-img')) img.setAttribute('data-local-img', el.getAttribute('data-local-img'));
    el.replaceWith(img);
  }
  function fallbackLocal(el) {
    if (!el || !el.isConnected) return;
    var key = el.getAttribute('data-local-img') || '';
    if (!key) { hideEmpty(el); return; }
    url(key).then(function (u) {
      if (!el.isConnected) return;
      if (!u) { hideEmpty(el); return; }
      placeImg(el, u);
    }).catch(function () { if (el.isConnected) hideEmpty(el); });
  }
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error('Choose an image')); return; }
      var url = root.URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth || img.width;
        var h = img.naturalHeight || img.height;
        if (!w || !h) {
          root.URL.revokeObjectURL(url);
          reject(new Error('Could not read that image'));
          return;
        }
        var max = 1600;
        var scale = Math.min(1, max / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        root.URL.revokeObjectURL(url);
        function finish(blob) {
          if (!blob) { reject(new Error('Could not prepare that image')); return; }
          resolve(blob);
        }
        if (!canvas.toBlob) { reject(new Error('Could not prepare that image')); return; }
        canvas.toBlob(function (webp) {
          if (webp && String(webp.type || '').indexOf('webp') !== -1) { finish(webp); return; }
          canvas.toBlob(finish, 'image/jpeg', 0.82);
        }, 'image/webp', 0.82);
      };
      img.onerror = function () {
        root.URL.revokeObjectURL(url);
        reject(new Error('Could not read that image'));
      };
      img.src = url;
    });
  }
  function dataUrlToBlob(dataUrl) {
    dataUrl = String(dataUrl || '');
    var comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    var meta = dataUrl.slice(0, comma);
    var b64 = dataUrl.slice(comma + 1);
    var type = 'image/jpeg';
    var m = meta.match(/^data:(image\/[a-z0-9.+-]+);base64$/i);
    if (m) type = m[1];
    try {
      var bin = root.atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: type });
    } catch (e) { return null; }
  }
  function bind(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    Array.prototype.forEach.call(rootEl.querySelectorAll('img[data-gif]'), function (img) {
      img.addEventListener('error', function () {
        if (!img.parentNode) return;
        var span = document.createElement('span');
        span.className = 'media-note';
        span.textContent = 'Demo didn\u2019t load.';
        img.replaceWith(span);
      });
    });
    Array.prototype.forEach.call(rootEl.querySelectorAll('[data-local-img]'), function (el) {
      if (el.getAttribute('data-exercise-path')) return;
      var key = el.getAttribute('data-local-img');
      url(key).then(function (u) {
        if (!el.isConnected) return;
        if (!u) return;
        placeImg(el, u);
      }).catch(function () {});
    });
    Array.prototype.forEach.call(rootEl.querySelectorAll('[data-exercise-data]'), function (el) {
      placeImg(el, el.getAttribute('data-exercise-data') || '');
    });
    var pathEls = Array.prototype.slice.call(rootEl.querySelectorAll('[data-exercise-path]'));
    var paths = [];
    pathEls.forEach(function (el) {
      var path = el.getAttribute('data-exercise-path');
      if (path && paths.indexOf(path) < 0) paths.push(path);
    });
    function fillPaths() {
      pathEls.forEach(function (el) {
        if (!el.isConnected) return;
        var path = el.getAttribute('data-exercise-path');
        var sync = window.WBAuth && WBAuth.exerciseImageUrlSync ? WBAuth.exerciseImageUrlSync(path) : '';
        if (sync) { placeImg(el, sync); return; }
        if (!window.WBAuth || !WBAuth.exerciseImageUrl) { fallbackLocal(el); return; }
        WBAuth.exerciseImageUrl(path).then(function (u) {
          if (!el.isConnected) return;
          if (!u) { fallbackLocal(el); return; }
          placeImg(el, u);
        }).catch(function () { if (el.isConnected) fallbackLocal(el); });
      });
    }
    if (paths.length && window.WBAuth && WBAuth.warmExerciseImageUrls) {
      WBAuth.warmExerciseImageUrls(paths).then(fillPaths, fillPaths);
    } else fillPaths();
  }

  function clear() {
    Object.keys(cache).forEach(function (key) { forgetUrl(key); });
    return new Promise(function (resolve) {
      if (!root.indexedDB) return resolve();
      var req;
      try { req = root.indexedDB.deleteDatabase(DB_NAME); }
      catch (e) { return resolve(); }
      req.onsuccess = function () { resolve(); };
      req.onerror = function () { resolve(); };
      req.onblocked = function () { resolve(); };
    });
  }

  var api = { DB_NAME: DB_NAME, put: put, get: get, remove: remove, copy: copy, peek: peek, url: url, bind: bind, clear: clear, shrink: shrink, dataUrlToBlob: dataUrlToBlob };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WBMedia = api;
})(typeof window !== 'undefined' ? window : this);
