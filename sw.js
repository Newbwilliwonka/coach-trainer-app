/* App shell cache. Static files only. Cross-origin calls, non-GET
   requests, and anything with an auth header are not intercepted.
   WB_SHELL_VERSION is a content hash of the static app files.
   node scripts/sw-version.js --write updates it. CI rejects a mismatch. */
'use strict';
var WB_SHELL_VERSION = 'e7ffd539a4fc';
var CACHE_PREFIX = 'wb-shell-';
var CACHE = CACHE_PREFIX + WB_SHELL_VERSION;
var PRECACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/manifest.webmanifest',
  '/auth-config.js',
  '/vendor/supabase.js',
  '/model.js',
  '/membership.js',
  '/landing.js',
  '/spinner.js',
  '/profile.js',
  '/invites.js',
  '/sharing.js',
  '/library.js',
  '/media.js',
  '/delete-account.js',
  '/feedback.js',
  '/billing.js',
  '/download-data.js',
  '/sheet-drag.js',
  '/auth.js',
  '/app.js',
  '/favicon.ico',
  '/favicon-16.png',
  '/favicon-32.png',
  '/favicon-48.png',
  '/favicon-96.png',
  '/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/img/spinner-face.png',
  '/assets/bg/app-bg-phone.webp',
  '/assets/bg/app-bg-phone.jpg',
  '/privacy.html',
  '/terms.html',
  '/guidelines.html'
];

function methodOf(request) {
  return String(request && request.method || 'GET').toUpperCase();
}
function headerOf(request, name) {
  var headers = request && request.headers;
  if (!headers || typeof headers.get !== 'function') return '';
  return headers.get(name) || '';
}
function pathnameOf(request) {
  try { return new URL(request.url).pathname || '/'; }
  catch (e) { return '/'; }
}
function originPath(pathname) {
  if (!pathname || pathname.charAt(0) !== '/') pathname = '/' + (pathname || '');
  return self.location.origin + pathname;
}
function isShellDocument(request, url) {
  if (request.mode === 'navigate') return true;
  var path = url.pathname || '/';
  return path === '/' || /\.html$/i.test(path);
}
function isLegalPath(pathname) {
  return pathname === '/privacy.html' || pathname === '/terms.html' || pathname === '/guidelines.html';
}
function isStaticAsset(url) {
  var path = url.pathname || '';
  if (path === '/sw.js') return false;
  if (/\.(?:js|css|png|jpe?g|webp|gif|svg|ico|webmanifest|woff2?)$/i.test(path)) return true;
  if (/^\/(?:icons|img|vendor|assets)\//.test(path)) return true;
  return false;
}
function shouldHandle(request) {
  if (!request || methodOf(request) !== 'GET') return false;
  if (headerOf(request, 'authorization') || headerOf(request, 'apikey') || headerOf(request, 'range')) return false;
  var url;
  try { url = new URL(request.url); }
  catch (e) { return false; }
  if (url.origin !== self.location.origin) return false;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  var path = url.pathname || '';
  if (path === '/robots.txt' || path === '/sitemap.xml') return false;
  return isShellDocument(request, url) || isStaticAsset(url);
}
function cacheable(response) {
  if (!response || response.status !== 200) return false;
  return response.type === 'basic' || response.type === 'default';
}
function precacheAll(cache) {
  return Promise.all(PRECACHE.map(function (path) {
    return fetch(new Request(originPath(path), { cache: 'reload' })).then(function (response) {
      if (!response || !response.ok) throw new Error('Could not precache ' + path);
      return cache.put(originPath(path), response);
    });
  }));
}
function networkFirst(request) {
  var key = originPath(pathnameOf(request));
  return caches.open(CACHE).then(function (cache) {
    return fetch(request).then(function (response) {
      if (!cacheable(response)) return response;
      return cache.put(key, response.clone()).then(function () { return response; });
    }).catch(function () {
      return cache.match(key).then(function (hit) {
        if (hit) return hit;
        // Legal pages are their own documents. Falling back to the app shell
        // would show Home instead of Privacy, Terms, or Community Rules.
        if (isLegalPath(pathnameOf(request))) return null;
        if (key !== originPath('/index.html')) {
          return cache.match(originPath('/index.html')).then(function (home) {
            return home || cache.match(originPath('/'));
          });
        }
        return cache.match(originPath('/'));
      }).then(function (hit) {
        return hit || Response.error();
      });
    });
  });
}
function staleWhileRevalidate(event, request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(request).then(function (cached) {
      var fresh = fetch(request).then(function (response) {
        if (!cacheable(response)) return response;
        return cache.put(request, response.clone()).then(function () { return response; });
      }).catch(function () {
        return cached || Response.error();
      });
      // A cached reply settles respondWith immediately. Keep the worker alive
      // until the refresh is stored, or the browser can cancel it.
      if (cached && event && event.waitUntil) event.waitUntil(fresh.then(function () {}, function () {}));
      return cached || fresh;
    });
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(precacheAll));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.map(function (name) {
      if (name.indexOf(CACHE_PREFIX) === 0 && name !== CACHE) return caches.delete(name);
    }));
  }).then(function () {
    return self.clients.claim();
  }));
});
self.addEventListener('message', function (event) {
  var data = event.data;
  if (!data) return;
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage(WB_SHELL_VERSION);
});
self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (!shouldHandle(request)) return;
  if (isShellDocument(request, new URL(request.url))) event.respondWith(networkFirst(request));
  else event.respondWith(staleWhileRevalidate(event, request));
});

self.WBShell = {
  version: WB_SHELL_VERSION,
  cache: CACHE,
  precache: PRECACHE.slice(),
  shouldHandle: shouldHandle
};
if (typeof module !== 'undefined' && module.exports) module.exports = self.WBShell;
