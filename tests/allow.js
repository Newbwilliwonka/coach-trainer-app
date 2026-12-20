// UI tests install a signed-in stub session before the page loads.
// The default stub is a trainer profile. Pass session or profile to override it.
// Headless Chrome must never call the live Supabase project.

function isLiveSupabase(url) {
  return /supabase\.co/i.test(String(url || ''));
}

async function blockLiveSupabase(page) {
  if (!page || page.__wbBlockSupabase) return;
  page.__wbBlockSupabase = true;
  await page.evaluateOnNewDocument(function () {
    function blocked(url) {
      return /supabase\.co/i.test(String(url || ''));
    }
    function stubPush(api) {
      if (!api || api.__uiPushOwnStub) return api;
      api.__uiPushOwnStub = true;
      api.pushOwn = function () {
        return Promise.resolve({ ok: true, workouts: 0, sessions: 0 });
      };
      return api;
    }
    if (typeof window.fetch === 'function') {
      var origFetch = window.fetch;
      window.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (blocked(url)) return Promise.reject(new TypeError('Failed to fetch'));
        return origFetch.apply(this, arguments);
      };
    }
    if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__wbBlockSupabase = blocked(url);
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        if (this.__wbBlockSupabase) {
          var self = this;
          setTimeout(function () {
            try { self.dispatchEvent(new Event('error')); } catch (e) {}
            if (typeof self.onerror === 'function') self.onerror(new Event('error'));
          }, 0);
          return;
        }
        return origSend.apply(this, arguments);
      };
    }
    if (window.WebSocket) {
      var OrigWS = window.WebSocket;
      function WrappedWS(url, protocols) {
        if (blocked(url)) throw new DOMException('Failed to construct WebSocket', 'SecurityError');
        return protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
      }
      WrappedWS.prototype = OrigWS.prototype;
      WrappedWS.CONNECTING = OrigWS.CONNECTING;
      WrappedWS.OPEN = OrigWS.OPEN;
      WrappedWS.CLOSING = OrigWS.CLOSING;
      WrappedWS.CLOSED = OrigWS.CLOSED;
      window.WebSocket = WrappedWS;
    }
    if (navigator.sendBeacon) {
      var origBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        if (blocked(url)) return false;
        return origBeacon(url, data);
      };
    }
    var current;
    try { current = window.WBAuth; } catch (e) { current = undefined; }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = stubPush(v); }
    });
    if (current) stubPush(current);
  });
  try {
    var client = await page.target().createCDPSession();
    await client.send('Network.enable');
    await client.send('Network.setBlockedURLs', {
      urls: ['*supabase.co*', '*://*.supabase.co/*', '*://supabase.co/*']
    });
    page.__wbSupabaseCdp = client;
  } catch (e) {}
}

async function stubAuth(page, opts) {
  await blockLiveSupabase(page);
  var hasSession = opts && Object.prototype.hasOwnProperty.call(opts, 'session');
  var session = hasSession ? opts.session : { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } };
  var hasProfile = opts && Object.prototype.hasOwnProperty.call(opts, 'profile');
  var profile = hasProfile ? opts.profile : null;
  if (!hasProfile && session) {
    hasProfile = true;
    profile = {
      id: (session.user && session.user.id) || 'allow-test',
      email: (session.user && session.user.email) || 'kinisiathletics@gmail.com',
      membership: 'trainer',
      intended_plan: 'trainer'
    };
  }
  await page.evaluateOnNewDocument(function (session, profile, hasProfile) {
    var current;
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      // These tests cover the app with captcha skipped. An empty site key is the skip path.
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      api.freshSession = function () { return api.session(); };
      api.forceRefreshSession = function () { return api.session(); };
      if (hasProfile) api.profile = function () { return Promise.resolve(profile); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      };
      api.pushOwn = function () {
        return Promise.resolve({ ok: true, workouts: 0, sessions: 0 });
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  }, session, profile, hasProfile);
}
function allowBuilder(page) { return stubAuth(page); }
module.exports = allowBuilder;
module.exports.stubAuth = stubAuth;
module.exports.blockLiveSupabase = blockLiveSupabase;
module.exports.isLiveSupabase = isLiveSupabase;
