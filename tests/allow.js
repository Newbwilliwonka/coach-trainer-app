// UI tests install a signed-in stub session before the page loads.
// The default stub is a trainer profile. Pass session or profile to override it.
async function stubAuth(page, opts) {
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
    if (session) {
      try {
        localStorage.setItem('sb-thyrgloermygnezfareg-auth-token', JSON.stringify({ access_token: 'allow-test-token' }));
      } catch (e) {}
    }
    var current;
    function patch(api) {
      if (!api || api.__sessionStub) return api;
      api.__sessionStub = true;
      // These tests cover the app with captcha skipped. An empty site key is the skip path.
      api.TURNSTILE_SITE_KEY = '';
      api.session = function () { return Promise.resolve(session); };
      if (hasProfile) api.profile = function () { return Promise.resolve(profile); };
      api.trainerRequestCount = function () { return Promise.resolve(0); };
      api.navBadges = function () { return Promise.resolve({ messages: 0, hub: 0, tracking: 0 }); };
      api.navMarkSeen = function () { return Promise.resolve(null); };
      api.hubWelcomeUnread = function () { return Promise.resolve(null); };
      api.hubMarkPostRead = function () { return Promise.resolve(null); };
      api.circuits = function () { return Promise.resolve([]); };
      api.drills = function () { return Promise.resolve([]); };
      api.drillSessions = function () { return Promise.resolve([]); };
      api.drillSessionCopies = function () { return Promise.resolve([]); };
      api.saveDrillSession = function () { return Promise.resolve('session'); };
      api.reorderDrillSessions = function () { return Promise.resolve(true); };
      api.deleteDrillSession = function () { return Promise.resolve(true); };
      api.sendDrillSession = function () { return Promise.resolve({ name: 'Session', count: 1 }); };
      api.loadDrillHistory = function () { return Promise.resolve({ sessions: [], drills: [], players: [], tries: [] }); };
      api.saveDrillRun = function () { return Promise.resolve('saved-run'); };
      api.reorderDrills = function () { return Promise.resolve(true); };
      api.deleteDrill = function () { return Promise.resolve(true); };
      api.circuitGuestPlacements = function () { return Promise.resolve([]); };
      api.googleCalendarStatus = function () {
        return Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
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
