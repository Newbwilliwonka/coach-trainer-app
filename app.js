/* Coach Trainer App. Hash routes: #/ (signed-out landing; signed-in default is Account)  |  #/signin  |  #/join  |  #/forgot  |  #/reset  |  #/subscriptions  |  #/workouts  |  #/w/<id>  |  #/w/<id>/edit  |  #/w/<id>/ex/<exId or new>  |  #/play/<id>  |  #/view/<id>  |  #/programs  |  #/tracking  |  #/tracking/client/<id>  |  #/tracking/dashboard  |  #/tracking/dashboard/client/<id>  |  #/tracking/dashboard/share/<id>  |  #/history  |  #/history/<key>  |  #/history/session/<id>  |  #/history/client/<id>/<key>  |  #/history/client/<id>/session/<id>  |  #/messages  |  #/messages/<id>  |  #/hub  |  #/hub/new  |  #/hub/<id>  |  #/hub/find  |  #/hub/requests  |  #/circuits  |  #/circuits/new  |  #/circuits/<id>  |  #/circuits/<id>/run  |  #/drills  |  #/drills/new  |  #/drills/<id>/setup  |  #/drills/<id>/view  |  #/drills/<id>/run  |  #/drills/sessions/new  |  #/drills/sessions/<id>  |  #/drills/sessions/<id>/view  |  #/drills/sessions/<id>/run  |  #/drills/send  |  #/drills/received/<id>/view  |  #/drills/scheduled/<owner>/<id>/view  |  #/drills/scheduled/<owner>/<id>/run  |  #/send  |  #/received  |  #/received/<id>  |  #/account  |  #/account/settings  |  #/account/client/<id>  |  #/admin
   A signed-out visit with no hash shows the public landing page. A signed-in visit with no hash, #, or #/ opens Account. */
(function () {
  'use strict';
  var M = window.WB, app = document.getElementById('app'), titleEl = document.getElementById('title'), backBtn = document.getElementById('back');
  var data = M.load(localStorage), selected = {}, draft = null;

  var signingOut = false, recoveryExchanging = false;
  function persist() {
    if (signingOut) return;
    archiveCurrent(); M.save(localStorage, data); scheduleCopySave(); scheduleSharePush(); if (!applyingLibrary) scheduleAccountSync(); scheduleGuestSave();
  }
  function persistLocal() { if (signingOut) return; archiveCurrent(); M.save(localStorage, data); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function getW(id) {
    var found = data.workouts.filter(function (w) { return w && String(w.id) === String(id); })[0];
    if (found) return found;
    return guests.filter(function (w) { return w && String(w.id) === String(id); })[0];
  }
  function toast(msg) { var t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 2200); }
  var RUN_NEEDS_NUMBERS = 'Fill in every number before running this workout.';
  var EMPTY_FIELDS = 'Fill in the highlighted fields.';
  // A stored exercise can be run only when every required number is actually filled in.
  function missingRequiredNumber(ex) {
    if (!ex) return true;
    var c = ex.modeConfig || {};
    if (ex.mode === 'cardio') return !(c.timeSec > 0) || c.timeSec > 99 * 60 + 59;
    if (!Number.isInteger(ex.sets) || ex.sets < 1) return true;
    if (ex.mode === 'reps' || ex.mode === 'intervals' || ex.mode === 'timer') {
      if (c.repsType === 'number' && !(Number.isInteger(c.count) && c.count >= 1)) return true;
      if (c.repsType === 'range' && (!(Number.isInteger(c.min) && c.min >= 1) || !(Number.isInteger(c.max) && c.max >= 1))) return true;
    }
    if (ex.mode === 'intervals' && !(c.workSec > 0)) return true;
    if (ex.mode === 'timer' && (!(c.workSec > 0) || !(typeof c.restSec === 'number' && c.restSec >= 0))) return true;
    if (ex.mode === 'stopwatch' && c.lapsEnabled !== false && !(Number.isInteger(c.lapCount) && c.lapCount >= 1)) return true;
    return false;
  }
  function workoutRunnable(w) {
    var view = M.withoutStopwatch(w);
    return !!(view && Array.isArray(view.items) && view.items.length && view.items.every(function (it) { return !missingRequiredNumber(it); }));
  }
  function reqOk(el) {
    var raw = String(el.value == null ? '' : el.value).trim();
    if (!/^\d+$/.test(raw)) return false;
    var n = Number(raw);
    var b = el.getAttribute('data-b') || '';
    if (b === 'cfg.ws' || b === 'cfg.rs' || b === 'cfg.ts') return n >= 0;
    if (b === 'cfg.wm' || b === 'cfg.rm' || b === 'cfg.tm') return true;
    return n >= 1;
  }
  // A real tap or keyboard focus clears a pre-filled number. A scroll does not.
  // Leaving a cleared field blank keeps it blank.
  var clearGesture = null;
  var clearTap = 0;
  var clearEdited = new WeakSet();
  var clearDecision = null;
  var clearWiping = false;
  function clearPrefilled(el) {
    if (!el || el.disabled || el.readOnly || !el.hasAttribute || !el.hasAttribute('data-clear') || el._wbClear) return;
    var original = el.value;
    if (original === '') return;
    var typed = false, mine = false;
    function stop() {
      if (el._wbClear !== stop) return;
      el._wbClear = null;
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('input', onInput);
      el.removeEventListener('blur', stop);
    }
    function onKey() { typed = true; }
    function onInput() { if (!mine) typed = true; }
    el.addEventListener('keydown', onKey);
    el.addEventListener('input', onInput);
    el.addEventListener('blur', stop);
    el._wbClear = stop;
    var started = Date.now();
    function wipe() {
      if (el._wbClear !== stop) return;
      if (typed || !el.isConnected) { stop(); return; }
      if (el.value === original) {
        mine = true;
        el.value = '';
        try { el.setSelectionRange(0, 0); } catch (err) {}
        clearWiping = true;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        clearWiping = false;
        mine = false;
      }
      if (Date.now() - started > 280) { stop(); return; }
      setTimeout(wipe, 40);
    }
    wipe();
  }
  function clearTarget(e) {
    return e.target && e.target.closest ? e.target.closest('input[data-clear]') : null;
  }
  function gestureMoved(e) {
    if (!clearGesture) return true;
    return clearGesture.moved || clearGesture.scrolled ||
      Math.abs(e.clientX - clearGesture.x) >= 10 || Math.abs(e.clientY - clearGesture.y) >= 10;
  }
  function fieldEdited(el) {
    return !!(el && clearEdited.has(el));
  }
  document.addEventListener('keydown', function (e) {
    var el = e.target;
    if (!el || !el.hasAttribute || !el.hasAttribute('data-clear')) return;
    if (e.key && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete')) clearEdited.add(el);
  }, true);
  document.addEventListener('input', function (e) {
    if (clearWiping) return;
    var el = e.target;
    if (!el || !el.hasAttribute || !el.hasAttribute('data-clear')) return;
    clearEdited.add(el);
  }, true);
  document.addEventListener('pointerdown', function (e) {
    var el = clearTarget(e);
    if (!el) { clearGesture = null; return; }
    clearGesture = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      el: el,
      moved: false,
      scrolled: false,
      wasFocused: el === document.activeElement
    };
  }, true);
  document.addEventListener('pointermove', function (e) {
    if (!clearGesture || e.pointerId !== clearGesture.id) return;
    if (Math.abs(e.clientX - clearGesture.x) >= 10 || Math.abs(e.clientY - clearGesture.y) >= 10) clearGesture.moved = true;
  }, true);
  window.addEventListener('scroll', function () {
    if (clearGesture) clearGesture.scrolled = true;
  }, true);
  document.addEventListener('pointerup', function (e) {
    if (!clearGesture || e.pointerId !== clearGesture.id) return;
    var el = clearGesture.el;
    var already = clearGesture.wasFocused;
    var moved = gestureMoved(e);
    clearGesture = null;
    var doClear = !moved && !(already && fieldEdited(el));
    clearDecision = { el: el, clear: doClear, at: Date.now() };
    if (!doClear) { clearTap = 0; return; }
    clearTap = Date.now();
    clearPrefilled(el);
  }, true);
  document.addEventListener('pointercancel', function (e) {
    if (!clearGesture || e.pointerId !== clearGesture.id) return;
    clearDecision = { el: clearGesture.el, clear: false, at: Date.now() };
    clearGesture = null;
    clearTap = 0;
  }, true);
  document.addEventListener('click', function (e) {
    var el = clearTarget(e);
    if (!el) return;
    if (clearDecision && clearDecision.el === el && Date.now() - clearDecision.at < 700) return;
    if (clearGesture) return;
    if (fieldEdited(el)) return;
    clearPrefilled(el);
  }, true);
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || !el.hasAttribute || !el.hasAttribute('data-clear')) return;
    if (clearGesture && clearGesture.el === el) return;
    clearPrefilled(el);
  });
  function go(h) { stopPublicAnalytics(); location.hash = h; }
  function hashBody() { return location.hash.replace(/^#\/?/, '').split('?')[0]; }
  function hashPage() { return hashBody().split('/')[0]; }
  // #/account/client/<id> is a linked trainer's view of that client's Account page.
  function accountClientId() {
    var parts = hashBody().split('/');
    if (parts[0] !== 'account' || parts[1] !== 'client' || !parts[2]) return '';
    try { return decodeURIComponent(parts[2]); } catch (e) { return parts[2]; }
  }
  function accountSettingsPage() {
    var parts = hashBody().split('/');
    return parts[0] === 'account' && parts[1] === 'settings' && !parts[2];
  }
  function ownAccountPage() {
    var on = hashPage() === 'account' && !accountClientId() && !accountSettingsPage();
    if (on) restorePendingTrialReturnHash();
    return on;
  }
  function onWorkoutList() { return hashPage() === 'workouts'; }
  function goWorkouts() { go('#/workouts'); }
  function calendarReturnHash() {
    var hash = '#/workouts';
    try {
      if (sessionStorage.getItem('wb.calendarFrom') === 'sessions') hash = '#/drills';
      sessionStorage.removeItem('wb.calendarFrom');
    } catch (e) {}
    return hash;
  }
  function clearCalendarFrom() {
    try { sessionStorage.removeItem('wb.calendarFrom'); } catch (e) {}
  }
  function scheduledSessionRoute() {
    var parts = hashBody().split('/');
    return hashPage() === 'drills' && parts[1] === 'scheduled' && (parts[4] === 'view' || parts[4] === 'run');
  }
  function sessionRouteLive(token, hash) {
    return token === routeToken && hashPage() === 'drills' && (!hash || location.hash === hash);
  }
  function drillSessionViewOpen() {
    var parts = hashBody().split('/');
    return parts[0] === 'drills' && (parts[1] === 'received' || parts[1] === 'scheduled') && (parts[3] === 'view' || parts[4] === 'view');
  }
  function drillBackHash() {
    var parts = hashBody().split('/');
    if (parts[1] === 'received' || parts[1] === 'scheduled') {
      try {
        var back = sessionStorage.getItem('wb.sessionViewBack') || '';
        if (back) return back;
      } catch (e) {}
      return '#/workouts';
    }
    if (parts[1] === 'sessions' && parts[3] === 'view') {
      try {
        var viewBack = sessionStorage.getItem('wb.sessionViewBack') || '';
        if (viewBack) return viewBack;
      } catch (e2) {}
    }
    if (!parts[1] || parts[1] === 'drills') return '#/workouts';
    return '#/drills';
  }
  function rememberSessionViewBack(hash) {
    try { sessionStorage.setItem('wb.sessionViewBack', hash || '#/workouts'); } catch (e) {}
  }
  function hashParam(name) {
    var hash = '';
    try { hash = location.hash || ''; } catch (e) { return ''; }
    var q = hash.indexOf('?');
    if (q === -1) return '';
    try { return new URLSearchParams(hash.slice(q + 1)).get(name) || ''; }
    catch (e) { return ''; }
  }
  function searchParam(name) {
    try { return new URLSearchParams(location.search || '').get(name) || ''; }
    catch (e) { return ''; }
  }
  function trialRootHash() {
    var hash = '';
    try { hash = location.hash || ''; } catch (e) { return false; }
    return hash === '' || hash === '#' || hash === '#/';
  }
  function trialPickerWanted() {
    if (searchParam('trial') !== '1') return false;
    return trialRootHash();
  }
  var trialPickerLive = false;
  function trialPickerShowing() {
    return !!trialPickerLive;
  }
  var PLAN_PICK_KEY = 'wb.plan.pick';
  var TRIAL_PICK_KEY = 'wb.trial.pick';
  var TRIAL_FLOW_KEY = 'wb.trial.flow';
  function trialStoreGet(key) {
    var value = '';
    try { value = sessionStorage.getItem(key) || ''; } catch (e) {}
    if (value) return value;
    try { value = localStorage.getItem(key) || ''; } catch (e2) {}
    return value || '';
  }
  function trialStoreSet(key, value) {
    try { sessionStorage.setItem(key, value); } catch (e) {}
    try { localStorage.setItem(key, value); } catch (e2) {}
  }
  function trialStoreRemove(key) {
    try { sessionStorage.removeItem(key); } catch (e) {}
    try { localStorage.removeItem(key); } catch (e2) {}
  }
  function rememberTrialFlow() {
    trialStoreSet(TRIAL_FLOW_KEY, '1');
  }
  function rememberTrialPick(id) {
    if (id !== 'trainer' && id !== 'master_trainer') return;
    trialStoreSet(TRIAL_PICK_KEY, id);
    rememberTrialFlow();
  }
  function clearTrialPick() {
    trialStoreRemove(TRIAL_PICK_KEY);
    trialStoreRemove(TRIAL_FLOW_KEY);
  }
  function userMeta(session) {
    var user = session && session.user;
    return (user && (user.user_metadata || user.raw_user_meta_data)) || null;
  }
  function trialOfferFromSession(session) {
    var meta = userMeta(session);
    return !!(meta && (meta.trial_offer === true || meta.trial_offer === 'true'));
  }
  function trialPlanFromSession(session) {
    var meta = userMeta(session);
    var plan = meta && meta.trial_plan;
    return plan === 'trainer' || plan === 'master_trainer' ? plan : '';
  }
  function trialUrlPlan() {
    var plan = searchParam('plan') || hashParam('plan');
    return plan === 'trainer' || plan === 'master_trainer' ? plan : '';
  }
  function trialUrlOn() {
    return searchParam('trial') === '1' || hashParam('trial') === '1';
  }
  function regularNonTrialVisit() {
    if (trialUrlOn()) return false;
    var hash = '';
    try { hash = location.hash || ''; } catch (e) { hash = ''; }
    if (hash === '' || hash === '#' || hash === '#/') return true;
    var page = hashPage();
    return page === 'join' || page === 'signin';
  }
  function clearStaleTrialFlags() {
    if (!regularNonTrialVisit()) return;
    clearTrialPick();
  }
  function trialFlowOn() {
    if (trialUrlOn()) {
      rememberTrialFlow();
      var urlPlan = trialUrlPlan();
      if (urlPlan) rememberTrialPick(urlPlan);
      return true;
    }
    return trialStoreGet(TRIAL_FLOW_KEY) === '1';
  }
  function trialPlanPick() {
    var stored = trialStoreGet(TRIAL_PICK_KEY);
    if (stored === 'trainer' || stored === 'master_trainer') return stored;
    var urlPlan = trialUrlPlan();
    if (urlPlan) return urlPlan;
    var pick = planPick();
    return pick === 'trainer' || pick === 'master_trainer' ? pick : '';
  }
  function trialMembershipSettled(profile) {
    if (!profile) return false;
    if (profile.complimentary === true) return true;
    if (profile.trial_rejected_at) return true;
    var membership = profile.membership;
    if (membership === 'free_client' || membership === 'enthusiast') return true;
    if (membership === 'trainer' || membership === 'master_trainer') return true;
    if (profile.billing_status === 'trialing' || profile.billing_status === 'active') return true;
    return false;
  }
  function forgetServerTrial() {
    if (!window.WBAuth || !WBAuth.forgetTrialOffer) return Promise.resolve();
    return Promise.resolve().then(function () { return WBAuth.forgetTrialOffer(); }).then(function () {}, function () {});
  }
  function trialIntentPending(session) {
    if (trialFlowOn()) return true;
    if (!trialOfferFromSession(session)) return false;
    rememberTrialFlow();
    var plan = trialPlanFromSession(session);
    if (plan) rememberTrialPick(plan);
    return true;
  }
  function settleTrialIntent(session, profile) {
    if (!trialMembershipSettled(profile)) return false;
    if (trialStoreGet(TRIAL_FLOW_KEY) === '1' || trialOfferFromSession(session)) {
      clearTrialPick();
      forgetServerTrial();
    }
    return true;
  }
  function shouldOpenTrialPicker(session, profile) {
    if (trialMembershipSettled(profile)) {
      settleTrialIntent(session, profile);
      return false;
    }
    return trialIntentPending(session);
  }
  function rememberPlanPick(id) {
    if (!window.WBMembership || !WBMembership.canSelectIntended(id)) return;
    try { sessionStorage.setItem(PLAN_PICK_KEY, id); } catch (e) {}
  }
  function clearPlanPick() {
    try { sessionStorage.removeItem(PLAN_PICK_KEY); } catch (e) {}
  }
  function planPick() {
    var fromHash = hashParam('plan');
    if (fromHash && window.WBMembership && WBMembership.canSelectIntended(fromHash)) {
      // Trial URLs keep the plan on wb.trial.pick. A later regular sign-in
      // must not treat that leftover as a paid checkout selection.
      if (!trialUrlOn() && trialStoreGet(TRIAL_FLOW_KEY) !== '1') rememberPlanPick(fromHash);
      return fromHash;
    }
    var stored = '';
    try { stored = sessionStorage.getItem(PLAN_PICK_KEY) || ''; } catch (e) {}
    if (stored && window.WBMembership && WBMembership.canSelectIntended(stored)) return stored;
    return '';
  }
  function planPickTier() {
    var id = planPick();
    return id && window.WBMembership ? WBMembership.tier(id) : null;
  }
  var betaPricingOn = true;
  function planPickLine(tier) {
    if (!tier) return '';
    return tier.name + ' · ' + WBMembership.priceLine(tier, betaPricingOn);
  }
  function chargedBeta(profile) {
    if (window.WBMembership && WBMembership.betaLockValid && WBMembership.betaLockValid(profile)) return true;
    return betaPricingOn === true;
  }
  function betaNoteText() {
    return betaPricingOn
      ? 'Lifetime beta pricing for the first 100 subscribers'
      : 'Standard monthly pricing.';
  }
  function loadBetaPricing() {
    var read = window.WBAuth && WBAuth.betaPricing ? WBAuth.betaPricing() : Promise.resolve(null);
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
  function clearHashParam(name) {
    var hash = '';
    try { hash = location.hash || ''; } catch (e) { return; }
    var q = hash.indexOf('?');
    if (q === -1) return;
    var params;
    try { params = new URLSearchParams(hash.slice(q + 1)); }
    catch (e) { return; }
    if (!params.has(name)) return;
    params.delete(name);
    var rest = params.toString();
    var next = hash.slice(0, q) + (rest ? '?' + rest : '');
    if (next === hash) return;
    try {
      var u = new URL(location.href);
      history.replaceState(null, '', u.pathname + u.search + next);
    } catch (e) {}
  }
  var pendingCheckoutSuccess = false;
  var pendingTrialSuccess = false;
  var pendingTrialSessionId = '';
  var trialWatchTimer = 0;
  var trialReturnHold = '';
  var repeatTrialOn = false;
  function stopTrialWatch() {
    if (!trialWatchTimer) return;
    clearTimeout(trialWatchTimer);
    trialWatchTimer = 0;
  }
  function dropTrialReturnHash() {
    if (hashParam('checkout') === 'success') clearHashParam('checkout');
    if (hashParam('trial') === '1') clearHashParam('trial');
    if (hashParam('session_id')) clearHashParam('session_id');
  }
  function rememberTrialReturn() {
    pendingTrialSuccess = true;
    var sid = hashParam('session_id');
    if (sid) pendingTrialSessionId = sid;
  }
  function clearTrialReturn() {
    pendingTrialSuccess = false;
    pendingTrialSessionId = '';
    trialReturnHold = '';
    stopTrialWatch();
  }
  function trialReturnAccountHash() {
    return '#/account?checkout=success&trial=1' + (pendingTrialSessionId ? '&session_id=' + encodeURIComponent(pendingTrialSessionId) : '');
  }
  function restorePendingTrialReturnHash() {
    if (!pendingTrialSuccess) return;
    if (hashPage() !== 'account' || accountClientId() || accountSettingsPage()) return;
    var missingCheckout = hashParam('checkout') !== 'success' || hashParam('trial') !== '1';
    var missingSession = !!pendingTrialSessionId && hashParam('session_id') !== pendingTrialSessionId;
    if (!missingCheckout && !missingSession) return;
    try {
      var u = new URL(location.href);
      history.replaceState(null, '', u.pathname + u.search + trialReturnAccountHash());
    } catch (e) {}
  }
  function finishTrialReturn() {
    clearTrialReturn();
    dropTrialReturnHash();
  }
  function clearAccountSessionFlags() {
    finishTrialReturn();
    clearTrialPick();
    clearPlanPick();
    pendingCheckoutSuccess = false;
  }
  function trialReturnWanted() {
    return hashParam('trial') === '1' || pendingTrialSuccess;
  }
  function trialActivationPending(profile) {
    var returning = pendingTrialSuccess || (hashParam('checkout') === 'success' && hashParam('trial') === '1') || (hashParam('trial') === '1' && !!hashParam('session_id'));
    if (!returning) return false;
    if (profile && trialReturnSettled(profile)) {
      // A rejected trial still needs the checkout hash so Account can show
      // the repeat-trial notice. Successful activation can drop it now.
      if (profile.trial_rejected_at) clearTrialReturn();
      else finishTrialReturn();
      return false;
    }
    return true;
  }
  function trialUpgradeHidden() {
    if (trialPickerWanted()) return true;
    if (trialActivationPending(cachedProfile)) return true;
    if (!signedInNow) return false;
    if (cachedProfile && trialMembershipSettled(cachedProfile)) return false;
    return trialUrlOn() || trialStoreGet(TRIAL_FLOW_KEY) === '1';
  }
  function trialReturnSettled(profile) {
    if (!profile) return false;
    if (profile.trial_rejected_at) return true;
    if (profile.billing_status === 'trialing') return true;
    // A converted trial is a paid Trainer / Master Trainer plan. Other statuses
    // (Enthusiast still active, a returning customer's canceled plan) can be the
    // state before the trial grant lands, so activation is still pending.
    var m = profile.membership;
    return profile.billing_status === 'active' && (m === 'trainer' || m === 'master_trainer');
  }
  function checkoutNotice(page, profile) {
    var value = hashParam('checkout');
    if ((page === 'account' || page === 'subscriptions') && value === 'success') {
      clearPlanPick();
      pendingCheckoutSuccess = false;
      if (page === 'account' && trialReturnWanted()) {
        if (trialReturnSettled(profile)) {
          if (profile && profile.trial_rejected_at) clearTrialReturn();
          else finishTrialReturn();
          return '';
        }
        rememberTrialReturn();
        return trialReturnHold || 'Your 2-week free trial is activating.';
      }
      return 'Payment received, your plan is activating.';
    }
    if (page === 'subscriptions' && value === 'cancel') clearPlanPick();
    if (page === 'subscriptions' && value === 'cancel') return "Checkout was canceled. You can subscribe whenever you're ready.";
    return '';
  }
  function stripePaid(profile) {
    if (!profile || profile.complimentary === true || !profile.stripe_customer_id) return false;
    return !!(window.WBMembership && WBMembership.activePaidPlan(profile));
  }
  function billingUrl(url) {
    return window.WBBilling && WBBilling.httpsUrl ? WBBilling.httpsUrl(url) : '';
  }
  backBtn.onclick = function () {
    // Edit profile closes from the header arrow. A required name lock, or a save
    // still in flight, must not fall through into the page underneath.
    var profileSheet = document.getElementById('profile-sheet');
    if (profileSheet) {
      if (profileSheet.getAttribute('data-required') !== '1' && !profileSheet.classList.contains('is-saving')) closeProfileSheet(true);
      return;
    }
    var page = hashPage();
    if ((page === 'programs' || page === 'preview') && window.WBPreview && WBPreview.back()) return;
    if (backBtn.hidden) return;
    if (page === 'signin' || page === 'join' || page === 'forgot' || page === 'reset') return;
    if (page === 'programs' || page === 'preview') return go(calendarReturnHash());
    if (page === 'tracking') {
      var backTail = hashBody().split('/');
      if (backTail[1] === 'dashboard' && backTail[2]) return go('#/tracking/dashboard');
      // A client's History peels back to the trainer's own History, the same
      // place the browser returns after the menu pick.
      if (backTail[1] === 'client' && backTail[2]) return go('#/tracking');
      return goWorkouts();
    }
    if (page === 'history') {
      if (hashBody().split('/')[1]) return go(historyListHash());
      return goWorkouts();
    }
    var p = location.hash.split('/');
    if (p[1] === 'play' || p[1] === 'view') return WBPlayer.requestEnd();
    if (page === 'messages' && hashBody().split('/')[1]) return go('#/messages');
    if (page === 'hub') {
      var hubBits = hashBody().split('/');
      if (hubBits[2] === 'edit' && hubBits[1]) return go('#/hub/' + hubBits[1]);
      if (hubBits[1] === 'find' && hubBits[2]) return go('#/hub/find');
      if (hubBits[1]) return go('#/hub');
      return goWorkouts();
    }
    if (page === 'circuits') {
      if (window.WBCircuitSession && WBCircuitSession.back()) return;
      if (window.WBCircuits && WBCircuits.back()) return;
      return goWorkouts();
    }
    if (page === 'drills') {
      if (window.WBDrillRun && WBDrillRun.back && WBDrillRun.back()) return;
      return go(drillBackHash());
    }
    if (page === 'send') return goWorkouts();
    if (page === 'received') return go(hashBody().split('/')[1] ? '#/received' : '#/workouts');
    if (page === 'client') return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
    if (accountSettingsPage()) return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
    if (accountClientId()) return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
    if (page === 'admin') return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
    if (page === 'w') {
      var segs = hashBody().split('/');
      if (segs[2] === 'ex') return go('#/w/' + segs[1] + '/edit');
      var opened = getW(segs[1]);
      var back = receivedBack(opened);
      if (back) return go(back);
      if (segs[2] === 'edit') return go('#/workouts');
    }
    go(p.length > 3 ? '#/w/' + p[2] : '#/workouts');
  };
  // A tap that misses Back lands on the title. While the arrow is showing, that
  // tap runs Back's own click, including whatever confirm that page already uses.
  // A control drawn inside the title (rename a workout or circuit) keeps its action.
  titleEl.addEventListener('click', function (e) {
    if (backBtn.hidden) return;
    // Enter (keydown) and Space (keyup) already run Back. Ignore the extra click
    // a button role would also fire for those keys.
    if (e && e.detail === 0) return;
    var t = e.target;
    if (t && t.closest && t.closest('button, a, input, textarea, select, label')) return;
    backBtn.click();
  });
  var TITLE_CONTROLS = 'button, a, input, textarea, select, label';
  var titleSpaceHeld = false;
  function releaseTitleSpace() { titleSpaceHeld = false; }
  function titleHasControl() {
    return !!(titleEl && titleEl.querySelector(TITLE_CONTROLS));
  }
  function titleActsAsBack() {
    return !!(titleEl && backBtn && !backBtn.hidden && titleEl.getAttribute('role') === 'button');
  }
  function isSpaceKey(e) { return !!(e && (e.key === ' ' || e.key === 'Spacebar')); }
  // Android Touch to Search ignores user-select on a plain heading and grabs the
  // next text node. A real button role stops that while Back is showing.
  function syncTitleButton() {
    if (!titleEl || !backBtn) return;
    if (backBtn.hidden) releaseTitleSpace();
    var on = !backBtn.hidden && !titleHasControl();
    if (on) {
      if (titleEl.getAttribute('role') !== 'button') titleEl.setAttribute('role', 'button');
      if (titleEl.getAttribute('tabindex') !== '0') titleEl.setAttribute('tabindex', '0');
      return;
    }
    if (titleEl.getAttribute('role') === 'button') titleEl.removeAttribute('role');
    if (titleEl.getAttribute('tabindex') === '0') titleEl.removeAttribute('tabindex');
  }
  // Match a native button: Enter activates on keydown, Space on keyup, and a
  // held key does not repeat. Space is released before any confirm can open.
  titleEl.addEventListener('keydown', function (e) {
    if (!e || !titleActsAsBack()) return;
    var space = isSpaceKey(e);
    if (e.key !== 'Enter' && !space) return;
    if (e.repeat) {
      if (space) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (space) titleSpaceHeld = true;
    else backBtn.click();
  });
  titleEl.addEventListener('keyup', function (e) {
    if (!isSpaceKey(e)) return;
    var held = titleSpaceHeld;
    titleSpaceHeld = false;
    if (!held || !titleActsAsBack()) return;
    e.preventDefault();
    backBtn.click();
  });
  titleEl.addEventListener('blur', releaseTitleSpace);
  titleEl.addEventListener('focusout', releaseTitleSpace);
  if (window.MutationObserver && backBtn && titleEl) {
    var titleButtonObs = new MutationObserver(function () { syncTitleButton(); });
    titleButtonObs.observe(backBtn, { attributes: true, attributeFilter: ['hidden'] });
    titleButtonObs.observe(titleEl, { childList: true, subtree: true });
  }
  syncTitleButton();

  function onAuthPage() { var p = hashPage(); return p === 'signin' || p === 'join' || p === 'reset'; }
  var INVITE_KEY = 'wb.invite', INVITE_USER_KEY = 'wb.inviteUser', INVITE_EMAIL_KEY = 'wb.inviteEmail';
  var TRAINER_KEY = 'wb.trainer', pendingInviteNotice = null;
  function pendingCode() { try { return sessionStorage.getItem(INVITE_KEY) || ''; } catch (e) { return ''; } }
  function inviteOwnerId() { try { return sessionStorage.getItem(INVITE_USER_KEY) || ''; } catch (e) { return ''; } }
  function inviteOwnerEmail() { try { return sessionStorage.getItem(INVITE_EMAIL_KEY) || ''; } catch (e) { return ''; } }
  function clearInviteOwner() {
    try {
      sessionStorage.removeItem(INVITE_USER_KEY);
      sessionStorage.removeItem(INVITE_EMAIL_KEY);
    } catch (e) {}
  }
  // The sign-up that submitted the code. A later account must not inherit it.
  function bindInviteOwner(who) {
    who = who || {};
    var id = who.id ? String(who.id) : '';
    var email = who.email ? String(who.email).replace(/^\s+|\s+$/g, '').toLowerCase() : '';
    try {
      if (id) sessionStorage.setItem(INVITE_USER_KEY, id);
      else sessionStorage.removeItem(INVITE_USER_KEY);
      if (email) sessionStorage.setItem(INVITE_EMAIL_KEY, email);
      else sessionStorage.removeItem(INVITE_EMAIL_KEY);
    } catch (e) {}
  }
  // inviteArrival only steers the first screen to create-account. inviteVisit is
  // the same code for the rest of this page, so #/join can clear the steering
  // flag without forgetting who the link belongs to. Both die when the code is
  // cleared, including on sign-out, which reloads the page.
  var inviteArrival = '', inviteVisit = '', inviteVisitChecked = false, inviteVisitReading = false, inviteOpenedSignedOut = false, releasedInvites = {};
  function rememberCode(code) {
    var prev = '';
    try { prev = sessionStorage.getItem(INVITE_KEY) || ''; } catch (e) {}
    try { if (code) sessionStorage.setItem(INVITE_KEY, code); else sessionStorage.removeItem(INVITE_KEY); } catch (e2) {}
    if (!code || code !== prev) clearInviteOwner();
    if (!code) {
      inviteArrival = '';
      inviteVisit = '';
      inviteVisitChecked = false;
      inviteVisitReading = false;
      inviteOpenedSignedOut = false;
    }
  }
  // A code already claimed by a submitted sign-up stays saved for that person's
  // confirm-email return. It is not offered in a later create-account form.
  function inviteCodeForForm() {
    if (inviteOwnerId() || inviteOwnerEmail()) return '';
    return pendingCode();
  }
  function linkInviteCode() {
    var code = '';
    try {
      code = new URLSearchParams(location.search).get('invite') || '';
      if (!code) code = new URLSearchParams(location.hash.split('?')[1] || '').get('invite') || '';
    } catch (e) {}
    return code ? WBInvites.normalizeCode(code) : '';
  }
  // Trainer links keep ?invite= in the search string across hash changes.
  // Copy the code once, then drop it from the URL. A later route() must not
  // write it back after a successful redeem cleared sessionStorage.
  function captureInvite() {
    var code = linkInviteCode();
    if (!code || releasedInvites[code]) {
      if (code) stripInviteFromUrl();
      return;
    }
    rememberCode(code);
    // A fresh link is a new entry. It does not keep a previous sign-up's claim.
    clearInviteOwner();
    inviteArrival = code;
    inviteVisit = code;
    inviteVisitChecked = false;
    inviteVisitReading = false;
    inviteOpenedSignedOut = false;
    stripInviteFromUrl();
  }
  function releaseInvite(code) {
    var used = '';
    try { used = WBInvites.normalizeCode(code || '') || pendingCode(); } catch (e) { used = pendingCode(); }
    if (inviteArrival) releasedInvites[inviteArrival] = true;
    if (used) releasedInvites[used] = true;
    rememberCode('');
    stripInviteFromUrl();
  }
  function stripInviteFromUrl() {
    try {
      var u = new URL(location.href);
      var changed = false;
      if (u.searchParams.has('invite')) {
        u.searchParams.delete('invite');
        changed = true;
      }
      var rawHash = u.hash || '';
      var q = rawHash.indexOf('?');
      if (q !== -1) {
        var hashParams = new URLSearchParams(rawHash.slice(q + 1));
        if (hashParams.has('invite')) {
          hashParams.delete('invite');
          var rest = hashParams.toString();
          u.hash = rawHash.slice(0, q) + (rest ? '?' + rest : '');
          changed = true;
        }
      }
      if (!changed) return;
      var search = u.searchParams.toString();
      var path = u.pathname || '/';
      if (path === '//' || path === '') path = '/';
      history.replaceState(null, '', path + (search ? '?' + search : '') + (u.hash || ''));
    } catch (e) {}
  }
  function signedOutHome() {
    if (linkInviteCode() || inviteArrival) return '#/join';
    if (searchParam('trial') === '1' && trialRootHash()) return '#/join';
    return '';
  }
  function goTrialCreateAccount() {
    rememberTrialFlow();
    hideLanding();
    if (hashPage() === 'join') {
      renderSign('up');
      return;
    }
    go('#/join');
  }
  // Signed-out visitors, including right after sign-out, land on the marketing page.
  function goSignedOutHome() {
    if (linkInviteCode() || inviteArrival) return go('#/join');
    if (trialPickerWanted()) return goTrialCreateAccount();
    if (location.hash === '' || location.hash === '#') {
      showLanding();
      syncChrome();
      return;
    }
    location.hash = '';
  }
  function takeInviteNotice() { var n = pendingInviteNotice; pendingInviteNotice = null; return n; }
  function inviteWaiting(err) {
    var msg = String(err && err.message || '').replace(/^\s+|\s+$/g, '');
    return msg === 'Choose a plan to continue.';
  }
  function inviteMessage(err) {
    return String(err && err.message || '').replace(/^\s+|\s+$/g, '');
  }
  function inviteFailureKind(err) {
    return window.WBInvites.inviteFailureKind(err);
  }
  function noteRedeemedInvite(code, res) {
    releaseInvite(code);
    pendingInviteNotice = { text: (res && res.message) || 'Invite applied.', isError: false };
    if (!(res && res.membership && window.WBMembership && WBMembership.tier(res.membership))) return;
    var next = {};
    var prior = cachedProfile;
    if (prior) Object.keys(prior).forEach(function (key) { next[key] = prior[key]; });
    next.membership = res.membership;
    // Keep a loaded ban flag if the redeem result does not carry one.
    if (prior && Object.prototype.hasOwnProperty.call(prior, 'banned_at') && !Object.prototype.hasOwnProperty.call(next, 'banned_at')) next.banned_at = prior.banned_at;
    // A valid invite makes a Free Client with full access.
    // The next profile read confirms it from the server.
    if (res.membership === 'free_client') next.full_access = true;
    cachedProfile = next;
  }
  var inviteRedeemFlight = null, inviteSettled = '', inviteTriedRoute = -1, inviteTriedCode = '';
  function inviteCodeFromSession(session) {
    var user = session && session.user;
    var meta = user && (user.user_metadata || user.raw_user_meta_data);
    if (!meta || !window.WBInvites) return '';
    var code = WBInvites.normalizeCode(meta.invite_code || '');
    return WBInvites.codeIsWellFormed(code) ? code : '';
  }
  function forgetServerInvite() {
    if (!WBAuth.forgetInviteCode) return Promise.resolve();
    return Promise.resolve().then(function () { return WBAuth.forgetInviteCode(); }).then(function () {}, function () {});
  }
  function sessionEmail(session) {
    var user = session && session.user;
    return user && user.email ? String(user.email).replace(/^\s+|\s+$/g, '').toLowerCase() : '';
  }
  // A saved code belongs to this sign-up, the account created with it, or the
  // invite link opened on this visit. It does not belong to any other account.
  function storedCodeOwnedBy(session) {
    var code = pendingCode();
    if (!code || !session || !session.user) return '';
    var id = session.user.id ? String(session.user.id) : '';
    var email = sessionEmail(session);
    if (id && inviteOwnerId() === id) return code;
    if (email && inviteOwnerEmail() === email) return code;
    var fromAccount = inviteCodeFromSession(session);
    if (fromAccount && fromAccount === code) return code;
    if (inviteArrival && inviteArrival === code) return code;
    if (inviteVisit === code && !inviteOpenedSignedOut && !inviteVisitReading) {
      // A finished read with no owner is the signed-out open. A pending read
      // is not an owner and is not redeemed.
      if (!inviteVisitChecked) return '';
      if (!inviteOwnerId() && !inviteOwnerEmail()) return code;
      if (id && inviteOwnerId() === id) return code;
      if (email && inviteOwnerEmail() === email) return code;
    }
    return '';
  }
  // The first successful session read after the link decides the owner.
  // While that read is pending, nobody is bound and nothing is redeemed.
  // A failed read drops the saved code. The person opens the link again.
  function finishInviteVisitCheck(session) {
    var code = inviteVisit;
    if (!code || pendingCode() !== code || inviteVisitChecked || inviteVisitReading) return;
    inviteVisitChecked = true;
    if (!session || !session.user) {
      inviteOpenedSignedOut = true;
      return;
    }
    if (!inviteOwnerId() && !inviteOwnerEmail()) {
      bindInviteOwner({ id: session.user.id, email: session.user.email });
    }
  }
  function noteInviteVisitSession() {
    var code = inviteVisit;
    if (!code || pendingCode() !== code || inviteVisitChecked || inviteVisitReading) return;
    var pending;
    try { pending = WBAuth.session ? WBAuth.session() : Promise.resolve(null); }
    catch (e) { rememberCode(''); return; }
    inviteVisitReading = true;
    Promise.resolve(pending).then(function (session) {
      inviteVisitReading = false;
      if (inviteVisit !== code || pendingCode() !== code || inviteVisitChecked) return;
      finishInviteVisitCheck(session);
    }, function () {
      inviteVisitReading = false;
      if (inviteVisit !== code || pendingCode() !== code) return;
      rememberCode('');
    });
  }
  function dropForeignInvite(session) {
    var stored = pendingCode();
    if (!stored || !session || !session.user) return;
    // The visit read is still in flight. Leave the code until it settles.
    if (inviteVisit === stored && (inviteVisitReading || !inviteVisitChecked)) return;
    if (storedCodeOwnedBy(session)) return;
    releaseInvite(stored);
  }
  // One auto-redeem path. A code saved in this tab is applied only to the
  // sign-up that entered it. The auth user's own sign-up code still applies
  // after the confirm-email round trip, including on another device.
  // A waiting-for-approval error keeps the code for that same account.
  function redeemStoredInvite(session) {
    if (inviteVisit && pendingCode() === inviteVisit && (inviteVisitReading || !inviteVisitChecked)) return Promise.resolve();
    dropForeignInvite(session);
    var stored = pendingCode();
    var code = (session && session.user) ? (stored || inviteCodeFromSession(session)) : '';
    if (!code || !WBAuth.redeemInvite) return Promise.resolve();
    if (inviteSettled === code) {
      if (!stored) return forgetServerInvite();
      return Promise.resolve();
    }
    // One automatic try per route change, so a 500 cannot spin in place.
    if (inviteTriedRoute === routeToken && inviteTriedCode === code) return Promise.resolve();
    if (inviteRedeemFlight) return inviteRedeemFlight;
    inviteTriedRoute = routeToken;
    inviteTriedCode = code;
    var flight;
    flight = Promise.resolve().then(function () {
      return WBAuth.redeemInvite(code);
    }).then(function (res) {
      inviteSettled = code;
      if (!stored || pendingCode() === code) noteRedeemedInvite(code, res);
      return forgetServerInvite();
    }, function (err) {
      var kind = inviteFailureKind(err);
      if (kind !== 'terminal') {
        if (!inviteWaiting(err)) pendingInviteNotice = { text: inviteMessage(err) || 'Could not use that invite.', isError: true };
        return;
      }
      inviteSettled = code;
      if (!stored || pendingCode() === code) releaseInvite(code);
      pendingInviteNotice = { text: inviteMessage(err) || 'Could not use that invite.', isError: true };
      return forgetServerInvite();
    }).then(function () {
      if (inviteRedeemFlight === flight) inviteRedeemFlight = null;
    });
    inviteRedeemFlight = flight;
    return flight;
  }
  function rememberTrainer(trainerId, clientId) {
    try {
      if (trainerId && clientId) localStorage.setItem(TRAINER_KEY, JSON.stringify({ trainerId: trainerId, clientId: clientId }));
      else localStorage.removeItem(TRAINER_KEY);
    } catch (e) {}
  }
  function rememberedTrainer() {
    try {
      var raw = localStorage.getItem(TRAINER_KEY) || '';
      if (!raw) return null;
      if (raw.charAt(0) !== '{') return { trainerId: raw, clientId: '' };
      return JSON.parse(raw);
    } catch (e) { return null; }
  }
  function syncTrainerWorkouts(conn, clientId) {
    var prev = rememberedTrainer();
    if (conn && conn.trainerId) { rememberTrainer(conn.trainerId, clientId); return; }
    if (!prev || (clientId && prev.clientId && prev.clientId !== clientId)) return;
    data.workouts = WBInvites.withoutTrainerWorkouts(data.workouts, prev.trainerId);
    persist();
    rememberTrainer('');
  }
  var levelNoteOn = false;
  function levelTier(profile) {
    if (!profile || !window.WBMembership) return null;
    var active = WBMembership.tier(profile.membership);
    if (active) return active;
    return WBMembership.tier(profile.intended_plan);
  }
  function levelCan(profile, action) {
    if (!window.WBPrograms) return false;
    return WBPrograms.buttons(WBPrograms.roleOf(profile)).indexOf(action) >= 0;
  }
  function ownWorkoutCount() {
    var n = 0;
    (data.workouts || []).forEach(function (w) { if (w && !w.sourceTrainerId) n++; });
    return n;
  }
  function atWorkoutCap(profile) {
    var tier = levelTier(profile);
    if (!tier || tier.workoutCap == null) return false;
    return ownWorkoutCount() >= tier.workoutCap;
  }
  function loadGateProfile() {
    function read() {
      var pending = WBAuth.profile ? WBAuth.profile() : Promise.resolve(null);
      return Promise.resolve().then(function () { return pending; });
    }
    function fromProfile(profile) {
      if (profile) cachedProfile = profile;
      return { profile: profile || cachedProfile, known: true };
    }
    // A failed read keeps a level already loaded. With none, the lock stays closed.
    function fromFailure() {
      return { profile: cachedProfile, known: true };
    }
    return read().then(fromProfile, function () {
      return read().then(fromProfile, fromFailure);
    });
  }
  function circuitsAllowed(profile) {
    var email = profile && profile.email;
    if (window.WBProfile && WBProfile.isAdminEmail(email)) return true;
    var ent = window.WBMembership && WBMembership.entitlements(profile);
    return !!(ent && ent.active && ent.tier && ent.tier.id === 'master_trainer');
  }
  function trainerPlanHtml() {
    return '<div id="level-note" role="dialog" aria-label="Your plan">' +
      '<h2 class="plan-note-title">Your plan: Trainer</h2>' +
      '<p class="plan-note-copy">Upgrade to Master Trainer to unlock the tools marked Master Trainer below.</p>' +
      '<div class="plan-note-actions"><button class="pri" type="button" id="level-upgrade">Upgrade</button>' +
      '<button type="button" id="level-dismiss">Not now</button></div></div>';
  }
  function levelNoteHtml(profile) {
    var tier = levelTier(profile);
    if (tier && tier.id === 'trainer' && onWorkoutList()) return trainerPlanHtml();
    var name = tier ? tier.name : 'Your plan';
    var lines = tier && tier.available ? tier.available : [];
    var h = '<div id="level-note" role="dialog" aria-label="Your plan">';
    h += '<div class="name">' + esc(name) + '</div>';
    h += '<p class="mute">Your plan can:</p>';
    lines.forEach(function (line) { h += '<p class="mute">' + esc(line) + '</p>'; });
    h += '<div class="actions"><button class="pri" type="button" id="level-upgrade">Upgrade</button>';
    h += '<button type="button" id="level-dismiss">Not now</button></div></div>';
    return h;
  }
  function renderLevelNote(profile) {
    levelNoteOn = false;
    titleEl.textContent = 'Your plan';
    backBtn.hidden = false;
    document.body.classList.add('wp-plan');
    app.innerHTML = levelNoteHtml(profile);
    syncFieldPage();
    app.onclick = function (e) {
      if (e.target.closest('#level-upgrade')) return go('#/subscriptions');
      if (e.target.closest('#level-dismiss')) return goWorkouts();
    };
    app.oninput = null;
    app.onchange = null;
  }
  var routeToken = 0;
  var drillRows = null;
  var drillReq = 0;
  var drillLoadedFor = 0;
  var drillLoadFailedFor = 0;
  var drillLock = false;
  var drillGen = 0;
  var drillOwner = 0;
  var drillBusyLabel = '';
  var drillLoadError = '';
  var sessionRows = null;
  var sessionLoadError = '';
  var sessionCopies = null;
  var sessionCopyError = '';
  var sessionPick = [];
  var sessionEditId = '';
  var sessionEditName = '';
  var sessionEditReady = '';
  var sessionRenaming = false;
  var sessionViewIndex = 0;
  var sessionSaveBusy = false;
  var sessionCopyGen = 0;
  var sessionCopyPull = 0;
  var listInviteNote = null;
  var listInviteHeld = false;
  var cachedProfile = null, applyingCopies = false, copyStamp = {}, copySaveGen = {}, copyFlight = {}, copyPending = {}, removedCopies = [], pullToken = 0, profileLookup = 0;
  var copyBaselineReady = false;
  var profileGateOn = false, accessWaitOn = false, profileSheetRequired = false, profilePhotoBlob = null, profileObjectUrl = '', profileKeyBound = false;
  var shareState = window.WBSharing ? WBSharing.initialState() : null;
  var shareUser = '', shareLoadGen = 0, shareSaveGen = 0, linkShareChoice = true;
  var shareLookup = null, shareSessionFlight = false, shareRetryTimer = null, shareRetryWait = 1000;
  var pushFlight = null, pushPending = false, pushTimer = null, pushWait = 1000;
  var sharePushNeedsResume = false;
  var COPY_RETURN = 'wb.copyReturn';
  function setCopyReturn(hash) {
    try {
      if (hash) sessionStorage.setItem(COPY_RETURN, hash);
      else sessionStorage.removeItem(COPY_RETURN);
    } catch (e) {}
  }
  function receivedBack(w) {
    if (!w || !w.sourceTrainerId) return '';
    try { return sessionStorage.getItem(COPY_RETURN) || ''; } catch (e) { return ''; }
  }
  function copyLocked(w) {
    if (w && w.remoteLocked) return true;
    if (w && w.remoteEditable) return false;
    if (!w || !w.sourceTrainerId || !window.WBSends) return false;
    if (!cachedProfile) return true;
    return !WBSends.canEditCopy(cachedProfile, w);
  }
  function copyNote(w) {
    if (!w || !w.sourceTrainerId) return '';
    return '<p class="mute" id="copy-note">From your trainer</p>';
  }
  function ensureProfile() {
    if (cachedProfile) return Promise.resolve(cachedProfile);
    if (!WBAuth.profile) return Promise.resolve(null);
    return WBAuth.profile().then(function (p) {
      if (p) cachedProfile = p;
      return cachedProfile;
    }, function () { return null; });
  }
  function copyBody(name, items) {
    try { return name + '\n' + JSON.stringify(items || []); } catch (e) { return null; }
  }
  function listSig(list) {
    return (list || []).map(function (w) {
      if (!w) return '';
      return [w.id, w.name, w.updatedAt || 0, w.sourceTrainerId || '', w.items ? w.items.length : 0, w.sourceTrainerVerified ? 1 : 0].join('~');
    }).join('|');
  }
  function applyCopies(list) {
    if (signingOut || !window.WBSends || !Array.isArray(list)) return;
    // No profile yet means we do not know. A newer local copy stays; a Free Client result is never invented.
    var canEdit = !cachedProfile || WBSends.canEditCopy(cachedProfile, { sourceTrainerId: '1' });
    applyingCopies = true;
    data.workouts = WBSends.mergeCopies(data.workouts, list, { canEdit: canEdit, removed: removedCopies });
    var serverBody = {};
    list.forEach(function (row) {
      if (!row || row.id == null) return;
      var body = copyBody(row.name, row.items);
      if (body != null) serverBody[String(row.id)] = body;
    });
    data.workouts.forEach(function (w) {
      if (!w || !w.sourceTrainerId) return;
      var body = copyBody(w.name, w.items);
      if (body == null) return;
      var server = serverBody[String(w.id)];
      // A local edit the server does not have yet stays pending so the next refresh can send it.
      // Pending is the signal. A missing stamp is only a copy this session has not baselined.
      if (server != null && server !== body) {
        copyPending[w.id] = true;
        return;
      }
      delete copyPending[w.id];
      copyStamp[w.id] = body;
    });
    persistLocal();
    applyingCopies = false;
    scheduleCopySave();
  }
  function pullCopies() {
    if (!WBAuth.workoutCopies || !window.WBSends) return;
    var token = ++pullToken;
    var route = routeToken;
    var pending;
    try { pending = WBAuth.workoutCopies(); } catch (e) { return; }
    if (!pending || !pending.then) return;
    pending.then(function (list) {
      if (token !== pullToken || route !== routeToken || signingOut) return;
      var incoming = Array.isArray(list) ? list : [];
      var need = incoming.length || data.workouts.some(function (w) { return w && w.sourceTrainerId; });
      var step = need ? ensureProfile() : Promise.resolve();
      step.then(function () {
        if (token !== pullToken || route !== routeToken || signingOut) return;
        var before = listSig(data.workouts);
        applyCopies(incoming);
        refreshNavBadges();
        if (listSig(data.workouts) !== before && onWorkoutList()) renderList();
      });
    }, function () {});
  }
  // A trainer copy loaded from this device is clean until this session changes it
  // or a pull shows the server has something else. A missing stamp is not an edit:
  // sign-out used to upload every saved copy before that pull finished.
  function baselineLoadedCopies() {
    if (copyBaselineReady) return;
    copyBaselineReady = true;
    (data.workouts || []).forEach(function (w) {
      if (!w || !w.sourceTrainerId || copyPending[w.id]) return;
      if (Object.prototype.hasOwnProperty.call(copyStamp, w.id)) return;
      var body = copyBody(w.name, w.items);
      if (body != null) copyStamp[w.id] = body;
    });
  }
  function copyIsDirty(w) {
    if (!w || !w.sourceTrainerId || !window.WBSends || !WBSends.serverId(w.id)) return false;
    var stamp = copyBody(w.name, w.items);
    if (stamp == null) return false;
    if (copyPending[w.id]) return true;
    if (!Object.prototype.hasOwnProperty.call(copyStamp, w.id)) return false;
    return copyStamp[w.id] !== stamp;
  }
  function copiesEditable() {
    return !!(window.WBSends && WBSends.canEditCopy(cachedProfile, { sourceTrainerId: '1' }));
  }
  function trackCopyFlight(id, stamp, promise) {
    copyFlight[id] = { stamp: stamp, promise: promise };
    function clear() {
      if (copyFlight[id] && copyFlight[id].promise === promise) delete copyFlight[id];
    }
    promise.then(clear, clear);
    return promise;
  }
  function startCopySave(w) {
    var flight = copyFlight[w.id];
    var stamp = copyBody(w.name, w.items);
    if (flight && stamp != null && flight.stamp === stamp) return flight.promise;
    if (!copyIsDirty(w) || stamp == null) return flight ? flight.promise : Promise.resolve();
    var items;
    try { items = JSON.parse(JSON.stringify(w.items || [])); } catch (e2) { return Promise.resolve(); }
    delete copyPending[w.id];
    copyStamp[w.id] = stamp;
    var gen = (copySaveGen[w.id] = (copySaveGen[w.id] || 0) + 1);
    var id = w.id, name = w.name;
    var promise = Promise.resolve().then(function () {
      return WBAuth.saveWorkoutCopy(id, name, items);
    }).then(function (row) {
      if (copySaveGen[id] !== gen) return;
      var current = getW(id);
      if (!current || !row || row.updatedAt == null) return;
      if (copyStamp[id] !== stamp) return;
      delete copyPending[id];
      current.updatedAt = WBSends.stamp(row.updatedAt);
      applyingCopies = true;
      persistLocal();
      applyingCopies = false;
    }, function (err) {
      if (copySaveGen[id] === gen && copyStamp[id] === stamp) {
        delete copyStamp[id];
        copyPending[id] = true;
      }
      if (!signingOut) toast('Could not save that copy');
      throw err;
    });
    return trackCopyFlight(id, stamp, promise);
  }
  function scheduleCopySave() {
    if (signingOut || applyingCopies || !window.WBSends || !WBAuth.saveWorkoutCopy) return;
    baselineLoadedCopies();
    if (!(data.workouts || []).some(copyIsDirty)) return;
    ensureProfile().then(function () {
      if (signingOut || applyingCopies || !copiesEditable()) return;
      (data.workouts || []).forEach(function (w) {
        if (!copyIsDirty(w)) return;
        startCopySave(w).then(function () {}, function () {});
      });
    });
  }
  var guests = [], guestStamp = {}, guestGen = {}, applyingLibrary = false;
  var libraryFlight = null, libraryAgain = false, libraryPhase = '', libraryDetail = '', libraryOff = false, libraryUserId = '';
  var librarySwitched = false;
  var libraryResumeAt = 0;
  var libraryAck = {}, pendingDrops = {}, clientQueue = [];
  function libraryBox(key) {
    try {
      var raw = localStorage.getItem(key);
      var box = raw ? JSON.parse(raw) : {};
      return box && typeof box === 'object' ? box : {};
    } catch (e) { return {}; }
  }
  function writeLibraryBox(key, box) {
    try { localStorage.setItem(key, JSON.stringify(box)); } catch (e) {}
  }
  function userMap(key, userId) {
    var box = libraryBox(key);
    var row = box[userId];
    return row && typeof row === 'object' ? row : {};
  }
  function writeUserMap(key, userId, row) {
    if (!userId) return;
    var box = libraryBox(key);
    box[userId] = row || {};
    writeLibraryBox(key, box);
  }
  function accountUserId(session) {
    var id = session && session.user && session.user.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) return '';
    return String(id);
  }
  function noteDrop(id, at) {
    if (!id || !window.WBLibrary) return;
    var mark = WBLibrary.userDrop(at);
    if (!mark) return;
    pendingDrops[String(id)] = mark;
    var key = libraryUserId || '_pending';
    var drops = userMap(WBLibrary.DROP_KEY, key);
    if (!WBLibrary.isUserDrop(drops[String(id)]) || WBLibrary.dropTime(drops[String(id)]) < mark.at) drops[String(id)] = mark;
    writeUserMap(WBLibrary.DROP_KEY, key, drops);
    forgetArchived(id);
  }
  function absorbUserDrops(box) {
    Object.keys(box || {}).forEach(function (id) {
      if (WBLibrary.isUserDrop(box[id])) noteDrop(id, WBLibrary.dropTime(box[id]));
    });
  }
  var ARCHIVE_KEY = 'wb.workoutArchive.v1';
  var ARCHIVE_FOLD_KEY = 'wb.workoutArchiveFold.v1';
  function valuesOf(box) {
    return Object.keys(box || {}).map(function (id) { return box[id]; });
  }
  function archiveScope() {
    return libraryUserId || libraryOwner() || '_device';
  }
  function readArchive(userId) {
    var row = userMap(ARCHIVE_KEY, userId || '_device');
    if (!row || typeof row !== 'object' || Array.isArray(row)) return {};
    return row;
  }
  function archiveCurrent() {
    if (!window.WBLibrary) return;
    var key = archiveScope();
    var archive = WBLibrary.rememberWorkouts(readArchive(key), data.workouts);
    writeUserMap(ARCHIVE_KEY, key, WBLibrary.pruneArchive(archive, data.workouts));
  }
  function forgetArchived(id) {
    if (!id) return;
    [archiveScope(), libraryUserId, '_device'].forEach(function (key) {
      if (!key) return;
      var archive = readArchive(key);
      if (!archive[String(id)]) return;
      delete archive[String(id)];
      writeUserMap(ARCHIVE_KEY, key, archive);
    });
  }
  function foldSavedCopies(archive, current, remote) {
    if (!libraryUserId) return archive;
    var folded = libraryBox(ARCHIVE_FOLD_KEY);
    if (folded[libraryUserId]) return archive;
    var cached = libraryBox(LIBRARY_CACHE_KEY)[libraryUserId];
    var found = cached && Array.isArray(cached.workouts) ? cached.workouts : [];
    return WBLibrary.rememberWorkouts(archive, WBLibrary.unseenWorkouts(found, current, remote));
  }
  function markArchiveFolded() {
    if (!libraryUserId) return;
    var folded = libraryBox(ARCHIVE_FOLD_KEY);
    if (folded[libraryUserId]) return;
    folded[libraryUserId] = Date.now();
    writeLibraryBox(ARCHIVE_FOLD_KEY, folded);
  }
  function resetLibraryMemory() {
    guests = [];
    guestStamp = {};
    guestGen = {};
    libraryAck = {};
    pendingDrops = {};
    clientQueue = [];
    libraryUserId = '';
    libraryPhase = '';
    libraryDetail = '';
    libraryAgain = false;
    drillRows = null;
    drillReq++;
    drillLoadedFor = 0;
    drillLoadFailedFor = 0;
    drillGen++;
    drillOwner = 0;
    drillLock = false;
    drillBusyLabel = '';
    drillLoadError = '';
    sessionRows = null;
    sessionLoadError = '';
    sessionCopies = null;
    sessionCopyError = '';
    sessionPick = [];
    sessionEditId = '';
    sessionEditName = '';
    sessionEditReady = '';
    sessionRenaming = false;
    sessionViewIndex = 0;
    sessionSaveBusy = false;
    sessionCopyGen++;
    sessionCopyPull = 0;
    listInviteNote = null;
    listInviteHeld = false;
  }
  function libraryMissing(err) {
    return !!(err && (err.missing || /account workout SQL|not available yet/i.test(String(err.message || ''))));
  }
  // A successful sync used to print "Saved" under the action row. The section
  // headings already say Saved workouts and Saved drills, so that word stays off.
  function showLibraryStatus(model) {
    return !!(model && model.text && model.text !== 'Saved');
  }
  function libraryStatusHtml() {
    if (!window.WBLibrary) return '';
    var model = WBLibrary.statusModel(libraryPhase, libraryDetail);
    if (!showLibraryStatus(model)) return '';
    return '<p class="mute" id="library-status">' + esc(model.text) +
      (model.plans ? ' <a href="#/subscriptions">See plans</a>' : '') + '</p>';
  }
  function setLibraryStatus(phase, detail) {
    libraryPhase = phase || '';
    libraryDetail = detail || '';
  }
  function paintLibraryStatus() {
    if (!onWorkoutList()) return;
    var model = window.WBLibrary ? WBLibrary.statusModel(libraryPhase, libraryDetail) : { text: '', plans: false };
    var el = document.getElementById('library-status');
    if (!showLibraryStatus(model)) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      var anchor = document.getElementById('home-actions') || app.querySelector('[data-a=new]');
      if (!anchor) return;
      anchor.insertAdjacentHTML('afterend', '<p class="mute" id="library-status"></p>');
      el = document.getElementById('library-status');
    }
    if (el) el.innerHTML = esc(model.text) + (model.plans ? ' <a href="#/subscriptions">See plans</a>' : '');
  }
  function applyLibraryRows(rows) {
    if (signingOut || !window.WBLibrary) return;
    absorbUserDrops(pendingDrops);
    var drops = userMap(WBLibrary.DROP_KEY, libraryUserId);
    var stored = M.load(localStorage);
    // Snapshot first. Later steps update the open workout objects in place,
    // so a snapshot taken afterwards would already match and skip the save.
    var before = '';
    try { before = JSON.stringify(data.workouts); } catch (e) { before = ''; }
    var united = WBLibrary.reconcileDevice(data.workouts, stored.workouts, drops, rows);
    var archive = readArchive(libraryUserId);
    if (libraryUserId && !librarySwitched) archive = WBLibrary.rememberWorkouts(archive, valuesOf(readArchive('_device')));
    archive = WBLibrary.rememberWorkouts(archive, united);
    archive = foldSavedCopies(archive, united, rows);
    var merged = WBLibrary.mergeAccount(united, rows, drops);
    var restored = WBLibrary.restoreArchived(merged.workouts, archive, merged.tombstones, rows);
    var after = '';
    try { after = JSON.stringify(restored); } catch (e) { after = 'x'; }
    data.workouts = restored;
    writeUserMap(WBLibrary.DROP_KEY, libraryUserId, merged.tombstones);
    writeUserMap(ARCHIVE_KEY, libraryUserId || '_device', WBLibrary.pruneArchive(WBLibrary.rememberWorkouts(archive, restored), restored));
    markArchiveFolded();
    if (libraryUserId && !librarySwitched) writeUserMap(ARCHIVE_KEY, '_device', {});
    Object.keys(merged.ack || {}).forEach(function (id) { libraryAck[id] = merged.ack[id]; });
    if (before !== after) {
      applyingLibrary = true;
      try { persistLocal(); }
      catch (e) {}
      finally { applyingLibrary = false; }
    }
  }
  var LIBRARY_OWNER_KEY = 'wb.libraryOwner.v1';
  var LIBRARY_CACHE_KEY = 'wb.libraryCache.v1';
  var LIBRARY_SEED_KEY = 'wb.accountSeed.v1';
  var LIBRARY_REJECT_KEY = 'wb.accountReject.v1';
  function libraryOwner() {
    try { return localStorage.getItem(LIBRARY_OWNER_KEY) || ''; } catch (e) { return ''; }
  }
  function setLibraryOwner(id) {
    try { if (id) localStorage.setItem(LIBRARY_OWNER_KEY, id); } catch (e) {}
  }
  function readSeed(userId) {
    var box = libraryBox(LIBRARY_SEED_KEY);
    if (!Object.prototype.hasOwnProperty.call(box, userId)) return null;
    return Array.isArray(box[userId]) ? box[userId] : [];
  }
  function ensureSeed(userId) {
    var existing = readSeed(userId);
    if (existing) return existing;
    var ids = WBLibrary.seedIds(null, data.workouts);
    writeUserMap(LIBRARY_SEED_KEY, userId, ids);
    return ids;
  }
  function parkLibrary(ownerId) {
    if (!ownerId) return;
    var box = libraryBox(LIBRARY_CACHE_KEY);
    box[ownerId] = {
      workouts: data.workouts || [],
      sessions: data.sessions || [],
      programs: data.programs || []
    };
    writeLibraryBox(LIBRARY_CACHE_KEY, box);
    var prevDrops = userMap(WBLibrary.DROP_KEY, ownerId);
    function copyUserDrop(id, value) {
      if (!WBLibrary.isUserDrop(value)) return;
      var stamp = WBLibrary.dropTime(value);
      if (!WBLibrary.isUserDrop(prevDrops[id]) || stamp > WBLibrary.dropTime(prevDrops[id])) {
        prevDrops[id] = WBLibrary.userDrop(stamp);
      }
    }
    Object.keys(userMap(WBLibrary.DROP_KEY, '_pending')).forEach(function (id) {
      copyUserDrop(id, userMap(WBLibrary.DROP_KEY, '_pending')[id]);
    });
    Object.keys(pendingDrops).forEach(function (id) { copyUserDrop(id, pendingDrops[id]); });
    writeUserMap(WBLibrary.DROP_KEY, ownerId, prevDrops);
    writeUserMap(WBLibrary.DROP_KEY, '_pending', {});
    var parked = WBLibrary.rememberWorkouts(readArchive(ownerId), data.workouts);
    writeUserMap(ARCHIVE_KEY, ownerId, WBLibrary.pruneArchive(parked, data.workouts));
    var looseQueue = userMap(WBLibrary.QUEUE_KEY, '_pending');
    if (Array.isArray(looseQueue) && looseQueue.length) {
      var prevQueue = userMap(WBLibrary.QUEUE_KEY, ownerId);
      var queued = Array.isArray(prevQueue) ? prevQueue.slice() : [];
      looseQueue.forEach(function (item) { queued = WBLibrary.queueUpsert(queued, item); });
      writeUserMap(WBLibrary.QUEUE_KEY, ownerId, queued);
    }
    writeUserMap(WBLibrary.QUEUE_KEY, '_pending', []);
  }
  var SIGN_OUT_HOLD_KEY = 'wb.signOutHold.v1';
  function signOutUserId() {
    return libraryUserId || libraryOwner() || '';
  }
  function holdUnsentForSignOut() {
    var userId = signOutUserId();
    if (!userId || !window.WBLibrary) return;
    var drops = userMap(WBLibrary.DROP_KEY, userId);
    Object.keys(pendingDrops || {}).forEach(function (id) {
      if (WBLibrary.isUserDrop(pendingDrops[id])) drops[id] = pendingDrops[id];
    });
    var claimed = userMap(WBLibrary.CLAIM_KEY, userId);
    var seed = readSeed(userId) || WBLibrary.seedIds(null, data.workouts);
    var changes = WBLibrary.pushChanges(data.workouts, drops, libraryAck);
    var imports = WBLibrary.importsForSeed(data.workouts, claimed, drops, seed);
    var ids = {};
    changes.forEach(function (change) {
      if (change && !change.deleted) ids[String(change.localId)] = 1;
    });
    (imports || []).forEach(function (w) { if (w && w.id) ids[String(w.id)] = 1; });
    (data.workouts || []).forEach(function (w) {
      if (w && w.id && copyPending[w.id]) ids[String(w.id)] = 1;
    });
    var workouts = (data.workouts || []).filter(function (w) { return w && ids[String(w.id)]; });
    var programs = (data.programs || []).filter(function (row) { return row && row.pending; });
    var programDrops = data.programDrops || {};
    var queue = (clientQueue || []).slice();
    var ownSessions = '';
    try { ownSessions = localStorage.getItem('wb.ownSessions.v1') || ''; } catch (e) {}
    var circuit = null;
    if (window.WBCircuitHistory && WBCircuitHistory.readQueue) {
      (WBCircuitHistory.readQueue() || []).forEach(function (row) {
        if (row && row.ownerId === userId) circuit = row;
      });
    }
    var pending = workouts.length || programs.length || Object.keys(programDrops).length || queue.length || ownSessions || circuit;
    if (!pending) return;
    var box = libraryBox(SIGN_OUT_HOLD_KEY);
    box[userId] = {
      userId: userId,
      workouts: workouts,
      programs: programs,
      programDrops: programDrops,
      sessions: data.sessions || [],
      queue: queue,
      ack: libraryAck || {},
      claimed: claimed,
      drops: drops,
      seed: seed,
      ownSessions: ownSessions,
      circuit: circuit
    };
    writeLibraryBox(SIGN_OUT_HOLD_KEY, box);
  }
  function restoreSignOutHold(userId) {
    if (!userId || userId !== libraryUserId) return;
    var box = libraryBox(SIGN_OUT_HOLD_KEY);
    var held = box[userId];
    if (!held || held.userId !== userId) return;
    delete box[userId];
    writeLibraryBox(SIGN_OUT_HOLD_KEY, box);
    var list = data.workouts || [];
    (held.workouts || []).forEach(function (w) {
      if (!w || !w.id) return;
      var id = String(w.id);
      var have = null;
      list.forEach(function (item) { if (item && String(item.id) === id) have = item; });
      if (!have) { list.push(w); return; }
      if ((w.updatedAt || 0) > (have.updatedAt || 0)) {
        Object.keys(have).forEach(function (key) { delete have[key]; });
        Object.keys(w).forEach(function (key) { have[key] = w[key]; });
      }
    });
    data.workouts = list;
    if (Array.isArray(held.sessions) && held.sessions.length && !(data.sessions || []).length) data.sessions = held.sessions;
    if (Array.isArray(held.programs) && held.programs.length) {
      var haveProgram = {};
      data.programs = data.programs || [];
      data.programs.forEach(function (row) { if (row && row.id) haveProgram[String(row.id)] = 1; });
      held.programs.forEach(function (row) {
        if (row && row.id && !haveProgram[String(row.id)]) data.programs.push(row);
      });
    }
    if (held.programDrops && typeof held.programDrops === 'object') {
      data.programDrops = data.programDrops || {};
      Object.keys(held.programDrops).forEach(function (id) {
        if (!data.programDrops[id]) data.programDrops[id] = held.programDrops[id];
      });
    }
    Object.keys(held.ack || {}).forEach(function (id) {
      if (libraryAck[id] == null || Number(held.ack[id]) > Number(libraryAck[id])) libraryAck[id] = held.ack[id];
    });
    if (window.WBLibrary) {
      var claimed = userMap(WBLibrary.CLAIM_KEY, userId);
      Object.keys(held.claimed || {}).forEach(function (id) { if (!claimed[id]) claimed[id] = held.claimed[id]; });
      writeUserMap(WBLibrary.CLAIM_KEY, userId, claimed);
      var storedDrops = userMap(WBLibrary.DROP_KEY, userId);
      Object.keys(held.drops || {}).forEach(function (id) {
        if (!storedDrops[id]) storedDrops[id] = held.drops[id];
      });
      writeUserMap(WBLibrary.DROP_KEY, userId, storedDrops);
      if (held.seed && !readSeed(userId)) writeUserMap(LIBRARY_SEED_KEY, userId, held.seed);
      (held.queue || []).forEach(function (item) { clientQueue = WBLibrary.queueUpsert(clientQueue, item); });
      writeUserMap(WBLibrary.QUEUE_KEY, userId, clientQueue);
    }
    if (held.ownSessions) {
      try { if (!localStorage.getItem('wb.ownSessions.v1')) localStorage.setItem('wb.ownSessions.v1', held.ownSessions); } catch (e) {}
    }
    if (held.circuit && held.circuit.payload && window.WBCircuitHistory && WBCircuitHistory.remember) {
      if (!WBCircuitHistory.pendingCount(userId)) WBCircuitHistory.remember(userId, held.circuit.payload);
    }
    (held.workouts || []).forEach(function (w) {
      if (w && w.id && w.sourceTrainerId) copyPending[w.id] = true;
    });
    applyingLibrary = true;
    try { persistLocal(); }
    catch (e2) {}
    finally { applyingLibrary = false; }
    kickHeldUploads(userId);
  }
  function lockedHeldProgram(row) {
    var item = row && row.items && row.items[0];
    return !!(item && (item.source === 'drill_session' || item.source === 'circuit'));
  }
  function heldProfileFor(userId) {
    return !!(cachedProfile && userId && cachedProfile.id === userId);
  }
  function kickHeldUploads(userId) {
    var profileReady = heldProfileFor(userId);
    var master = profileReady && circuitsAllowed(cachedProfile);
    var kept = [];
    var droppedLocked = false;
    (data.programs || []).forEach(function (row) {
      if (row && row.pending && lockedHeldProgram(row) && profileReady && !master) {
        droppedLocked = true;
        return;
      }
      kept.push(row);
    });
    if (droppedLocked) {
      data.programs = kept;
      try { persistLocal(); } catch (eHold) {}
    }
    (data.programs || []).forEach(function (row) {
      if (!row || !row.pending || !WBAuth.saveProgramEntry) return;
      if (lockedHeldProgram(row) && !master) return;
      Promise.resolve().then(function () { return WBAuth.saveProgramEntry(row); }).then(function () {}, function () {});
    });
    Object.keys(data.programDrops || {}).forEach(function (id) {
      if (!WBAuth.deleteProgramEntry) return;
      var ownerId = (data.programDrops[id] && data.programDrops[id].ownerId) || '';
      Promise.resolve().then(function () { return WBAuth.deleteProgramEntry(ownerId, id); }).then(function () {}, function () {});
    });
    if (window.WBCircuitHistory && WBCircuitHistory.flush) {
      Promise.resolve().then(function () { return WBCircuitHistory.flush(userId); }).then(function () {}, function () {});
    }
    (data.workouts || []).forEach(function (w) {
      if (!w || !copyPending[w.id] || !WBAuth.saveWorkoutCopy) return;
      Promise.resolve().then(function () { return startCopySave(w); }).then(function () {}, function () {});
    });
  }
  function adoptAccount(userId) {
    var owner = libraryOwner();
    var prevUser = shareUser || libraryUserId || owner || (cachedProfile && cachedProfile.id) || '';
    librarySwitched = !!(owner && owner !== userId);
    if (librarySwitched) {
      data.workouts = [];
      data.sessions = [];
      data.programs = [];
      data.programDrops = {};
      pendingDrops = {};
      clientQueue = [];
      libraryAck = {};
      guests = [];
      guestStamp = {};
      guestGen = {};
      copyStamp = {};
      copyFlight = {};
      copyPending = {};
      removedCopies = [];
      applyingLibrary = true;
      try { persistLocal(); }
      catch (e) {}
      finally { applyingLibrary = false; }
    }
    setLibraryOwner(userId);
    libraryUserId = userId;
    if (prevUser && userId && prevUser !== userId) {
      shareLoadGen++;
      shareSaveGen++;
      resetShareLookup();
      if (window.WBSharing) shareState = WBSharing.initialState();
      pushPending = false;
      sharePushNeedsResume = false;
      stopPushRetry();
      try { localStorage.removeItem('wb.ownSessions.v1'); } catch (e) {}
      shareUser = '';
      ensureShare();
    }
    if (cachedProfile && cachedProfile.id !== userId) cachedProfile = null;
  }
  function blankOutcome() {
    return { offline: false, auth: false, notice: '', missing: false, permanent: false };
  }
  function noteFailure(outcome, err) {
    if (!outcome || !window.WBLibrary) return;
    var kind = WBLibrary.syncFailure(err);
    if (kind === 'missing' || libraryMissing(err)) { outcome.missing = true; return; }
    if (kind === 'offline') { outcome.offline = true; return; }
    if (kind === 'auth') { outcome.auth = true; return; }
    outcome.notice = WBLibrary.preferNotice(outcome.notice, WBLibrary.plainSyncMessage(err));
    if (kind === 'permanent') outcome.permanent = true;
  }
  function mergeOutcome(into, extra) {
    if (!into || !extra) return into;
    if (extra.missing) into.missing = true;
    if (extra.auth) into.auth = true;
    if (extra.offline) into.offline = true;
    if (extra.permanent) into.permanent = true;
    into.notice = WBLibrary.preferNotice(into.notice, extra.notice);
    return into;
  }
  function applyOutcome(outcome) {
    if (!outcome) return;
    if (outcome.missing) { libraryOff = true; setLibraryStatus('', ''); return; }
    if (outcome.notice && /up to 6 workouts/i.test(outcome.notice)) setLibraryStatus('error', outcome.notice);
    else if (outcome.auth) setLibraryStatus('auth', '');
    else if (outcome.notice) setLibraryStatus('error', outcome.notice);
    else if (outcome.offline) setLibraryStatus('offline', '');
    else setLibraryStatus('saved', '');
  }
  function finishLibraryView(beforeSig) {
    if (!onWorkoutList()) return;
    if (listSig(data.workouts) !== beforeSig) renderList();
    else paintLibraryStatus();
  }
  function readRejects() {
    var row = userMap(LIBRARY_REJECT_KEY, libraryUserId);
    if (!row || typeof row !== 'object' || Array.isArray(row)) return {};
    return row;
  }
  function writeRejects(map) {
    writeUserMap(LIBRARY_REJECT_KEY, libraryUserId, map || {});
  }
  function changeStamp(change) {
    return WBLibrary.bodyStamp({
      name: change && change.name || '',
      items: change && change.items || [],
      deleted: !!(change && change.deleted),
      revisedAt: change && change.revisedAt || 0
    });
  }
  function heldRejection(key, stamp) {
    var entry = readRejects()[key];
    if (!WBLibrary.rejectionHolds(entry, stamp, Date.now())) return '';
    return entry.message || 'Could not sync workouts.';
  }
  function parkRejection(key, stamp, message) {
    var map = readRejects();
    map[key] = { stamp: stamp, at: Date.now(), message: message || '' };
    writeRejects(map);
  }
  function clearRejection(key) {
    var map = readRejects();
    if (!map[key]) return;
    delete map[key];
    writeRejects(map);
  }
  function rememberHeld(outcome, message) {
    outcome.notice = WBLibrary.preferNotice(outcome.notice, message);
    outcome.permanent = true;
  }
  function keepFailure(outcome, key, stamp, err) {
    noteFailure(outcome, err);
    if (WBLibrary.syncFailure(err) !== 'permanent') return;
    parkRejection(key, stamp, WBLibrary.plainSyncMessage(err));
  }
  // One workout at a time. A refusal or a throw is recorded and the next workout still runs.
  function eachStep(list, step) {
    var outcome = blankOutcome();
    var i = 0;
    function next() {
      if (outcome.missing || outcome.auth) return Promise.resolve(outcome);
      if (i >= list.length) return Promise.resolve(outcome);
      var item = list[i++];
      return Promise.resolve().then(function () { return step(item, outcome); }).then(next, function (err) {
        noteFailure(outcome, err);
        if (outcome.missing) return outcome;
        return next();
      });
    }
    return next();
  }
  function importPending() {
    var claimed = userMap(WBLibrary.CLAIM_KEY, libraryUserId);
    var drops = userMap(WBLibrary.DROP_KEY, libraryUserId);
    var seed = ensureSeed(libraryUserId);
    var pending = WBLibrary.importsForSeed(data.workouts, claimed, drops, seed);
    return eachStep(pending, function (w, outcome) {
      var change = WBLibrary.changeFrom(w, false);
      var key = String(w.id);
      var stamp = changeStamp(change);
      var held = heldRejection(key, stamp);
      if (held) { rememberHeld(outcome, held); return; }
      return Promise.resolve().then(function () {
        return WBAuth.accountImport(change);
      }).then(function (row) {
        if (!row || !row.localId) {
          var soft = new Error('Could not save that workout.');
          soft.permanent = true;
          keepFailure(outcome, key, stamp, soft);
          return;
        }
        clearRejection(key);
        claimed = WBLibrary.rememberClaim(claimed, row.localId);
        writeUserMap(WBLibrary.CLAIM_KEY, libraryUserId, claimed);
        if (row.revisedAt != null) libraryAck[String(row.localId)] = row.revisedAt;
      }, function (err) {
        if (libraryMissing(err)) throw err;
        keepFailure(outcome, key, stamp, err);
      });
    });
  }
  function pushAccountChanges() {
    var drops = userMap(WBLibrary.DROP_KEY, libraryUserId);
    var changes = WBLibrary.pushChanges(data.workouts, drops, libraryAck);
    return eachStep(changes, function (change, outcome) {
      var key = String(change.localId);
      var stamp = changeStamp(change);
      var held = heldRejection(key, stamp);
      if (held) { rememberHeld(outcome, held); return; }
      return Promise.resolve().then(function () {
        return WBAuth.accountPush(change);
      }).then(function (row) {
        clearRejection(key);
        if (row && row.localId) libraryAck[String(row.localId)] = row.revisedAt;
        if (change.deleted && row && !row.deleted && WBLibrary.ms(row.revisedAt) > change.revisedAt) {
          applyLibraryRows([row]);
        }
      }, function (err) {
        if (libraryMissing(err)) throw err;
        keepFailure(outcome, key, stamp, err);
      });
    });
  }
  function queueKey(item) {
    return 'q:' + (item && item.ownerId || '') + ':' + (item && item.kind || '') + ':' + (item && item.localId || '');
  }
  function queueStamp(item) {
    return WBLibrary.bodyStamp({
      name: item && item.name || '',
      items: item && item.items || [],
      deleted: !!(item && item.deleted),
      change: item && item.change || null,
      gen: item && item.gen || 0
    });
  }
  function flushClientQueue() {
    var queue = clientQueue.slice();
    return eachStep(queue, function (item, outcome) {
      var key = queueKey(item);
      var stamp = queueStamp(item);
      var held = heldRejection(key, stamp);
      if (held) { rememberHeld(outcome, held); return; }
      var call = item.kind === 'sent'
        ? (item.deleted ? WBAuth.deleteClientCopy(item.localId) : WBAuth.saveClientCopy(item.localId, item.name, item.items))
        : WBAuth.saveClientWorkout(item.ownerId, item.change);
      if (!call) return;
      return Promise.resolve(call).then(function () {
        clearRejection(key);
        clientQueue = WBLibrary.queueDrop(clientQueue, item);
        writeUserMap(WBLibrary.QUEUE_KEY, libraryUserId, clientQueue);
      }, function (err) {
        if (libraryMissing(err)) throw err;
        keepFailure(outcome, key, stamp, err);
      });
    });
  }
  function pullAccount() {
    function read(data) { return WBLibrary.rowsFromPull(data); }
    return Promise.resolve().then(function () {
      return WBAuth.accountPull();
    }).then(read, function (err) {
      if (!WBAuth.freshSession || !window.WBLibrary || WBLibrary.syncFailure(err) !== 'auth') throw err;
      return WBAuth.freshSession().then(function () {
        return WBAuth.accountPull();
      }).then(read);
    });
  }
  function runAccountSync() {
    if (signingOut || recoveryExchanging || recoveryLocked()) return Promise.resolve();
    if (!window.WBLibrary || !WBAuth.accountPull || !WBAuth.accountImport || !WBAuth.accountPush) return Promise.resolve();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (libraryUserId || libraryOwner()) setLibraryStatus('offline', '');
      paintLibraryStatus();
      return Promise.resolve();
    }
    var readSession = WBAuth.freshSession || WBAuth.session;
    var pending;
    try { pending = readSession(); } catch (e) { return Promise.resolve(); }
    var beforeSig = listSig(data.workouts);
    return Promise.resolve(pending).then(function (session) {
      if (signingOut || recoveryExchanging || recoveryLocked()) return;
      var userId = accountUserId(session);
      if (!userId) return;
      var switching = !!(libraryOwner() && libraryOwner() !== userId);
      adoptAccount(userId);
      restoreSignOutHold(userId);
      if (!switching) {
        absorbUserDrops(userMap(WBLibrary.DROP_KEY, '_pending'));
        absorbUserDrops(pendingDrops);
        writeUserMap(WBLibrary.DROP_KEY, '_pending', {});
        [userMap(WBLibrary.QUEUE_KEY, '_pending'), userMap(WBLibrary.QUEUE_KEY, libraryUserId)].forEach(function (list) {
          if (!Array.isArray(list)) return;
          list.forEach(function (item) { clientQueue = WBLibrary.queueUpsert(clientQueue, item); });
        });
        writeUserMap(WBLibrary.QUEUE_KEY, libraryUserId, clientQueue);
        writeUserMap(WBLibrary.QUEUE_KEY, '_pending', []);
      } else {
        var storedQueue = userMap(WBLibrary.QUEUE_KEY, libraryUserId);
        clientQueue = Array.isArray(storedQueue) ? storedQueue : [];
      }
      // The one-time copy is only the library already on this device.
      // Workouts that arrive from the account are not copied back as if this phone built them.
      if (!readSeed(libraryUserId)) writeUserMap(LIBRARY_SEED_KEY, libraryUserId, WBLibrary.seedIds(null, data.workouts));
      return pullAccount().then(function (rows) {
        if (signingOut) return { stopped: true };
        try { applyLibraryRows(rows); }
        catch (err) { return { pullError: err }; }
        return { rows: rows };
      }, function (err) {
        if (signingOut) return { stopped: true };
        return { pullError: err };
      }).then(function (pulled) {
        if (signingOut || (pulled && pulled.stopped)) return;
        var outcome = blankOutcome();
        if (pulled && pulled.pullError) noteFailure(outcome, pulled.pullError);
        if (outcome.missing || outcome.auth || outcome.offline) return outcome;
        return importPending().then(function (imported) {
          if (signingOut) return;
          mergeOutcome(outcome, imported);
          if (outcome.missing || outcome.auth) return outcome;
          return pushAccountChanges().then(function (pushed) {
            if (signingOut) return;
            mergeOutcome(outcome, pushed);
            if (outcome.missing || outcome.auth) return outcome;
            return flushClientQueue().then(function (flushed) {
              if (signingOut) return;
              mergeOutcome(outcome, flushed);
              return outcome;
            });
          });
        });
      });
    }).then(function (outcome) {
      if (signingOut || !outcome) return;
      applyOutcome(outcome);
      // A refused save must not hide workouts the account just sent.
      finishLibraryView(beforeSig);
    }).catch(function (err) {
      if (signingOut) return;
      if (libraryMissing(err)) { libraryOff = true; setLibraryStatus('', ''); paintLibraryStatus(); return; }
      var outcome = blankOutcome();
      noteFailure(outcome, err);
      applyOutcome(outcome);
      finishLibraryView(beforeSig);
    });
  }
  function scheduleAccountSync() {
    if (signingOut || libraryOff || applyingLibrary || !window.WBLibrary || !WBAuth.accountPull) return;
    if (libraryFlight) { libraryAgain = true; return; }
    libraryAgain = false;
    libraryFlight = runAccountSync().then(function (v) {
      migrateOwnedExerciseImages().catch(function () {});
      return finishSync(v);
    }, finishSync);
    function finishSync() {
      libraryFlight = null;
      if (signingOut) { libraryAgain = false; return; }
      if (libraryAgain && !libraryOff) { libraryAgain = false; scheduleAccountSync(); }
    }
  }
  function enqueueClient(item) {
    if (!window.WBLibrary || !item) return;
    clientQueue = WBLibrary.queueUpsert(clientQueue, item);
    writeUserMap(WBLibrary.QUEUE_KEY, libraryUserId || '_pending', clientQueue);
    scheduleAccountSync();
  }
  function scheduleGuestSave() {
    if (!window.WBLibrary) return;
    guests.forEach(function (w) {
      if (!w || w.remoteLocked || !w.remoteOwnerId) return;
      var stamp = (w.name || '') + '|' + (w.updatedAt || 0);
      try { stamp += JSON.stringify(w.items || []); } catch (e) { return; }
      if (guestStamp[w.id] === stamp) return;
      guestStamp[w.id] = stamp;
      guestGen[w.id] = (guestGen[w.id] || 0) + 1;
      var gen = guestGen[w.id];
      if (w.sentCopy) {
        enqueueClient({ ownerId: w.remoteOwnerId, kind: 'sent', localId: String(w.id), name: w.name, items: w.items, deleted: false, gen: gen });
      } else {
        enqueueClient({
          ownerId: w.remoteOwnerId,
          kind: 'account',
          localId: String(w.id),
          change: WBLibrary.changeFrom(w, false),
          gen: gen
        });
      }
    });
  }
  function rememberGuest(w) {
    if (!w || !w.id) return;
    guests = guests.filter(function (g) { return !g || String(g.id) !== String(w.id); });
    guests.push(w);
  }
  function workoutCanEdit(w) {
    if (!w) return false;
    if (copyLocked(w)) return false;
    if (w.sourceTrainerId) return !!(window.WBSends && WBSends.canEditCopy(cachedProfile, w));
    return levelCan(cachedProfile, 'open') || !cachedProfile;
  }
  function workoutDetailsHtml(w) {
    var view = M.withoutStopwatch(w);
    var items = view.items || [];
    var canEdit = workoutCanEdit(w);
    var h = '<div class="wo-details" id="wo-details">';
    if (!items.length) h += '<div class="empty">No exercises yet.</div>';
    items.forEach(function (it) {
      var line = '';
      try { line = M.summarize(it); } catch (e) { line = ''; }
      h += '<div class="card"><div class="name">' + esc(it.name || 'Exercise') + '</div>' +
        (line ? '<div class="mute">' + esc(line) + '</div>' : '') + '</div>';
    });
    h += '<div class="wo-details-actions">';
    if (canEdit) h += '<button type="button" class="pri" data-details="edit">Edit</button>';
    h += '<button type="button" data-details="view"' + (items.length ? '' : ' disabled') + '>View</button>';
    h += '<button type="button" data-details="run"' + (items.length ? '' : ' disabled') + '>Run</button>';
    h += '</div></div>';
    return h;
  }
  function renderWorkoutDetails(w) {
    titleEl.textContent = 'Workout details';
    backBtn.hidden = false;
    app.innerHTML = workoutDetailsHtml(w);
    app.onclick = function (e) {
      var btn = e.target.closest('[data-details]');
      if (!btn || btn.disabled) return;
      var action = btn.getAttribute('data-details');
      if (action === 'edit') {
        if (!workoutCanEdit(w)) return;
        setCopyReturn(w.sourceTrainerId ? (receivedBack(w) || '') : '');
        return go('#/w/' + w.id + '/edit');
      }
      if (action === 'view') {
        if (!M.withoutStopwatch(w).items.length) return;
        return go('#/view/' + w.id);
      }
      if (action === 'run') {
        if (!M.withoutStopwatch(w).items.length) return;
        if (!workoutRunnable(w)) { toast(RUN_NEEDS_NUMBERS); return; }
        return go('#/play/' + w.id);
      }
    };
    app.oninput = null;
    app.onchange = null;
    syncChrome();
  }
  function renderLocked(w) {
    renderWorkoutDetails(w);
  }
  var pendingSignNotice = null, authBusy = false, planBusy = false, checkoutGen = 0;
  var checkoutWatchGen = 0;
  var ALREADY_SUBSCRIBED = 'You already have a subscription. Use Manage billing to change it.';
  // recoveryPhase: '' | 'checking' | 'form' | 'invalid' | 'done'
  var recoveryPhase = '', recoverySettled = false, recoveryReady = false;
  var confirmPhase = '', confirmSettled = false;
  var RECOVERY_LOCK = 'wb.recovery';
  var RESET_SENT = 'If that email has an account, a reset link is on its way. Check your inbox and spam.';
  var RESET_INVALID = 'This reset link is invalid or has expired.';
  var RESET_UNREAD = 'Could not check your reset link. Try again.';
  var RESET_SIGNOUT_NOTE = 'You\'re currently signed into an account on this device. Setting a new password will sign it out.';
  var recoveryMessage = '';
  var recoveryHeld = false, recoveryHoldSignedIn = false, recoveryExchanged = false;
  // The URL tokens are removed once the link is accepted, but the recovery
  // session stays in the browser. Remember that here so a reload still asks
  // for a new password instead of opening the app.
  function recoveryLocked() {
    try { return localStorage.getItem(RECOVERY_LOCK) === '1'; } catch (e) { return false; }
  }
  function lockRecovery() {
    try { localStorage.setItem(RECOVERY_LOCK, '1'); } catch (e) {}
  }
  function unlockRecovery() {
    try { localStorage.removeItem(RECOVERY_LOCK); } catch (e) {}
  }
  function openAccount() {
    var from = hashPage();
    WBAuth.session().then(function (session) {
      if (hashPage() !== from) return;
      if (!session) return goSignedOutHome();
      WBAuth.profile().then(function (profile) {
        if (hashPage() !== from) return;
        if (trialActivationPending(profile)) return go(trialReturnAccountHash());
        if (shouldOpenTrialPicker(session, profile)) return goTrialPicker();
        go(designated(profile) ? '#/account' : '#/subscriptions');
      }).catch(function () { if (hashPage() === from) go('#/subscriptions'); });
    }).catch(function () { if (hashPage() === from) go('#/signin'); });
  }
  function afterSignIn() {
    signedInNow = true;
    if (!onAuthPage()) return;
    var pending;
    try { pending = WBAuth.session(); } catch (e) { return go('#/subscriptions'); }
    if (!pending || !pending.then) return go('#/subscriptions');
    // Redeeming happens once inside the signed-in route, including before approval.
    pending.then(function (session) {
      if (!onAuthPage()) return;
      if (!session) return goSignedOutHome();
      var trialPending = trialIntentPending(session);
      var pick = trialPending ? '' : planPick();
      if (!trialPending && !pick) return go('#/account');
      var profileP = WBAuth.profile ? WBAuth.profile() : Promise.resolve(null);
      Promise.resolve(profileP).then(function (profile) {
        if (!onAuthPage()) return;
        if (shouldOpenTrialPicker(session, profile)) return goTrialPicker();
        if (trialPending) return go('#/account');
        if (profile && WBMembership.activePaidPlan(profile)) {
          clearPlanPick();
          return go('#/subscriptions');
        }
        if (profile && (profile.banned_at || profile.ban_check_failed === true || profile.access_check_failed === true)) return go('#/account');
        startPickedCheckout(pick);
      }, function () {
        if (!onAuthPage()) return;
        if (trialPending) return goTrialPicker();
        startPickedCheckout(pick);
      });
    }).catch(function () {
      if (!onAuthPage()) return;
      if (trialFlowOn()) return goTrialPicker();
      go('#/subscriptions');
    });
  }
  var pendingCheckoutNotice = '';
  var trialPickerNotice = '';
  function checkoutStillHere() {
    var page = hashPage();
    return page === 'signin' || page === 'join' || page === 'reset' || page === 'subscriptions' || trialPickerWanted();
  }
  function startPickedCheckout(plan) {
    var run = WBAuth.startCheckout ? WBAuth.startCheckout(plan) : Promise.reject(new Error('Checkout could not be started.'));
    Promise.resolve(run).then(function (url) {
      if (!checkoutStillHere()) return;
      var safe = billingUrl(url);
      if (!safe) return failPickedCheckout();
      location.assign(safe);
    }, function () {
      failPickedCheckout();
    });
  }
  function failPickedCheckout() {
    if (!checkoutStillHere()) { planBusy = false; return; }
    planBusy = false;
    pendingCheckoutNotice = 'Checkout could not be started. Please try again.';
    if (trialFlowOn()) {
      if (trialPickerWanted()) return renderTrialPicker();
      return goTrialPicker();
    }
    if (hashPage() === 'subscriptions') return renderSubscriptions();
    go('#/subscriptions');
  }
  function goTrialPicker() {
    stopPublicAnalytics();
    try {
      var u = new URL(location.href);
      u.searchParams.set('trial', '1');
      u.searchParams.delete('checkout');
      history.replaceState(null, '', u.pathname + '?' + u.searchParams.toString());
    } catch (e) {}
    if (location.hash && location.hash !== '#' && location.hash !== '#/') location.hash = '';
    else route();
  }
  function startPickedTrialCheckout(plan) {
    var run = WBAuth.startTrialCheckout ? WBAuth.startTrialCheckout(plan) : Promise.reject(new Error('Checkout could not be started.'));
    Promise.resolve(run).then(function (out) {
      if (!checkoutStillHere()) return;
      if (out && out.started === true) {
        clearTrialPick();
        rememberTrialReturn();
        var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(null);
        return Promise.resolve(read).then(function (fresh) {
          if (fresh) noteProfile(fresh);
          go('#/account?checkout=success&trial=1');
        }, function () {
          go('#/account?checkout=success&trial=1');
        });
      }
      var safe = billingUrl(out && out.url ? out.url : out);
      if (!safe) return failPickedCheckout();
      location.assign(safe);
    }, function (err) {
      if (err && err.code === 'trial_already_used') {
        planBusy = false;
        showRepeatTrialNotice();
        return;
      }
      failPickedCheckout();
    });
  }
  function showSignInNotice(text, isError) {
    var here = hashPage();
    if (here !== 'signin' && here !== 'join' && here !== 'subscriptions') return;
    pendingSignNotice = { text: text, isError: !!isError };
    if (here === 'signin') renderSign('in');
    else go('#/signin');
  }
  // Cloudflare does not support SRI for this script. Explicit rendering needs ?render=explicit.
  var TURNSTILE_API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var CAPTCHA_EXPIRED = 'That check expired. Please try again.';
  var CAPTCHA_FAILED = 'The check did not go through. Please try again.';
  var captchaToken = '', captchaWidgetId = null, captchaSerial = 0, captchaHold = false, captchaResetting = false, turnstileLoader = null;
  function turnstileSiteKey() {
    var key = window.WBAuth && WBAuth.TURNSTILE_SITE_KEY;
    return typeof key === 'string' ? key.trim() : '';
  }
  function captchaOn() { return !!turnstileSiteKey(); }
  function captchaBlocksSubmit() { return captchaOn() && !captchaToken; }
  function showCaptchaNote(text) {
    var note = document.getElementById('captcha-note');
    if (!note) return;
    if (!text) { note.hidden = true; note.textContent = ''; return; }
    note.hidden = false;
    note.textContent = text;
  }
  function syncAuthSubmit() {
    var btn = app.querySelector('[data-auth="up"], [data-auth="in"], [data-auth="send-reset"]');
    if (!btn) return;
    btn.disabled = !!(authBusy || captchaBlocksSubmit());
  }
  // The screen may have changed while the request was running. Drop the busy
  // flag and refresh the button that is on screen now. Do not touch that
  // screen's captcha token or hold flag.
  function finishAuthAttempt(startedOn) {
    authBusy = false;
    if (hashPage() === startedOn) return true;
    syncAuthSubmit();
    return false;
  }
  function discardCaptchaWidget() {
    captchaSerial += 1;
    captchaToken = '';
    captchaHold = false;
    var id = captchaWidgetId;
    captchaWidgetId = null;
    if (id != null && window.turnstile && window.turnstile.remove) {
      try { window.turnstile.remove(id); } catch (e) {}
    }
  }
  function resetCaptchaAfterAttempt() {
    if (!captchaOn()) return;
    captchaToken = '';
    if (!document.getElementById('turnstile-box') || captchaWidgetId == null || !window.turnstile || !window.turnstile.reset) {
      syncAuthSubmit();
      return;
    }
    if (captchaResetting) return;
    captchaResetting = true;
    try { window.turnstile.reset(captchaWidgetId); } catch (e) {}
    captchaResetting = false;
    syncAuthSubmit();
  }
  function captchaHtml() {
    if (!captchaOn()) return '';
    return '<div id="captcha-note" class="errs" hidden></div><div id="turnstile-box" class="turnstile-box"></div>';
  }
  function loadTurnstileScript() {
    if (!captchaOn()) return Promise.resolve(false);
    if (window.turnstile && window.turnstile.render) return Promise.resolve(true);
    if (turnstileLoader) return turnstileLoader;
    turnstileLoader = new Promise(function (resolve) {
      var existing = document.querySelector('script[data-wb-turnstile]');
      function finish(ok) {
        if (!ok) turnstileLoader = null;
        resolve(!!ok);
      }
      if (existing) {
        existing.addEventListener('load', function () { finish(window.turnstile && window.turnstile.render); });
        existing.addEventListener('error', function () { finish(false); });
        return;
      }
      var s = document.createElement('script');
      s.src = TURNSTILE_API;
      s.async = false;
      s.setAttribute('data-wb-turnstile', '1');
      s.onload = function () { finish(window.turnstile && window.turnstile.render); };
      s.onerror = function () {
        if (s.parentNode) s.parentNode.removeChild(s);
        finish(false);
      };
      document.head.appendChild(s);
    });
    return turnstileLoader;
  }
  function mountCaptcha() {
    if (!captchaOn()) return;
    var serial = captchaSerial;
    var box = document.getElementById('turnstile-box');
    if (!box) return;
    loadTurnstileScript().then(function (ok) {
      if (serial !== captchaSerial) return;
      if (!document.getElementById('turnstile-box')) return;
      if (!ok || !window.turnstile || !window.turnstile.render) {
        showCaptchaNote(CAPTCHA_FAILED);
        syncAuthSubmit();
        return;
      }
      function draw() {
        if (serial !== captchaSerial) return;
        var live = document.getElementById('turnstile-box');
        if (!live || !window.turnstile) return;
        var width = live.getBoundingClientRect().width || 0;
        if (width < 40) width = (window.innerWidth || 0) - 24;
        try {
          captchaWidgetId = window.turnstile.render(live, {
            sitekey: turnstileSiteKey(),
            theme: 'light',
            // Managed widget. Flexible fills the form on a phone; compact fits a narrower one.
            size: width >= 300 ? 'flexible' : 'compact',
            appearance: 'always',
            callback: function (token) {
              if (serial !== captchaSerial || captchaHold) return;
              captchaToken = token || '';
              if (captchaToken) showCaptchaNote('');
              syncAuthSubmit();
            },
            'expired-callback': function () {
              if (serial !== captchaSerial || captchaHold) return;
              captchaToken = '';
              showCaptchaNote(CAPTCHA_EXPIRED);
              syncAuthSubmit();
              if (!captchaResetting && window.turnstile && captchaWidgetId != null) {
                captchaResetting = true;
                try { window.turnstile.reset(captchaWidgetId); } catch (e) {}
                captchaResetting = false;
              }
            },
            'error-callback': function () {
              if (serial !== captchaSerial || captchaHold) return;
              captchaToken = '';
              showCaptchaNote(CAPTCHA_FAILED);
              syncAuthSubmit();
            },
            'timeout-callback': function () {
              if (serial !== captchaSerial || captchaHold) return;
              captchaToken = '';
              showCaptchaNote(CAPTCHA_EXPIRED);
              syncAuthSubmit();
            }
          });
        } catch (e) {
          showCaptchaNote(CAPTCHA_FAILED);
        }
        syncAuthSubmit();
      }
      // Render from the script onload. turnstile.ready() rejects when the tag is async.
      draw();
    }).catch(function () {
      if (serial !== captchaSerial) return;
      showCaptchaNote(CAPTCHA_FAILED);
      syncAuthSubmit();
    });
  }
  function authErrorText(err) {
    var msg = (err && err.message) || 'Could not reach sign-in';
    if (/captcha/i.test(msg)) return CAPTCHA_FAILED;
    if (/banned/i.test(msg)) {
      return 'This account has been permanently banned. Please check your email from noreply@mail.coachtrainerapp.com for details and appeal instructions (support@coachtrainerapp.com).';
    }
    return msg;
  }
  // A local typo has not used the captcha token. Show the error and leave the
  // email, passwords, and widget in place. Rebuilding the form would throw
  // the unused token away and make the person start the check again.
  function keepAuthForm(message) {
    var gate = app.querySelector('.gate');
    if (!gate) return false;
    var box = document.getElementById('auth-error');
    if (!box || !gate.contains(box)) box = null;
    if (!box) {
      var banners = gate.querySelectorAll('.errs');
      for (var i = 0; i < banners.length; i++) {
        if (banners[i].id === 'captcha-note') continue;
        box = banners[i];
        break;
      }
    }
    if (!box) {
      box = document.createElement('div');
      gate.insertBefore(box, gate.firstChild);
    }
    box.id = 'auth-error';
    box.className = 'errs';
    box.hidden = false;
    box.textContent = message || '';
    var extras = gate.querySelectorAll('.errs');
    for (var j = 0; j < extras.length; j++) {
      if (extras[j] !== box && extras[j].id !== 'captcha-note' && extras[j].parentNode) extras[j].parentNode.removeChild(extras[j]);
    }
    return true;
  }
  function renderSign(mode, message, isError) {
    var create = mode === 'up';
    discardCaptchaWidget();
    if (create) pendingSignNotice = null;
    else if (message != null) pendingSignNotice = { text: message, isError: !!isError };
    if (!create && pendingSignNotice) { message = pendingSignNotice.text; isError = pendingSignNotice.isError; }
    var trialAuth = trialFlowOn();
    titleEl.textContent = trialAuth ? '2-week free trial' : (create ? 'Create account' : 'Sign in');
    backBtn.hidden = true;
    var h = '<div class="gate">';
    if (message) h += '<div id="auth-error" class="' + (isError ? 'errs' : 'card') + '">' + esc(message) + '</div>';
    h += '<h2>' + (create ? 'Create your account' : 'Sign in') + '</h2>';
    if (trialAuth) {
      h += '<p class="trial-callout">' + (create
        ? 'Your 2-week free trial. Cancel anytime before it ends.'
        : 'Sign in to continue your 2-week free trial. $0 today.') + '</p>';
    } else {
      h += '<p class="lede">Built for trainers and the people they coach.</p>';
    }
    var pickedTier = trialAuth ? null : planPickTier();
    if (pickedTier) h += '<p class="note" id="plan-pick">' + esc(planPickLine(pickedTier)) + '</p>';
    h += '<label for="acct-email">Email</label><input id="acct-email" type="email" autocomplete="username">';
    h += '<label for="acct-pass">Password</label><input id="acct-pass" type="password" autocomplete="' + (create ? 'new-password' : 'current-password') + '">';
    if (create) h += '<label for="confirm-pass">Confirm password</label><input id="confirm-pass" type="password" autocomplete="new-password">';
    if (create && !trialAuth) h += '<label for="invite-code">Invite code</label><input id="invite-code" autocomplete="off" value="' + esc(WBInvites.formatCode(inviteCodeForForm())) + '">';
    h += captchaHtml();
    h += '<div class="actions"><button class="pri" data-auth="' + (create ? 'up' : 'in') + '" style="width:100%"' + (authBusy || captchaBlocksSubmit() ? ' disabled' : '') + '>' + (create ? (trialAuth ? 'Create account / redeem trial' : 'Create account') : 'Sign in') + '</button></div>';
    if (!create) h += '<button class="linkish" data-auth="forgot">Forgot password?</button>';
    h += create
      ? '<button class="linkish" data-auth="switch" data-mode="in">Already have an account? Sign in</button>'
      : '<button class="linkish" data-auth="switch" data-mode="up">Create an account</button>';
    h += '<a class="back-home" href="/">Back to Home</a>';
    h += '</div>';
    app.innerHTML = h;
    app.onclick = function (e) {
      var b = e.target.closest('[data-auth]'); if (!b) return;
      if (b.dataset.auth === 'forgot') return go('#/forgot');
      if (b.dataset.auth === 'switch') {
        var dest = b.dataset.mode === 'up' ? '#/join' : '#/signin';
        if (location.hash === dest) return route();
        return go(dest);
      }
      if (authBusy) return;
      var emailEl = document.getElementById('acct-email'), passEl = document.getElementById('acct-pass'), codeEl = document.getElementById('invite-code');
      var email = emailEl ? emailEl.value.trim() : '', password = passEl ? passEl.value : '';
      var enteredCode = '';
      // Sign-in has no code box. A code saved for one sign-up stays for that
      // sign-up. An empty create-account field must not wipe it.
      if (create && codeEl && !trialAuth) {
        enteredCode = WBInvites.normalizeCode(codeEl.value);
        if (enteredCode) rememberCode(enteredCode);
        else if (!inviteOwnerId() && !inviteOwnerEmail()) rememberCode('');
      }
      // New passwords must be at least 10 characters. Signing in still allows
      // a shorter password that was already saved, so those accounts are not locked out.
      if (!email || password.length < (create ? 10 : 6)) {
        var shortMsg = create
          ? 'Enter your email and a password of at least 10 characters.'
          : 'Enter your email and a password of at least 6 characters.';
        if (!create) pendingSignNotice = { text: shortMsg, isError: true };
        if (keepAuthForm(shortMsg)) return;
        return renderSign(create ? 'up' : 'in', shortMsg, true);
      }
      if (create) {
        var confirmEl = document.getElementById('confirm-pass');
        var confirm = confirmEl ? confirmEl.value : '';
        if (password !== confirm) {
          if (keepAuthForm("Passwords don't match.")) return;
          return renderSign('up', "Passwords don't match.", true);
        }
      }
      // The invite code is checked before any account exists (R327).
      if (create && enteredCode && !WBInvites.codeIsWellFormed(enteredCode)) {
        if (keepAuthForm(WBInvites.MSG.notFound)) return;
        return renderSign('up', WBInvites.MSG.notFound, true);
      }
      if (captchaBlocksSubmit()) {
        showCaptchaNote(CAPTCHA_FAILED);
        syncAuthSubmit();
        return;
      }
      authBusy = true; b.disabled = true;
      var startedOn = hashPage();
      var inviteGate = (b.dataset.auth === 'up' && enteredCode && WBAuth.checkInvite)
        ? Promise.resolve().then(function () { return WBAuth.checkInvite(enteredCode); }).then(function (kind) { return kind; }, function () { return 'ok'; })
        : Promise.resolve('ok');
      var op = inviteGate.then(function (kind) {
        if (kind !== 'ok') {
          var bad = new Error(WBInvites.MSG[kind] || WBInvites.MSG.notFound);
          bad.inviteChecked = true;
          throw bad;
        }
        if (b.dataset.auth === 'up') {
          if (trialAuth) return WBAuth.signUp(email, password, captchaOn() ? captchaToken : '', '', { trial: true, trialPlan: trialPlanPick() });
          return WBAuth.signUp(email, password, captchaOn() ? captchaToken : '', enteredCode);
        }
        return captchaOn() ? WBAuth.signIn(email, password, captchaToken) : WBAuth.signIn(email, password);
      });
      op.then(function (result) {
        if (!finishAuthAttempt(startedOn)) return;
        captchaHold = true;
        resetCaptchaAfterAttempt();
        if (b.dataset.auth === 'up' && enteredCode) {
          var createdUser = result && result.session && result.session.user;
          bindInviteOwner({
            id: createdUser && createdUser.id,
            email: (createdUser && createdUser.email) || email
          });
        }
        if (b.dataset.auth === 'up' && result.needsConfirmation) {
          var pickedName = planPickTier();
          var follow = pickedName ? ' You chose ' + pickedName.name + '.' : '';
          return showSignInNotice('Check your email to confirm the account, then sign in.' + follow);
        }
        afterSignIn();
      }).catch(function (err) {
        if (!finishAuthAttempt(startedOn)) return;
        if (err && err.inviteChecked) {
          // No account was made and the captcha token is unused. Keep the form as typed.
          b.disabled = false;
          syncAuthSubmit();
          if (keepAuthForm(err.message)) return;
          return renderSign('up', err.message, true);
        }
        resetCaptchaAfterAttempt();
        renderSign(startedOn === 'join' ? 'up' : 'in', authErrorText(err), true);
      });
    };
    mountCaptcha();
    syncChrome();
  }
  function resetSendError(err) {
    var msg = (err && err.message) || '';
    if (/captcha/i.test(msg)) return CAPTCHA_FAILED;
    if (/could not load sign-in|sign-in library|failed to fetch|networkerror|load failed/i.test(msg)) {
      return 'Could not send the reset link. Check your connection and try again.';
    }
    if (/valid email|unable to validate email|invalid email/i.test(msg)) return 'Enter a valid email.';
    return '';
  }
  function renderForgot(message, isError, email) {
    discardCaptchaWidget();
    titleEl.textContent = 'Forgot password';
    backBtn.hidden = true;
    var sent = message && !isError;
    var h = '<div class="gate">';
    if (message && isError) h += '<div id="auth-error" class="errs">' + esc(message) + '</div>';
    h += sent
      ? '<h2>Check your email</h2><p class="lede">' + esc(message) + '</p>'
      : '<h2>Forgot password</h2><p class="lede">We\'ll email you a link to choose a new password.</p>';
    if (!sent) {
      h += '<label for="reset-email">Email</label><input id="reset-email" type="email" autocomplete="username" value="' + esc(email || '') + '">';
      h += captchaHtml();
      h += '<div class="actions"><button class="pri" data-auth="send-reset" style="width:100%"' + (authBusy || captchaBlocksSubmit() ? ' disabled' : '') + '>Send reset link</button></div>';
    }
    h += '<button class="linkish" data-auth="back-signin">Back to sign in</button></div>';
    app.innerHTML = h;
    app.oninput = null;
    app.onchange = null;
    app.onclick = function (e) {
      var b = e.target.closest('[data-auth]'); if (!b) return;
      if (b.dataset.auth === 'back-signin') return go('#/signin');
      if (b.dataset.auth !== 'send-reset' || authBusy) return;
      var emailEl = document.getElementById('reset-email');
      var entered = emailEl ? emailEl.value.trim() : '';
      if (!entered || entered.indexOf('@') < 1) {
        if (keepAuthForm('Enter your email.')) return;
        return renderForgot('Enter your email.', true, entered);
      }
      if (captchaBlocksSubmit()) {
        showCaptchaNote(CAPTCHA_FAILED);
        syncAuthSubmit();
        return;
      }
      authBusy = true; b.disabled = true;
      var started = hashPage();
      var reset = captchaOn() ? WBAuth.requestPasswordReset(entered, captchaToken) : WBAuth.requestPasswordReset(entered);
      reset.then(function () {
        if (!finishAuthAttempt(started)) return;
        captchaHold = true;
        resetCaptchaAfterAttempt();
        renderForgot(RESET_SENT, false);
      }).catch(function (err) {
        if (!finishAuthAttempt(started)) return;
        resetCaptchaAfterAttempt();
        var shown = resetSendError(err);
        if (!shown) return renderForgot(RESET_SENT, false);
        renderForgot(shown, true, entered);
      });
    };
    if (!sent) mountCaptcha();
  }
  function heldRecoveryToken() {
    if (recoveryExchanged) return '';
    if (window.WBAuth && WBAuth.heldRecovery) return WBAuth.heldRecovery() || '';
    return recoveryHeld ? 'held' : '';
  }
  function showResetSignOutNote() {
    return recoveryPhase === 'form' && !!heldRecoveryToken() && !!recoveryHoldSignedIn;
  }
  function resetErrorCode(err) {
    return String((err && err.code) || '');
  }
  function resetRetryable(err) {
    var code = resetErrorCode(err);
    if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') return true;
    if (err && (err.status === 429 || err.status === 0 || err.offline)) return true;
    var msg = String((err && err.message) || err || '');
    return /failed to fetch|network|timeout|load failed|rate limit/i.test(msg);
  }
  function resetLinkDead(err) {
    var code = resetErrorCode(err);
    if (code === 'otp_expired' || code === 'otp_disabled' || code === 'flow_state_expired' || code === 'flow_state_not_found') return true;
    if (resetRetryable(err)) return false;
    var msg = String((err && err.message) || '');
    return /expired|invalid|otp/i.test(msg);
  }
  function resetUserMessage(err, fallback) {
    var code = resetErrorCode(err);
    if (code === 'weak_password') return 'Choose a stronger password.';
    if (code === 'same_password') return 'Choose a different password from the current one.';
    if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') return 'Too many attempts. Try again in a moment.';
    if (resetRetryable(err)) return 'Could not update the password. Try again.';
    if (resetLinkDead(err)) return RESET_INVALID;
    return (err && err.message) || fallback || 'Could not update the password.';
  }
  function dropHeldRecoveryToken() {
    recoveryHeld = false;
    recoveryHoldSignedIn = false;
    if (window.WBAuth && WBAuth.dropHeldRecovery) WBAuth.dropHeldRecovery();
  }
  function renderReset(message, isError, keepPass, keepConfirm) {
    titleEl.textContent = recoveryPhase === 'done' ? 'Password updated' : (recoveryPhase === 'checking' ? 'Checking your link' : 'Set a new password');
    backBtn.hidden = true;
    var noteOn = showResetSignOutNote();
    var h = '<div class="gate' + (noteOn ? ' has-reset-signout' : '') + '">';
    if (recoveryPhase === 'done') {
      h += '<h2>Password updated</h2><p class="lede">You\'re signed in.</p>';
    } else if (recoveryPhase === 'invalid') {
      h += '<h2>Set a new password</h2>';
      h += '<div class="errs">' + esc(message || RESET_INVALID) + '</div>';
      h += '<p class="lede">Request a new link, then open it in this browser.</p>';
      h += '<div class="actions"><button class="pri" data-auth="forgot" style="width:100%">Send a new reset link</button></div>';
      h += '<button class="linkish" data-auth="back-signin">Back to sign in</button>';
    } else if (recoveryPhase === 'retry') {
      h += '<h2>Set a new password</h2>';
      h += '<div class="errs">' + esc(message || recoveryMessage || RESET_UNREAD) + '</div>';
      h += '<div class="actions"><button class="pri" data-auth="retry-reset" style="width:100%">Try again</button></div>';
      h += '<button class="linkish" data-auth="back-signin">Back to sign in</button>';
    } else if (recoveryPhase === 'form') {
      h += '<h2>Set a new password</h2><p class="lede">Choose a new password for your account.</p>';
      if (noteOn) h += '<div class="reset-signout-note" role="note">' + esc(RESET_SIGNOUT_NOTE) + '</div>';
      if (message) h += '<div class="' + (isError ? 'errs' : 'card') + '">' + esc(message) + '</div>';
      h += '<label for="new-pass">New password</label><input id="new-pass" type="password" autocomplete="new-password" value="' + esc(keepPass || '') + '">';
      h += '<label for="confirm-pass">Confirm password</label><input id="confirm-pass" type="password" autocomplete="new-password" value="' + esc(keepConfirm || '') + '">';
      h += '<div class="actions"><button class="pri" data-auth="update-pass" style="width:100%"' + (authBusy || !recoveryReady ? ' disabled' : '') + '>Update password</button></div>';
      h += '<button class="linkish" data-auth="back-signin"' + (authBusy ? ' disabled' : '') + '>Back to sign in</button>';
    } else {
      h += '<h2>Checking your link…</h2><p class="lede">This will only take a moment.</p>';
    }
    h += '</div>';
    app.innerHTML = h;
    app.oninput = null;
    app.onchange = null;
    app.onclick = function (e) {
      var b = e.target.closest('[data-auth]'); if (!b) return;
      if (b.dataset.auth === 'forgot') {
        unlockRecovery();
        recoverySettled = true;
        recoveryPhase = '';
        recoveryReady = false;
        return go('#/forgot');
      }
      if (b.dataset.auth === 'retry-reset') {
        recoveryPhase = '';
        recoveryMessage = '';
        if (WBAuth.recoveryArrival && WBAuth.recoveryArrival()) return beginRecovery(++routeToken);
        return resumeRecovery(++routeToken);
      }
      if (b.dataset.auth === 'back-signin') { if (authBusy) return; return abandonReset(); }
      if (b.dataset.auth !== 'update-pass' || authBusy || !recoveryReady) return;
      var passEl = document.getElementById('new-pass'), confirmEl = document.getElementById('confirm-pass');
      var password = passEl ? passEl.value : '', confirm = confirmEl ? confirmEl.value : '';
      if (password.length < 10) return renderReset('Enter a password of at least 10 characters.', true, password, confirm);
      if (password !== confirm) return renderReset('Those passwords do not match.', true, password, confirm);
      authBusy = true; b.disabled = true;
      var backLink = app.querySelector('[data-auth="back-signin"]');
      if (backLink) backLink.disabled = true;
      var started = hashPage();
      function finishPasswordOk() {
        authBusy = false;
        if (hashPage() !== started && hashPage() !== 'reset') return;
        unlockRecovery();
        dropHeldRecoveryToken();
        recoverySettled = true;
        recoveryReady = false;
        recoveryPhase = 'done';
        renderReset();
        afterSignIn();
      }
      function failPassword(err, exchangedNow) {
        authBusy = false;
        if (hashPage() !== started && hashPage() !== 'reset') return;
        if (!exchangedNow && resetRetryable(err) && heldRecoveryToken()) {
          return renderReset(resetUserMessage(err, 'Could not update the password. Try again.'), true, password, confirm);
        }
        if (!exchangedNow && resetLinkDead(err)) {
          dropHeldRecoveryToken();
          recoveryPhase = 'invalid';
          recoverySettled = true;
          recoveryReady = false;
          return renderReset(RESET_INVALID, true);
        }
        var code = resetErrorCode(err);
        var msg = (err && err.message) || '';
        if (exchangedNow && (code === 'weak_password' || code === 'same_password')) {
          return renderReset(resetUserMessage(err), true, password, confirm);
        }
        if (/expired|invalid|session/i.test(msg) || resetLinkDead(err)) {
          unlockRecovery();
          dropHeldRecoveryToken();
          recoveryPhase = 'invalid';
          recoverySettled = true;
          recoveryReady = false;
          return renderReset(RESET_INVALID, true);
        }
        renderReset(resetUserMessage(err, msg || 'Could not update the password.'), true, password, confirm);
      }
      function updateAfterExchange() {
        return WBAuth.updatePassword(password);
      }
      var pending;
      var alreadyExchanged = recoveryExchanged || (WBAuth.recoveryExchanged && WBAuth.recoveryExchanged());
      if (!alreadyExchanged && heldRecoveryToken() && WBAuth.exchangeHeldRecovery) {
        recoveryExchanging = true;
        pending = WBAuth.session().catch(function () { return null; }).then(function (session) {
          var previousUserId = (session && session.user && session.user.id ? String(session.user.id) : '') || signOutUserId();
          return WBAuth.exchangeHeldRecovery().then(function (nextSession) {
            recoveryHeld = false;
            recoveryHoldSignedIn = false;
            recoveryExchanged = true;
            lockRecovery();
            var newId = nextSession && nextSession.user && nextSession.user.id ? String(nextSession.user.id) : '';
            if (previousUserId && newId && newId !== previousUserId) holdUnsentForSignOut();
            return updateAfterExchange();
          });
        }).finally(function () { recoveryExchanging = false; });
      } else {
        pending = updateAfterExchange();
      }
      pending.then(function () {
        finishPasswordOk();
      }).catch(function (err) {
        var exchangedNow = recoveryExchanged || (WBAuth.recoveryExchanged && WBAuth.recoveryExchanged());
        failPassword(err, exchangedNow);
      });
    };
    syncChrome();
  }
  function abandonReset() {
    var holding = !!heldRecoveryToken() && !recoveryLocked() && !recoveryExchanged;
    var mustSignOut = recoveryLocked() || (recoveryPhase === 'form' && recoveryReady && !holding);
    function clearResetState() {
      unlockRecovery();
      dropHeldRecoveryToken();
      recoverySettled = true;
      recoveryPhase = '';
      recoveryReady = false;
      recoveryMessage = '';
      recoveryExchanged = false;
    }
    function goSign() {
      signedInNow = false;
      clearResetState();
      go('#/signin');
    }
    if (holding) {
      clearResetState();
      var pending;
      try { pending = WBAuth.session ? WBAuth.session() : Promise.resolve(null); }
      catch (e) { pending = Promise.resolve(null); }
      return Promise.resolve(pending).then(function (session) {
        if (session) {
          signedInNow = true;
          return openAccount();
        }
        signedInNow = false;
        go('#/signin');
      }, function () {
        signedInNow = false;
        go('#/signin');
      });
    }
    if (!mustSignOut || !WBAuth.signOut) return goSign();
    // Sign out before dropping the lock. A failed read can leave the recovery
    // session in place, and clearing the lock first would open the app.
    recoveryPhase = 'checking';
    recoverySettled = false;
    renderReset();
    finishSignOut().then(function () {}, function () {
      holdRecovery(SIGN_OUT_SAVE);
    });
  }
  function holdRecovery(message) {
    recoveryMessage = message || RESET_UNREAD;
    recoveryPhase = 'retry';
    recoverySettled = false;
    recoveryReady = false;
    renderReset(recoveryMessage, true);
  }
  function replaceAuthHash(hash) {
    try {
      var u = new URL(location.href);
      ['code', 'access_token', 'refresh_token', 'token_hash', 'type', 'error', 'error_code', 'error_description', 'expires_in', 'expires_at', 'token_type', 'provider_token', 'provider_refresh_token'].forEach(function (k) {
        u.searchParams.delete(k);
      });
      var search = u.searchParams.toString();
      var next = u.pathname + (search ? '?' + search : '') + hash;
      history.replaceState(null, '', next);
    } catch (e) {
      if (location.hash !== hash) location.hash = hash;
    }
    // replaceState fires no hashchange, so route() does not rerun. Re-sync the
    // chrome and r5 background from the new hash (reset drops Batch 6 auth
    // styling; a confirmation return to Sign in picks it up).
    syncChrome();
  }
  function replaceHeldRecoveryHash(hash) {
    try {
      var u = new URL(location.href);
      u.searchParams.delete('token_hash');
      u.searchParams.delete('type');
      var search = u.searchParams.toString();
      var next = u.pathname + (search ? '?' + search : '') + hash;
      history.replaceState(null, '', next);
    } catch (e) {
      if (location.hash !== hash) location.hash = hash;
    }
    syncChrome();
  }
  // A plan the person can use. Someone without full access is treated like an
  // account with no plan: Subscriptions and Sign out only.
  function trialStillOpen(profile) {
    if (!profile || profile.billing_status !== 'trialing') return false;
    if (!profile.trial_ends_at) return false;
    var ends = Date.parse(profile.trial_ends_at);
    return isFinite(ends) && ends > Date.now();
  }
  function clientFullAccess(profile) {
    if (!profile) return false;
    if (profile.complimentary === true) return true;
    if (profile.membership === 'free_client') return true;
    var t = window.WBMembership && WBMembership.tier(profile.membership);
    if (!t || !t.paysInApp) return false;
    if (profile.billing_status === 'past_due' || profile.billing_status === 'unpaid' || profile.billing_status === 'canceled') return false;
    if (profile.billing_status === 'trialing') return trialStillOpen(profile);
    return true;
  }
  function designated(profile) {
    if (!profile) return false;
    var email = profile.email;
    if (window.WBProfile && WBProfile.isAdminEmail(email)) return true;
    if (profile.banned_at) return false;
    if (profile.full_access === true) return true;
    if (profile.full_access === false) return false;
    return clientFullAccess(profile);
  }
  function accessApproved(profile, session) {
    var email = session && session.user && session.user.email;
    if (!email && profile) email = profile.email;
    if (window.WBProfile && WBProfile.isAdminEmail(email)) return true;
    // No profile yet: the gate still sends them to Subscriptions.
    if (!profile) return true;
    // A banned account is held out.
    if (profile.banned_at) return false;
    // Ban or access status could not be confirmed: hold out until a clean read.
    if (profile.ban_check_failed === true || profile.access_check_failed === true) return false;
    return true;
  }
  function renderAccessWait(profile) {
    accessWaitOn = true;
    var banned = !!(profile && profile.banned_at);
    titleEl.textContent = banned ? 'Account banned' : 'Could not verify account status';
    backBtn.hidden = true;
    showHeaderSignIn(false);
    if (banned) {
      app.innerHTML = '<div class="gate" id="access-wait"><h2>Account banned</h2><p class="lede">This account has been permanently banned from Coach Trainer App. If you believe this was a mistake, email <a href="mailto:support@coachtrainerapp.com">support@coachtrainerapp.com</a>.</p><button type="button" class="pri" id="access-signout" style="width:100%">Sign out</button></div>';
    } else {
      app.innerHTML = '<div class="gate" id="access-wait"><h2>Could not verify account status</h2><p class="lede">Please refresh the page or sign out and sign back in.</p><button type="button" class="pri" id="access-signout" style="width:100%">Sign out</button></div>';
    }
    syncChrome();
    app.onclick = function (e) {
      if (e.target && e.target.closest && e.target.closest('#access-signout')) signOutFromAccount();
    };
    app.oninput = null;
    app.onchange = null;
  }
  function nameGateHash() {
    if (hashParam('checkout') === 'success' || pendingCheckoutSuccess) {
      if (trialReturnWanted()) {
        var sid = hashParam('session_id') || pendingTrialSessionId;
        return '#/account?checkout=success&trial=1' + (sid ? '&session_id=' + encodeURIComponent(sid) : '');
      }
      return '#/account?checkout=success';
    }
    return '#/account';
  }
  function circuitQueueWaiting(userId) {
    var raw = '';
    try { raw = localStorage.getItem('wb.circuitRuns.v1') || ''; } catch (e) { return false; }
    if (!raw) return false;
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e2) { return false; }
    var rows = Array.isArray(parsed) ? parsed : [parsed];
    var i;
    for (i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.payload || !row.payload.runId) continue;
      if (userId && String(row.ownerId) !== String(userId)) continue;
      return true;
    }
    return false;
  }
  function flushQueuedCircuitRuns(session) {
    if (!session || !session.user || !session.user.id) return;
    var userId = session.user.id;
    if (window.WBCircuitHistory) {
      WBCircuitHistory.flush(userId);
      return;
    }
    if (!circuitQueueWaiting(userId)) return;
    loadFiles(['circuit-history.js']).then(function () {
      var nowP = WBAuth.session ? WBAuth.session() : Promise.resolve(null);
      return Promise.resolve(nowP).then(function (now) {
        var nowId = now && now.user && now.user.id;
        if (!nowId || String(nowId) !== String(userId)) return;
        if (window.WBCircuitHistory) WBCircuitHistory.flush(userId);
      });
    }).then(null, function () {});
  }
  function openSignedIn(token, requested, page) {
    var sessionP = WBAuth.session ? WBAuth.session() : Promise.resolve(null);
    Promise.resolve().then(function () { return sessionP; }).then(function (session) {
      return redeemStoredInvite(session).then(function () { return session; });
    }, function () {
      return redeemStoredInvite(null).then(function () { return null; });
    }).then(function (session) {
      return loadGateProfile().then(function (gate) {
        if (token !== routeToken || location.hash !== requested) return;
        setNavGateReady();
        var profile = cachedProfile || gate.profile;
        // A missing name is locked before approval, plan choice, and checkout return.
        if (window.WBProfile && WBProfile.needsName(profile)) {
          if (!ownAccountPage()) return go(nameGateHash());
          return showProfileGate(profile);
        }
        profileGateOn = false;
        closeProfileSheet(true);
        if (!accessApproved(gate.profile, session)) return renderAccessWait(gate.profile);
        accessWaitOn = false;
        // The admin skips the plan lock, found by the same admin check renderAdmin uses.
        // Everyone else meets the no-plan lock first, then renderAdmin's own denial.
        var adminMail = (session && session.user && session.user.email) || (profile && profile.email);
        if (page === 'admin' && window.WBProfile && WBProfile.isAdminEmail(adminMail)) return renderAdmin();
        var checkoutReturn = hashParam('checkout') === 'success' && (page === 'account' || page === 'subscriptions');
        var trialActivating = trialActivationPending(profile);
        if (trialActivating) {
          if (!designated(profile) && !ownAccountPage()) return go(trialReturnAccountHash());
        } else {
          if (!checkoutReturn && shouldOpenTrialPicker(session, profile)) return goTrialPicker();
          if (gate.known && !designated(profile) && !checkoutReturn) return go('#/subscriptions');
        }
        if (page === 'admin') return renderAdmin();
        syncHeaderSignOut();
        levelNoteOn = false;
        noteNavSection();
        // The profile is known now. Re-check r5 held back while it was loading.
        syncFieldPage();
        flushQueuedCircuitRuns(session);
        if (programsRequested()) return openPrograms();
        if (page === 'tracking') return renderTracking(token);
        if (page === 'history') return renderHistory(token);
        if (page === 'account') {
          if (accountSettingsPage()) return renderAccountSettings();
          return renderSimpleAccount();
        }
        if (page === 'messages') return openMessages(token);
        if (page === 'hub') return openHub(token);
        if (page === 'client') return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
        if (page === 'circuits') {
          if (!circuitsAllowed(profile) && !guestCircuitHash()) return renderLevelNote(profile);
          return openCircuits(token);
        }
        if (page === 'drills') {
          if (!circuitsAllowed(profile) && !drillSessionViewOpen()) return renderLevelNote(profile);
          return openDrillScreen();
        }
        if (page === 'send') {
          if (!levelCan(profile, 'send')) return renderLevelNote(profile);
          return openSends(token);
        }
        if (page === 'received') {
          if (!hashBody().split('/')[1]) return goWorkouts();
          return openSends(token);
        }
        if (page === 'w' && !levelCan(profile, 'open')) {
          var opened = getW(hashBody().split('/')[1]);
          if (!(opened && opened.sourceTrainerId)) return renderLevelNote(profile);
        }
        if (page === 'workouts') return showBuilder();
        if (!page) return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
        showBuilder();
      });
    });
  }
  function finishConfirmLink(token, result) {
    if (token !== routeToken) return;
    confirmPhase = '';
    confirmSettled = true;
    if (result && result.kind === 'signed-in') {
      signedInNow = true;
      replaceAuthHash('#/signin');
      if (app) app.innerHTML = '<p class="mute">Loading…</p>';
      return afterSignIn();
    }
    replaceAuthHash('#/signin');
    renderSign('in');
  }
  function beginConfirm(token) {
    confirmPhase = 'checking';
    confirmSettled = false;
    var settled = false;
    var pending;
    try { pending = WBAuth.consumeAuthCallback ? WBAuth.consumeAuthCallback() : Promise.resolve({ kind: 'confirm-pending' }); }
    catch (e) { pending = Promise.reject(e); }
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      finishConfirmLink(token, null);
    }, 15000);
    Promise.resolve(pending).then(function (result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishConfirmLink(token, result);
    }, function () {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      finishConfirmLink(token, null);
    });
  }
  function beginRecovery(token) {
    var kind = WBAuth.recoveryArrival ? WBAuth.recoveryArrival() : '';
    if (kind === 'error') {
      unlockRecovery();
      recoveryPhase = 'invalid';
      recoverySettled = true;
      replaceAuthHash('#/reset');
      return renderReset();
    }
    var holdingArrival = !!(WBAuth.recoveryHoldsToken && WBAuth.recoveryHoldsToken());
    if (kind === 'recovery' && !holdingArrival) lockRecovery();
    recoveryPhase = 'checking';
    renderReset();
    var pending;
    try { pending = WBAuth.consumeAuthCallback ? WBAuth.consumeAuthCallback() : Promise.resolve({ kind: 'invalid' }); }
    catch (e) { pending = Promise.reject(e); }
    Promise.resolve(pending).then(function (result) {
      // The auth client may strip the code or hash while this is in flight.
      // A newer route() call (routeToken) means the person already left.
      if (token !== routeToken) return;
      if (result && result.kind === 'signed-in') {
        unlockRecovery();
        recoverySettled = true;
        recoveryPhase = '';
        recoveryReady = false;
        return openSignedIn(token, location.hash, hashPage());
      }
      if (result && result.kind === 'recovery-held') {
        recoveryHeld = true;
        recoveryExchanged = false;
        recoveryPhase = 'form';
        recoveryReady = true;
        replaceHeldRecoveryHash('#/reset');
        var sessionP;
        try { sessionP = WBAuth.session ? WBAuth.session() : Promise.resolve(null); }
        catch (e2) { sessionP = Promise.resolve(null); }
        return Promise.resolve(sessionP).then(function (session) {
          if (token !== routeToken) return;
          recoveryHoldSignedIn = !!(session && session.user);
          renderReset();
        }, function () {
          if (token !== routeToken) return;
          recoveryHoldSignedIn = false;
          renderReset();
        });
      }
      if (result && result.kind === 'recovery') {
        lockRecovery();
        recoveryPhase = 'form';
        recoveryReady = true;
        replaceAuthHash('#/reset');
        return renderReset();
      }
      unlockRecovery();
      dropHeldRecoveryToken();
      recoveryPhase = 'invalid';
      recoverySettled = true;
      recoveryReady = false;
      replaceAuthHash('#/reset');
      renderReset(result && result.message);
    }, function () {
      if (token !== routeToken) return;
      // The client may already have stored the recovery session. A failed
      // exchange is not proof that session is gone, so keep the lock.
      if (recoveryLocked()) return holdRecovery();
      recoveryPhase = 'invalid';
      recoverySettled = true;
      recoveryReady = false;
      replaceAuthHash('#/reset');
      renderReset();
    });
  }
  // A reload has no token left in the URL. The lock says this browser still
  // owes a new password; the saved session is what makes Update password work.
  function resumeRecovery(token) {
    recoveryPhase = 'checking';
    renderReset();
    var pending;
    try { pending = WBAuth.session ? WBAuth.session() : Promise.resolve(null); }
    catch (e) { pending = Promise.reject(e); }
    Promise.resolve(pending).then(function (session) {
      if (token !== routeToken) return;
      if (session) {
        recoveryPhase = 'form';
        recoveryReady = true;
        if (hashPage() !== 'reset') replaceAuthHash('#/reset');
        return renderReset();
      }
      unlockRecovery();
      recoveryPhase = 'invalid';
      recoverySettled = true;
      recoveryReady = false;
      if (hashPage() !== 'reset') replaceAuthHash('#/reset');
      renderReset();
    }, function () {
      if (token !== routeToken) return;
      holdRecovery();
    });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('Copied'); }, function () { toast('Could not copy'); });
    } else toast('Could not copy');
  }
  function inviteEntry(profile) {
    if (!profile || !window.WBInvites || WBInvites.trainerRole(profile)) return false;
    if (profile.membership === 'free_client') return true;
    return WBInvites.isEnthusiast(profile);
  }
  // Your trainer stays for a linked person. The code field is only for an
  // unlinked Free Client or Enthusiast. Create account keeps its own field.
  function redeemCard(conn, profile, locked) {
    var linked = !!(conn && conn.trainerId);
    var enter = !linked && inviteEntry(profile);
    if (!linked && !enter) return '';
    var h = '<div class="card" id="redeem">';
    if (linked) {
      var trainerName = personLabel({ name: conn.trainerName, display_name: conn.trainerName, plan: 'Trainer' }) || 'Trainer';
      var nameHtml = window.WBProfile ? WBProfile.nameHtml(trainerName, !!conn.verified) : esc(trainerName);
      var level = '';
      if (window.WBMembership && conn.membership) {
        var tier = WBMembership.tier(conn.membership);
        level = tier && tier.name ? tier.name : '';
      }
      h += '<div class="name">Your trainer</div>';
      h += '<div class="account-id" id="trainer-id">';
      h += trainerFaceHtml(trainerName, conn.avatarPath || conn.avatar_path || '');
      h += '<div class="grow"><div class="name" id="trainer-name">' + nameHtml + '</div>';
      if (level) h += '<div id="trainer-meta">' + profileTierHtml(level) + '</div>';
      h += '</div></div>';
      h += '<div class="row" id="trainer-link-row">';
      h += '<button type="button" class="switch on" id="trainer-connected" role="switch" aria-checked="true" aria-label="Connected to my trainer"' + (locked ? ' disabled' : '') + '><i></i></button>';
      h += '<div class="grow"><div class="name" style="font-size:16px">Connected to my trainer</div></div></div>';
    } else {
      h += '<label for="invite-code">Invite code</label><input id="invite-code" autocomplete="off" value="' + esc(WBInvites.formatCode(pendingCode())) + '">';
      if (window.WBInvites && window.WBSharing && WBInvites.isEnthusiast(profile)) h += WBSharing.linkOption(linkShareChoice);
      h += '<button class="pri" data-invite="redeem" style="width:100%;margin-top:10px">Redeem invite</button>';
    }
    h += '</div>';
    return h;
  }
  function openTrainerEnd(profile) {
    if (document.getElementById('trainer-end')) return;
    var free = profile && profile.membership === 'free_client';
    var text = free
      ? 'Ending this connection removes all of your information from your trainer\'s logs and returns it to your account. This ends your relationship with your trainer.'
      : 'This ends your connection with your trainer.';
    var h = '<div class="pl-modal" id="trainer-end" role="dialog" aria-modal="true">';
    h += '<div class="card"><p id="trainer-end-body">' + esc(text) + '</p>';
    h += '<button type="button" class="danger" data-invite="end-self">End connection</button>';
    h += '<button type="button" id="trainer-end-no">Cancel</button></div></div>';
    app.insertAdjacentHTML('beforeend', h);
  }
  function noteProfile(profile) {
    var id = profile && profile.id;
    if (shareUser && id && shareUser !== id && window.WBSharing) {
      shareState = WBSharing.initialState();
      resetShareLookup();
    }
    if (id) shareUser = id;
    if (profile) cachedProfile = profile;
    if (profile && profile.avatar_path && window.WBProfile && WBProfile.warmAvatars) {
      WBProfile.warmAvatars([profile.avatar_path]).then(function () { paintAccountMe(cachedProfile); });
    }
    paintAccountMe(profile);
  }
  function stopShareRetry() {
    if (shareRetryTimer) { clearTimeout(shareRetryTimer); shareRetryTimer = null; }
  }
  function resetShareLookup() {
    shareLoadGen++;
    shareLookup = null;
    shareSessionFlight = false;
    shareRetryWait = 1000;
    stopShareRetry();
  }
  function shareAnswered() {
    if (!shareState) return false;
    if (shareState.busy || shareState.phase === 'unavailable') return true;
    return typeof shareState.confirmed === 'boolean' && shareState.phase === 'ready';
  }
  function armShareRetry() {
    if (shareRetryTimer || shareLookup || shareSessionFlight || shareAnswered()) return;
    var wait = shareRetryWait;
    shareRetryWait = Math.min(shareRetryWait * 2, 15000);
    shareRetryTimer = setTimeout(function () {
      shareRetryTimer = null;
      ensureShare();
    }, wait);
  }
  function afterShareLookup(ok) {
    if (!shareState || !window.WBSharing) return;
    if (shareState.busy) return;
    if (shareState.phase === 'unavailable') { stopShareRetry(); return; }
    if (ok === true && typeof shareState.confirmed === 'boolean' && shareState.phase === 'ready') {
      shareRetryWait = 1000;
      stopShareRetry();
      if (WBSharing.shouldPush(shareState)) scheduleSharePush();
      else { pushPending = false; stopPushRetry(); }
      return;
    }
    if (typeof shareState.confirmed !== 'boolean' || shareState.phase !== 'ready') armShareRetry();
  }
  function ensureShare() {
    if (!window.WBSharing || !shareState || !WBAuth.shareSetting || !WBAuth.session) return;
    if (shareAnswered() || shareLookup || shareSessionFlight) return;
    stopShareRetry();
    shareSessionFlight = true;
    var pending;
    try { pending = WBAuth.session(); } catch (e) { shareSessionFlight = false; armShareRetry(); return; }
    Promise.resolve(pending).then(function (session) {
      shareSessionFlight = false;
      if (!session || shareAnswered() || shareLookup) return;
      loadShare();
    }, function () {
      shareSessionFlight = false;
      if (!shareAnswered()) armShareRetry();
    });
  }
  function paintShare() {
    var slot = document.getElementById('share-slot');
    if (!slot || !window.WBSharing) return;
    slot.innerHTML = WBSharing.accountCard(shareState);
  }
  function loadShare() {
    if (!window.WBSharing) return Promise.resolve();
    if (shareState && shareState.busy) { paintShare(); return shareLookup || Promise.resolve(); }
    if (shareLookup) return shareLookup;
    if (!WBAuth.shareSetting) {
      shareState = WBSharing.reduce(shareState, { type: 'load-unavailable' });
      paintShare();
      stopShareRetry();
      return Promise.resolve();
    }
    stopShareRetry();
    var gen = ++shareLoadGen;
    var seenSave = shareSaveGen;
    shareState = WBSharing.reduce(shareState, { type: 'load-start' });
    paintShare();
    var pending;
    try { pending = WBAuth.shareSetting(); } catch (e) { pending = Promise.reject(e); }
    var run = Promise.resolve(pending).then(function (row) {
      if (shareLookup === run) shareLookup = null;
      if (gen !== shareLoadGen || seenSave !== shareSaveGen || (shareState && shareState.busy)) return;
      var parsed = WBSharing.parseSetting(row);
      shareState = WBSharing.reduce(shareState, {
        type: 'load-ok',
        on: parsed.ok ? parsed.on : null,
        enthusiast: parsed.ok && typeof parsed.enthusiast === 'boolean' ? parsed.enthusiast : undefined
      });
      paintShare();
      afterShareLookup(parsed.ok === true);
    }, function (err) {
      if (shareLookup === run) shareLookup = null;
      if (gen !== shareLoadGen || seenSave !== shareSaveGen || (shareState && shareState.busy)) return;
      shareState = WBSharing.reduce(shareState, WBSharing.isUnavailable(err)
        ? { type: 'load-unavailable', message: err && err.message }
        : { type: 'load-error', message: (err && err.message) || 'Could not load sharing.' });
      paintShare();
      afterShareLookup(false);
    });
    shareLookup = run;
    return run;
  }
  function toggleShare() {
    if (!window.WBSharing || !shareState || shareState.busy || typeof shareState.confirmed !== 'boolean') return;
    var next = !shareState.confirmed;
    var started = WBSharing.reduce(shareState, { type: 'save-start' });
    if (!started.busy) return;
    var saveGen = ++shareSaveGen;
    shareLoadGen++;
    shareState = started;
    paintShare();
    function finishSave(apply) {
      if (saveGen !== shareSaveGen) return;
      shareSaveGen++;
      try {
        apply();
      } catch (e) {
        shareState = WBSharing.reduce(shareState, { type: 'save-fail', message: (e && e.message) || 'Could not save that choice.' });
        toast('Could not save that choice.');
      }
      if (shareState && shareState.busy) {
        shareState = WBSharing.reduce(shareState, { type: 'save-fail', message: 'Could not save that choice.' });
      }
      paintShare();
      if (shareState && window.WBSharing && WBSharing.shouldPush(shareState)) scheduleSharePush();
      else { pushPending = false; stopPushRetry(); }
    }
    var pending;
    try { pending = WBAuth.setShare(next); } catch (e) { pending = Promise.reject(e); }
    Promise.resolve(pending).then(function (row) {
      finishSave(function () {
        var parsed = WBSharing.parseSetting(row);
        shareState = WBSharing.reduce(shareState, {
          type: 'save-ok',
          on: parsed.ok ? parsed.on : null,
          enthusiast: parsed.ok && typeof parsed.enthusiast === 'boolean' ? parsed.enthusiast : undefined
        });
        if (!parsed.ok) toast('Could not confirm that choice.');
      });
    }, function (err) {
      finishSave(function () {
        if (WBSharing.isUnavailable(err)) {
          shareState = WBSharing.reduce(shareState, { type: 'save-unavailable', message: err && err.message });
        } else {
          shareState = WBSharing.reduce(shareState, { type: 'save-fail', message: (err && err.message) || 'Could not save that choice.' });
          toast((err && err.message) || 'Could not save that choice.');
        }
      });
    });
  }
  function stopPushRetry() {
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  }
  function retrySharePush() {
    if (pushTimer || pushFlight || !pushPending) return;
    var wait = pushWait;
    pushWait = Math.min(pushWait * 2, 15000);
    pushTimer = setTimeout(function () {
      pushTimer = null;
      if (!pushPending || !window.WBSharing || !WBSharing.shouldPush(shareState)) return;
      scheduleSharePush();
    }, wait);
  }
  function sharePushStopped(err) {
    var status = err && (err.status || err.statusCode);
    var code = String((err && err.code) || '');
    var msg = String((err && (err.message || err.details || err.hint)) || err || '');
    return status === 401 || status === 403
      || code === 'PGRST301' || code === '42501'
      || /401|403|pgrst301|42501|jwt expired|invalid jwt|permission denied|unauthenticated|sign in first/i.test(msg);
  }
  function loadedShareAccountId() {
    return shareUser || libraryUserId || libraryOwner() || (cachedProfile && cachedProfile.id) || '';
  }
  function noteSharePushStopped() {
    sharePushNeedsResume = true;
    pushPending = false;
    stopPushRetry();
  }
  function resumeSharePush() {
    if (!sharePushNeedsResume || !WBAuth.session) return;
    Promise.resolve().then(function () { return WBAuth.session(); }).then(function (session) {
      var uid = session && session.user && session.user.id;
      if (!sharePushNeedsResume || !uid) return;
      var loaded = loadedShareAccountId();
      if (loaded && loaded !== uid) return;
      if (!window.WBSharing || !WBSharing.shouldPush(shareState)) return;
      sharePushNeedsResume = false;
      scheduleSharePush();
    }, function () {});
  }
  function scheduleSharePush(force) {
    if (!window.WBSharing || !WBAuth.pushOwn) return;
    if (shareState && shareState.busy) { pushPending = true; return; }
    var open = shareState && shareState.confirmed === true && shareState.phase === 'ready' && shareState.enthusiast !== false;
    if (force === true && open) {
      /* caller already confirmed this push */
    } else if (!WBSharing.shouldPush(shareState)) {
      if (shareState && !shareAnswered()) { pushPending = true; ensureShare(); return; }
      pushPending = false;
      stopPushRetry();
      return;
    }
    if (pushFlight) { pushPending = true; return; }
    stopPushRetry();
    pushPending = false;
    var run = Promise.resolve().then(function () {
      if (!WBAuth.session) {
        noteSharePushStopped();
        return { skipped: true, reason: 'signed_out' };
      }
      return Promise.resolve().then(function () { return WBAuth.session(); }).then(function (session) {
        var uid = session && session.user && session.user.id;
        if (!uid) {
          noteSharePushStopped();
          return { skipped: true, reason: 'signed_out' };
        }
        var loaded = loadedShareAccountId();
        if (loaded && loaded !== uid) {
          noteSharePushStopped();
          return { skipped: true, reason: 'user_mismatch' };
        }
        var log = WBSharing.readLog(localStorage);
        var body = WBSharing.payload(data, log);
        if (!body) {
          pushPending = true;
          return { deferred: true };
        }
        return WBAuth.pushOwn(body.workouts, body.sessions, uid);
      });
    });
    pushFlight = run.then(function (result) {
      pushFlight = null;
      if (result && result.skipped) {
        noteSharePushStopped();
        return;
      }
      if (result && result.deferred) return;
      if (result) sharePushNeedsResume = false;
      pushWait = 1000;
      if (shareState && shareState.busy) return;
      if (pushPending && WBSharing.shouldPush(shareState)) scheduleSharePush();
    }, function (err) {
      pushFlight = null;
      if (sharePushStopped(err)) {
        noteSharePushStopped();
        return;
      }
      if (shareState && shareState.busy) { pushPending = true; return; }
      if (!window.WBSharing || !WBSharing.shouldPush(shareState)) { pushPending = false; return; }
      pushPending = true;
      retrySharePush();
    });
  }
  function capturePlayedSession() {
    try {
      var player = window.__wbPlayer;
      if (!player || !window.WBSharing) return;
      if (player.track === false) { player.done = null; return; }
      if (!player.done) return;
      var done = player.done;
      rememberProgramSession(done);
      var own = WBSharing.classifySession(done, player.w);
      if (own !== true) {
        player.done = null;
        return;
      }
      var stored = WBSharing.rememberSession(localStorage, done, player.w);
      if (!stored && WBSharing.readLog(localStorage) == null) return;
      player.done = null;
      if (stored) {
        ensureShare();
        if (WBSharing.shouldPush(shareState)) scheduleSharePush();
      }
    } catch (e) {}
  }
  function rememberProgramSession(done) {
    if (!done || !done.programId || !Array.isArray(done.results) || !done.results.length) return;
    if (!data.sessions) data.sessions = [];
    if (data.sessions.some(function (row) { return row && row.id === done.id; })) return;
    data.sessions.push({
      id: done.id,
      workoutId: done.workoutId,
      workoutName: done.workoutName,
      startedAt: done.startedAt,
      endedAt: done.endedAt,
      results: done.results,
      ownWork: done.ownWork,
      programId: done.programId
    });
    persistLocal();
  }
  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  function knownTier(label) {
    return label === 'Free Client' || label === 'Enthusiast' || label === 'Trainer' || label === 'Master Trainer';
  }
  function profileTierHtml(label, tag) {
    tag = tag || 'div';
    var text = String(label || '');
    if (!knownTier(text)) return '<' + tag + ' class="mute">' + esc(text) + '</' + tag + '>';
    var paid = text !== 'Free Client';
    return '<' + tag + ' class="profile-tier ' + (paid ? 'is-paid' : 'is-free') + '">' + esc(text) + '</' + tag + '>';
  }
  function trainerSection(roster) {
    if (!roster) return '';
    if (roster.error) return '<div class="errs">' + esc(roster.error) + '</div>';
    if (!roster.role) return '';
    var h = '<div class="card" id="invites"><div class="name">Free Client Invites</div>';
    h += '<p class="mute">' + roster.clientCount + ' of ' + roster.cap + ' clients</p>';
    h += '<button class="pri" data-invite="create" style="width:100%"' + (roster.canCreate ? '' : ' disabled') + '>Create invite</button>';
    if (!roster.invites.length) h += '<p class="mute">No open invites.</p>';
    roster.invites.forEach(function (inv) {
      var link = WBInvites.inviteLink(inv.code);
      h += '<div class="card flat" data-open-invite="' + esc(inv.code) + '"><div class="invite-code">' + esc(WBInvites.formatCode(inv.code)) + '</div>';
      h += '<p class="mute">' + esc(WBInvites.timeLeft(inv.expiresAt, Date.now())) + '</p>';
      h += '<p class="mute invite-url">' + esc(link) + '</p><div class="actions">';
      h += '<button class="sm" data-invite="copy-code" data-code="' + esc(inv.code) + '">Copy code</button>';
      h += '<button class="sm" data-invite="copy-link" data-link="' + esc(link) + '">Copy link</button>';
      h += '<button class="sm danger" data-invite="cancel" data-code="' + esc(inv.code) + '">Cancel</button></div></div>';
    });
    h += '<div class="name" style="margin-top:12px">Clients</div>';
    if (!roster.clients.length) h += '<p class="mute">No clients yet.</p>';
    roster.clients.forEach(function (c, i) {
      var label = personLabel(c) || 'Client';
      var tone = 'c' + ((i % 7) + 1);
      var face = window.WBProfile && WBProfile.avatarMarkup
        ? WBProfile.avatarMarkup({ name: label, path: c.avatarPath || c.avatar_path || '', initials: initialsOf(label), className: 'av ' + tone, attrs: ' aria-hidden="true"' })
        : '<span class="av ' + tone + '" aria-hidden="true">' + esc(initialsOf(label)) + '</span>';
      h += '<div class="client-row">' + face;
      h += '<div class="grow"><b>' + esc(label) + '</b>' + profileTierHtml(c.plan) + '</div>';
      h += '<button class="sm" type="button" data-client-view="' + esc(c.id) + '">View</button>';
      h += '<button class="sm danger" data-invite="end" data-client="' + esc(c.id) + '">End connection</button></div>';
    });
    return h + '</div>';
  }
  function handleInvite(e, redraw) {
    var b = e.target.closest('[data-invite]');
    if (!b || b.disabled) return false;
    var a = b.dataset.invite;
    if (a === 'copy-code') { copyText(b.dataset.code); return true; }
    if (a === 'copy-link') { copyText(b.dataset.link); return true; }
    function fail(err) {
      pendingInviteNotice = { text: (err && err.message) || 'Could not use invites.', isError: true };
      redraw();
    }
    if (a === 'create') {
      b.disabled = true;
      WBAuth.createInvite().then(function () { redraw(); }).catch(fail);
      return true;
    }
    if (a === 'cancel') {
      WBAuth.cancelInvite(b.dataset.code).then(function () { redraw(); }).catch(fail);
      return true;
    }
    if (a === 'end' || a === 'end-self') {
      var clientId = a === 'end-self' ? null : b.dataset.client;
      WBAuth.endConnection(clientId).then(function (res) {
        if (res && res.trainerId && !clientId) {
          data.workouts = WBInvites.withoutTrainerWorkouts(data.workouts, res.trainerId);
          persist();
          rememberTrainer('');
        }
        pendingInviteNotice = { text: (res && res.message) || 'Connection ended.', isError: false };
        redraw();
      }).catch(fail);
      return true;
    }
    if (a === 'redeem') {
      var input = document.getElementById('invite-code');
      var code = WBInvites.normalizeCode(input ? input.value : '');
      rememberCode(code);
      if (code) {
        bindInviteOwner({
          id: cachedProfile && cachedProfile.id,
          email: cachedProfile && cachedProfile.email
        });
      }
      if (!code) { pendingInviteNotice = { text: 'Enter an invite code.', isError: true }; redraw(); return true; }
      var shareBox = document.getElementById('share-link');
      var share = shareBox ? !!shareBox.checked : undefined;
      var redeem = shareBox ? WBAuth.redeemInvite(code, share) : WBAuth.redeemInvite(code);
      Promise.resolve(redeem).then(function (res) {
        releaseInvite(code);
        if (res && res.shareStored === true && typeof share === 'boolean' && window.WBSharing) {
          shareState = WBSharing.reduce(shareState, { type: 'redeemed', on: share, enthusiast: true });
          if (WBSharing.shouldPush(shareState)) scheduleSharePush(true);
        }
        pendingInviteNotice = { text: (res && res.message) || 'Invite applied.', isError: false };
        redraw();
      }).catch(fail);
      return true;
    }
    return false;
  }
  function personLabel(row) {
    if (window.WBProfile) return WBProfile.label(row);
    if (!row) return '';
    var name = String(row.display_name || row.trainerName || row.name || '').replace(/^\s+|\s+$/g, '');
    if (name && name.indexOf('@') === -1) return name;
    return '';
  }
  function trainerFrom(w) {
    if (window.WBProfile) return WBProfile.fromTrainer(w);
    var name = w && String(w.sourceTrainerName || '').replace(/^\s+|\s+$/g, '');
    if (name && name.indexOf('@') === -1) return name;
    return '';
  }
  // The signed-in person may see their own address. Nobody else does.
  function signedInLabel(profile, session) {
    var named = personLabel({ display_name: profile && profile.display_name });
    if (named) return named;
    var email = session && session.user && String(session.user.email || '').replace(/^\s+|\s+$/g, '');
    return email || 'Signed in';
  }
  function syncHeaderSignOut() {
    var link = document.getElementById('account-signout');
    if (!link) return;
    var bare = document.documentElement.classList.contains('wb-bare');
    // Header Sign out stays on Edit profile and is hidden with the bar on the
    // waiting screen, which keeps its own Sign out button. Everywhere else the
    // profile menu owns sign-out.
    var editing = !!document.getElementById('profile-sheet');
    link.hidden = bare || !editing;
  }
  // Signed-out pages have no header Sign in. The landing page carries that link.
  function showHeaderSignIn() {
    var link = document.getElementById('header-signin');
    if (!link) return;
    link.hidden = true;
  }
  function paintAccountMe(profile) {
    var el = document.getElementById('account-me');
    if (!el || el.hidden) return;
    var name = personLabel({ display_name: profile && profile.display_name });
    var initials = '';
    if (name) {
      var parts = name.split(/\s+/).filter(Boolean);
      if (parts.length === 1) initials = parts[0].slice(0, 2).toUpperCase();
      else initials = (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    }
    var path = (profile && (profile.avatar_path || profile.avatarPath)) || '';
    if (window.WBProfile && WBProfile.paintAvatar) {
      WBProfile.paintAvatar(el, { name: name, path: path, initials: initials });
      return;
    }
    if (initials) el.textContent = initials;
    else el.innerHTML = window.WBProfile ? WBProfile.personIcon() : '';
  }
  function syncChrome() {
    var page = hashPage();
    var landingOn = document.documentElement.classList.contains('wb-landing');
    var trialBare = (!signedInNow && trialPickerWanted()) || (repeatTrialOn && repeatTrialBare());
    var bare = landingOn || accessWaitOn || page === 'signin' || page === 'join' || page === 'forgot' || page === 'reset' || trialBare;
    document.documentElement.classList.toggle('wb-bare', bare);
    var parts = hashBody().split('/');
    var live = (page === 'circuits' && (parts[2] === 'run' || parts[2] === 'view' || parts[2] === 'prepare'))
      || (page === 'drills' && (parts[2] === 'run' || parts[3] === 'run' || parts[4] === 'run'));
    var player = page === 'play' || page === 'view' || document.body.classList.contains('playing');
    var gate = page === 'subscriptions' && (
      !!document.getElementById('level-lock') ||
      !(window.WBMembership && designated(cachedProfile))
    );
    var links = document.getElementById('nav-links');
    var me = document.getElementById('account-me');
    var showMe = !bare && !player && !live && !gate && !!signedInNow;
    var showLinks = showMe;
    if (links) {
      links.hidden = !showLinks;
      Array.prototype.forEach.call(links.querySelectorAll('a'), function (a) {
        var on = false;
        if (showLinks) {
          if (a.id === 'tracking-open') on = page === 'tracking' || page === 'history';
          else if (a.id === 'messages-nav') on = page === 'messages';
          else if (a.id === 'hub-nav') on = page === 'hub';
          else if (a.id === 'workouts-nav') on = page === 'workouts' || page === 'w' || page === 'send' || page === 'received' || page === 'circuits' || page === 'drills';
        }
        a.classList.toggle('on', !!on);
      });
    }
    if (me) {
      me.hidden = !showMe;
      me.classList.toggle('on', ownAccountPage() || accountSettingsPage());
      paintAccountMe(cachedProfile);
    }
    var upgradeItem = document.querySelector('#account-menu [data-menu="upgrade"]');
    if (upgradeItem) upgradeItem.hidden = trialUpgradeHidden();
    var nameLocked = !!(profileSheetRequired && document.getElementById('profile-sheet'));
    document.documentElement.classList.toggle('name-locked', nameLocked);
    function lockControl(el) {
      if (!el) return;
      if (nameLocked) {
        el.setAttribute('aria-disabled', 'true');
        el.setAttribute('tabindex', '-1');
      } else {
        el.removeAttribute('aria-disabled');
        if (el.getAttribute('tabindex') === '-1') el.removeAttribute('tabindex');
      }
    }
    if (links) {
      if (nameLocked) links.setAttribute('aria-disabled', 'true');
      else links.removeAttribute('aria-disabled');
      Array.prototype.forEach.call(links.querySelectorAll('a'), lockControl);
    }
    lockControl(me);
    if (nameLocked || (me && me.hidden)) closeAccountMenu();
    syncHeaderSignOut();
    if (!noteNavSection()) refreshNavBadges();
    if (window.WBFeedback) WBFeedback.sync({ signedIn: !!signedInNow });
    syncFieldPage();
  }
  function syncFieldPage() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    var setup = !!document.querySelector('#drill-setup.ex-form');
    var builder = !playing && !bare && parts[0] === 'w' && parts[2] !== 'ex' && !!document.querySelector('main#app .dock');
    var exercise = !playing && !bare && parts[0] === 'w' && parts[2] === 'ex' && !!document.querySelector('main#app .ex-form');
    var plan = !playing && !bare && document.body.classList.contains('wp-plan');
    var nameGate = !!(document.getElementById('profile-sheet') && document.getElementById('profile-sheet').getAttribute('data-required') === '1');
    var account = !playing && !bare && ownAccountPage() && !nameGate;
    var drillLive = page === 'drills' && (parts[2] === 'view' || parts[2] === 'run' || parts[3] === 'view' || parts[3] === 'run' || parts[4] === 'view' || parts[4] === 'run' || setup);
    var sendSessions = page === 'drills' && parts[1] === 'send';
    var on = !playing && !bare && !sendSessions && (page === 'workouts' || page === 'drills' || drillLive || builder || exercise || plan || account);
    document.body.classList.toggle('field-page', on);
    document.body.classList.toggle('wp-builder', builder);
    document.body.classList.toggle('wp-exercise', exercise);
    document.body.classList.toggle('wp-account', account);
    syncTrialPage();
  }
  function trialPageOn() {
    if (repeatTrialOn || trialPickerShowing()) return true;
    if (accountSettingsPage() && cachedProfile && cachedProfile.billing_status === 'trialing') return true;
    if (ownAccountPage() && (trialReturnWanted() || pendingTrialSuccess)) return true;
    return false;
  }
  // Repeat-trial notice: signed-out visitors and signed-in accounts with no app
  // membership yet get the bare signed-out look (no black top bar, Rule #12).
  function repeatTrialBare() {
    if (!signedInNow) return true;
    var m = cachedProfile && cachedProfile.membership;
    return !(m === 'free_client' || m === 'enthusiast' || m === 'trainer' || m === 'master_trainer');
  }
  function syncTrialPage() {
    var on = trialPageOn();
    document.body.classList.toggle('trial-page', on);
    document.body.classList.toggle('trial-signed-out', on && ((!signedInNow && trialPickerShowing()) || (repeatTrialOn && repeatTrialBare())));
    paintTrialBackground(on && !trialPickerShowing());
    syncR5Page();
  }
  function r5Batch2Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    if (page === 'messages') return parts[1] ? 'talk' : 'messages';
    if (page === 'hub' && !parts[1]) return 'hub';
    return '';
  }
  function r5Batch4Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    if (page === 'send') {
      // Plan gate on #/send is not the Send workout view.
      // route() drops wp-plan before the previous page is cleared, so a leftover
      // Circuits / Speed Skills #level-note must not hide the real Send view.
      if (document.body.classList.contains('wp-plan')) return '';
      if (cachedProfile && !levelCan(cachedProfile, 'send')) return '';
      return 'send';
    }
    if (page === 'drills' && parts[1] === 'send') {
      if (document.body.classList.contains('wp-plan')) return '';
      if (cachedProfile && !circuitsAllowed(cachedProfile)) return '';
      return 'send';
    }
    if (page === 'hub' && parts[1] === 'requests') return 'requests';
    if (page === 'hub' && parts[1] === 'find' && parts[2]) return 'find-request';
    return '';
  }
  function r5Batch5Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    // Trial settings keep the trial-page background. Paid and free tiers use r5.
    if (trialPageOn()) return '';
    // Until the profile is known, a trial settings visit cannot be told apart
    // from a paid or free one, so hold r5 until the profile read finishes.
    if (accountSettingsPage()) return cachedProfile ? 'settings' : '';
    if (page === 'subscriptions') return 'subs';
    if (page === 'circuits' && !parts[1]) {
      // Plan gate on #/circuits is not the Circuits list.
      // route() drops wp-plan before the previous page is cleared, so a leftover
      // #level-note must not hide the real list, and a gated tier must not leak r5.
      if (document.body.classList.contains('wp-plan')) return '';
      // Hold r5 while the profile is unknown so a gated tier never flashes it.
      if (!cachedProfile || !circuitsAllowed(cachedProfile)) return '';
      return 'circuits';
    }
    return '';
  }
  function r5Batch7Kind() {
    var page = hashPage();
    var playing = document.body.classList.contains('playing');
    if (playing) return '';
    if (accessWaitOn && document.getElementById('access-wait')) return 'wait';
    if (page === 'reset') return 'reset';
    var sheet = document.getElementById('profile-sheet');
    if (page === 'account' && sheet && sheet.getAttribute('data-required') === '1') return 'namegate';
    return '';
  }
  function r5Batch6Kind() {
    var page = hashPage();
    // Signed-out auth screens hide the app bar (wb-bare). Reset, waiting for
    // access, and the name-required sheet stay on the live field for Batch 7.
    if (page === 'signin' || page === 'join' || page === 'forgot') return 'auth';
    return '';
  }
  function r5Batch8Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    if (accountClientId()) return 'client';
    if (page === 'admin') return 'admin';
    if (page === 'received' && parts[1]) return 'details';
    if (page === 'w' && parts[1] && parts[2] === 'edit') return 'builder';
    if (page === 'w' && parts[1] && parts[2] !== 'ex' && parts[2] !== 'edit') return 'details';
    if (page === 'drills' && (parts[2] === 'view' || parts[2] === 'run' || parts[3] === 'view' || parts[3] === 'run' || parts[4] === 'view')) return 'drills';
    return '';
  }
  function r5Batch9Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    var nameGate = !!(document.getElementById('profile-sheet') && document.getElementById('profile-sheet').getAttribute('data-required') === '1');
    if (ownAccountPage() && !nameGate) return 'account';
    if (page === 'workouts') return 'workouts';
    if (page === 'w' && parts[1] && parts[2] === 'edit') return 'builder';
    return '';
  }
  function r5Batch10Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (bare) return '';
    // Only the mounted player or preview. A missing, empty, or unplayable
    // #/play route falls through to the workouts list without changing the hash.
    if ((page === 'play' || page === 'view') && document.body.classList.contains('playing') && document.querySelector('main#app .pl, main#app .pl-done, main#app #play-empty')) return 'play';
    var playing = document.body.classList.contains('playing');
    if (playing) return '';
    if (page === 'w' && parts[1] && parts[2] === 'ex' && !!document.querySelector('main#app .ex-form')) return 'exercise';
    if (page === 'drills' && (parts[1] === 'new' || parts[2] === 'setup') && !!document.querySelector('#drill-setup.ex-form')) return 'drill';
    return '';
  }
  function r5Batch11Kind() {
    var page = hashPage();
    var parts = hashBody().split('/');
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return '';
    if (page === 'programs' || page === 'preview') {
      if (document.body.classList.contains('pv-on') || document.getElementById('pv-root')) return 'calendar';
      return '';
    }
    if (page !== 'circuits') return '';
    if (document.body.classList.contains('wp-plan') || document.getElementById('level-note')) return '';
    var guest = parts[1] === 'guest' && parts[2] === 'view';
    if (!guest) {
      if (!cachedProfile || !circuitsAllowed(cachedProfile)) return '';
    }
    if (parts[1] === 'new' || (parts[1] && parts[1] !== 'guest' && !parts[2])) {
      if (document.body.classList.contains('circuit-edit') || document.querySelector('main#app .circuit-setup')) return 'setup';
      return '';
    }
    if (parts[1] && (parts[2] === 'run' || parts[2] === 'view')) {
      if (document.body.classList.contains('circuit-run') && document.getElementById('circuit-live')) return 'live';
      return '';
    }
    return '';
  }
  function r5PageOn() {
    var page = hashPage();
    if (page === 'tracking' || page === 'history') return true;
    if (trialPickerShowing()) return true;
    if (r5Batch2Kind() || r5Batch4Kind() || r5Batch6Kind()) return true;
    if (r5Batch5Kind() || r5Batch7Kind() || r5Batch8Kind() || r5Batch9Kind()) return true;
    if (r5Batch10Kind()) return true;
    if (r5Batch11Kind()) return true;
    if (page !== 'hub') return false;
    var playing = document.body.classList.contains('playing');
    var bare = document.documentElement.classList.contains('wb-bare') || accessWaitOn;
    if (playing || bare) return false;
    var bits = hashBody().split('/');
    var id = bits[1] || '';
    // Hub post, New/Edit post, and Find a trainer. Requests and Request to message are Batch 4.
    if (!id || id === 'requests') return false;
    if (id === 'find' && bits[2]) return false;
    return true;
  }
  var r5Watch = null;
  var r5PaintQueued = false;
  function r5TileHeight() {
    var w = document.documentElement.clientWidth || window.innerWidth || 390;
    if (window.matchMedia && window.matchMedia('(min-width: 900px)').matches) {
      return Math.max(window.innerHeight || 800, 720);
    }
    return 1280 * (w * 1.35) / 720;
  }
  function stopR5Watch() {
    if (!r5Watch) return;
    r5Watch.disconnect();
    r5Watch = null;
  }
  function queueR5Paint() {
    if (r5PaintQueued) return;
    r5PaintQueued = true;
    requestAnimationFrame(function () {
      r5PaintQueued = false;
      if (r5PageOn()) paintR5Background(true);
    });
  }
  function startR5Watch() {
    if (typeof ResizeObserver !== 'function') return;
    if (!r5Watch) {
      r5Watch = new ResizeObserver(function () { queueR5Paint(); });
      if (app) r5Watch.observe(app);
    }
    var sheet = document.getElementById('profile-sheet');
    if (sheet) {
      r5Watch.observe(sheet);
      var card = sheet.querySelector('.pv-sheet-card');
      if (card) r5Watch.observe(card);
    }
  }
  function paintR5Background(on) {
    var host = document.getElementById('r5-bg');
    if (!on) {
      stopR5Watch();
      document.body.classList.remove('r5-page');
      document.documentElement.classList.remove('r5-tiled');
      document.documentElement.style.removeProperty('--r5-h');
      document.documentElement.style.removeProperty('--r5-o');
      if (host && host.parentNode) host.parentNode.removeChild(host);
      return;
    }
    document.body.classList.add('r5-page');
    if (!host) {
      host = document.createElement('div');
      host.id = 'r5-bg';
      host.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(host, document.body.firstChild);
    }
    var H = r5TileHeight();
    var O = 160;
    document.documentElement.style.setProperty('--r5-h', H + 'px');
    document.documentElement.style.setProperty('--r5-o', O + 'px');
    var prevDisplay = host.style.display;
    host.style.display = 'none';
    var pageH = Math.max(
      document.body.scrollHeight || 0,
      document.documentElement.scrollHeight || 0,
      document.documentElement.clientHeight || 0,
      window.innerHeight || 0
    );
    var gateSheet = document.querySelector('#profile-sheet[data-required="1"]');
    if (gateSheet) {
      var gateCard = gateSheet.querySelector('.pv-sheet-card');
      var gateTop = gateSheet.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0);
      pageH = Math.max(pageH, gateTop + (gateCard ? gateCard.scrollHeight : gateSheet.scrollHeight || 0));
    }
    host.style.display = prevDisplay;
    var step = Math.max(1, H - O);
    var need = 0;
    while (need * step < pageH) need += 1;
    if (need < 1) need = 1;
    var stamp = Math.round(H) + 'x' + need;
    if (host.getAttribute('data-r5') !== stamp) {
      host.innerHTML = '';
      for (var k = 0; k < need; k++) {
        var tile = document.createElement('div');
        tile.className = 'r5-tile' + (k % 2 ? ' flip' : '') + (k > 0 ? ' fade' : '');
        tile.style.top = (k * step) + 'px';
        tile.style.height = H + 'px';
        host.appendChild(tile);
      }
      host.setAttribute('data-r5', stamp);
    }
    document.documentElement.classList.add('r5-tiled');
    startR5Watch();
  }
  function syncR5Page() {
    var kind = r5Batch2Kind();
    var batch4 = r5Batch4Kind();
    var batch5 = r5Batch5Kind();
    document.body.classList.toggle('r5-messages', kind === 'messages');
    document.body.classList.toggle('r5-talk', kind === 'talk');
    document.body.classList.toggle('r5-hub', kind === 'hub');
    document.body.classList.toggle('r5-find-request', batch4 === 'find-request');
    document.body.classList.toggle('r5-requests', batch4 === 'requests');
    document.body.classList.toggle('r5-send', batch4 === 'send');
    document.body.classList.toggle('r5-settings', batch5 === 'settings');
    document.body.classList.toggle('r5-subs', batch5 === 'subs');
    document.body.classList.toggle('r5-circuits', batch5 === 'circuits');
    var batch7 = r5Batch7Kind();
    document.body.classList.toggle('r5-reset', batch7 === 'reset');
    document.body.classList.toggle('r5-wait', batch7 === 'wait');
    document.body.classList.toggle('r5-namegate', batch7 === 'namegate');
    document.body.classList.toggle('r5-auth', r5Batch6Kind() === 'auth');
    var batch8 = r5Batch8Kind();
    document.body.classList.toggle('r5-client', batch8 === 'client');
    document.body.classList.toggle('r5-admin', batch8 === 'admin');
    document.body.classList.toggle('r5-details', batch8 === 'details');
    document.body.classList.toggle('r5-builder', batch8 === 'builder' || r5Batch9Kind() === 'builder');
    document.body.classList.toggle('r5-drills', batch8 === 'drills');
    var batch9 = r5Batch9Kind();
    document.body.classList.toggle('r5-account', batch9 === 'account');
    document.body.classList.toggle('r5-workouts', batch9 === 'workouts');
    var batch10 = r5Batch10Kind();
    document.body.classList.toggle('r5-exercise', batch10 === 'exercise');
    document.body.classList.toggle('r5-drillsetup', batch10 === 'drill');
    document.body.classList.toggle('r5-play', batch10 === 'play');
    var batch11 = r5Batch11Kind();
    document.body.classList.toggle('r5-calendar', batch11 === 'calendar');
    document.body.classList.toggle('r5-circuitsetup', batch11 === 'setup');
    document.body.classList.toggle('r5-circuitlive', batch11 === 'live');
    paintR5Background(r5PageOn());
  }
  function paintTrialBackground(on) {
    var host = document.getElementById('trial-bg');
    if (!on) {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      return;
    }
    if (!host) {
      host = document.createElement('div');
      host.id = 'trial-bg';
      host.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(host, document.body.firstChild);
    }
    var tile = 776;
    // Measure without the background layer itself, so it can shrink after a tall page.
    var prevHeight = host.style.height;
    host.style.height = '0px';
    var height = Math.max(document.documentElement.scrollHeight || 0, document.body.scrollHeight || 0, window.innerHeight || 0, 844);
    host.style.height = prevHeight;
    host.style.height = height + 'px';
    var need = Math.max(1, Math.ceil(height / tile));
    if (host.childElementCount !== need) {
      host.innerHTML = '';
      for (var i = 0; i < need; i++) {
        var copy = document.createElement('div');
        var flip = i % 2 === 1;
        copy.className = 'trial-bg-copy' + (flip ? ' is-flip' : '') + (i > 0 ? ' is-fade' : '');
        copy.style.top = (i * tile) + 'px';
        host.appendChild(copy);
      }
    }
  }
  function signedInCircuitId() {
    if (!window.WBAuth || !WBAuth.session) return Promise.resolve('');
    return Promise.resolve().then(function () { return WBAuth.session(); }).then(function (session) {
      return session && session.user && session.user.id || '';
    }, function () { return ''; });
  }
  var SIGN_OUT_SAVE = "Couldn't save your data. Connect to the internet and try again.";
  var signOutBusy = false;
  function clearAuthTokens() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('-auth-token') !== -1) keys.push(key);
      }
      keys.forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) {}
  }
  function reloadSignedOut() {
    var path = location.pathname || '/';
    if (path === '//' || path === '') path = '/';
    try { location.replace(path + '?wbout=1#/signin'); }
    catch (e) {
      signingOut = false;
      signOutBusy = false;
    }
  }
  function wipeDeviceData() {
    data = M.emptyData();
    clearNavBadges();
    cachedProfile = null;
    clearClientInfo();
    copyStamp = {};
    copySaveGen = {};
    copyFlight = {};
    copyPending = {};
    copyBaselineReady = false;
    removedCopies = [];
    shareUser = '';
    resetShareLookup();
    pushPending = false;
    sharePushNeedsResume = false;
    stopPushRetry();
    resetLibraryMemory();
    librarySwitched = false;
    profileGateOn = false;
    closeProfileSheet(true);
    if (window.WBSharing) shareState = WBSharing.initialState();
    if (window.WBPlayer && WBPlayer.unmount) WBPlayer.unmount();
    if (window.WBCircuits && WBCircuits.stop) WBCircuits.stop();
    if (window.WBDrills && WBDrills.stop) WBDrills.stop();
    if (window.WBDrillRun && WBDrillRun.stop) WBDrillRun.stop();
    if (window.WBCircuitSession && WBCircuitSession.stop) WBCircuitSession.stop();
    if (window.WBPreview && WBPreview.unmount) WBPreview.unmount();
    syncHeaderSignOut();
    clearAccountSessionFlags();
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('wb.') === 0 && key !== SIGN_OUT_HOLD_KEY) keys.push(key);
      }
      keys.forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) {}
    try {
      sessionStorage.removeItem(TRIAL_FLOW_KEY);
      sessionStorage.removeItem(TRIAL_PICK_KEY);
      sessionStorage.removeItem(PLAN_PICK_KEY);
    } catch (e3) {}
    var jobs = [];
    if (window.WBMedia && WBMedia.clear) jobs.push(Promise.resolve().then(function () { return WBMedia.clear(); }));
    if (window.caches && caches.keys) {
      jobs.push(Promise.resolve().then(function () { return caches.keys(); }).then(function (names) {
        return Promise.all((names || []).filter(function (name) { return String(name).indexOf('wb') === 0; }).map(function (name) { return caches.delete(name); }));
      }));
    }
    return Promise.all(jobs);
  }
  function finishSignOut() {
    // Leave immediately. Unsent edits are already tagged for this account.
    // Do not wait on a sync or an upload. Drop a saved invite before the
    // reload, because sessionStorage would otherwise survive it.
    signingOut = true;
    signedInNow = false;
    signOutBusy = true;
    clearAccountSessionFlags();
    rememberCode('');
    holdUnsentForSignOut();
    libraryAgain = false;
    libraryFlight = null;
    stopPushRetry();
    stopShareRetry();
    try {
      if (window.WBAuth && WBAuth.signOut) {
        Promise.resolve().then(function () { return WBAuth.signOut(); }).then(function () {}, function () {});
      }
    } catch (e) {}
    clearAuthTokens();
    return wipeDeviceData().then(function () {
      reloadSignedOut();
    }, function () {
      reloadSignedOut();
    });
  }
  function closeImageSignOutModal() {
    var el = document.getElementById('img-signout');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function imageSignOutCopy(count, mode) {
    var many = count > 1;
    if (mode === 'flush') {
      return {
        heading: many ? 'Finishing image uploads\u2026' : 'Finishing image upload\u2026',
        body: many
          ? 'Saving your custom exercise images to your account before signing out.'
          : 'Saving your custom exercise image to your account before signing out.'
      };
    }
    return {
      heading: many ? 'Can\u2019t upload images while offline' : 'Can\u2019t upload image while offline',
      body: many
        ? (count + ' custom exercise images haven\u2019t synced yet. If you sign out now, they will be removed from this device without being saved to your account.')
        : '1 custom exercise image hasn\u2019t synced yet. If you sign out now, it will be removed from this device without being saved to your account.'
    };
  }
  function showImageSignOutModal(mode, count) {
    closeImageSignOutModal();
    var copy = imageSignOutCopy(count, mode);
    var wrap = document.createElement('div');
    wrap.id = 'img-signout';
    wrap.className = 'img-signout';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    var card = document.createElement('div');
    card.className = 'card';
    if (mode === 'flush' && window.WBSpinner) {
      card.innerHTML = WBSpinner.html({ label: 'Finishing image upload' });
    }
    var h = document.createElement('h2');
    h.textContent = copy.heading;
    var p = document.createElement('p');
    p.textContent = copy.body;
    card.appendChild(h);
    card.appendChild(p);
    if (mode === 'offline') {
      var row = document.createElement('div');
      row.className = 'row';
      var cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'cancel';
      cancel.textContent = 'Cancel';
      cancel.onclick = function () {
        closeImageSignOutModal();
        signOutBusy = false;
      };
      var anyway = document.createElement('button');
      anyway.type = 'button';
      anyway.className = 'anyway';
      anyway.textContent = 'Sign out anyway';
      anyway.onclick = function () {
        closeImageSignOutModal();
        finishSignOut();
      };
      row.appendChild(cancel);
      row.appendChild(anyway);
      card.appendChild(row);
    }
    wrap.appendChild(card);
    document.body.appendChild(wrap);
  }
  function signOutFromAccount() {
    if (signOutBusy || signingOut) return;
    if (document.getElementById('img-signout')) return;
    var n = pendingImageCount();
    if (!n) { finishSignOut(); return; }
    signOutBusy = true;
    showImageSignOutModal('flush', n);
    flushPendingUploads(12000).then(function (ok) {
      if (ok && pendingImageCount() === 0) {
        closeImageSignOutModal();
        signOutBusy = false;
        finishSignOut();
        return;
      }
      signOutBusy = false;
      showImageSignOutModal('offline', pendingImageCount() || n);
    });
  }
  var accountSignOut = document.getElementById('account-signout');
  if (accountSignOut) accountSignOut.onclick = function (e) {
    e.preventDefault();
    signOutFromAccount();
  };
  function closeAccountMenu() {
    var menu = document.getElementById('account-menu');
    var btn = document.getElementById('account-me');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function openAccountMenu() {
    var menu = document.getElementById('account-menu');
    var btn = document.getElementById('account-me');
    if (!menu || !btn || btn.hidden) return;
    if (document.documentElement.classList.contains('name-locked')) return;
    if (document.getElementById('profile-sheet')) return;
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  }
  function toggleAccountMenu() {
    var menu = document.getElementById('account-menu');
    if (menu && !menu.hidden) closeAccountMenu();
    else openAccountMenu();
  }
  function chooseAccountMenu(action) {
    closeAccountMenu();
    if (action === 'account') return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
    if (action === 'settings') return go('#/account/settings');
    if (action === 'upgrade') return go('#/subscriptions');
    if (action === 'signout') return signOutFromAccount();
  }
  var accountMe = document.getElementById('account-me');
  if (accountMe) accountMe.onclick = function (e) {
    if (e && e.preventDefault) e.preventDefault();
    if (profileSheetRequired || document.documentElement.classList.contains('name-locked')) return;
    toggleAccountMenu();
  };
  var accountMenu = document.getElementById('account-menu');
  if (accountMenu) accountMenu.addEventListener('click', function (e) {
    var item = e.target && e.target.closest ? e.target.closest('[data-menu]') : null;
    if (!item) return;
    chooseAccountMenu(item.getAttribute('data-menu'));
  });
  document.addEventListener('click', function (e) {
    var menu = document.getElementById('account-menu');
    if (!menu || menu.hidden) return;
    var btn = document.getElementById('account-me');
    if (btn && (e.target === btn || (btn.contains && btn.contains(e.target)))) return;
    if (menu.contains && menu.contains(e.target)) return;
    closeAccountMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (!e || e.key !== 'Escape') return;
    var menu = document.getElementById('account-menu');
    if (!menu || menu.hidden) return;
    closeAccountMenu();
    if (e.preventDefault) e.preventDefault();
  });
  function cachedFace(path) {
    path = String(path || '');
    if (!path || !window.WBAuth || !WBAuth.avatarUrlSync) return '';
    return WBAuth.avatarUrlSync(path) || '';
  }
  function faceButton(id, name, path, extra, tag) {
    tag = tag || 'button';
    var attrs = (tag === 'button' ? ' type="button"' : '') + ' id="' + esc(id) + '"' + (extra || '');
    if (window.WBProfile && WBProfile.avatarMarkup) {
      return WBProfile.avatarMarkup({
        name: name,
        path: path,
        initials: initialsOf(name),
        className: 'avatar av-lg',
        attrs: attrs,
        tag: tag
      });
    }
    return '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="avatar av-lg" id="' + esc(id) + '"' + (extra || '') + '>' + esc(initialsOf(name)) + '</' + tag + '>';
  }
  function trainerFaceHtml(name, path) {
    return faceButton('trainer-avatar', name, path, ' tabindex="-1" aria-hidden="true"');
  }
  function accountFaceHtml(name, path) {
    return faceButton('profile-open', name, path, ' aria-label="Profile"');
  }
  function paintFace(el, path, direct) {
    if (!el) return;
    if (direct) {
      var have = el.querySelector('img');
      if (have && have.getAttribute('src') === direct) return;
      el.innerHTML = '<img alt="" src="' + esc(direct) + '">';
      return;
    }
    if (window.WBProfile && WBProfile.fillAvatars) WBProfile.fillAvatars(el.parentNode || el);
  }
  function paintAccountAvatar(profile) {
    var el = document.getElementById('profile-open');
    if (!el) return;
    var direct = profile && (profile.avatarUrl || cachedFace(profile.avatar_path));
    paintFace(el, profile && profile.avatar_path, direct);
  }
  function paintTrainerAvatar(conn) {
    var el = document.getElementById('trainer-avatar');
    if (!el || !conn) return;
    paintFace(el, conn.avatarPath || conn.avatar_path, cachedFace(conn.avatarPath || conn.avatar_path));
  }
  function onProfileKey(e) {
    if (e.key !== 'Escape' || profileSheetRequired) return;
    var sheet = document.getElementById('profile-sheet');
    if (!sheet || sheet.classList.contains('is-saving')) return;
    closeProfileSheet(true);
  }
  var profileBarTitle = '';
  var profileBarBackHidden = true;
  var profileOpenGen = 0;
  function closeProfileSheet(force) {
    var el = document.getElementById('profile-sheet');
    if (!el) return;
    if (!force && el.getAttribute('data-required') === '1') return;
    profileOpenGen++;
    if (titleEl && titleEl.textContent === 'Profile' && profileBarTitle) titleEl.textContent = profileBarTitle;
    if (backBtn) backBtn.hidden = profileBarBackHidden;
    syncTitleButton();
    if (window.WBPlaces && WBPlaces.destroyProfilePin) WBPlaces.destroyProfilePin();
    el.remove();
    profileSheetRequired = false;
    profilePhotoBlob = null;
    syncChrome();
    if (profileObjectUrl) {
      try { URL.revokeObjectURL(profileObjectUrl); } catch (err) {}
      profileObjectUrl = '';
    }
  }
  function showProfileGate(profile) {
    profileGateOn = true;
    if (titleEl) titleEl.textContent = 'Profile';
    if (backBtn) backBtn.hidden = true;
    var open = document.getElementById('profile-sheet');
    if (!(open && open.getAttribute('data-required') === '1')) openProfileSheet(profile, { required: true });
    syncChrome();
    syncTitleButton();
  }
  function setProfileMapFrame(open) {
    var body = document.getElementById('pin-map-body');
    var btn = document.getElementById('pin-map-toggle');
    if (!body || !btn) return;
    var wasOpen = btn.getAttribute('aria-expanded') === 'true';
    body.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !wasOpen && window.WBPlaces && WBPlaces.invalidateProfilePin) WBPlaces.invalidateProfilePin();
  }
  function collapseProfileMapFrame() {
    var openSheet = document.getElementById('profile-sheet');
    if (openSheet) openSheet.setAttribute('data-map-touched', '1');
    setProfileMapFrame(false);
  }
  function openProfileSheet(profile, opts) {
    opts = opts || {};
    if (!window.WBProfile) return;
    if (!scriptDone['places.js'] && !opts._mapSkipped) {
      var ticket = profileOpenGen;
      loadStyles(PLACE_CSS).then(function () { return loadFiles(PLACE_FILES); }).then(function () {
        if (ticket !== profileOpenGen) return;
        openProfileSheet(profile, opts);
      }, function () {
        if (ticket !== profileOpenGen) return;
        var next = {};
        Object.keys(opts).forEach(function (k) { next[k] = opts[k]; });
        next._mapSkipped = true;
        openProfileSheet(profile, next);
      });
      return;
    }
    var hadSheet = !!document.getElementById('profile-sheet');
    profile = profile || cachedProfile || {};
    profileSheetRequired = !!opts.required;
    if (profileSheetRequired) profileGateOn = true;
    if (backBtn && !hadSheet) profileBarBackHidden = profileSheetRequired ? true : !!backBtn.hidden;
    if (titleEl && titleEl.textContent !== 'Profile') profileBarTitle = titleEl.textContent;
    if (titleEl) titleEl.textContent = 'Profile';
    if (backBtn) backBtn.hidden = !!profileSheetRequired;
    syncTitleButton();
    profilePhotoBlob = null;
    if (profileObjectUrl) {
      try { URL.revokeObjectURL(profileObjectUrl); } catch (err) {}
      profileObjectUrl = '';
    }
    if (window.WBPlaces && WBPlaces.destroyProfilePin) WBPlaces.destroyProfilePin();
    var existing = document.getElementById('profile-sheet');
    if (existing) existing.remove();
    var master = profile.membership === 'master_trainer';
    var nameVerified = window.WBProfile && WBProfile.isVerified(profile.verified_until, WBProfile.todayISO());
    document.body.insertAdjacentHTML('beforeend', WBProfile.sheetHtml({
      required: !!opts.required,
      unavailable: profile.profileReady !== true,
      master: master,
      verified: nameVerified,
      verified_until: profile.verified_until || '',
      display_name: profile.display_name || '',
      membership: profile.membership || '',
      intended_plan: profile.intended_plan || profile.intendedPlan || '',
      online_only: !!profile.online_only,
      bio: profile.bio || '',
      photoUrl: profile.avatarUrl || cachedFace(profile.avatar_path) || '',
      canList: !!WBProfile.canListInSearch(profile),
      listed: !!profile.listed,
      service_type: profile.service_type || ''
    }));
    if (!profileKeyBound) {
      profileKeyBound = true;
      document.addEventListener('keydown', onProfileKey);
    }
    var nameEl = document.getElementById('profile-name');
    var bioEl = document.getElementById('profile-bio');
    var countEl = document.getElementById('profile-count');
    var errEl = document.getElementById('profile-error');
    var fileEl = document.getElementById('profile-file');
    var sheet = document.getElementById('profile-sheet');
    function showErr(msg) {
      if (!errEl) return;
      if (!msg) { errEl.hidden = true; errEl.textContent = ''; return; }
      errEl.hidden = false;
      errEl.textContent = msg;
    }
    function mark(empty) {
      [['profile-name', 'name'], ['profile-service', 'service']].forEach(function (pair) {
        var field = document.getElementById(pair[0]);
        if (!field) return;
        if (empty && empty[pair[1]]) {
          field.classList.add('is-empty');
          field.setAttribute('aria-invalid', 'true');
        } else {
          field.classList.remove('is-empty');
          field.removeAttribute('aria-invalid');
        }
      });
    }
    function readFields() {
      var listedEl = document.getElementById('profile-listed');
      var serviceEl = document.getElementById('profile-service');
      return WBProfile.validate({
        display_name: nameEl ? nameEl.value : '',
        bio: bioEl ? bioEl.value : '',
        membership: profile.membership,
        intended_plan: profile.intended_plan,
        listed: !!(listedEl && listedEl.getAttribute('aria-checked') === 'true'),
        service_type: serviceEl ? serviceEl.value : ''
      });
    }
    function syncListingSections() {
      var listedEl = document.getElementById('profile-listed');
      var serviceEl = document.getElementById('profile-service');
      var serviceBlock = document.getElementById('profile-service-block');
      var pin = document.getElementById('profile-pin');
      var listed = !!(listedEl && listedEl.getAttribute('aria-checked') === 'true');
      var service = serviceEl ? serviceEl.value : '';
      var needPin = !!(window.WBProfile && WBProfile.pinRequired({
        membership: profile.membership,
        intended_plan: profile.intended_plan,
        listed: listed,
        service_type: service
      }));
      var hint = document.getElementById('pin-near-hint');
      if (hint) hint.hidden = needPin;
      syncPinRequiredMark();
      if (!needPin) markPinField(false);
      if (serviceBlock) serviceBlock.hidden = !listed;
      if (!pin) return;
      if (pin.getAttribute('data-pin-kind') === 'client') {
        pin.hidden = false;
        return;
      }
      var showPlace = listed && service !== 'online';
      var wasHidden = !!pin.hidden;
      pin.hidden = !showPlace;
      if (showPlace && wasHidden && window.WBPlaces && WBPlaces.invalidateProfilePin) {
        var mapToggle = document.getElementById('pin-map-toggle');
        if (!mapToggle || mapToggle.getAttribute('aria-expanded') === 'true') WBPlaces.invalidateProfilePin();
      }
    }
    var REQUIRED_MSG = window.WBProfile && WBProfile.REQUIRED_FIELDS ? WBProfile.REQUIRED_FIELDS : 'Please fill in all required fields.';
    function pinRequiredNow() {
      var listedEl = document.getElementById('profile-listed');
      var serviceNow = document.getElementById('profile-service');
      return !!(window.WBProfile && WBProfile.pinRequired({
        membership: profile.membership,
        intended_plan: profile.intended_plan,
        listed: !!(listedEl && listedEl.getAttribute('aria-checked') === 'true'),
        service_type: serviceNow ? serviceNow.value : ''
      }));
    }
    function savedPinNow() {
      var pin = document.getElementById('profile-pin');
      if (window.WBPlaces && WBPlaces.hasSavedProfilePin && WBPlaces.hasSavedProfilePin()) return true;
      return !!(pin && pin.getAttribute('data-pin-saved') === '1');
    }
    function syncPinRequiredMark() {
      var mark = document.getElementById('pin-required');
      if (!mark) return;
      mark.hidden = !(pinRequiredNow() && !savedPinNow());
    }
    function frameShouldOpen() {
      if (savedPinNow()) return false;
      if (!window.WBProfile || !WBProfile.canListInSearch(profile)) return true;
      if (!profile.listed) return false;
      var service = WBProfile.chosenService ? WBProfile.chosenService(profile) : '';
      if (service === 'online') return false;
      return true;
    }
    function onPinState() {
      syncPinRequiredMark();
      if (!sheet || sheet.getAttribute('data-map-touched') === '1') return;
      if (!window.WBPlaces || !WBPlaces.profilePinReady || !WBPlaces.profilePinReady()) return;
      if (sheet.getAttribute('data-map-settled') === '1') return;
      sheet.setAttribute('data-map-settled', '1');
      setProfileMapFrame(frameShouldOpen());
    }
    function pinSatisfied() {
      if (!pinRequiredNow()) return true;
      var place = document.getElementById('pin-place');
      if (place && String(place.value || '').replace(/^\s+|\s+$/g, '')) return true;
      if (window.WBPlaces && WBPlaces.hasSavedProfilePin && WBPlaces.hasSavedProfilePin()) return true;
      if (window.WBPlaces && WBPlaces.profilePinUnconfirmed && WBPlaces.profilePinUnconfirmed()) return true;
      return false;
    }
    function markPinField(empty) {
      var place = document.getElementById('pin-place');
      if (!place) return;
      if (empty) {
        place.classList.add('is-empty');
        place.setAttribute('aria-invalid', 'true');
      } else {
        place.classList.remove('is-empty');
        place.removeAttribute('aria-invalid');
      }
    }
    function syncRequiredMessage() {
      var result = readFields();
      var nameBad = !!result.empty.name;
      var pinBad = !pinSatisfied();
      if (!nameBad && nameEl) {
        nameEl.classList.remove('is-empty');
        nameEl.removeAttribute('aria-invalid');
      }
      if (!pinBad) markPinField(false);
      var err = document.getElementById('profile-error');
      if (!err || err.hidden) return;
      if (nameBad || pinBad) {
        err.hidden = false;
        err.textContent = REQUIRED_MSG;
        return;
      }
      if (result.empty.service) {
        err.hidden = false;
        err.textContent = WBProfile.SERVICE_CHOICE;
        return;
      }
      showErr('');
    }
    function watch(el, key) {
      if (!el) return;
      el.addEventListener('input', function () {
        if (!readFields().empty[key]) {
          el.classList.remove('is-empty');
          el.removeAttribute('aria-invalid');
        }
        syncRequiredMessage();
      });
    }
    watch(nameEl, 'name');
    var placeEl = document.getElementById('pin-place');
    if (placeEl) placeEl.addEventListener('wb-pin-filled', syncRequiredMessage);
    if (bioEl && countEl) bioEl.addEventListener('input', function () {
      countEl.textContent = bioEl.value.length + '/' + WBProfile.BIO_MAX;
    });
    var serviceEl = document.getElementById('profile-service');
    if (serviceEl) serviceEl.addEventListener('change', function () {
      syncListingSections();
      mark(readFields().empty);
      syncRequiredMessage();
    });
    if (fileEl) fileEl.addEventListener('change', function () {
      var file = fileEl.files && fileEl.files[0];
      if (!file) return;
      WBProfile.preparePhoto(file).then(function (blob) {
        if (!document.getElementById('profile-sheet')) return;
        profilePhotoBlob = blob;
        if (profileObjectUrl) {
          try { URL.revokeObjectURL(profileObjectUrl); } catch (err) {}
        }
        profileObjectUrl = URL.createObjectURL(blob);
        var photoEl = document.getElementById('profile-photo');
        if (photoEl) photoEl.innerHTML = '<img alt="" src="' + esc(profileObjectUrl) + '">';
        showErr('');
      }, function (err) {
        profilePhotoBlob = null;
        showErr((err && err.message) || 'Choose a photo.');
      });
    });
    if (sheet) sheet.addEventListener('click', function (e) {
      if (sheet.classList.contains('is-saving')) return;
      var frameToggle = e.target && e.target.closest && e.target.closest('#pin-map-toggle');
      if (frameToggle) {
        sheet.setAttribute('data-map-touched', '1');
        setProfileMapFrame(frameToggle.getAttribute('aria-expanded') !== 'true');
        return;
      }
      var toggle = e.target && e.target.closest && e.target.closest('#profile-listed');
      if (toggle) {
        var on = toggle.getAttribute('aria-checked') !== 'true';
        toggle.setAttribute('aria-checked', on ? 'true' : 'false');
        toggle.classList.toggle('on', on);
        syncListingSections();
        mark(readFields().empty);
        syncRequiredMessage();
        return;
      }
      if (e.target && e.target.id === 'profile-sheet' && !profileSheetRequired) closeProfileSheet(true);
      if (e.target && e.target.closest && e.target.closest('#profile-save')) saveProfileFromSheet(profile, readFields, mark, showErr);
      if (e.target && e.target.closest && e.target.closest('#verify-open')) openVerifyForm();
      if (e.target && e.target.closest && e.target.closest('#verify-submit')) submitVerification(profile);
    });
    if (master && !nameVerified) loadVerification(profile);
    if (window.WBProfile && WBProfile.paintAvatar) {
      WBProfile.paintAvatar(document.getElementById('profile-photo'), {
        name: profile.display_name || '',
        path: profile.avatar_path || ''
      });
    }
    if (nameEl && opts.required && !String(nameEl.value || '').replace(/^\s+|\s+$/g, '')) {
      nameEl.classList.add('is-empty');
      nameEl.setAttribute('aria-invalid', 'true');
    }
    if (nameEl && opts.required) {
      try { nameEl.focus(); } catch (err) {}
    }
    if (document.getElementById('profile-pin') && window.WBPlaces && WBPlaces.bindProfilePin) WBPlaces.bindProfilePin();
    syncListingSections();
    var pinSection = document.getElementById('profile-pin');
    if (pinSection) {
      pinSection.addEventListener('wb-pin-state', onPinState);
      if (window.WBPlaces && WBPlaces.profilePinReady && WBPlaces.profilePinReady()) onPinState();
    }
    var mapToggle = document.getElementById('pin-map-toggle');
    if (mapToggle && mapToggle.getAttribute('aria-expanded') === 'true' && window.WBPlaces && WBPlaces.invalidateProfilePin) {
      WBPlaces.invalidateProfilePin();
    }
    syncChrome();
  }
  function paintVerification(profile, extra) {
    var slot = document.getElementById('verify-slot');
    if (!slot || !window.WBProfile) return;
    var view = WBProfile.verificationView({
      membership: profile.membership,
      verifiedUntil: profile.verified_until,
      requests: profile.verificationRequests || [],
      today: WBProfile.todayISO()
    });
    if (extra && extra.unavailable) view = { show: true, verified: false, mode: 'open', note: view.note, link: false, unavailable: extra.unavailable };
    slot.innerHTML = WBProfile.verifyAreaHtml(view);
  }
  function openVerifyForm() {
    var form = document.getElementById('verify-form');
    var link = document.getElementById('verify-open');
    if (link) link.hidden = true;
    if (!form) return;
    form.hidden = false;
    var first = document.getElementById('verify-body');
    if (first) { try { first.focus(); } catch (err) {} }
  }
  function markVerify(empty) {
    [['verify-body', 'body'], ['verify-number', 'number'], ['verify-expires', 'expires']].forEach(function (pair) {
      var field = document.getElementById(pair[0]);
      if (!field) return;
      if (empty && empty[pair[1]]) {
        field.classList.add('is-empty');
        field.setAttribute('aria-invalid', 'true');
      } else {
        field.classList.remove('is-empty');
        field.removeAttribute('aria-invalid');
      }
    });
  }
  function showVerifyErr(msg) {
    var errEl = document.getElementById('verify-error');
    if (!errEl) return;
    if (!msg) { errEl.hidden = true; errEl.textContent = ''; return; }
    errEl.hidden = false;
    errEl.textContent = msg;
  }
  function loadVerification(profile) {
    if (!WBAuth.myVerifications) {
      paintVerification(profile, { unavailable: 'Verification is not available yet. Apply the verification SQL in the Supabase SQL editor.' });
      return;
    }
    var token = routeToken;
    WBAuth.myVerifications().then(function (rows) {
      if (token !== routeToken || !document.getElementById('verify-slot')) return;
      profile.verificationRequests = Array.isArray(rows) ? rows : [];
      if (cachedProfile && cachedProfile.id === profile.id) cachedProfile.verificationRequests = profile.verificationRequests;
      paintVerification(profile);
    }, function (err) {
      if (token !== routeToken || !document.getElementById('verify-slot')) return;
      var unavailable = err && /not available yet/i.test(err.message || '');
      if (unavailable) {
        paintVerification(profile, { unavailable: err.message });
        return;
      }
      paintVerification(profile);
    });
  }
  function submitVerification(profile) {
    if (!window.WBProfile) return;
    var bodyEl = document.getElementById('verify-body');
    var numberEl = document.getElementById('verify-number');
    var expEl = document.getElementById('verify-expires');
    var result = WBProfile.validateVerification({
      cert_body: bodyEl ? bodyEl.value : '',
      cert_number: numberEl ? numberEl.value : '',
      expires_on: expEl ? expEl.value : ''
    }, WBProfile.todayISO());
    markVerify(result.empty);
    if (!result.ok) {
      showVerifyErr(result.message);
      return;
    }
    if (!WBAuth.submitVerification) {
      showVerifyErr('Verification is not available yet. Apply the verification SQL in the Supabase SQL editor.');
      return;
    }
    var btn = document.getElementById('verify-submit');
    if (btn) btn.disabled = true;
    WBAuth.submitVerification(result.fields).then(function (row) {
      profile.verificationRequests = [row || { status: 'pending' }].concat(profile.verificationRequests || []);
      if (cachedProfile && cachedProfile.id === profile.id) cachedProfile.verificationRequests = profile.verificationRequests;
      paintVerification(profile);
    }, function (err) {
      if (btn) btn.disabled = false;
      showVerifyErr((err && err.message) || 'Could not save verification.');
    });
  }
  function saveProfileFromSheet(profile, readFields, mark, showErr) {
    var REQUIRED_MSG = window.WBProfile && WBProfile.REQUIRED_FIELDS ? WBProfile.REQUIRED_FIELDS : 'Please fill in all required fields.';
    function pinRequiredFor(fields) {
      return !!(window.WBProfile && WBProfile.pinRequired({
        membership: profile.membership,
        intended_plan: profile.intended_plan,
        listed: fields.listed,
        service_type: fields.service_type
      }));
    }
    function pinSatisfiedFor(fields) {
      if (!pinRequiredFor(fields)) return true;
      var place = document.getElementById('pin-place');
      if (place && String(place.value || '').replace(/^\s+|\s+$/g, '')) return true;
      if (window.WBPlaces && WBPlaces.hasSavedProfilePin && WBPlaces.hasSavedProfilePin()) return true;
      if (window.WBPlaces && WBPlaces.profilePinUnconfirmed && WBPlaces.profilePinUnconfirmed()) return true;
      return false;
    }
    function markPin(empty) {
      var place = document.getElementById('pin-place');
      if (!place) return;
      if (empty) {
        place.classList.add('is-empty');
        place.setAttribute('aria-invalid', 'true');
      } else {
        place.classList.remove('is-empty');
        place.removeAttribute('aria-invalid');
      }
    }
    function lockSave(btn) {
      markSaving(true);
      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-busy');
        btn.setAttribute('aria-busy', 'true');
        btn.setAttribute('data-saving', '1');
        if (!btn.querySelector('.face-spin')) btn.insertAdjacentHTML('beforeend', window.WBSpinner.html({ size: 'sm' }));
      }
      return Date.now();
    }
    var btn = document.getElementById('profile-save');
    if (btn && btn.getAttribute('data-saving') === '1') return;
    function commit(started) {
      if (!document.getElementById('profile-sheet')) return;
      var result = readFields();
      var pinBad = !pinSatisfiedFor(result.fields);
      mark(result.empty);
      markPin(pinBad);
      function rejectSave(message, scroll) {
        var finish = function () {
          releaseSave(btn);
          showErr(message);
          if (scroll) {
            var errEl = document.getElementById('profile-error');
            if (errEl && errEl.scrollIntoView) errEl.scrollIntoView({ block: 'nearest' });
          }
        };
        if (started) waitSaveHold(started).then(finish);
        else finish();
      }
      if (result.empty.name || pinBad) {
        rejectSave(REQUIRED_MSG, true);
        return;
      }
      if (!result.ok) {
        rejectSave(result.message || (window.WBProfile ? WBProfile.EMPTY : 'Fill in the highlighted fields.'));
        return;
      }
      if (!profile.profileReady || !WBAuth.saveProfile) {
        rejectSave('Profile details are not available yet. Apply the profile SQL in the Supabase SQL editor.');
        return;
      }
      if (profilePhotoBlob && !WBAuth.uploadAvatar) {
        rejectSave('Photos are not available yet. Apply the profile SQL in the Supabase SQL editor.');
        return;
      }
      if (!started) started = lockSave(btn);
      finishProfileSave(profile, result.fields, btn, showErr, started);
    }
    var listedEl = document.getElementById('profile-listed');
    var serviceEl = document.getElementById('profile-service');
    var waitingOnPin = !!(window.WBProfile && WBProfile.pinRequired({
      membership: profile.membership,
      intended_plan: profile.intended_plan,
      listed: !!(listedEl && listedEl.getAttribute('aria-checked') === 'true'),
      service_type: serviceEl ? serviceEl.value : ''
    })) && window.WBPlaces && WBPlaces.whenProfilePin && WBPlaces.profilePinReady && !WBPlaces.profilePinReady();
    if (waitingOnPin) {
      var startedWait = lockSave(btn);
      WBPlaces.whenProfilePin().then(function () { commit(startedWait); }, function () { commit(startedWait); });
      return;
    }
    commit(null);
  }
  var PIN_MISS = 'Your profile was saved, but the location pin didn\'t save. Please try again.';
  var pendingPinMiss = '';
  function takePinMiss() {
    var text = pendingPinMiss;
    pendingPinMiss = '';
    return text;
  }
  function markSaving(on) {
    var sheet = document.getElementById('profile-sheet');
    if (!sheet) return;
    sheet.classList.toggle('is-saving', !!on);
    var card = sheet.querySelector('.pv-sheet-card');
    if (card) card.inert = !!on;
  }
  function releaseSave(btn) {
    markSaving(false);
    if (!btn) return;
    btn.disabled = false;
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    btn.removeAttribute('data-saving');
    var spin = btn.querySelector('.face-spin');
    if (spin) spin.remove();
  }
  function finishProfileSave(profile, fields, btn, showErr, started) {
    var pinRequired = !!(window.WBProfile && WBProfile.pinRequired({
      membership: profile.membership,
      intended_plan: profile.intended_plan,
      listed: fields.listed,
      service_type: fields.service_type
    }));
    var pinSave = window.WBPlaces && WBPlaces.savePendingProfilePin ? WBPlaces.savePendingProfilePin() : Promise.resolve();
    var pinMissed = false;
    pinSave.then(function () { return null; }, function (err) {
      if (pinRequired) throw err;
      pinMissed = true;
      return null;
    }).then(function () {
      var pending = profilePhotoBlob
        ? WBAuth.uploadAvatar(profilePhotoBlob).then(function (path) { fields.avatar_path = path; })
        : Promise.resolve();
      return pending.then(function () { return WBAuth.saveProfile(fields); });
    }).then(function (saved) {
      collapseProfileMapFrame();
      return waitSaveHold(started).then(function () {
        if (!saved || typeof saved !== 'object') saved = Object.assign({}, fields, { profileReady: true });
        cachedProfile = Object.assign({}, profile, saved);
        var wasRequired = profileSheetRequired;
        profileGateOn = false;
        closeProfileSheet(true);
        syncHeaderSignOut();
        if (pinMissed) pendingPinMiss = PIN_MISS;
        if (wasRequired) return route();
        if (hashPage() === 'account') return renderSimpleAccount();
      });
    }, function (err) {
      return waitSaveHold(started).then(function () {
        releaseSave(btn);
        showErr((err && err.message) || 'Could not save your profile.');
      });
    });
  }
  function waitSaveHold(started) {
    var wait = Math.max(0, 1000 - (Date.now() - (started || Date.now())));
    return new Promise(function (resolve) { setTimeout(resolve, wait); });
  }
  // One path per feature photo, in page order. A missing file keeps the
  // neutral 16:9 frame.
  var LANDING_SHOTS = [
    'assets/landing/team-drills.jpg',
    'assets/landing/team-gym.jpg'
  ];
  var landingEl = document.getElementById('landing');
  function landingPlansHtml() {
    var h = '<div class="sales">';
    h += '<svg class="landing-plans-chevron" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true" focusable="false"><path d="M1 1.2 6 6.2 11 1.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    h += '<h2>Simple Plans for Every Coach</h2>';
    h += '<p class="beta-note">' + esc(betaNoteText()) + '</p>';
    h += '<div class="plan-grid">';
    WBMembership.TIERS.forEach(function (t) {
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
  function fillLandingPlans() {
    if (!landingEl || !window.WBMembership) return;
    var host = landingEl.querySelector('#landing-plans');
    if (!host) return;
    function paint() { host.innerHTML = landingPlansHtml(); }
    if (!host.childElementCount) paint();
    bindLandingPlanClicks();
    refreshBetaPricing(function () {
      if (!host.isConnected) return;
      paint();
    });
  }
  function bindLandingPlanClicks() {
    if (!landingEl || landingEl.getAttribute('data-plan-clicks')) return;
    landingEl.setAttribute('data-plan-clicks', '1');
    landingEl.addEventListener('click', function (e) {
      var joinBtn = e.target.closest && e.target.closest('[data-landing-join]');
      if (joinBtn) {
        clearTrialPick();
        return go('#/join');
      }
      var b = e.target.closest && e.target.closest('[data-landing-plan]');
      if (!b || !window.WBMembership) return;
      var id = b.getAttribute('data-landing-plan') || '';
      if (!WBMembership.canSelectIntended(id)) return;
      clearTrialPick();
      rememberPlanPick(id);
      go('#/join');
    });
  }
  function bindLandingShots() {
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
  // Remember a confirmed sign-in so the next route does not paint the marketing
  // page while getSession() is still reading the new token.
  var signedInNow = false;
  // The marketing node stays in the document. Classes hide and show it so
  // Back to the bare URL does not wait on a session check to paint it.
  function storedSession() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('-auth-token') === -1 || key.indexOf('code-verifier') !== -1) continue;
        if ((localStorage.getItem(key) || '').indexOf('access_token') !== -1) return true;
      }
    } catch (e) {}
    return false;
  }
  var GA_ID = 'G-YEWFXLKCVK';
  var GA_TITLE = 'Coach Trainer App | Build, Run, and Track Client Training';
  var gaStarted = false, gaStopsBound = false;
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
    if (window.WBAuth && WBAuth.onAuth) {
      WBAuth.onAuth(function (event, session) {
        if (session) stopPublicAnalytics();
      });
    }
  }
  function startPublicAnalytics() {
    try {
      if (gaStarted || window['ga-disable-' + GA_ID]) return;
      if (!window.__wbGaLanding) return;
      if (!gaAddressOk() || !gaStorageClear() || signedInNow || recoveryLocked() || pendingCode() || inviteVisit) return;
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
  function hideLanding() {
    stopPublicAnalytics();
    document.documentElement.classList.add('wb-app');
    document.documentElement.classList.remove('wb-landing');
    syncChrome();
  }
  function paintDeletedNotice() {
    if (!landingEl) return;
    var existing = document.getElementById('landing-deleted');
    if (existing) return;
    var msg = '';
    try { msg = sessionStorage.getItem('wb.account.deleted') || ''; } catch (e) { msg = ''; }
    if (!msg) return;
    try { sessionStorage.removeItem('wb.account.deleted'); } catch (e2) {}
    var wrap = landingEl.querySelector('.landing-wrap');
    if (!wrap) return;
    wrap.insertAdjacentHTML('afterbegin', '<p class="landing-deleted" id="landing-deleted">' + esc(msg) + '</p>');
  }
  function showLanding() {
    if (!landingEl) return;
    document.documentElement.classList.remove('wb-app');
    document.documentElement.classList.add('wb-landing');
    fillLandingPlans();
    bindLandingShots();
    paintDeletedNotice();
    backBtn.hidden = true;
    syncChrome();
  }
  function showRepeatTrialNotice() {
    trialPickerLive = false;
    repeatTrialOn = true;
    finishTrialReturn();
    hideLanding();
    var bareNotice = repeatTrialBare();
    titleEl.textContent = bareNotice ? '' : 'Free trial';
    backBtn.hidden = true;
    showHeaderSignIn(false);
    var h = '<div class="trial-repeat" id="trial-repeat">';
    h += '<div class="trial-notice">';
    h += '<h2>Free trial already used</h2>';
    h += '<p>Free trials are one per person and card. You can subscribe as a paid member instead.</p>';
    h += '<button type="button" class="pri" id="trial-paid-plan">Subscribe as a paid member</button>';
    h += '</div>';
    h += '<button type="button" class="linkish trial-notice-back" id="trial-repeat-back">' + (bareNotice ? 'Back to sign in' : 'Go back') + '</button>';
    h += '</div>';
    app.innerHTML = h;
    app.onclick = function (e) {
      if (e.target && e.target.closest && e.target.closest('#trial-paid-plan')) {
        repeatTrialOn = false;
        clearTrialPick();
        try {
          var u = new URL(location.href);
          u.searchParams.delete('trial');
          u.searchParams.delete('checkout');
          var search = u.searchParams.toString();
          history.replaceState(null, '', u.pathname + (search ? '?' + search : '') + (location.hash || ''));
        } catch (err) {}
        if (signedInNow) return go('#/subscriptions');
        location.hash = '';
        showLanding();
        syncChrome();
        return;
      }
      if (e.target && e.target.closest && e.target.closest('#trial-repeat-back')) {
        repeatTrialOn = false;
        if (signedInNow) return go(pendingTrialSuccess ? trialReturnAccountHash() : '#/account');
        return go('#/signin');
      }
    };
    app.oninput = null;
    app.onchange = null;
    window.scrollTo(0, 0);
    syncChrome();
  }
  function renderTrialPicker(session) {
    trialPickerLive = true;
    if (session === undefined) {
      var pending = WBAuth.session ? WBAuth.session() : Promise.resolve(null);
      Promise.resolve(pending).then(function (found) { renderTrialPicker(found); }, function () { renderTrialPicker(null); });
      return;
    }
    repeatTrialOn = false;
    checkoutGen++;
    hideLanding();
    rememberTrialFlow();
    var signedIn = !!(session && session.user);
    signedInNow = signedIn;
    titleEl.textContent = '2-week free trial';
    backBtn.hidden = true;
    showHeaderSignIn(false);
    function paint(profile) {
      if (profile) {
        cachedProfile = profile;
        noteProfile(profile);
      }
      var h = '<div class="sales" id="trial-picker">';
      if (pendingCheckoutNotice) {
        trialPickerNotice = pendingCheckoutNotice;
        pendingCheckoutNotice = '';
      }
      if (trialPickerNotice) h += '<div class="errs" id="plan-note">' + esc(trialPickerNotice) + '</div>';
      h += '<h2>Choose how you want to train</h2>';
      h += '<p class="trial-callout">Pay nothing during your trial. Cancel at any time.</p>';
      h += '<p class="beta-note">' + esc(betaNoteText()) + '</p>';
      WBMembership.TIERS.forEach(function (t) {
        if (t.id !== 'trainer' && t.id !== 'master_trainer') return;
        h += '<article class="card plan' + (t.recommended ? ' recommended' : '') + '">';
        h += '<div class="row"><h3 class="grow">' + esc(t.name) + '</h3>';
        var pills = '';
        if (t.recommended) pills += '<span class="pill solid">Recommended</span>';
        if (t.beta && betaPricingOn) pills += '<span class="pill amber">Beta</span>';
        if (pills) h += '<span class="plan-pills">' + pills + '</span>';
        h += '</div>';
        h += planPriceHtml(t);
        h += '<p class="after-trial">After your 2-week free trial</p>';
        h += '<p class="value">' + esc(t.value) + '</p>';
        if (t.includes) h += '<p class="includes">' + esc(t.includes) + '</p>';
        h += '<ul>';
        t.available.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
        h += '</ul>';
        if (t.highlight) h += '<div class="hub"><span class="hub-badge">Trainer Hub</span><p>' + esc(t.highlight) + '</p></div>';
        if (t.comingSoon.length) {
          h += '<p class="soon">Coming soon</p>';
          h += '<ul>';
          t.comingSoon.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
          h += '</ul>';
        }
        h += '<button class="pri" data-trial-plan="' + t.id + '" style="width:100%;margin-top:16px">Start 2-week free trial</button>';
        h += '</article>';
      });
      h += '<p class="foot">You\'ll enter your card on Stripe Checkout.</p>';
      if (!signedIn) h += '<button type="button" class="linkish trial-signin" id="trial-signin">Already have an account? Sign in</button>';
      h += '</div>';
      app.innerHTML = h;
      refreshBetaPricing(function () {
        if (trialPickerWanted()) paint(profile);
      });
      syncChrome();
      app.onclick = function (e) {
        if (e.target && e.target.closest && e.target.closest('#trial-signin')) return go('#/signin');
        var b = e.target.closest && e.target.closest('[data-trial-plan]');
        if (!b) return;
        var plan = b.getAttribute('data-trial-plan') || '';
        if (plan !== 'trainer' && plan !== 'master_trainer') return;
        trialPickerNotice = '';
        rememberTrialPick(plan);
        if (!signedIn) return go('#/join');
        if (planBusy) return;
        planBusy = checkoutGen;
        var buttons = app.querySelectorAll('button[data-trial-plan]');
        for (var i = 0; i < buttons.length; i++) {
          buttons[i].disabled = true;
          if (buttons[i] === b) buttons[i].textContent = 'Starting checkout…';
        }
        startPickedTrialCheckout(plan);
      };
      app.oninput = null;
      app.onchange = null;
    }
    if (!signedIn) {
      paint(null);
      return;
    }
    app.innerHTML = '<p class="mute">Loading…</p>';
    var profileP = WBAuth.profile ? WBAuth.profile() : Promise.resolve(cachedProfile);
    Promise.resolve(profileP).then(function (profile) {
      if (!trialPickerWanted()) return;
      paint(profile || cachedProfile);
    }, function () {
      if (trialPickerWanted()) paint(cachedProfile);
    });
  }
  function watchTrialActivation(session, profile, roster, conn) {
    stopTrialWatch();
    trialReturnHold = '';
    var tries = 0;
    function holdUnsettled(shown) {
      stopTrialWatch();
      rememberTrialReturn();
      trialReturnHold = 'Your trial is still activating. Refresh this page in a moment to check again — no need to check out again.';
      if (ownAccountPage()) drawAccount(session, shown || profile, roster, conn);
    }
    function tick() {
      if (signingOut || !signedInNow || !ownAccountPage() || !trialReturnWanted()) {
        stopTrialWatch();
        return;
      }
      var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
      Promise.resolve(read).then(function (fresh) {
        if (signingOut || !signedInNow || !ownAccountPage()) {
          stopTrialWatch();
          return;
        }
        var shown = fresh || profile;
        if (fresh) noteProfile(fresh);
        if (shown && shown.trial_rejected_at) {
          finishTrialReturn();
          showRepeatTrialNotice();
          return;
        }
        if (shown && shown.billing_status === 'trialing') {
          finishTrialReturn();
          clearTrialPick();
          forgetServerTrial();
          drawAccount(session, shown, roster, conn);
          return;
        }
        tries += 1;
        if (tries > 40) {
          holdUnsettled(shown);
          return;
        }
        trialWatchTimer = setTimeout(tick, 750);
      }, function () {
        if (signingOut || !signedInNow || !ownAccountPage()) {
          stopTrialWatch();
          return;
        }
        tries += 1;
        if (tries > 40) {
          holdUnsettled(cachedProfile || profile);
          return;
        }
        trialWatchTimer = setTimeout(tick, 750);
      });
    }
    if (profile && profile.trial_rejected_at) {
      showRepeatTrialNotice();
      return;
    }
    if (profile && profile.billing_status === 'trialing') {
      finishTrialReturn();
      clearTrialPick();
      forgetServerTrial();
      return;
    }
    trialWatchTimer = setTimeout(tick, 750);
  }
  function confirmTrialCheckoutReturn(session, profile, roster, conn, sessionId, watchGen) {
    stopTrialWatch();
    trialReturnHold = '';
    var retries = 0;
    var retryDelays = [1000, 2000, 3000, 4000, 5000];
    function stillHere() {
      return !signingOut && signedInNow && ownAccountPage() && watchGen === checkoutWatchGen;
    }
    function httpOf(out, err) {
      if (out && out.httpStatus) return Number(out.httpStatus);
      if (err && err.status) return Number(err.status);
      return 0;
    }
    function terminalHttp(http) {
      return http === 400 || http === 401 || http === 403 || http === 404;
    }
    function holdUnsettled(shown) {
      stopTrialWatch();
      rememberTrialReturn();
      trialReturnHold = 'Your trial is still confirming. Refresh this page in a moment to check again — no need to check out again.';
      if (ownAccountPage()) drawAccount(session, shown || profile, roster, conn);
    }
    function settleFromProfile(shown) {
      if (shown && shown.trial_rejected_at) {
        finishTrialReturn();
        clearTrialPick();
        forgetServerTrial();
        showRepeatTrialNotice();
        return true;
      }
      if (shown && (shown.billing_status === 'trialing' || trialReturnSettled(shown))) {
        finishTrialReturn();
        clearTrialPick();
        forgetServerTrial();
        if (ownAccountPage()) drawAccount(session, shown, roster, conn);
        return true;
      }
      return false;
    }
    function finalProfileCheck() {
      if (!stillHere()) return;
      var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
      Promise.resolve(read).then(function (fresh) {
        if (!stillHere()) return;
        var shown = fresh || profile;
        if (fresh) noteProfile(fresh);
        if (settleFromProfile(shown)) return;
        holdUnsettled(shown);
      }, function () {
        if (!stillHere()) return;
        holdUnsettled(profile);
      });
    }
    function retryOrHold() {
      if (!stillHere()) return;
      if (retries < retryDelays.length) {
        var wait = retryDelays[retries];
        retries += 1;
        trialWatchTimer = setTimeout(function () {
          if (!stillHere()) return;
          run();
        }, wait);
        return;
      }
      finalProfileCheck();
    }
    function run() {
      if (!stillHere()) return;
      var call = WBAuth.confirmTrialCheckout ? WBAuth.confirmTrialCheckout(sessionId) : Promise.reject(new Error('Checkout could not be confirmed.'));
      Promise.resolve(call).then(function (out) {
        if (!stillHere()) return;
        var status = out && out.status;
        var http = httpOf(out);
        if (status === 'activated' || status === 'active') {
          clearTrialPick();
          forgetServerTrial();
          var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
          return Promise.resolve(read).then(function (fresh) {
            if (!stillHere()) return;
            var shown = fresh || profile;
            if (fresh) noteProfile(fresh);
            finishTrialReturn();
            drawAccount(session, shown, roster, conn);
          }, function () {
            if (!stillHere()) return;
            var shown = Object.assign({}, profile, {
              membership: (out && out.membership) || (profile && profile.membership),
              billing_status: (out && out.billing_status) || (status === 'activated' ? 'trialing' : 'active'),
              trial_ends_at: (out && out.trial_ends_at) || (profile && profile.trial_ends_at)
            });
            noteProfile(shown);
            finishTrialReturn();
            drawAccount(session, shown, roster, conn);
          });
        }
        if (status === 'rejected') {
          finishTrialReturn();
          clearTrialPick();
          forgetServerTrial();
          if (out && out.code === 'trial_already_used') showRepeatTrialNotice();
          else drawAccount(session, profile, roster, conn);
          return;
        }
        if (status === 'ended') {
          finishTrialReturn();
          var endedRead = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
          return Promise.resolve(endedRead).then(function (fresh) {
            if (!stillHere()) return;
            var shown = fresh || profile;
            if (fresh) noteProfile(fresh);
            drawAccount(session, shown, roster, conn);
          }, function () {
            if (!stillHere()) return;
            drawAccount(session, profile, roster, conn);
          });
        }
        if (terminalHttp(http)) {
          finishTrialReturn();
          drawAccount(session, profile, roster, conn);
          return;
        }
        retryOrHold();
      }, function (err) {
        if (!stillHere()) return;
        var http = httpOf(null, err);
        if (terminalHttp(http)) {
          finishTrialReturn();
          drawAccount(session, profile, roster, conn);
          return;
        }
        retryOrHold();
      });
    }
    run();
  }
  function renderSubscriptions(message, isError) {
    checkoutGen++;
    planBusy = false;
    titleEl.textContent = 'Change subscription';
    backBtn.hidden = true;
    showHeaderSignIn(false);
    app.innerHTML = '<p class="mute">Loading…</p>';
    var gen = checkoutGen;
    var sawSession = null;
    var loadTimer = setTimeout(function () {
      if (gen !== checkoutGen || hashPage() !== 'subscriptions') return;
      if (document.querySelector('[data-plan], #current-plan, #plan-note, #level-lock')) return;
      var lateNote = message || pendingCheckoutNotice || 'Checkout could not be started. Please try again.';
      pendingCheckoutNotice = '';
      drawSubscriptions(sawSession, null, lateNote, true, null, true);
    }, 12000);
    function stopLoadTimer() {
      if (!loadTimer) return;
      clearTimeout(loadTimer);
      loadTimer = 0;
    }
    WBAuth.session().then(function (session) {
      if (hashPage() !== 'subscriptions' || gen !== checkoutGen) return;
      sawSession = session;
          if (!session) { stopLoadTimer(); return goSignedOutHome(); }
      WBAuth.profile().then(function (profile) {
        if (hashPage() !== 'subscriptions' || gen !== checkoutGen) return;
        if (profile) {
          cachedProfile = profile;
          setNavGateReady();
        }
        var shown = profile || cachedProfile;
        if (window.WBProfile && WBProfile.needsName(shown)) { stopLoadTimer(); return go(nameGateHash()); }
        if (!accessApproved(profile, session)) { stopLoadTimer(); return renderAccessWait(profile); }
        if (trialActivationPending(shown)) { stopLoadTimer(); return go(trialReturnAccountHash()); }
        if (shouldOpenTrialPicker(session, shown)) { stopLoadTimer(); return goTrialPicker(); }
        var locked = !designated(shown);
        backBtn.hidden = locked;
        var connP = WBAuth.myConnection ? WBAuth.myConnection() : Promise.resolve(null);
        connP.then(function (conn) {
          stopLoadTimer();
          if (hashPage() !== 'subscriptions' || gen !== checkoutGen) return;
          syncTrainerWorkouts(conn, session.user && session.user.id);
          noteProfile(shown);
          drawSubscriptions(session, shown, message, isError, conn, locked);
        }).catch(function () {
          stopLoadTimer();
          if (hashPage() === 'subscriptions' && gen === checkoutGen) drawSubscriptions(session, shown, message, isError, null, locked);
        });
      }).catch(function () {
        stopLoadTimer();
        if (hashPage() !== 'subscriptions' || gen !== checkoutGen) return;
        backBtn.hidden = true;
        drawSubscriptions(session, null, message || 'Signed in, but membership storage is not ready yet. Apply the profiles SQL in the Supabase SQL editor.', true, null, true);
      });
    }).catch(function (e) {
      stopLoadTimer();
      if (hashPage() !== 'subscriptions' || gen !== checkoutGen) return;
      showSignInNotice((e && e.message) || 'Could not reach sign-in', true);
    });
  }
  // ---- Free Client card on Choose a plan (R326, Desi's fc2 Option A) ----
  var fc = { open: false, code: '', error: '', ok: '', busy: false };
  function fcReset() { fc = { open: false, code: '', error: '', ok: '', busy: false }; }
  function fcInnerHtml() {
    if (!fc.open) {
      return '<div class="fc1-actions"><button type="button" class="pri fc1-open" id="fc1-open" aria-expanded="false" aria-controls="fc1-box">Enter invite code</button></div>';
    }
    var done = !!fc.ok;
    var h = '<div class="fc1-box" id="fc1-box"><label for="fc1-code">Trainer invite code</label><div class="fc1-row">';
    h += '<input id="fc1-code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" value="' + esc(fc.code) + '"' + (fc.error ? ' aria-invalid="true" aria-describedby="fc1-err" class="is-bad"' : '') + (fc.busy || done ? ' readonly' : '') + '>';
    h += '<button type="button" class="pri fc1-join" id="fc1-join"' + (fc.busy || done ? ' disabled' : '') + '>' + (fc.busy ? 'Checking…' : 'Join as a Free Client') + '</button></div>';
    if (fc.error) h += '<div class="fc1-err" id="fc1-err" role="alert"><span class="fc1-icon" aria-hidden="true">!</span><span><strong>Error:</strong> ' + esc(fc.error) + '</span></div>';
    if (fc.ok) h += '<div class="fc1-ok" id="fc1-ok" role="status"><span aria-hidden="true">✓</span> ' + esc(fc.ok) + '</div>';
    if (!done) h += '<button type="button" class="fc1-cancel" id="fc1-cancel">Cancel</button>';
    h += '</div>';
    return h;
  }
  function fcPaint(focus) {
    var host = document.getElementById('fc1');
    if (!host) return;
    host.innerHTML = fcInnerHtml();
    if (focus) {
      var input = document.getElementById('fc1-code');
      if (input) input.focus();
    }
  }
  function fcMessage(err) {
    var text = String(err && err.message || '').replace(/^\s+|\s+$/g, '') || 'That invite could not be used.';
    var outcome = String((err && (err.inviteOutcome || err.hint)) || (err && err.cause && err.cause.hint) || '');
    var MSGS = WBInvites.MSG;
    var byOutcome = { invite_invalid: MSGS.notFound, invite_used: MSGS.used, invite_canceled: MSGS.canceled, invite_expired: MSGS.expired, invite_full: MSGS.cap, invite_trainer: MSGS.trainerClient, invite_connected: MSGS.already };
    if (byOutcome[outcome]) text = byOutcome[outcome];
    var codeProblem = text === MSGS.notFound || text === MSGS.used || text === MSGS.canceled || text === MSGS.expired;
    return codeProblem ? text + ' Check the code from your trainer and try again.' : text;
  }
  // The existing invite redeem, then (approval removed) the one-tap Free Client switch for someone who picked a plan but has not paid.
  function fcJoin(profile) {
    if (fc.busy || fc.ok) return;
    var input = document.getElementById('fc1-code');
    var code = WBInvites.normalizeCode(input ? input.value : fc.code);
    fc.code = WBInvites.formatCode(code);
    if (!code) { fc.error = 'Enter an invite code.'; fcPaint(true); return; }
    fc.error = '';
    fc.busy = true;
    fcPaint(false);
    var redeemed = null;
    Promise.resolve().then(function () {
      return WBAuth.redeemInvite(code);
    }).then(function (res) {
      redeemed = res;
      releaseInvite(code);
      return WBAuth.profile();
    }).then(function (fresh) {
      if (fresh && fresh.membership === 'none' && fresh.can_join_free_client === true && WBAuth.joinAsFreeClient) {
        return Promise.resolve(WBAuth.joinAsFreeClient()).then(function () { return WBAuth.profile(); });
      }
      return fresh;
    }).then(function (fresh) {
      var asFree = !!(fresh && fresh.membership === 'free_client') || !!(redeemed && redeemed.membership === 'free_client');
      fc.busy = false;
      fc.ok = asFree ? "Invite code accepted. You're in as a Free Client." : ((redeemed && redeemed.message) || 'Invite code accepted.');
      if (fresh) noteProfile(fresh);
      if (hashPage() !== 'subscriptions') return;
      fcPaint(false);
      setTimeout(function () {
        if (hashPage() !== 'subscriptions') return;
        if (designated(fresh)) go('#/account');
      }, 900);
    }, function (err) {
      fc.busy = false;
      fc.error = fcMessage(err);
      if (hashPage() === 'subscriptions') fcPaint(true);
    });
  }
  function drawSubscriptions(session, profile, message, isError, conn, locked) {
    if (!message && pendingCheckoutNotice) {
      message = pendingCheckoutNotice;
      isError = true;
      pendingCheckoutNotice = '';
    }
    var note = takeInviteNotice();
    var returned = checkoutNotice('subscriptions');
    var currentId = WBMembership.activePaidPlan(profile);
    var h = '<div class="sales">';
    if (note) h += '<div class="' + (note.isError ? 'errs' : 'card') + '">' + esc(note.text) + '</div>';
    if (message) h += '<div class="' + (isError ? 'errs' : 'card') + '" id="plan-note">' + esc(message) + '</div>';
    if (locked) h += '<p class="mute" id="level-lock">Choose a level to continue.</p>';
    var holdLine = window.WBMembership && WBMembership.dataHoldLine ? WBMembership.dataHoldLine(profile) : '';
    if (holdLine) h += '<p class="mute" id="plan-ended-hold">' + esc(holdLine) + '</p>';
    h += '<h2>Choose how you want to train</h2>';
    h += '<p class="lede">Every plan is defined by what you can do, now and as the next features arrive.</p>';
    var pickedTier = !currentId ? planPickTier() : null;
    if (pickedTier) h += '<p class="note" id="plan-pick">' + esc(planPickLine(pickedTier)) + '</p>';
    h += '<p class="beta-note">' + esc(betaNoteText()) + '</p>';
    if (returned) h += '<div class="card" id="checkout-note">' + esc(returned) + '</div>';
    if (titleEl) titleEl.textContent = 'Change subscription';
    WBMembership.TIERS.forEach(function (t) {
      h += '<article class="card plan' + (t.recommended ? ' recommended' : '') + '">';
      h += '<div class="row"><h3 class="grow">' + esc(t.name) + '</h3>';
      var pills = '';
      if (t.recommended) pills += '<span class="pill solid">Recommended</span>';
      if (currentId && t.id === currentId) pills += '<span class="pill blue" id="current-plan">Current plan</span>';
      if (t.beta && betaPricingOn) pills += '<span class="pill amber">Beta</span>';
      if (pills) h += '<span class="plan-pills">' + pills + '</span>';
      h += '</div>';
      h += planPriceHtml(t);
      h += '<p class="value">' + esc(t.value) + '</p>';
      if (t.includes) h += '<p class="includes">' + esc(t.includes) + '</p>';
      h += '<ul>';
      t.available.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
      h += '</ul>';
      if (t.highlight) h += '<div class="hub"><span class="hub-badge">Trainer Hub</span><p>' + esc(t.highlight) + '</p></div>';
      if (t.comingSoon.length) {
        h += '<p class="soon">Coming soon</p>';
        h += '<ul>';
        t.comingSoon.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
        h += '</ul>';
      }
      if (t.inviteOnly) {
        h += '<div id="fc1">' + fcInnerHtml() + '</div>';
      } else if (currentId && t.id === currentId && stripePaid(profile)) {
        h += '<button class="pri" data-billing="portal" style="width:100%;margin-top:16px">Manage billing</button>';
      } else if (stripePaid(profile) && currentId && t.paysInApp && t.id !== currentId) {
        var currentTier = WBMembership.tier(currentId);
        var mine = WBMembership.payable(currentTier, chargedBeta(profile));
        var next = WBMembership.payable(t, chargedBeta(profile));
        if (mine && next) {
          var higher = next.cents > mine.cents;
          var verb = higher ? 'Upgrade to ' : 'Switch to ';
          h += '<button class="pri" type="button" id="switch-' + t.id + '" data-switch="' + t.id + '" data-switch-dir="' + (higher ? 'up' : 'down') + '" style="width:100%;margin-top:16px">' + esc(verb + t.name) + '</button>';
        }
      } else if (!currentId) {
        h += '<button class="pri" data-plan="' + t.id + '" style="width:100%;margin-top:16px">Subscribe</button>';
      }
      h += '</article>';
    });
    if (!currentId) h += "<p class=\"foot\">You'll finish payment on Stripe Checkout.</p>";
    if (locked) h += '<button class="linkish" type="button" id="level-signout">Sign out</button>';
    h += '</div>';
    app.innerHTML = h;
    refreshBetaPricing(function () {
      if (hashPage() !== 'subscriptions') return;
      drawSubscriptions(session, profile, message, isError, conn, locked);
    });
    if (returned) clearHashParam('checkout');
    if (!session) backBtn.hidden = true;
    showHeaderSignIn(false);
    syncChrome();
    app.onchange = function (e) {
      if (e.target && e.target.id === 'share-link') linkShareChoice = !!e.target.checked;
    };
    function beginPaidStep() {
      planBusy = checkoutGen;
    }
    function paidStepOpen() {
      if (planBusy !== checkoutGen) return false;
      if (hashPage() !== 'subscriptions') {
        planBusy = false;
        return false;
      }
      return true;
    }
    function openPortal(btn) {
      if (planBusy) return;
      beginPaidStep();
      btn.disabled = true;
      var run = WBAuth.openBilling ? WBAuth.openBilling() : Promise.reject(new Error('The billing page could not be opened.'));
      Promise.resolve(run).then(function (url) {
        if (!paidStepOpen()) return;
        var safe = billingUrl(url);
        if (!safe) {
          planBusy = false;
          drawSubscriptions(session, profile, 'The billing page could not be opened.', true, conn, !!locked);
          return;
        }
        location.assign(safe);
      }, function (err) {
        if (!paidStepOpen()) return;
        planBusy = false;
        drawSubscriptions(session, profile, (err && err.message) || 'The billing page could not be opened.', true, conn, !!locked);
      });
    }
    var switchFlight = false;
    var currentTier = currentId ? WBMembership.tier(currentId) : null;
    function closeSwitch() {
      var dialog = document.getElementById('plan-switch');
      var id = dialog && dialog.getAttribute('data-target');
      if (dialog) dialog.remove();
      var back = id && document.getElementById('switch-' + id);
      if (back) back.focus();
    }
    function openSwitch(btn) {
      if (switchFlight || planBusy || document.getElementById('plan-switch')) return;
      var target = WBMembership.tier(btn.getAttribute('data-switch'));
      if (!target) return;
      if (profile && profile.billing_status === 'trialing' && target.id === 'enthusiast') {
        drawSubscriptions(session, profile, 'Cancel your trial first to switch to Enthusiast.', true, conn, !!locked);
        return;
      }
      var higher = btn.getAttribute('data-switch-dir') === 'up';
      var price = WBMembership.payable(target, chargedBeta(profile));
      var label = price && price.label ? price.label : '';
      var monthly = label ? label + ' / month' : '';
      var title = (higher ? 'Upgrade to ' : 'Switch to ') + target.name + (monthly ? ', ' + monthly : '');
      var now = monthly ? 'Starts now, ' + monthly + '.' : 'Starts now.';
      var trialing = !!(profile && profile.billing_status === 'trialing');
      var body = trialing
        ? 'Your 2-week free trial stays on the same end date. Nothing is charged today.'
        : (higher
          ? now + ' Today your card is charged only the difference for the rest of this billing month.'
          : now + ' Your remaining plan will be credited towards your next bills.');
      var yes = higher ? 'Confirm upgrade' : 'Confirm switch';
      var h = '<div class="pl-modal" id="plan-switch" role="dialog" aria-modal="true" aria-labelledby="plan-switch-title" aria-describedby="plan-switch-body" tabindex="-1" data-target="' + target.id + '">';
      h += '<div class="card"><h3 id="plan-switch-title">' + esc(title) + '</h3>';
      h += '<p id="plan-switch-body">' + esc(body) + '</p>';
      h += '<button type="button" class="pri" id="plan-switch-yes">' + esc(yes) + '</button>';
      h += '<button type="button" id="plan-switch-no">Not now</button></div></div>';
      app.insertAdjacentHTML('beforeend', h);
      var layer = document.getElementById('plan-switch');
      if (layer) layer.focus();
    }
    function redrawBilling(shown) {
      var page = hashPage();
      if (page === 'subscriptions') {
        var nowLocked = !designated(shown);
        backBtn.hidden = nowLocked;
        drawSubscriptions(session, shown, '', false, conn, nowLocked);
        return;
      }
      if (page !== 'account' || accountClientId()) return;
      var rosterP = WBAuth.roster ? WBAuth.roster() : Promise.resolve({ role: null });
      var connP = WBAuth.myConnection ? WBAuth.myConnection() : Promise.resolve(conn);
      Promise.all([
        rosterP.then(function (v) { return v; }, function () { return { role: null }; }),
        connP.then(function (v) { return v; }, function () { return conn; })
      ]).then(function (pair) {
        if (hashPage() !== 'account' || accountClientId()) return;
        noteProfile(shown);
        drawAccount(session, shown, pair[0], pair[1]);
      });
    }
    function confirmSwitch() {
      if (switchFlight) return;
      var dialog = document.getElementById('plan-switch');
      var yes = document.getElementById('plan-switch-yes');
      var no = document.getElementById('plan-switch-no');
      if (!dialog || !yes) return;
      var plan = dialog.getAttribute('data-target');
      if (!plan) return;
      switchFlight = true;
      yes.disabled = true;
      yes.setAttribute('aria-busy', 'true');
      if (no) no.disabled = true;
      dialog.setAttribute('aria-busy', 'true');
      var run = WBAuth.changePlan ? WBAuth.changePlan(plan) : Promise.reject(new Error('That plan could not be changed.'));
      Promise.resolve(run).then(function (out) {
        var page = hashPage();
        if (page !== 'subscriptions' && page !== 'account') return;
        if (!out || out.status === 'payment_failed') {
          var name = currentTier ? currentTier.name : 'your plan';
          planBusy = false;
          switchFlight = false;
          if (page === 'account') redrawBilling(profile);
          else drawSubscriptions(session, profile, "Your payment didn't go through. You're still on " + name + '.', true, conn, !!locked);
          return;
        }
        if (out.status === 'requires_action') {
          var safe = billingUrl(out.url);
          if (!safe) {
            planBusy = false;
            switchFlight = false;
            if (page === 'account') redrawBilling(profile);
            else drawSubscriptions(session, profile, 'That plan could not be changed.', true, conn, !!locked);
            return;
          }
          location.assign(safe);
          return;
        }
        if (out.status !== 'ok') {
          planBusy = false;
          switchFlight = false;
          if (page === 'account') redrawBilling(profile);
          else drawSubscriptions(session, profile, 'That plan could not be changed.', true, conn, !!locked);
          return;
        }
        var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
        Promise.resolve(read).then(function (fresh) {
          var shown = fresh || profile;
          if (fresh) noteProfile(fresh);
          planBusy = false;
          switchFlight = false;
          redrawBilling(shown);
        }, function () {
          planBusy = false;
          switchFlight = false;
          redrawBilling(profile);
        });
      }, function (err) {
        var page = hashPage();
        if (page !== 'subscriptions' && page !== 'account') return;
        planBusy = false;
        switchFlight = false;
        var text = (err && err.message) || 'That plan could not be changed.';
        if (page === 'account') redrawBilling(profile);
        else drawSubscriptions(session, profile, text, true, conn, !!locked);
      });
    }
    app.onkeydown = function (e) {
      var dialog = document.getElementById('plan-switch');
      if (!dialog) return;
      if (e.key === 'Escape') {
        if (switchFlight) return;
        e.preventDefault();
        closeSwitch();
        return;
      }
      if (e.key !== 'Tab') return;
      var yesBtn = document.getElementById('plan-switch-yes');
      var noBtn = document.getElementById('plan-switch-no');
      if (!yesBtn || !noBtn) return;
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === yesBtn || active === dialog) { e.preventDefault(); noBtn.focus(); }
      } else if (active === noBtn || active === dialog) {
        e.preventDefault();
        yesBtn.focus();
      }
    };
    app.onclick = function (e) {
      var nav = e.target.closest('[data-go]');
      if (e.target.closest('#level-signout')) return signOutFromAccount();
      if (e.target.closest('#plan-switch-no')) {
        if (!switchFlight) closeSwitch();
        return;
      }
      if (e.target.closest('#plan-switch-yes')) return confirmSwitch();
      if (document.getElementById('plan-switch')) return;
      if (e.target.closest('#fc1-open')) { fc.open = true; fc.error = ''; fc.ok = ''; fcPaint(true); return; }
      if (e.target.closest('#fc1-cancel')) { if (!fc.busy) { fcReset(); fcPaint(false); } return; }
      if (e.target.closest('#fc1-join')) { fcJoin(profile); return; }
      if (!session && (nav || e.target.closest('[data-plan]') || e.target.closest('[data-billing]') || e.target.closest('[data-switch]') || e.target.closest('[data-invite="redeem"]'))) return go('#/signin');
      if (nav && nav.dataset.go === 'messages') return go('#/messages');
      if (nav && nav.dataset.go === 'hub') return go('#/hub');
      if (nav && nav.dataset.go === 'received') return go('#/received');
      if (handleInvite(e, function () { renderSubscriptions(); })) return;
      if (e.target && e.target.id === 'share-link') linkShareChoice = !!e.target.checked;
      var portal = e.target.closest('[data-billing="portal"]');
      if (portal) return openPortal(portal);
      var sw = e.target.closest('[data-switch]');
      if (sw) return openSwitch(sw);
      var b = e.target.closest('[data-plan]'); if (!b) return;
      if (planBusy || currentId || !WBMembership.canSelectIntended(b.dataset.plan)) return;
      beginPaidStep();
      var plan = b.dataset.plan;
      var buttons = app.querySelectorAll('button[data-plan]');
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].disabled = true;
        if (buttons[i].getAttribute('data-plan') === plan) buttons[i].textContent = 'Starting checkout…';
      }
      var run = WBAuth.startCheckout ? WBAuth.startCheckout(plan) : Promise.reject(new Error('Checkout could not be started.'));
      Promise.resolve(run).then(function (url) {
        if (!paidStepOpen()) return;
        var safe = billingUrl(url);
        if (!safe) {
          planBusy = false;
          drawSubscriptions(session, profile, 'Checkout could not be started.', true, conn, !!locked);
          return;
        }
        location.assign(safe);
      }, function (err) {
        if (!paidStepOpen()) return;
        showCheckoutFailure((err && err.message) || 'Checkout could not be started.');
      });
    };
    function showCheckoutFailure(text) {
      if (hashPage() !== 'subscriptions') {
        planBusy = false;
        return;
      }
      if (text !== ALREADY_SUBSCRIBED || !WBAuth.profile) {
        planBusy = false;
        drawSubscriptions(session, profile, text, true, conn, !!locked);
        return;
      }
      WBAuth.profile().then(function (fresh) {
        if (hashPage() !== 'subscriptions') {
          planBusy = false;
          return;
        }
        var shown = fresh || profile;
        if (fresh) noteProfile(fresh);
        var nowLocked = !designated(shown);
        backBtn.hidden = nowLocked;
        planBusy = false;
        drawSubscriptions(session, shown, text, true, conn, nowLocked);
      }, function () {
        if (hashPage() !== 'subscriptions') return;
        planBusy = false;
        drawSubscriptions(session, profile, text, true, conn, !!locked);
      });
    }
  }
  function renderSimpleAccount() {
    if (accountClientId()) return renderClientAccount();
    clientAccountView = false;
    var watchGen = ++checkoutWatchGen;
    titleEl.textContent = 'Account'; backBtn.hidden = true;
    app.innerHTML = '<p class="mute">Loading account…</p>';
    WBAuth.session().then(function (session) {
      if (!ownAccountPage()) return;
      if (!session) return goSignedOutHome();
      WBAuth.profile().then(function (profile) {
        if (!ownAccountPage()) return;
        var settle = profile && profile.trainer_left_grace_until && WBAuth.settleTrainerGrace
          ? WBAuth.settleTrainerGrace()
          : Promise.resolve(null);
        return Promise.resolve(settle).then(function (settled) {
          if (settled && profile) {
            if (settled.membership) profile.membership = settled.membership;
            profile.trainer_left_grace_until = settled.trainerLeftGraceUntil || null;
          }
          return profile;
        }, function () { return profile; });
      }).then(function (profile) {
        if (!profile || !ownAccountPage()) return;
        if (!designated(profile) && hashParam('checkout') !== 'success' && !trialReturnWanted()) return go('#/subscriptions');
        if (profile && profile.trial_rejected_at && trialReturnWanted()) {
          showRepeatTrialNotice();
          return;
        }
        var rosterP = WBAuth.roster ? WBAuth.roster() : Promise.resolve({ role: null });
        var connP = WBAuth.myConnection ? WBAuth.myConnection() : Promise.resolve(null);
        Promise.all([
          rosterP.then(function (v) { return v; }, function (err) { return { __err: err }; }),
          connP.then(function (v) { return v; }, function () { return null; })
        ]).then(function (pair) {
          if (hashPage() !== 'account') return;
          var roster = pair[0], conn = pair[1];
          if (roster && roster.__err) {
            roster = WBInvites.trainerRole(profile) ? { error: roster.__err.message || 'Invite storage is not ready yet. Apply the invite SQL in the Supabase SQL editor.' } : { role: null };
          }
          syncTrainerWorkouts(conn, session.user && session.user.id);
          noteProfile(profile);
          if (watchGen !== checkoutWatchGen || !ownAccountPage()) return;
          var paths = [];
          if (profile && profile.avatar_path) paths.push(profile.avatar_path);
          if (conn && (conn.avatarPath || conn.avatar_path)) paths.push(conn.avatarPath || conn.avatar_path);
          ((roster && roster.clients) || []).forEach(function (c) {
            if (c && (c.avatarPath || c.avatar_path)) paths.push(c.avatarPath || c.avatar_path);
          });
          var warm = window.WBProfile && WBProfile.warmAvatars ? WBProfile.warmAvatars(paths) : Promise.resolve();
          return warm.then(function () {
            if (watchGen !== checkoutWatchGen || !ownAccountPage()) return;
            var confirmSessionId = hashParam('session_id');
            drawAccount(session, profile, roster, conn);
            if (confirmSessionId && trialReturnWanted()) {
              confirmTrialCheckoutReturn(session, profile, roster, conn, confirmSessionId, watchGen);
            } else if (trialReturnWanted()) {
              watchTrialActivation(session, profile, roster, conn);
            }
            if (window.WBProfile) WBProfile.fillAvatars(app);
          });
        });
      }).catch(function () {
        if (!ownAccountPage() || watchGen !== checkoutWatchGen) return;
        if (hashParam('checkout') === 'success') {
          drawAccount(session, { membership: 'none' }, { role: null }, null);
          return;
        }
        go('#/subscriptions');
      });
    }).catch(function () { if (ownAccountPage()) go('#/signin'); });
  }
  function trainerConnFrom(profile) {
    if (!profile || !profile.id) return null;
    var verified = false;
    if (window.WBProfile && WBProfile.isVerified) verified = !!WBProfile.isVerified(profile.verified_until, WBProfile.todayISO());
    return {
      trainerId: profile.id,
      trainerName: profile.display_name || '',
      avatarPath: profile.avatar_path || '',
      verified: verified,
      membership: profile.membership || profile.intended_plan || '',
      service_type: profile.service_type || profile.serviceType || ''
    };
  }
  function paintClientAccountAvatar(status) {
    var el = document.getElementById('client-account-avatar');
    if (!el || !status) return;
    var path = status.avatarPath || status.avatar_path;
    paintFace(el, path, cachedFace(path));
  }
  function drawClientAccount(session, profile, status, clientId) {
    clientAccountView = true;
    accountProfile = profile;
    clientInfoEditing = false;
    clearCardDirty();
    openFolds.metrics = false;
    openFolds.goals = false;
    openFolds.bio = false;
    bioEditMode = false;
    if (clientId !== clientInfoUser) {
      clientInfoUser = clientId;
      clientInfoRow = null;
      clientInfoReady = false;
      clientBioRow = null;
      clientInfoLoadGen++;
      // A save still in flight for the previous client no longer owns the lock.
      clientInfoSaving = false;
      clientInfoSaveGen++;
    }
    // Show the spinner until this client's saved info finishes loading.
    clientInfoLoading = !clientInfoReady;
    var who = personLabel(status) || 'Client';
    titleEl.textContent = who;
    backBtn.hidden = false;
    var h = '<div class="account-page" id="client-account">';
    h += '<div class="card" id="account-card"><div class="account-id">';
    h += faceButton('client-account-avatar', who, status && (status.avatarPath || status.avatar_path) || '', '', 'span');
    h += '<div class="grow"><div class="name" id="account-label">' + esc(who) + '</div>';
    if (status.plan) h += '<div id="client-account-plan">' + profileTierHtml(status.plan) + '</div>';
    h += '</div></div>';
    h += (window.WBSharing && WBSharing.clientPlaceHtml) ? WBSharing.clientPlaceHtml(status) : '';
    h += '</div>';
    h += clientCardsHtml();
    var conn = trainerConnFrom(profile);
    h += redeemCard(conn, profile, true);
    if (status.enthusiast && window.WBSharing) {
      h += WBSharing.accountCard({
        confirmed: status.shared === true,
        phase: 'ready',
        busy: false
      }, { locked: true });
    }
    h += '</div>';
    app.innerHTML = h;
    watchClientInfo();
    paintClientAccountAvatar(status);
    paintTrainerAvatar(conn);
    noteProfile(profile);
    syncChrome();
    loadClientInfo();
    app.oninput = null;
    app.onchange = null;
    app.onclick = function (e) {
      if (accountClientId() !== clientId) return;
      var foldBtn = e.target.closest && e.target.closest('[data-fold]');
      if (foldBtn) {
        setFold(foldBtn.getAttribute('data-fold'), !openFolds[foldBtn.getAttribute('data-fold')]);
        return;
      }
      if (e.target.closest('#client-metrics-save')) return saveClientCard('metrics');
      if (e.target.closest('#client-goals-save')) return saveClientCard('goals');
      if (e.target.closest('#client-bio-save')) return saveBiometricsFromForm();
    };
  }
  function renderClientAccount() {
    var id = accountClientId();
    var requested = location.hash;
    var token = routeToken;
    clientAccountView = false;
    titleEl.textContent = 'Client';
    backBtn.hidden = false;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    app.innerHTML = '<p class="mute" id="client-account-loading">Loading…</p>';
    syncChrome();
    function showWait(err) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!window.WBSharing) return;
      app.innerHTML = WBSharing.unavailableHtml(err && err.message);
      syncChrome();
    }
    function showError(message) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!window.WBSharing) return;
      app.innerHTML = WBSharing.errorHtml(message);
      syncChrome();
    }
    var pending;
    try { pending = WBAuth.session(); } catch (e) { return go('#/signin'); }
    if (!pending || !pending.then) return go('#/signin');
    pending.then(function (session) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      return WBAuth.profile().then(function (profile) {
        if (token !== routeToken || location.hash !== requested) return;
        noteProfile(profile);
        syncChrome();
        if (!window.WBPrograms || !WBPrograms.isTrainer(WBPrograms.roleOf(profile))) return renderLevelNote(profile);
        if (!id || !WBAuth.clientStatus || !window.WBSharing) return showWait();
        return WBAuth.clientStatus(id).then(function (row) {
          if (token !== routeToken || location.hash !== requested) return;
          var status = WBSharing.parseStatus(row);
          if (!status.ok || !status.linked) return showError('Could not load this client.');
          var paths = [];
          if (profile && profile.avatar_path) paths.push(profile.avatar_path);
          if (status.avatarPath || status.avatar_path) paths.push(status.avatarPath || status.avatar_path);
          var warm = window.WBProfile && WBProfile.warmAvatars ? WBProfile.warmAvatars(paths) : Promise.resolve();
          return warm.then(function () {
            if (token !== routeToken || location.hash !== requested) return;
            drawClientAccount(session, profile, status, id);
            if (window.WBProfile) WBProfile.fillAvatars(app);
          });
        }, function (err) {
          if (token !== routeToken || location.hash !== requested) return;
          if (WBSharing.isUnavailable(err)) return showWait(err);
          showError((err && err.message) || 'Could not load this client.');
        });
      }, function () {
        if (token !== routeToken || location.hash !== requested) return;
        go('#/account');
      });
    }).catch(function () {
      if (token !== routeToken || location.hash !== requested) return;
      go('#/signin');
    });
  }
  var CLIENT_GOALS = [
    'Weight or fat loss',
    'Building strength and muscle',
    'General health and fitness',
    'Mobility or pain relief',
    'Athletic performance',
    'Other'
  ];
  var clientInfoUser = '';
  var clientInfoRow = null;
  var clientInfoReady = false;
  // Trainer Client view: true while the client's saved info is still loading.
  var clientInfoLoading = false;
  var clientBioRow = null;
  var accountProfile = null;
  var clientInfoEditing = false;
  var clientInfoDirty = false;
  var clientAccountView = false;
  var cardDirty = { metrics: false, goals: false, bio: false };
  var bioEditMode = false;
  var clientInfoLoadGen = 0;
  var clientInfoSaveGen = 0;
  var clientBioSaveGen = 0;
  var clientInfoSaving = false;
  var openFolds = { metrics: false, goals: false, bio: false };
  function syncCardDirty() {
    clientInfoDirty = !!(cardDirty.metrics || cardDirty.goals || cardDirty.bio);
  }
  function clearCardDirty() {
    cardDirty.metrics = false;
    cardDirty.goals = false;
    cardDirty.bio = false;
    clientInfoDirty = false;
  }
  function clearClientInfo() {
    clientInfoUser = '';
    clientInfoRow = null;
    clientInfoReady = false;
    clientBioRow = null;
    clientInfoEditing = false;
    clearCardDirty();
    openFolds.metrics = false;
    openFolds.goals = false;
    openFolds.bio = false;
    bioEditMode = false;
    clientInfoLoadGen++;
    clientInfoSaveGen++;
    clientBioSaveGen++;
    clientInfoSaving = false;
    clientInfoLoading = false;
  }
  function cmFromFtIn(ft, inches) {
    var total = (Number(ft) || 0) * 12 + (Number(inches) || 0);
    if (!total) return null;
    return Math.round(total * 2.54 * 10) / 10;
  }
  function ftInFromCm(cm) {
    var inches = Math.round(Number(cm) / 2.54);
    if (!isFinite(inches) || inches <= 0) return { ft: '', inches: '' };
    return { ft: String(Math.floor(inches / 12)), inches: String(inches % 12) };
  }
  function kgFromLb(lb) {
    var n = Number(lb);
    if (!isFinite(n) || n <= 0) return null;
    return Math.round(n * 0.45359237 * 1000) / 1000;
  }
  function lbFromKg(kg) {
    var n = Number(kg);
    if (!isFinite(n) || n <= 0) return '';
    return String(Math.round(n / 0.45359237));
  }
  function ageFromBirthday(iso) {
    var parts = String(iso || '').split('-');
    if (parts.length < 3) return null;
    var y = Number(parts[0]), m = Number(parts[1]), d = Number(parts[2]);
    if (!y || !m || !d) return null;
    var now = new Date();
    var age = now.getFullYear() - y;
    if ((now.getMonth() + 1) * 100 + now.getDate() < m * 100 + d) age -= 1;
    if (age < 0 || age > 120) return null;
    return age;
  }
  function heightText(cm) {
    var bits = ftInFromCm(cm);
    if (bits.ft === '') return '';
    var h = '';
    if (Number(bits.ft)) h += bits.ft + ' ft';
    if (Number(bits.inches)) h += (h ? ' ' : '') + bits.inches + ' in';
    return h;
  }
  function cardOf(node) {
    if (!node || !node.closest) return '';
    if (node.closest('#client-metrics')) return 'metrics';
    if (node.closest('#client-goals')) return 'goals';
    if (node.closest('#client-biometrics')) return 'bio';
    return '';
  }
  function touchCard(node) {
    var which = cardOf(node);
    if (!which) return;
    if (clientAccountView && which !== 'bio' && which !== 'metrics' && which !== 'goals') return;
    cardDirty[which] = true;
    clientInfoDirty = true;
  }
  function clientInfoBusy() {
    var box = document.getElementById('client-info');
    if (!box) return false;
    if (clientInfoDirty) return true;
    var active = document.activeElement;
    if (!active || !box.contains(active)) return false;
    var tag = active.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  }
  function radioFrom(node) {
    if (!node || !node.closest) return null;
    if (node.tagName === 'INPUT' && node.type === 'radio') return node;
    var label = node.closest('label');
    var radio = label ? label.querySelector('input[type="radio"]') : null;
    return radio || null;
  }
  function digitsOnly(el, max) {
    var v = String(el.value || '').replace(/\D/g, '').slice(0, max);
    if (el.value !== v) el.value = v;
  }
  function decimalOnly(el) {
    var v = String(el.value || '').replace(/[^\d.]/g, '');
    var parts = v.split('.');
    if (parts.length > 2) v = parts[0] + '.' + parts.slice(1).join('');
    if (el.value !== v) el.value = v;
  }
  function oneDecimalLimit(el, wholeMax) {
    var v = String(el.value || '').replace(/[^\d.]/g, '');
    var parts = v.split('.');
    var whole = (parts[0] || '').slice(0, wholeMax);
    if (parts.length === 1) v = whole;
    else v = whole + '.' + parts.slice(1).join('').replace(/\./g, '').slice(0, 1);
    if (el.value !== v) el.value = v;
  }
  function oneDecimalText(v) {
    if (v == null || v === '') return '';
    var n = Number(v);
    if (!isFinite(n)) return '';
    return (Math.round(n * 10) / 10).toFixed(1);
  }
  function parseLooseNumber(v) {
    var s = String(v == null ? '' : v).replace(/^\s+|\s+$/g, '');
    if (!s || s === '.') return null;
    if (s.charAt(s.length - 1) === '.') s = s.slice(0, -1);
    if (!s) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }
  function liveWeightBits() {
    var bits = liveMetricBits();
    var m = String(bits.weight || '').match(/^([0-9]+(?:\.[0-9]+)?)\s*(lb|kg)?$/i);
    if (!m) return { value: null, unit: 'lb', text: bits.weight || '' };
    var n = Number(m[1]);
    var unit = (m[2] || 'lb').toLowerCase();
    if (!isFinite(n) || n <= 0) return { value: null, unit: unit, text: bits.weight || '' };
    return { value: n, unit: unit, text: bits.weight || '' };
  }
  function leanMassFrom(weight, fat) {
    if (weight == null || fat == null) return null;
    return weight * (1 - fat / 100);
  }
  function fatGoalDelta(weight, fat, goal) {
    if (weight == null || fat == null || goal == null) return null;
    return weight * (goal - fat) / 100;
  }
  function leanGoalDelta(goalLean, lean) {
    if (goalLean == null || lean == null) return null;
    return goalLean - lean;
  }
  function massDeltaText(delta, unit, kind) {
    if (delta == null || !unit) return '';
    var rounded = Math.round(delta * 10) / 10;
    if (rounded === 0) return kind === 'fat' ? '0.0 ' + unit + ' fat (no change)' : '0.0 ' + unit + ' lean mass (no change)';
    var abs = Math.abs(rounded).toFixed(1);
    if (kind === 'fat') return abs + ' ' + unit + (rounded < 0 ? ' fat reduction' : ' fat increase');
    return abs + ' ' + unit + (rounded < 0 ? ' lean mass reduction' : ' lean mass increase');
  }
  function storedWeightBits() {
    var row = clientInfoRow || {};
    var pounds = lbFromKg(row.weight_kg);
    var n = parseLooseNumber(pounds);
    if (n == null) return { value: null, unit: 'lb' };
    return { value: n, unit: 'lb' };
  }
  function paintBioCalcs() {
    var weight = liveWeightBits();
    var fatEl = document.getElementById('bio-fat');
    var goalFatEl = document.getElementById('bio-goal-fat');
    var leanEl = document.getElementById('bio-lean');
    var goalLeanEl = document.getElementById('bio-goal-lean');
    var fatDeltaEl = document.getElementById('bio-fat-delta');
    var leanDeltaEl = document.getElementById('bio-lean-delta');
    var leanUnitEl = document.getElementById('bio-lean-unit');
    var goalLeanUnitEl = document.getElementById('bio-goal-lean-unit');
    var fat = fatEl ? parseLooseNumber(fatEl.value) : null;
    var goalFat = goalFatEl ? parseLooseNumber(goalFatEl.value) : null;
    var lean = leanMassFrom(weight.value, fat);
    var goalLean = goalLeanEl ? parseLooseNumber(goalLeanEl.value) : null;
    if (leanEl) leanEl.textContent = lean == null ? '' : oneDecimalText(lean);
    if (leanUnitEl) leanUnitEl.textContent = weight.unit;
    if (goalLeanUnitEl) goalLeanUnitEl.textContent = weight.unit;
    if (fatDeltaEl) fatDeltaEl.textContent = massDeltaText(fatGoalDelta(weight.value, fat, goalFat), weight.unit, 'fat');
    if (leanDeltaEl) leanDeltaEl.textContent = massDeltaText(leanGoalDelta(goalLean, lean), weight.unit, 'lean');
  }
  function growNote(el) {
    if (!el) return;
    el.style.height = '44px';
    var next = el.scrollHeight;
    el.style.height = (next > 44 ? next : 44) + 'px';
  }
  function waistHipRatio(w, h) {
    if (String(w).trim() === '' || String(h).trim() === '') return '';
    var wn = Number(w), hn = Number(h);
    if (!isFinite(wn) || !isFinite(hn) || hn === 0) return '';
    return (Math.round((wn / hn) * 100) / 100).toFixed(2);
  }
  function paintRatio() {
    var el = document.getElementById('bio-ratio');
    if (!el) return;
    var w = (document.getElementById('bio-waist') || {}).value || '';
    var hip = (document.getElementById('bio-hip') || {}).value || '';
    el.textContent = waistHipRatio(w, hip);
  }
  function liveMetricBits() {
    var birthday = '';
    var sex = '';
    var height = '';
    var weight = '';
    var bdayEl = document.getElementById('client-birthday');
    if (bdayEl) {
      birthday = bdayEl.tagName === 'INPUT' ? (bdayEl.value || '') : (bdayEl.getAttribute('data-value') || '');
      var sexEl = document.querySelector('#client-metrics input[name="client-sex"]:checked');
      var sexBox = document.getElementById('client-sex');
      sex = sexEl ? sexEl.value : (sexBox ? (sexBox.getAttribute('data-value') || '') : '');
      var ft = (document.getElementById('client-ft') || {}).value || '';
      var inches = (document.getElementById('client-in') || {}).value || '';
      if (String(ft).trim() !== '' || String(inches).trim() !== '') height = heightText(cmFromFtIn(ft, inches));
      var lb = (document.getElementById('client-lb') || {}).value || '';
      if (String(lb).trim() !== '') weight = String(lb).trim() + ' lb';
    } else if (clientInfoRow) {
      birthday = clientInfoRow.birthday || '';
      sex = clientInfoRow.sex || '';
      height = heightText(clientInfoRow.height_cm);
      var pounds = lbFromKg(clientInfoRow.weight_kg);
      if (pounds) weight = pounds + ' lb';
    }
    var age = ageFromBirthday(birthday);
    return {
      age: age == null ? '' : String(age),
      sex: sex === 'male' ? 'Male' : sex === 'female' ? 'Female' : '',
      height: height || '',
      weight: weight || ''
    };
  }
  function syncBioGrid() {
    var host = document.getElementById('bio-metrics');
    if (!host) return;
    var bits = liveMetricBits();
    var values = [bits.age, bits.height, bits.weight, bits.sex];
    var cells = host.querySelectorAll('.client-stat-v');
    for (var i = 0; i < 4 && i < cells.length; i++) cells[i].textContent = values[i];
    paintBioCalcs();
  }
  function syncRecoveryOther() {
    var field = document.getElementById('bio-recovery-other');
    if (!field) return;
    var on = document.querySelector('#client-biometrics [data-seg="recovery"] button.on');
    field.hidden = !(on && on.getAttribute('data-value') === 'other');
  }
  function watchClientInfo() {
    var box = document.getElementById('client-info');
    if (!box || box.getAttribute('data-watch')) return;
    box.setAttribute('data-watch', '1');
    box.addEventListener('input', function (e) {
      touchCard(e.target);
      var t = e.target;
      if (!t) return;
      if (t.id === 'bio-rhr' || t.id === 'bio-vo2' || t.id === 'bio-sys' || t.id === 'bio-dia') digitsOnly(t, 3);
      if (t.id === 'bio-hrr' || t.id === 'bio-hrv') digitsOnly(t, 2);
      if (t.id === 'bio-fat' || t.id === 'bio-goal-fat') oneDecimalLimit(t, 2);
      if (t.id === 'bio-goal-lean') oneDecimalLimit(t, 4);
      if (t.id === 'bio-lfhf') decimalOnly(t);
      if (t.id === 'bio-waist' || t.id === 'bio-hip') oneDecimalLimit(t, 3);
      if (t.id === 'bio-vo2-note') growNote(t);
      if (t.id === 'bio-waist' || t.id === 'bio-hip') paintRatio();
      if (t.id === 'bio-fat' || t.id === 'bio-goal-fat' || t.id === 'bio-goal-lean') paintBioCalcs();
      if (t.id === 'client-birthday' || t.id === 'client-ft' || t.id === 'client-in' || t.id === 'client-lb') syncBioGrid();
    });
    box.addEventListener('change', function (e) {
      touchCard(e.target);
      syncBioGrid();
    });
    var radioCheckedBefore = null;
    function armRadio(e) {
      var radio = radioFrom(e.target);
      radioCheckedBefore = radio && radio.checked ? radio : null;
    }
    box.addEventListener('pointerdown', armRadio);
    box.addEventListener('mousedown', armRadio);
    function clearRadio(radio) {
      if (!radio || radioCheckedBefore !== radio) return;
      radioCheckedBefore = null;
      touchCard(radio);
      setTimeout(function () {
        radio.checked = false;
        syncBioGrid();
      }, 0);
    }
    box.addEventListener('keydown', function (e) {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      var radio = e.target && e.target.type === 'radio' ? e.target : null;
      if (!radio) return;
      radioCheckedBefore = radio.checked ? radio : null;
    });
    box.addEventListener('click', function (e) {
      var pick = e.target.closest && e.target.closest('[data-seg-pick]');
      if (pick && box.contains(pick)) {
        var group = pick.parentNode;
        var was = pick.classList.contains('on');
        var buttons = group.querySelectorAll('button');
        for (var i = 0; i < buttons.length; i++) buttons[i].classList.remove('on');
        if (!was) pick.classList.add('on');
        touchCard(pick);
        syncRecoveryOther();
        return;
      }
      var radio = e.target && e.target.type === 'radio' ? e.target : null;
      if (!radio || radioCheckedBefore !== radio) return;
      e.preventDefault();
      clearRadio(radio);
    });
    box.addEventListener('keyup', function (e) {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      var radio = e.target && e.target.type === 'radio' ? e.target : null;
      clearRadio(radio);
    });
  }
  function foldCardId(id) {
    if (id === 'metrics') return 'client-metrics';
    if (id === 'goals') return 'client-goals';
    return 'client-biometrics';
  }
  function setFold(id, open) {
    openFolds[id] = !!open;
    var card = document.getElementById(foldCardId(id));
    if (!card) return;
    var body = card.querySelector('.client-fold-body');
    var btn = card.querySelector('.client-fold-h');
    if (body) body.hidden = !open;
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (id === 'bio' && !open && !clientAccountView) {
      var resetBio = bioEditMode || cardDirty.bio;
      bioEditMode = false;
      if (resetBio) {
        cardDirty.bio = false;
        syncCardDirty();
        paintClientInfo(true);
      }
    }
    if (open && id === 'bio') {
      growNote(document.getElementById('bio-vo2-note'));
      paintBioCalcs();
    }
  }
  function foldHead(id, title) {
    var open = !!openFolds[id];
    return '<button type="button" class="client-fold-h" data-fold="' + id + '" aria-expanded="' + (open ? 'true' : 'false') + '">' +
      '<span class="name">' + esc(title) + '</span><span class="chev" aria-hidden="true"></span></button>';
  }
  function clientInfoStat(label, value, wrap, extra) {
    return '<div class="client-stat' + (wrap ? ' can-wrap' : '') + '"><span class="client-stat-k">' + esc(label) + '</span> <span class="client-stat-v">' + esc(value) + '</span>' +
      (extra ? '<span class="client-stat-goal">' + esc(extra) + '</span>' : '') + '</div>';
  }
  function fieldText(v) {
    return v == null ? '' : String(v);
  }
  function segHtml(name, options, current, fit) {
    var h = '<div class="seg' + (fit ? ' seg-fit' : '') + '" role="group" data-seg="' + name + '">';
    for (var i = 0; i < options.length; i++) {
      var on = current === options[i][0];
      h += '<button type="button" data-seg-pick="' + name + '" data-value="' + esc(options[i][0]) + '"' + (on ? ' class="on"' : '') + '>' + esc(options[i][1]) + '</button>';
    }
    return h + '</div>';
  }
  function radioRow(name, label, options, current, showLabel, lines, locked) {
    var stacked = !!(lines && lines.length);
    var h = '<div class="client-sex' + (stacked ? ' bio-label-above' : '') + '" role="group" aria-label="' + esc(label) + '">';
    if (showLabel !== false) h += '<span class="client-k">' + esc(label) + '</span>';
    function one(opt) {
      return '<label><input type="radio" name="' + name + '" value="' + esc(opt[0]) + '"' + (current === opt[0] ? ' checked' : '') + (locked ? ' disabled' : '') + '> ' + esc(opt[1]) + '</label>';
    }
    if (!stacked) {
      for (var i = 0; i < options.length; i++) h += one(options[i]);
    } else {
      for (var r = 0; r < lines.length; r++) {
        h += '<div class="bio-radio-line">';
        for (var c = 0; c < lines[r].length; c++) h += one(options[lines[r][c]]);
        h += '</div>';
      }
    }
    return h + '</div>';
  }
  function bioMetricsCells() {
    var row = clientInfoRow || {};
    var age = ageFromBirthday(row.birthday);
    var pounds = lbFromKg(row.weight_kg);
    var bits = {
      age: age == null ? '' : String(age),
      sex: row.sex === 'male' ? 'Male' : row.sex === 'female' ? 'Female' : '',
      height: heightText(row.height_cm) || '',
      weight: pounds ? pounds + ' lb' : ''
    };
    return clientInfoStat('Age', bits.age) + clientInfoStat('Height', bits.height) + clientInfoStat('Weight', bits.weight) + clientInfoStat('Sex', bits.sex);
  }
  function canEditBiometrics(profile) {
    if (clientAccountView) return true;
    if (window.WBProfile && profile && WBProfile.isAdminEmail(profile.email)) return true;
    var id = profile && profile.membership;
    return id === 'trainer' || id === 'master_trainer';
  }
  function bioTrainerNoteText() {
    return 'To be filled out with the help of your trainer.';
  }
  function bioModeSegHtml() {
    if (clientAccountView || !canEditBiometrics(accountProfile)) return '';
    var viewOn = !bioEditMode;
    return '<div class="seg seg-fit" id="bio-mode-seg" role="group" aria-label="Biometrics mode">' +
      '<button type="button" data-bio-mode="view"' + (viewOn ? ' class="on"' : '') + '>View</button>' +
      '<button type="button" data-bio-mode="edit"' + (!viewOn ? ' class="on"' : '') + '>Edit</button></div>';
  }
  function bioShowsOwnEdit() {
    return !clientAccountView && canEditBiometrics(accountProfile) && bioEditMode;
  }
  function savedOnLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
  }
  function joinBits(parts) {
    var out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return out.join(' · ');
  }
  function bioReadHtml(row) {
    row = row || {};
    var pos = { standing: 'Standing', seated: 'Seated', laying: 'Laying' };
    var fat = { skinfold: 'Skinfold', bia: 'Bioelectrical impedance', hydrostatic: 'Hydrostatic' };
    var cardio = '';
    if (row.resting_hr != null && row.resting_hr !== '') {
      cardio += clientInfoStat('Resting Heart Rate', joinBits([String(row.resting_hr) + ' BPM', pos[row.resting_position] || '']));
    }
    if (row.recovery_hr != null && row.recovery_hr !== '') {
      var method = '';
      if (row.recovery_method === 'ymca') method = 'YMCA';
      else if (row.recovery_method === 'other') method = row.recovery_other || 'Other';
      cardio += clientInfoStat('Heart Rate Recovery', joinBits([String(row.recovery_hr) + ' BPM', method]));
    }
    if ((row.hrv != null && row.hrv !== '') || (row.hrv_lfhf != null && row.hrv_lfhf !== '')) {
      var hrvBits = [];
      if (row.hrv != null && row.hrv !== '') {
        if (row.hrv_unit === 'pct') hrvBits.push(String(row.hrv) + '%');
        else if (row.hrv_unit === 'ms') hrvBits.push(String(row.hrv) + ' ms');
        else hrvBits.push(String(row.hrv));
      }
      if (row.hrv_lfhf != null && row.hrv_lfhf !== '') hrvBits.push('LF/HF ' + String(row.hrv_lfhf));
      cardio += clientInfoStat('Heart Rate Variability', hrvBits.join(' · '));
    }
    if (row.vo2 != null && row.vo2 !== '') {
      var vo2 = String(row.vo2);
      if (row.vo2_unit === 'ml') vo2 += ' ml/kg/min';
      else if (row.vo2_unit === 'l') vo2 += ' L/min';
      cardio += clientInfoStat('VO2 Max', joinBits([vo2, row.vo2_note || '']), true);
    }
    var weight = storedWeightBits();
    var viewUnit = weight.unit || row.lean_unit || row.snapshot_weight_unit || 'lb';
    var viewWeight = weight.value;
    if (viewWeight == null && row.snapshot_weight != null && row.snapshot_weight !== '') {
      viewWeight = parseLooseNumber(row.snapshot_weight);
      if (row.snapshot_weight_unit) viewUnit = row.snapshot_weight_unit;
    }
    var bodyFat = parseLooseNumber(row.body_fat);
    var goalFat = parseLooseNumber(row.goal_body_fat);
    var savedLean = parseLooseNumber(row.lean_mass);
    var goalLean = parseLooseNumber(row.goal_lean_mass);
    var calcLean = leanMassFrom(viewWeight, bodyFat);
    var viewLean = calcLean != null ? calcLean : savedLean;
    var bodyExtra = '';
    if (bodyFat != null || goalFat != null) {
      var fatValue = bodyFat == null ? '' : oneDecimalText(bodyFat) + '%';
      var fatGoalLine = '';
      if (goalFat != null) {
        fatGoalLine = 'Goal: ' + oneDecimalText(goalFat) + '%';
        var fatPhrase = massDeltaText(fatGoalDelta(viewWeight, bodyFat, goalFat), viewUnit, 'fat');
        if (fatPhrase) fatGoalLine += ' (' + fatPhrase + ')';
      }
      bodyExtra += clientInfoStat('Body fat %', joinBits([fatValue, fat[row.body_fat_method] || '']), true, fatGoalLine);
    }
    if (viewLean != null || goalLean != null) {
      var leanValue = viewLean == null ? '' : oneDecimalText(viewLean) + (viewUnit ? ' ' + viewUnit : '');
      var leanGoalLine = '';
      if (goalLean != null) {
        leanGoalLine = 'Goal: ' + oneDecimalText(goalLean) + (viewUnit ? ' ' + viewUnit : '');
        var leanPhrase = massDeltaText(leanGoalDelta(goalLean, viewLean), viewUnit, 'lean');
        if (leanPhrase) leanGoalLine += ' (' + leanPhrase + ')';
      }
      bodyExtra += clientInfoStat('Lean body mass', leanValue, true, leanGoalLine);
    }
    if (row.waist != null && row.waist !== '' && row.hip != null && row.hip !== '') {
      var ratio = waistHipRatio(row.waist, row.hip);
      if (ratio) bodyExtra += clientInfoStat('Waist to hip ratio', ratio);
    }
    var heart = '';
    if ((row.systolic != null && row.systolic !== '') || (row.diastolic != null && row.diastolic !== '')) {
      var bp = '';
      if (row.systolic != null && row.systolic !== '' && row.diastolic != null && row.diastolic !== '') bp = row.systolic + ' / ' + row.diastolic + ' mmHg';
      else if (row.systolic != null && row.systolic !== '') bp = String(row.systolic) + ' mmHg';
      else bp = String(row.diastolic) + ' mmHg';
      heart = clientInfoStat('Blood pressure', bp);
    }
    var h = '';
    h += privateNoteHtml('client-bio-private');
    h += '<p class="mute" id="bio-trainer-note">' + bioTrainerNoteText() + '</p>';
    h += bioModeSegHtml();
    h += '<div class="name bio-section">Body Composition</div><div class="client-stats" id="bio-metrics">' + bioMetricsCells() + '</div>';
    if (bodyExtra) h += '<div class="client-stats bio-stack">' + bodyExtra + '</div>';
    if (cardio) h += '<div class="name bio-section">Cardio metrics</div><div class="client-stats bio-stack">' + cardio + '</div>';
    if (heart) h += '<div class="name bio-section">Cardiovascular</div><div class="client-stats bio-stack">' + heart + '</div>';
    if (!clientAccountView) {
      h += '<button type="button" id="bio-close">Close</button>';
      if (canEditBiometrics(accountProfile) && row.saved_at) {
        var savedView = savedOnLabel(row.saved_at);
        if (savedView) h += '<p class="mute" id="bio-saved">Last saved ' + esc(savedView) + '</p>';
      }
    }
    return h;
  }
  function bioFormHtml(row) {
    row = row || {};
    var otherOn = row.recovery_method === 'other';
    var weight = liveWeightBits();
    var fat = parseLooseNumber(row.body_fat);
    var lean = leanMassFrom(weight.value, fat);
    var unit = weight.unit || 'lb';
    var h = '';
    h += privateNoteHtml('client-bio-private');
    h += '<p class="mute" id="bio-trainer-note">' + bioTrainerNoteText() + '</p>';
    h += bioModeSegHtml();
    h += '<div class="name bio-section">Body Composition</div>';
    h += '<div class="client-stats" id="bio-metrics">' + bioMetricsCells() + '</div>';
    h += '<div class="bio-pair">';
    h += '<div class="bio-pair-col"><label for="bio-fat">Body fat %</label><div class="bio-compact"><input id="bio-fat" inputmode="decimal" aria-label="Body fat %" value="' + esc(oneDecimalText(row.body_fat) || fieldText(row.body_fat)) + '"><span>%</span></div></div>';
    h += '<div class="bio-pair-col"><label for="bio-goal-fat">Goal %</label><div class="bio-compact"><input id="bio-goal-fat" inputmode="decimal" aria-label="Goal %" value="' + esc(oneDecimalText(row.goal_body_fat) || fieldText(row.goal_body_fat)) + '"><span>%</span></div></div>';
    h += '</div>';
    h += '<p class="bio-auto" id="bio-fat-delta">' + esc(massDeltaText(fatGoalDelta(weight.value, fat, parseLooseNumber(row.goal_body_fat)), unit, 'fat')) + '</p>';
    h += radioRow('bio-fat-method', 'Method', [['skinfold', 'Skinfold'], ['bia', 'Bioelectrical impedance'], ['hydrostatic', 'Hydrostatic']], row.body_fat_method || '', true, [[0, 1], [2]]);
    h += '<div class="bio-pair bio-mass">';
    h += '<div class="bio-pair-col"><span class="client-k">Lean body mass</span><div class="bio-compact"><div class="bio-ro" id="bio-lean" aria-label="Lean body mass">' + esc(lean == null ? '' : oneDecimalText(lean)) + '</div><span id="bio-lean-unit">' + esc(unit) + '</span></div></div>';
    h += '<div class="bio-pair-col"><label for="bio-goal-lean">Goal lean body mass</label><div class="bio-compact"><input id="bio-goal-lean" inputmode="decimal" aria-label="Goal lean body mass" value="' + esc(oneDecimalText(row.goal_lean_mass) || fieldText(row.goal_lean_mass)) + '"><span id="bio-goal-lean-unit">' + esc(unit) + '</span></div></div>';
    h += '</div>';
    h += '<p class="bio-auto" id="bio-lean-delta">' + esc(massDeltaText(leanGoalDelta(parseLooseNumber(row.goal_lean_mass), lean), unit, 'lean')) + '</p>';
    h += '<span class="client-k">Waist to hip ratio</span><div class="bio-girth">';
    h += '<div class="bio-girth-col"><label for="bio-waist">Waist</label><input id="bio-waist" inputmode="decimal" aria-label="Waist" value="' + esc(fieldText(row.waist)) + '"></div>';
    h += '<div class="bio-girth-col"><label for="bio-hip">Hip</label><input id="bio-hip" inputmode="decimal" aria-label="Hip" value="' + esc(fieldText(row.hip)) + '"></div>';
    h += segHtml('girth', [['in', 'in'], ['cm', 'cm']], row.girth_unit || '', true) + '</div>';
    h += '<div class="bio-ratio"><div class="bio-ratio-col"><span class="client-k">Ratio</span><div class="bio-ro" id="bio-ratio">' + esc(waistHipRatio(row.waist, row.hip)) + '</div></div></div>';
    h += '<div class="name bio-section">Cardio metrics</div>';
    h += '<label for="bio-rhr">Resting Heart Rate</label>';
    h += '<div class="client-measures"><input id="bio-rhr" inputmode="numeric" maxlength="3" aria-label="Resting Heart Rate" value="' + esc(fieldText(row.resting_hr)) + '"><span>BPM</span></div>';
    h += radioRow('bio-position', 'Position', [['standing', 'Standing'], ['seated', 'Seated'], ['laying', 'Laying']], row.resting_position || '', true, [[0, 1, 2]]);
    h += '<label for="bio-hrr">Heart Rate Recovery</label>';
    h += '<div class="client-measures"><input id="bio-hrr" inputmode="numeric" maxlength="2" aria-label="Heart Rate Recovery" value="' + esc(fieldText(row.recovery_hr)) + '"><span>BPM</span></div>';
    h += '<span class="client-k">Method</span>' + segHtml('recovery', [['ymca', 'YMCA'], ['other', 'Other']], row.recovery_method || '');
    h += '<input id="bio-recovery-other" aria-label="Other method" placeholder="Other" value="' + esc(fieldText(row.recovery_other)) + '"' + (otherOn ? '' : ' hidden') + '>';
    h += '<label for="bio-hrv">Heart Rate Variability</label>';
    h += '<div class="client-measures"><input id="bio-hrv" inputmode="numeric" maxlength="2" aria-label="Heart Rate Variability" value="' + esc(fieldText(row.hrv)) + '">';
    h += segHtml('hrv', [['ms', 'ms'], ['pct', '%']], row.hrv_unit || '', true) + '</div>';
    h += '<label for="bio-lfhf">LF/HF ratio</label><input id="bio-lfhf" inputmode="decimal" aria-label="LF/HF ratio" value="' + esc(fieldText(row.hrv_lfhf)) + '">';
    h += '<label for="bio-vo2">VO2 Max</label>';
    h += '<div class="client-measures"><input id="bio-vo2" inputmode="numeric" maxlength="3" aria-label="VO2 Max" value="' + esc(fieldText(row.vo2)) + '">';
    h += segHtml('vo2', [['ml', 'ml/kg/min'], ['l', 'L/min']], row.vo2_unit || '', true) + '</div>';
    h += '<textarea id="bio-vo2-note" rows="1" placeholder="Explain the equipment and method used">' + esc(fieldText(row.vo2_note)) + '</textarea>';
    h += '<div class="name bio-section">Cardiovascular</div>';
    h += '<span class="client-k">Blood pressure</span><div class="bio-bp">';
    h += '<div class="bio-bp-col"><input id="bio-sys" inputmode="numeric" maxlength="3" aria-label="Systolic" value="' + esc(fieldText(row.systolic)) + '"><span class="bio-bp-k">Systolic</span></div>';
    h += '<span class="bio-bp-mid">/</span>';
    h += '<div class="bio-bp-col"><input id="bio-dia" inputmode="numeric" maxlength="3" aria-label="Diastolic" value="' + esc(fieldText(row.diastolic)) + '"><span class="bio-bp-k">Diastolic</span></div>';
    h += '<span class="bio-bp-mid">mmHg</span></div>';
    h += '<button type="button" class="pri" id="client-bio-save">Save</button>';
    if (row.saved_at) {
      var saved = savedOnLabel(row.saved_at);
      if (saved) h += '<p class="mute" id="bio-saved">Last saved ' + esc(saved) + '</p>';
    }
    return h;
  }
  function privateNoteHtml(id) {
    return '<p class="mute client-private-note"' + (id ? ' id="' + id + '"' : '') + '><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg><span>Private to you and your trainer</span></p>';
  }
  // Trainer Client view: if the client's saved info failed to load, the Height,
  // Weight, and Goals controls stay disabled so a Save cannot write blanks over it.
  function trainerInfoWaiting() {
    return clientAccountView && !clientInfoReady;
  }
  function trainerMetricsFormHtml(row) {
    row = row || {};
    var bits = ftInFromCm(row.height_cm);
    var pounds = lbFromKg(row.weight_kg);
    var wait = trainerInfoWaiting() ? ' disabled' : '';
    var birthdayText = window.WBSharing && WBSharing.birthdayDisplay ? WBSharing.birthdayDisplay(row.birthday) : '';
    var sexText = window.WBSharing && WBSharing.sexDisplay ? WBSharing.sexDisplay(row.sex) : '';
    var h = privateNoteHtml('client-info-private');
    h += '<span class="client-k">Birthday</span>';
    h += '<div class="client-ro" id="client-birthday" data-value="' + esc(row.birthday || '') + '">' + esc(birthdayText) + '</div>';
    h += '<span class="client-k">Sex</span>';
    h += '<div class="client-ro client-ro-sex" id="client-sex" data-value="' + esc(row.sex || '') + '">' + esc(sexText) + '</div>';
    h += '<span class="client-k">Height</span><div class="client-measures">';
    h += '<input id="client-ft" inputmode="numeric" aria-label="Feet" value="' + esc(bits.ft) + '"' + wait + '><span>ft</span>';
    h += '<input id="client-in" inputmode="numeric" aria-label="Inches" value="' + esc(bits.inches) + '"' + wait + '><span>in</span></div>';
    h += '<label for="client-lb">Weight</label><div class="client-measures">';
    h += '<input id="client-lb" inputmode="decimal" value="' + esc(pounds) + '"' + wait + '><span>lb</span></div>';
    h += '<button type="button" class="pri" id="client-metrics-save"' + wait + '>Save</button>';
    return h;
  }
  function metricsFormHtml(row, locked) {
    if (clientAccountView) return trainerMetricsFormHtml(row);
    row = row || {};
    var bits = ftInFromCm(row.height_cm);
    var pounds = lbFromKg(row.weight_kg);
    var dis = locked ? ' disabled' : '';
    var h = privateNoteHtml('client-info-private');
    h += '<label for="client-birthday">Birthday</label>';
    h += '<input id="client-birthday" type="date" value="' + esc(row.birthday || '') + '"' + dis + '>';
    h += radioRow('client-sex', 'Sex', [['male', 'Male'], ['female', 'Female']], row.sex || '', true, null, locked);
    h += '<span class="client-k">Height</span><div class="client-measures">';
    h += '<input id="client-ft" inputmode="numeric" aria-label="Feet" value="' + esc(bits.ft) + '"' + dis + '><span>ft</span>';
    h += '<input id="client-in" inputmode="numeric" aria-label="Inches" value="' + esc(bits.inches) + '"' + dis + '><span>in</span></div>';
    h += '<label for="client-lb">Weight</label><div class="client-measures">';
    h += '<input id="client-lb" inputmode="decimal" value="' + esc(pounds) + '"' + dis + '><span>lb</span></div>';
    if (!locked) h += '<button type="button" class="pri" id="client-metrics-save">Save</button>';
    return h;
  }
  function goalsFormHtml(row, locked) {
    row = row || {};
    var chosen = {};
    var dis = (locked || trainerInfoWaiting()) ? ' disabled' : '';
    (row.goals || []).forEach(function (goal) { chosen[goal] = 1; });
    var h = privateNoteHtml('client-goals-private');
    CLIENT_GOALS.forEach(function (goal) {
      h += '<label class="client-goal"><input type="checkbox" name="client-goal" value="' + esc(goal) + '"' + (chosen[goal] ? ' checked' : '') + dis + '> ' + esc(goal) + '</label>';
    });
    h += '<input id="client-other" maxlength="120" aria-label="Other goal" value="' + esc(row.goals_other || '') + '"' + dis + '>';
    if (!locked) h += '<button type="button" class="pri" id="client-goals-save"' + dis + '>Save</button>';
    return h;
  }
  function clientCardsHtml() {
    if (clientAccountView && clientInfoLoading) {
      var spin = window.WBSpinner ? WBSpinner.html({ label: 'Loading client info' }) : '';
      return '<div id="client-info" style="display:flex;justify-content:center;padding:48px 0">' + spin + '</div>';
    }
    var row = clientInfoRow || {};
    var locked = false;
    var h = '<div id="client-info">';
    h += '<div class="card client-fold" id="client-metrics">' + foldHead('metrics', 'Basic metrics');
    h += '<div class="client-fold-body"' + (openFolds.metrics ? '' : ' hidden') + '>' + metricsFormHtml(row, locked) + '</div></div>';
    h += '<div class="card client-fold" id="client-goals">' + foldHead('goals', 'Goals');
    h += '<div class="client-fold-body"' + (openFolds.goals ? '' : ' hidden') + '>' + goalsFormHtml(row, locked) + '</div></div>';
    h += '<div class="card client-fold" id="client-biometrics">' + foldHead('bio', 'Biometrics');
    h += '<div class="client-fold-body"' + (openFolds.bio ? '' : ' hidden') + '>';
    h += (clientAccountView ? canEditBiometrics(accountProfile) : bioShowsOwnEdit()) ? bioFormHtml(clientBioRow) : bioReadHtml(clientBioRow);
    h += '</div></div></div>';
    return h;
  }
  function trainerMetricsPayload() {
    if (!document.getElementById('client-metrics')) return { error: 'Could not save client info.' };
    var ft = (document.getElementById('client-ft') || {}).value || '';
    var inches = (document.getElementById('client-in') || {}).value || '';
    var lb = (document.getElementById('client-lb') || {}).value || '';
    if (ft !== '' && !/^\d+$/.test(String(ft))) return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    if (inches !== '' && !/^\d+(\.\d)?$/.test(String(inches))) return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    var feetN = ft === '' ? 0 : Number(ft);
    var inchN = inches === '' ? 0 : Number(inches);
    if ((ft !== '' || inches !== '') && (feetN < 0 || feetN > 9 || inchN < 0 || inchN > 11.9)) {
      return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    }
    var heightEntered = ft !== '' || inches !== '';
    var totalIn = heightEntered ? (feetN * 12 + inchN) : 0;
    if (heightEntered && (totalIn < 12 || totalIn > 110)) {
      return { error: 'Height must be between 1 ft and 9 ft 2 in.' };
    }
    var pounds = lb === '' ? null : Number(lb);
    if (lb !== '' && (!isFinite(pounds) || pounds < 3 || pounds > 1100)) {
      return { error: 'Weight must be between 3 and 1100 lb.' };
    }
    return {
      error: '',
      fields: {
        heightCm: heightEntered ? cmFromFtIn(ft, inches) : null,
        weightKg: pounds == null ? null : kgFromLb(pounds)
      }
    };
  }
  function metricsPayload() {
    if (!document.getElementById('client-metrics')) return { error: 'Could not save client info.' };
    var birthdayEl = document.getElementById('client-birthday');
    var birthday = birthdayEl && birthdayEl.tagName === 'INPUT' ? (birthdayEl.value || '') : '';
    var sexEl = document.querySelector('#client-metrics input[name="client-sex"]:checked');
    var sex = sexEl ? sexEl.value : '';
    var ft = (document.getElementById('client-ft') || {}).value || '';
    var inches = (document.getElementById('client-in') || {}).value || '';
    var lb = (document.getElementById('client-lb') || {}).value || '';
    if (birthday) {
      var today = new Date();
      var day = today.getFullYear() + '-' + (today.getMonth() < 9 ? '0' : '') + (today.getMonth() + 1) + '-' + (today.getDate() < 10 ? '0' : '') + today.getDate();
      if (birthday > day) return { error: 'Birthday cannot be in the future.' };
    }
    if (sex && sex !== 'male' && sex !== 'female') return { error: 'Choose Male or Female.' };
    if (ft !== '' && !/^\d+$/.test(String(ft))) return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    if (inches !== '' && !/^\d+(\.\d)?$/.test(String(inches))) return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    var feetN = ft === '' ? 0 : Number(ft);
    var inchN = inches === '' ? 0 : Number(inches);
    if ((ft !== '' || inches !== '') && (feetN < 0 || feetN > 9 || inchN < 0 || inchN > 11.9)) {
      return { error: 'Enter feet from 0 to 9 and inches from 0 to 11.9.' };
    }
    var heightEntered = ft !== '' || inches !== '';
    var totalIn = heightEntered ? (feetN * 12 + inchN) : 0;
    if (heightEntered && (totalIn < 12 || totalIn > 110)) {
      return { error: 'Height must be between 1 ft and 9 ft 2 in.' };
    }
    var pounds = lb === '' ? null : Number(lb);
    if (lb !== '' && (!isFinite(pounds) || pounds < 3 || pounds > 1100)) {
      return { error: 'Weight must be between 3 and 1100 lb.' };
    }
    return {
      error: '',
      fields: {
        birthday: birthday || null,
        sex: sex || null,
        heightCm: heightEntered ? cmFromFtIn(ft, inches) : null,
        weightKg: pounds == null ? null : kgFromLb(pounds)
      }
    };
  }
  function goalsPayload() {
    var box = document.getElementById('client-goals');
    if (!box) return { error: 'Could not save client info.' };
    var goals = [];
    var goalBoxes = box.querySelectorAll('input[name="client-goal"]:checked');
    for (var gi = 0; gi < goalBoxes.length; gi++) goals.push(goalBoxes[gi].value);
    var otherOn = goals.indexOf('Other') !== -1;
    var other = otherOn ? String((document.getElementById('client-other') || {}).value || '').replace(/^\s+|\s+$/g, '') : '';
    if (other.length > 120) return { error: 'Other goals can be at most 120 characters.' };
    if (other.indexOf('@') !== -1) return { error: 'Other goals cannot include an email.' };
    return { error: '', fields: { goals: goals, goalsOther: other || null } };
  }
  function storedMetrics() {
    var row = clientInfoRow || {};
    return {
      birthday: row.birthday || null,
      sex: row.sex || null,
      heightCm: row.height_cm == null ? null : row.height_cm,
      weightKg: row.weight_kg == null ? null : row.weight_kg
    };
  }
  function storedGoals() {
    var row = clientInfoRow || {};
    return { goals: row.goals || [], goalsOther: row.goals_other || null };
  }
  function mergeCard(which, partial) {
    var metrics = which === 'metrics' ? partial : storedMetrics();
    var goals = which === 'goals' ? partial : storedGoals();
    return {
      birthday: metrics.birthday,
      sex: metrics.sex,
      heightCm: metrics.heightCm,
      weightKg: metrics.weightKg,
      goals: goals.goals || [],
      goalsOther: goals.goalsOther || null
    };
  }
  function clientInfoBlank(fields) {
    return !fields.birthday && !fields.sex && fields.heightCm == null && fields.weightKg == null && !(fields.goals && fields.goals.length) && !fields.goalsOther;
  }
  function segValue(name) {
    var on = document.querySelector('#client-biometrics [data-seg="' + name + '"] button.on');
    return on ? on.getAttribute('data-value') : '';
  }
  function radioValue(name) {
    var el = document.querySelector('#client-biometrics input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }
  function textValue(id) {
    var el = document.getElementById(id);
    var v = el ? String(el.value || '').replace(/^\s+|\s+$/g, '') : '';
    return v || null;
  }
  function numberValue(id) {
    var v = textValue(id);
    if (v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function decimalOrNull(id) {
    var n = parseLooseNumber(textValue(id));
    if (n == null) return null;
    return Math.round(n * 10) / 10;
  }
  function savedLeanMass() {
    var lean = leanMassFrom(liveWeightBits().value, decimalOrNull('bio-fat'));
    if (lean == null) return null;
    return Math.round(lean * 10) / 10;
  }
  function snapshotWeight() {
    var lb = '';
    var el = document.getElementById('client-lb');
    if (el) lb = String(el.value || '').replace(/^\s+|\s+$/g, '');
    else if (clientInfoRow) lb = lbFromKg(clientInfoRow.weight_kg);
    if (!lb) return { weight: null, unit: null };
    var n = Number(lb);
    if (!isFinite(n) || n <= 0) return { weight: null, unit: null };
    return { weight: n, unit: 'lb' };
  }
  function biometricsPayload() {
    var snap = snapshotWeight();
    var method = segValue('recovery');
    function whole(id) {
      var n = numberValue(id);
      return n == null ? null : Math.round(n);
    }
    return {
      restingHr: whole('bio-rhr'),
      restingPosition: radioValue('bio-position') || null,
      recoveryHr: whole('bio-hrr'),
      recoveryMethod: method || null,
      recoveryOther: method === 'other' ? textValue('bio-recovery-other') : null,
      hrv: whole('bio-hrv'),
      hrvUnit: segValue('hrv') || null,
      hrvLfhf: numberValue('bio-lfhf'),
      vo2: whole('bio-vo2'),
      vo2Unit: segValue('vo2') || null,
      vo2Note: textValue('bio-vo2-note'),
      bodyFat: decimalOrNull('bio-fat'),
      bodyFatMethod: radioValue('bio-fat-method') || null,
      leanMass: savedLeanMass(),
      leanUnit: savedLeanMass() == null ? null : (liveWeightBits().unit || 'lb'),
      goalBodyFat: decimalOrNull('bio-goal-fat'),
      goalLeanMass: decimalOrNull('bio-goal-lean'),
      goalMass: null,
      goalUnit: null,
      goalDirection: null,
      goalKind: null,
      waist: numberValue('bio-waist'),
      hip: numberValue('bio-hip'),
      girthUnit: segValue('girth') || null,
      systolic: whole('bio-sys'),
      diastolic: whole('bio-dia'),
      snapshotWeight: snap.weight,
      snapshotWeightUnit: snap.unit
    };
  }
  function metricsDraft() {
    var birthdayEl = document.getElementById('client-birthday');
    if (!birthdayEl) return null;
    var sexEl = document.querySelector('#client-metrics input[name="client-sex"]:checked');
    var sexBox = document.getElementById('client-sex');
    return {
      birthday: birthdayEl.tagName === 'INPUT' ? (birthdayEl.value || '') : (birthdayEl.getAttribute('data-value') || ''),
      sex: sexEl ? sexEl.value : (sexBox ? (sexBox.getAttribute('data-value') || '') : ''),
      ft: (document.getElementById('client-ft') || {}).value || '',
      inches: (document.getElementById('client-in') || {}).value || '',
      lb: (document.getElementById('client-lb') || {}).value || ''
    };
  }
  function applyMetricsDraft(draft) {
    if (!draft || !document.getElementById('client-birthday')) return;
    var birthdayEl = document.getElementById('client-birthday');
    if (birthdayEl.tagName === 'INPUT') birthdayEl.value = draft.birthday;
    document.getElementById('client-ft').value = draft.ft;
    document.getElementById('client-in').value = draft.inches;
    document.getElementById('client-lb').value = draft.lb;
    var radios = document.querySelectorAll('#client-metrics input[name="client-sex"]');
    for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === draft.sex;
  }
  function goalsDraft() {
    var box = document.getElementById('client-goals');
    if (!box) return null;
    var goals = [];
    var chosen = box.querySelectorAll('input[name="client-goal"]:checked');
    for (var i = 0; i < chosen.length; i++) goals.push(chosen[i].value);
    return { goals: goals, other: (document.getElementById('client-other') || {}).value || '' };
  }
  function applyGoalsDraft(draft) {
    if (!draft) return;
    var boxes = document.querySelectorAll('#client-goals input[name="client-goal"]');
    for (var i = 0; i < boxes.length; i++) boxes[i].checked = draft.goals.indexOf(boxes[i].value) !== -1;
    var other = document.getElementById('client-other');
    if (other) other.value = draft.other;
  }
  function bioDraft() {
    if (!document.getElementById('bio-rhr')) return null;
    var values = {};
    var ids = ['bio-rhr', 'bio-hrr', 'bio-recovery-other', 'bio-hrv', 'bio-lfhf', 'bio-vo2', 'bio-vo2-note', 'bio-fat', 'bio-goal-fat', 'bio-goal-lean', 'bio-waist', 'bio-hip', 'bio-sys', 'bio-dia'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) values[ids[i]] = el.value || '';
    }
    var radios = {};
    var names = ['bio-position', 'bio-fat-method'];
    for (var r = 0; r < names.length; r++) {
      var on = document.querySelector('#client-biometrics input[name="' + names[r] + '"]:checked');
      radios[names[r]] = on ? on.value : '';
    }
    var segs = {};
    var segNames = ['recovery', 'hrv', 'vo2', 'girth'];
    for (var s = 0; s < segNames.length; s++) {
      var btn = document.querySelector('#client-biometrics [data-seg="' + segNames[s] + '"] button.on');
      segs[segNames[s]] = btn ? btn.getAttribute('data-value') : '';
    }
    return { values: values, radios: radios, segs: segs };
  }
  function applyBioDraft(draft) {
    if (!draft || !document.getElementById('bio-rhr')) return;
    var ids = Object.keys(draft.values);
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) el.value = draft.values[ids[i]];
    }
    var names = Object.keys(draft.radios);
    for (var r = 0; r < names.length; r++) {
      var radios = document.querySelectorAll('#client-biometrics input[name="' + names[r] + '"]');
      for (var j = 0; j < radios.length; j++) radios[j].checked = radios[j].value === draft.radios[names[r]];
    }
    var segNames = Object.keys(draft.segs);
    for (var s = 0; s < segNames.length; s++) {
      var buttons = document.querySelectorAll('#client-biometrics [data-seg="' + segNames[s] + '"] button');
      for (var b = 0; b < buttons.length; b++) {
        if (draft.segs[segNames[s]] && buttons[b].getAttribute('data-value') === draft.segs[segNames[s]]) buttons[b].classList.add('on');
        else buttons[b].classList.remove('on');
      }
    }
    syncRecoveryOther();
    paintRatio();
    paintBioCalcs();
  }
  function paintClientInfo(force) {
    var host = document.getElementById('client-info');
    if (!host) return;
    if (!force && clientInfoBusy()) return;
    var keepMetrics = metricsDraft();
    var keepGoals = goalsDraft();
    var keepBio = bioDraft();
    host.outerHTML = clientCardsHtml();
    if (cardDirty.metrics) applyMetricsDraft(keepMetrics);
    if (cardDirty.goals) applyGoalsDraft(keepGoals);
    if (cardDirty.bio) applyBioDraft(keepBio);
    syncCardDirty();
    watchClientInfo();
    growNote(document.getElementById('bio-vo2-note'));
    paintRatio();
    syncBioGrid();
    paintBioCalcs();
  }
  function showClientInfoError(message, id) {
    id = id || 'client-info-err';
    var fold = id === 'client-goals-err' ? 'goals' : id === 'client-bio-err' ? 'bio' : 'metrics';
    setFold(fold, true);
    var err = document.getElementById(id);
    if (!err) {
      var host = document.getElementById(foldCardId(fold));
      var body = host && host.querySelector('.client-fold-body');
      if (!body) return;
      err = document.createElement('p');
      err.className = 'errs';
      err.id = id;
      var btn = body.querySelector('button.pri');
      if (btn) body.insertBefore(err, btn);
      else body.appendChild(err);
    }
    err.hidden = false;
    err.textContent = message;
  }
  function dropClientInfoLoads() {
    clientInfoLoadGen++;
  }
  function savedInfoRow(saved, fields, which) {
    var prev = clientInfoRow || {};
    function col(key, fallback) {
      if (saved && saved[key] !== undefined) return saved[key];
      return fallback;
    }
    if (which === 'metrics') {
      return {
        userId: clientInfoUser,
        birthday: col('birthday', clientAccountView ? (prev.birthday || null) : (fields.birthday || null)),
        sex: col('sex', clientAccountView ? (prev.sex || null) : (fields.sex || null)),
        height_cm: col('height_cm', fields.heightCm == null ? null : fields.heightCm),
        weight_kg: col('weight_kg', fields.weightKg == null ? null : fields.weightKg),
        goals: col('goals', prev.goals || []) || [],
        goals_other: col('goals_other', prev.goals_other || null)
      };
    }
    return {
      userId: clientInfoUser,
      birthday: col('birthday', prev.birthday || null),
      sex: col('sex', prev.sex || null),
      height_cm: col('height_cm', prev.height_cm == null ? null : prev.height_cm),
      weight_kg: col('weight_kg', prev.weight_kg == null ? null : prev.weight_kg),
      goals: col('goals', fields.goals || []) || [],
      goals_other: col('goals_other', fields.goalsOther || null)
    };
  }
  function finishClientInfoWrite(saveGen, uid, row, which) {
    if (saveGen !== clientInfoSaveGen || uid !== clientInfoUser) return;
    dropClientInfoLoads();
    clientInfoRow = row;
    clientInfoReady = true;
    clientInfoEditing = false;
    if (which) cardDirty[which] = false;
    syncCardDirty();
    clientInfoSaving = false;
    if (hashPage() !== 'account') return;
    // Close only the card that just saved. A failed save never reaches here.
    // Trainer Client view keeps the fold open so the refreshed values stay visible.
    if (which && !clientAccountView) openFolds[which] = false;
    paintClientInfo(true);
    syncBioGrid();
  }
  function cardPayload(which, fields) {
    var payload = { part: which };
    if (which === 'metrics') {
      payload.birthday = fields.birthday;
      payload.sex = fields.sex;
      payload.heightCm = fields.heightCm;
      payload.weightKg = fields.weightKg;
    } else {
      payload.goals = fields.goals || [];
      payload.goalsOther = fields.goalsOther || null;
    }
    return payload;
  }
  function cardFieldsBlank(which, fields) {
    if (which === 'goals') return !(fields.goals && fields.goals.length) && !fields.goalsOther;
    return !fields.birthday && !fields.sex && fields.heightCm == null && fields.weightKg == null;
  }
  function cardStoredBlank(which, row) {
    if (!row) return true;
    if (which === 'goals') return !(row.goals && row.goals.length) && !row.goals_other;
    return !row.birthday && !row.sex && row.height_cm == null && row.weight_kg == null;
  }
  function markClientInfoSaving(which, on) {
    clientInfoSaving = !!on;
    var btn = document.getElementById(which === 'goals' ? 'client-goals-save' : 'client-metrics-save');
    if (btn) btn.disabled = !!on;
    var body = document.querySelector('#' + foldCardId(which) + ' .client-fold-body');
    if (body) body.style.pointerEvents = on ? 'none' : '';
  }
  function writeCard(which, fields, errId) {
    if (clientAccountView) return writeTrainerCard(which, fields, errId);
    if (!window.WBAuth || !WBAuth.saveClientInfo) return showClientInfoError('Could not save client info.', errId);
    var saveGen = ++clientInfoSaveGen;
    dropClientInfoLoads();
    var uid = clientInfoUser;
    openFolds[which] = true;
    WBAuth.saveClientInfo(cardPayload(which, fields)).then(function (row) {
      finishClientInfoWrite(saveGen, uid, savedInfoRow(row || {}, fields, which), which);
    }, function (err) {
      if (saveGen !== clientInfoSaveGen || uid !== clientInfoUser || hashPage() !== 'account') return;
      showClientInfoError((err && err.message) || 'Could not save client info.', errId);
    });
  }
  function writeTrainerCard(which, fields, errId) {
    if (!window.WBAuth || !WBAuth.trainerSaveClientInfo) return showClientInfoError('Could not save client info.', errId);
    var clientId = accountClientId();
    if (!clientId) return showClientInfoError('Could not save client info.', errId);
    if (!clientInfoReady || clientInfoSaving) return;
    var payload = which === 'goals'
      ? { goals: fields.goals || [], goals_other: fields.goalsOther || null }
      : { height_cm: fields.heightCm == null ? null : fields.heightCm, weight_kg: fields.weightKg == null ? null : fields.weightKg };
    var saveGen = ++clientInfoSaveGen;
    dropClientInfoLoads();
    var uid = clientInfoUser;
    openFolds[which] = true;
    markClientInfoSaving(which, true);
    WBAuth.trainerSaveClientInfo(clientId, payload).then(function (row) {
      // A finish from a client the trainer has since left must not touch the new client's lock.
      if (saveGen !== clientInfoSaveGen || uid !== clientInfoUser) return;
      finishClientInfoWrite(saveGen, uid, savedInfoRow(row || {}, fields, which), which);
    }, function (err) {
      if (saveGen !== clientInfoSaveGen || uid !== clientInfoUser) return;
      markClientInfoSaving(which, false);
      if (hashPage() !== 'account') return;
      showClientInfoError((err && err.message) || 'Could not save client info.', errId);
    });
  }
  function saveBlankCard(which, errId) {
    if (!clientInfoReady || !clientInfoRow || cardStoredBlank(which, clientInfoRow)) return;
    var empty = which === 'goals'
      ? { goals: [], goalsOther: null }
      : { birthday: null, sex: null, heightCm: null, weightKg: null };
    writeCard(which, empty, errId);
  }
  function saveClientCard(which) {
    if (clientInfoSaving) return;
    var parsed = which === 'goals' ? goalsPayload() : (clientAccountView ? trainerMetricsPayload() : metricsPayload());
    var errId = which === 'goals' ? 'client-goals-err' : 'client-info-err';
    if (parsed.error) return showClientInfoError(parsed.error, errId);
    if (clientAccountView) {
      // Never save before the stored values are loaded; the blank form would wipe them.
      if (!clientInfoReady) return;
      if (which === 'metrics' && parsed.fields.heightCm == null && parsed.fields.weightKg == null
          && clientInfoRow && clientInfoRow.height_cm == null && clientInfoRow.weight_kg == null) return;
      if (which === 'goals' && cardFieldsBlank('goals', parsed.fields)
          && (!clientInfoRow || cardStoredBlank('goals', clientInfoRow))) return;
      return writeCard(which, parsed.fields, errId);
    }
    if (cardFieldsBlank(which, parsed.fields)) return saveBlankCard(which, errId);
    writeCard(which, parsed.fields, errId);
  }
  function saveBiometricsFromForm() {
    if (!canEditBiometrics(accountProfile)) return;
    if (!window.WBAuth || !WBAuth.saveBiometrics) return showClientInfoError('Could not save biometrics.', 'client-bio-err');
    var owner = clientAccountView ? accountClientId() : '';
    if (clientAccountView && !owner) return showClientInfoError('Could not save biometrics.', 'client-bio-err');
    var fields = biometricsPayload();
    var saveGen = ++clientBioSaveGen;
    var uid = clientInfoUser;
    openFolds.bio = true;
    var write = owner ? WBAuth.saveBiometrics(fields, owner) : WBAuth.saveBiometrics(fields);
    write.then(function (row) {
      if (saveGen !== clientBioSaveGen || uid !== clientInfoUser) return;
      clientBioRow = row || null;
      cardDirty.bio = false;
      bioEditMode = false;
      syncCardDirty();
      if (hashPage() !== 'account') return;
      // Close Biometrics after the save lands, including a trainer saving a client's card.
      openFolds.bio = false;
      paintClientInfo(true);
    }, function (err) {
      if (saveGen !== clientBioSaveGen || uid !== clientInfoUser || hashPage() !== 'account') return;
      showClientInfoError((err && err.message) || 'Could not save biometrics.', 'client-bio-err');
    });
  }
  function loadClientInfo() {
    if (!window.WBAuth || !WBAuth.clientInfo) return;
    var token = routeToken;
    var uid = clientInfoUser;
    var gen = ++clientInfoLoadGen;
    var saveAt = clientInfoSaveGen;
    var bioAt = clientBioSaveGen;
    var infoP = Promise.resolve().then(function () { return WBAuth.clientInfo(accountClientId() || undefined); });
    var bioP = WBAuth.biometrics ? Promise.resolve().then(function () { return WBAuth.biometrics(accountClientId() || undefined); }) : Promise.resolve(null);
    Promise.all([
      infoP.then(function (row) { return { ok: true, row: row }; }, function () { return { ok: false }; }),
      bioP.then(function (row) { return row || null; }, function () { return clientBioRow; })
    ]).then(function (pair) {
      if (gen !== clientInfoLoadGen || token !== routeToken || uid !== clientInfoUser) return;
      var infoFresh = saveAt === clientInfoSaveGen;
      var bioFresh = bioAt === clientBioSaveGen;
      if (!infoFresh && !bioFresh) return;
      var info = pair[0];
      // While the spinner is up the cards are not on the page, so this first load
      // always paints, whether it succeeded or failed.
      var firstLoad = clientAccountView && clientInfoLoading;
      if (!firstLoad && hashPage() === 'account' && clientInfoBusy()) {
        if (infoFresh && info.ok && info.row) clientInfoRow = Object.assign({ userId: uid }, info.row);
        if (bioFresh && pair[1]) clientBioRow = pair[1];
        return;
      }
      if (infoFresh && !info.ok) {
        if (clientInfoRow && (!clientInfoRow.userId || clientInfoRow.userId === uid)) {
          if (firstLoad) clientInfoLoading = false;
          if (hashPage() === 'account') paintClientInfo(true);
          return;
        }
        if (firstLoad) clientInfoLoading = false;
        if (hashPage() !== 'account') return;
        clientInfoRow = null;
        if (bioFresh) clientBioRow = pair[1];
        paintClientInfo(true);
        showClientInfoError('Could not load client info.');
        return;
      }
      if (firstLoad) clientInfoLoading = false;
      if (infoFresh) {
        clientInfoRow = info.row ? Object.assign({ userId: uid }, info.row) : null;
        clientInfoReady = true;
      }
      if (bioFresh) clientBioRow = pair[1];
      clientInfoEditing = false;
      if (infoFresh && bioFresh) clearCardDirty();
      if (hashPage() !== 'account') return;
      paintClientInfo(true);
    });
  }
  function planTierOf(profile) {
    var ent = window.WBMembership ? WBMembership.entitlements(profile) : null;
    var tier = ent && ent.active ? ent.tier : null;
    if (!tier && profile && profile.intended_plan && window.WBMembership) tier = WBMembership.tier(profile.intended_plan);
    return tier;
  }
  function planStatusLine(profile) {
    var paid = stripePaid(profile);
    var tier = planTierOf(profile);
    var activePaid = !!(window.WBMembership && WBMembership.activePaidPlan && WBMembership.activePaidPlan(profile));
    var name = 'Free';
    var detail = '';
    if (profile && profile.complimentary === true) {
      name = tier ? tier.name : 'Complimentary';
      detail = tier ? 'Complimentary' : '';
    } else if (tier && tier.id === 'free_client') {
      name = tier.name;
      detail = 'Free';
    } else if (profile && profile.billing_status === 'trialing' && !trialEndedLocally && window.WBMembership && WBMembership.trialStatusLine) {
      var trialLine = WBMembership.trialStatusLine(profile);
      if (trialLine) return trialLine;
      name = tier ? tier.name : 'Trainer';
      detail = '2-week free trial';
    } else if (profile && profile.billing_status === 'trialing' && trialEndedLocally) {
      // The trial was ended but the charge failed; never show a monthly price as if it succeeded.
      return (tier ? tier.name : 'Trainer') + ' · Trial ended';
    } else if (tier && tier.paysInApp && (paid || activePaid)) {
      name = tier.name;
      var price = window.WBMembership && WBMembership.payable ? WBMembership.payable(tier, chargedBeta(profile)) : null;
      if (price && price.label) detail = price.label + ' / month';
      else if (tier.priceLabel) detail = tier.priceLabel + ' / month';
    } else if (tier) {
      name = tier.name;
    }
    var line = detail ? (name + ' · ' + detail) : name;
    var ends = (paid || activePaid) && profile && profile.complimentary !== true && window.WBMembership && WBMembership.planEndsLabel
      ? WBMembership.planEndsLabel(profile.cancel_at) : '';
    if (ends) line += ' · ' + ends;
    return line;
  }
  function settingsIcon(kind) {
    if (kind === 'book') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M12 6.2C10.4 5 8.4 4.4 6 4.4H4.5v13.2H6c2.4 0 4.4.6 6 1.8 1.6-1.2 3.6-1.8 6-1.8h1.5V4.4H18c-2.4 0-4.4.6-6 1.8z"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 6.2v13.2"/></svg>';
    if (kind === 'sun') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 3.4v2.2M12 18.4v2.2M3.4 12h2.2M18.4 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18"/></svg>';
    if (kind === 'card') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><rect x="3.2" y="6.2" width="17.6" height="11.6" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" d="M3.2 10.2h17.6"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M6.4 14.8h4.4"/></svg>';
    if (kind === 'down') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M12 4.2v10.2M8 10.6l4 4 4-4M5 19.2h14"/></svg>';
    if (kind === 'trash') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M5 7.4h14M9.4 7.4V5.4h5.2v2M7.8 7.4l.7 11.4h7l.7-11.4"/></svg>';
    if (kind === 'shield') return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M12 3.2 5.4 6v5.3c0 4.2 2.7 7.3 6.6 8.5 3.9-1.2 6.6-4.3 6.6-8.5V6L12 3.2z"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="m8.7 12.1 2.2 2.2 4.5-4.6"/></svg>';
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M14 5h5v5M19 5l-8 8M10 6H6.6A1.6 1.6 0 0 0 5 7.6v9.8A1.6 1.6 0 0 0 6.6 19h9.8a1.6 1.6 0 0 0 1.6-1.6V14"/></svg>';
  }
  function settingsRow(id, icon, title, subtitle, extra, tag) {
    var icoClass = icon === 'trash' ? 'settings-ico soft' : 'settings-ico';
    return '<' + tag + (tag === 'button' ? ' type="button"' : '') + ' class="settings-row" id="' + id + '">' +
      '<span class="' + icoClass + '" aria-hidden="true">' + settingsIcon(icon) + '</span>' +
      '<span class="grow"><span class="name">' + esc(title) + '</span><span class="mute" id="' + id + '-line">' + esc(subtitle) + '</span></span>' +
      extra + '</' + tag + '>';
  }
  function soonPill() {
    return '<span class="pill settings-soon">Coming soon</span>';
  }
  function trialPromptHtml() {
    var h = '<div class="trial-prompt" id="trial-prompt">';
    h += '<p>Become one of the first 100 at the lifetime Beta price.</p>';
    h += '<p class="trial-spots">Spots are first-come when payment clears.</p>';
    h += '<button type="button" class="pri" id="trial-end-now">End trial &amp; pay now</button>';
    h += '</div>';
    return h;
  }
  function accountSettingsHtml(profile) {
    var h = '<div class="settings-page" id="account-settings">';
    h += settingsRow('settings-plan', 'book', 'Plan', planStatusLine(profile),
      '<a href="#/subscriptions" id="settings-upgrade" class="settings-upgrade">Change subscription</a>', 'div');
    if (profile && profile.billing_status === 'trialing' && !trialEndedLocally) h += trialPromptHtml();
    h += settingsRow('settings-appearance', 'sun', 'Appearance', 'Switch between light and dark mode', soonPill(), 'div');
    if (stripePaid(profile)) {
      h += settingsRow('account-billing', 'card', 'Manage billing', 'Payment method, invoices, and plan billing',
        '<span class="settings-ext" aria-hidden="true">' + settingsIcon('ext') + '</span>', 'button');
    }
    h += '<a class="settings-row" id="settings-rules" href="guidelines.html">' +
      '<span class="settings-ico" aria-hidden="true">' + settingsIcon('shield') + '</span>' +
      '<span class="grow"><span class="name">Community Rules</span><span class="mute" id="settings-rules-line">Rules for Trainer Hub and Messages</span></span>' +
      '<span class="settings-chev" aria-hidden="true">›</span></a>';
    h += settingsRow('settings-download', 'down', 'Download my data', 'Export a copy of your account and training data',
      '<span class="settings-chev" aria-hidden="true">›</span>', 'button');
    h += settingsRow('settings-delete', 'trash', 'Delete account', 'Permanently wipe your data and close your account',
      '<span class="settings-chev" aria-hidden="true">›</span>', 'button');
    h += '</div>';
    return h;
  }
  function openAccountBilling(e) {
    if (e && e.preventDefault) e.preventDefault();
    var link = document.getElementById('account-billing');
    if (link && link.getAttribute('aria-busy') === 'true') return;
    if (link) {
      link.setAttribute('aria-busy', 'true');
      if (window.WBSpinner && !link.querySelector('.face-spin')) link.insertAdjacentHTML('beforeend', WBSpinner.html({ size: 'sm' }));
    }
    var run = WBAuth.openBilling ? WBAuth.openBilling() : Promise.reject(new Error('The billing page could not be opened.'));
    function clearBillingBusy() {
      if (!link) return;
      link.removeAttribute('aria-busy');
      var spin = link.querySelector('.face-spin');
      if (spin) spin.remove();
    }
    function showBillingError(msg) {
      clearBillingBusy();
      var old = document.getElementById('plan-note');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var host = document.getElementById('account-settings') || document.getElementById('account-billing');
      if (!host) return;
      host.insertAdjacentHTML('afterbegin', '<div class="errs" id="plan-note">' + esc(msg) + '</div>');
    }
    Promise.resolve(run).then(function (url) {
      var safe = billingUrl(url);
      if (!safe) {
        showBillingError('The billing page could not be opened.');
        return;
      }
      clearBillingBusy();
      location.assign(safe);
    }, function (err) {
      showBillingError((err && err.message) || 'The billing page could not be opened.');
    });
  }
  function renderAccountSettings() {
    titleEl.textContent = 'Account settings';
    backBtn.hidden = false;
    app.innerHTML = '<p class="mute">Loading…</p>';
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    var requested = location.hash;
    var token = routeToken;
    var pending = WBAuth.session ? WBAuth.session() : Promise.resolve(null);
    Promise.resolve(pending).then(function (session) {
      if (token !== routeToken || !accountSettingsPage() || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      var profileP = WBAuth.profile ? WBAuth.profile() : Promise.resolve(cachedProfile);
      return Promise.resolve(profileP).then(function (profile) {
        if (token !== routeToken || !accountSettingsPage() || location.hash !== requested) return;
        if (profile) cachedProfile = profile;
        drawAccountSettings(profile || cachedProfile || {});
      }, function () {
        if (token !== routeToken || !accountSettingsPage() || location.hash !== requested) return;
        drawAccountSettings(cachedProfile || {});
      });
    }).catch(function () {
      if (token === routeToken && accountSettingsPage()) go('#/signin');
    });
  }
  function drawAccountSettings(profile) {
    if (!accountSettingsPage()) return;
    if (profile && profile.billing_status !== 'trialing') trialEndedLocally = false;
    titleEl.textContent = 'Account settings';
    backBtn.hidden = false;
    if (profile) cachedProfile = profile;
    app.innerHTML = accountSettingsHtml(profile || {});
    syncChrome();
    app.oninput = null;
    app.onchange = null;
    app.onclick = function (e) {
      if (e.target && e.target.closest && e.target.closest('#trial-end-now')) return endTrialAndPay(profile || {});
      if (e.target && e.target.closest && e.target.closest('#account-billing')) return openAccountBilling(e);
      if (e.target && e.target.closest && e.target.closest('#settings-download')) return openDownloadData(profile || {});
      if (e.target && e.target.closest && e.target.closest('#settings-delete')) return openDeleteAccount(profile || {});
    };
  }
  var trialEndBusy = false;
  function endTrialAndPay(profile) {
    var btn = document.getElementById('trial-end-now');
    if (trialEndBusy || (btn && btn.getAttribute('aria-busy') === 'true')) return;
    trialEndBusy = true;
    if (btn) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      if (window.WBSpinner && !btn.querySelector('.face-spin')) btn.insertAdjacentHTML('beforeend', WBSpinner.html({ size: 'sm' }));
    }
    function clearBusy() {
      trialEndBusy = false;
      var live = document.getElementById('trial-end-now');
      if (!live) return;
      live.disabled = false;
      live.removeAttribute('aria-busy');
      var spin = live.querySelector('.face-spin');
      if (spin) spin.remove();
    }
    function showTrialPayError(msg) {
      clearBusy();
      var old = document.getElementById('plan-note');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var host = document.getElementById('trial-prompt') || document.getElementById('account-settings');
      if (!host) return;
      host.insertAdjacentHTML('afterbegin', '<div class="errs" id="plan-note">' + esc(msg) + '</div>');
    }
    var run = WBAuth.endTrialNow ? WBAuth.endTrialNow() : Promise.reject(new Error('That plan could not be changed.'));
    Promise.resolve(run).then(function (out) {
      if (!accountSettingsPage()) { trialEndBusy = false; return; }
      if (!out || out.status === 'payment_failed') {
        var trialEnded = !!(out && out.trial_ended === true);
        showTrialPayError(trialEnded
          ? "Your payment didn't go through. Your trial has ended."
          : "Your payment didn't go through. Your trial is still active.");
        if (trialEnded) { trialEndedLocally = true; refreshEndedTrialSettings(); }
        return;
      }
      if (out.status === 'requires_action') {
        var safe = billingUrl(out.url);
        if (!safe) {
          showTrialPayError('That plan could not be changed.');
          return;
        }
        location.assign(safe);
        return;
      }
      if (out.status !== 'ok') {
        showTrialPayError('That plan could not be changed.');
        return;
      }
      var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(profile);
      Promise.resolve(read).then(function (fresh) {
        trialEndBusy = false;
        if (fresh) noteProfile(fresh);
        drawAccountSettings(fresh || profile || {});
      }, function () {
        trialEndBusy = false;
        drawAccountSettings(profile || {});
      });
    }, function (err) {
      if (!accountSettingsPage()) { trialEndBusy = false; return; }
      showTrialPayError((err && err.message) || 'That plan could not be changed.');
    });
  }
  // After a failed "End trial & pay now" charge the trial is already over, so
  // reload Account settings to show the plan as it is now.
  var trialEndedLocally = false;
  function refreshEndedTrialSettings() {
    var read = WBAuth.profile ? WBAuth.profile() : Promise.resolve(null);
    Promise.resolve(read).then(function (fresh) {
      if (!fresh || !accountSettingsPage()) return;
      noteProfile(fresh);
      var note = document.getElementById('plan-note');
      var html = note ? note.outerHTML : '';
      drawAccountSettings(fresh);
      var host = document.getElementById('trial-prompt') || document.getElementById('account-settings');
      if (html && host && !document.getElementById('plan-note')) host.insertAdjacentHTML('afterbegin', html);
    }, function () {});
  }
  var downloadBusy = false;
  var downloadToken = 0;
  function localExportData() {
    var stored = null;
    try {
      if (window.WB && WB.load) stored = WB.load(localStorage);
    } catch (e) { stored = null; }
    if (!stored) {
      try {
        var raw = localStorage.getItem('wb.data.v1');
        stored = raw ? JSON.parse(raw) : null;
      } catch (e2) { stored = null; }
    }
    stored = stored || {};
    var live = data || {};
    var liveReady = Array.isArray(live.workouts) || Array.isArray(live.programs) || Array.isArray(live.sessions);
    function list(key) {
      if (liveReady && Array.isArray(live[key])) return live[key];
      return Array.isArray(stored[key]) ? stored[key] : [];
    }
    var drops = live.programDrops || stored.programDrops || {};
    return {
      workouts: list('workouts'),
      sessions: list('sessions'),
      programs: list('programs'),
      programDrops: drops && typeof drops === 'object' ? drops : {}
    };
  }
  function closeDownloadData() {
    if (downloadBusy) return;
    var sheet = document.getElementById('download-data-sheet');
    if (sheet) sheet.remove();
  }
  function showDownloadError(msg) {
    var host = document.querySelector('#download-data-sheet .pv-sheet-card');
    if (!host) return;
    var old = document.getElementById('download-data-err');
    if (old) old.remove();
    var go = document.getElementById('download-data-go');
    var html = '<p class="errs" id="download-data-err">' + esc(msg) + '</p>';
    if (go) go.insertAdjacentHTML('beforebegin', html);
    else host.insertAdjacentHTML('beforeend', html);
  }
  function paintDownloadSheet(profile) {
    if (!accountSettingsPage() || !window.WBDownload) return;
    var old = document.getElementById('download-data-sheet');
    if (old) old.remove();
    app.insertAdjacentHTML('beforeend', WBDownload.sheetHtml(profile || {}));
    var sheet = document.getElementById('download-data-sheet');
    if (!sheet) return;
    if (window.WBSheetDrag) WBSheetDrag.bind(sheet, closeDownloadData);
    sheet.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'download-data-sheet') closeDownloadData();
    });
    sheet.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('#download-data-cancel')) return closeDownloadData();
      if (e.target && e.target.closest && e.target.closest('#download-data-go')) return submitDownload();
    });
  }
  function openDownloadData(profile) {
    if (document.getElementById('download-data-sheet') || downloadBusy) return;
    paintDownloadSheet(profile || {});
  }
  function submitDownload() {
    if (downloadBusy || !window.WBDownload) return;
    downloadBusy = true;
    var token = ++downloadToken;
    var sheet = document.getElementById('download-data-sheet');
    var btn = document.getElementById('download-data-go');
    var cancel = document.getElementById('download-data-cancel');
    var oldErr = document.getElementById('download-data-err');
    if (oldErr) oldErr.remove();
    if (sheet) sheet.classList.add('is-busy');
    if (cancel) cancel.disabled = true;
    if (btn) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.innerHTML = window.WBSpinner ? WBSpinner.html({ label: 'Preparing download' }) : 'Preparing…';
    }
    var run = WBDownload.collect({
      auth: WBAuth,
      local: localExportData,
      now: new Date()
    });
    Promise.resolve(run).then(function (bundle) {
      var saved = WBDownload.saveZip(bundle);
      if (saved === false) throw new Error('Could not download your data.');
      if (token !== downloadToken) return;
      downloadBusy = false;
      var open = document.getElementById('download-data-sheet');
      if (open) open.remove();
    }).catch(function (err) {
      if (token !== downloadToken) return;
      downloadBusy = false;
      var open = document.getElementById('download-data-sheet');
      var go = document.getElementById('download-data-go');
      var stop = document.getElementById('download-data-cancel');
      if (open) open.classList.remove('is-busy');
      if (stop) stop.disabled = false;
      if (go) {
        go.disabled = false;
        go.removeAttribute('aria-busy');
        go.textContent = 'Download .zip';
      }
      showDownloadError((err && err.message) || 'Could not load your data for download.');
    });
  }
  var deleteBusy = false;
  function deleteNoteInput(profile) {
    var membership = profile && profile.membership;
    return {
      paidStripe: stripePaid(profile),
      betaLocked: !!(profile && profile.beta_locked === true),
      trainer: membership === 'trainer' || membership === 'master_trainer'
    };
  }
  function closeDeleteAccount() {
    if (deleteBusy) return;
    var sheet = document.getElementById('delete-account-sheet');
    if (sheet) sheet.remove();
  }
  function deleteFieldValues() {
    var passwordEl = document.getElementById('delete-password');
    var confirmEl = document.getElementById('delete-confirm');
    return {
      password: passwordEl ? passwordEl.value : '',
      confirmText: confirmEl ? confirmEl.value : ''
    };
  }
  function syncDeleteHint(password, confirmText) {
    var hint = document.getElementById('delete-account-err');
    if (!hint || !hint.classList.contains('is-on') || !window.WBDeleteAccount || !WBDeleteAccount.isSubmitHint) return;
    if (!WBDeleteAccount.isSubmitHint(hint.textContent)) return;
    var next = WBDeleteAccount.submitHint(password, confirmText);
    if (!next) {
      hint.textContent = '';
      hint.classList.remove('is-on');
    } else hint.textContent = next;
  }
  function syncDeleteSubmit() {
    var btn = document.getElementById('delete-account-go');
    if (!btn || !window.WBDeleteAccount) return;
    var fields = deleteFieldValues();
    if (deleteBusy) return;
    var ready = WBDeleteAccount.canSubmit(fields.password, fields.confirmText);
    btn.disabled = false;
    if (ready) btn.removeAttribute('aria-disabled');
    else btn.setAttribute('aria-disabled', 'true');
    syncDeleteHint(fields.password, fields.confirmText);
  }
  function showDeleteError(msg) {
    var err = document.getElementById('delete-account-err');
    if (!err) return;
    err.textContent = msg;
    err.classList.add('is-on');
  }
  function paintDeleteSheet(profile, admin) {
    if (!accountSettingsPage()) return;
    var old = document.getElementById('delete-account-sheet');
    if (old) old.remove();
    var h = '<div class="pv-sheet" id="delete-account-sheet">';
    h += '<div class="pv-sheet-card" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">';
    h += (window.WBSheetDrag && WBSheetDrag.grabHtml) ? WBSheetDrag.grabHtml() : '<div class="pv-grab" data-sheet-grab="1" role="button" aria-label="Close"></div>';
    h += '<h3 id="delete-account-title">Delete account</h3>';
    if (admin) {
      h += '<p class="delete-admin" id="delete-admin-note">The admin account cannot be deleted from the app.</p>';
      h += '<button type="button" id="delete-account-cancel">Cancel</button>';
    } else {
      var notes = window.WBDeleteAccount ? WBDeleteAccount.deleteNotes(deleteNoteInput(profile)) : [];
      h += '<div class="delete-warn" id="delete-warn">';
      notes.forEach(function (note) {
        h += '<p data-note="' + esc(note.id) + '">' + esc(note.text) + '</p>';
      });
      h += '</div>';
      h += '<label for="delete-password">Password</label>';
      h += '<input id="delete-password" type="password" autocomplete="current-password" required>';
      h += '<label for="delete-confirm">Type DELETE to confirm</label>';
      h += '<input id="delete-confirm" name="account-delete-phrase" type="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" required>';
      h += '<button type="button" id="delete-account-go" aria-disabled="true">Delete my account</button>';
      h += '<p class="errs" id="delete-account-err"></p>';
      h += '<button type="button" id="delete-account-cancel">Cancel</button>';
    }
    h += '</div></div>';
    app.insertAdjacentHTML('beforeend', h);
    var sheet = document.getElementById('delete-account-sheet');
    if (!sheet) return;
    if (window.WBSheetDrag) WBSheetDrag.bind(sheet, closeDeleteAccount);
    sheet.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'delete-account-sheet') return closeDeleteAccount();
      if (e.target && e.target.closest && e.target.closest('#delete-account-cancel')) closeDeleteAccount();
    });
    sheet.addEventListener('input', syncDeleteSubmit);
    sheet.addEventListener('change', syncDeleteSubmit);
    sheet.addEventListener('keyup', syncDeleteSubmit);
    sheet.addEventListener('paste', function () { setTimeout(syncDeleteSubmit, 0); });
    sheet.addEventListener('blur', syncDeleteSubmit, true);
    var goBtn = document.getElementById('delete-account-go');
    if (goBtn) goBtn.addEventListener('click', submitDeleteAccount);
    syncDeleteSubmit();
  }
  function openDeleteAccount(profile) {
    if (document.getElementById('delete-account-sheet') || deleteBusy) return;
    var sessionP = WBAuth.session ? WBAuth.session() : Promise.resolve(null);
    var adminP = WBAuth.accountIsAdmin ? WBAuth.accountIsAdmin() : Promise.resolve(false);
    Promise.all([
      Promise.resolve(sessionP).then(function (session) { return session; }, function () { return null; }),
      Promise.resolve(adminP).then(function (flag) { return flag === true; }, function () { return false; })
    ]).then(function (pair) {
      if (!accountSettingsPage()) return;
      var session = pair[0];
      var mail = session && session.user && session.user.email;
      var admin = pair[1] || !!(window.WBProfile && WBProfile.isAdminEmail(mail));
      paintDeleteSheet(profile, admin);
    });
  }
  function clearStoredAccount() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i) || '';
        if (key.indexOf('wb.') === 0 || key.indexOf('-auth-token') !== -1) keys.push(key);
      }
      keys.forEach(function (key) { localStorage.removeItem(key); });
    } catch (e) {}
  }
  function reloadDeletedAccount() {
    var path = location.pathname || '/';
    if (path === '//' || path === '') path = '/';
    // Sign-out already leaves ?wbout=1 in the address. Replacing with that same
    // query only removes the hash and keeps this document, so signingOut would
    // stay true and a later sign-in on this page would not persist or sync.
    // A new query value forces a full load and drops that flag with the page.
    var next = path + '?wbout=1&wbd=' + Date.now();
    try {
      if ((location.pathname || '/') + (location.search || '') === next) location.reload();
      else location.replace(next);
    } catch (e) {
      signingOut = false;
      showLanding();
    }
  }
  function finishDeletedAccount() {
    // Stay signed-out for the rest of this page. finishSignOut does the same
    // until the reload, so an in-flight account pull cannot save over the wipe.
    signingOut = true;
    signedInNow = false;
    clearAccountSessionFlags();
    rememberCode('');
    deleteBusy = false;
    libraryAgain = false;
    var sheet = document.getElementById('delete-account-sheet');
    if (sheet) sheet.remove();
    var flight = libraryFlight;
    var signedOut = WBAuth.signOut ? WBAuth.signOut() : Promise.resolve();
    return Promise.all([
      Promise.resolve(flight).then(function () {}, function () {}),
      Promise.resolve(signedOut).then(function () {}, function () {})
    ]).then(function () {
      libraryAgain = false;
      libraryFlight = null;
      stopPushRetry();
      stopShareRetry();
      return wipeDeviceData();
    }).then(function () {
      clearStoredAccount();
      try { sessionStorage.setItem('wb.account.deleted', 'Your account has been deleted.'); } catch (e) {}
      reloadDeletedAccount();
    });
  }
  function deleteFailureText(err) {
    var status = err && err.status;
    if (status === 401) return 'That password is incorrect.';
    if (status === 403) return 'The admin account cannot be deleted.';
    return "Couldn't delete. Please try again.";
  }
  function submitDeleteAccount() {
    if (deleteBusy || !window.WBDeleteAccount) return;
    var fields = deleteFieldValues();
    var password = fields.password;
    syncDeleteSubmit();
    if (!WBDeleteAccount.canSubmit(password, fields.confirmText)) {
      showDeleteError(WBDeleteAccount.submitHint(password, fields.confirmText));
      return;
    }
    if (!WBAuth.deleteAccount) {
      showDeleteError('Account deletion is not available yet.');
      return;
    }
    deleteBusy = true;
    var sheet = document.getElementById('delete-account-sheet');
    var btn = document.getElementById('delete-account-go');
    if (sheet) sheet.classList.add('is-busy');
    if (btn) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.innerHTML = window.WBSpinner ? WBSpinner.html({ label: 'Deleting account' }) : 'Deleting…';
    }
    Promise.resolve(WBAuth.deleteAccount(password, WBDeleteAccount.CONFIRM_WORD)).then(function () {
      return finishDeletedAccount();
    }, function (err) {
      deleteBusy = false;
      if (sheet) sheet.classList.remove('is-busy');
      if (btn) {
        btn.removeAttribute('aria-busy');
        btn.textContent = 'Delete my account';
      }
      syncDeleteSubmit();
      showDeleteError(deleteFailureText(err));
    });
  }
  function drawAccount(session, profile, roster, conn) {
    var uid = (session && session.user && session.user.id) || '';
    clientAccountView = false;
    accountProfile = profile;
    clientInfoEditing = false;
    clearCardDirty();
    openFolds.metrics = false;
    openFolds.goals = false;
    openFolds.bio = false;
    bioEditMode = false;
    if (uid !== clientInfoUser) {
      clientInfoUser = uid;
      clientInfoRow = null;
      clientInfoReady = false;
      clientBioRow = null;
      clientInfoLoadGen++;
      clientInfoSaving = false;
      clientInfoSaveGen++;
    }
    clientInfoLoading = false;
    var note = takeInviteNotice();
    var returned = checkoutNotice('account', profile);
    var ent = WBMembership.entitlements(profile);
    var plan = ent.active ? ent.tier : WBMembership.tier(profile && profile.intended_plan);
    var h = '<div class="account-page">';
    if (window.WBDeleteAccount && WBDeleteAccount.graceVisible(profile, conn, Date.now())) {
      var grace = WBDeleteAccount.graceCopy(profile.trainer_left_grace_until, Date.now());
      h += '<section class="grace-banner" id="trainer-left-banner">';
      h += '<h3>' + esc(grace.title) + '</h3>';
      h += '<p id="trainer-left-copy">' + esc(grace.body) + '</p>';
      h += '<div class="actions"><button type="button" class="pri" id="trainer-left-find">Find a new trainer</button>';
      h += '<button type="button" id="trainer-left-plan">Change subscription</button></div></section>';
    }
    var pinMiss = takePinMiss();
    if (returned) {
      var trialNote = returned === 'Your 2-week free trial is activating.' || returned === trialReturnHold;
      h += '<div class="' + (trialNote ? 'trial-activating' : 'card') + '" id="checkout-note">' + esc(returned) + '</div>';
    } else if (trialReturnWanted() && pendingTrialSuccess && !trialReturnSettled(profile)) {
      h += '<div class="trial-activating" id="checkout-note">' + esc(trialReturnHold || 'Your 2-week free trial is activating.') + '</div>';
    }
    if (pinMiss) h += '<div class="errs" id="pin-save-note">' + esc(pinMiss) + '</div>';
    if (note) h += '<div class="' + (note.isError ? 'errs' : 'card') + '">' + esc(note.text) + '</div>';
    var who = signedInLabel(profile, session);
    var verifiedName = window.WBProfile && WBProfile.isVerified(profile && profile.verified_until, WBProfile.todayISO());
    var whoHtml = window.WBProfile ? WBProfile.nameHtml(who, verifiedName) : esc(who);
    h += '<div class="card" id="account-card"><div class="account-id">' +
      accountFaceHtml(who, profile && profile.avatar_path) +
      '<div class="grow"><div class="name" id="account-label">' + whoHtml + '</div>' +
      profileTierHtml(plan ? plan.name : 'Membership') + '</div>' +
      '<button type="button" id="profile-edit">Edit profile</button></div></div>';
    h += clientCardsHtml();
    if (window.WBProfile && session && WBProfile.isAdminEmail(session.user && session.user.email)) {
      h += '<button type="button" class="link-row" id="admin-open" data-go="admin"><span class="grow"><span class="name">Admin</span><div class="mute">Access, verifications, Hub reports</div></span><span class="admin-count" id="admin-count" hidden></span><span class="chev" aria-hidden="true">›</span></button>';
    }
    h += redeemCard(conn, profile);
    var shareHere = !!(window.WBInvites && window.WBSharing && WBInvites.isEnthusiast(profile) && conn && conn.trainerId);
    if (shareHere) h += '<div id="share-slot"></div>';
    h += trainerSection(roster);
    h += '</div>';
    app.innerHTML = h;
    if (returned && !trialActivationPending(profile)) clearHashParam('checkout');
    watchClientInfo();
    paintAccountAvatar(profile);
    paintTrainerAvatar(conn);
    syncChrome();
    if (window.WBProfile && session && WBProfile.isAdminEmail(session.user && session.user.email)) loadPendingCount();
    if (shareHere) loadShare();
    loadClientInfo();
    app.onchange = function (e) {
      if (e.target && e.target.id === 'share-link') linkShareChoice = !!e.target.checked;
    };
    app.onclick = function (e) {
      if (e.target && e.target.id === 'share-link') linkShareChoice = !!e.target.checked;
      var foldBtn = e.target.closest('[data-fold]');
      if (foldBtn) { setFold(foldBtn.getAttribute('data-fold'), !openFolds[foldBtn.getAttribute('data-fold')]); return; }
      if (e.target.closest('#client-metrics-save')) return saveClientCard('metrics');
      if (e.target.closest('#client-goals-save')) return saveClientCard('goals');
      if (e.target.closest('#client-bio-save')) return saveBiometricsFromForm();
      var bioModeBtn = e.target.closest('[data-bio-mode]');
      if (bioModeBtn) {
        var nextEdit = bioModeBtn.getAttribute('data-bio-mode') === 'edit';
        if (nextEdit === bioEditMode) return;
        bioEditMode = nextEdit;
        cardDirty.bio = false;
        syncCardDirty();
        paintClientInfo(true);
        return;
      }
      if (e.target.closest('#bio-close')) {
        cardDirty.bio = false;
        bioEditMode = false;
        syncCardDirty();
        setFold('bio', false);
        return;
      }
      if (e.target.closest('#trainer-left-find')) return go('#/hub/find');
      if (e.target.closest('#trainer-left-plan')) return go('#/subscriptions');
      if (e.target.closest('#trainer-connected')) { openTrainerEnd(profile); return; }
      if (e.target.id === 'trainer-end' || e.target.closest('#trainer-end-no')) {
        var endModal = document.getElementById('trainer-end');
        if (endModal) endModal.remove();
        return;
      }
      var nav = e.target.closest('[data-go]');
      if (nav && nav.dataset.go === 'messages') return go('#/messages');
      if (nav && nav.dataset.go === 'hub') return go('#/hub');
      if (nav && nav.dataset.go === 'send') return go('#/send');
      if (nav && nav.dataset.go === 'received') return go('#/received');
      if (nav && nav.dataset.go === 'admin') return go('#/admin');
      var viewBtn = e.target.closest('[data-client-view]');
      if (viewBtn) return go('#/account/client/' + encodeURIComponent(viewBtn.getAttribute('data-client-view')));
      if (e.target.closest('#profile-open') || e.target.closest('#profile-edit')) return openProfileSheet(profile, { required: false });
      if (e.target.closest('#share-account')) { toggleShare(); return; }
      if (handleInvite(e, function () { renderSimpleAccount(); })) return;
    };
  }
  var navBadgeGen = 0;
  var navWriteGen = 0;
  var navSeenSeq = 0;
  var navGateReady = false;
  var navBadgePending = false;
  var navSection = '';
  var navBadgeUser = '';
  var navCounts = { messages: 0, hub: 0, tracking: 0, workouts: 0 };
  var navSeenFlight = { messages: 0, hub: 0, tracking: 0, workouts: 0 };
  var navHoldQuiet = { messages: false, hub: false, tracking: false, workouts: false };
  var hubWelcomeUnread = false;
  var hubWelcomeKnown = false;
  var navWatchGen = 0;
  var navWatchOff = null;
  var navWatchPending = false;
  function navSectionOf(page) {
    if (page === 'messages') return 'messages';
    if (page === 'hub') return 'hub';
    if (page === 'tracking' || page === 'history') return 'tracking';
    if (page === 'workouts' || page === 'w' || page === 'play' || page === 'view' || page === 'received' || page === 'send' || page === 'circuits' || page === 'drills') return 'workouts';
    return '';
  }
  function paintNavBadges(counts) {
    navCounts = {
      messages: Math.max(0, Number(counts && counts.messages) || 0),
      hub: Math.max(0, Number(counts && counts.hub) || 0),
      tracking: Math.max(0, Number(counts && counts.tracking) || 0),
      workouts: Math.max(0, Number(counts && counts.workouts) || 0)
    };
    paintNavCount('messages-nav', navCounts.messages, 'unread message', 'unread messages');
    paintNavCount('hub-nav', navCounts.hub, 'new reply', 'new replies');
    paintNavCount('tracking-open', navCounts.tracking, 'new tracking item', 'new tracking items');
    paintNavCount('workouts-nav', navCounts.workouts, 'new workout', 'new workouts');
  }
  function paintNavCount(id, count, one, many) {
    var link = document.getElementById(id);
    if (!link) return;
    var badge = link.querySelector('.request-count');
    if (!count) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'request-count';
      link.appendChild(badge);
    }
    badge.hidden = false;
    badge.textContent = String(count);
    badge.setAttribute('aria-label', count === 1 ? ('1 ' + one) : (count + ' ' + many));
  }
  function stopNavWatch() {
    navWatchGen++;
    navWatchPending = false;
    var off = navWatchOff;
    navWatchOff = null;
    if (typeof off === 'function') {
      try { off(); } catch (e) {}
    }
  }
  function ensureNavWatch() {
    if (!signedInNow || navWatchOff || navWatchPending || !window.WBAuth || !WBAuth.watchHub) return;
    navWatchPending = true;
    var gen = navWatchGen;
    Promise.resolve().then(function () {
      return WBAuth.watchHub(function (payload) {
        if (gen !== navWatchGen || !signedInNow) return;
        var here = navSectionOf(hashPage());
        if (here) navHoldQuiet[here] = false;
        refreshNavBadges();
        var table = payload && payload.table;
        var hubChange = !table || table === 'hub_replies' || table === 'trainer_requests';
        if (here === 'hub' && hubChange && window.WBHub && typeof WBHub.refreshLive === 'function') {
          try { WBHub.refreshLive(); } catch (e1) {}
        }
      });
    }).then(function (off) {
      if (gen !== navWatchGen || !signedInNow) {
        if (typeof off === 'function') {
          try { off(); } catch (e) {}
        }
        return;
      }
      navWatchPending = false;
      navWatchOff = typeof off === 'function' ? off : null;
    }, function () {
      if (gen === navWatchGen) navWatchPending = false;
    });
  }
  function clearNavBadges() {
    navWriteGen++;
    navBadgeGen++;
    navSeenSeq++;
    navGateReady = false;
    navBadgePending = false;
    navSection = '';
    navBadgeUser = '';
    navSeenFlight = { messages: 0, hub: 0, tracking: 0, workouts: 0 };
    navHoldQuiet = { messages: false, hub: false, tracking: false, workouts: false };
    hubWelcomeUnread = false;
    hubWelcomeKnown = false;
    stopNavWatch();
    paintNavBadges({ messages: 0, hub: 0, tracking: 0, workouts: 0 });
  }
  function welcomeKeepsHubDot() {
    return !!hubWelcomeUnread;
  }
  function countsWithHold(counts, started) {
    var out = {
      messages: Math.max(0, Number(counts && counts.messages) || 0),
      hub: Math.max(0, Number(counts && counts.hub) || 0),
      tracking: Math.max(0, Number(counts && counts.tracking) || 0),
      workouts: Math.max(0, Number(counts && counts.workouts) || 0)
    };
    var here = navSectionOf(hashPage());
    if (here && !(here === 'hub' && welcomeKeepsHubDot())) out[here] = 0;
    if (started.messages || navSeenFlight.messages) out.messages = 0;
    if ((started.hub || navSeenFlight.hub) && !welcomeKeepsHubDot()) out.hub = 0;
    if (started.tracking || navSeenFlight.tracking) out.tracking = 0;
    if (started.workouts || navSeenFlight.workouts) out.workouts = 0;
    return out;
  }
  function setNavGateReady() {
    navGateReady = true;
    refreshNavBadges();
  }
  function refreshNavBadges() {
    if (!signedInNow) {
      navBadgePending = false;
      stopNavWatch();
      return;
    }
    if (!navGateReady) {
      navBadgePending = true;
      return;
    }
    navBadgePending = false;
    var user = (cachedProfile && cachedProfile.id) || '';
    if (user !== navBadgeUser) {
      var switched = !!navBadgeUser && user !== navBadgeUser;
      navBadgeUser = user;
      if (switched) {
        stopNavWatch();
        navSection = '';
        navSeenFlight = { messages: 0, hub: 0, tracking: 0, workouts: 0 };
        navHoldQuiet = { messages: false, hub: false, tracking: false, workouts: false };
        hubWelcomeUnread = false;
        hubWelcomeKnown = false;
        paintNavBadges({ messages: 0, hub: 0, tracking: 0, workouts: 0 });
      }
    }
    ensureNavWatch();
    var write = navWriteGen;
    var seq = navSeenSeq;
    var started = {
      messages: navSeenFlight.messages,
      hub: navSeenFlight.hub,
      tracking: navSeenFlight.tracking,
      workouts: navSeenFlight.workouts
    };
    var gen = ++navBadgeGen;
    if (!window.WBAuth || !WBAuth.navBadges) return;
    Promise.resolve().then(function () {
      if (gen !== navBadgeGen || write !== navWriteGen || seq !== navSeenSeq || !navGateReady || !signedInNow) return null;
      var badgesP = WBAuth.navBadges();
      var welcomeP = WBAuth.hubWelcomeUnread
        ? Promise.resolve().then(function () { return WBAuth.hubWelcomeUnread(); }).catch(function () { return null; })
        : Promise.resolve(null);
      return Promise.all([badgesP, welcomeP]);
    }).then(function (pair) {
      if (!pair || gen !== navBadgeGen || write !== navWriteGen || seq !== navSeenSeq || !navGateReady) return;
      var counts = pair[0];
      var welcome = pair[1];
      hubWelcomeUnread = !!(welcome && welcome.unread);
      hubWelcomeKnown = true;
      if (counts == null) return;
      var here = navSectionOf(hashPage());
      var rawHere = here ? Math.max(0, Number(counts[here]) || 0) : 0;
      paintNavBadges(countsWithHold(counts, started));
      if (!here || rawHere <= 0 || navSeenFlight[here] || navHoldQuiet[here] || !signedInNow) return;
      markNavSeen(here);
    }, function () {});
  }
  function markNavSeen(section) {
    if (!signedInNow) return;
    if (section !== 'messages' && section !== 'hub' && section !== 'tracking' && section !== 'workouts') return;
    var write = ++navWriteGen;
    navBadgeGen++;
    navHoldQuiet[section] = true;
    navSeenFlight[section] += 1;
    if (!(section === 'hub' && (!hubWelcomeKnown || welcomeKeepsHubDot()))) {
      navCounts[section] = 0;
      paintNavBadges(navCounts);
    }
    function finishMark() {
      navSeenFlight[section] = Math.max(0, navSeenFlight[section] - 1);
      navSeenSeq++;
      if (write !== navWriteGen) return;
      refreshNavBadges();
    }
    if (!window.WBAuth || !WBAuth.navMarkSeen) return finishMark();
    Promise.resolve().then(function () { return WBAuth.navMarkSeen(section); }).then(finishMark, finishMark);
  }
  function noteNavSection() {
    if (!signedInNow) {
      navSection = '';
      return false;
    }
    var section = navSectionOf(hashPage());
    if (section && section !== navSection) {
      navSection = section;
      markNavSeen(section);
      return true;
    }
    navSection = section;
    return false;
  }
  function paintPendingCount(n) {
    var badge = document.getElementById('admin-count');
    if (!badge) return;
    var count = Math.max(0, Number(n) || 0);
    if (!count) {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('aria-label');
      return;
    }
    badge.hidden = false;
    badge.textContent = String(count);
    badge.setAttribute('aria-label', count === 1 ? '1 pending' : (count + ' pending'));
  }
  function pendingTotal(queue) {
    return Array.isArray(queue) ? queue.length : 0;
  }
  function loadPendingCount() {
    var token = routeToken;
    var queueP = WBAuth.verificationQueue ? Promise.resolve().then(function () { return WBAuth.verificationQueue(); }) : Promise.resolve([]);
    Promise.all([
      queueP.then(function (rows) { return rows; }, function () { return []; })
    ]).then(function (pair) {
      if (token !== routeToken || hashPage() !== 'account') return;
      var base = pendingTotal(pair[0]);
      paintPendingCount(base);
      if (!WBAuth.hubReports) return;
      Promise.resolve().then(function () { return WBAuth.hubReports(); }).then(function (rows) {
        if (token !== routeToken || hashPage() !== 'account') return;
        var extra = Array.isArray(rows) ? rows.length : 0;
        if (extra) paintPendingCount(base + extra);
      }, function () {});
    });
  }
  function byNewest(rows) {
    return (Array.isArray(rows) ? rows.slice() : []).sort(function (a, b) {
      return String((b && b.created_at) || '').localeCompare(String((a && a.created_at) || ''));
    });
  }
  var COMMUNITY_RULES = [
    { n: 1, name: 'Be respectful' },
    { n: 2, name: 'Stay on topic' },
    { n: 3, name: 'No spam or unsolicited pitching' },
    { n: 4, name: 'Protect privacy' },
    { n: 5, name: 'Keep content safe for work (SFW)' },
    { n: 6, name: 'No scams or misleading claims' },
    { n: 7, name: 'Follow moderator guidance' }
  ];
  var MUTE_HOURS = [
    { hours: 24, label: '24 hours' },
    { hours: 72, label: '3 days' },
    { hours: 168, label: '7 days' }
  ];
  var modState = {
    search: '',
    results: [],
    selectedId: '',
    detail: null,
    form: '',
    rule: 1,
    reason: '',
    message: '',
    template: '',
    messageEdited: false,
    hours: 72,
    busy: false,
    error: '',
    emailNote: '',
    searchTimer: 0,
    loadSeq: 0,
    searchSeq: 0
  };
  function ruleByNumber(n) {
    n = Number(n) || 1;
    for (var i = 0; i < COMMUNITY_RULES.length; i++) {
      if (COMMUNITY_RULES[i].n === n) return COMMUNITY_RULES[i];
    }
    return COMMUNITY_RULES[0];
  }
  function firstNameOf(name) {
    var t = String(name || '').replace(/\s+/g, ' ').trim();
    if (!t) return 'there';
    return t.split(' ')[0] || 'there';
  }
  function membershipLabel(value) {
    var id = String(value || '');
    if (window.WBMembership && WBMembership.tier) {
      var tier = WBMembership.tier(id);
      if (tier && tier.name) return tier.name;
    }
    if (id === 'free_client') return 'Free Client';
    if (id === 'enthusiast') return 'Enthusiast';
    if (id === 'master_trainer') return 'Master Trainer';
    if (id === 'trainer') return 'Trainer';
    return id ? id : 'Member';
  }
  function formatModDay(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function formatModWhen(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function isMutedUntil(value) {
    if (!value) return false;
    var t = new Date(value).getTime();
    return !isNaN(t) && t > Date.now();
  }
  function muteDurationLabel(hours) {
    for (var i = 0; i < MUTE_HOURS.length; i++) {
      if (MUTE_HOURS[i].hours === hours) return MUTE_HOURS[i].label;
    }
    return hours + ' hours';
  }
  function moderationTemplate() {
    var user = (modState.detail && modState.detail.user) || {};
    var name = firstNameOf(user.displayName || user.email);
    var rule = ruleByNumber(modState.rule);
    var reason = String(modState.reason || '').trim() || '[brief, objective reason]';
    if (modState.form === 'warn') {
      return 'Hi ' + name + ', this is a warning regarding your recent post/message on ' + formatModDay(new Date()) +
        '. It violated Rule #' + rule.n + ' (' + rule.name + ') because ' + reason +
        '. Please keep this in mind going forward so we can keep Coach Trainer App welcoming. Continued violations may result in a temporary mute or permanent ban.';
    }
    if (modState.form === 'mute') {
      return 'Hi ' + name + ', your posting and messaging permissions in Coach Trainer App have been muted for ' +
        muteDurationLabel(modState.hours) + ' due to repeated violations of Rule #' + rule.n + ' (' + rule.name +
        '). You can still use your workouts and tracking during this time, and posting will automatically return once the mute ends. Please review our Community Rules before jumping back in.';
    }
    if (modState.form === 'ban') {
      var banReason = String(modState.reason || '').trim() || '[brief reason]';
      return 'Hi ' + name + ', your Coach Trainer App account has been permanently banned for violating Rule #' +
        rule.n + ' (' + rule.name + '): ' + banReason +
        '. This decision was made to protect the safety and integrity of the community. If you believe this was a mistake, you may submit an appeal at support@coachtrainerapp.com.';
    }
    return '';
  }
  function refillModerationTemplate(force) {
    var next = moderationTemplate();
    if (force || !modState.messageEdited) {
      modState.template = next;
      modState.message = next;
      modState.messageEdited = false;
      var box = document.getElementById('mod-message');
      if (box) box.value = next;
    } else {
      modState.template = next;
    }
  }
  function ruleOptionsHtml(selected) {
    return COMMUNITY_RULES.map(function (rule) {
      return '<option value="' + rule.n + '"' + (Number(selected) === rule.n ? ' selected' : '') + '>Rule #' +
        rule.n + ' · ' + esc(rule.name) + '</option>';
    }).join('');
  }
  function memberTone(name) {
    var s = String(name || '');
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i);
    return 'c' + ((n % 7) + 1);
  }
  function memberAvatarPath(row) {
    row = row || {};
    return row.avatarPath || row.avatar_path || '';
  }
  function warmAdminFaces(paths) {
    if (window.WBAuth && typeof WBAuth.avatarUrls === 'function') {
      return Promise.resolve().then(function () { return WBAuth.avatarUrls(paths || []); }).then(function () {}, function () {});
    }
    if (window.WBProfile && WBProfile.warmAvatars) return WBProfile.warmAvatars(paths || []);
    return Promise.resolve();
  }
  function fillAdminFaces(scope) {
    if (window.WBProfile && WBProfile.fillAvatars) WBProfile.fillAvatars(scope || document.getElementById('moderation-body') || app);
  }
  function memberFaceHtml(name, path) {
    var title = name || 'Member';
    if (window.WBProfile && WBProfile.avatarMarkup) {
      return WBProfile.avatarMarkup({
        name: title,
        path: path || '',
        initials: (window.WBMessages && WBMessages.initials) ? WBMessages.initials(title) : title.slice(0, 2).toUpperCase(),
        className: 'av ' + memberTone(title),
        attrs: ' aria-hidden="true"'
      });
    }
    var letters = String(title).trim().split(/\s+/).filter(Boolean);
    var ini = letters.length >= 2 ? (letters[0].charAt(0) + letters[1].charAt(0)).toUpperCase() : String(title).slice(0, 2).toUpperCase();
    return '<span class="av ' + memberTone(title) + '" aria-hidden="true">' + esc(ini || '?') + '</span>';
  }
  function historyTitle(row) {
    row = row || {};
    var rule = row.ruleNumber ? ('Rule #' + row.ruleNumber + (row.ruleName ? ' ' + row.ruleName : '')) : '';
    if (row.action === 'warning') return 'Formal warning' + (rule ? ' · ' + rule : '');
    if (row.action === 'mute') return 'Mute / timeout' + (rule ? ' · ' + rule : '');
    if (row.action === 'unmute') return 'Unmute';
    if (row.action === 'ban') return 'Permanent ban' + (rule ? ' · ' + rule : '');
    if (row.action === 'unban') return 'Unban';
    if (row.action === 'hub_delete') return 'Hub post or reply deleted' + (rule ? ' · ' + rule : '');
    return row.action || 'Moderation';
  }
  function historyDetail(row) {
    row = row || {};
    var bits = [];
    if (row.createdAt) bits.push(formatModDay(row.createdAt));
    if (row.action === 'warning' || row.action === 'mute') bits.push('Sent to Messages');
    if (row.action === 'ban') bits.push('Sent by email');
    if (row.reason) bits.push(row.reason);
    else if (row.messageBody) bits.push(row.messageBody);
    return bits.join(' · ');
  }
  function paintModeration() {
    var body = document.getElementById('moderation-body');
    if (!body) return;
    var h = '<label for="moderation-search">Find a member</label>';
    h += '<input id="moderation-search" type="search" autocomplete="off" placeholder="Name, email, or handle" value="' + esc(modState.search) + '">';
    if (modState.error) h += '<div class="errs" id="moderation-error">' + esc(modState.error) + '</div>';
    if (modState.emailNote) h += '<div class="mod-email-fail" id="moderation-email-fail">' + esc(modState.emailNote) + '</div>';
    if (modState.search) {
      h += '<div id="moderation-results">';
      if (!modState.results.length) h += '<p class="mute" id="moderation-empty" style="padding:12px 14px;margin:0">No members match that search.</p>';
      modState.results.forEach(function (row) {
        var name = row.displayName || row.email || 'Member';
        h += '<button type="button" class="mod-hit" data-mod-pick="' + esc(row.id) + '">';
        h += memberFaceHtml(name, memberAvatarPath(row));
        h += '<span class="grow"><span class="name">' + esc(name) + '</span><span class="mod-tier">' + esc(membershipLabel(row.membership)) + '</span></span>';
        if (modState.selectedId && row.id === modState.selectedId) h += '<span class="mod-selected">Selected</span>';
        h += '</button>';
      });
      h += '</div>';
    }
    if (modState.detail && modState.detail.user) h += moderationCardHtml(modState.detail);
    body.innerHTML = h;
    fillAdminFaces(body);
  }
  function moderationCardHtml(detail) {
    var user = detail.user || {};
    var name = user.displayName || user.email || 'Member';
    var muted = isMutedUntil(user.mutedUntil);
    var banned = !!user.bannedAt;
    var facePath = memberAvatarPath(user);
    if (!facePath && modState.selectedId) {
      (modState.results || []).forEach(function (row) {
        if (!facePath && row && row.id === modState.selectedId) facePath = memberAvatarPath(row);
      });
    }
    var h = '<article class="mod-card' + (modState.form === 'ban' ? ' mod-ban' : '') + '" id="moderation-card">';
    h += '<div class="mod-head">' + memberFaceHtml(name, facePath);
    h += '<span class="grow"><span class="name">' + esc(name) + '</span>';
    h += '<span class="mute">' + esc(membershipLabel(user.membership)) + (user.email ? ' · ' + esc(user.email) : '') + '</span></span>';
    h += '<button type="button" class="mod-change" data-mod="change">Change</button></div>';
    h += '<div class="mod-status">';
    h += '<div><span class="k">Warnings</span><span class="v">' + esc(String(user.warningCount || 0)) + '</span></div>';
    h += '<div><span class="k">Mute</span><span class="v">' + (muted ? '<span class="mod-pill">Until ' + esc(formatModDay(user.mutedUntil)) + '</span>' : '<span class="mod-pill">Not muted</span>') + '</span></div>';
    h += '<div><span class="k">Ban</span><span class="v">' + (banned ? '<span class="mod-pill">Banned</span>' : '<span class="mod-pill">Not banned</span>') + '</span></div>';
    h += '</div>';
    h += '<div class="mod-hist"><div class="sec">Recent moderation history</div>';
    var actions = detail.actions || [];
    if (!actions.length) h += '<p class="mute">No moderation history yet.</p>';
    actions.slice(0, 8).forEach(function (row) {
      h += '<div class="mod-hist-row"><div class="name">' + esc(historyTitle(row)) + '</div>';
      h += '<p class="mute">' + esc(historyDetail(row)) + '</p></div>';
    });
    h += '</div>';
    if (user.isAdmin) {
      h += '<p class="mod-note">Admin accounts cannot be moderated.</p>';
    } else if (modState.form === 'warn') {
      h += moderationWarnHtml(user);
    } else if (modState.form === 'mute') {
      h += moderationMuteHtml(user);
    } else if (modState.form === 'ban') {
      h += moderationBanHtml(user);
    } else {
      h += '<div class="mod-actions">';
      h += '<button type="button" class="mod-warn" data-mod="warn"' + (modState.busy ? ' disabled' : '') + '>Formal warning</button>';
      if (muted) h += '<button type="button" class="mod-mute" data-mod="unmute"' + (modState.busy ? ' disabled' : '') + '>Unmute</button>';
      else h += '<button type="button" class="mod-mute" data-mod="mute"' + (modState.busy ? ' disabled' : '') + '>Mute / timeout</button>';
      if (banned) h += '<button type="button" class="mod-ban-btn" data-mod="unban"' + (modState.busy ? ' disabled' : '') + '>Unban</button>';
      else h += '<button type="button" class="mod-ban-btn" data-mod="ban"' + (modState.busy ? ' disabled' : '') + '>Permanent ban</button>';
      h += '</div>';
      h += '<p class="mod-note">To delete a Hub post or reply, open it in Trainer Hub and tap the gray Delete button. Only the admin sees it on other members\' posts and replies.</p>';
    }
    h += '</article>';
    return h;
  }
  function moderationWarnHtml(user) {
    var name = user.displayName || 'this member';
    var h = '<div class="mod-form" id="mod-warn-form">';
    h += '<h3>Formal warning</h3><p class="mute">For ' + esc(name) + '</p>';
    h += '<label for="mod-rule">Rule broken</label><select id="mod-rule">' + ruleOptionsHtml(modState.rule) + '</select>';
    h += '<label for="mod-reason">Reason</label><textarea id="mod-reason" rows="3">' + esc(modState.reason) + '</textarea>';
    h += '<label for="mod-message">Message to member</label><textarea id="mod-message" class="mod-msg" rows="6">' + esc(modState.message) + '</textarea>';
    h += '<p class="mod-hint">Pre-filled from Template #2. Tap the message to edit it before sending.</p>';
    h += '<p class="mod-send-note">Sends to ' + esc(name) + '\'s Messages and adds 1 warning to this member\'s history.</p>';
    h += '<div class="mod-form-actions"><button type="button" class="mod-cancel" data-mod="cancel">Cancel</button>';
    h += '<button type="button" class="pri" data-mod="send-warn"' + (modState.busy ? ' disabled' : '') + '>' + (modState.busy ? 'Sending…' : 'Send warning') + '</button></div></div>';
    return h;
  }
  function moderationMuteHtml(user) {
    var name = user.displayName || 'this member';
    var until = new Date(Date.now() + (Number(modState.hours) || 72) * 3600000);
    var h = '<div class="mod-form" id="mod-mute-form">';
    h += '<h3>Mute / timeout</h3><p class="mute">For ' + esc(name) + ' · Trainer Hub and Messages</p>';
    h += '<label>Duration</label><div class="mod-durs" id="mod-durs">';
    MUTE_HOURS.forEach(function (opt) {
      h += '<button type="button" data-mod-hours="' + opt.hours + '"' + (modState.hours === opt.hours ? ' class="on"' : '') + '>' + esc(opt.label) + '</button>';
    });
    h += '</div>';
    h += '<label for="mod-rule">Rule broken</label><select id="mod-rule">' + ruleOptionsHtml(modState.rule) + '</select>';
    h += '<label for="mod-message">Message to member</label><textarea id="mod-message" class="mod-msg" rows="6">' + esc(modState.message) + '</textarea>';
    h += '<p class="mod-hint">Pre-filled from Template #3. Tap the message to edit it before sending.</p>';
    h += '<p class="mod-send-note">Mutes posting and replying in Trainer Hub and sending Messages until ' + esc(formatModWhen(until)) +
      '. Workouts, Calendar, and Tracking keep working. Sends to ' + esc(name) + '\'s Messages.</p>';
    h += '<div class="mod-form-actions"><button type="button" class="mod-cancel" data-mod="cancel">Cancel</button>';
    h += '<button type="button" class="pri" data-mod="send-mute"' + (modState.busy ? ' disabled' : '') + '>' + (modState.busy ? 'Muting…' : 'Mute member') + '</button></div></div>';
    return h;
  }
  function moderationBanHtml(user) {
    var name = user.displayName || 'this member';
    var h = '<div class="mod-form" id="mod-ban-form">';
    h += '<h3>Permanently ban ' + esc(name) + '?</h3>';
    h += '<p class="mute">This locks the account from signing in or using Coach Trainer App.</p>';
    h += '<label for="mod-rule">Rule broken</label><select id="mod-rule">' + ruleOptionsHtml(modState.rule) + '</select>';
    h += '<label for="mod-reason">Reason</label><textarea id="mod-reason" rows="3">' + esc(modState.reason) + '</textarea>';
    h += '<label for="mod-message">Ban notice (sent by email)</label><textarea id="mod-message" class="mod-msg" rows="6">' + esc(modState.message) + '</textarea>';
    h += '<p class="mod-hint">Pre-filled from Template #4. Tap the notice to edit it before banning.</p>';
    h += '<div class="mod-stripe"><b>Subscription:</b> If this member has an active Stripe subscription, it cancels immediately with <b>no refund</b>.</div>';
    h += '<div class="mod-form-actions"><button type="button" class="mod-cancel" data-mod="cancel">Cancel</button>';
    h += '<button type="button" class="mod-ban-btn" data-mod="send-ban"' + (modState.busy ? ' disabled' : '') + '>' + (modState.busy ? 'Banning…' : 'Permanently ban') + '</button></div></div>';
    return h;
  }
  function onModerationSearch(value) {
    modState.searchSeq += 1;
    modState.loadSeq += 1;
    modState.memberOpening = false;
    modState.search = String(value || '');
    modState.selectedId = '';
    modState.detail = null;
    modState.form = '';
    if (modState.searchTimer) clearTimeout(modState.searchTimer);
    if (!String(modState.search).trim()) {
      modState.results = [];
      paintModeration();
      var box = document.getElementById('moderation-search');
      if (box) { try { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } catch (e) {} }
      return;
    }
    modState.searchTimer = setTimeout(function () { runModerationSearch(); }, 200);
  }
  function runModerationSearch() {
    if (!WBAuth.adminModerationMembers) {
      modState.error = 'Moderation is not available yet.';
      paintModeration();
      return;
    }
    var q = String(modState.search || '').trim();
    var seq = ++modState.searchSeq;
    WBAuth.adminModerationMembers(q, 'all', 50, 0).then(function (data) {
      if (hashPage() !== 'admin' || seq !== modState.searchSeq) return;
      var members = (data && data.members) || [];
      var paths = [];
      members.forEach(function (row) {
        var path = memberAvatarPath(row);
        if (path) paths.push(path);
      });
      return warmAdminFaces(paths).then(function () {
        if (hashPage() !== 'admin' || seq !== modState.searchSeq) return;
        modState.results = members;
        modState.error = '';
        paintModeration();
        fillAdminFaces(document.getElementById('moderation-body'));
        var box = document.getElementById('moderation-search');
        if (box && !moderationMemberOpen()) { try { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } catch (e) {} }
      });
    }, function (err) {
      if (hashPage() !== 'admin' || seq !== modState.searchSeq) return;
      modState.error = (err && err.message) || 'Could not search members.';
      paintModeration();
    });
  }
  // Opening a member ends any member search that is still waiting or loading,
  // so a late search can never repaint over the member card or its error.
  function cancelModerationSearch() {
    if (modState.searchTimer) {
      clearTimeout(modState.searchTimer);
      modState.searchTimer = 0;
    }
    modState.searchSeq += 1;
  }
  function moderationMemberOpen() {
    return !!(modState.selectedId || modState.memberOpening);
  }
  function loadModerationMember(id) {
    if (!id || !WBAuth.adminModerationHistory) return;
    cancelModerationSearch();
    modState.memberOpening = true;
    var seq = ++modState.loadSeq;
    WBAuth.adminModerationHistory(id).then(function (data) {
      if (seq !== modState.loadSeq || hashPage() !== 'admin') return;
      modState.memberOpening = false;
      var user = (data && data.user) || {};
      var path = memberAvatarPath(user);
      if (!path) {
        (modState.results || []).forEach(function (row) {
          if (!path && row && row.id === id) path = memberAvatarPath(row);
        });
      }
      if (!path && modState.selectedId === id && modState.detail && modState.detail.user) {
        path = memberAvatarPath(modState.detail.user);
      }
      // admin_moderation_history does not return avatarPath, so keep the one from the member list.
      if (path && data && data.user && !memberAvatarPath(data.user)) data.user.avatarPath = path;
      return warmAdminFaces(path ? [path] : []).then(function () {
        if (seq !== modState.loadSeq || hashPage() !== 'admin') return;
        modState.selectedId = id;
        modState.detail = data || null;
        modState.form = '';
        modState.error = '';
        paintModeration();
        fillAdminFaces(document.getElementById('moderation-body'));
      });
    }, function (err) {
      if (seq !== modState.loadSeq || hashPage() !== 'admin') return;
      modState.memberOpening = false;
      modState.error = (err && err.message) || 'Could not load that member.';
      paintModeration();
    });
  }
  function openModerationForm(kind) {
    modState.form = kind;
    modState.rule = 1;
    modState.reason = '';
    modState.hours = 72;
    modState.messageEdited = false;
    modState.emailNote = '';
    refillModerationTemplate(true);
    paintModeration();
  }
  function currentModUser() {
    return (modState.detail && modState.detail.user) || null;
  }
  function guardModerationTarget() {
    var user = currentModUser();
    if (!user) return 'Choose a member.';
    if (user.isAdmin) return 'Admin accounts cannot be moderated.';
    return '';
  }
  function finishModerationAction() {
    modState.busy = false;
    modState.form = '';
    if (modState.selectedId) loadModerationMember(modState.selectedId);
    else paintModeration();
  }
  function failModerationAction(err, fallback) {
    modState.busy = false;
    modState.error = (err && err.message) || fallback;
    paintModeration();
  }
  function onModerationClick(e) {
    var pick = e.target.closest && e.target.closest('[data-mod-pick]');
    if (pick) {
      loadModerationMember(pick.getAttribute('data-mod-pick'));
      return true;
    }
    var hoursBtn = e.target.closest && e.target.closest('[data-mod-hours]');
    if (hoursBtn) {
      modState.hours = Number(hoursBtn.getAttribute('data-mod-hours')) || 72;
      refillModerationTemplate(false);
      paintModeration();
      return true;
    }
    var btn = e.target.closest && e.target.closest('[data-mod]');
    if (!btn || btn.disabled) return false;
    var action = btn.getAttribute('data-mod');
    if (action === 'change') {
      modState.loadSeq += 1;
      modState.memberOpening = false;
      modState.selectedId = '';
      modState.detail = null;
      modState.form = '';
      paintModeration();
      var searchBox = document.getElementById('moderation-search');
      if (searchBox) { try { searchBox.focus(); searchBox.setSelectionRange(searchBox.value.length, searchBox.value.length); } catch (e) {} }
      return true;
    }
    if (action === 'cancel') {
      modState.form = '';
      paintModeration();
      return true;
    }
    if (action === 'warn' || action === 'mute' || action === 'ban') {
      var blocked = guardModerationTarget();
      if (blocked) { modState.error = blocked; paintModeration(); return true; }
      openModerationForm(action);
      return true;
    }
    if (action === 'unmute') return submitUnmute();
    if (action === 'unban') return submitUnban();
    if (action === 'send-warn') return submitWarn();
    if (action === 'send-mute') return submitMute();
    if (action === 'send-ban') return submitBan();
    return false;
  }
  function readModerationForm() {
    var ruleEl = document.getElementById('mod-rule');
    var reasonEl = document.getElementById('mod-reason');
    var msgEl = document.getElementById('mod-message');
    if (ruleEl) modState.rule = Number(ruleEl.value) || 1;
    if (reasonEl) modState.reason = reasonEl.value;
    if (msgEl) modState.message = msgEl.value;
  }
  function submitWarn() {
    if (modState.busy) return true;
    var blocked = guardModerationTarget();
    if (blocked) { modState.error = blocked; paintModeration(); return true; }
    readModerationForm();
    var rule = ruleByNumber(modState.rule);
    if (!String(modState.message || '').trim()) {
      modState.error = 'Enter a warning message.';
      paintModeration();
      return true;
    }
    modState.busy = true;
    modState.error = '';
    paintModeration();
    WBAuth.adminWarnUser({
      userId: modState.selectedId,
      ruleNumber: rule.n,
      ruleName: rule.name,
      reason: String(modState.reason || '').trim(),
      messageBody: String(modState.message || '').trim()
    }).then(function () {
      finishModerationAction();
    }, function (err) {
      failModerationAction(err, 'Could not send that warning.');
    });
    return true;
  }
  function submitMute() {
    if (modState.busy) return true;
    var blocked = guardModerationTarget();
    if (blocked) { modState.error = blocked; paintModeration(); return true; }
    readModerationForm();
    var rule = ruleByNumber(modState.rule);
    if (!String(modState.message || '').trim()) {
      modState.error = 'Enter a mute notice message.';
      paintModeration();
      return true;
    }
    modState.busy = true;
    modState.error = '';
    paintModeration();
    WBAuth.adminMuteUser({
      userId: modState.selectedId,
      hours: modState.hours,
      ruleNumber: rule.n,
      ruleName: rule.name,
      reason: String(modState.reason || '').trim() || null,
      messageBody: String(modState.message || '').trim()
    }).then(function () {
      finishModerationAction();
    }, function (err) {
      failModerationAction(err, 'Could not mute that member.');
    });
    return true;
  }
  function submitUnmute() {
    if (modState.busy) return true;
    var blocked = guardModerationTarget();
    if (blocked) { modState.error = blocked; paintModeration(); return true; }
    modState.busy = true;
    modState.error = '';
    paintModeration();
    WBAuth.adminUnmuteUser(modState.selectedId, null).then(function () {
      finishModerationAction();
    }, function (err) {
      failModerationAction(err, 'Could not unmute that member.');
    });
    return true;
  }
  function submitBan() {
    if (modState.busy) return true;
    var blocked = guardModerationTarget();
    if (blocked) { modState.error = blocked; paintModeration(); return true; }
    readModerationForm();
    var rule = ruleByNumber(modState.rule);
    var reason = String(modState.reason || '').trim();
    if (!reason) {
      modState.error = 'Enter a ban reason.';
      paintModeration();
      return true;
    }
    modState.busy = true;
    modState.error = '';
    paintModeration();
    WBAuth.adminBanUser({
      action: 'ban',
      userId: modState.selectedId,
      ruleNumber: rule.n,
      ruleName: rule.name,
      reason: reason,
      messageBody: String(modState.message || '').trim()
    }).then(function (data) {
      if (data && data.emailSent === false) {
        modState.emailNote = 'The ban succeeded, but the email failed' + (data.emailError ? ': ' + data.emailError : '.');
      } else {
        modState.emailNote = '';
      }
      finishModerationAction();
    }, function (err) {
      failModerationAction(err, 'Could not ban that member.');
    });
    return true;
  }
  function submitUnban() {
    if (modState.busy) return true;
    var blocked = guardModerationTarget();
    if (blocked) { modState.error = blocked; paintModeration(); return true; }
    modState.busy = true;
    modState.error = '';
    paintModeration();
    WBAuth.adminBanUser({
      action: 'unban',
      userId: modState.selectedId
    }).then(function () {
      finishModerationAction();
    }, function (err) {
      failModerationAction(err, 'Could not unban that member.');
    });
    return true;
  }
  function renderAdmin() {
    titleEl.textContent = 'Admin';
    backBtn.hidden = false;
    app.innerHTML = '<p class="mute">Loading…</p>';
    app.onclick = null;
    syncChrome();
    var requested = location.hash;
    WBAuth.session().then(function (session) {
      if (hashPage() !== 'admin' || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      var email = session.user && session.user.email;
      if (!window.WBProfile || !WBProfile.isAdminEmail(email)) {
        app.innerHTML = '<div class="card" id="verify-admin-denied"><div class="name">Only the admin can open this page</div></div>';
        return;
      }
      var queueP = WBAuth.verificationQueue
        ? Promise.resolve().then(function () { return WBAuth.verificationQueue(); })
        : Promise.resolve(null);
      Promise.all([
        queueP.then(function (rows) { return rows; }, function (err) { return { __err: err }; })
      ]).then(function (pair) {
        if (hashPage() !== 'admin' || location.hash !== requested) return;
        drawAdmin(pair[0]);
        if (window.WBFeedback) WBFeedback.loadAdmin();
        if (!WBAuth.hubReports) return paintHubReports(null);
        Promise.resolve().then(function () { return WBAuth.hubReports(); }).then(function (rows) {
          if (hashPage() !== 'admin' || location.hash !== requested) return;
          paintHubReports(rows);
        }, function (err) {
          if (hashPage() !== 'admin' || location.hash !== requested) return;
          paintHubReports({ __err: err });
        });
      });
    }).catch(function () {
      if (hashPage() === 'admin') go('#/signin');
    });
  }
  function verificationCards(rows) {
    var h = '<div id="verify-queue">';
    if (!rows.length) h += '<div class="empty" id="verify-empty">No pending requests.</div>';
    rows.forEach(function (row) {
      var id = row.id;
      var name = row.display_name || row.name || 'Trainer';
      h += '<article class="card" data-request="' + esc(id) + '">';
      h += '<div class="name">' + esc(name) + '</div>';
      h += '<p class="mute">' + esc(row.email || '') + '</p>';
      h += '<p class="verify-line">Certifying organization <b>' + esc(row.cert_body || '') + '</b> · Certification number <b>' + esc(row.cert_number || '') + '</b> · Expiration date <b>' + esc(window.WBProfile ? WBProfile.formatDay(row.expires_on) : (row.expires_on || '')) + '</b> · Submitted <b>' + esc(window.WBProfile ? WBProfile.formatDay(row.created_at) : '') + '</b></p>';
      h += '<div class="actions admin-halves"><button type="button" class="pri sm" data-verify="approve" data-id="' + esc(id) + '">Approve</button>';
      h += '<button type="button" class="sm" data-verify="decline" data-id="' + esc(id) + '">Decline</button></div>';
      h += '<div class="decline-box" id="decline-' + esc(id) + '" hidden>';
      h += '<label for="note-' + esc(id) + '">Note</label>';
      h += '<textarea id="note-' + esc(id) + '" maxlength="280" placeholder="Short note for the trainer"></textarea>';
      h += '<p class="errs" id="note-err-' + esc(id) + '" hidden>Enter a note.</p>';
      h += '<button type="button" class="danger" data-verify="confirm-decline" data-id="' + esc(id) + '" style="width:100%;margin-top:8px">Decline request</button>';
      h += '</div></article>';
    });
    h += '</div>';
    return h;
  }
  function drawAdmin(queue) {
    var queueRows = Array.isArray(queue) ? queue : [];
    var h = '<div class="admin-page">';
    h += '<section id="beta-pricing-section"><div class="sec">Beta pricing</div><div id="beta-pricing-body"><p class="mute" id="beta-pricing-loading">Loading…</p></div></section>';
    h += '<section id="verifications-section"><div class="sec">Verifications</div>';
    if (!WBAuth.verificationQueue || queue == null) {
      h += '<div class="card" id="verify-wait"><div class="name">Not available yet</div><p class="mute">Verification is not available yet. Apply the verification SQL in the Supabase SQL editor.</p></div>';
    } else if (queue && queue.__err) {
      h += '<div class="errs" id="verify-admin-error">' + esc((queue.__err && queue.__err.message) || 'Could not load verification requests.') + '</div>';
    } else {
      h += verificationCards(queueRows);
    }
    h += '</section>';
    h += '<section id="hub-reports-section"><div class="admin-h"><div class="sec">Hub reports</div><span class="admin-count" id="hub-report-count" hidden></span></div>';
    h += '<div id="hub-reports-body"><p class="mute" id="hub-reports-loading">Loading…</p></div></section>';
    if (window.WBFeedback) h += WBFeedback.sectionShell();
    h += '<section id="moderation-section"><div class="sec">Moderation</div><div id="moderation-body"></div></section>';
    h += '</div>';
    app.innerHTML = h;
    syncChrome();
    loadBetaCard();
    paintModeration();
    app.onclick = function (e) {
      var betaBtn = e.target.closest && e.target.closest('[data-beta]');
      if (betaBtn && !betaBtn.disabled) return onBetaClick(betaBtn);
      if (window.WBFeedback && WBFeedback.onAdminClick(e)) return;
      if (onModerationClick(e)) return;
      var btn = e.target.closest('[data-verify]');
      if (btn && !btn.disabled) {
        var id = btn.getAttribute('data-id');
        var action = btn.getAttribute('data-verify');
        if (action === 'decline') {
          var box = document.getElementById('decline-' + id);
          if (box) box.hidden = false;
          var note = document.getElementById('note-' + id);
          if (note) { try { note.focus(); } catch (err) {} }
          return;
        }
        if (action === 'approve') return reviewVerification(id, 'approved', '');
        if (action === 'confirm-decline') {
          var text = document.getElementById('note-' + id);
          var result = window.WBProfile ? WBProfile.validateDecline(text ? text.value : '') : { ok: false, message: 'Enter a note.' };
          var errEl = document.getElementById('note-err-' + id);
          if (!result.ok) {
            if (errEl) { errEl.hidden = false; errEl.textContent = result.message || 'Enter a note.'; }
            if (text) { text.classList.add('is-empty'); text.setAttribute('aria-invalid', 'true'); }
            return;
          }
          if (text) { text.classList.remove('is-empty'); text.removeAttribute('aria-invalid'); }
          if (errEl) errEl.hidden = true;
          return reviewVerification(id, 'declined', result.note);
        }
      }
      var reportBtn = e.target.closest('[data-hub-report]');
      if (reportBtn && !reportBtn.disabled) return reviewHubReport(reportBtn);
    };
    app.oninput = function (e) {
      if (e.target && e.target.id === 'moderation-search') return onModerationSearch(e.target.value);
      if (e.target && e.target.id === 'mod-reason') {
        modState.reason = e.target.value;
        refillModerationTemplate(false);
      }
      if (e.target && e.target.id === 'mod-message') {
        modState.message = e.target.value;
        modState.messageEdited = modState.message !== modState.template;
      }
    };
    app.onchange = function (e) {
      if (window.WBFeedback && WBFeedback.onAdminChange(e)) return;
      if (e.target && e.target.id === 'mod-rule') {
        modState.rule = Number(e.target.value) || 1;
        refillModerationTemplate(false);
      }
    };
  }
  function paintBetaUnavailable() {
    var body = document.getElementById('beta-pricing-body');
    if (!body) return;
    body.innerHTML = '<div class="card" id="beta-pricing-wait"><div class="name">Not available yet</div><p class="mute">Beta pricing is not available yet. Apply the Beta pricing SQL in the Supabase SQL editor.</p></div>';
  }
  function paintBetaCard(status) {
    var body = document.getElementById('beta-pricing-body');
    if (!body || !status) return;
    var on = status.beta_enabled !== false;
    var count = status.locked_count;
    var limit = status.lock_limit || 100;
    var h = '<article class="card" id="beta-pricing-card">';
    h += '<div class="name">Beta pricing <span class="pill' + (on ? ' amber' : '') + '" id="beta-pricing-status">' + (on ? 'On' : 'Off') + '</span></div>';
    if (count != null) h += '<p class="mute" id="beta-locked-count">Locked Beta ' + esc(String(count)) + ' / ' + esc(String(limit)) + '</p>';
    h += '<p class="mute">' + (on
      ? 'New members pay the Beta price. The first 100 keep it for life.'
      : 'New members pay the standard price. Locked members keep the Beta rate.') + '</p>';
    h += '<div class="actions admin-halves">';
    if (on) h += '<button type="button" class="sm" id="beta-pricing-toggle" data-beta="off">Turn off</button>';
    else h += '<button type="button" class="pri sm" id="beta-pricing-toggle" data-beta="on">Turn on</button>';
    h += '</div></article>';
    body.innerHTML = h;
  }
  function loadBetaCard() {
    if (!WBAuth.betaPricingStatus) return paintBetaUnavailable();
    Promise.resolve().then(function () { return WBAuth.betaPricingStatus(); }).then(function (status) {
      if (hashPage() !== 'admin') return;
      paintBetaCard(status || {});
    }, function (err) {
      if (hashPage() !== 'admin') return;
      var missing = err && /not available|schema cache|could not find|PGRST/i.test((err && err.message) || '');
      if (missing) return paintBetaUnavailable();
      var body = document.getElementById('beta-pricing-body');
      if (!body) return;
      body.innerHTML = '<div class="errs" id="beta-pricing-error">' + esc((err && err.message) || 'Could not load Beta pricing.') + '</div>';
    });
  }
  function closeBetaOff() {
    var layer = document.getElementById('beta-off-confirm');
    if (layer) layer.remove();
  }
  function openBetaOff() {
    if (document.getElementById('beta-off-confirm')) return;
    var h = '<div class="pl-modal" id="beta-off-confirm" role="dialog" aria-modal="true" aria-labelledby="beta-off-title">';
    h += '<div class="card"><h3 id="beta-off-title">Turn Beta pricing off?</h3>';
    h += '<p class="mute">Unlocked members on a Beta price move to the standard price at their next renewal. There is no mid-cycle charge. Locked Beta-for-life members keep their rate.</p>';
    h += '<button type="button" class="pri" id="beta-off-yes" data-beta="confirm-off">Turn Beta off</button>';
    h += '<button type="button" id="beta-off-no" data-beta="cancel-off">Cancel</button></div></div>';
    app.insertAdjacentHTML('beforeend', h);
  }
  function applyBetaMode(enabled) {
    var yes = document.getElementById('beta-off-yes');
    var toggle = document.getElementById('beta-pricing-toggle');
    if (yes) yes.disabled = true;
    if (toggle) toggle.disabled = true;
    var run = WBAuth.setBetaMode ? WBAuth.setBetaMode(enabled) : Promise.reject(new Error('Beta pricing could not be changed.'));
    Promise.resolve(run).then(function () {
      renderAdmin();
    }, function (err) {
      if (yes) yes.disabled = false;
      if (toggle) toggle.disabled = false;
      var host = document.getElementById('beta-pricing-section');
      if (!host) return;
      var old = document.getElementById('beta-pricing-error');
      if (old) old.remove();
      host.insertAdjacentHTML('beforeend', '<div class="errs" id="beta-pricing-error">' + esc((err && err.message) || 'Beta pricing could not be changed.') + '</div>');
    });
  }
  function onBetaClick(button) {
    var action = button.getAttribute('data-beta');
    if (action === 'off') return openBetaOff();
    if (action === 'cancel-off') return closeBetaOff();
    if (action === 'confirm-off') return applyBetaMode(false);
    if (action === 'on') return applyBetaMode(true);
  }
  function paintHubCount(n) {
    var badge = document.getElementById('hub-report-count');
    if (!badge) return;
    var count = Math.max(0, Number(n) || 0);
    if (!count) {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('aria-label');
      return;
    }
    badge.hidden = false;
    badge.textContent = String(count);
    badge.setAttribute('aria-label', count === 1 ? '1 unreviewed report' : (count + ' unreviewed reports'));
  }
  var hubReportsSeq = 0;
  function paintHubReports(reports) {
    var seq = ++hubReportsSeq;
    var body = document.getElementById('hub-reports-body');
    if (!body) return;
    if (reports == null) {
      paintHubCount(0);
      body.innerHTML = '<div class="card" id="hub-reports-wait"><div class="name">Not available yet</div><p class="mute">Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.</p></div>';
      return;
    }
    if (reports.__err) {
      paintHubCount(0);
      var unavailable = reports.__err && /not available yet/i.test(reports.__err.message || '');
      if (unavailable) {
        body.innerHTML = '<div class="card" id="hub-reports-wait"><div class="name">Not available yet</div><p class="mute">' + esc(reports.__err.message) + '</p></div>';
      } else {
        body.innerHTML = '<div class="errs" id="hub-reports-error">' + esc((reports.__err && reports.__err.message) || 'Could not load reports.') + '</div>';
      }
      return;
    }
    var rows = Array.isArray(reports) ? reports : [];
    paintHubCount(rows.length);
    var paths = window.WBHub && WBHub.reportFacePaths ? WBHub.reportFacePaths(rows) : [];
    if (!paths.length) {
      rows.forEach(function (row) {
        if (!row) return;
        if (row.authorAvatarPath || row.author_avatar_path) paths.push(row.authorAvatarPath || row.author_avatar_path);
        if (row.reporterAvatarPath || row.reporter_avatar_path) paths.push(row.reporterAvatarPath || row.reporter_avatar_path);
      });
    }
    warmAdminFaces(paths).then(function () {
      if (seq !== hubReportsSeq || hashPage() !== 'admin') return;
      var again = document.getElementById('hub-reports-body');
      if (!again) return;
      again.innerHTML = window.WBHub ? WBHub.reportCardsHtml(rows) : '<div class="empty" id="hub-reports-empty">No reports waiting.</div>';
      fillAdminFaces(again);
    });
  }
  function reviewHubReport(button) {
    var action = button.getAttribute('data-hub-report');
    var id = button.getAttribute('data-id');
    if (action === 'view') {
      var postId = button.getAttribute('data-post');
      if (postId) go('#/hub/' + postId);
      return;
    }
    if (action === 'dismiss') {
      if (!WBAuth.hubDismissReport) return;
      button.disabled = true;
      WBAuth.hubDismissReport(id).then(function () {
        renderAdmin();
      }, function (err) {
        button.disabled = false;
        app.insertAdjacentHTML('afterbegin', '<div class="errs">' + esc((err && err.message) || 'Could not dismiss that report.') + '</div>');
      });
      return;
    }
    if (action === 'delete') {
      if (!WBAuth.hubDeleteReported) return;
      var kind = button.getAttribute('data-kind') === 'reply' ? 'reply' : 'post';
      if (!confirm(kind === 'reply' ? 'Delete this reply? This cannot be undone.' : 'Delete this post? This cannot be undone.')) return;
      button.disabled = true;
      WBAuth.hubDeleteReported({
        kind: kind,
        postId: button.getAttribute('data-post'),
        replyId: button.getAttribute('data-reply')
      }).then(function () {
        renderAdmin();
      }, function (err) {
        button.disabled = false;
        app.insertAdjacentHTML('afterbegin', '<div class="errs">' + esc((err && err.message) || 'Could not delete that.') + '</div>');
      });
    }
  }
  function reviewVerification(id, status, note) {
    if (!WBAuth.reviewVerification) return;
    var buttons = app.querySelectorAll('[data-verify]');
    Array.prototype.forEach.call(buttons, function (b) { b.disabled = true; });
    WBAuth.reviewVerification(id, status, note).then(function () {
      renderAdmin();
    }, function (err) {
      Array.prototype.forEach.call(buttons, function (b) { b.disabled = false; });
      var errEl = document.getElementById('note-err-' + id);
      if (status === 'declined' && errEl) {
        errEl.hidden = false;
        errEl.textContent = (err && err.message) || 'Could not decline that request.';
        return;
      }
      app.insertAdjacentHTML('afterbegin', '<div class="errs">' + esc((err && err.message) || 'Could not review that request.') + '</div>');
    });
  }
  function openWorkoutView(id) {
    var viewed = getW(id);
    titleEl.textContent = viewed ? viewed.name : 'Workouts';
    backBtn.hidden = false;
    // Calendar View: WBPreview.openView mounts the real player with track off.
    // Leaving it, including Back, returns to the workout list.
    if (!window.WBPreview || !viewed || !WBPreview.openView(app, viewed, function () { goWorkouts(); })) return goWorkouts();
    syncChrome();
  }
  function showBuilder() {
    ensureShare();
    scheduleAccountSync();
    var p = location.hash.replace(/^#\/?/, '').split('/');
    if (p[0] === 'view') return openWorkoutView(p[1]);
    var current = (p[0] === 'play' || p[0] === 'w') ? getW(p[1]) : null;
    if (current && current.sourceTrainerId && !cachedProfile && WBAuth.profile && profileLookup !== routeToken) {
      profileLookup = routeToken;
      var token = routeToken;
      WBAuth.profile().then(function (prof) {
        if (token !== routeToken) return;
        if (prof) cachedProfile = prof;
        showBuilder();
      }, function () {
        if (token !== routeToken) return;
        showBuilder();
      });
      return;
    }
    if (p[0] === 'play' && current && M.withoutStopwatch(current).items.length) {
      if (!workoutRunnable(current)) {
        toast(RUN_NEEDS_NUMBERS);
        return go('#/w/' + current.id);
      }
      titleEl.textContent = current.name; backBtn.hidden = false;
      WBPlayer.mount(app, current, data, persist, function () { go('#/w/' + current.id); }, {
        reschedule: {
          role: function () { return window.WBPrograms ? WBPrograms.roleOf(cachedProfile) : 'none'; },
          entries: function () { return data.programs || []; },
          go: go
        }
      });
      syncChrome();
      return;
    }
    if (p[0] === 'w' && current) {
      if (p[2] === 'ex') {
        if (copyLocked(current) || !workoutCanEdit(current)) return go('#/w/' + current.id);
        return renderEditor(current, p[3]);
      }
      if (p[2] === 'edit') {
        if (copyLocked(current) || !workoutCanEdit(current)) return go('#/w/' + current.id);
        return renderWorkout(current);
      }
      return renderWorkoutDetails(current);
    }
    renderList();
  }
  function openSends(token) {
    var requested = location.hash;
    backBtn.hidden = false;
    app.onclick = null; app.oninput = null; app.onchange = null;
    app.innerHTML = '<p class="mute">Loading…</p>';
    var pending;
    try { pending = WBAuth.session(); } catch (e) { return go('#/signin'); }
    if (!pending || !pending.then) return go('#/signin');
    pending.then(function (session) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      var profileP = WBAuth.profile ? WBAuth.profile() : Promise.resolve(null);
      profileP.then(function (profile) { return profile; }, function () { return null; }).then(function (profile) {
        if (token !== routeToken || location.hash !== requested) return;
        cachedProfile = profile || cachedProfile;
        if (!window.WBSends) return;
        WBSends.mount({
          app: app, titleEl: titleEl, backBtn: backBtn, go: go, toast: toast,
          profile: function () { return cachedProfile; },
          workouts: function () { return data.workouts; },
          applyCopies: function (list) { applyCopies(list || []); },
          renderDetails: function (w) { renderWorkoutDetails(w); }
        });
      });
    }).catch(function () {
      if (token !== routeToken || location.hash !== requested) return;
      go('#/signin');
    });
  }
  function openMessages(token) {
    var requested = location.hash;
    backBtn.hidden = false;
    app.onclick = null; app.oninput = null; app.onchange = null;
    app.innerHTML = '<p class="mute">Loading…</p>';
    var pending;
    try { pending = WBAuth.session(); } catch (e) { return go('#/signin'); }
    if (!pending || !pending.then) return go('#/signin');
    pending.then(function (session) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      if (!window.WBMessages) return;
      WBMessages.mount({
        app: app, titleEl: titleEl, backBtn: backBtn, go: go, toast: toast,
        onBadges: function () { refreshNavBadges(); }
      });
    }).catch(function () {
      if (token !== routeToken || location.hash !== requested) return;
      go('#/signin');
    });
  }
  function openHub(token) {
    var requested = location.hash;
    backBtn.hidden = false;
    app.onclick = null; app.oninput = null; app.onchange = null;
    app.innerHTML = '<p class="mute">Loading…</p>';
    var pending;
    try { pending = WBAuth.session(); } catch (e) { return go('#/signin'); }
    if (!pending || !pending.then) return go('#/signin');
    pending.then(function (session) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!session) return goSignedOutHome();
      if (!window.WBHub) {
        titleEl.textContent = 'Trainer Hub';
        app.innerHTML = '<div class="card" id="hub-wait"><div class="name">Not available yet</div><p class="mute">Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.</p></div>';
        return;
      }
      WBHub.mount({
        app: app, titleEl: titleEl, backBtn: backBtn, go: go, toast: toast,
        onBadges: function () { refreshNavBadges(); }
      });
    }).catch(function () {
      if (token !== routeToken || location.hash !== requested) return;
      go('#/signin');
    });
  }
  function circuitParts() {
    var body = '';
    try { body = String(location.hash || '').replace(/^#\/?/, '').split('?')[0]; } catch (e) { body = ''; }
    return body.split('/');
  }
  function guestCircuitHash() {
    var parts = circuitParts();
    if (parts[0] !== 'circuits' || parts[1] !== 'guest' || parts[2] !== 'view') return false;
    var q = '';
    try { q = String(location.hash || '').split('?')[1] || ''; } catch (e) {}
    return /(^|&)placement=/.test(q);
  }
  function openCircuits(token) {
    if (token !== routeToken) return;
    if (!circuitsAllowed(cachedProfile) && !guestCircuitHash()) return renderLevelNote(cachedProfile);
    backBtn.hidden = false;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    var parts = circuitParts();
    if (parts[0] === 'circuits' && (parts[2] === 'run' || parts[2] === 'view' || parts[2] === 'prepare') && parts[1] && parts[1] !== 'new') {
      if (!window.WBCircuitSession) {
        titleEl.textContent = 'Group Circuit Training';
        app.innerHTML = '<div class="card" id="circuit-wait"><div class="name">Not available yet</div><p class="mute">Group circuits are not available yet.</p></div>';
        return;
      }
      WBCircuitSession.mount({ app: app, titleEl: titleEl, backBtn: backBtn, go: go, toast: toast, onRendered: function () { syncChrome(); } });
      syncChrome();
      return;
    }
    if (!window.WBCircuits) {
      titleEl.textContent = 'Group Circuit Training';
      app.innerHTML = '<div class="card" id="circuit-wait"><div class="name">Not available yet</div><p class="mute">Group circuits are not available yet.</p></div>';
      return;
    }
    WBCircuits.mount({ app: app, titleEl: titleEl, backBtn: backBtn, go: go, toast: toast, onRendered: function () { syncChrome(); } });
    syncChrome();
  }
  function guestStampOf(w) {
    var stamp = (w.name || '') + '|' + (w.updatedAt || 0);
    try { stamp += JSON.stringify(w.items || []); } catch (e) {}
    return stamp;
  }
  function programsRequested() {
    if (hashPage() === 'programs' || hashPage() === 'preview') return true;
    try {
      if (new URLSearchParams(location.search).get('preview') === 'programs') return true;
      var q = location.hash.split('?')[1] || '';
      if (q && new URLSearchParams(q).get('preview') === 'programs') return true;
    } catch (e) {}
    return false;
  }
  function linkedWorkout(id, name, items) {
    if (!id || !Array.isArray(items) || !items.length) return null;
    var copy = items;
    try { copy = JSON.parse(JSON.stringify(items)); } catch (e) { copy = items.slice(); }
    return { id: String(id), name: name || 'Workout', items: copy };
  }
  function matchClientWorkout(row, workoutId) {
    if (!row) return null;
    var local = row.localId != null ? row.localId : (row.local_id != null ? row.local_id : row.id);
    if (String(local || '') !== String(workoutId || '')) return null;
    return linkedWorkout(local, row.name, row.items);
  }
  function firstClientWorkout(list, workoutId) {
    var found = null;
    (list || []).forEach(function (row) {
      if (!found) found = matchClientWorkout(row, workoutId);
    });
    return found;
  }
  // The linked client's workout, not a workout stored on this device.
  function loadLinkedWorkout(clientId, workoutId) {
    if (!clientId || !workoutId || !window.WBAuth) return Promise.resolve(null);
    function call(name) {
      var fn = WBAuth[name];
      if (typeof fn !== 'function') return Promise.resolve(null);
      return Promise.resolve().then(function () { return fn.call(WBAuth, clientId); }).then(function (value) {
        return value;
      }, function () { return null; });
    }
    return Promise.all([
      call('clientAccountWorkouts'),
      call('clientSentWorkouts'),
      call('clientWorkouts')
    ]).then(function (parts) {
      var account = parts[0];
      var accountRows = account && Array.isArray(account.workouts) ? account.workouts : (Array.isArray(account) ? account : []);
      var sent = Array.isArray(parts[1]) ? parts[1] : [];
      var own = Array.isArray(parts[2]) ? parts[2] : [];
      return firstClientWorkout(accountRows, workoutId) || firstClientWorkout(sent, workoutId) || firstClientWorkout(own, workoutId) || null;
    });
  }
  function trackedSessions() {
    var rows = Array.isArray(data.sessions) ? data.sessions.slice() : [];
    if (window.WBSharing) {
      var log = WBSharing.readLog(localStorage);
      if (Array.isArray(log)) rows = rows.concat(log);
    }
    return rows;
  }
  function openPrograms() {
    var gcalReturn = '';
    try {
      var flag = hashParam('gcal');
      if (flag === 'connected' || flag === 'error') gcalReturn = flag;
      var u = new URL(location.href);
      var changed = false;
      if (u.searchParams.get('preview') === 'programs') {
        u.searchParams.delete('preview');
        changed = true;
      }
      var hashQuery = (u.hash || '').split('?')[1] || '';
      if (hashQuery && new URLSearchParams(hashQuery).get('preview') === 'programs') changed = true;
      if (hashPage() !== 'programs') changed = true;
      if (changed || gcalReturn) {
        var search = u.searchParams.toString();
        var next = u.pathname + (search ? '?' + search : '') + '#/programs';
        history.replaceState(null, '', next);
      }
    } catch (e) {}
    app.onclick = null; app.oninput = null; app.onchange = null;
    if (!window.WBPreview) return;
    WBPreview.mount({
      app: app,
      titleEl: titleEl,
      backBtn: backBtn,
      data: data,
      persist: persistLocal,
      go: go,
      toast: toast,
      sessions: trackedSessions,
      loadProfile: function () { return ensureProfile(); },
      loadSession: function () { return WBAuth.session ? WBAuth.session() : Promise.resolve(null); },
      loadRoster: function () { return WBAuth.roster ? WBAuth.roster() : Promise.resolve(null); },
      loadShare: function () { return WBAuth.shareSetting ? WBAuth.shareSetting() : Promise.resolve(null); },
      loadClient: function (id) { return WBAuth.clientStatus ? WBAuth.clientStatus(id) : Promise.resolve(null); },
      loadEntries: function (ownerId) { return WBAuth.programEntries ? WBAuth.programEntries(ownerId) : Promise.reject(new Error('programs')); },
      loadEntriesFor: function (ownerIds) { return WBAuth.programEntriesFor ? WBAuth.programEntriesFor(ownerIds) : Promise.reject(new Error('programs')); },
      loadSessions: function (ownerIds) { return WBAuth.calendarSessions ? WBAuth.calendarSessions(ownerIds) : Promise.resolve([]); },
      loadClientWorkout: function (clientId, workoutId) { return loadLinkedWorkout(clientId, workoutId); },
      saveEntry: function (entry) { return WBAuth.saveProgramEntry ? WBAuth.saveProgramEntry(entry) : Promise.reject(new Error('programs')); },
      deleteEntry: function (entry) { return WBAuth.deleteProgramEntry ? WBAuth.deleteProgramEntry(entry.ownerId, entry.id) : Promise.reject(new Error('programs')); },
      loadCalendar: function (zone, token) { return WBAuth.calendarFeed ? WBAuth.calendarFeed(zone, token) : Promise.reject(Object.assign(new Error('local'), { local: true })); },
      loadGoogle: function () {
        return WBAuth.googleCalendarStatus ? WBAuth.googleCalendarStatus() : Promise.resolve({ connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false });
      },
      startGoogle: function (origin) {
        return WBAuth.connectGoogleCalendar ? WBAuth.connectGoogleCalendar(origin) : Promise.reject(new Error('Couldn\'t connect Google Calendar. Please try again.'));
      },
      disconnectGoogle: function () {
        return WBAuth.disconnectGoogleCalendar ? WBAuth.disconnectGoogleCalendar() : Promise.reject(new Error('Could not disconnect Google Calendar.'));
      },
      gcalReturn: gcalReturn,
      loadCircuits: function () { return WBAuth.circuits ? WBAuth.circuits() : Promise.resolve([]); },
      loadDrillSessions: function () {
        if (!circuitsAllowed(cachedProfile)) return Promise.resolve([]);
        if (!window.WBAuth || !WBAuth.drillSessions) return Promise.resolve([]);
        return WBAuth.drillSessions().then(function (rows) { return Array.isArray(rows) ? rows : []; }, function () { return []; });
      },
      loadDrills: function () {
        if (!circuitsAllowed(cachedProfile)) return Promise.resolve([]);
        if (!window.WBAuth || !WBAuth.drills) return Promise.resolve([]);
        return WBAuth.drills().then(function (rows) { return Array.isArray(rows) ? rows : []; }, function () { return []; });
      },
      loadGuestCircuits: function (clientId) {
        return WBAuth.circuitGuestPlacements ? WBAuth.circuitGuestPlacements(clientId) : Promise.resolve([]);
      },
      leaveGuestCircuit: function (placementId) {
        return WBAuth.circuitGuestRemove ? WBAuth.circuitGuestRemove(placementId) : Promise.reject(new Error('Could not remove that circuit.'));
      },
      resetCalendar: function (zone) { return WBAuth.resetCalendarFeed ? WBAuth.resetCalendarFeed(zone) : Promise.reject(Object.assign(new Error('local'), { local: true })); },
      onTracked: function () { capturePlayedSession(); },
      onRendered: function () { syncChrome(); }
    });
    syncChrome();
  }
  var scriptDone = {};
  var scriptJobs = {};
  var styleDone = {};
  var styleJobs = {};
  (function markBootFiles() {
    if (typeof document === 'undefined') return;
    var nodes = document.getElementsByTagName('script');
    var i;
    for (i = 0; i < nodes.length; i++) {
      var src = nodes[i].getAttribute('src');
      if (src) scriptDone[src] = true;
    }
    var links = document.getElementsByTagName('link');
    for (i = 0; i < links.length; i++) {
      if (links[i].getAttribute('rel') === 'stylesheet' && links[i].getAttribute('href')) styleDone[links[i].getAttribute('href')] = true;
    }
  })();
  function loadScript(src) {
    if (scriptDone[src]) return Promise.resolve();
    if (scriptJobs[src]) return scriptJobs[src];
    var job = new Promise(function (resolve, reject) {
      var settled = false;
      var timer = 0;
      var el = document.createElement('script');
      function succeed() {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        scriptDone[src] = true;
        resolve();
      }
      function fail() {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        delete scriptJobs[src];
        if (el.parentNode) el.parentNode.removeChild(el);
        reject(new Error('Could not load ' + src));
      }
      el.src = src;
      el.onload = succeed;
      el.onerror = fail;
      timer = setTimeout(fail, 8000);
      document.body.appendChild(el);
    });
    scriptJobs[src] = job;
    return job;
  }
  function loadStyle(href) {
    if (styleDone[href]) return Promise.resolve();
    if (styleJobs[href]) return styleJobs[href];
    var job = new Promise(function (resolve, reject) {
      var settled = false;
      var timer = 0;
      var link = document.createElement('link');
      function succeed() {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        styleDone[href] = true;
        resolve();
      }
      function fail() {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        delete styleJobs[href];
        if (link.parentNode) link.parentNode.removeChild(link);
        reject(new Error('Could not load ' + href));
      }
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = succeed;
      link.onerror = fail;
      timer = setTimeout(fail, 8000);
      document.head.appendChild(link);
    });
    styleJobs[href] = job;
    return job;
  }
  function loadFiles(files) {
    return (files || []).reduce(function (chain, src) {
      return chain.then(function () { return loadScript(src); });
    }, Promise.resolve());
  }
  function loadStyles(hrefs) {
    return Promise.all((hrefs || []).map(loadStyle)).then(function () {});
  }
  var WORKOUT_FILES = ['cardio.js', 'names.js', 'media.js', 'clock.js', 'player.js', 'tracking.js', 'messages.js', 'sends.js', 'programs.js'];
  var PREVIEW_FILES = ['programs.js', 'cardio.js', 'media.js', 'calendar.js', 'sheet-drag.js', 'clock.js', 'player.js', 'tracking.js', 'messages.js', 'preview.js'];
  var TRACK_FILES = ['cardio.js', 'media.js', 'history.js', 'dashboard.js', 'shares.js', 'tracking.js', 'programs.js', 'calendar.js', 'sheet-drag.js', 'clock.js', 'player.js', 'preview.js'];
  var CIRCUIT_FILES = ['circuit-model.js', 'drill-math.js', 'grid.js', 'circuits.js', 'circuit-history.js', 'clock.js', 'player.js', 'session.js'];
  var PLACE_FILES = ['vendor/leaflet/leaflet.js', 'places.js'];
  var PLACE_CSS = ['vendor/leaflet/leaflet.css'];
  function addFiles(into, list) {
    (list || []).forEach(function (file) { if (into.indexOf(file) === -1) into.push(file); });
  }
  function pageNeeds() {
    var page = hashPage();
    var files = [];
    var styles = [];
    if (accountSettingsPage()) addFiles(files, ['billing.js', 'download-data.js', 'sheet-drag.js']);
    else if (accountClientId()) addFiles(files, ['programs.js']);
    else if (page === 'subscriptions' || trialPickerWanted() || searchParam('trial') === '1') addFiles(files, ['billing.js']);
    else if (page === 'messages') addFiles(files, ['public-profile.js', 'messages.js', 'hub.js']);
    else if (page === 'hub') {
      addFiles(files, ['public-profile.js', 'hub.js']);
      if (hashBody().split('/')[1] === 'find') {
        addFiles(styles, PLACE_CSS);
        addFiles(files, PLACE_FILES);
      }
    } else if (page === 'tracking' || page === 'history') addFiles(files, TRACK_FILES);
    else if (page === 'programs' || page === 'preview') addFiles(files, PREVIEW_FILES);
    else if (page === 'circuits') addFiles(files, CIRCUIT_FILES);
    else if (page === 'drills') {
      var drillBits = hashBody().split('/');
      if (drillBits[1] === 'send') addFiles(files, WORKOUT_FILES);
      else if (drillBits[1] === 'new' || drillBits[2] === 'setup' || drillBits[2] === 'view' || drillBits[3] === 'view' || drillBits[4] === 'view') {
        addFiles(files, ['drill-math.js', 'drills.js']);
        if (drillBits[3] === 'view' || drillBits[4] === 'view') addFiles(files, ['drills-run.js']);
        addFiles(styles, ['drills.css']);
      } else if (drillBits[2] === 'run' || drillBits[3] === 'run' || drillBits[4] === 'run') {
        addFiles(files, ['drill-math.js', 'drills.js', 'drills-run.js']);
        addFiles(styles, ['drills.css']);
      } else if (drillBits[1] === 'sessions') {
        addFiles(styles, ['drills.css']);
      }
    }
    else if (page === 'workouts' || page === 'w' || page === 'play' || page === 'view' || page === 'send' || page === 'received') {
      addFiles(files, WORKOUT_FILES);
      if (page === 'view') addFiles(files, PREVIEW_FILES);
    }
    if (programsRequested()) addFiles(files, PREVIEW_FILES);
    return { files: files, styles: styles };
  }
  function assetsReady(need) {
    var i;
    for (i = 0; i < need.files.length; i++) if (!scriptDone[need.files[i]]) return false;
    for (i = 0; i < need.styles.length; i++) if (!styleDone[need.styles[i]]) return false;
    return true;
  }
  function loadNeed(need) {
    return loadStyles(need.styles).then(function () { return loadFiles(need.files); });
  }
  function showModuleSpinner() {
    if (!app) return;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    var spin = window.WBSpinner ? WBSpinner.html({ label: 'Loading' }) : '';
    app.innerHTML = '<div id="module-loading" style="display:flex;justify-content:center;padding:48px 0">' + spin + '</div>';
  }
  window.WBEnsureScripts = function (files) { return loadFiles(files); };
  window.WBPageScripts = pageNeeds;
  function route() {
    if (!gaBareHash()) stopPublicAnalytics();
    trialPickerLive = false;
    clearStaleTrialFlags();
    profileOpenGen++;
    closeAccountMenu();
    navGateReady = false;
    if (!accountClientId()) clientAccountView = false;
    if (hashPage() !== 'account') {
      clientInfoEditing = false;
      clearCardDirty();
    }
    accessWaitOn = false;
    if (hashPage() !== 'subscriptions') fcReset();
    capturePlayedSession();
    if (hashPage() !== 'workouts' && hashPage() !== 'drills') {
      drillReq++;
      drillLoadedFor = 0;
      drillLoadFailedFor = 0;
    }
    if (hashPage() !== 'programs' && hashPage() !== 'preview' && !scheduledSessionRoute()) clearCalendarFrom();
    var token = ++routeToken;
    window.WBPlayer && WBPlayer.unmount();
    window.WBMessages && WBMessages.stop();
    window.WBHub && WBHub.stop();
    window.WBSends && WBSends.stop();
    window.WBCircuitSession && WBCircuitSession.stop();
    window.WBCircuits && WBCircuits.stop();
    window.WBDrills && WBDrills.stop();
    window.WBDrillRun && WBDrillRun.stop();
    window.WBPreview && WBPreview.unmount();
    document.body.classList.remove('playing', 'wp-plan');
    // Previous page is still mounted. Drop a leftover plan note before chrome
    // sync so #/send and the Circuits list are not mistaken for a plan gate.
    if ((hashPage() === 'send' || (hashPage() === 'drills' && hashBody().split('/')[1] === 'send') || (hashPage() === 'circuits' && !hashBody().split('/')[1])) && app && document.getElementById('level-note')) app.innerHTML = '';
    syncFieldPage();
    var need = pageNeeds();
    if (!assetsReady(need)) {
      var waitToken = token;
      showModuleSpinner();
      loadNeed(need).then(function () {
        if (waitToken !== routeToken) return;
        route();
      }, function () {
        if (waitToken !== routeToken) return;
        if (app) app.innerHTML = '<p class="errs" id="module-error">Could not load this page. Check your connection and try again.</p>';
      });
      return;
    }
    var page = hashPage();
    captureInvite();
    showHeaderSignIn(false);
    // A bare visit keeps the marketing page up while the session check runs, so
    // signed-out visitors never see the empty Workouts header. A stored session
    // already hid it. Invite and recovery visits hide it here and open their own screen.
    var publicRoot = (location.hash === '' || location.hash === '#') && !(linkInviteCode() || inviteArrival);
    var confirmNow = !confirmSettled && WBAuth.confirmArrival && WBAuth.confirmArrival();
    var recoveryNow = recoveryPhase === 'checking' || recoveryPhase === 'form' || recoveryPhase === 'retry' ||
      (!recoverySettled && !recoveryPhase && WBAuth.recoveryArrival && WBAuth.recoveryArrival()) ||
      (!recoverySettled && !recoveryPhase && recoveryLocked());
    if (publicRoot && !trialPickerWanted() && !recoveryNow && !confirmNow && confirmPhase !== 'checking' && !storedSession() && !signedInNow) showLanding();
    else hideLanding();
    // A confirm-email link is claimed before recovery. The same ?code= shape
    // is a reset only when it is not a signup confirmation.
    if (confirmPhase === 'checking') return;
    if (confirmNow) return beginConfirm(token);
    // Recovery links are claimed before any guard replaces the hash or sends
    // a signed-out person to the normal sign-in page.
    if (recoveryPhase === 'checking') return renderReset();
    if (recoveryPhase === 'form' || recoveryPhase === 'retry') {
      if (page !== 'reset') replaceAuthHash('#/reset');
      return renderReset(recoveryPhase === 'retry' ? recoveryMessage : '', recoveryPhase === 'retry');
    }
    if (!recoverySettled && !recoveryPhase && WBAuth.recoveryArrival && WBAuth.recoveryArrival()) return beginRecovery(token);
    if (!recoverySettled && !recoveryPhase && recoveryLocked()) return resumeRecovery(token);
    // Sign-in, create-account, and forgot/reset password stay reachable with no session.
    // A signed-out visit that carries an invite code opens create-account with the code filled in.
    // Sign-in has no code box. A stored code is redeemed only for the sign-up that entered it.
    // A bare visit with no invite keeps the public landing.
    // Any other signed-out visit, including #/subscriptions, opens the landing page.
    // Recovery links are claimed above. A failed session check still opens sign-in.
    if (hashParam('checkout') === 'success') pendingCheckoutSuccess = true;
    if (hashParam('trial') === '1' && hashParam('checkout') === 'success') pendingTrialSuccess = true;
    if (hashParam('trial') === '1' && hashParam('session_id')) {
      pendingTrialSuccess = true;
      pendingTrialSessionId = hashParam('session_id');
    } else if (pendingTrialSuccess && hashParam('session_id')) {
      pendingTrialSessionId = hashParam('session_id');
    }
    if (!ownAccountPage()) stopTrialWatch();
    // Any route change leaves the repeat-trial notice, so drop its flag.
    repeatTrialOn = false;
    if (!trialPickerWanted()) trialPickerNotice = '';
    if (profileSheetRequired && signedInNow && !ownAccountPage()) return go(nameGateHash());
    if (page === 'signin' || page === 'join' || page === 'forgot' || page === 'reset') {
      if (!(profileSheetRequired && signedInNow)) {
        profileGateOn = false;
        closeProfileSheet(true);
      }
    } else closeProfileSheet(false);
    syncHeaderSignOut();
    showHeaderSignIn(false);
    // The arrival flag only forces the first landing onto create-account. Once that
    // page is open, a later hash without ?invite= can show Subscriptions.
    if (page === 'signin' && inviteArrival) return go('#/join');
    if (page === 'signin' || page === 'join') inviteArrival = '';
    if (page === 'signin') { renderSign('in'); noteInviteVisitSession(); return; }
    if (page === 'join') { renderSign('up'); noteInviteVisitSession(); return; }
    if (page === 'forgot') return renderForgot();
    if (page === 'reset') {
      recoveryPhase = 'invalid';
      recoverySettled = true;
      return renderReset();
    }
    var requested = location.hash;
    app.innerHTML = '';
    app.onclick = null; app.oninput = null; app.onchange = null;
    var pending;
    try { pending = WBAuth.session(); } catch (e) {
      if (!inviteVisitReading && !inviteVisitChecked && inviteVisit && pendingCode() === inviteVisit) rememberCode('');
      hideLanding();
      return go('#/signin');
    }
    if (!pending || !pending.then) { hideLanding(); return go('#/signin'); }
    pending.then(function (session) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!session) {
        signedInNow = false;
        finishTrialReturn();
        if (!inviteVisitReading) finishInviteVisitCheck(null);
        if (trialPickerWanted()) {
          hideLanding();
          return goTrialCreateAccount();
        }
        if (publicRoot && !recoveryNow && (location.hash === '' || location.hash === '#')) {
          showLanding();
          startPublicAnalytics();
          return;
        }
        hideLanding();
        return goSignedOutHome();
      }
      signedInNow = true;
      hideLanding();
      // A visit read still running must not bind this account.
      if (!inviteVisitReading) finishInviteVisitCheck(session);
      dropForeignInvite(session);
      if (trialPickerWanted()) return renderTrialPicker(session);
      if (page === 'subscriptions') return renderSubscriptions();
      openSignedIn(token, requested, page);
    }).catch(function (err) {
      if (token !== routeToken || location.hash !== requested) return;
      if (!inviteVisitReading && !inviteVisitChecked && inviteVisit && pendingCode() === inviteVisit) rememberCode('');
      hideLanding();
      if (page === 'subscriptions') return showSignInNotice((err && err.message) || 'Could not reach sign-in', true);
      go('#/signin');
    });
  }
  function releasePendingImage() {
    if (!draft || !draft.pendingUrl) return;
    try { URL.revokeObjectURL(draft.pendingUrl); } catch (e) {}
    draft.pendingUrl = '';
  }
  var navLinksEl = document.getElementById('nav-links');
  if (navLinksEl) navLinksEl.addEventListener('click', function (e) {
    if (!profileSheetRequired) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
  }, true);
  [
    ['messages-nav', 'messages'],
    ['hub-nav', 'hub'],
    ['tracking-open', 'tracking'],
    ['workouts-nav', 'workouts']
  ].forEach(function (pair) {
    var link = document.getElementById(pair[0]);
    if (!link) return;
    link.addEventListener('click', function () {
      navSection = pair[1];
      markNavSeen(pair[1]);
    });
  });
  window.addEventListener('hashchange', function () {
    closeLibStill();
    if (draft) abandonDraftImage(draft);
    releasePendingImage();
    draft = null;
    if (hashPage() !== 'signin') pendingSignNotice = null;
    // While a recovery link is still being read, ignore hash churn from the
    // auth client so the token is not thrown away for the sign-in page.
    if (recoveryPhase !== 'checking' && confirmPhase !== 'checking') route();
    window.scrollTo(0, 0);
  });
  window.addEventListener('popstate', function () { closeLibStill(); });
  window.addEventListener('resize', function () {
    if (document.body.classList.contains('trial-page') && !trialPickerShowing()) paintTrialBackground(true);
    if (document.body.classList.contains('r5-page')) paintR5Background(true);
  });

  // ---------- Exercise history ----------
  function historyImageKey(stableKey) {
    if (!stableKey) return '';
    var found = '';
    (data.workouts || []).forEach(function (w) {
      (w && w.items || []).forEach(function (it) {
        if (!it || String(it.id) !== String(stableKey)) return;
        var media = M.cleanMedia(it.media);
        if (media && media.kind === 'custom') found = media.imagePath || media.imageKey || media.dataUrl || '';
      });
    });
    return found;
  }
  function bindHistoryImages() {
    Array.prototype.forEach.call(app.querySelectorAll('.hx-thumb img'), function (img) {
      function drop() {
        var thumb = img.closest ? img.closest('.hx-thumb') : null;
        if (thumb && thumb.parentNode) thumb.parentNode.removeChild(thumb);
      }
      img.addEventListener('error', drop);
      if (img.complete && img.naturalWidth === 0) drop();
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-hx-img]'), function (el) {
      var key = el.getAttribute('data-hx-img');
      var seq = (el._imgSeq = (el._imgSeq || 0) + 1);
      function paint(u) {
        if (!el.isConnected || el._imgSeq !== seq) return;
        Array.prototype.forEach.call(el.querySelectorAll('img'), function (img) {
          if (img.parentNode) img.parentNode.removeChild(img);
        });
        if (!u) {
          if (el.parentNode) el.parentNode.removeChild(el);
          return;
        }
        var img = document.createElement('img');
        img.alt = '';
        img.src = u;
        el.appendChild(img);
      }
      if (M.isExerciseImagePath && M.isExerciseImagePath(key)) {
        function localKey() {
          var found = '';
          (data.workouts || []).forEach(function (w) {
            (w && w.items || []).forEach(function (it) {
              var media = M.cleanMedia(it && it.media);
              if (media && media.kind === 'custom' && media.imagePath === key && media.imageKey) found = media.imageKey;
            });
          });
          return found;
        }
        var sync = window.WBAuth && WBAuth.exerciseImageUrlSync ? WBAuth.exerciseImageUrlSync(key) : '';
        function paintSigned(u) {
          paint(u);
          if (!el.isConnected || el._imgSeq !== seq) return;
          var img = el.querySelector('img');
          if (!img) return;
          function failed() {
            if (!el.isConnected || el._imgSeq !== seq) return;
            // Drop the broken signed image first so the local copy replaces it.
            if (img.parentNode) img.parentNode.removeChild(img);
            paintLocal();
          }
          img.addEventListener('error', failed);
          if (img.complete && img.naturalWidth === 0) failed();
        }
        function paintLocal() {
          var local = localKey();
          if (!local || !window.WBMedia) { paint(''); return; }
          WBMedia.url(local).then(function (u) {
            if (el._imgSeq !== seq) return;
            paint(u);
          }).catch(function () { if (el._imgSeq === seq) paint(''); });
        }
        if (sync) {
          paintSigned(sync);
          return;
        }
        if (!window.WBAuth || !WBAuth.exerciseImageUrl) { paintLocal(); return; }
        WBAuth.exerciseImageUrl(key).then(function (u) {
          if (el._imgSeq !== seq) return;
          if (u) paintSigned(u);
          else paintLocal();
        }, function () { if (el._imgSeq === seq) paintLocal(); });
        return;
      }
      if (M.isDataImageUrl && M.isDataImageUrl(key)) { paint(key); return; }
      if (!window.WBMedia) { paint(''); return; }
      WBMedia.url(key).then(paint).catch(function () { paint(''); });
    });
  }
  function historyOpts() {
    return { stillBase: gifBase(), imageKey: historyImageKey };
  }
  // Keyboard moves between Tracking tabs. The id is restored after the page
  // rebuilds, including the second paint once history rows arrive.
  var trackingKeyFocus = '';
  var shareUnread = 0;
  var shareRows = [];
  var shareLoadError = false;
  var trainerRoster = { clients: [] };
  var editorClient = '';
  var trackingClient = '';
  var clientShareMap = {};
  var clientShareGen = 0;
  var trainerOrder = null;
  var trainerModel = null;
  var dashboardEditing = false;
  var editDraft = null;
  var historyListView = 'workout';
  var historySets = [];
  var historyDrills = { sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
  var historyUnavailable = false;
  var historyDrillBusy = false;
  function historyParts() {
    return hashBody().split('/');
  }
  // #/history/client/<id>/... keeps the picked person in the address so a
  // reload still reads that client. Own details stay #/history/session/<id>.
  function historyClientOffset() {
    var parts = historyParts();
    return hashPage() === 'history' && parts[1] === 'client' ? 2 : 0;
  }
  function historySessionId() {
    if (hashPage() !== 'history') return '';
    var parts = historyParts();
    var at = historyClientOffset() + 1;
    if (parts[at] !== 'session' || !parts[at + 1]) return '';
    var raw = parts.slice(at + 1).join('/');
    try { return decodeURIComponent(raw); } catch (e) { return raw; }
  }
  function historyRouteKey() {
    if (hashPage() !== 'history') return '';
    if (historySessionId()) return '';
    var parts = historyParts();
    var at = historyClientOffset();
    if (at) return parts[at + 1] ? decodeHashPart(parts[at + 1]) : '';
    return parts[1] || '';
  }
  function historyFocusKey() {
    var sessionId = historySessionId();
    if (sessionId) return 'session:' + sessionId;
    return historyRouteKey();
  }
  function showingHistoryList() {
    if (hashPage() === 'history') return !historyFocusKey();
    return hashPage() === 'tracking' && hashBody().split('/')[1] !== 'dashboard';
  }
  function historyViewCurrent(token, key) {
    if (token !== routeToken) return false;
    if (key) return hashPage() === 'history' && historyFocusKey() === key;
    return showingHistoryList();
  }
  function trackingTabHtml(id, label, on, extra) {
    var track = id === 'tracking-tab-dashboard' ? 'dashboard' : 'history';
    return '<button type="button" id="' + id + '" role="tab" data-track="' + track + '"' +
      ' aria-selected="' + (on ? 'true' : 'false') + '" aria-controls="tracking-panel" tabindex="' + (on ? '0' : '-1') + '"' +
      (on ? ' class="on"' : '') + '>' + label + (extra || '') + '</button>';
  }
  function trackingTabsHtml(which) {
    var historyOn = which !== 'dashboard';
    // dashboard-count is the red number of shared dashboards not yet opened.
    return '<div class="seg" id="tracking-tabs" role="tablist" aria-label="Tracking">' +
      trackingTabHtml('tracking-tab-history', 'History', historyOn) +
      trackingTabHtml('tracking-tab-dashboard', 'Dashboard', !historyOn, '<span class="dashboard-count" id="dashboard-count" hidden></span>') +
      '</div>';
  }
  function trackingShell(which, body) {
    var tabId = which === 'dashboard' ? 'tracking-tab-dashboard' : 'tracking-tab-history';
    return trackingTabsHtml(which) +
      '<div id="tracking-panel" role="tabpanel" aria-labelledby="' + tabId + '">' + body + '</div>';
  }
  function paintDashboardCount(n) {
    var badge = document.getElementById('dashboard-count');
    if (!badge) return;
    var count = Math.max(0, Number(n) || 0);
    if (!count) {
      badge.hidden = true;
      badge.textContent = '';
      badge.removeAttribute('aria-label');
      return;
    }
    badge.hidden = false;
    badge.textContent = String(count);
    badge.setAttribute('aria-label', count === 1 ? '1 shared dashboard' : (count + ' shared dashboards'));
  }
  function bindTrackingTabs(settle) {
    var tabs = document.getElementById('tracking-tabs');
    if (!tabs) return;
    tabs.onkeydown = function (e) {
      var buttons = Array.prototype.slice.call(tabs.querySelectorAll('[role="tab"]'));
      var current = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null;
      if (!current || buttons.indexOf(current) < 0) return;
      if (e.key === 'Enter' || e.key === ' ') {
        trackingKeyFocus = current.id;
        return;
      }
      var delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : null;
      var index = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : null;
      if (delta == null && index == null) return;
      e.preventDefault();
      var i = buttons.indexOf(current);
      var next = index == null ? buttons[(i + delta + buttons.length) % buttons.length] : buttons[index];
      trackingKeyFocus = next.id;
      next.click();
    };
    var selected = tabs.querySelector('[role="tab"][aria-selected="true"]');
    // A click or arrow can land after an older tab id was saved. Follow the
    // tab that is actually selected, including the paint while history loads.
    if (!selected || (trackingKeyFocus && trackingKeyFocus !== selected.id)) trackingKeyFocus = selected ? selected.id : '';
    if (!trackingKeyFocus) return;
    selected.focus();
    if (settle) trackingKeyFocus = '';
  }
  function onTrackingClick(e) {
    var tab = e.target.closest('[data-track]');
    if (!tab) return false;
    var which = tab.getAttribute('data-track') === 'dashboard' ? 'dashboard' : 'history';
    var dest = trackingHash(which, trainerAccount() ? activeTrackingClient() : '');
    if (location.hash === dest) trackingKeyFocus = '';
    else {
      trackingKeyFocus = tab.id;
      go(dest);
    }
    return true;
  }
  function paintTracking(which, body, settle) {
    titleEl.textContent = 'Tracking';
    app.innerHTML = trackingShell(which, body);
    bindTrackingTabs(!!settle);
    paintDashboardCount(countsShares() ? shareUnread : 0);
    if (document.body.classList.contains('r5-page')) paintR5Background(true);
    app.onclick = function (e) {
      if (onTrackingClick(e)) return;
      if (onDashboardClick(e)) return;
      if (which !== 'history') return;
      if (e.target.closest('#history-drill-retry')) {
        reloadDrillHistory(!!(historyDrills && historyDrills.moreFailed));
        return;
      }
      if (e.target.closest('#history-drill-more')) {
        reloadDrillHistory(true);
        return;
      }
      var viewBtn = e.target.closest('[data-history-view]');
      if (viewBtn) {
        var nextView = viewBtn.getAttribute('data-history-view') === 'exercise' ? 'exercise' : 'workout';
        if (nextView !== historyListView) {
          historyListView = nextView;
          paintHistory('', historySets, historyUnavailable);
        }
        return;
      }
      var sessionBtn = e.target.closest('[data-session]');
      if (sessionBtn) {
        go(historyDetailHash('session', sessionBtn.getAttribute('data-session') || ''));
        return;
      }
      var button = e.target.closest('[data-history]');
      if (!button) return;
      go(historyDetailHash('exercise', button.getAttribute('data-history')));
    };
    bindPicker();
  }
  function freeClient() {
    if (!cachedProfile || !window.WBPrograms) return false;
    return WBPrograms.roleOf(cachedProfile) === 'free_client';
  }
  // Free clients, and anyone who chose a plan but has not paid, open shared
  // copies instead of a live sheet. Choosing Enthusiast, Trainer, or Master
  // Trainer without an active membership leaves membership at none.
  function shareInbox() {
    return freeClient() || !!(window.WBDashboard && !WBDashboard.allowed(cachedProfile) && !dashboardTrainer());
  }
  // A paid Enthusiast keeps the live, view-only sheet and can also open shares.
  function paidEnthusiast() {
    return !!(cachedProfile && cachedProfile.membership === 'enthusiast');
  }
  function countsShares() {
    return shareInbox() || paidEnthusiast();
  }
  function trainerAccount() {
    return !!(window.WBPrograms && WBPrograms.isTrainer(WBPrograms.roleOf(cachedProfile)));
  }
  function trackingTail() {
    var parts = hashBody().split('/');
    var id = parts[3] || '';
    try { id = decodeURIComponent(id); } catch (e) {}
    return { dashboard: parts[1] === 'dashboard', kind: parts[2] || '', id: id };
  }
  function onDashboard(token) {
    return token === routeToken && hashPage() === 'tracking' && trackingTail().dashboard;
  }
  function refreshShareCount(token) {
    if (!countsShares()) {
      shareUnread = 0;
      shareRows = [];
      shareLoadError = false;
      return Promise.resolve({ rows: [], error: false });
    }
    var pending;
    try { pending = WBAuth.myShares ? WBAuth.myShares() : Promise.resolve({ unavailable: true, shares: [] }); }
    catch (e) { pending = Promise.resolve({ unavailable: true, shares: [] }); }
    return Promise.resolve(pending).then(function (res) {
      if (token !== routeToken || !countsShares()) return { rows: shareRows.slice(), error: false };
      if (res && res.error) return shareLoadFailed(token);
      shareLoadError = false;
      var rows = res && Array.isArray(res.shares) ? res.shares : [];
      shareRows = window.WBShares ? WBShares.byNewest(rows) : rows.slice();
      shareUnread = window.WBShares ? WBShares.unread(shareRows) : 0;
      paintDashboardCount(shareUnread);
      return { rows: shareRows.slice(), error: false };
    }, function () {
      return shareLoadFailed(token);
    });
  }
  function shareLoadFailed(token) {
    if (token !== routeToken || !countsShares()) return { rows: [], error: true };
    shareLoadError = true;
    paintDashboardCount(shareUnread);
    return { rows: shareRows.slice(), error: true };
  }
  // An Enthusiast is membership or intended plan, or the roster plan label.
  // Free Clients stay Free Clients. Same rule as the All-clients calendar.
  function enthusiastClient(c) {
    if (!c) return false;
    if (c.enthusiast === true) return true;
    if (window.WBPrograms && WBPrograms.ownerPlanOf(c) === 'enthusiast') return true;
    var membership = String(c.membership || '').toLowerCase();
    var intended = String(c.intended_plan || c.intendedPlan || '').toLowerCase();
    return membership.indexOf('enthusiast') !== -1 || intended === 'enthusiast';
  }
  function clientChoices() {
    var free = [];
    var fans = [];
    var rows = trainerRoster && Array.isArray(trainerRoster.clients) ? trainerRoster.clients : [];
    rows.forEach(function (c) {
      if (!c || !window.WBShares || !WBShares.isUuid(c.id)) return;
      var enthusiast = enthusiastClient(c);
      var name = personLabel(c);
      if (!name) name = enthusiast ? 'Enthusiast' : 'Client';
      var choice = {
        id: String(c.id),
        name: name,
        plan: c.plan || '',
        membership: c.membership || '',
        enthusiast: enthusiast
      };
      if (enthusiast) fans.push(choice);
      else free.push(choice);
    });
    return free.concat(fans);
  }
  function clientRecord(id) {
    var found = null;
    clientChoices().forEach(function (c) { if (c.id === id) found = c; });
    return found;
  }
  // Any connected client can receive a frozen copy, including a paid Enthusiast.
  // Their live sheet stays in place. The roster plan label does not decide.
  function receivesShares(client) {
    return !!(client && client.id);
  }
  function clientShareStatus(id) {
    if (!Object.prototype.hasOwnProperty.call(clientShareMap, id)) return undefined;
    return clientShareMap[id];
  }
  // Free Clients are always visible. An Enthusiast is visible only while
  // share_status says sharing is on. A missing answer stays hidden.
  function clientShared(choice) {
    if (!choice || !choice.enthusiast) return true;
    var status = clientShareStatus(choice.id);
    if (!status || typeof status.shared !== 'boolean' || typeof status.enthusiast !== 'boolean') return false;
    if (status.enthusiast !== true) return true;
    return status.shared === true;
  }
  function clientMenuLabel(choice) {
    if (choice && choice.enthusiast && !clientShared(choice)) return choice.name + ' · Not shared';
    return choice ? choice.name : '';
  }
  function notSharedHtml() {
    return '<div class="card" id="tracking-private"><div class="name">Not shared</div><p class="mute">This Enthusiast has turned off sharing.</p></div>';
  }
  function clientMissingHtml() {
    return '<div class="card" id="client-missing"><div class="name">That client is not connected.</div></div>';
  }
  function decodeHashPart(value) {
    try { return decodeURIComponent(value || ''); } catch (e) { return value || ''; }
  }
  // Null means this hash does not name a person. An empty string is the
  // trainer's own tracking. A client detail keeps the id in the address.
  function trackingClientFromHash() {
    var parts = hashBody().split('/');
    if (hashPage() === 'history') {
      if (parts[1] === 'client') return decodeHashPart(parts[2] || '');
      return null;
    }
    if (hashPage() !== 'tracking') return null;
    if (parts[1] === 'dashboard') {
      if (parts[2] === 'client') return decodeHashPart(parts[3] || '');
      return '';
    }
    if (parts[1] === 'client') return decodeHashPart(parts[2] || '');
    return '';
  }
  function activeTrackingClient() {
    var fromHash = trackingClientFromHash();
    if (fromHash != null) {
      trackingClient = fromHash;
      return fromHash;
    }
    return trackingClient || '';
  }
  function trackingHash(which, clientId) {
    var id = clientId || '';
    if (!id || !window.WBShares || !WBShares.isUuid(id)) id = '';
    if (which === 'dashboard') {
      return id ? '#/tracking/dashboard/client/' + encodeURIComponent(id) : '#/tracking/dashboard';
    }
    return id ? '#/tracking/client/' + encodeURIComponent(id) : '#/tracking';
  }
  function historyDetailHash(kind, value) {
    var piece = kind === 'session'
      ? 'session/' + encodeURIComponent(value || '')
      : encodeURIComponent(value || '');
    var clientId = trainerAccount() ? activeTrackingClient() : '';
    if (clientId && window.WBShares && WBShares.isUuid(clientId)) {
      return '#/history/client/' + encodeURIComponent(clientId) + '/' + piece;
    }
    return '#/history/' + piece;
  }
  function historyListHash() {
    var id = trainerAccount() ? (activeTrackingClient() || '') : '';
    return trackingHash('history', id);
  }
  function pickerHtml(selected) {
    if (!trainerAccount() || !window.WBPreview) return '';
    var options = [{ value: '', label: selfOptionLabel() }];
    clientChoices().forEach(function (c) { options.push({ value: c.id, label: clientMenuLabel(c) }); });
    return '<div id="client-pick-wrap">' + WBPreview.clientSelectHtml({
      id: 'client-pick',
      label: 'Client',
      selected: selected || '',
      options: options
    }) + '</div>';
  }
  function readRoster() {
    var pending;
    try { pending = WBAuth.roster ? WBAuth.roster() : Promise.resolve(null); }
    catch (e) { pending = Promise.resolve(null); }
    return Promise.resolve(pending).then(function (res) {
      trainerRoster = res && Array.isArray(res.clients) ? res : { clients: [] };
      return trainerRoster;
    }, function () {
      trainerRoster = { clients: [] };
      return trainerRoster;
    });
  }
  function loadClientShares() {
    var gen = ++clientShareGen;
    return readRoster().then(function () {
      if (gen !== clientShareGen) return clientShareMap;
      var people = clientChoices().filter(function (c) { return c.enthusiast; });
      if (!people.length || !window.WBAuth || typeof WBAuth.clientStatus !== 'function') {
        var locked = {};
        people.forEach(function (c) { locked[c.id] = null; });
        if (gen === clientShareGen) clientShareMap = locked;
        return clientShareMap;
      }
      return Promise.all(people.map(function (c) {
        return Promise.resolve().then(function () { return WBAuth.clientStatus(c.id); }).then(function (status) {
          if (!status || typeof status.shared !== 'boolean' || typeof status.enthusiast !== 'boolean') return { id: c.id, status: null };
          return { id: c.id, status: status };
        }, function () {
          return { id: c.id, status: null };
        });
      })).then(function (rows) {
        if (gen !== clientShareGen) return clientShareMap;
        var next = {};
        rows.forEach(function (row) { next[row.id] = row.status; });
        clientShareMap = next;
        return clientShareMap;
      });
    });
  }
  function bindPicker() {
    var sel = document.getElementById('client-pick');
    if (!sel) return;
    sel.onchange = function () {
      var clientId = sel.value;
      var which = hashPage() === 'tracking' && hashBody().split('/')[1] === 'dashboard' ? 'dashboard' : 'history';
      go(trackingHash(which, clientId));
    };
  }
  function selfOptionLabel() {
    return 'My Tracking';
  }
  function trainerName() {
    var p = cachedProfile || {};
    var name = personLabel({ display_name: p.display_name, plan: 'Trainer' });
    if (!name || name.indexOf('@') !== -1) name = 'Trainer';
    return name.slice(0, 80);
  }
  function dashboardDay() {
    var d = dashboardNow();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  // Paid plans, the 2-week free trial, and complimentary accounts all set
  // membership. An unpaid intended_plan does not open the trainer editor.
  function dashboardMembership() {
    var membership = cachedProfile && cachedProfile.membership;
    if (membership === 'trainer' || membership === 'master_trainer' || membership === 'enthusiast') return membership;
    return '';
  }
  function dashboardTrainer() {
    var membership = dashboardMembership();
    return membership === 'trainer' || membership === 'master_trainer';
  }
  function dashboardStandard() {
    return window.WBShares ? WBShares.standard(dashboardMembership()) : [];
  }
  function dashboardOrderOf(list) {
    return window.WBShares ? WBShares.orderOf(list, dashboardMembership()) : (list || []).slice();
  }
  var layoutWrite = Promise.resolve();
  var layoutLoaded = false;
  var layoutCanSave = false;
  var ownLayoutOrder = null;
  function paintClientEditor() {
    if (!window.WBDashboard || !trainerModel) return;
    var self = !editorClient;
    var order = visibleOrder();
    var editor = WBDashboard.editorHtml(trainerModel, order, {
      self: self,
      share: !self && receivesShares(clientRecord(editorClient)),
      editing: dashboardEditing,
      membership: dashboardMembership()
    });
    var pick = pickerHtml(editorClient);
    if (pick) editor = editor.replace('<div id="dash-editor">', '<div id="dash-editor" class="dash-top">' + pick);
    var body = editor;
    paintTracking('dashboard', body, true);
  }
  function rememberOwnOrder(order) {
    ownLayoutOrder = Array.isArray(order) ? order.slice() : null;
  }
  // A failed read is not "never saved". Keep the last own-dashboard order.
  // trainerOrder is also the client editor's working list, so it is not the fallback.
  function adoptOwnOrder(res) {
    if (!window.WBShares) {
      layoutCanSave = false;
      return Array.isArray(ownLayoutOrder) ? ownLayoutOrder.slice() : [];
    }
    if (!res || res.error) {
      var keep = layoutLoaded && Array.isArray(ownLayoutOrder);
      layoutCanSave = false;
      toast(keep ? 'Could not refresh your saved dashboard.' : 'Could not load your saved dashboard.');
      return keep ? ownLayoutOrder.slice() : dashboardStandard();
    }
    layoutLoaded = true;
    layoutCanSave = true;
    var order = Array.isArray(res.cards) ? dashboardOrderOf(res.cards) : dashboardStandard();
    rememberOwnOrder(order);
    return order;
  }
  function whenLayoutWritesFinish() {
    var seen = layoutWrite;
    return seen.catch(function () { return null; }).then(function () {
      if (layoutWrite !== seen) return whenLayoutWritesFinish();
      return null;
    });
  }
  function saveOwnLayout(order) {
    if (editorClient) return;
    if (!layoutCanSave) {
      toast('Could not load your saved dashboard, so this change was not saved.');
      return;
    }
    var cards = (order || []).slice();
    layoutWrite = layoutWrite.catch(function () { return null; }).then(function () {
      var pending;
      try {
        pending = WBAuth.saveDashboardLayout ? WBAuth.saveDashboardLayout(cards) : Promise.resolve({ ok: false, unavailable: true });
      } catch (e) { pending = Promise.resolve({ ok: false }); }
      return Promise.resolve(pending).then(function (res) {
        if (res && res.ok) return;
        toast(res && res.unavailable ? 'Saving your layout is not available yet.' : 'Could not save your dashboard.');
      }, function () {
        toast('Could not save your dashboard.');
      });
    });
  }
  function visibleOrder() {
    var source = dashboardEditing && Array.isArray(editDraft) ? editDraft : (trainerOrder || []);
    return dashboardOrderOf(source);
  }
  function beginEdit() {
    if (dashboardEditing || !trainerModel) return;
    dashboardEditing = true;
    editDraft = (trainerOrder || []).slice();
    paintClientEditor();
  }
  function reviseDraft(next) {
    if (!dashboardEditing) return;
    editDraft = next;
    paintClientEditor();
  }
  function saveDashboardEdit() {
    if (!dashboardEditing || !window.WBShares) return;
    var next = dashboardOrderOf(editDraft || []);
    trainerOrder = next;
    dashboardEditing = false;
    editDraft = null;
    if (!editorClient) rememberOwnOrder(next);
    paintClientEditor();
    if (!editorClient) saveOwnLayout(next);
  }
  function resetOwnLayout() {
    if (!window.WBShares) return;
    if (editorClient) {
      dashboardEditing = false;
      editDraft = null;
      trainerOrder = dashboardStandard();
      paintClientEditor();
      toast('Dashboard reset.');
      return;
    }
    if (!layoutCanSave) {
      toast('Could not load your saved dashboard, so this change was not saved.');
      return;
    }
    dashboardEditing = false;
    editDraft = null;
    trainerOrder = dashboardStandard();
    rememberOwnOrder(trainerOrder);
    paintClientEditor();
    layoutWrite = layoutWrite.catch(function () { return null; }).then(function () {
      var pending;
      try {
        pending = WBAuth.resetDashboardLayout ? WBAuth.resetDashboardLayout() : Promise.resolve({ ok: false, unavailable: true });
      } catch (e) { pending = Promise.resolve({ ok: false }); }
      return Promise.resolve(pending).then(function (res) {
        if (res && res.ok) { toast('Dashboard reset.'); return; }
        toast(res && res.unavailable ? 'Saving your layout is not available yet.' : 'Could not reset your dashboard.');
      }, function () {
        toast('Could not reset your dashboard.');
      });
    });
  }
  function shareCurrent() {
    if (!window.WBDashboard || !trainerModel || !editorClient) return;
    if (!receivesShares(clientRecord(editorClient))) return;
    var order = visibleOrder();
    if (!order.length) return;
    trainerOrder = order.slice();
    if (dashboardEditing) editDraft = order.slice();
    var snap = WBDashboard.freeze(trainerModel, order, { asOf: dashboardDay(), trainerName: trainerName(), membership: dashboardMembership() });
    var btn = document.getElementById('dash-share');
    if (btn) btn.disabled = true;
    var pending;
    try {
      pending = WBAuth.shareDashboard ? WBAuth.shareDashboard({
        clientId: editorClient,
        asOf: snap.asOf,
        trainerName: snap.trainerName,
        cards: snap.cards
      }) : Promise.resolve({ ok: false, unavailable: true });
    } catch (e) { pending = Promise.resolve({ ok: false }); }
    Promise.resolve(pending).then(function (res) {
      if (btn) btn.disabled = !order.length;
      if (res && res.ok) { toast('Dashboard shared.'); return; }
      toast(res && res.unavailable ? 'Sharing is not available yet.' : 'Could not share that dashboard.');
    }, function () {
      if (btn) btn.disabled = false;
      toast('Could not share that dashboard.');
    });
  }
  function onDashboardClick(e) {
    if (e.target.closest('#dashboard-find')) {
      go('#/hub/find');
      return true;
    }
    var message = e.target.closest('#dashboard-message');
    if (message) {
      var trainerId = message.getAttribute('data-trainer');
      if (trainerId) go('#/messages/' + encodeURIComponent(trainerId));
      return true;
    }
    if (e.target.closest('#dashboard-upgrade')) { go('#/subscriptions'); return true; }
    var opened = e.target.closest('[data-share]');
    if (opened) {
      go('#/tracking/dashboard/share/' + encodeURIComponent(opened.getAttribute('data-share')));
      return true;
    }
    if (e.target.closest('#dash-share')) { shareCurrent(); return true; }
    if (e.target.closest('#dash-reset')) { resetOwnLayout(); return true; }
    if (e.target.closest('#dash-edit')) { beginEdit(); return true; }
    if (e.target.closest('#dash-save')) { saveDashboardEdit(); return true; }
    var add = e.target.closest('[data-card-add]');
    if (add && dashboardEditing && window.WBShares) {
      reviseDraft(WBShares.addCard(editDraft, add.getAttribute('data-card-add'), dashboardMembership()));
      return true;
    }
    var up = e.target.closest('[data-card-up]');
    if (up && dashboardEditing && window.WBShares) {
      reviseDraft(WBShares.moveCard(editDraft, up.getAttribute('data-card-up'), -1, dashboardMembership()));
      return true;
    }
    var down = e.target.closest('[data-card-down]');
    if (down && dashboardEditing && window.WBShares) {
      reviseDraft(WBShares.moveCard(editDraft, down.getAttribute('data-card-down'), 1, dashboardMembership()));
      return true;
    }
    var remove = e.target.closest('[data-card-remove]');
    if (remove && dashboardEditing && window.WBShares) {
      reviseDraft(WBShares.removeCard(editDraft, remove.getAttribute('data-card-remove'), dashboardMembership()));
      return true;
    }
    return false;
  }
  function freeEmptyHtml(connection) {
    var trainerId = connection && connection.trainerId ? String(connection.trainerId) : '';
    var linked = window.WBShares && WBShares.isUuid(trainerId);
    var h = '<div class="card" id="dashboard-soon"><div class="name">Your trainer can share a dashboard with you.</div><div class="actions">';
    if (linked) h += '<button type="button" class="pri" id="dashboard-message" data-trainer="' + esc(trainerId) + '">Message your trainer</button>';
    else h += '<button type="button" id="dashboard-find">Find a trainer</button>';
    h += '<button type="button" class="pri" id="dashboard-upgrade">Upgrade to Enthusiast</button></div></div>';
    return h;
  }
  function shareListHtml(rows) {
    var h = '<div id="share-list">';
    (rows || []).forEach(function (row) {
      if (!row || !row.id) return;
      var stamp = window.WBDashboard ? WBDashboard.stampText({
        asOf: row.as_of || row.asOf,
        trainerName: row.trainer_name || row.trainerName
      }) : '';
      h += '<button type="button" class="card share-row" data-share="' + esc(row.id) + '"><div class="name">' + esc(stamp) + '</div>';
      if (!(row.viewed_at || row.viewedAt)) h += '<div class="mute">Not opened</div>';
      h += '</button>';
    });
    return h + '</div>';
  }
  // Paid Enthusiasts keep the live sheet. Shares, when they have any, sit under it.
  // No shares means nothing extra: no empty-state nudge.
  function enthusiastShareHtml(pack) {
    if (!paidEnthusiast()) return '';
    var rows = pack && Array.isArray(pack.rows) ? pack.rows : [];
    var failed = !!(pack && pack.error);
    if (!rows.length) {
      if (!failed) return '';
      return '<p class="db-note" id="share-stale">The latest shares could not be loaded.</p>';
    }
    var h = '<section id="trainer-shares"><h2 id="trainer-shares-title">Shared by your trainer</h2>';
    if (failed) h += '<p class="db-note" id="share-stale">The latest shares could not be loaded.</p>';
    return h + shareListHtml(rows) + '</section>';
  }
  function dashboardCurrent(token) {
    var tail = trackingTail();
    return token === routeToken && hashPage() === 'tracking' && tail.dashboard && !tail.kind;
  }
  // Tests pin the day. A real visit uses today, so the sheet stays current.
  function dashboardNow() {
    var hooked = window.__wbDashboardNow;
    if (hooked != null && isFinite(Number(hooked))) return new Date(Number(hooked));
    return new Date();
  }
  function dashboardEntries(scheduleRes) {
    var userId = cachedProfile && cachedProfile.id ? String(cachedProfile.id) : '';
    var remote = scheduleRes && Array.isArray(scheduleRes.entries) ? scheduleRes.entries : [];
    if (!window.WBPrograms || !userId) return remote;
    var local = WBPrograms.forOwner(data.programs || [], userId);
    try {
      return WBPrograms.forOwner(WBPrograms.merge(local, remote, userId, {
        dropped: data.programDrops || {}
      }), userId);
    }
    catch (e) { return local; }
  }
  function dashboardWorkouts() {
    return data && Array.isArray(data.workouts) ? data.workouts : [];
  }
  function workoutList(value) {
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch (e) { return []; }
    }
    if (Array.isArray(value)) return value;
    if (value && Array.isArray(value.workouts)) return value.workouts;
    return [];
  }
  // Saved exercises for this client, so an older Static timer can be recognized.
  // A missing or refused read leaves those rows off the card; it does not fail the sheet.
  function clientDashboardWorkouts(clientId) {
    function quiet(fn) {
      if (typeof fn !== 'function') return Promise.resolve([]);
      var pending;
      try { pending = fn(clientId); } catch (e) { return Promise.resolve([]); }
      return Promise.resolve(pending).then(workoutList, function () { return []; });
    }
    var auth = window.WBAuth || {};
    return Promise.all([
      quiet(auth.clientAccountWorkouts),
      quiet(auth.clientWorkouts),
      quiet(auth.clientSentWorkouts)
    ]).then(function (lists) {
      var out = [];
      lists.forEach(function (rows) {
        rows.forEach(function (row) { if (row) out.push(row); });
      });
      return out;
    }, function () { return []; });
  }
  function paintLoadedDashboard(historyRes, scheduleRes, settle, prefix, sharePack) {
    var failed = !historyRes || historyRes.unavailable || historyRes.error;
    var sessions = historyRes && historyRes.sessions || [];
    var sets = window.WBHistory ? WBHistory.fromRows(sessions, historyRes && historyRes.sets, historyRes && historyRes.exercises) : [];
    var head = prefix || '';
    var extra = enthusiastShareHtml(sharePack);
    if (failed && !sessions.length && !sets.length) {
      paintTracking('dashboard', head + WBDashboard.unavailableHtml() + extra, settle);
      return;
    }
    var model = WBDashboard.build({
      sets: sets,
      sessions: sessions,
      entries: dashboardEntries(scheduleRes),
      workouts: dashboardWorkouts(),
      schemaVersion: data && data.version,
      now: dashboardNow()
    });
    paintTracking('dashboard', head + WBDashboard.html(model) + extra, settle);
  }
  function loadDashboard(token, settle) {
    var pendingHistory;
    var pendingSchedule;
    try {
      pendingHistory = WBAuth.myHistory ? WBAuth.myHistory() : Promise.resolve({ sets: [], sessions: [], exercises: [] });
    } catch (e) {
      pendingHistory = Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] });
    }
    try {
      pendingSchedule = WBAuth.mySchedule ? WBAuth.mySchedule() : Promise.resolve({ unavailable: true, entries: [] });
    } catch (e2) {
      pendingSchedule = Promise.resolve({ unavailable: true, entries: [] });
    }
    var historyReady = Promise.resolve(pendingHistory).then(function (res) {
      return res || { error: true, sets: [], sessions: [], exercises: [] };
    }, function () {
      return { error: true, sets: [], sessions: [], exercises: [] };
    });
    var scheduleReady = Promise.resolve(pendingSchedule).then(function (res) {
      return res || { unavailable: true, entries: [] };
    }, function () {
      return { unavailable: true, entries: [] };
    });
    var rosterReady = dashboardTrainer() ? loadClientShares() : Promise.resolve(null);
    var shareReady = paidEnthusiast() ? refreshShareCount(token) : Promise.resolve(null);
    var layoutReady = dashboardTrainer() ? whenLayoutWritesFinish().then(readOwnLayout) : Promise.resolve(null);
    Promise.all([historyReady, scheduleReady, rosterReady, shareReady, layoutReady]).then(function (pair) {
      if (!dashboardCurrent(token)) return;
      if (dashboardTrainer()) {
        paintTrainerOwn(pair[0], pair[1], pair[4], settle);
        return;
      }
      paintLoadedDashboard(pair[0], pair[1], settle, '', pair[3]);
    });
  }
  function readOwnLayout() {
    var pending;
    try {
      pending = WBAuth.myDashboardLayout ? WBAuth.myDashboardLayout() : Promise.resolve({ unavailable: true, cards: null });
    } catch (e) { pending = Promise.resolve({ unavailable: true, cards: null }); }
    return Promise.resolve(pending).then(function (res) {
      return res || { error: true, cards: null };
    }, function () {
      return { error: true, cards: null };
    });
  }
  function paintTrainerOwn(historyRes, scheduleRes, layoutRes, settle) {
    editorClient = '';
    dashboardEditing = false;
    editDraft = null;
    var failed = !historyRes || historyRes.unavailable || historyRes.error;
    var sessions = historyRes && historyRes.sessions || [];
    var sets = window.WBHistory ? WBHistory.fromRows(sessions, historyRes && historyRes.sets, historyRes && historyRes.exercises) : [];
    if (failed && !sessions.length && !sets.length) {
      trainerModel = null;
      trainerOrder = adoptOwnOrder(layoutRes);
      paintTracking('dashboard', pickerHtml('') + WBDashboard.unavailableHtml(), settle);
      return;
    }
    trainerOrder = adoptOwnOrder(layoutRes);
    trainerModel = WBDashboard.build({
      sets: sets,
      sessions: sessions,
      entries: dashboardEntries(scheduleRes),
      workouts: dashboardWorkouts(),
      schemaVersion: data && data.version,
      now: dashboardNow(),
      layout: true
    });
    paintClientEditor();
  }
  function renderFreeDashboard(token) {
    paintTracking('dashboard', '<p class="mute" id="dashboard-loading">Loading…</p>', false);
    var connP;
    try { connP = WBAuth.myConnection ? WBAuth.myConnection() : Promise.resolve(null); }
    catch (e) { connP = Promise.resolve(null); }
    Promise.all([
      refreshShareCount(token),
      Promise.resolve(connP).then(function (row) { return row || null; }, function () { return null; })
    ]).then(function (pair) {
      if (!dashboardCurrent(token)) return;
      var pack = pair[0] || { rows: [], error: true };
      var rows = pack.rows || [];
      if (pack.error && !rows.length) {
        paintTracking('dashboard', '<div class="card" id="share-error"><div class="name">Shared dashboards could not be loaded.</div><p class="db-note">Try again in a moment.</p></div>', true);
        return;
      }
      var body = rows.length ? shareListHtml(rows) : freeEmptyHtml(pair[1]);
      if (pack.error) body = '<p class="db-note" id="share-stale">The latest shares could not be loaded.</p>' + body;
      paintTracking('dashboard', body, true);
    });
  }
  function renderOpenedShare(token, id) {
    paintTracking('dashboard', '<p class="mute">Loading…</p>', false);
    refreshShareCount(token).then(function () {
      var tail = trackingTail();
      if (!onDashboard(token) || tail.kind !== 'share' || tail.id !== id) return;
      var row = null;
      shareRows.forEach(function (item) { if (item && String(item.id) === String(id)) row = item; });
      if (!row || !window.WBDashboard) {
        var missing = shareLoadError
          ? '<div class="card" id="share-error"><div class="name">Shared dashboards could not be loaded.</div></div>'
          : '<div class="card" id="share-missing"><div class="name">That dashboard is not available.</div></div>';
        paintTracking('dashboard', missing, true);
        return;
      }
      paintTracking('dashboard', WBDashboard.snapshotHtml({
        asOf: row.as_of || row.asOf,
        trainerName: row.trainer_name || row.trainerName,
        cards: row.cards
      }), true);
      if (row.viewed_at || row.viewedAt) return;
      var mark;
      try { mark = WBAuth.markShareViewed ? WBAuth.markShareViewed(row.id) : Promise.resolve({ ok: false }); }
      catch (e2) { mark = Promise.resolve({ ok: false }); }
      Promise.resolve(mark).then(function (res) {
        if (!res || res.ok === false) return;
        if (!onDashboard(token)) return;
        row.viewed_at = res.viewed_at || new Date().toISOString();
        shareUnread = window.WBShares ? WBShares.unread(shareRows) : Math.max(0, shareUnread - 1);
        paintDashboardCount(shareUnread);
      }, function () {});
    });
  }
  function renderClientDashboard(token, clientId) {
    if (!window.WBShares || !WBShares.isUuid(clientId)) return go('#/tracking/dashboard');
    paintTracking('dashboard', '<p class="mute">Loading…</p>', false);
    loadClientShares().then(function () {
      if (!onDashboard(token) || trackingTail().id !== clientId) return;
      trackingClient = clientId;
      var known = clientRecord(clientId);
      if (!known) {
        editorClient = '';
        trainerModel = null;
        dashboardEditing = false;
        editDraft = null;
        paintTracking('dashboard', pickerHtml('') + clientMissingHtml(), true);
        return;
      }
      if (editorClient !== clientId) {
        editorClient = clientId;
        trainerOrder = dashboardStandard();
        trainerModel = null;
        dashboardEditing = false;
        editDraft = null;
      }
      if (!clientShared(known)) {
        trainerModel = null;
        dashboardEditing = false;
        editDraft = null;
        paintTracking('dashboard', pickerHtml(clientId) + notSharedHtml(), true);
        return;
      }
      var historyP;
      var scheduleP;
      try { historyP = WBAuth.clientTracking ? WBAuth.clientTracking(clientId) : Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] }); }
      catch (e) { historyP = Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] }); }
      try { scheduleP = WBAuth.clientSchedule ? WBAuth.clientSchedule(clientId) : Promise.resolve({ unavailable: true, entries: [] }); }
      catch (e2) { scheduleP = Promise.resolve({ unavailable: true, entries: [] }); }
      Promise.all([
        Promise.resolve(historyP).then(function (res) { return res || { error: true, sets: [], sessions: [], exercises: [] }; }, function () { return { error: true, sets: [], sessions: [], exercises: [] }; }),
        Promise.resolve(scheduleP).then(function (res) { return res || { unavailable: true, entries: [] }; }, function () { return { unavailable: true, entries: [] }; }),
        clientDashboardWorkouts(clientId)
      ]).then(function (pair) {
        if (!onDashboard(token) || trackingTail().id !== clientId) return;
        var historyRes = pair[0];
        var failed = !historyRes || historyRes.unavailable || historyRes.error;
        var sessions = historyRes.sessions || [];
        var sets = window.WBHistory ? WBHistory.fromRows(sessions, historyRes.sets, historyRes.exercises) : [];
        if (failed && !sessions.length && !sets.length) {
          trainerModel = null;
          dashboardEditing = false;
          editDraft = null;
          paintTracking('dashboard', pickerHtml(clientId) + WBDashboard.unavailableHtml(), true);
          return;
        }
        var entries = pair[1] && Array.isArray(pair[1].entries) ? pair[1].entries : [];
        trainerModel = WBDashboard.build({
          sets: sets,
          sessions: sessions,
          entries: entries,
          workouts: pair[2] || [],
          // Those copies are written by this app after migrate(). A Static
          // rep type there was chosen. A workout whose own version is under 4
          // is still the old time-only default.
          schemaVersion: window.WB && WB.SCHEMA_VERSION,
          now: dashboardNow(),
          layout: true
        });
        if (!trainerOrder) trainerOrder = dashboardStandard();
        paintClientEditor();
      });
    });
  }
  function renderDashboard(token) {
    var dashTail = trackingTail();
    backBtn.hidden = !(dashTail && dashTail.kind);
    app.oninput = null;
    app.onchange = null;
    var tail = trackingTail();
    if (tail.kind === 'share' && tail.id && countsShares()) return renderOpenedShare(token, tail.id);
    if (shareInbox()) {
      if (tail.kind) return go('#/tracking/dashboard');
      return renderFreeDashboard(token);
    }
    if (!window.WBDashboard) {
      paintTracking('dashboard', '<div class="empty db-empty" id="dashboard-unavailable"><div class="name">Saved sessions are not available yet.</div></div>', true);
      return;
    }
    if (tail.kind === 'client' && dashboardTrainer()) return renderClientDashboard(token, tail.id);
    if (tail.kind) return go('#/tracking/dashboard');
    paintTracking('dashboard', (dashboardTrainer() ? '<div id="client-pick-wrap"></div>' : '') + '<div id="dashboard" aria-busy="true"><p class="mute">Loading…</p></div>', false);
    loadDashboard(token, true);
  }
  function renderTracking(token) {
    if (hashPage() === 'tracking' && hashBody().split('/')[1] === 'dashboard') return renderDashboard(token);
    return renderHistory(token);
  }
  function drillHistoryChrome() {
    if (historyDrills && historyDrills.error) {
      return "<p class=\"mute\" id=\"history-drill-error\">Couldn't load Speed Skills history</p>" +
        '<button type="button" id="history-drill-retry">Retry</button>';
    }
    if (historyDrills && historyDrills.hasMore) {
      return '<button type="button" id="history-drill-more">Load more</button>';
    }
    return '';
  }
  function mergeDrillHistory(base, extra) {
    base = base || { sessions: [], drills: [], players: [], tries: [] };
    extra = extra || { sessions: [], drills: [], players: [], tries: [] };
    function concat(a, b) {
      var seen = {};
      var out = [];
      (Array.isArray(a) ? a : []).concat(Array.isArray(b) ? b : []).forEach(function (row) {
        var id = row && row.id;
        if (!id || seen[id]) return;
        seen[id] = true;
        out.push(row);
      });
      return out;
    }
    return {
      sessions: concat(base.sessions, extra.sessions),
      drills: concat(base.drills, extra.drills),
      players: concat(base.players, extra.players),
      tries: concat(base.tries, extra.tries),
      hasMore: !!extra.hasMore,
      cursor: extra.cursor || null,
      error: !!extra.error,
      moreFailed: false
    };
  }
  function keepDrillHistoryAfterMoreFail() {
    return {
      sessions: historyDrills && historyDrills.sessions ? historyDrills.sessions : [],
      drills: historyDrills && historyDrills.drills ? historyDrills.drills : [],
      players: historyDrills && historyDrills.players ? historyDrills.players : [],
      tries: historyDrills && historyDrills.tries ? historyDrills.tries : [],
      hasMore: !!(historyDrills && historyDrills.hasMore),
      cursor: historyDrills && historyDrills.cursor ? historyDrills.cursor : null,
      error: true,
      moreFailed: true
    };
  }
  function reloadDrillHistory(more) {
    if (historyDrillBusy) return;
    var clientId = trainerAccount() ? activeTrackingClient() : '';
    var token = routeToken;
    var key = historyFocusKey();
    var cursor = more ? (historyDrills && historyDrills.cursor) || null : null;
    historyDrillBusy = true;
    var pending;
    try {
      pending = WBAuth.loadDrillHistory ? WBAuth.loadDrillHistory(clientId || '', { cursor: cursor, limit: 30 }) : Promise.resolve({ sessions: [], drills: [], players: [], tries: [] });
    } catch (e) {
      pending = Promise.resolve({ error: true, sessions: [], drills: [], players: [], tries: [] });
    }
    function stale() {
      var nowClient = trainerAccount() ? activeTrackingClient() : '';
      return token !== routeToken || nowClient !== clientId || !historyViewCurrent(token, key);
    }
    Promise.resolve(pending).then(function (pack) {
      historyDrillBusy = false;
      if (stale()) return;
      if (more && pack && pack.error) historyDrills = keepDrillHistoryAfterMoreFail();
      else if (more && pack && !pack.error) historyDrills = mergeDrillHistory(historyDrills, pack);
      else historyDrills = pack || { sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
      paintHistory('', historySets, historyUnavailable);
    }, function () {
      historyDrillBusy = false;
      if (stale()) return;
      if (more) historyDrills = keepDrillHistoryAfterMoreFail();
      else historyDrills = { error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
      paintHistory('', historySets, historyUnavailable);
    });
  }
  function paintHistory(key, sets, unavailable) {
    if (!key && !showingHistoryList()) return;
    historySets = sets || [];
    historyUnavailable = !!unavailable;
    if (!window.WBHistory) {
      if (!key) paintTracking('history', '<div class="empty">History is not available yet.</div>', true);
      else {
        titleEl.textContent = 'History';
        app.innerHTML = '<div class="empty">History is not available yet.</div>';
      }
      return;
    }
    var opts = historyOpts();
    if (unavailable) opts.unavailable = true;
    opts.drillHistory = historyDrills;
    if (!key) {
      opts.view = historyListView === 'exercise' ? 'exercise' : 'workout';
      var rows = opts.view === 'exercise' ? WBHistory.list(sets) : WBHistory.workouts(sets);
      var hasDrills = !!(historyDrills && historyDrills.sessions && historyDrills.sessions.length);
      var body = (rows.length || hasDrills) ? WBHistory.listHtml(sets, opts) : WBHistory.emptyHtml(opts);
      body += drillHistoryChrome();
      paintTracking('history', pickerHtml(activeTrackingClient()) + body, true);
      bindHistoryImages();
      var box = document.getElementById('history-q');
      if (box) box.oninput = function () {
        var list = document.getElementById('history-list');
        if (!list) return;
        if (historyListView === 'exercise') {
          list.innerHTML = WBHistory.itemsHtml(WBHistory.decorate(WBHistory.filter(WBHistory.list(sets), box.value), opts));
        } else {
          list.innerHTML = WBHistory.workoutItemsHtml(WBHistory.filterWorkouts(WBHistory.workouts(sets), box.value));
        }
        bindHistoryImages();
        if (document.body.classList.contains('r5-page')) paintR5Background(true);
      };
      if (document.body.classList.contains('r5-page')) paintR5Background(true);
      return;
    }
    if (key.indexOf('session:') === 0) {
      var sessionView = WBHistory.sessionDetail(sets, key.slice(8));
      titleEl.textContent = 'Tracking';
      app.innerHTML = WBHistory.sessionHtml(sessionView, opts);
      app.onclick = null;
      app.oninput = null;
      if (document.body.classList.contains('r5-page')) paintR5Background(true);
      return;
    }
    var view = WBHistory.detail(sets, key);
    titleEl.textContent = view.name || 'History';
    app.innerHTML = WBHistory.detailHtml(view, opts);
    app.onclick = null;
    app.oninput = null;
    if (document.body.classList.contains('r5-page')) paintR5Background(true);
  }
  function renderHistory(token) {
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    if (countsShares()) refreshShareCount(token);
    var fromHash = trackingClientFromHash();
    if (fromHash && !trainerAccount()) return go('#/tracking');
    if (fromHash && (!window.WBShares || !WBShares.isUuid(fromHash))) return go('#/tracking');
    var key = historyFocusKey();
    backBtn.hidden = !key && !trackingClientFromHash();
    if (!key && !showingHistoryList()) return;
    if (!window.WBHistory) {
      if (!key) paintTracking('history', '<div class="empty">History is not available yet.</div>', true);
      else {
        titleEl.textContent = 'History';
        app.innerHTML = '<div class="empty">History is not available yet.</div>';
      }
      return;
    }
    if (!key) paintTracking('history', (trainerAccount() ? '<div id="client-pick-wrap"></div>' : '') + '<p class="mute">Loading…</p>', false);
    else {
      titleEl.textContent = 'History';
      app.innerHTML = '<p class="mute">Loading…</p>';
      if (document.body.classList.contains('r5-page')) paintR5Background(true);
    }
    var prepare = trainerAccount() ? loadClientShares() : Promise.resolve(null);
    prepare.then(function () {
      if (!historyViewCurrent(token, key)) return;
      var clientId = trainerAccount() ? activeTrackingClient() : '';
      if (clientId) {
        var known = clientRecord(clientId);
        if (!known) {
          historySets = [];
          if (!key) paintTracking('history', pickerHtml('') + clientMissingHtml(), true);
          else {
            titleEl.textContent = 'History';
            app.innerHTML = clientMissingHtml();
          }
          return;
        }
        if (!clientShared(known)) {
          historySets = [];
          if (!key) paintTracking('history', pickerHtml(clientId) + notSharedHtml(), true);
          else {
            titleEl.textContent = 'History';
            app.innerHTML = notSharedHtml();
          }
          return;
        }
      }
      var pending;
      try {
        if (clientId) pending = WBAuth.clientTracking ? WBAuth.clientTracking(clientId) : Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] });
        else pending = WBAuth.myHistory ? WBAuth.myHistory() : Promise.resolve({ sets: [], sessions: [], exercises: [] });
      } catch (e) { pending = Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] }); }
      var drillsPending = Promise.resolve({ sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null });
      try {
        if (window.WBAuth && WBAuth.loadDrillHistory) drillsPending = WBAuth.loadDrillHistory(clientId || '', { limit: 30 });
      } catch (e2) { drillsPending = Promise.resolve({ error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null }); }
      drillsPending = Promise.resolve(drillsPending).then(function (pack) { return pack; }, function () {
        return { error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
      });
      Promise.all([Promise.resolve(pending), Promise.resolve(drillsPending)]).then(function (pair) {
        if (!historyViewCurrent(token, key)) return;
        var res = pair[0];
        historyDrillBusy = false;
        historyDrills = pair[1] || { sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
        var sets = WBHistory.fromRows(res && res.sessions, res && res.sets, res && res.exercises);
        paintHistory(key, sets, !!(res && (res.unavailable || res.error) && !sets.length && !(historyDrills.sessions && historyDrills.sessions.length)));
      }, function () {
        if (!historyViewCurrent(token, key)) return;
        historyDrillBusy = false;
        historyDrills = { error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
        paintHistory(key, [], true);
      });
    });
  }

  // ---------- Workout list ----------
  function drillsOnNow() {
    var trainerHome = !!(window.WBPrograms && WBPrograms.isTrainer(WBPrograms.roleOf(cachedProfile)));
    return trainerHome && circuitsAllowed(cachedProfile);
  }
  function coneCount(row) {
    var cones = row && row.data && row.data.cones;
    return Array.isArray(cones) ? cones.length : 0;
  }
  function drillYards(row) {
    var segs = row && row.data && row.data.segments;
    if (!segs || !segs.length) return null;
    var sum = 0;
    var any = false;
    segs.forEach(function (seg) {
      var n = Number(seg && seg.distance);
      if (!(n > 0)) return;
      var unit = seg.distanceUnit === 'ft' || seg.distanceUnit === 'm' || seg.distanceUnit === 'yd'
        ? seg.distanceUnit
        : (row.unit === 'metric' ? 'm' : 'yd');
      sum += unit === 'yd' ? n : (unit === 'ft' ? n / 3 : n / 0.9144);
      any = true;
    });
    return any ? sum : null;
  }
  function drillMeta(row) {
    var n = coneCount(row);
    var text = n + ' cone' + (n === 1 ? '' : 's');
    var yards = drillYards(row);
    if (yards == null) return text;
    var metric = row && row.unit === 'metric';
    var shown = Math.round(metric ? yards * 0.9144 : yards);
    return text + ', ' + shown + ' ' + (metric ? 'm' : 'yd');
  }
  function drillThumb(row) {
    var cones = (row && row.data && row.data.cones) || [];
    var segs = (row && row.data && row.data.segments) || [];
    var w = 76;
    var h = 48;
    var pad = 8;
    var spots = [];
    cones.forEach(function (cone) {
      if (!cone || typeof cone.x !== 'number' || typeof cone.y !== 'number') return;
      spots.push(cone);
    });
    var bg = '<rect width="76" height="48" rx="4" fill="#1e2937"/>';
    if (!spots.length) {
      return '<svg class="drill-thumb" viewBox="0 0 76 48" width="76" height="48" aria-hidden="true">' + bg + '</svg>';
    }
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    spots.forEach(function (cone) {
      minX = Math.min(minX, cone.x);
      maxX = Math.max(maxX, cone.x);
      minY = Math.min(minY, cone.y);
      maxY = Math.max(maxY, cone.y);
    });
    var sx = Math.max(maxX - minX, 1);
    var sy = Math.max(maxY - minY, 1);
    var scale = Math.min((w - pad * 2) / sx, (h - pad * 2) / sy);
    function px(cone) {
      return {
        x: pad + (cone.x - minX) * scale,
        y: h - pad - (cone.y - minY) * scale
      };
    }
    var byN = {};
    spots.forEach(function (cone) { byN[cone.n] = cone; });
    var d = '';
    if (segs.length && byN[segs[0].from]) {
      var p0 = px(byN[segs[0].from]);
      d = 'M' + p0.x.toFixed(1) + ' ' + (p0.y - 4).toFixed(1);
      segs.forEach(function (seg) {
        var cone = byN[seg.to];
        if (!cone) return;
        var p = px(cone);
        d += 'L' + p.x.toFixed(1) + ' ' + (p.y - 4).toFixed(1);
      });
    }
    var marks = '';
    spots.forEach(function (cone) {
      var p = px(cone);
      marks += '<path fill="#ea580c" d="M' + p.x.toFixed(1) + ' ' + (p.y - 4).toFixed(1) + 'l3.2 5.2h-6.4z"/>';
    });
    return '<svg class="drill-thumb" viewBox="0 0 76 48" width="76" height="48" aria-hidden="true">' + bg +
      (d ? '<path d="' + d + '" fill="none" stroke="#60a5fa" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>' : '') +
      marks + '</svg>';
  }
  function drillById(id) {
    var found = null;
    (drillRows || []).forEach(function (row) {
      if (!found && row && String(row.id) === String(id)) found = row;
    });
    return found;
  }
  function sortDrillRows(rows) {
    return (Array.isArray(rows) ? rows : []).filter(Boolean).sort(function (a, b) {
      var d = (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
      if (d) return d;
      return String(a.created_at || '').localeCompare(String(b.created_at || ''));
    });
  }
  // One request id for every read. A late answer is ignored and does not
  // touch the lock or the spinner.
  function readDrills() {
    var req = ++drillReq;
    var token = routeToken;
    var pending;
    try { pending = window.WBAuth && WBAuth.drills ? WBAuth.drills() : Promise.resolve([]); }
    catch (e) { pending = Promise.reject(e); }
    return Promise.resolve(pending).then(function (rows) {
      if (req !== drillReq) return false;
      drillRows = sortDrillRows(rows);
      drillLoadError = '';
      drillLoadFailedFor = 0;
      drillLoadedFor = token;
      return true;
    }, function () {
      if (req !== drillReq) return false;
      var err = new Error('Could not load drills.');
      err.drillLoad = true;
      throw err;
    });
  }
  function ownsDrill(owner) {
    return !!owner && drillOwner === owner;
  }
  function takeDrillLock(label) {
    if (drillLock) return 0;
    drillLock = true;
    drillBusyLabel = label;
    drillOwner = ++drillGen;
    return drillOwner;
  }
  // Only the operation that still owns the lock may clear it. Sign-out drops
  // ownership first, so a late finally cannot drop a newer spinner.
  function releaseDrillLock(owner) {
    if (!ownsDrill(owner)) return;
    drillLock = false;
    drillOwner = 0;
    drillBusyLabel = '';
    if (onWorkoutList()) renderList();
    if (onSessionsPage()) renderSessionsPage();
    if (listInviteHeld) scheduleInviteClear();
  }
  function startDrillOp(owner, label, work, reloadAfter, failText) {
    var reloaded = false;
    function noteLoadFailure() {
      if (!ownsDrill(owner)) return;
      drillLoadError = 'Could not load drills.';
      drillLoadFailedFor = routeToken;
    }
    Promise.resolve().then(function () {
      if (!ownsDrill(owner)) return;
      return work();
    }).then(function () {
      if (!ownsDrill(owner) || !reloadAfter) return;
      reloaded = true;
      return readDrills().then(function () {
        if (onSessionsPage() || hashPage() === 'drills') return readSessions();
      });
    }).catch(function (err) {
      if (!ownsDrill(owner)) return;
      if (err && err.drillLoad) {
        noteLoadFailure();
        toast('Could not load drills.');
        return;
      }
      if (!reloaded && label !== 'Loading') {
        toast(failText || (label === 'Deleting' ? 'Could not delete that drill.' : 'Could not save that order.'));
        reloaded = true;
        return readDrills().then(function () {
          if (onSessionsPage() || hashPage() === 'drills') return readSessions();
        }).catch(function () { noteLoadFailure(); });
      }
      noteLoadFailure();
    }).finally(function () {
      releaseDrillLock(owner);
    });
  }
  function runDrillOp(label, work, reloadAfter, failText) {
    var owner = takeDrillLock(label);
    if (!owner) return;
    if (onWorkoutList()) renderList();
    if (onSessionsPage()) renderSessionsPage();
    startDrillOp(owner, label, work, reloadAfter, failText);
  }
  function drillLoadPending() {
    if (drillLock || !drillsOnNow()) return false;
    if (drillLoadFailedFor === routeToken) return false;
    if (drillLoadedFor === routeToken && Array.isArray(drillRows)) return false;
    return true;
  }
  // The note is taken once, then kept through the paint that follows the
  // drill load, so a second draw in the same frame still shows it.
  function listInviteNotice() {
    if (!listInviteHeld) {
      listInviteNote = takeInviteNotice();
      listInviteHeld = true;
      scheduleInviteClear();
    }
    return listInviteNote;
  }
  // While a drill load or change holds the lock, keep the note: the list is
  // painted again when the lock is released, and that paint must still show it.
  function scheduleInviteClear() {
    requestAnimationFrame(function () {
      if (drillLock) return;
      listInviteHeld = false;
      listInviteNote = null;
    });
  }
  function drillCardsHtml() {
    if (drillLoadError) return '<p class="mute" id="saved-drills-error">' + esc(drillLoadError) + '</p>';
    if (!drillRows || !drillRows.length) return '<p class="mute" id="saved-drills-empty">No drills yet.</p>';
    var h = '';
    var nW = drillRows.length;
    var busy = drillLock ? ' disabled' : '';
    var upIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 14l6-6 6 6"/></svg>';
    var downIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 10l6 6 6-6"/></svg>';
    drillRows.forEach(function (row, wi) {
      if (!row) return;
      var n = coneCount(row);
      var id = esc(row.id);
      h += '<div class="saved-row drill-row">';
      h += '<div class="saved-row-main drill-row-main">';
      h += drillThumb(row);
      h += '<div class="saved-row-copy drill-row-copy"><div class="name" data-a="drill-open" data-id="' + id + '">' + esc(row.name || 'Drill') + '</div>';
      h += '<div class="saved-meta drill-meta">' + esc(drillMeta(row)) + '</div></div>';
      h += '<div class="saved-move drill-move">';
      h += '<button type="button" data-a="drill-up" data-id="' + id + '" aria-label="Move up"' + (busy || wi === 0 ? ' disabled' : '') + '>' + upIco + '</button>';
      h += '<button type="button" data-a="drill-down" data-id="' + id + '" aria-label="Move down"' + (busy || wi === nW - 1 ? ' disabled' : '') + '>' + downIco + '</button>';
      h += '</div></div>';
      h += '<div class="saved-row-actions drill-row-actions">';
      h += '<div class="seg sq saved-seg drill-seg" role="group" aria-label="' + esc(row.name || 'Drill') + '">';
      h += '<button type="button" class="on" data-a="drill-open" data-id="' + id + '"' + busy + '>Edit</button>';
      h += '<button type="button" data-a="drill-view" data-id="' + id + '"' + (busy || !n ? ' disabled' : '') + '>View</button>';
      h += '<button type="button" data-a="drill-run" data-id="' + id + '"' + (busy || !n ? ' disabled' : '') + '>Run</button></div>';
      h += '<button type="button" class="saved-del drill-del" data-a="drill-del" data-id="' + id + '"' + busy + '>Delete</button>';
      h += '</div></div>';
    });
    return h;
  }
  function drillListHtml() {
    var h = '<div id="saved-drills"' + (drillLock ? ' class="is-busy" aria-busy="true"' : '') + '>';
    h += drillCardsHtml();
    if (drillLock) {
      h += '<div id="drill-order-wait" class="drill-order-wait">' +
        (window.WBSpinner ? WBSpinner.html({ label: drillBusyLabel || 'Saving' }) : '') + '</div>';
    }
    return h + '</div>';
  }
  function openDrill(id, mode) {
    if (!circuitsAllowed(cachedProfile)) return renderList();
    if (!id) return;
    go('#/drills/' + encodeURIComponent(id) + '/' + mode);
  }
  function rememberDrill(row) {
    if (!row || !row.id) return;
    var next = (drillRows || []).filter(function (item) { return item && String(item.id) !== String(row.id); });
    next.push(row);
    drillRows = sortDrillRows(next);
  }
  function openDrillScreen() {
    var parts = hashBody().split('/');
    var id = '';
    try { id = decodeURIComponent(parts[1] || ''); } catch (e) { id = parts[1] || ''; }
    if (!id) return renderSessionsPage();
    if (id === 'sessions') return openSessionRoute(parts);
    if (id === 'send') return openSendSessions();
    if (id === 'scheduled' && parts[4] === 'run') return openScheduledSessionRun(parts);
    if (id === 'received' || id === 'scheduled') return openSharedSessionView(parts);
    var creating = id === 'new';
    var mode = creating ? 'setup' : (parts[2] || '');
    if (!creating && (!id || (mode !== 'setup' && mode !== 'view' && mode !== 'run'))) return goWorkouts();
    if (!creating && mode === 'run') return openDrillRun();
    if (!creating && mode === 'view') return openDrillView();
    backBtn.hidden = false;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    if (!window.WBDrills) {
      titleEl.textContent = creating ? 'New drill' : 'Drill';
      app.innerHTML = '<p class="mute" id="drill-setup" data-drill-mode="setup">Drill setup is not available yet.</p>';
      syncChrome();
      return;
    }
    WBDrills.mount({
      app: app,
      titleEl: titleEl,
      go: go,
      toast: toast,
      row: creating ? null : drillById(id),
      id: creating ? '' : id,
      saveDrill: function (payload) {
        if (!window.WBAuth || !WBAuth.saveDrill) return Promise.reject(new Error('Saved drills are not available yet.'));
        return WBAuth.saveDrill(payload);
      },
      onSaved: function (saved) {
        rememberDrill(saved);
        var next = '#/drills/' + encodeURIComponent(saved.id) + '/setup';
        // The same hash does not fire hashchange, so an update would leave
        // the saving overlay up and skip the redraw.
        if (location.hash === next) return openDrillScreen();
        go(next);
      },
      loadDrill: function (drillId) {
        var known = drillById(drillId);
        if (known) return Promise.resolve(known);
        return readDrills().then(function () { return drillById(drillId) || null; });
      },
      onRendered: function () { syncChrome(); }
    });
    syncChrome();
  }
  function drillMountOpts(id, mode) {
    return {
      app: app,
      titleEl: titleEl,
      go: go,
      toast: toast,
      mode: mode,
      row: drillById(id),
      id: id,
      loadDrill: function (drillId) {
        var known = drillById(drillId);
        if (known) return Promise.resolve(known);
        return readDrills().then(function () { return drillById(drillId) || null; });
      },
      onRendered: function () { syncChrome(); }
    };
  }
  function openDrillView() {
    var parts = hashBody().split('/');
    var id = '';
    try { id = decodeURIComponent(parts[1] || ''); } catch (e) { id = parts[1] || ''; }
    if (!id) return goWorkouts();
    backBtn.hidden = false;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    if (!window.WBDrills) {
      titleEl.textContent = 'Drill';
      app.innerHTML = '<p class="mute" id="drill-setup" data-drill-mode="view">Drill view is not available yet.</p>';
      syncChrome();
      return;
    }
    WBDrills.mount(drillMountOpts(id, 'view'));
    syncChrome();
  }
  function openDrillRun() {
    var parts = hashBody().split('/');
    var id = '';
    try { id = decodeURIComponent(parts[1] || ''); } catch (e) { id = parts[1] || ''; }
    if (!id) return goWorkouts();
    backBtn.hidden = false;
    app.onclick = null;
    app.oninput = null;
    app.onchange = null;
    if (!window.WBDrillRun) {
      titleEl.textContent = 'Drill';
      app.innerHTML = '<p class="mute" id="drill-run" data-drill-mode="run">Drill run is not available yet.</p>';
      syncChrome();
      return;
    }
    WBDrillRun.mount({
      app: app,
      titleEl: titleEl,
      go: go,
      backHash: '#/drills',
      toast: toast,
      row: drillById(id),
      id: id,
      selfId: cachedProfile && cachedProfile.id,
      loadDrill: function (drillId) {
        var known = drillById(drillId);
        if (known) return Promise.resolve(known);
        return readDrills().then(function () { return drillById(drillId) || null; });
      },
      loadRoster: function () {
        return WBAuth.roster ? WBAuth.roster() : Promise.resolve({ clients: [] });
      },
      saveDrillRun: function (payload) {
        if (!window.WBAuth || !WBAuth.saveDrillRun) return Promise.reject(new Error('Saving a Speed Skills run is not available yet.'));
        return WBAuth.saveDrillRun(payload);
      },
      onRendered: function () { syncChrome(); }
    });
    syncChrome();
  }
  // One lock for load, move, and delete. The spinner stays up until the
  // server write and the following reload have both finished.
  function moveDrill(id, dir) {
    if (drillLock || !drillRows) return;
    if (!circuitsAllowed(cachedProfile)) return renderList();
    var i = -1;
    drillRows.forEach(function (row, idx) {
      if (i < 0 && row && String(row.id) === String(id)) i = idx;
    });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= drillRows.length) return;
    var next = drillRows.slice();
    var moved = next[i];
    next[i] = next[j];
    next[j] = moved;
    var ids = [];
    next.forEach(function (row, idx) {
      row.sort_order = idx;
      ids.push(row.id);
    });
    drillRows = next;
    runDrillOp('Saving order', function () {
      if (!window.WBAuth || !WBAuth.reorderDrills) return Promise.reject(new Error('Saved drills are not available yet.'));
      return WBAuth.reorderDrills(ids);
    }, true);
  }
  function deleteDrill(id) {
    if (drillLock || !drillRows) return;
    if (!circuitsAllowed(cachedProfile)) return renderList();
    var row = drillById(id);
    if (!row) return;
    if (!confirm('Delete “' + row.name + '”? This cannot be undone.')) return;
    drillRows = drillRows.filter(function (item) { return item !== row; });
    runDrillOp('Deleting', function () {
      if (!window.WBAuth || !WBAuth.deleteDrill) return Promise.reject(new Error('Saved drills are not available yet.'));
      return WBAuth.deleteDrill(row.id);
    }, true);
  }
  function onSessionsPage() {
    var parts = hashBody().split('/');
    return hashPage() === 'drills' && !parts[1];
  }
  function sessionById(id) {
    var found = null;
    (sessionRows || []).forEach(function (row) {
      if (!found && row && String(row.id) === String(id)) found = row;
    });
    return found;
  }
  function sessionDrillNames(row) {
    return (row && row.drillIds || []).map(function (id) {
      var drill = drillById(id);
      return drill && drill.name ? drill.name : 'Drill';
    });
  }
  function sessionMeta(row) {
    var n = (row && row.drillIds || []).length;
    return n + ' drill' + (n === 1 ? '' : 's');
  }
  function readSessions() {
    var pending;
    try { pending = window.WBAuth && WBAuth.drillSessions ? WBAuth.drillSessions() : Promise.resolve([]); }
    catch (e) { pending = Promise.reject(e); }
    return Promise.resolve(pending).then(function (rows) {
      sessionRows = Array.isArray(rows) ? rows : [];
      sessionLoadError = '';
      return true;
    }, function (err) {
      if (err && /not available yet/i.test(String(err.message || ''))) {
        sessionRows = [];
        sessionLoadError = '';
        return true;
      }
      sessionRows = [];
      sessionLoadError = 'Could not load sessions.';
      return false;
    });
  }
  function receivedSessionRows() {
    return Array.isArray(sessionCopies) ? sessionCopies : [];
  }
  function receivedSessionsTier() {
    var tier = levelTier(cachedProfile);
    var id = tier && tier.id;
    return id === 'free_client' || id === 'enthusiast';
  }
  function pullSessionCopies() {
    if (!receivedSessionsTier()) return;
    if (!window.WBAuth || !WBAuth.drillSessionCopies) return;
    if (sessionCopyPull === routeToken) return;
    var token = ++sessionCopyGen;
    var route = routeToken;
    sessionCopyPull = route;
    Promise.resolve().then(function () { return WBAuth.drillSessionCopies(); }).then(function (rows) {
      if (token !== sessionCopyGen || route !== routeToken || signingOut) return;
      var next = Array.isArray(rows) ? rows : [];
      var before = JSON.stringify(sessionCopies || []);
      sessionCopies = next;
      sessionCopyError = '';
      if (onWorkoutList() && JSON.stringify(next) !== before) renderList();
    }, function () {
      if (token !== sessionCopyGen || route !== routeToken) return;
      if (sessionCopies == null) sessionCopies = [];
      if (sessionCopyPull === route) sessionCopyPull = 0;
    });
  }
  function receivedSessionsHtml() {
    var rows = receivedSessionRows();
    if (!rows.length) return '';
    if (!receivedSessionsTier()) return '';
    var enthusiast = !!(levelTier(cachedProfile) && levelTier(cachedProfile).id === 'enthusiast');
    var h = '<div class="sec" id="received-sessions-label">Speed Skills from your trainer</div>';
    h += '<div id="received-sessions">';
    rows.forEach(function (row) {
      if (!row) return;
      var drills = Array.isArray(row.drills) ? row.drills : [];
      var names = drills.map(function (drill) { return drill && drill.name ? drill.name : 'Drill'; }).join(' · ');
      h += '<div class="saved-row session-row">';
      h += '<div class="saved-row-main"><div class="saved-row-copy">';
      h += '<div class="name" data-a="session-received" data-id="' + esc(row.id) + '">' + esc(row.name || 'Session') + '</div>';
      h += '<div class="saved-meta">' + drills.length + ' drill' + (drills.length === 1 ? '' : 's') + '</div>';
      if (names) h += '<div class="ssn-drill-names">' + esc(names) + '</div>';
      h += '</div></div>';
      h += '<div class="saved-row-actions"><div class="seg sq saved-seg received-session-view' + (enthusiast ? ' is-enthusiast' : '') + '">';
      h += '<button type="button" class="session-view" data-a="session-received" data-id="' + esc(row.id) + '">View</button></div></div>';
      h += '</div>';
    });
    return h + '</div>';
  }
  function sessionCardsHtml() {
    if (sessionLoadError) return '<p class="mute" id="saved-sessions-error">' + esc(sessionLoadError) + '</p>';
    if (!sessionRows || !sessionRows.length) return '<p class="mute" id="saved-sessions-empty">No sessions yet.</p>';
    var h = '';
    var nW = sessionRows.length;
    var busy = drillLock ? ' disabled' : '';
    var upIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 14l6-6 6 6"/></svg>';
    var downIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 10l6 6 6-6"/></svg>';
    sessionRows.forEach(function (row, wi) {
      if (!row) return;
      var id = esc(row.id);
      var names = sessionDrillNames(row).join(' · ');
      h += '<div class="saved-row session-row">';
      h += '<div class="saved-row-main">';
      h += '<div class="saved-row-copy"><div class="name" data-a="session-view" data-id="' + id + '">' + esc(row.name || 'Session') + '</div>';
      h += '<div class="saved-meta">' + esc(sessionMeta(row)) + '</div>';
      if (names) h += '<div class="ssn-drill-names">' + esc(names) + '</div>';
      h += '</div>';
      h += '<div class="saved-move">';
      h += '<button type="button" data-a="session-up" data-id="' + id + '" aria-label="Move up"' + (busy || wi === 0 ? ' disabled' : '') + '>' + upIco + '</button>';
      h += '<button type="button" data-a="session-down" data-id="' + id + '" aria-label="Move down"' + (busy || wi === nW - 1 ? ' disabled' : '') + '>' + downIco + '</button>';
      h += '</div></div>';
      h += '<div class="saved-row-actions drill-row-actions">';
      h += '<div class="seg sq saved-seg drill-seg" role="group" aria-label="' + esc(row.name || 'Session') + '">';
      h += '<button type="button" class="on" data-a="session-edit" data-id="' + id + '"' + busy + '>Edit</button>';
      h += '<button type="button" data-a="session-view" data-id="' + id + '"' + busy + '>View</button>';
      h += '<button type="button" data-a="session-run" data-id="' + id + '"' + busy + '>Run</button></div>';
      h += '<button type="button" class="saved-del drill-del" data-a="session-del" data-id="' + id + '"' + busy + '>Delete</button>';
      h += '</div></div>';
    });
    return h;
  }
  function renderSessionsPage() {
    if (!circuitsAllowed(cachedProfile)) return renderLevelNote(cachedProfile);
    titleEl.textContent = 'Speed Skills';
    backBtn.hidden = false;
    var sendIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 11.5 21 3l-7.2 18-2.3-7.2z"/></svg>';
    var calIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M8 3.5v4M16 3.5v4M4 10h16"/></svg>';
    var h = '<div class="ssn-actions">';
    h += '<button type="button" class="pri" id="session-new" data-a="session-new">+ New session</button>';
    h += '<button type="button" class="secbtn" id="drill-new" data-a="drill-new">+ New drill</button>';
    h += '</div>';
    h += '<div class="ssn-links" id="session-home-actions">';
    h += '<button type="button" class="home-link" id="session-calendar" data-a="session-calendar">' + calIco + '<span class="home-tile-label">Calendar</span></button>';
    h += '<button type="button" class="home-link" id="session-send" data-a="session-send">' + sendIco + '<span class="home-tile-label">Send sessions</span></button>';
    h += '</div>';
    h += '<div class="sec" id="saved-sessions-label">Saved sessions</div>';
    h += '<div id="saved-sessions">' + sessionCardsHtml() + '</div>';
    h += '<div class="sec" id="saved-drills-label">Saved drills</div>';
    h += drillListHtml();
    app.innerHTML = h;
    app.onclick = function (e) {
      if (drillLock && e.target.closest && (e.target.closest('#saved-drills') || e.target.closest('#saved-sessions'))) return;
      var b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      var a = b.dataset.a;
      if (a === 'session-new') return go('#/drills/sessions/new');
      if (a === 'drill-new') return go('#/drills/new');
      if (a === 'session-calendar') {
        try { sessionStorage.setItem('wb.calendarFrom', 'sessions'); } catch (err) {}
        return go('#/programs');
      }
      if (a === 'session-send') return go('#/drills/send');
      if (a === 'session-edit') return go('#/drills/sessions/' + encodeURIComponent(b.dataset.id));
      if (a === 'session-view') {
        rememberSessionViewBack('#/drills');
        return go('#/drills/sessions/' + encodeURIComponent(b.dataset.id) + '/view');
      }
      if (a === 'session-run') return go('#/drills/sessions/' + encodeURIComponent(b.dataset.id) + '/run');
      if (a === 'session-up') return moveSession(b.dataset.id, -1);
      if (a === 'session-down') return moveSession(b.dataset.id, 1);
      if (a === 'session-del') return deleteSession(b.dataset.id);
      if (a === 'drill-open') return openDrill(b.dataset.id, 'setup');
      if (a === 'drill-view') return openDrill(b.dataset.id, 'view');
      if (a === 'drill-run') return openDrill(b.dataset.id, 'run');
      if (a === 'drill-up') return moveDrill(b.dataset.id, -1);
      if (a === 'drill-down') return moveDrill(b.dataset.id, 1);
      if (a === 'drill-del') return deleteDrill(b.dataset.id);
    };
    syncChrome();
    if ((!drillRows || drillLoadedFor !== routeToken || sessionRows == null) && !drillLock && drillLoadFailedFor !== routeToken) {
      var owner = takeDrillLock('Loading');
      if (owner) {
        renderSessionsPage();
        startDrillOp(owner, 'Loading', function () {
          return readDrills().then(function () { return readSessions(); });
        }, false);
      }
    }
  }
  function moveSession(id, dir) {
    if (drillLock || !sessionRows) return;
    var i = -1;
    sessionRows.forEach(function (row, idx) {
      if (i < 0 && row && String(row.id) === String(id)) i = idx;
    });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= sessionRows.length) return;
    var next = sessionRows.slice();
    var moved = next[i];
    next[i] = next[j];
    next[j] = moved;
    sessionRows = next;
    runDrillOp('Saving order', function () {
      if (!window.WBAuth || !WBAuth.reorderDrillSessions) return Promise.reject(new Error('Saved sessions are not available yet.'));
      return WBAuth.reorderDrillSessions(next.map(function (row) { return row.id; }));
    }, true, 'Could not reorder sessions.');
  }
  function deleteSession(id) {
    if (drillLock || !sessionRows) return;
    var row = sessionById(id);
    if (!row) return;
    if (!confirm('Delete “' + row.name + '”? This cannot be undone.')) return;
    sessionRows = sessionRows.filter(function (item) { return item !== row; });
    runDrillOp('Deleting', function () {
      if (!window.WBAuth || !WBAuth.deleteDrillSession) return Promise.reject(new Error('Saved sessions are not available yet.'));
      return WBAuth.deleteDrillSession(row.id);
    }, true, 'Could not delete that session.');
  }
  function paintSessionTitle() {
    var name = sessionEditName || 'New session';
    titleEl.innerHTML = '<button type="button" id="session-name-btn" class="bar-name drill-bar-name" aria-label="Rename session">' +
      '<span class="drill-bar-name-text">' + esc(name) + '</span>' +
      '<span class="name-pen" aria-hidden="true">✎</span></button>';
    var btn = document.getElementById('session-name-btn');
    if (btn) btn.onclick = function () { startSessionRename(); };
  }
  function startSessionRename() {
    if (sessionRenaming) return;
    sessionRenaming = true;
    var base = sessionEditName || '';
    titleEl.innerHTML = '<input id="session-name-input" class="bar-name-input" aria-label="Session name" maxlength="80" autocomplete="off" value="' + esc(base) + '">';
    var input = document.getElementById('session-name-input');
    if (!input) { sessionRenaming = false; return; }
    input.focus();
    input.select();
    var done = false;
    function finish(saveIt) {
      if (done) return;
      done = true;
      sessionRenaming = false;
      if (saveIt) sessionEditName = String(input.value == null ? '' : input.value).slice(0, 80);
      if (hashPage() === 'drills') paintSessionTitle();
    }
    input.onkeydown = function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    };
    input.onblur = function () { finish(true); };
  }
  function renderSessionEditor(id) {
    if (!circuitsAllowed(cachedProfile)) return renderLevelNote(cachedProfile);
    backBtn.hidden = false;
    var editing = !!id;
    function draw() {
      sessionEditId = editing ? id : '';
      paintSessionTitle();
      var h = '<p class="ssn-note">Tap drills in the order you want them. Tap a selected drill to remove it.</p>';
      h += '<div class="sec">Saved drills</div>';
      if (drillLoadError) h += '<p class="mute">' + esc(drillLoadError) + '</p>';
      (drillRows || []).forEach(function (row) {
        if (!row) return;
        var at = sessionPick.indexOf(String(row.id));
        h += '<button type="button" class="ssn-pick' + (at >= 0 ? ' on' : '') + '" data-pick-drill="' + esc(row.id) + '">';
        h += drillThumb(row);
        h += '<span class="copy"><span class="name">' + esc(row.name || 'Drill') + '</span><span class="meta">' + esc(drillMeta(row)) + '</span></span>';
        h += '<span class="ssn-mark" aria-hidden="true">' + (at >= 0 ? String(at + 1) : '') + '</span></button>';
      });
      h += '<button type="button" class="pri ssn-save" id="session-save">Save session</button>';
      if (sessionLoadError) h = '<p class="errs" id="session-save-error">' + esc(sessionLoadError) + '</p>' + h;
      app.innerHTML = h;
      app.onclick = function (e) {
        var pick = e.target.closest('[data-pick-drill]');
        if (pick) {
          var drillId = String(pick.getAttribute('data-pick-drill') || '');
          var at = sessionPick.indexOf(drillId);
          if (at >= 0) sessionPick.splice(at, 1);
          else sessionPick.push(drillId);
          draw();
          return;
        }
        if (e.target.closest('#session-save')) saveSessionEditor();
      };
      syncChrome();
    }
    if (editing && sessionEditReady !== id) {
      var known = sessionById(id);
      if (known) {
        sessionEditName = known.name || '';
        sessionPick = (known.drillIds || []).map(String);
        sessionEditReady = id;
      }
    }
    if (!drillRows || sessionRows == null) {
      var loadToken = routeToken;
      var loadHash = location.hash;
      app.innerHTML = '<p class="mute">Loading…</p>';
      Promise.all([readDrills(), readSessions()]).then(function () {
        if (!sessionRouteLive(loadToken, loadHash)) return;
        if (editing) {
          var row = sessionById(id);
          if (!row) {
            app.innerHTML = '<p class="mute">That session was not found.</p>';
            return;
          }
          sessionEditName = row.name || '';
          sessionPick = (row.drillIds || []).map(String);
          sessionEditReady = id;
        }
        draw();
      }, function () {
        if (!sessionRouteLive(loadToken, loadHash)) return;
        app.innerHTML = '<p class="errs">Could not load sessions.</p>';
      });
      return;
    }
    if (editing && !sessionById(id) && sessionEditName === '') {
      app.innerHTML = '<p class="mute">That session was not found.</p>';
      return;
    }
    draw();
  }
  function saveSessionEditor() {
    if (sessionSaveBusy) return;
    var name = String(sessionEditName || '').replace(/^\s+|\s+$/g, '');
    if (!name || name === 'New session') {
      sessionLoadError = 'Name this session.';
      renderSessionEditor(sessionEditId);
      startSessionRename();
      sessionLoadError = '';
      var err = document.getElementById('session-save-error');
      if (!err) {
        app.insertAdjacentHTML('afterbegin', '<p class="errs" id="session-save-error">Name this session.</p>');
      }
      return;
    }
    if (!sessionPick.length) {
      sessionLoadError = 'Pick at least one drill.';
      renderSessionEditor(sessionEditId);
      sessionLoadError = '';
      if (!document.getElementById('session-save-error')) {
        app.insertAdjacentHTML('afterbegin', '<p class="errs" id="session-save-error">Pick at least one drill.</p>');
      }
      return;
    }
    if (sessionPick.length > 20) {
      sessionLoadError = 'A session can have up to 20 drills.';
      renderSessionEditor(sessionEditId);
      sessionLoadError = '';
      if (!document.getElementById('session-save-error')) {
        app.insertAdjacentHTML('afterbegin', '<p class="errs" id="session-save-error">A session can have up to 20 drills.</p>');
      }
      return;
    }
    var payload = { id: sessionEditId || null, name: name, drillIds: sessionPick.slice() };
    var saveToken = routeToken;
    var saveHash = location.hash;
    sessionSaveBusy = true;
    var saveBtn = document.getElementById('session-save');
    if (saveBtn) saveBtn.disabled = true;
    Promise.resolve().then(function () {
      if (!window.WBAuth || !WBAuth.saveDrillSession) return Promise.reject(new Error('Saved sessions are not available yet.'));
      return WBAuth.saveDrillSession(payload);
    }).then(function () {
      sessionSaveBusy = false;
      sessionRows = null;
      sessionEditName = '';
      sessionPick = [];
      sessionEditId = '';
      if (!sessionRouteLive(saveToken, saveHash)) return;
      go('#/drills');
    }, function (err) {
      sessionSaveBusy = false;
      if (!sessionRouteLive(saveToken, saveHash)) return;
      sessionLoadError = payload.drillIds.length > 20 ? 'A session can have up to 20 drills.' : ((err && err.message) || 'Could not save that session.');
      renderSessionEditor(sessionEditId);
    });
  }
  function openSessionRoute(parts) {
    var id = '';
    try { id = decodeURIComponent(parts[2] || ''); } catch (e) { id = parts[2] || ''; }
    var mode = parts[3] || '';
    if (id === 'new') {
      if (sessionEditId !== 'new') {
        sessionEditId = 'new';
        sessionEditName = '';
        sessionPick = [];
        sessionLoadError = '';
        sessionEditReady = 'new';
      }
      return renderSessionEditor('');
    }
    if (!id) return go('#/drills');
    if (mode === 'view') return openSavedSessionView(id);
    if (mode === 'run') return openSavedSessionRun(id);
    if (sessionEditId !== id) {
      sessionEditId = id;
      sessionEditName = '';
      sessionPick = [];
      sessionLoadError = '';
      sessionEditReady = '';
    }
    return renderSessionEditor(id);
  }
  function localScheduledEntry(owner, localId) {
    var me = loadedShareAccountId();
    if (!me || String(owner) !== String(me)) return null;
    var found = null;
    function consider(row) {
      if (found || !row) return;
      var local = row.local_id || row.localId || row.id;
      if (String(local) === String(localId)) found = row;
    }
    (data.programs || []).forEach(consider);
    if (!found) {
      try {
        var raw = localStorage.getItem('wb.data.v1');
        var stored = raw ? JSON.parse(raw) : null;
        (stored && Array.isArray(stored.programs) ? stored.programs : []).forEach(consider);
      } catch (eLocal) {}
    }
    return found;
  }
  function snapshotDrillRow(drill) {
    if (!drill) return null;
    return {
      id: drill.id,
      name: drill.name,
      unit: drill.unit,
      data: drill.data
    };
  }
  function openSavedSessionView(id) {
    rememberSessionViewBack(sessionStorageSafe('wb.sessionViewBack') || '#/drills');
    function show(row) {
      if (!row) {
        titleEl.textContent = 'Session';
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      var drills = (row.drillIds || []).map(function (drillId) { return drillById(drillId); }).filter(Boolean);
      showSessionView(row.name || 'Session', drills);
    }
    backBtn.hidden = false;
    sessionViewIndex = 0;
    if (sessionRows && drillRows) return show(sessionById(id));
    var viewToken = routeToken;
    var viewHash = location.hash;
    app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.all([readDrills(), readSessions()]).then(function () {
      if (!sessionRouteLive(viewToken, viewHash)) return;
      show(sessionById(id));
    }, function () {
      if (!sessionRouteLive(viewToken, viewHash)) return;
      app.innerHTML = '<p class="errs">Could not load sessions.</p>';
    });
  }
  function sessionStorageSafe(key) {
    try { return sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
  }
  function openSharedSessionView(parts) {
    backBtn.hidden = false;
    sessionViewIndex = 0;
    var kind = parts[1];
    var viewToken = routeToken;
    var viewHash = location.hash;
    app.innerHTML = '<p class="mute">Loading…</p>';
    if (kind === 'received') {
      var copyId = '';
      try { copyId = decodeURIComponent(parts[2] || ''); } catch (e) { copyId = parts[2] || ''; }
      var pending = window.WBAuth && WBAuth.drillSessionCopies ? WBAuth.drillSessionCopies() : Promise.resolve([]);
      Promise.resolve(pending).then(function (rows) {
        if (!sessionRouteLive(viewToken, viewHash)) return;
        var found = null;
        (Array.isArray(rows) ? rows : []).forEach(function (row) {
          if (!found && row && String(row.id) === String(copyId)) found = row;
        });
        if (!found) {
          titleEl.textContent = 'Session';
          app.innerHTML = '<p class="mute">That session was not found.</p>';
          return;
        }
        sessionCopies = rows;
        showSessionView(found.name || 'Session', (found.drills || []).map(snapshotDrillRow).filter(Boolean));
      }, function () {
        if (!sessionRouteLive(viewToken, viewHash)) return;
        app.innerHTML = '<p class="mute">That session was not found.</p>';
      });
      return;
    }
    var owner = '';
    var localId = '';
    try { owner = decodeURIComponent(parts[2] || ''); } catch (e2) { owner = parts[2] || ''; }
    try { localId = decodeURIComponent(parts[3] || ''); } catch (e3) { localId = parts[3] || ''; }
    var load = window.WBAuth && WBAuth.programEntries ? WBAuth.programEntries(owner) : Promise.resolve([]);
    Promise.resolve(load).then(function (rows) {
      if (!sessionRouteLive(viewToken, viewHash)) return;
      var found = null;
      (Array.isArray(rows) ? rows : []).forEach(function (row) {
        var local = row && (row.local_id || row.localId || row.id);
        if (!found && String(local) === String(localId)) found = row;
      });
      if (!found) found = localScheduledEntry(owner, localId);
      var item = found && found.items && found.items[0];
      if (!item || item.source !== 'drill_session') {
        titleEl.textContent = 'Session';
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      showSessionView(found.workout_name || found.workoutName || 'Session', (item.drills || []).map(snapshotDrillRow).filter(Boolean));
    }, function () {
      if (!sessionRouteLive(viewToken, viewHash)) return;
      var localFound = localScheduledEntry(owner, localId);
      var localItem = localFound && localFound.items && localFound.items[0];
      if (localItem && localItem.source === 'drill_session') {
        showSessionView(localFound.workout_name || localFound.workoutName || 'Session', (localItem.drills || []).map(snapshotDrillRow).filter(Boolean));
        return;
      }
      app.innerHTML = '<p class="mute">That session was not found.</p>';
    });
  }
  function showSessionView(name, drills) {
    backBtn.hidden = false;
    if (!drills.length) {
      titleEl.textContent = name;
      app.innerHTML = '<p class="mute">That session was not found.</p>';
      syncChrome();
      return;
    }
    if (drills.length === 1) {
      if (!window.WBDrills) {
        titleEl.textContent = name;
        app.innerHTML = '<p class="mute">Drill view is not available yet.</p>';
        return;
      }
      WBDrills.mount({
        app: app,
        titleEl: titleEl,
        go: go,
        toast: toast,
        mode: 'view',
        row: drills[0],
        id: drills[0].id,
        titleName: name,
        loadDrill: function () { return Promise.resolve(drills[0]); },
        onRendered: function () { syncChrome(); }
      });
      titleEl.textContent = name;
      syncChrome();
      return;
    }
    if (sessionViewIndex >= drills.length) sessionViewIndex = 0;
    titleEl.textContent = name;
    var current = drills[sessionViewIndex];
    var thumb = window.WBDrillRun && WBDrillRun.thumbSvg ? WBDrillRun.thumbSvg : function () { return ''; };
    var h = '<div id="session-view" class="ss-run" data-session-view="1">';
    h += '<div class="ss-thumbs" id="ss-thumbs">';
    drills.forEach(function (drill, i) {
      h += '<button type="button" class="ss-thumb' + (i === sessionViewIndex ? ' is-active' : '') + '" data-session-drill="' + i + '">';
      h += thumb(drill);
      h += '<span class="ss-thumb-name">' + esc(drill.name || 'Drill') + '</span></button>';
    });
    h += '</div><div id="session-view-drill"></div>';
    h += '<div class="ss-ready-name"><div class="ss-drill-name">' + esc(current.name || 'Drill') + '</div>';
    h += '<div class="ss-of">' + (sessionViewIndex + 1) + ' of ' + drills.length + '</div></div>';
    h += '<div class="seg sq saved-seg session-step"><button type="button" id="session-prev"' + (sessionViewIndex === 0 ? ' disabled' : '') + '>Previous</button>';
    h += '<button type="button" id="session-next"' + (sessionViewIndex === drills.length - 1 ? ' disabled' : '') + '>Next</button></div></div>';
    app.innerHTML = h;
    var host = document.getElementById('session-view-drill');
    if (window.WBDrills && host) {
      WBDrills.mount({
        app: host,
        titleEl: { textContent: '' },
        mode: 'view',
        row: current,
        id: current.id,
        loadDrill: function () { return Promise.resolve(current); },
        onRendered: function () { syncChrome(); }
      });
    }
    app.onclick = function (e) {
      var thumb = e.target.closest('[data-session-drill]');
      if (thumb) {
        sessionViewIndex = Number(thumb.getAttribute('data-session-drill')) || 0;
        showSessionView(name, drills);
        return;
      }
      if (e.target.closest('#session-prev') && sessionViewIndex > 0) {
        sessionViewIndex -= 1;
        showSessionView(name, drills);
      }
      if (e.target.closest('#session-next') && sessionViewIndex < drills.length - 1) {
        sessionViewIndex += 1;
        showSessionView(name, drills);
      }
    };
    syncChrome();
  }
  function openScheduledSessionRun(parts) {
    if (!circuitsAllowed(cachedProfile)) return renderLevelNote(cachedProfile);
    backBtn.hidden = false;
    var owner = '';
    var localId = '';
    try { owner = decodeURIComponent(parts[2] || ''); } catch (e2) { owner = parts[2] || ''; }
    try { localId = decodeURIComponent(parts[3] || ''); } catch (e3) { localId = parts[3] || ''; }
    var runToken = routeToken;
    var runHash = location.hash;
    app.innerHTML = '<p class="mute">Loading…</p>';
    var load = window.WBAuth && WBAuth.programEntries ? WBAuth.programEntries(owner) : Promise.resolve([]);
    Promise.resolve(load).then(function (rows) {
      if (!sessionRouteLive(runToken, runHash)) return;
      var found = null;
      (Array.isArray(rows) ? rows : []).forEach(function (row) {
        var local = row && (row.local_id || row.localId || row.id);
        if (!found && String(local) === String(localId)) found = row;
      });
      if (!found) found = localScheduledEntry(owner, localId);
      var item = found && found.items && found.items[0];
      var drills = item && item.source === 'drill_session' ? (item.drills || []).map(snapshotDrillRow).filter(Boolean) : [];
      if (!drills.length || !window.WBDrillRun) {
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      WBDrillRun.mount({
        app: app,
        titleEl: titleEl,
        go: go,
        backHash: '#/programs',
        toast: toast,
        row: drills[0],
        rows: drills,
        sessionName: found.workout_name || found.workoutName || 'Session',
        id: drills[0].id,
        selfId: cachedProfile && cachedProfile.id,
        loadDrill: function (drillId) {
          var match = null;
          drills.forEach(function (drill) { if (!match && String(drill.id) === String(drillId)) match = drill; });
          return Promise.resolve(match);
        },
        loadRoster: function () { return WBAuth.roster ? WBAuth.roster() : Promise.resolve({ clients: [] }); },
        saveDrillRun: function (payload) {
          if (!window.WBAuth || !WBAuth.saveDrillRun) return Promise.reject(new Error('Saving a Speed Skills run is not available yet.'));
          return WBAuth.saveDrillRun(payload);
        },
        onRendered: function () { syncChrome(); }
      });
    }, function () {
      if (!sessionRouteLive(runToken, runHash)) return;
      var localFound = localScheduledEntry(owner, localId);
      var localItem = localFound && localFound.items && localFound.items[0];
      var localDrills = localItem && localItem.source === 'drill_session' ? (localItem.drills || []).map(snapshotDrillRow).filter(Boolean) : [];
      if (!localDrills.length || !window.WBDrillRun) {
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      WBDrillRun.mount({
        app: app,
        titleEl: titleEl,
        go: go,
        backHash: '#/programs',
        toast: toast,
        row: localDrills[0],
        rows: localDrills,
        sessionName: localFound.workout_name || localFound.workoutName || 'Session',
        id: localDrills[0].id,
        selfId: cachedProfile && cachedProfile.id,
        loadDrill: function (drillId) {
          var match = null;
          localDrills.forEach(function (drill) { if (!match && String(drill.id) === String(drillId)) match = drill; });
          return Promise.resolve(match);
        },
        loadRoster: function () { return WBAuth.roster ? WBAuth.roster() : Promise.resolve({ clients: [] }); },
        saveDrillRun: function (payload) {
          if (!window.WBAuth || !WBAuth.saveDrillRun) return Promise.reject(new Error('Saving a Speed Skills run is not available yet.'));
          return WBAuth.saveDrillRun(payload);
        },
        onRendered: function () { syncChrome(); }
      });
    });
  }
  function openSavedSessionRun(id) {
    backBtn.hidden = false;
    function start(row) {
      if (!row) {
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      var drills = (row.drillIds || []).map(function (drillId) { return drillById(drillId); }).filter(Boolean);
      if (!drills.length || !window.WBDrillRun) {
        app.innerHTML = '<p class="mute">That session was not found.</p>';
        return;
      }
      WBDrillRun.mount({
        app: app,
        titleEl: titleEl,
        go: go,
        backHash: '#/drills',
        toast: toast,
        row: drills[0],
        rows: drills,
        sessionName: row.name || '',
        id: drills[0].id,
        selfId: cachedProfile && cachedProfile.id,
        loadDrill: function (drillId) { return Promise.resolve(drillById(drillId)); },
        loadRoster: function () { return WBAuth.roster ? WBAuth.roster() : Promise.resolve({ clients: [] }); },
        saveDrillRun: function (payload) {
          if (!window.WBAuth || !WBAuth.saveDrillRun) return Promise.reject(new Error('Saving a Speed Skills run is not available yet.'));
          return WBAuth.saveDrillRun(payload);
        },
        onRendered: function () { syncChrome(); }
      });
    }
    if (sessionRows && drillRows) return start(sessionById(id));
    var runToken = routeToken;
    var runHash = location.hash;
    Promise.all([readDrills(), readSessions()]).then(function () {
      if (!sessionRouteLive(runToken, runHash)) return;
      start(sessionById(id));
    });
  }
  function openSendSessions() {
    if (!circuitsAllowed(cachedProfile)) return renderLevelNote(cachedProfile);
    backBtn.hidden = false;
    if (!window.WBSends || !WBSends.mountSessions) {
      titleEl.textContent = 'Send sessions';
      app.innerHTML = '<p class="mute">Send sessions is not available yet.</p>';
      return;
    }
    WBSends.mountSessions({
      app: app,
      titleEl: titleEl,
      backBtn: backBtn,
      go: go,
      toast: toast,
      sessions: function () { return sessionRows || []; },
      loadSessions: function () {
        return readSessions().then(function () { return sessionRows || []; });
      }
    });
  }

  function renderList() {
    titleEl.textContent = 'Workouts'; backBtn.hidden = true;
    var note = listInviteNotice();
    var trainerHome = !!(window.WBPrograms && WBPrograms.isTrainer(WBPrograms.roleOf(cachedProfile)));
    var tileIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M12 8v5l3 2"/></svg>';
    var runIco = '<svg class="speed-run" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M13.49 5.48c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-3.6 13.9 1-4.4 2.1 2v6h2v-7.5l-2.1-2 .6-3c1.3 1.5 3.3 2.5 5.5 2.5v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7-1.6 8.1-4.9-1-.4 2 7 1.4z"/></svg>';
    var sendIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M3 11.5 21 3l-7.2 18-2.3-7.2z"/></svg>';
    var plusIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z"/></svg>';
    var calIco = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" d="M8 3.5v4M16 3.5v4M4 10h16"/></svg>';
    function homeLink(id, action, ico, label, caption, extra, badge) {
      var text = '<span class="home-tile-label">' + label + '</span>';
      if (caption) text = '<span class="home-tile-copy">' + text + '<span class="home-tile-tier">' + caption + '</span></span>';
      return '<button type="button" class="home-link' + (caption ? ' has-tier' : '') + '" id="' + id + '" data-a="' + action + '"' + (extra || '') + '>' + ico + text + (badge || '') + '</button>';
    }
    var noteTier = levelTier(cachedProfile);
    var clientBack = !!(levelNoteOn && noteTier && noteTier.id === 'free_client');
    var backIco = '<svg class="wp18c-back" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/></svg>';
    var h = (levelNoteOn ? levelNoteHtml(cachedProfile) : '') +
      (note ? '<div class="' + (note.isError ? 'errs' : 'card') + '">' + esc(note.text) + '</div>' : '') +
      '<div class="home-tiles" id="home-tiles">' +
      (trainerHome ? homeLink('circuits-open', 'circuits', tileIco, 'Circuits', 'Master Trainer') : '') +
      (trainerHome ? homeLink('speed-skills-open', 'speed-skills', runIco, 'Speed Skills', 'Master Trainer', '', '<span class="speed-soon">Beta</span>') : '') +
      '</div>' +
      '<div class="home-links" id="home-actions">' +
      '<div class="home-bundle">' + homeLink('new-workout', 'new', clientBack ? backIco : plusIco, clientBack ? 'Back' : 'New workout', null, clientBack ? ' data-wp18b-back="1" aria-label="Back"' : '') + '</div>' +
      '<div class="home-bundle-rest">' +
      homeLink('calendar-open', 'programs', calIco, 'Calendar') +
      (trainerHome ? homeLink('send-nav', 'send', sendIco, 'Send workouts') : '') +
      '</div></div>';
    var statusLine = libraryStatusHtml();
    if (statusLine) h += statusLine;
    h += '<div class="sec" id="saved-workouts-label">Saved workouts</div>';
    h += '<div id="saved-workouts">';
    if (!data.workouts.length && !receivedSessionsHtml()) h += '<div class="empty">No workouts yet.<br>Tap “New workout” to build one.</div>';
    var upIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 14l6-6 6 6"/></svg>';
    var downIco = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M6 10l6 6 6-6"/></svg>';
    data.workouts.forEach(function (w, wi) {
      if (!w) return;
      var n = M.withoutStopwatch(w).items.length, nW = data.workouts.length;
      var locked = copyLocked(w);
      var canEditCard = !locked && (!!(w && w.sourceTrainerId) || levelCan(cachedProfile, 'open'));
      h += '<div class="saved-row">';
      h += '<div class="saved-row-main">';
      h += '<div class="saved-row-copy"><div class="name" data-a="open" data-id="' + w.id + '">' + esc(w.name) + '</div>';
      h += '<div class="saved-meta">' + n + ' exercise' + (n === 1 ? '' : 's') + '</div></div>';
      if (!locked) {
        h += '<div class="saved-move">';
        h += '<button type="button" data-a="wup" data-id="' + w.id + '" aria-label="Move up"' + (wi === 0 ? ' disabled' : '') + '>' + upIco + '</button>';
        h += '<button type="button" data-a="wdown" data-id="' + w.id + '" aria-label="Move down"' + (wi === nW - 1 ? ' disabled' : '') + '>' + downIco + '</button>';
        h += '</div>';
      }
      h += '</div><div class="saved-row-actions"><div class="seg sq saved-seg" role="group" aria-label="' + esc(w.name) + '">';
      if (canEditCard) h += '<button type="button" class="on" data-a="editwo" data-id="' + w.id + '">Edit</button>';
      h += '<button type="button" data-a="view" data-id="' + w.id + '"' + (n ? '' : ' disabled') + '>View</button>';
      h += '<button type="button" data-a="run" data-id="' + w.id + '"' + (n ? '' : ' disabled') + '>Run</button></div>';
      if (!locked) h += '<button type="button" class="saved-del" data-a="del" data-id="' + w.id + '">Delete</button>';
      h += '</div></div>';
    });
    h += '</div>';
    h += receivedSessionsHtml();
    app.innerHTML = h;
    syncChrome();
    if (data.workouts.some(function (w) { return w && w.sourceTrainerId; }) && !cachedProfile) {
      var paint = routeToken;
      ensureProfile().then(function () {
        if (paint !== routeToken || !onWorkoutList() || !cachedProfile) return;
        renderList();
      });
    }
    pullCopies();
    pullSessionCopies();
    app.onclick = function (e) {
      if (drillLock && e.target.closest && e.target.closest('#saved-drills')) return;
      if (e.target.closest('#level-upgrade')) { levelNoteOn = false; return go('#/subscriptions'); }
      if (e.target.closest('#level-dismiss')) { levelNoteOn = false; return renderList(); }
      var b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      var a = b.dataset.a, w = getW(b.dataset.id);
      if (a === 'drill-open') return openDrill(b.dataset.id, 'setup');
      if (a === 'drill-view') return openDrill(b.dataset.id, 'view');
      if (a === 'drill-run') return openDrill(b.dataset.id, 'run');
      if (a === 'drill-up') return moveDrill(b.dataset.id, -1);
      if (a === 'drill-down') return moveDrill(b.dataset.id, 1);
      if (a === 'drill-del') return deleteDrill(b.dataset.id);
      if (a === 'programs' || a === 'preview') {
        try { sessionStorage.setItem('wb.calendarFrom', 'workouts'); } catch (eCal) {}
        return go('#/programs');
      }
      if (a === 'tracking') return go('#/tracking');
      if (a === 'account') return openAccount();
      if (a === 'messages') return go('#/messages');
      if (a === 'hub') return go('#/hub');
      if (a === 'circuits') {
        if (!circuitsAllowed(cachedProfile)) {
          levelNoteOn = true;
          return renderList();
        }
        return go('#/circuits');
      }
      if (a === 'speed-skills') {
        if (!circuitsAllowed(cachedProfile)) {
          levelNoteOn = true;
          return renderList();
        }
        return go('#/drills');
      }
      if (a === 'send') {
        if (!levelCan(cachedProfile, 'send')) { levelNoteOn = true; return renderList(); }
        return go('#/send');
      }
      if (a === 'session-received') {
        rememberSessionViewBack('#/workouts');
        return go('#/drills/received/' + encodeURIComponent(b.dataset.id) + '/view');
      }
      if (a === 'received') return go('#/received');
      if (a === 'new') {
        var backTier = levelTier(cachedProfile);
        if (levelNoteOn && backTier && backTier.id === 'free_client') { levelNoteOn = false; return renderList(); }
        if (!levelCan(cachedProfile, 'open') || atWorkoutCap(cachedProfile)) { levelNoteOn = true; return renderList(); }
        var name = prompt('Workout name', 'New workout'); if (name === null) return;
        var nw = M.newWorkout(name.trim() || 'New workout'); data.workouts.unshift(nw); persist(); go('#/w/' + nw.id + '/edit');
      } else if (a === 'open') {
        if (!(w && w.sourceTrainerId) && !levelCan(cachedProfile, 'open')) { levelNoteOn = true; return renderList(); }
        setCopyReturn(''); go('#/w/' + w.id);
      } else if (a === 'editwo') {
        if (!(w && w.sourceTrainerId) && !levelCan(cachedProfile, 'open')) { levelNoteOn = true; return renderList(); }
        if (w && copyLocked(w)) { setCopyReturn(''); return go('#/w/' + w.id); }
        setCopyReturn(''); go('#/w/' + w.id + '/edit');
      }
      else if (a === 'run') {
        if (!(w && M.withoutStopwatch(w).items.length)) return;
        if (!workoutRunnable(w)) { toast(RUN_NEEDS_NUMBERS); return; }
        setCopyReturn(''); go('#/play/' + w.id);
      }
      else if (a === 'view') {
        if (!(w && M.withoutStopwatch(w).items.length)) return;
        setCopyReturn(''); go('#/view/' + w.id);
      }
      else if (a === 'del') {
        if (!(w && w.sourceTrainerId) && !levelCan(cachedProfile, 'open')) { levelNoteOn = true; return renderList(); }
        if (confirm('Delete “' + w.name + '”? This cannot be undone.')) {
          var dropRefs = [];
          (w.items || []).forEach(function (it) {
            var gone = customMediaRef(it.media);
            if (gone.key || gone.path) dropRefs.push(gone);
          });
          if (w.sourceTrainerId) {
            removedCopies.push(w.id);
            delete copyStamp[w.id];
            delete copyPending[w.id];
            delete copyFlight[w.id];
            if (WBAuth.deleteWorkoutCopy && !copyLocked(w)) {
              WBAuth.deleteWorkoutCopy(w.id).catch(function () { toast('Could not remove that copy'); });
            }
          } else if (!w.remoteOwnerId) noteDrop(w.id, Date.now());
          data.workouts.splice(data.workouts.indexOf(w), 1);
          dropRefs.forEach(function (ref) { dropUnusedImage(ref); });
          persist();
          renderList();
          toast('Deleted');
        }
      }
      else if (a === 'wup' || a === 'wdown') {
        if (!(w && w.sourceTrainerId) && !levelCan(cachedProfile, 'open')) { levelNoteOn = true; return renderList(); }
        var i = data.workouts.indexOf(w), j = i + (a === 'wup' ? -1 : 1);
        if (j >= 0 && j < data.workouts.length) { var t = data.workouts[i]; data.workouts[i] = data.workouts[j]; data.workouts[j] = t; persist(); renderList(); }
      }
    };
  }

  // ---------- Workout detail ----------
  function exCard(w, it, i, n, inGroup) {
    var pick = '<input type="checkbox" class="sel" data-sel="' + it.id + '"' + (selected[it.id] ? ' checked' : '') + ' aria-label="Select for superset">';
    return '<div class="card"><div class="row">' + pick +
      '<div class="grow"><div class="name">' + esc(it.name) + '</div><div class="mute">' + esc(M.summarize(it)) + '</div>' +
      (it.notes ? '<div class="mute" style="font-style:italic">' + esc(it.notes) + '</div>' : '') + '</div></div>' +
      '<div class="actions">' +
      '<button class="sm" data-a="up" data-id="' + it.id + '" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>▲</button>' +
      '<button class="sm" data-a="down" data-id="' + it.id + '" aria-label="Move down"' + (i === n - 1 ? ' disabled' : '') + '>▼</button>' +
      '<button class="sm" data-a="edit" data-id="' + it.id + '">Edit</button>' +
      '<button class="sm danger" data-a="delex" data-id="' + it.id + '">Delete</button></div></div>';
  }
  function canRenameWorkout(w) {
    if (!w || copyLocked(w) || !window.WBPrograms || !cachedProfile) return false;
    var role = WBPrograms.roleOf(cachedProfile);
    return role === 'enthusiast' || role === 'trainer' || role === 'master_trainer';
  }
  function paintWorkoutTitle(w) {
    if (!w) return;
    if (!canRenameWorkout(w)) { titleEl.textContent = w.name; return; }
    titleEl.innerHTML = '<button type="button" id="wo-name" class="bar-name">' + esc(w.name) + ' <span class="name-pen" aria-hidden="true">✎</span></button>';
    var btn = document.getElementById('wo-name');
    if (btn) btn.onclick = function () { editWorkoutTitle(w); };
  }
  function editWorkoutTitle(w) {
    titleEl.innerHTML = '<input id="wo-name-input" class="bar-name-input" aria-label="Workout name" value="' + esc(w.name) + '" autocomplete="off">';
    var input = document.getElementById('wo-name-input');
    if (!input) return;
    var done = false;
    function finish(save) {
      if (done) return;
      done = true;
      var current = getW(w.id);
      if (save && current) {
        var next = String(input.value || '').trim();
        if (next && next !== current.name) {
          current.name = next;
          current.updatedAt = Date.now();
          persist();
        }
      }
      var live = getW(w.id) || w;
      if (hashPage() === 'w' && hashBody().split('/')[2] === 'edit' && live && !copyLocked(live)) paintWorkoutTitle(live);
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', function () { finish(true); });
    input.focus();
    input.select();
  }
  function renderWorkout(w) {
    backBtn.hidden = false;
    paintWorkoutTitle(w);
    if (!cachedProfile && WBAuth.profile) {
      var token = routeToken;
      var id = w.id;
      ensureProfile().then(function () {
        if (token !== routeToken || hashPage() !== 'w') return;
        var live = getW(id);
        if (!live || document.getElementById('wo-name-input')) return;
        paintWorkoutTitle(live);
      });
    }
    var view = M.withoutStopwatch(w);
    Object.keys(selected).forEach(function (k) { if (!view.items.some(function (x) { return x.id === k; })) delete selected[k]; });
    var bl = M.blocks(view), h = copyNote(w), chain = '<svg class="chain-ico" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M17 7h-4v2h4a3 3 0 010 6h-4v2h4a5 5 0 000-10zm-6 8H7a3 3 0 010-6h4V7H7a5 5 0 000 10h4v-2zm-3-4h8v2H8v-2z"/></svg>';
    if (!view.items.length) h += '<div class="empty">No exercises yet.<br>Tap “+ Exercise” below.</div>';
    else h += '<p class="mute">Tick 2 or more exercises, then tap “Link superset”.</p>';
    bl.forEach(function (b, bi) {
      if (b.groupId) {
        h += '<div class="ss"><div class="wp-ss-rail" aria-hidden="true"></div><div class="ss-head"><span class="grow">' + chain + ' Superset</span>' +
          '<button class="sm" data-a="gup" data-g="' + b.groupId + '"' + (bi === 0 ? ' disabled' : '') + ' aria-label="Move superset up">▲</button>' +
          '<button class="sm" data-a="gdown" data-g="' + b.groupId + '"' + (bi === bl.length - 1 ? ' disabled' : '') + ' aria-label="Move superset down">▼</button>' +
          '<button class="sm" data-a="unlink" data-g="' + b.groupId + '">Unlink all</button></div>';
        b.items.forEach(function (it, i) {
          if (i) h += '<div class="ss-chain" aria-hidden="true">' + chain + '</div>';
          h += exCard(w, it, i, b.items.length, true);
        });
        h += '</div>';
      } else h += exCard(w, b.items[0], bi, bl.length, false);
    });
    var nSel = Object.keys(selected).length;
    h += '<div class="dock"><div class="inner">' +
      '<button class="pri" data-a="add">+ Exercise</button>' +
      '<button data-a="link"' + (nSel < 2 ? ' disabled' : '') + ' style="background:var(--ss);color:#fff">Link superset' + (nSel ? ' (' + nSel + ')' : '') + '</button>' +
      '<button data-a="view"' + (view.items.length ? '' : ' disabled') + '>View</button></div></div>';
    app.innerHTML = h;
    syncFieldPage();
    app.onchange = function (e) { var id = e.target.dataset.sel; if (!id) return; if (e.target.checked) selected[id] = 1; else delete selected[id]; renderWorkout(w); };
    app.onclick = function (e) {
      var b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      var a = b.dataset.a, id = b.dataset.id, g = b.dataset.g;
      if (a === 'add') return go('#/w/' + w.id + '/ex/new');
      if (a === 'view') {
        if (!M.withoutStopwatch(w).items.length) return;
        return go('#/view/' + w.id);
      }
      if (a === 'edit') return go('#/w/' + w.id + '/ex/' + id);
      if (a === 'up' || a === 'down') M.moveExercise(w, id, a === 'up' ? -1 : 1);
      else if (a === 'gup' || a === 'gdown') M.moveGroup(w, g, a === 'gup' ? -1 : 1);
      else if (a === 'unlink') { M.unlinkGroup(w, g); toast('Superset unlinked'); }
      else if (a === 'unlink1') M.unlinkExercise(w, id);
      else if (a === 'link') {
        var ids = Object.keys(selected);
        M.linkSuperset(w, ids); selected = {};
        toast('Superset linked — only the final rest period will function in each set');
      }
      else if (a === 'delex') {
        var ex = w.items.filter(function (x) { return x.id === id; })[0]; if (!confirm('Delete “' + ex.name + '”?')) return;
        var gone = M.cleanMedia(ex.media);
        M.deleteExercise(w, id); delete selected[id];
        if (gone && gone.kind === 'custom') dropUnusedImage(customMediaRef(gone));
      }
      persist(); renderWorkout(w);
    };
  }

  // ---------- Exercise editor ----------
  // Draft holds raw input strings + a config per mode, so switching mode/type keeps what was typed.
  function makeDraft(ex) {
    var media = M.cleanMedia(ex.media);
    var d = { id: ex.id, name: ex.name, sets: String(ex.sets), unit: ex.weight.unit, wval: ex.weight.value == null ? '' : String(ex.weight.value),
      mode: ex.mode, notes: ex.notes, groupId: ex.groupId, media: media, cfg: {},
      source: media && media.kind === 'library' ? 'library' : 'custom',
      libraryId: media && media.kind === 'library' ? media.libraryId : '',
      view: media && media.kind === 'library' ? media.view : '180',
      imageKey: media && media.kind === 'custom' ? media.imageKey : '',
      imagePath: media && media.kind === 'custom' ? (media.imagePath || '') : '',
      dataUrl: media && media.kind === 'custom' ? (media.dataUrl || '') : '',
      pendingBlob: null, pendingUrl: '', clearImage: false, savedMedia: media, uploading: false,
      libQuery: '', libBody: '', libEquip: '', libTarget: '', libRows: [], libBoosted: [], libServerOffset: 0, libMore: false, libStatus: '', libError: false, libCollapsed: false,
      notesFor: media && media.kind === 'library' ? 'library:' + String(media.libraryId || '') : 'manual' };
    if (M.MODES.indexOf(ex.mode) < 0) ex = Object.assign({}, ex, { mode: 'reps', modeConfig: M.defaultModeConfig('reps') });
    d.mode = ex.mode;
    M.MODES.forEach(function (m) { d.cfg[m] = M.defaultModeConfig(m); });
    Object.assign(d.cfg[ex.mode], ex.modeConfig);
    ['reps', 'intervals', 'timer'].forEach(function (m) { var x = d.cfg[m]; ['count', 'min', 'max'].forEach(function (k) { x[k] = x[k] == null ? '' : String(x[k]); }); });
    var r = d.cfg.reps; if (r.repsType === 'static') r.repsType = 'number';
    r.restSec = r.restSec || 0; r.rm = String(Math.floor(r.restSec / 60)); r.rs = String(r.restSec % 60);
    ['intervals', 'timer'].forEach(function (m) {
      var c = d.cfg[m];
      c.wm = String(Math.floor(c.workSec / 60)); c.ws = String(c.workSec % 60);
      if (m === 'timer') { c.rm = String(Math.floor(c.restSec / 60)); c.rs = String(c.restSec % 60); }
    });
    var cd = d.cfg.cardio;
    cd.timeSec = cd.timeSec || 0;
    cd.tm = String(Math.floor(cd.timeSec / 60));
    cd.ts = String(cd.timeSec % 60);
    cd.pace = cd.pace == null ? '' : String(cd.pace);
    cd.level = cd.level == null ? '' : String(cd.level);
    cd.rpe = cd.rpe == null ? '' : String(cd.rpe);
    cd.paceUnit = cd.paceUnit === 'kph' ? 'kph' : 'mph';
    cd.levelKind = cd.levelKind === 'level' || cd.levelKind === 'resistance' ? cd.levelKind : 'incline';
    return d;
  }
  function seg(key, opts, cur, cls) {
    return '<div class="seg' + (cls ? ' ' + cls : '') + '">' + opts.map(function (o) { return '<button type="button" data-seg="' + key + '" data-v="' + o[0] + '" class="' + (o[0] === cur ? 'on' : '') + '">' + o[1] + '</button>'; }).join('') + '</div>';
  }
  function numIn(bind, val, ph, step, req) {
    var weight = !!step;
    var mode = weight ? 'decimal' : 'numeric';
    var extra = weight ? '' : ' maxlength="2" pattern="[0-9]*"';
    var label = ph ? ' aria-label="' + esc(ph) + '"' : '';
    var placeholder = (!weight && ph && ph.length <= 4) ? ' placeholder="' + esc(ph) + '"' : '';
    return '<input class="' + (weight ? 'wbox' : 'nbox') + '" type="text" inputmode="' + mode + '" data-clear="1"' + (req ? ' data-req="1"' : '') + ' data-b="' + bind + '" value="' + esc(val) + '"' + label + placeholder + ' autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"' + extra + '>';
  }
  function deciIn(bind, val, label) {
    return '<input class="deci" type="text" inputmode="decimal" data-clear="1" data-b="' + bind + '" value="' + esc(val == null ? '' : val) + '" aria-label="' + esc(label) + '" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">';
  }
  function timeIn(prefix, c, mk, sk, dis, req, note) {
    var d = dis ? ' disabled' : '', off = dis ? ' is-off' : '';
    var open = dis ? '' : ' data-clear="1"' + (req ? ' data-req="1"' : '');
    var attrs = ' type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"' + open;
    var hint = note === false ? '' : '<span class="mute time-hint">' + (note || 'mm:ss') + '</span>';
    return '<div class="time' + off + '">' +
      '<input maxlength="2"' + attrs + ' data-b="' + prefix + '.' + mk + '" value="' + esc(c[mk]) + '" placeholder="min"' + d + '><span>:</span>' +
      '<input maxlength="2"' + attrs + ' data-b="' + prefix + '.' + sk + '" value="' + esc(c[sk]) + '" placeholder="sec"' + d + '>' + hint + '</div>';
  }
  function lapQuantity(v) {
    var n = M.num(v);
    return Number.isInteger(n) && n >= 1 ? n : 0;
  }
  function ensureEventDraft(c) {
    if (!c.eventDraft) {
      c.eventDraft = [];
      (c.events || []).forEach(function (ev) {
        if (!ev || !(ev.lap >= 1)) return;
        c.eventDraft[ev.lap - 1] = { on: true, name: ev.name || '' };
      });
    }
    var n = lapQuantity(c.lapCount);
    for (var i = 0; i < n; i++) if (!c.eventDraft[i]) c.eventDraft[i] = { on: false, name: '' };
    return c.eventDraft;
  }
  function lapEventsHtml(c) {
    var n = lapQuantity(c.lapCount);
    if (!n) return '';
    var rows = ensureEventDraft(c), h = '';
    for (var i = 0; i < n; i++) {
      var row = rows[i];
      h += '<div class="lap-ev"><div class="row" style="margin-top:10px"><span class="grow" style="font-weight:600">Lap ' + (i + 1) + '</span>' +
        '<label class="row" style="font-weight:400;margin:0"><input type="checkbox" class="sel" data-lev="' + i + '"' + (row.on ? ' checked' : '') + '> Event</label></div>';
      if (row.on) {
        h += '<input data-lename="' + i + '" value="' + esc(row.name) + '" placeholder="Event name" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="event-suggest-' + i + '">';
        h += '<div id="event-suggest-' + i + '" class="name-suggest event-suggest" data-for="' + i + '" role="listbox" aria-label="Saved event names" hidden></div>';
      }
      h += '</div>';
    }
    return h;
  }
  var libToken = 0, libFilters = { bodyParts: [], equipment: [], targets: [] }, libFiltersLoaded = false, libCatalog = {};
  function gifBase() { return (window.WBAuth && WBAuth.gifBase) || ''; }
  var IMAGE_PENDING_KEY = 'wb.exerciseImagePending.v1';
  function customMediaRef(media) {
    var m = M.cleanMedia(media);
    if (!m || m.kind !== 'custom') return { key: '', path: '', dataUrl: '' };
    return { key: m.imageKey || '', path: m.imagePath || '', dataUrl: m.dataUrl || '' };
  }
  function customRefInUse(ref, exceptId) {
    ref = ref || {};
    if (!ref.key && !ref.path) return false;
    return data.workouts.some(function (w) {
      return (w.items || []).some(function (it) {
        if (exceptId && it.id === exceptId) return false;
        var cur = customMediaRef(it.media);
        return (ref.key && cur.key === ref.key) || (ref.path && cur.path === ref.path);
      });
    });
  }
  function customKeyInUse(key, exceptId) {
    return customRefInUse({ key: key, path: '' }, exceptId);
  }
  // Storage writes require an active membership (private.exercise_image_can_write_role),
  // so intended_plan never counts here.
  function canUploadExerciseImages() {
    if (!cachedProfile) return false;
    var m = cachedProfile.membership;
    return m === 'enthusiast' || m === 'trainer' || m === 'master_trainer';
  }
  function pendingImageRows() {
    try {
      var raw = JSON.parse(localStorage.getItem(IMAGE_PENDING_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter(function (row) { return row && row.imageId && row.imageKey; }) : [];
    } catch (e) { return []; }
  }
  function writePendingImageRows(rows) {
    try { localStorage.setItem(IMAGE_PENDING_KEY, JSON.stringify(rows || [])); } catch (e) {}
  }
  function rememberPendingImage(row) {
    if (!row || !row.imageId || !row.imageKey) return;
    var rows = pendingImageRows().filter(function (item) { return item.imageKey !== row.imageKey; });
    rows.push({ imageId: row.imageId, imageKey: row.imageKey, imagePath: row.imagePath || '' });
    writePendingImageRows(rows);
  }
  function forgetPendingImage(imageKey) {
    writePendingImageRows(pendingImageRows().filter(function (row) { return row.imageKey !== imageKey; }));
  }
  function pendingImageCount() { return pendingImageRows().length; }
  function applyImagePath(imageKey, imagePath) {
    if (!imageKey || !imagePath) return;
    var changed = false;
    (data.workouts || []).forEach(function (w) {
      (w && w.items || []).forEach(function (it) {
        var m = M.cleanMedia(it.media);
        if (!m || m.kind !== 'custom') return;
        if (m.imageKey !== imageKey && m.imagePath !== imagePath) return;
        it.media = { kind: 'custom', imageKey: m.imageKey || imageKey, imagePath: imagePath };
        changed = true;
      });
    });
    if (draft && draft.imageKey === imageKey) draft.imagePath = imagePath;
    if (changed) persist();
  }
  function dropUnusedImage(ref) {
    ref = ref || {};
    var jobs = [];
    if (ref.key && !customRefInUse({ key: ref.key, path: '' }) && window.WBMedia) jobs.push(WBMedia.remove(ref.key));
    if (ref.path && !customRefInUse({ key: '', path: ref.path }) && window.WBAuth && WBAuth.deleteExerciseImage) {
      jobs.push(Promise.resolve().then(function () { return WBAuth.deleteExerciseImage(ref.path); }).catch(function () {}));
    }
    if (ref.key && !customRefInUse({ key: ref.key, path: ref.path || '' })) forgetPendingImage(ref.key);
    return Promise.all(jobs);
  }
  function abandonDraftImage(d) {
    if (!d) return;
    var key = d.imageKey || '';
    var path = d.imagePath || '';
    var flight = d.uploadFlight;
    function cleanup(uploaded) {
      dropUnusedImage({ key: key, path: uploaded || path || '' });
    }
    if (flight) flight.then(function (uploaded) { cleanup(uploaded); }, function () { cleanup(path); });
    else cleanup(path);
  }
  var uploadFlights = {};
  var imageStoreJobs = [];
  function trackImageStore(job) {
    imageStoreJobs.push(job);
    function done() {
      var i = imageStoreJobs.indexOf(job);
      if (i >= 0) imageStoreJobs.splice(i, 1);
    }
    job.then(done, done);
    return job;
  }
  function waitForImageStores() {
    if (!imageStoreJobs.length) return Promise.resolve();
    return Promise.all(imageStoreJobs.slice().map(function (job) {
      return Promise.resolve(job).catch(function () {});
    })).catch(function () {});
  }
  function uploadLocalImage(imageId, imageKey, blob) {
    if (!blob) return Promise.resolve('');
    if (imageKey && uploadFlights[imageKey]) return uploadFlights[imageKey];
    if (!canUploadExerciseImages() || !window.WBAuth || !WBAuth.uploadExerciseImage) {
      return Promise.resolve('');
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      rememberPendingImage({ imageId: imageId, imageKey: imageKey });
      return Promise.resolve('');
    }
    var job = Promise.resolve().then(function () {
      return WBAuth.uploadExerciseImage(imageId, blob);
    }).then(function (path) {
      forgetPendingImage(imageKey);
      applyImagePath(imageKey, path);
      if (path && !customRefInUse({ key: imageKey, path: path }) && !(draft && draft.imageKey === imageKey)) {
        dropUnusedImage({ key: imageKey, path: path });
      }
      return path || '';
    }, function () {
      rememberPendingImage({ imageId: imageId, imageKey: imageKey });
      return '';
    }).then(function (path) {
      if (imageKey) delete uploadFlights[imageKey];
      return path;
    });
    if (imageKey) uploadFlights[imageKey] = job;
    return job;
  }
  function flushPendingUploads(timeoutMs) {
    if (imageStoreJobs.length) {
      // A picked image may still be shrinking or writing to IndexedDB. Wait for
      // it before reading pending rows so a missing blob is never dropped.
      var stored = waitForImageStores().then(function () { return flushPendingUploads(timeoutMs); });
      if (!timeoutMs) return stored;
      return new Promise(function (resolve) {
        var finished = false;
        var waitTimer = setTimeout(function () { if (!finished) { finished = true; resolve(false); } }, timeoutMs);
        stored.then(function (ok) {
          if (finished) return;
          finished = true;
          clearTimeout(waitTimer);
          resolve(!!ok);
        }, function () {
          if (finished) return;
          finished = true;
          clearTimeout(waitTimer);
          resolve(false);
        });
      });
    }
    var rows = pendingImageRows();
    if (!rows.length) return Promise.resolve(true);
    if (!cachedProfile) {
      // The profile is not loaded yet, so it is unknown whether this account can upload.
      // Keep the pending rows and report unfinished so sign-out warns instead of wiping.
      return Promise.resolve(false);
    }
    if (!canUploadExerciseImages()) {
      rows.forEach(function (row) { forgetPendingImage(row.imageKey); });
      return Promise.resolve(true);
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
    var work = Promise.all(rows.map(function (row) {
      if (!window.WBMedia) return Promise.resolve(false);
      return WBMedia.get(row.imageKey).then(function (blob) {
        if (!blob) { forgetPendingImage(row.imageKey); return true; }
        return uploadLocalImage(row.imageId, row.imageKey, blob).then(function (path) { return !!path; });
      }).catch(function () { return false; });
    })).then(function (oks) {
      return oks.every(Boolean) && pendingImageCount() === 0;
    });
    if (!timeoutMs) return work;
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; resolve(false); } }, timeoutMs);
      work.then(function (ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(!!ok);
      }, function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(false);
      });
    });
  }
  function migrateOwnedExerciseImages() {
    if (!canUploadExerciseImages() || !window.WBMedia) return Promise.resolve();
    var jobs = [];
    var wroteKey = false;
    (data.workouts || []).forEach(function (w) {
      if (!w || w.sourceTrainerId || w.remoteOwnerId) return;
      (w.items || []).forEach(function (it) {
        var m = M.cleanMedia(it.media);
        if (!m || m.kind !== 'custom' || m.imagePath) return;
        var key = m.imageKey || M.uid('img');
        var imageId = M.isLocalImageKey(key) ? key : M.uid('img');
        if (m.imageKey !== key) {
          it.media = { kind: 'custom', imageKey: key };
          if (m.dataUrl) it.media.dataUrl = m.dataUrl;
          wroteKey = true;
        }
        jobs.push((function () {
          rememberPendingImage({ imageId: imageId, imageKey: key });
          if (m.dataUrl) {
            var blob = WBMedia.dataUrlToBlob ? WBMedia.dataUrlToBlob(m.dataUrl) : null;
            if (!blob) return Promise.resolve();
            return (WBMedia.shrink ? WBMedia.shrink(blob) : Promise.resolve(blob)).then(function (shrunk) {
              return WBMedia.put(key, shrunk).then(function () { return uploadLocalImage(imageId, key, shrunk); });
            });
          }
          return WBMedia.get(key).then(function (blob) {
            if (!blob) return;
            return uploadLocalImage(imageId, key, blob);
          });
        })().catch(function () {}));
      });
    });
    if (wroteKey) persist();
    return Promise.all(jobs).then(function () { return flushPendingUploads(); });
  }
  function filterSelect(id, label, value, options) {
    var h = '<label for="' + id + '">' + esc(label) + '</label><select id="' + id + '" aria-label="' + esc(label) + '"><option value="">Any</option>';
    (options || []).forEach(function (o) {
      h += '<option value="' + esc(o) + '"' + (o === value ? ' selected' : '') + '>' + esc(o) + '</option>';
    });
    return h + '</select>';
  }
  function libMeta(row) { return [row.body_part, row.equipment, row.target].filter(Boolean).join(' · '); }
  function libThumbPlaceholder() {
    return '<span class="lib-thumb" aria-hidden="true"><svg class="lib-thumb-ph" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"></rect><circle cx="9" cy="10" r="1.5" fill="currentColor"></circle><path d="M3 16l5-4 4 3 3-2 6 5" fill="none" stroke="currentColor" stroke-width="1.8"></path></svg></span>';
  }
  function libThumbHtml(row) {
    var url = M.exerciseStillUrl(row.id, gifBase());
    if (!url) return libThumbPlaceholder();
    return '<button type="button" class="lib-thumb" data-a="libzoom" data-src="' + esc(url) + '" data-name="' + esc(row.name || '') + '" aria-label="Enlarge ' + esc(row.name || 'exercise') + '"><img alt="" loading="lazy" src="' + esc(url) + '"></button>';
  }
  function libHitHtml(row, d) {
    var on = String(row.id) === String(d.libraryId) ? ' on' : '';
    var yours = row.savedName ? '<span class="mute lib-yours">Your name: ' + esc(row.savedName) + '</span>' : '';
    var savedAttr = row.savedName ? ' data-saved-name="' + esc(row.savedName) + '"' : '';
    return '<div class="lib-hit' + on + '" data-a="pick" data-id="' + esc(row.id) + '" data-name="' + esc(row.name) + '"' + savedAttr + '>' +
      libThumbHtml(row) +
      '<button type="button" class="lib-hit-main"><span class="name">' + esc(row.name) + '</span>' +
      yours +
      (libMeta(row) ? '<span class="mute">' + esc(libMeta(row)) + '</span>' : '') + '</button></div>';
  }
  function resultsHtml(d) {
    // A pick hides the list. It stays hidden through filter changes and re-renders
    // until the search text changes, or the search box is focused while it still
    // has text. Clicking outside or Escape hides it again.
    if (d.libCollapsed) return '';
    if (d.libStatus) return '<p class="' + (d.libError ? 'errs' : 'mute') + '">' + esc(d.libStatus) + '</p>';
    var q = String(d.libQuery || '').trim();
    var filtered = d.libBody || d.libEquip || d.libTarget;
    if (q.length < 2 && !filtered) return '<p class="mute">Type at least 2 letters, or choose a filter.</p>';
    var rows = (d.libBoosted || []).concat(d.libRows || []);
    if (!rows.length) return '<p class="mute">No exercises match that search.</p>';
    var h = rows.map(function (row) { return libHitHtml(row, d); }).join('');
    if (d.libMore && !d.libBusy) h += '<button type="button" data-a="libmore">More</button>';
    return h;
  }
  function rememberLibRows(rows) {
    (rows || []).forEach(function (row) {
      if (!row || row.id == null || String(row.id) === '') return;
      libCatalog[String(row.id)] = {
        id: row.id,
        name: row.name,
        body_part: row.body_part,
        equipment: row.equipment,
        target: row.target,
        description: row.description
      };
    });
  }
  // Saved custom names already point at a library id. Keep the catalog row so
  // the next keystroke can filter it without another lookup.
  function boostedFrom(aliases, rows, filters) {
    var byId = {};
    (rows || []).forEach(function (row) {
      if (!row || row.id == null) return;
      byId[String(row.id)] = row;
    });
    var out = [];
    (aliases || []).forEach(function (alias) {
      var row = byId[String(alias.libraryId)];
      if (!row || !M.libraryRowMatches(row, filters)) return;
      out.push({
        id: row.id,
        name: row.name,
        body_part: row.body_part,
        equipment: row.equipment,
        target: row.target,
        description: row.description,
        savedName: alias.name
      });
    });
    return out;
  }
  function libraryRowsFor(aliases, filters) {
    var missing = [], found = [];
    aliases.forEach(function (alias) {
      var row = libCatalog[String(alias.libraryId)];
      if (row) found.push(row);
      else missing.push(alias.libraryId);
    });
    function finish(extra) { return boostedFrom(aliases, found.concat(extra || []), filters); }
    if (!missing.length) return Promise.resolve(finish());
    var lookup = window.WBAuth && WBAuth.exercisesByIds;
    if (typeof lookup !== 'function') return Promise.resolve(finish());
    return Promise.resolve().then(function () { return lookup(missing); }).then(function (rows) {
      rememberLibRows(rows);
      return finish(rows);
    }).catch(function () { return finish(); });
  }
  function paintLib() {
    var box = document.getElementById('lib-results');
    if (!box || !draft) return;
    box.innerHTML = resultsHtml(draft);
    bindLibThumbs(box);
  }
  function libThumbFailed(img) {
    var thumb = img && img.closest && img.closest('.lib-thumb');
    if (!thumb || !thumb.parentNode || thumb.getAttribute('data-lib-ph')) return;
    thumb.setAttribute('data-lib-ph', '1');
    thumb.insertAdjacentHTML('afterend', libThumbPlaceholder());
    thumb.remove();
  }
  // A cached 404 often does not fire error again after a rebuild. Check images
  // that already failed, and keep one capture listener for loads that fail later.
  function bindLibThumbs(root) {
    if (!root || !root.querySelectorAll) return;
    Array.prototype.forEach.call(root.querySelectorAll('.lib-thumb img'), function (img) {
      if (img.complete && img.naturalWidth === 0) libThumbFailed(img);
    });
  }
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !t.closest || !t.closest('.lib-thumb')) return;
    libThumbFailed(t);
  }, true);
  function libQueryValue() {
    var input = document.getElementById('lib-q');
    if (input) return String(input.value || '');
    return String((draft && draft.libQuery) || '');
  }
  // Focusing the search box brings the same matches back. An empty box stays shut.
  function reopenLibResults() {
    if (!draft || draft.source !== 'library' || !draft.libCollapsed) return;
    if (!libQueryValue().trim()) return;
    draft.libCollapsed = false;
    paintLib();
  }
  function collapseLibResults() {
    if (!draft || draft.source !== 'library' || draft.libCollapsed) return;
    draft.libCollapsed = true;
    closeLibStill();
    paintLib();
  }
  function libSearchInside(e) {
    var t = e && e.target && e.target.closest ? e.target : null;
    if (!t) return false;
    return !!(t.closest('#lib-q') || t.closest('#lib-results') || t.closest('.lib-filters') || t.closest('#lib-still') || t.closest('.lib-search') || t.closest('.lib-picks') || t.closest('#lib-sheet'));
  }
  function closeLibStill() {
    var el = document.getElementById('lib-still');
    if (!el) return false;
    el.remove();
    document.body.classList.remove('lib-still-on');
    return true;
  }
  function openLibStill(src, name) {
    if (!src) return;
    closeLibStill();
    var layer = document.createElement('div');
    layer.id = 'lib-still';
    layer.className = 'lib-still';
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', name || 'Exercise still');
    layer.innerHTML = '<button type="button" class="lib-still-x" aria-label="Close">\u00d7</button><img alt="' + esc(name || '') + '" src="' + esc(src) + '">';
    layer.addEventListener('click', function (e) {
      if (e.target && e.target.tagName === 'IMG') return;
      e.preventDefault();
      e.stopPropagation();
      closeLibStill();
    });
    document.body.classList.add('lib-still-on');
    document.body.appendChild(layer);
    var closer = layer.querySelector('.lib-still-x');
    if (closer) closer.focus();
  }
  function scheduleLibSearch(append, immediate) {
    clearTimeout(scheduleLibSearch.t);
    var token = ++libToken;
    scheduleLibSearch.t = setTimeout(function () { runLibSearch(token, !!append); }, (append || immediate) ? 0 : 280);
  }
  // Leaving or returning to the library must drop a search that is waiting or in flight, then start a fresh one.
  function onLibrarySourceChange() {
    if (!draft) return;
    draft.libError = false;
    draft.libBusy = false;
    draft.libMore = false;
    draft.libBoosted = [];
    draft.libServerOffset = 0;
    if (draft.source !== 'library') {
      clearTimeout(scheduleLibSearch.t);
      libToken++;
      draft.libStatus = '';
      return;
    }
    var q = String(draft.libQuery || '').trim();
    var filtered = draft.libBody || draft.libEquip || draft.libTarget;
    if (q.length >= 2 || filtered) {
      draft.libRows = [];
      draft.libStatus = 'Searching\u2026';
    } else {
      draft.libRows = [];
      draft.libStatus = '';
    }
    scheduleLibSearch(false, true);
  }
  function runLibSearch(token, append) {
    var d = draft;
    if (token !== libToken || !d || d.source !== 'library') return;
    var q = String(d.libQuery || '').trim();
    var filters = { bodyPart: d.libBody || '', equipment: d.libEquip || '', target: d.libTarget || '' };
    if (q.length < 2 && !filters.bodyPart && !filters.equipment && !filters.target) {
      d.libRows = []; d.libBoosted = []; d.libServerOffset = 0; d.libMore = false; d.libStatus = ''; d.libError = false; d.libBusy = false; paintLib(); return;
    }
    var search = window.WBAuth && WBAuth.searchExercises;
    if (!search) { d.libStatus = 'The exercise library is not ready yet.'; d.libError = true; d.libBusy = false; paintLib(); return; }
    d.libBusy = true;
    if (!append) { d.libStatus = 'Searching\u2026'; d.libError = false; }
    paintLib();
    var offset = append ? (d.libServerOffset || 0) : 0;
    search(q, filters, 21, offset).then(function (rows) {
      if (token !== libToken || !draft || draft.source !== 'library') return;
      rows = Array.isArray(rows) ? rows : [];
      rememberLibRows(rows);
      var more = rows.length > 20;
      if (more) rows = rows.slice(0, 20);
      draft.libServerOffset = offset + rows.length;
      var aliases = append || q.length < 2 || !M.savedLibraryMatches ? [] : M.savedLibraryMatches(data.workouts || [], q);
      var boostReady = aliases.length ? libraryRowsFor(aliases, filters) : Promise.resolve(append ? (draft.libBoosted || []) : []);
      return boostReady.then(function (boosts) {
        if (token !== libToken || !draft || draft.source !== 'library') return;
        if (!append) draft.libBoosted = boosts || [];
        var skip = {};
        (draft.libBoosted || []).forEach(function (row) { if (row && row.id != null) skip[String(row.id)] = 1; });
        if (append) (draft.libRows || []).forEach(function (row) { if (row && row.id != null) skip[String(row.id)] = 1; });
        var page = rows.filter(function (row) { return row && row.id != null && !skip[String(row.id)]; });
        draft.libRows = append ? (draft.libRows || []).concat(page) : page;
        draft.libMore = more;
        draft.libStatus = ''; draft.libError = false; draft.libBusy = false;
        paintLib();
      });
    }).catch(function (err) {
      if (token !== libToken || !draft) return;
      draft.libStatus = (err && err.message) || 'Could not search the exercise library.';
      draft.libError = true; draft.libBusy = false;
      if (!append) { draft.libRows = []; draft.libBoosted = []; }
      paintLib();
    });
  }
  function ensureLibFilters() {
    if (libFiltersLoaded || !window.WBAuth || !WBAuth.exerciseFilters) return;
    libFiltersLoaded = true;
    WBAuth.exerciseFilters().then(function (f) {
      f = f || {};
      libFilters = {
        bodyParts: Array.isArray(f.bodyParts) ? f.bodyParts : [],
        equipment: Array.isArray(f.equipment) ? f.equipment : [],
        targets: Array.isArray(f.targets) ? f.targets : []
      };
      ['lib-body', 'lib-equip', 'lib-target'].forEach(function (id, i) {
        var el = document.getElementById(id);
        if (!el) return;
        var opts = [libFilters.bodyParts, libFilters.equipment, libFilters.targets][i];
        var cur = el.value;
        var html = '<option value="">Any</option>';
        opts.forEach(function (o) { html += '<option value="' + esc(o) + '"' + (o === cur ? ' selected' : '') + '>' + esc(o) + '</option>'; });
        el.innerHTML = html;
      });
    }).catch(function () { libFiltersLoaded = false; });
  }
  function editorMediaHtml(d) {
    if (d.source === 'library') {
      if (!d.libraryId) return '<div class="media"><span>Choose an exercise to see its demo.</span></div>';
      var url = M.exerciseGifUrl(d.libraryId, d.view, gifBase());
      var pic = url ? '<img class="ex-gif" alt="" data-gif="1" src="' + esc(url) + '">' : '<span>Demo will show here once it\u2019s connected.</span>';
      return '<div class="media has-pic">' + pic + seg('view', [['180', '180'], ['360', '360']], d.view === '360' ? '360' : '180') + '</div>';
    }
    var pic = '<span>Optional image</span>';
    var uploading = !!d.uploading;
    if (!d.clearImage && d.pendingUrl) {
      pic = '<span class="ex-img-wrap"><img class="ex-gif" alt="" src="' + esc(d.pendingUrl) + '">' +
        (uploading && window.WBSpinner ? '<span class="ex-img-spin">' + WBSpinner.html({ label: 'Uploading image' }) + '</span>' : '') +
        '</span>';
    } else if (!d.clearImage && d.dataUrl) {
      pic = '<img class="ex-gif" alt="" src="' + esc(d.dataUrl) + '">';
    } else if (!d.clearImage && d.imagePath) {
      pic = '<span class="media-note" data-exercise-path="' + esc(d.imagePath) + '"' + (d.imageKey ? ' data-local-img="' + esc(d.imageKey) + '"' : '') + '></span>';
    } else if (!d.clearImage && d.imageKey) {
      pic = '<span class="media-note" data-local-img="' + esc(d.imageKey) + '">No image on this device</span>';
    }
    var hasImage = !d.clearImage && (d.pendingUrl || d.imageKey || d.imagePath || d.dataUrl);
    var fileLabel = '<label class="file-btn' + (uploading ? ' is-off' : '') + '">' + (hasImage ? 'Replace image' : 'Add an image') +
      '<input id="ex-photo" type="file" accept="image/*"' + (uploading ? ' disabled' : '') + '></label>';
    var removeBtn = hasImage ? '<button type="button" data-a="clearphoto"' + (uploading ? ' disabled' : '') + '>Remove image</button>' : '';
    var photoControls = hasImage ? '<div class="wp18b-pair">' + fileLabel + removeBtn + '</div>' : fileLabel;
    return '<div class="media has-pic">' + pic + photoControls +
      '<span class="mute">' + (uploading ? 'Uploading image\u2026' : 'Saved privately to your account.') + '</span></div>';
  }
  // Notes follow the exercise being edited. A library pick always replaces them
  // with that exercise's description, including notes that were saved or typed.
  // No description clears Notes so the previous exercise's text does not linger.
  // Choosing Enter manually clears Notes that still belong to that library
  // exercise. Editing the name does not. Notes typed after Enter manually stay
  // while it remains that manual exercise.
  function notesBelongToLibrary(d) {
    return !!(d.notesFor && String(d.notesFor).indexOf('library:') === 0);
  }
  function clearManualNotes(d) {
    d.notes = '';
    d.notesFor = 'manual';
  }
  function applyLibraryDescription(d, row) {
    d.notes = row && typeof row.description === 'string' ? row.description : '';
    d.notesFor = 'library:' + String((row && row.id) || d.libraryId || '');
  }
  function libRowById(d, id) {
    var lists = [d.libBoosted, d.libRows], j, i;
    for (j = 0; j < lists.length; j++) {
      var rows = lists[j] || [];
      for (i = 0; i < rows.length; i++) if (rows[i] && String(rows[i].id) === String(id)) return rows[i];
    }
    return null;
  }
  function planMedia(d) {
    var saved = M.cleanMedia(d.savedMedia);
    var oldRef = customMediaRef(saved);
    if (d.source === 'library') {
      if (!d.libraryId) return { error: 'Choose an exercise from the library, or enter one manually instead.', media: null };
      var picked = M.cleanMedia({ kind: 'library', libraryId: d.libraryId, view: d.view });
      if (!picked) return { error: 'Choose an exercise from the library, or enter one manually instead.', media: null };
      return { media: picked, dropRef: oldRef };
    }
    if (d.clearImage) return { media: null, dropRef: oldRef };
    if (d.pendingBlob || (d.imageKey && (d.uploading || d.uploadFlight || d.imageKey !== oldRef.key))) {
      var key = d.imageKey || M.uid('img');
      d.imageKey = key;
      var next = { kind: 'custom', imageKey: key };
      if (d.imagePath) next.imagePath = d.imagePath;
      return { media: next, blob: d.pendingBlob, key: key, dropRef: (oldRef.key && oldRef.key !== key) || (oldRef.path && oldRef.path !== d.imagePath) ? oldRef : { key: '', path: '' } };
    }
    if (d.imagePath || d.imageKey || d.dataUrl) {
      var kept = M.cleanMedia({ kind: 'custom', imageKey: d.imageKey, imagePath: d.imagePath, dataUrl: d.dataUrl });
      if (kept) return { media: kept, dropRef: { key: '', path: '' } };
    }
    return { media: null, dropRef: oldRef };
  }
  // Manual name suggestions. Spellings already saved on this user's workouts.
  // Choosing one only fills the name. It does not read or write Notes.
  var nameSuggestActive = -1;
  function closeNameSuggest() {
    nameSuggestActive = -1;
    var box = document.getElementById('name-suggest');
    var input = app.querySelector('[data-b=name]');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    if (input) {
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    }
  }
  function markNameSuggest() {
    var box = document.getElementById('name-suggest');
    var input = app.querySelector('[data-b=name]');
    if (!box) return;
    var opts = box.querySelectorAll('[data-a=suggest-name]');
    if (nameSuggestActive >= opts.length) nameSuggestActive = opts.length - 1;
    Array.prototype.forEach.call(opts, function (el, i) {
      var on = i === nameSuggestActive;
      if (on) el.classList.add('on'); else el.classList.remove('on');
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (!input) return;
    if (nameSuggestActive >= 0 && opts[nameSuggestActive]) input.setAttribute('aria-activedescendant', opts[nameSuggestActive].id);
    else input.removeAttribute('aria-activedescendant');
  }
  function paintNameSuggest() {
    var box = document.getElementById('name-suggest');
    var input = app.querySelector('[data-b=name]');
    if (!box || !input || !draft || draft.source === 'library' || !window.WBNames) return;
    var names = WBNames.suggestNames(data.workouts || [], draft.name, { excludeExerciseId: draft.id, limit: 6 });
    nameSuggestActive = -1;
    if (!names.length) { closeNameSuggest(); return; }
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    box.innerHTML = names.map(function (name, i) {
      return '<button type="button" class="name-hit" role="option" id="name-suggest-opt-' + i + '" data-a="suggest-name" data-name="' + esc(name) + '" aria-selected="false"><span class="name">' + esc(name) + '</span></button>';
    }).join('');
  }
  function chooseSuggestedName(name) {
    if (!draft || draft.source === 'library' || !name) return;
    draft.name = name;
    var input = app.querySelector('[data-b=name]');
    if (input) {
      input.value = name;
      try { input.setSelectionRange(name.length, name.length); } catch (err) {}
      input.focus();
    }
    closeNameSuggest();
  }
  function nameSuggestTarget(e) {
    return e && e.target && e.target.closest ? e.target : null;
  }
  function nameSuggestInside(e) {
    var t = nameSuggestTarget(e);
    return !!(t && (t.closest('#name-suggest') || t.closest('[data-b=name]')));
  }
  // Stopwatch event names. Same list, keyboard, and screen-reader behavior as
  // manual exercise names. Choosing one only fills that event. Notes stay.
  var eventSuggestActive = -1;
  function eventSuggestInput(index) {
    return app.querySelector('[data-lename="' + index + '"]');
  }
  function closeEventSuggest() {
    eventSuggestActive = -1;
    var boxes = app.querySelectorAll('.event-suggest');
    Array.prototype.forEach.call(boxes, function (box) {
      box.hidden = true;
      box.innerHTML = '';
      var input = eventSuggestInput(box.getAttribute('data-for'));
      if (!input) return;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    });
  }
  function markEventSuggest(index) {
    var box = document.getElementById('event-suggest-' + index);
    var input = eventSuggestInput(index);
    if (!box) return;
    var opts = box.querySelectorAll('[data-a=suggest-event]');
    if (eventSuggestActive >= opts.length) eventSuggestActive = opts.length - 1;
    Array.prototype.forEach.call(opts, function (el, i) {
      var on = i === eventSuggestActive;
      if (on) el.classList.add('on'); else el.classList.remove('on');
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (!input) return;
    if (eventSuggestActive >= 0 && opts[eventSuggestActive]) input.setAttribute('aria-activedescendant', opts[eventSuggestActive].id);
    else input.removeAttribute('aria-activedescendant');
  }
  function paintEventSuggest(input) {
    if (!input || !draft || !window.WBNames || !WBNames.suggestEventNames) return;
    var index = input.getAttribute('data-lename');
    var box = document.getElementById('event-suggest-' + index);
    if (index == null || !box) return;
    var names = WBNames.suggestEventNames(data.workouts || [], input.value, { limit: 6 });
    closeEventSuggest();
    if (!names.length) return;
    eventSuggestActive = -1;
    box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    box.innerHTML = names.map(function (name, i) {
      return '<button type="button" class="name-hit" role="option" id="event-suggest-' + index + '-opt-' + i + '" data-a="suggest-event" data-lap="' + index + '" data-name="' + esc(name) + '" aria-selected="false"><span class="name">' + esc(name) + '</span></button>';
    }).join('');
  }
  function chooseSuggestedEvent(index, name) {
    if (!draft || !name) return;
    var row = ensureEventDraft(draft.cfg.stopwatch)[+index];
    if (row) row.name = name;
    var input = eventSuggestInput(index);
    if (input) {
      input.value = name;
      try { input.setSelectionRange(name.length, name.length); } catch (err) {}
      input.focus();
    }
    closeEventSuggest();
  }
  function eventSuggestInside(e) {
    var t = nameSuggestTarget(e);
    if (!t) return false;
    if (t.closest('.event-suggest')) return true;
    var input = t.closest('[data-lename]');
    if (!input) return false;
    var box = document.getElementById('event-suggest-' + input.getAttribute('data-lename'));
    return !!(box && !box.hidden);
  }
  document.addEventListener('click', function (e) {
    var box = document.getElementById('name-suggest');
    if (box && !box.hidden && !nameSuggestInside(e)) closeNameSuggest();
    if (!eventSuggestInside(e)) closeEventSuggest();
    if (!libSearchInside(e)) collapseLibResults();
  });
  document.addEventListener('focusin', function (e) {
    var box = document.getElementById('name-suggest');
    if (box && !box.hidden && !nameSuggestInside(e)) closeNameSuggest();
    if (!eventSuggestInside(e)) closeEventSuggest();
    if (e.target && e.target.id === 'lib-q') reopenLibResults();
  });
  document.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.id === 'lib-q') reopenLibResults();
  });
  document.addEventListener('keydown', function (e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (closeLibStill()) { e.preventDefault(); return; }
    if (document.getElementById('profile-sheet')) return;
    var nameBox = document.getElementById('name-suggest');
    if (nameBox && !nameBox.hidden) return;
    var evOpen = false;
    Array.prototype.forEach.call(document.querySelectorAll('.event-suggest'), function (box) {
      if (!box.hidden) evOpen = true;
    });
    if (evOpen) return;
    if (!draft || draft.source !== 'library' || draft.libCollapsed) return;
    collapseLibResults();
    e.preventDefault();
  });
  function magSvg() {
    return '<svg class="lib-mag" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.25" fill="none" stroke="currentColor" stroke-width="2"></circle><path d="M16.2 16.2 L20.5 20.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>';
  }
  function filterSvg() {
    return '<svg class="lib-filter-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 6h16l-6 7.2V19l-4-2v-3.8L4 6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"></path></svg>';
  }
  function filterChip(kind, value) {
    return '<span class="lib-chip">' + esc(value) + '<button type="button" class="lib-x" data-a="clearfilter" data-k="' + kind + '" aria-label="Clear ' + esc(value) + '">×</button></span>';
  }
  function libraryBar(d) {
    var open = !!d.libSheet;
    var picks = [];
    if (d.libEquip) picks.push(filterChip('equip', d.libEquip));
    if (d.libTarget) picks.push(filterChip('target', d.libTarget));
    var chips = '';
    if (picks.length === 1) chips = '<div class="lib-picks"><div class="bundle">' + picks[0] + '</div></div>';
    else if (picks.length > 1) chips = '<div class="lib-picks"><div class="bundle">' + picks[0] + '</div><div class="bundle-rest"><div class="bundle">' + picks[1] + '</div></div></div>';
    return '<div class="lib-search">' +
      '<div class="lib-search-box">' + magSvg() +
        '<input id="lib-q" aria-label="Search exercises" placeholder="exercise" autocomplete="off" value="' + esc(d.libQuery || '') + '">' +
      '</div>' +
      '<button type="button" class="lib-filter-btn' + (open ? ' is-open' : '') + '" data-a="libfilter" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="lib-sheet">' +
        filterSvg() + 'Filter<span class="lib-chev" aria-hidden="true"></span></button></div>' +
      chips +
      '<div id="lib-results">' + resultsHtml(d) + '</div>' +
      '<div class="pv-sheet" id="lib-sheet"' + (open ? '' : ' hidden') + '>' +
        '<div class="pv-sheet-card lib-filters" role="dialog" aria-modal="true" aria-label="Filters">' +
          filterSelect('lib-equip', 'Equipment used', d.libEquip, libFilters.equipment) +
          filterSelect('lib-target', 'Target muscle', d.libTarget, libFilters.targets) +
          '<button type="button" class="pri" data-a="libdone">Done</button>' +
        '</div></div>';
  }
  function renderEditor(w, exId) {
    closeLibStill();
    var isNew = exId === 'new', ex = isNew ? null : w.items.filter(function (x) { return x.id === exId; })[0];
    if (!isNew && !ex) return go('#/w/' + w.id + '/edit');
    if (!isNew && ex.mode === 'stopwatch') return go('#/w/' + w.id + '/edit');
    if (!draft) {
      draft = makeDraft(ex || M.newExercise());
      if (isNew) draft.source = 'library';
    }
    var d = draft, c = d.cfg[d.mode];
    var ssBlock = d.groupId ? M.blocks(M.withoutStopwatch(w)).filter(function (b) { return b.groupId === d.groupId; })[0] : null;
    var ssNonFinal = !!(ssBlock && ssBlock.items[ssBlock.items.length - 1].id !== d.id);
    titleEl.textContent = isNew ? 'New exercise' : 'Edit exercise'; backBtn.hidden = false;
    var modeChoices = [['reps', 'Reps'], ['intervals', 'Intervals'], ['timer', 'Timer'], ['cardio', 'Cardio']];
    var h = '<div class="ex-form">' +
      (ssBlock && d.mode !== 'cardio' ? '<div class="warn" role="status">Only the final rest period will function in each set of a superset</div>' : '') +
      seg('source', [['custom', 'Enter manually'], ['library', 'Exercise library']], d.source || 'custom', 'sq') +
      (d.source === 'library' ? libraryBar(d) : '') +
      '<label>Exercise name</label><input data-b="name" value="' + esc(d.name) + '" placeholder="e.g. Goblet squat" autocomplete="off"' +
      (d.source === 'library' ? '' : ' role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="name-suggest"') + '>' +
      (d.source === 'library' ? '' : '<div id="name-suggest" class="name-suggest" role="listbox" aria-label="Saved exercise names" hidden></div>') +
      (d.source === 'library' && d.libraryId ? '<p class="mute">Library demo is attached.</p>' : '') +
      '<label>Mode</label>' + seg('mode', modeChoices, d.mode, 'sq');
    function col(label, control) {
      return '<div class="ex-col"><label>' + label + '</label>' + control + '</div>';
    }
    function bundleLine(parts) {
      if (!parts.length) return '';
      if (parts.length === 1) return '<div class="bundle-line"><div class="bundle">' + parts[0] + '</div></div>';
      var rest = '';
      for (var i = 1; i < parts.length; i++) rest += '<div class="bundle">' + parts[i] + '</div>';
      return '<div class="bundle-line"><div class="bundle">' + parts[0] + '</div><div class="bundle-rest">' + rest + '</div></div>';
    }
    function rangePair() {
      return '<div class="pair">' + numIn('cfg.min', c.min, 'min', null, true) + '<span class="pair-dash">–</span>' + numIn('cfg.max', c.max, 'max', null, true) + '</div>';
    }
    function repsCluster(optional) {
      var o = [['number', 'Number'], ['range', 'Range']];
      if (optional) o.push(['static', 'Static hold']);
      var bits = col(optional ? 'Reps type (optional)' : 'Reps type', seg('repsType', o, c.repsType, 'sq seg-fit'));
      if (c.repsType === 'number') bits += col('Reps', numIn('cfg.count', c.count, 'e.g. 10', null, true));
      if (c.repsType === 'range') bits += col('Rep range', rangePair());
      return '<div class="h16">' + bits + '</div>';
    }
    function weightCluster() {
      var bits = '';
      if (d.unit !== 'bodyweight') bits += col('Weight', numIn('wval', d.wval, 'Weight in ' + d.unit + ' (optional)', 'any'));
      bits += col('Weight type', seg('unit', [['lb', 'lb'], ['kg', 'kg'], ['bodyweight', 'Bodyweight']], d.unit, 'sq seg-fit'));
      return '<div class="h16">' + bits + '</div>';
    }
    function countCol(label, hint) {
      return col(label, numIn('sets', d.sets, hint, null, true));
    }
    if (d.mode === 'reps') {
      h += bundleLine([countCol('Sets', 'e.g. 3'), repsCluster(false)]);
      h += bundleLine([weightCluster()]);
      h += '<label>Rest / set (optional)</label>' + timeIn('cfg', c, 'rm', 'rs', ssNonFinal) + (ssNonFinal ? '<p class="mute">Disabled — not final in a superset</p>' : '');
    } else if (d.mode === 'intervals') {
      h += bundleLine([
        countCol('# of intervals', 'e.g. 8'),
        col('Interval time', timeIn('cfg', c, 'wm', 'ws', false, true))
      ]);
      h += bundleLine([weightCluster()]);
      h += bundleLine([repsCluster(true)]);
    } else if (d.mode === 'timer') {
      h += bundleLine([
        countCol('Sets', 'e.g. 3'),
        col('Work', timeIn('cfg', c, 'wm', 'ws', false, true, false)),
        col('Rest', timeIn('cfg', c, 'rm', 'rs', ssNonFinal, true, false) + (ssNonFinal ? '<p class="mute">Disabled — not final in a superset</p>' : ''))
      ]);
      h += bundleLine([weightCluster()]);
      h += bundleLine([repsCluster(true)]);
    } else if (d.mode === 'cardio') {
      h += '<label>Time</label>' + timeIn('cfg', c, 'tm', 'ts', false, true, 'mm:ss · max 99:59');
      h += bundleLine([
        col('Pace (optional)', '<div class="h8">' + deciIn('cfg.pace', c.pace, 'Pace') + seg('paceUnit', [['mph', 'mph'], ['kph', 'kph']], c.paceUnit, 'sq seg-fit') + '</div>'),
        col('RPE (optional · 1–10)', '<input class="rpe" type="text" inputmode="numeric" data-clear="1" data-b="cfg.rpe" value="' + esc(c.rpe) + '" aria-label="RPE" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">')
      ]);
      h += bundleLine([
        col('Level (optional)', '<div class="h8">' + deciIn('cfg.level', c.level, 'Level') + seg('levelKind', [['level', 'Level'], ['incline', 'Incline'], ['resistance', 'Resistance']], c.levelKind, 'sq seg-fit') + '</div>')
      ]);
      h += '<p class="mute">Leave Pace, Level or RPE empty if this machine or workout doesn’t use it. You can change all of them live during the workout.</p>';
    }
    h += '<label>Notes</label><textarea data-b="notes" placeholder="Cues, tempo, equipment…">' + esc(d.notes) + '</textarea>' +
      editorMediaHtml(d) + '<div id="errs"></div>' +
      '<div class="actions" style="margin-top:16px"><button class="pri grow" data-a="save"' + (d.preparing ? ' disabled' : '') + '>Save exercise</button><button data-a="cancel">Cancel</button></div></div>';
    app.innerHTML = copyNote(w) + h;
    syncFieldPage();
    bindLibThumbs(app);
    if (window.WBMedia) WBMedia.bind(app);
    if (d.source === 'library') ensureLibFilters();
    app.onchange = null;
    app.oninput = app.onchange = function (e) {
      var t = e.target;
      if (t.id === 'ex-photo') {
        if (e.type !== 'change') return;
        var file = t.files && t.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type || '')) { toast('Choose an image'); return; }
        if (d.uploading) return;
        var prevShown = {
          imageKey: d.imageKey || '', imagePath: d.imagePath || '', dataUrl: d.dataUrl || '',
          pendingBlob: d.pendingBlob || null, clearImage: !!d.clearImage
        };
        var pickKey = '';
        releasePendingImage();
        d.uploading = true;
        d.preparing = true;
        d.clearImage = false;
        d.imagePath = '';
        d.dataUrl = '';
        d.imageKey = M.uid('img');
        pickKey = d.imageKey;
        // Save waits only for shrink + storing on this device (a split second), never for the cloud upload.
        var prepJob = Promise.resolve().then(function () {
          return window.WBMedia && WBMedia.shrink ? WBMedia.shrink(file) : file;
        }).then(function (blob) {
          if (draft !== d && !customRefInUse({ key: pickKey, path: '' })) return null;
          d.pendingBlob = blob;
          if (draft === d) d.pendingUrl = URL.createObjectURL(blob);
          return (window.WBMedia ? WBMedia.put(pickKey, blob) : Promise.resolve()).then(function () { return blob; });
        });
        var storedJob = prepJob.then(function (blob) {
          d.preparing = false;
          if (!blob) return '';
          rememberPendingImage({ imageId: pickKey, imageKey: pickKey });
          // An earlier unsaved pick that this one replaces is no longer wanted once this one is stored.
          var savedRef = customMediaRef(d.savedMedia);
          if (prevShown.imageKey && prevShown.imageKey !== pickKey && prevShown.imageKey !== savedRef.key &&
              !customRefInUse({ key: prevShown.imageKey, path: '' })) {
            dropUnusedImage({ key: prevShown.imageKey, path: prevShown.imagePath || '' });
          }
          if (draft === d) renderEditor(w, exId);
          return blob;
        }, function () {
          // shrink or storing on this device failed, so this pick is not a real image.
          d.preparing = false;
          if (draft === d && d.imageKey === pickKey) {
            // Put back what the editor showed before this pick (the saved image or an earlier pick).
            d.imageKey = prevShown.imageKey;
            d.imagePath = prevShown.imagePath;
            d.dataUrl = prevShown.dataUrl;
            d.pendingBlob = prevShown.pendingBlob;
            d.clearImage = prevShown.clearImage;
            d.uploading = false;
            d.uploadFlight = null;
            toast('Could not prepare that image');
            renderEditor(w, exId);
          } else {
            if (window.WBMedia) Promise.resolve(WBMedia.remove(pickKey)).catch(function () {});
            // Left without saving: an earlier unsaved pick that this one replaced is not wanted either.
            var savedBefore = customMediaRef(d.savedMedia);
            if (prevShown.imageKey && prevShown.imageKey !== savedBefore.key && !customRefInUse({ key: prevShown.imageKey, path: '' })) {
              dropUnusedImage({ key: prevShown.imageKey, path: prevShown.imagePath || '' });
            }
          }
          return '';
        });
        // Save writes the exercise right away, so the upload keeps going
        // after Save as long as the saved exercise still uses this image.
        d.uploadFlight = trackImageStore(storedJob.then(function (blob) {
          if (!blob) return '';
          return uploadLocalImage(pickKey, pickKey, blob);
        }).then(function (path) {
          if (path) d.imagePath = path;
          if (draft !== d) return path || '';
          d.uploading = false;
          d.uploadFlight = null;
          renderEditor(w, exId);
          return path || '';
        }, function () {
          // The image is already stored on this device. Keep it and its pending retry row.
          rememberPendingImage({ imageId: pickKey, imageKey: pickKey });
          if (draft !== d) return '';
          d.uploading = false;
          d.uploadFlight = null;
          renderEditor(w, exId);
          return '';
        }));
        renderEditor(w, exId);
        return;
      }
      if (t.id === 'lib-q' || t.id === 'lib-body' || t.id === 'lib-equip' || t.id === 'lib-target') {
        var nextQuery = (document.getElementById('lib-q') || {}).value || '';
        if (t.id === 'lib-q' && nextQuery !== (d.libQuery || '')) d.libCollapsed = false;
        d.libQuery = nextQuery;
        d.libBody = (document.getElementById('lib-body') || {}).value || '';
        d.libEquip = (document.getElementById('lib-equip') || {}).value || '';
        d.libTarget = (document.getElementById('lib-target') || {}).value || '';
        scheduleLibSearch(false);
        return;
      }
      if (t.dataset && t.dataset.lev != null) {
        var row = ensureEventDraft(d.cfg.stopwatch)[+t.dataset.lev];
        if (row) row.on = !!t.checked;
        closeEventSuggest();
        var evBox = document.getElementById('lap-events');
        if (evBox) evBox.innerHTML = lapEventsHtml(d.cfg.stopwatch);
        return;
      }
      if (t.dataset && t.dataset.lename != null) {
        var named = ensureEventDraft(d.cfg.stopwatch)[+t.dataset.lename];
        if (named) named.name = t.value;
        if (e.type === 'input') paintEventSuggest(t);
        return;
      }
      var b = t.dataset.b; if (!b) return;
      var v = t.type === 'checkbox' ? t.checked : t.value;
      if (b.indexOf('cfg.') === 0) d.cfg[d.mode][b.slice(4)] = v; else d[b] = v;
      if (t.hasAttribute('data-req') && reqOk(t)) { t.classList.remove('is-empty'); t.removeAttribute('aria-invalid'); }
      if (b === 'name') {
        if (e.type === 'input' && d.source !== 'library') paintNameSuggest();
        return;
      }
      if (b === 'cfg.lapCount') {
        var box = document.getElementById('lap-events');
        // Skip a no-op refresh (the field's change event on blur) so it doesn't
        // replace a checkbox the user is clicking in the lap list.
        var next = lapEventsHtml(d.cfg.stopwatch);
        if (box && box.innerHTML !== next) {
          closeEventSuggest();
          box.innerHTML = next;
        }
        return;
      }
      if (b === 'cfg.lapsEnabled') renderEditor(w, exId);
    };
    app.onclick = function (e) {
      if (e.target && e.target.id === 'lib-q') reopenLibResults();
      if (e.target && e.target.id === 'lib-sheet') { d.libSheet = false; return renderEditor(w, exId); }
      var s = e.target.closest('[data-seg]');
      if (s) {
        var k = s.dataset.seg;
        if (k === 'source') {
          if (d.source !== s.dataset.v) {
            if (s.dataset.v !== 'library' && notesBelongToLibrary(d)) clearManualNotes(d);
            d.source = s.dataset.v;
            onLibrarySourceChange();
          }
          return renderEditor(w, exId);
        }
        if (k === 'repsType') { var cc = d.cfg[d.mode]; cc.repsType = d.mode !== 'reps' && cc.repsType === s.dataset.v ? null : s.dataset.v; }
        else if (k === 'paceUnit' || k === 'levelKind') d.cfg.cardio[k] = s.dataset.v;
        else d[k] = s.dataset.v;
        return renderEditor(w, exId);
      }
      var b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'suggest-name') { chooseSuggestedName(b.getAttribute('data-name') || ''); return; }
      if (b.dataset.a === 'suggest-event') { chooseSuggestedEvent(b.getAttribute('data-lap'), b.getAttribute('data-name') || ''); return; }
      if (b.dataset.a === 'libfilter') { d.libSheet = !d.libSheet; return renderEditor(w, exId); }
      if (b.dataset.a === 'libdone') { d.libSheet = false; return renderEditor(w, exId); }
      if (b.dataset.a === 'clearfilter') {
        if (b.dataset.k === 'equip') d.libEquip = '';
        else if (b.dataset.k === 'target') d.libTarget = '';
        scheduleLibSearch(false);
        return renderEditor(w, exId);
      }
      if (b.dataset.a === 'cancel') {
        abandonDraftImage(d);
        releasePendingImage();
        return go('#/w/' + w.id + '/edit');
      }
      if (b.dataset.a === 'libzoom') {
        openLibStill(b.getAttribute('data-src') || '', b.getAttribute('data-name') || '');
        return;
      }
      if (b.dataset.a === 'pick') {
        var hit = b.closest('.lib-hit') || b;
        d.libraryId = hit.dataset.id || '';
        var savedName = hit.getAttribute('data-saved-name');
        d.name = savedName ? savedName : (hit.dataset.name || d.name);
        d.source = 'library';
        if (d.view !== '360') d.view = '180';
        applyLibraryDescription(d, libRowById(d, d.libraryId));
        closeLibStill();
        d.libCollapsed = true;
        return renderEditor(w, exId);
      }
      if (b.dataset.a === 'libmore') { scheduleLibSearch(true); return; }
      if (b.dataset.a === 'clearphoto') {
        if (d.uploading) return;
        releasePendingImage();
        var savedNow = customMediaRef(d.savedMedia);
        if (d.imageKey && d.imageKey !== savedNow.key && !customRefInUse({ key: d.imageKey, path: '' })) {
          // An unsaved pick (already uploaded or waiting to retry) is no longer wanted.
          abandonDraftImage(d);
          d.imageKey = '';
        }
        d.pendingBlob = null; d.clearImage = true; d.imagePath = ''; d.dataUrl = '';
        return renderEditor(w, exId);
      }
      if (b.dataset.a === 'save') {
        if (d.saving || d.preparing) return;
        var timeKeys = d.mode === 'timer' ? [['wm', 'ws'], ['rm', 'rs']] : d.mode === 'intervals' ? [['wm', 'ws']] : d.mode === 'reps' ? [['rm', 'rs']] : d.mode === 'cardio' ? [['tm', 'ts']] : [];
        fillOpenTime(d.cfg[d.mode], timeKeys);
        syncTimeInputs(d.cfg[d.mode], timeKeys);
        var plan = planMedia(d);
        d.media = plan.media;
        var emptyReq = false;
        Array.prototype.forEach.call(app.querySelectorAll('input[data-req]'), function (field) {
          if (reqOk(field)) { field.classList.remove('is-empty'); field.removeAttribute('aria-invalid'); return; }
          field.classList.add('is-empty');
          field.setAttribute('aria-invalid', 'true');
          if (String(field.value == null ? '' : field.value).trim() === '') emptyReq = true;
        });
        var res = buildFromDraft(d);
        if (plan.error) res.errors.unshift(plan.error);
        var msgs = res.errors.filter(function (msg) { return !(emptyReq && emptyExplains(msg, d)); });
        if (emptyReq) msgs.unshift(EMPTY_FIELDS);
        if (msgs.length) {
          document.getElementById('errs').innerHTML = '<div class="errs">' + msgs.map(esc).join('<br>') + '</div>';
          var badField = app.querySelector('input.is-empty');
          (badField || document.getElementById('errs')).scrollIntoView({ block: 'center' });
          return;
        }
        d.saving = true;
        // Save right away with the local image. The upload keeps running in the
        // background and applyImagePath fills in imagePath when it finishes.
        releasePendingImage();
        M.upsertExercise(w, res.ex);
        persist();
        var savedMedia = res.ex && res.ex.media;
        if (savedMedia && savedMedia.kind === 'custom' && savedMedia.imageKey && !savedMedia.imagePath) {
          rememberPendingImage({ imageId: savedMedia.imageKey, imageKey: savedMedia.imageKey });
          if (!d.uploadFlight && !uploadFlights[savedMedia.imageKey]) {
            // An earlier upload failed or never started: retry without blocking Save.
            var retryBlob = plan.blob ? Promise.resolve(plan.blob) : (window.WBMedia ? WBMedia.get(savedMedia.imageKey) : Promise.resolve(null));
            retryBlob.then(function (blob) {
              if (blob) return uploadLocalImage(savedMedia.imageKey, savedMedia.imageKey, blob);
            }).catch(function () {});
          }
        }
        // Replaced image cleanup never blocks leaving the editor. Save only runs once the new
        // image is stored on this device, so a replaced image can be dropped now.
        if (plan.dropRef && (plan.dropRef.key || plan.dropRef.path)) dropUnusedImage(plan.dropRef);
        draft = null;
        toast('Saved');
        go('#/w/' + w.id + '/edit');
      }
    };
    app.onmousedown = function (e) {
      var hit = e.target && e.target.closest && e.target.closest('[data-a=suggest-name], [data-a=suggest-event]');
      if (!hit) return;
      e.preventDefault();
    };
    app.onkeydown = function (e) {
      if (e.isComposing || e.keyCode === 229) return;
      var t = e.target;
      if (t && t.getAttribute('data-lename') != null) {
        var index = t.getAttribute('data-lename');
        var evBox = document.getElementById('event-suggest-' + index);
        var evOpen = evBox && !evBox.hidden;
        if (e.key === 'Escape') {
          if (evOpen) { closeEventSuggest(); e.preventDefault(); }
          return;
        }
        if (!evOpen) return;
        var evOpts = evBox.querySelectorAll('[data-a=suggest-event]');
        if (!evOpts.length) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (eventSuggestActive < 0) eventSuggestActive = e.key === 'ArrowDown' ? 0 : evOpts.length - 1;
          else if (e.key === 'ArrowDown') eventSuggestActive = Math.min(evOpts.length - 1, eventSuggestActive + 1);
          else eventSuggestActive = Math.max(0, eventSuggestActive - 1);
          markEventSuggest(index);
          return;
        }
        if (e.key === 'Enter' && eventSuggestActive >= 0 && evOpts[eventSuggestActive]) {
          e.preventDefault();
          chooseSuggestedEvent(index, evOpts[eventSuggestActive].getAttribute('data-name') || '');
        }
        return;
      }
      if (!t || t.getAttribute('data-b') !== 'name' || !draft || draft.source === 'library') return;
      var box = document.getElementById('name-suggest');
      var open = box && !box.hidden;
      if (e.key === 'Escape') {
        if (open) { closeNameSuggest(); e.preventDefault(); }
        return;
      }
      if (!open) return;
      var opts = box.querySelectorAll('[data-a=suggest-name]');
      if (!opts.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (nameSuggestActive < 0) nameSuggestActive = e.key === 'ArrowDown' ? 0 : opts.length - 1;
        else if (e.key === 'ArrowDown') nameSuggestActive = Math.min(opts.length - 1, nameSuggestActive + 1);
        else nameSuggestActive = Math.max(0, nameSuggestActive - 1);
        markNameSuggest();
        return;
      }
      if (e.key === 'Enter' && nameSuggestActive >= 0 && opts[nameSuggestActive]) {
        e.preventDefault();
        chooseSuggestedName(opts[nameSuggestActive].getAttribute('data-name') || '');
      }
    };
  }
  function emptyExplains(msg, d) {
    var c = d.cfg[d.mode];
    function blank(v) { return String(v == null ? '' : v).trim() === ''; }
    if (blank(d.sets) && (/^Sets must be/.test(msg) || /^Attempts must be/.test(msg))) return true;
    if (c.repsType === 'number' && blank(c.count) && /^Reps must be/.test(msg)) return true;
    if (c.repsType === 'range' && (blank(c.min) || blank(c.max)) && /^Range min and max/.test(msg)) return true;
    if (d.mode === 'intervals' && (blank(c.wm) || blank(c.ws)) && /^Interval time must/.test(msg)) return true;
    if (d.mode === 'timer' && (blank(c.wm) || blank(c.ws)) && /^Work time must/.test(msg)) return true;
    if (d.mode === 'timer' && (blank(c.rm) || blank(c.rs)) && /^Rest time cannot/.test(msg)) return true;
    if (d.mode === 'stopwatch' && c.lapsEnabled && blank(c.lapCount) && /^Lap quantity/.test(msg)) return true;
    if (d.mode === 'cardio' && (blank(c.tm) || blank(c.ts)) && /^Time must/.test(msg)) return true;
    return false;
  }
  function fillOpenTime(c, keys) {
    (keys || []).forEach(function (pair) {
      var m = String(c[pair[0]] == null ? '' : c[pair[0]]).trim();
      var s = String(c[pair[1]] == null ? '' : c[pair[1]]).trim();
      if (m && !s) c[pair[1]] = '0';
      else if (s && !m) c[pair[0]] = '0';
    });
  }
  function syncTimeInputs(c, keys) {
    (keys || []).forEach(function (pair) {
      pair.forEach(function (key) {
        var el = app.querySelector('[data-b="cfg.' + key + '"]');
        if (el) el.value = c[key] == null ? '' : c[key];
      });
    });
  }
  function timeTooBig(min, sec) {
    var m = String(min == null ? '' : min).trim();
    var s = String(sec == null ? '' : sec).trim();
    if (!m || !s) return false;
    if (!/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(s)) return true;
    return Math.floor((Number(m) * 60 + Number(s)) / 60) > 99;
  }
  function buildFromDraft(d) {
    var errs = [], c = d.cfg[d.mode], raw = [d.sets, d.wval];
    var timeKeys = d.mode === 'timer' ? [['wm', 'ws'], ['rm', 'rs']] : d.mode === 'intervals' ? [['wm', 'ws']] : d.mode === 'reps' ? [['rm', 'rs']] : d.mode === 'cardio' ? [['tm', 'ts']] : [];
    fillOpenTime(c, timeKeys);
    var intOf = function (v) { var n = M.num(v); return n === null ? NaN : n; };
    var ex = { id: d.id, name: d.name, sets: d.mode === 'cardio' ? 1 : intOf(d.sets), weight: d.mode === 'cardio' ? { unit: 'bodyweight', value: null } : { unit: d.unit, value: d.unit === 'bodyweight' ? null : M.num(d.wval) },
      mode: d.mode, notes: d.notes, groupId: d.groupId, media: d.media, modeConfig: {} };
    if (d.mode === 'reps') { ex.modeConfig = { repsType: c.repsType, count: intOf(c.count), min: intOf(c.min), max: intOf(c.max), restSec: M.toSec(c.rm, c.rs) }; raw.push(c.rm, c.rs); if (c.repsType === 'number') raw.push(c.count); if (c.repsType === 'range') raw.push(c.min, c.max); }
    if (d.mode === 'intervals') { ex.modeConfig = { workSec: M.toSec(c.wm, c.ws) }; raw.push(c.wm, c.ws); }
    if (d.mode === 'timer') { ex.modeConfig = { workSec: M.toSec(c.wm, c.ws), restSec: M.toSec(c.rm, c.rs) }; raw.push(c.wm, c.ws, c.rm, c.rs); }
    if (d.mode === 'intervals' || d.mode === 'timer') { Object.assign(ex.modeConfig, { repsType: c.repsType, count: intOf(c.count), min: intOf(c.min), max: intOf(c.max) }); if (c.repsType === 'number') raw.push(c.count); if (c.repsType === 'range') raw.push(c.min, c.max); }
    if (d.mode === 'cardio') {
      var pace = window.WBCardio ? WBCardio.tenth(c.pace) : { ok: true, value: null };
      var level = window.WBCardio ? WBCardio.tenth(c.level) : { ok: true, value: null };
      var rpe = window.WBCardio ? WBCardio.rpeValue(c.rpe) : { ok: true, value: null };
      ex.modeConfig = { timeSec: M.toSec(c.tm, c.ts), paceUnit: c.paceUnit === 'kph' ? 'kph' : 'mph', levelKind: c.levelKind === 'level' || c.levelKind === 'resistance' ? c.levelKind : 'incline', pace: pace.ok ? pace.value : null, level: level.ok ? level.value : null, rpe: rpe.ok ? rpe.value : null };
      if (!pace.ok) errs.push('Pace must be a number from 0 to 99.9, in tenths.');
      if (!level.ok) errs.push('Level must be a number from 0 to 99.9, in tenths.');
      if (!rpe.ok) errs.push('RPE must be a whole number from 1 to 10.');
    }
    if (d.mode === 'stopwatch') {
      ex.modeConfig = { lapsEnabled: !!c.lapsEnabled };
      if (c.lapsEnabled) {
        ex.modeConfig.lapCount = intOf(c.lapCount);
        raw.push(c.lapCount);
        var evs = [];
        (c.eventDraft || []).forEach(function (row, i) {
          if (row && row.on && i < ex.modeConfig.lapCount) evs.push({ lap: i + 1, name: String(row.name || '').trim() });
        });
        if (evs.length) ex.modeConfig.events = evs;
      }
    }
    if (d.mode !== 'cardio' && d.unit !== 'bodyweight') {
      var wv = String(d.wval == null ? '' : d.wval).trim();
      var dot = wv.indexOf('.');
      var weightDigits = dot < 0 ? 0 : wv.length - dot - 1;
      var weightNum = wv === '' || wv === '.' ? NaN : Number(wv);
      if (wv && wv.charAt(0) !== '-' && (wv === '.' || !/^\d*\.?\d*$/.test(wv) || weightDigits > 1 || !isFinite(weightNum) || weightNum > 999.9 || Math.abs(weightNum * 10 - Math.round(weightNum * 10)) > 1e-6)) errs.push('Weight must be a whole number or one decimal from 0 to 999.9.');
    }
    if (raw.some(function (v) { var n = M.num(v); return n !== null && n < 0; })) errs.push('Numbers cannot be negative.');
    if (d.mode === 'cardio') {
      if (timeTooBig(c.tm, c.ts)) errs.push('Time cannot be more than 99:59.');
    } else if (d.mode !== 'stopwatch') {
      [['wm', 'ws'], ['rm', 'rs']].forEach(function (pair) {
        if (c[pair[0]] == null && c[pair[1]] == null) return;
        if (timeTooBig(c[pair[0]], c[pair[1]])) errs.push('Time cannot be more than 99:59.');
      });
    }
    errs = errs.concat(M.validateExercise(ex).filter(function (m) { return errs.indexOf(m) < 0; }));
    return { ex: ex, errors: errs };
  }
  window.WB_buildFromDraft = buildFromDraft; window.WB_makeDraft = makeDraft; // exposed for testing
  captureInvite();
  archiveCurrent();
  function readUserDrops() {
    var merged = {};
    if (!window.WBLibrary) return merged;
    [libraryUserId, libraryOwner(), '_pending'].forEach(function (key) {
      if (!key) return;
      var row = userMap(WBLibrary.DROP_KEY, key);
      Object.keys(row).forEach(function (id) {
        if (!WBLibrary.isUserDrop(row[id])) return;
        if (!WBLibrary.isUserDrop(merged[id]) || WBLibrary.dropTime(row[id]) > WBLibrary.dropTime(merged[id])) merged[id] = row[id];
      });
    });
    return merged;
  }
  function listStamp(list) {
    return (list || []).map(function (w) {
      if (!w) return '';
      var n = 0;
      try { n = JSON.stringify(w.items || []).length; } catch (e) { n = 0; }
      return [w.id, w.name, w.updatedAt || 0, n].join(':');
    }).join('|');
  }
  // Another tab saved the list or recorded a Delete. Honor that Delete, and
  // copy a newer workout onto the object this tab already has open.
  function adoptSiblingSave() {
    if (!window.WBLibrary || applyingLibrary) return;
    var before = listStamp(data.workouts);
    var had = {};
    data.workouts.forEach(function (w) { if (w && w.id) had[String(w.id)] = 1; });
    var next = WBLibrary.reconcileDevice(data.workouts, M.load(localStorage).workouts, readUserDrops());
    if (listStamp(next) === before) return;
    var removed = {};
    var still = {};
    next.forEach(function (w) { if (w && w.id) still[String(w.id)] = 1; });
    Object.keys(had).forEach(function (id) { if (!still[id]) removed[id] = 1; });
    data.workouts = next;
    var page = hashPage();
    var id = hashBody().split('/')[1] || '';
    if (id && removed[id] && (page === 'w' || page === 'play' || page === 'view')) {
      goWorkouts();
    } else if (page === 'workouts') {
      renderList();
    } else if (page === 'w' && hashBody().split('/').length === 2 && !document.getElementById('wo-name-input')) {
      var live = getW(id);
      if (live) renderWorkout(live);
    }
    scheduleAccountSync();
  }
  window.addEventListener('storage', function (e) {
    if (!e || !window.WBLibrary || e.storageArea !== localStorage) return;
    if (e.key !== M.STORAGE_KEY && e.key !== WBLibrary.DROP_KEY) return;
    adoptSiblingSave();
  });
  window.addEventListener('online', function () {
    ensureShare();
    libraryOff = false;
    flushPendingUploads().catch(function () {});
    migrateOwnedExerciseImages().catch(function () {});
    scheduleAccountSync();
    loadFiles(['circuit-history.js']).then(function () {
      if (!window.WBCircuitHistory || !WBAuth.session) return;
      WBAuth.session().then(function (session) {
        if (session && session.user) WBCircuitHistory.flush(session.user.id);
      }, function () {});
    }, function () {});
  });
  window.addEventListener('offline', function () {
    if ((!libraryUserId && !libraryOwner()) || libraryOff) return;
    setLibraryStatus('offline', '');
    paintLibraryStatus();
  });
  // Coming back to the app checks for workouts saved on another device.
  // Focus, pageshow, and visibility often fire together, so one check covers the burst.
  function resumeLibrarySoon() {
    if (libraryOff) return;
    var wait = (typeof window.__wbLibraryResumeMs === 'number') ? window.__wbLibraryResumeMs : 4000;
    var now = Date.now();
    if (now < libraryResumeAt) return;
    libraryResumeAt = now + wait;
    scheduleAccountSync();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    ensureShare();
    resumeLibrarySoon();
  });
  window.addEventListener('focus', resumeLibrarySoon);
  window.addEventListener('pageshow', resumeLibrarySoon);
  if (WBAuth.onAuth) {
    WBAuth.onAuth(function (event) {
      if (event !== 'SIGNED_IN' && event !== 'TOKEN_REFRESHED' && event !== 'INITIAL_SESSION') return;
      // This callback runs while the sign-in client holds its lock. Sync after it lets go.
      setTimeout(function () {
        if (!(signingOut || recoveryExchanging || recoveryLocked())) scheduleAccountSync();
        resumeSharePush();
      }, 0);
    });
  }
  fillLandingPlans();
  bindLandingShots();
  // Read once at launch. Entering full screen later also matches
  // display-mode: fullscreen, and that must not hide the exit control.
  var launchedInstalled = false;
  try {
    launchedInstalled = window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches;
  } catch (e) {}
  function fullscreenApi() {
    var root = document.documentElement;
    return !!(root && root.requestFullscreen && document.exitFullscreen && document.fullscreenEnabled !== false);
  }
  function syncFullscreenButton() {
    var btn = document.getElementById('fullscreen-btn');
    if (!btn) return;
    btn.hidden = !(fullscreenApi() && !launchedInstalled);
    var on = !!document.fullscreenElement;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  }
  var fullscreenBtn = document.getElementById('fullscreen-btn');
  if (fullscreenBtn) {
    fullscreenBtn.addEventListener('click', function () {
      if (!fullscreenApi()) return;
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    });
  }
  document.addEventListener('fullscreenchange', syncFullscreenButton);
  syncFullscreenButton();
  baselineLoadedCopies();
  function shellFieldChanged(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    var type = String(el.type || '').toLowerCase();
    if (type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset') return false;
    if (type === 'file' || type === 'image') return String(el.value || '') !== '';
    if (type === 'checkbox' || type === 'radio') return el.checked !== el.defaultChecked;
    if (tag === 'SELECT') {
      var opts = el.options || [];
      var i;
      for (i = 0; i < opts.length; i++) if (opts[i].selected !== opts[i].defaultSelected) return true;
      return false;
    }
    return String(el.value == null ? '' : el.value) !== String(el.defaultValue == null ? '' : el.defaultValue);
  }
  function shellUnsavedField() {
    var nodes = document.querySelectorAll('input, textarea, select');
    var i;
    for (i = 0; i < nodes.length; i++) if (shellFieldChanged(nodes[i])) return true;
    return false;
  }
  // Live clocks and unsaved edits must finish before a new shell is applied.
  function shellUpdateBlocked() {
    var page = '';
    var parts = [];
    try {
      page = hashPage();
      parts = hashBody().split('/');
    } catch (e) { return true; }
    if (signingOut || signOutBusy) return true;
    if (document.body && document.body.classList.contains('playing')) return true;
    if (page === 'play' || page === 'view') return true;
    if (page === 'circuits' && (parts[2] === 'run' || parts[2] === 'view' || parts[2] === 'prepare')) return true;
    if (page === 'drills' && parts[2] === 'run') return true;
    if ((page === 'w' && parts[2] === 'ex') || draft) return true;
    if (clientInfoDirty || clientInfoBusy()) return true;
    if (document.getElementById('wo-name-input') || document.getElementById('circuit-name-input')) return true;
    if (window.WBCircuits && typeof WBCircuits.unsaved === 'function' && WBCircuits.unsaved()) return true;
    if (shellUnsavedField()) return true;
    return false;
  }
  window.WBShellBlocked = shellUpdateBlocked;
  if ('serviceWorker' in navigator) {
    var workerSecure = false;
    try { workerSecure = window.isSecureContext; } catch (e) {}
    if (workerSecure) {
      var swHadController = false;
      try { swHadController = !!navigator.serviceWorker.controller; } catch (e2) {}
      var swReloading = false;
      var swPosted = false;
      var swArming = null;
      var swPoke = function () {};
      function swSeenVersion() {
        try { return sessionStorage.getItem('wb.swReloadFor') || ''; }
        catch (e) { return ''; }
      }
      function swWorkerVersion(worker) {
        return new Promise(function (resolve) {
          var timer = setTimeout(function () { resolve(''); }, 1500);
          var channel;
          try { channel = new MessageChannel(); }
          catch (e) { clearTimeout(timer); resolve(''); return; }
          channel.port1.onmessage = function (event) {
            clearTimeout(timer);
            resolve(event.data ? String(event.data) : '');
          };
          try { worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]); }
          catch (e2) { clearTimeout(timer); resolve(''); }
        });
      }
      function swRememberVersion(version) {
        try { if (version) sessionStorage.setItem('wb.swReloadFor', version); }
        catch (e) {}
      }
      function swReloadOnce() {
        if (swReloading) return;
        if (shellUpdateBlocked()) {
          window.__wbSwNeedReload = true;
          return;
        }
        swReloading = true;
        swRememberVersion(window.__wbSwPendingVersion || 'unknown');
        location.reload();
      }
      try {
        navigator.serviceWorker.addEventListener('controllerchange', function () {
          // The first claim only means this page is now controlled. A later
          // claim is a deploy, and that one reloads when the page is idle.
          if (!swHadController) {
            swHadController = true;
            swPosted = false;
            swPoke();
            return;
          }
          window.__wbSwNeedReload = true;
          swReloadOnce();
        });
      } catch (e3) {}
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then(function (reg) {
        function armUpdate() {
          if (shellUpdateBlocked()) return;
          var worker = reg.waiting;
          if (!worker) {
            if (window.__wbSwNeedReload) swReloadOnce();
            return;
          }
          if (!swHadController) {
            if (swPosted) return;
            swPosted = true;
            try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
            return;
          }
          if (swPosted || swReloading || swArming) return;
          // Ask the waiting worker for its own version. The network copy of
          // sw.js can already be a newer deploy, and storing that would skip
          // the worker that is actually waiting.
          swArming = swWorkerVersion(worker).then(function (version) {
            swArming = null;
            if (shellUpdateBlocked() || swPosted || swReloading) return;
            if (reg.waiting !== worker) return armUpdate();
            var token = version || 'unknown';
            if (swSeenVersion() === token) return;
            window.__wbSwPendingVersion = token;
            swPosted = true;
            try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {}
          });
        }
        swPoke = armUpdate;
        if (reg.waiting) armUpdate();
        reg.addEventListener('updatefound', function () {
          var installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', function () {
            if (installing.state === 'installed') armUpdate();
          });
        });
        document.addEventListener('visibilitychange', function () {
          if (document.visibilityState === 'visible' && reg.update) reg.update().catch(function () {});
          armUpdate();
        });
        window.addEventListener('hashchange', armUpdate);
        window.addEventListener('pageshow', armUpdate);
        document.addEventListener('input', armUpdate);
        document.addEventListener('change', armUpdate);
      }).catch(function () {});
    }
  }
  window.WBScriptReady = function (src) { if (src) scriptDone[src] = true; };
  window.WBStyleReady = function (href) { if (href) styleDone[href] = true; };
  window.WBBoot = function () { route(); };
  var bootNeed = pageNeeds();
  if (!assetsReady(bootNeed) && document.readyState === 'loading') {
    var bootHtml = '';
    bootNeed.styles.forEach(function (href) {
      bootHtml += '<link rel="stylesheet" href="' + href + '" onload="WBStyleReady(\'' + href + '\')" onerror="this.setAttribute(\'data-wb-failed\',\'1\')">';
    });
    bootNeed.files.forEach(function (src) {
      bootHtml += '<script src="' + src + '" onload="WBScriptReady(\'' + src + '\')" onerror="this.setAttribute(\'data-wb-failed\',\'1\')"><\/script>';
    });
    bootHtml += '<script>window.WBBoot()<\/script>';
    document.write(bootHtml);
  } else route();
})();
