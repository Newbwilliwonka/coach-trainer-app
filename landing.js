/* Public Home page. Plan cards come from WBMembership.TIERS.
   A plain signed-out visit loads this file and membership.js only.
   Entering the app loads the rest of the scripts in the original order. */
(function (root) {
  'use strict';

  var APP_SCRIPTS = [
    'auth-config.js',
    'vendor/supabase.js',
    'model.js',
    'membership.js',
    'landing.js',
    'spinner.js',
    'profile.js',
    'invites.js',
    'sharing.js',
    'library.js',
    'media.js',
    'delete-account.js',
    'feedback.js',
    'billing.js',
    'download-data.js',
    'sheet-drag.js',
    'auth.js',
    'app.js'
  ];
  var LANDING_SHOTS = [
    'assets/landing/team-drills.jpg',
    'assets/landing/team-gym.jpg'
  ];
  var GA_ID = 'G-YEWFXLKCVK';
  var GA_TITLE = 'Coach Trainer App | Build, Run, and Track Client Training';
  var PLAN_PICK_KEY = 'wb.plan.pick';
  var TRIAL_PICK_KEY = 'wb.trial.pick';
  var TRIAL_FLOW_KEY = 'wb.trial.flow';

  var landingEl = document.getElementById('landing');
  var betaPricingOn = true;
  var gaStarted = false, gaStopsBound = false;
  var loadPromise = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function betaOn() { return betaPricingOn === true; }
  function betaNoteText() {
    return betaPricingOn
      ? 'Lifetime beta pricing for the first 100 subscribers'
      : 'Standard monthly pricing.';
  }
  function planPriceHtml(t) {
    var label = t.priceLabel;
    var cents = t.priceCents;
    var was = '';
    if (t.paysInApp && !betaPricingOn) {
      label = t.standardPriceLabel || t.priceLabel;
      cents = t.standardPriceCents != null ? t.standardPriceCents : t.priceCents;
    } else if (t.paysInApp && betaPricingOn && (t.standardPriceLabel || t.oldPriceLabel)) {
      was = t.standardPriceLabel || t.oldPriceLabel;
    }
    var h = '<div class="price">';
    if (was) h += '<span class="was">' + esc(was) + '</span>';
    h += '<span class="now">' + esc(label) + '</span>';
    if (cents) h += '<span class="per">/ month</span>';
    h += '</div>';
    return h;
  }
  function landingPlansHtml() {
    var h = '<div class="sales">';
    h += '<svg class="landing-plans-chevron" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true" focusable="false"><path d="M1 1.2 6 6.2 11 1.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    h += '<h2>Simple Plans for Every Coach</h2>';
    h += '<p class="beta-note">' + esc(betaNoteText()) + '</p>';
    h += '<div class="plan-grid">';
    root.WBMembership.TIERS.forEach(function (t) {
      h += '<article class="card plan' + (t.recommended ? ' recommended' : '') + '">';
      h += '<div class="row"><h3 class="grow">' + esc(t.name) + '</h3>';
      if (t.recommended) h += '<span class="pill solid">Recommended</span>';
      if (t.beta && betaPricingOn) h += '<span class="pill amber">Beta</span>';
      h += '</div>';
      h += planPriceHtml(t);
      h += '<p class="value">' + esc(t.value) + '</p>';
      if (t.includes) h += '<p class="includes">' + esc(t.includes) + '</p>';
      h += '<ul>';
      t.available.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
      h += '</ul>';
      if (t.highlight) h += '<div class="hub"><span class="hub-badge">Trainer Hub</span><p>' + esc(t.highlight) + '</p></div>';
      if (t.comingSoon.length) {
        h += '<p class="soon">Coming soon</p><ul>';
        t.comingSoon.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
        h += '</ul>';
      }
      if (t.paysInApp) h += '<button type="button" class="pri" data-landing-plan="' + esc(t.id) + '" style="width:100%;margin-top:16px">Subscribe</button>';
      else if (t.inviteOnly) h += '<button type="button" class="pri lp1-join" data-landing-join="1">Join with invite code</button>';
      h += '</article>';
    });
    h += '</div></div>';
    return h;
  }
  function readBetaRpc() {
    var cfg = root.WBAuthConfig || {};
    if (typeof fetch !== 'function' || !cfg.url || !cfg.key) return Promise.resolve(null);
    // Read-only Beta flag. The publishable key is not a user session.
    return fetch(cfg.url + '/rest/v1/rpc/beta_mode_enabled', {
      method: 'POST',
      headers: {
        apikey: cfg.key,
        Authorization: 'Bearer ' + cfg.key,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: '{}'
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (on) {
      if (on === true || on === false) return on;
      return null;
    }, function () { return null; });
  }
  function loadBetaPricing() {
    var read = root.WBAuth && WBAuth.betaPricing ? WBAuth.betaPricing() : readBetaRpc();
    return Promise.resolve(read).then(function (on) {
      if (on !== true && on !== false) return false;
      if (on === betaPricingOn) return false;
      betaPricingOn = on;
      return true;
    }, function () { return false; });
  }
  function refreshBetaPricing(redraw) {
    loadBetaPricing().then(function (changed) {
      if (changed && typeof redraw === 'function') redraw();
    });
  }
  function fillPlans() {
    if (!landingEl || !root.WBMembership) return;
    var host = landingEl.querySelector('#landing-plans');
    if (!host) return;
    function paint() { host.innerHTML = landingPlansHtml(); }
    paint();
    bindPlanClicks();
    refreshBetaPricing(function () {
      if (!host.isConnected) return;
      paint();
    });
  }
  function trialStoreRemove(key) {
    try { sessionStorage.removeItem(key); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e2) {}
  }
  function clearTrialPick() {
    trialStoreRemove(TRIAL_PICK_KEY);
    trialStoreRemove(TRIAL_FLOW_KEY);
  }
  function rememberPlanPick(id) {
    if (!root.WBMembership || !WBMembership.canSelectIntended(id)) return;
    try { sessionStorage.setItem(PLAN_PICK_KEY, id); } catch (e) {}
  }
  function bindPlanClicks() {
    if (!landingEl || landingEl.getAttribute('data-plan-clicks')) return;
    landingEl.setAttribute('data-plan-clicks', '1');
    landingEl.addEventListener('click', function (e) {
      var joinBtn = e.target.closest && e.target.closest('[data-landing-join]');
      if (joinBtn) {
        clearTrialPick();
        location.hash = '#/join';
        return;
      }
      var b = e.target.closest && e.target.closest('[data-landing-plan]');
      if (!b || !root.WBMembership) return;
      var id = b.getAttribute('data-landing-plan') || '';
      if (!WBMembership.canSelectIntended(id)) return;
      clearTrialPick();
      rememberPlanPick(id);
      location.hash = '#/join';
    });
  }
  function bindShots() {
    if (!landingEl) return;
    // Hidden Home visits skip the hero markup so the unused photo is not fetched.
    // Put it back when the public Home page is shown again, including after sign-out.
    if (!document.documentElement.classList.contains('wb-app')) {
      var heroFrame = landingEl.querySelector('.landing-feature .landing-frame');
      if (heroFrame && !heroFrame.querySelector('img')) {
        heroFrame.insertAdjacentHTML('beforeend', '<picture><source media="(max-width: 480px)" srcset="assets/landing/team-drills-400.jpg 400w, assets/landing/team-drills-720.jpg 720w, assets/landing/team-drills-1088.jpg 1088w" sizes="calc(100vw - 32px)" type="image/jpeg"><img src="assets/landing/team-drills.jpg" alt="Sprinter starting on a track while a coach times him on a phone" width="1280" height="720" loading="eager" fetchpriority="high"></picture>');
      }
    }
    var frames = landingEl.querySelectorAll('.landing-feature .landing-frame');
    Array.prototype.forEach.call(frames, function (frame, i) {
      var img = frame.querySelector('img');
      if (!img) return;
      var path = LANDING_SHOTS[i];
      if (path && img.getAttribute('src') !== path) img.setAttribute('src', path);
      if (img.getAttribute('data-bound')) return;
      img.setAttribute('data-bound', '1');
      function miss() { img.classList.add('is-missing'); }
      img.addEventListener('error', miss);
      if (img.complete && img.naturalWidth === 0 && img.currentSrc) miss();
    });
  }
  function paintDeletedNotice() {
    if (!landingEl) return;
    if (document.getElementById('landing-deleted')) return;
    var msg = '';
    try { msg = sessionStorage.getItem('wb.account.deleted') || ''; } catch (e) { msg = ''; }
    if (!msg) return;
    try { sessionStorage.removeItem('wb.account.deleted'); } catch (e2) {}
    var wrap = landingEl.querySelector('.landing-wrap');
    if (!wrap) return;
    wrap.insertAdjacentHTML('afterbegin', '<p class="landing-deleted" id="landing-deleted">' + esc(msg) + '</p>');
  }
  function show() {
    if (!landingEl) return;
    document.documentElement.classList.remove('wb-app');
    document.documentElement.classList.add('wb-landing');
    fillPlans();
    bindShots();
    paintDeletedNotice();
  }
  function gaBareHash() {
    var hash = '';
    try { hash = location.hash || ''; } catch (e) { return false; }
    return hash === '' || hash === '#';
  }
  function gaQueryOk(search) {
    var q = String(search || '');
    if (q.charAt(0) === '?') q = q.slice(1);
    if (!q) return true;
    var allow = Object.create(null);
    allow.utm_source = 1; allow.utm_medium = 1; allow.utm_campaign = 1; allow.utm_content = 1; allow.utm_term = 1;
    var parts = q.split('&');
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i]) continue;
      var eq = parts[i].indexOf('=');
      var nm = eq < 0 ? parts[i] : parts[i].slice(0, eq);
      var val = eq < 0 ? '' : parts[i].slice(eq + 1);
      try { nm = decodeURIComponent(nm.replace(/\+/g, ' ')); val = decodeURIComponent(val.replace(/\+/g, ' ')); } catch (e) { return false; }
      if (!allow[nm] || !/^[A-Za-z0-9._-]{1,64}$/.test(val)) return false;
    }
    return true;
  }
  function gaAddressOk() {
    try {
      if (location.hostname !== 'coachtrainerapp.com') return false;
      if (location.pathname !== '/' && location.pathname !== '/index.html') return false;
      if (!gaBareHash()) return false;
      return gaQueryOk(location.search || '');
    } catch (e) { return false; }
  }
  function gaStorageClear() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('-auth-token') === -1 || key.indexOf('code-verifier') !== -1) continue;
        if ((localStorage.getItem(key) || '').indexOf('access_token') !== -1) return false;
      }
      return true;
    } catch (e) { return false; }
  }
  function gaReferrerOrigin() {
    try {
      if (!document.referrer) return '';
      var origin = new URL(document.referrer).origin || '';
      return origin === 'null' ? '' : origin;
    } catch (e) { return ''; }
  }
  function stopPublicAnalytics() {
    window['ga-disable-' + GA_ID] = true;
    try { window.dataLayer = []; } catch (e) {}
    try { window.gtag = function () {}; } catch (e2) {}
  }
  function bindPublicAnalyticsStops() {
    if (gaStopsBound) return;
    gaStopsBound = true;
    window.addEventListener('hashchange', stopPublicAnalytics);
    window.addEventListener('popstate', stopPublicAnalytics);
    window.addEventListener('storage', function (e) {
      if (e && String(e.key || '').indexOf('-auth-token') !== -1) stopPublicAnalytics();
    });
    if (landingEl) landingEl.addEventListener('click', function (e) {
      var t = e && e.target;
      if (!t || t.nodeType !== 1 || typeof t.closest !== 'function') return;
      if (t.closest('a[href^="#/"], [data-landing-join], [data-landing-plan], a[href="/?trial=1"]')) stopPublicAnalytics();
    }, true);
    bindAuthStop();
  }
  var gaAuthBound = false;
  function bindAuthStop() {
    if (gaAuthBound || !(root.WBAuth && WBAuth.onAuth)) return;
    gaAuthBound = true;
    WBAuth.onAuth(function (event, session) {
      if (session) stopPublicAnalytics();
    });
  }
  function analyticsHeld() {
    try {
      if (sessionStorage.getItem('wb.invite')) return true;
    } catch (e) { return true; }
    try {
      if (localStorage.getItem('wb.recovery') === '1') return true;
    } catch (e2) { return true; }
    return false;
  }
  function startPublicAnalytics(blocked) {
    try {
      if (blocked || gaStarted || window['ga-disable-' + GA_ID]) return;
      if (!window.__wbGaLanding) return;
      if (analyticsHeld()) return;
      if (!gaAddressOk() || !gaStorageClear()) return;
      gaStarted = true;
      bindPublicAnalyticsStops();
      if (window['ga-disable-' + GA_ID]) return;
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      window.gtag('consent', 'default', { analytics_storage: 'denied', region: ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO','GB','CH','AX','GF','GP','MQ','RE','YT','MF'] });
      window.gtag('set', {
        page_location: 'https://coachtrainerapp.com/',
        page_referrer: gaReferrerOrigin(),
        page_title: GA_TITLE,
        allow_google_signals: false,
        allow_ad_personalization_signals: false
      });
      window.gtag('js', new Date());
      window.gtag('config', GA_ID, {
        send_page_view: true,
        page_location: 'https://coachtrainerapp.com/',
        page_referrer: gaReferrerOrigin(),
        page_title: GA_TITLE,
        allow_google_signals: false,
        allow_ad_personalization_signals: false
      });
      if (window['ga-disable-' + GA_ID]) { stopPublicAnalytics(); return; }
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
      s.onload = function () { if (window['ga-disable-' + GA_ID]) stopPublicAnalytics(); };
      document.head.appendChild(s);
    } catch (e) { stopPublicAnalytics(); }
  }
  function scriptPresent(src) {
    var nodes = document.scripts;
    for (var i = 0; i < nodes.length; i++) {
      var href = nodes[i].getAttribute('src') || '';
      if (href === src || href.slice(-src.length - 1) === '/' + src) return true;
    }
    return false;
  }
  var loadFailed = false;
  function loadScript(src) {
    if (scriptPresent(src)) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var el = document.createElement('script');
      el.src = src;
      el.async = false;
      el.onload = function () { resolve(); };
      el.onerror = function () {
        if (el.parentNode) el.parentNode.removeChild(el);
        reject(new Error('Could not load ' + src));
      };
      document.body.appendChild(el);
    });
  }
  function loadApp() {
    if (loadFailed) return Promise.reject(new Error('Could not load the app'));
    if (root.WBBoot && scriptPresent('app.js')) return Promise.resolve();
    if (loadPromise) return loadPromise;
    loadPromise = APP_SCRIPTS.reduce(function (chain, src) {
      return chain.then(function () { return loadScript(src); });
    }, Promise.resolve()).then(function () {
      bindAuthStop();
    }, function (err) {
      loadFailed = true;
      loadPromise = null;
      throw err;
    });
    return loadPromise;
  }
  function appHash(hash) {
    hash = hash || '';
    return hash !== '' && hash !== '#';
  }
  function bindEntry() {
    window.addEventListener('hashchange', function () {
      if (root.WBBoot || !appHash(location.hash)) return;
      // app.js routes itself when it loads after the page is no longer parsing.
      loadApp().catch(function () {
        try { location.reload(); } catch (e) {}
      });
    });
  }

  root.WBLanding = {
    betaOn: betaOn,
    betaNoteText: betaNoteText,
    planPriceHtml: planPriceHtml,
    landingPlansHtml: landingPlansHtml,
    fillPlans: fillPlans,
    bindShots: bindShots,
    paintDeletedNotice: paintDeletedNotice,
    show: show,
    startAnalytics: startPublicAnalytics,
    stopAnalytics: stopPublicAnalytics,
    bareHash: gaBareHash,
    refreshBetaPricing: refreshBetaPricing,
    clearTrialPick: clearTrialPick,
    rememberPlanPick: rememberPlanPick,
    loadApp: loadApp,
    scripts: APP_SCRIPTS.slice()
  };

  if (!root.__wbLoadAppNow) {
    show();
    bindEntry();
    startPublicAnalytics();
  }
})(typeof window !== 'undefined' ? window : this);
