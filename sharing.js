/* Enthusiast sharing choice. No network. Browser: window.WBSharing. Node: require. */
(function (root) {
  'use strict';
  var LOG_KEY = 'wb.ownSessions.v1';
  var NOTE = 'This helps avoid training conflicts when you also train on your own.';
  var UNAVAILABLE = 'Sharing workouts is not available yet. Apply the sharing SQL in the Supabase SQL editor.';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function initialState() {
    return { confirmed: null, phase: 'loading', message: '', busy: false };
  }
  function isUnavailable(err) {
    var msg = String((err && err.message) || '');
    return /not available yet|not ready|schema cache|could not find the function|does not exist|PGRST202|PGRST205|42P01|share_with_trainer|own_workouts|own_sessions/i.test(msg);
  }
  // A setting is usable only when the server sent a real boolean. Anything else
  // is unknown and must not be stored as on or off.
  function parseSetting(row) {
    if (!row || typeof row.on !== 'boolean') return { ok: false };
    return {
      ok: true,
      on: row.on,
      enthusiast: row.enthusiast === true,
      linked: row.linked === true
    };
  }
  var STATE_ABBR = {
    alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA',
    colorado: 'CO', connecticut: 'CT', delaware: 'DE', 'district of columbia': 'DC',
    florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL',
    indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA',
    maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN',
    mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV',
    'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
    'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK',
    oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC',
    'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
    virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI',
    wyoming: 'WY'
  };
  function cleanText(s) {
    return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
  }
  function stateAbbrev(state) {
    var text = cleanText(state);
    if (!text) return '';
    return STATE_ABBR[text.toLowerCase()] || text;
  }
  function clientPlaceText(status) {
    status = status || {};
    if (status.onlineOnly === true) return 'Online only';
    var city = cleanText(status.city);
    var state = stateAbbrev(status.state);
    if (city && state) return city + ', ' + state;
    return city || state;
  }
  function clientBioText(status) {
    return cleanText(status && status.bio);
  }
  function clientPlaceHtml(status) {
    var place = clientPlaceText(status);
    var bio = clientBioText(status);
    var h = '';
    if (place) {
      h += '<p class="client-place" id="client-account-place"><svg class="client-pin" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">' +
        '<path fill="none" stroke="#6b7280" stroke-width="1.8" stroke-linejoin="round" d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21z"/>' +
        '<circle cx="12" cy="10.6" r="2.1" fill="none" stroke="#6b7280" stroke-width="1.8"/></svg>' +
        '<span>' + esc(place) + '</span></p>';
    }
    if (bio) h += '<p class="client-bio" id="client-account-bio">' + esc(bio) + '</p>';
    return h;
  }
  function birthdayDisplay(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return '';
    return m[2] + '/' + m[3] + '/' + m[1];
  }
  function sexDisplay(sex) {
    if (sex === 'female') return 'Female';
    if (sex === 'male') return 'Male';
    return '';
  }
  function parseStatus(row) {
    if (!row || typeof row.shared !== 'boolean' || typeof row.enthusiast !== 'boolean' || typeof row.linked !== 'boolean') {
      return { ok: false };
    }
    return {
      ok: true,
      shared: row.shared,
      enthusiast: row.enthusiast,
      linked: row.linked,
      name: row.name || '',
      avatarPath: row.avatarPath || row.avatar_path || '',
      plan: row.plan || '',
      bio: cleanText(row.bio),
      city: cleanText(row.city),
      state: cleanText(row.state),
      onlineOnly: row.onlineOnly === true
    };
  }
  function stamp(state, patch, event) {
    if (event && typeof event.enthusiast === 'boolean') patch.enthusiast = event.enthusiast;
    else if (typeof state.enthusiast === 'boolean') patch.enthusiast = state.enthusiast;
    return patch;
  }
  function reduce(state, event) {
    state = state || initialState();
    event = event || {};
    if (event.type === 'load-start') {
      if (state.busy) return state;
      if (typeof state.confirmed === 'boolean' && state.phase === 'ready') return state;
      return stamp(state, { confirmed: state.confirmed, phase: 'loading', message: '', busy: false }, event);
    }
    if (event.type === 'load-ok') {
      if (typeof event.on !== 'boolean') {
        if (typeof state.confirmed === 'boolean') return state;
        return stamp(state, { confirmed: null, phase: 'error', message: 'Could not load sharing.', busy: false }, event);
      }
      if (state.busy) return state;
      return stamp(state, { confirmed: event.on, phase: 'ready', message: '', busy: false }, event);
    }
    if (event.type === 'load-unavailable') {
      if (state.busy) return state;
      return stamp(state, { confirmed: state.confirmed, phase: 'unavailable', message: event.message || UNAVAILABLE, busy: false }, event);
    }
    if (event.type === 'load-error') {
      if (state.busy) return state;
      if (typeof state.confirmed === 'boolean') return { confirmed: state.confirmed, phase: 'ready', message: '', busy: false, enthusiast: state.enthusiast };
      return stamp(state, { confirmed: null, phase: 'error', message: event.message || 'Could not load sharing.', busy: false }, event);
    }
    if (event.type === 'save-start') {
      if (state.busy || typeof state.confirmed !== 'boolean' || state.phase === 'unavailable') return state;
      return stamp(state, { confirmed: state.confirmed, phase: 'ready', message: '', busy: true }, event);
    }
    if (event.type === 'save-ok') {
      if (typeof event.on !== 'boolean') {
        return stamp(state, {
          confirmed: state.confirmed,
          phase: typeof state.confirmed === 'boolean' ? 'ready' : 'error',
          message: typeof state.confirmed === 'boolean' ? '' : 'Could not confirm that choice.',
          busy: false
        }, event);
      }
      return stamp(state, { confirmed: event.on, phase: 'ready', message: '', busy: false }, event);
    }
    if (event.type === 'save-fail') {
      return stamp(state, {
        confirmed: state.confirmed,
        phase: typeof state.confirmed === 'boolean' ? 'ready' : 'error',
        message: event.message || '',
        busy: false
      }, event);
    }
    if (event.type === 'save-unavailable') {
      return stamp(state, {
        confirmed: state.confirmed,
        phase: 'unavailable',
        message: event.message || UNAVAILABLE,
        busy: false
      }, event);
    }
    if (event.type === 'redeemed') {
      if (typeof event.on !== 'boolean') return state;
      return stamp(state, { confirmed: event.on, phase: 'ready', message: '', busy: false }, event);
    }
    if (event.type === 'reset') return initialState();
    return state;
  }
  function shouldPush(state) {
    return !!(state && state.confirmed === true && state.phase === 'ready' && !state.busy && state.enthusiast !== false);
  }
  function showSwitch(state) {
    return !!(state && typeof state.confirmed === 'boolean' && state.phase === 'ready');
  }

  function linkOption(checked) {
    var on = checked !== false;
    return '<label class="checkline" id="share-option"><input id="share-link" class="tick" type="checkbox" data-share="workouts"' +
      (on ? ' checked' : '') + '>' +
      '<span><span class="name" style="display:block;font-size:16px">Let your trainer view your workouts and tracking</span>' +
      '<span class="mute" style="display:block;margin-top:4px">' + esc(NOTE) + '</span></span></label>';
  }
  function accountCard(state, opts) {
    if (!state || state.phase === 'unavailable') {
      var detail = (state && state.message) || UNAVAILABLE;
      return '<div class="card" id="share-card"><div id="share-wait"><div class="name">Not available yet</div><p class="mute">' + esc(detail) + '</p></div></div>';
    }
    if (!showSwitch(state)) {
      if (state.phase === 'error') {
        return '<div class="card" id="share-card"><div id="share-error"><div class="name">Could not load sharing</div><p class="mute">' + esc(state.message || 'Could not load sharing.') + '</p></div></div>';
      }
      return '<div class="card" id="share-card"><p class="mute" id="share-loading">Loading…</p></div>';
    }
    var on = state.confirmed === true;
    var locked = !!(opts && opts.locked);
    return '<div class="card" id="share-card"><div class="row">' +
      '<button type="button" class="switch' + (on ? ' on' : '') + '" id="share-account" data-share-toggle role="switch" aria-checked="' +
      (on ? 'true' : 'false') + '"' + (state.busy || locked ? ' disabled' : '') +
      ' aria-label="Share my workouts and tracking with my trainer"><i></i></button>' +
      '<div class="grow"><div class="name" style="font-size:16px">Share my workouts and tracking with my trainer</div>' +
      '<p class="mute" style="margin:4px 0 0">' + esc(NOTE) + '</p></div></div></div>';
  }
  function unavailableHtml(message) {
    return '<div class="card" id="client-wait"><div class="name">Not available yet</div><p class="mute">' + esc(message || UNAVAILABLE) + '</p></div>';
  }
  function errorHtml(message) {
    return '<div class="card" id="client-error"><div class="name">Could not load this client</div><p class="mute">' + esc(message || 'Could not load this client.') + '</p></div>';
  }
  function setLine(r) {
    if (!r || r.logged === false) return '';
    var bits = [];
    if (r.name) bits.push(String(r.name));
    if (r.set != null && r.set !== '') bits.push('set ' + r.set + (r.of ? ' of ' + r.of : ''));
    if (r.reps != null && r.reps !== '') bits.push(r.reps + ' reps');
    if (r.holdSec != null && r.holdSec !== '') bits.push(r.holdSec + 's hold');
    if (r.rounds != null && r.rounds !== '') bits.push(r.rounds + ' rounds');
    if (r.workSec != null && r.workSec !== '') bits.push(r.workSec + 's work');
    if (r.mode === 'stopwatch') return '';
    if (r.unit === 'bodyweight') bits.push('bodyweight');
    else if (r.weight != null && r.weight !== '' && r.unit) bits.push(r.weight + ' ' + r.unit);
    return bits.join(' · ');
  }
  function whenLabel(v) {
    if (v == null || v === '') return '';
    var t = typeof v === 'number' ? v : Date.parse(v);
    if (!isFinite(t)) return '';
    var d = new Date(t);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function isOwnWorkout(w) {
    return !!(w && w.id && !w.sourceTrainerId);
  }
  // Origin is fixed when the session is created. A later lookup of the workout
  // list must not change it: a deleted copy, or a copy whose link has ended,
  // stays a trainer session.
  function classifySession(sess, played) {
    if (!sess || !sess.id) return null;
    if (typeof sess.ownWork === 'boolean') return sess.ownWork;
    if (!played || !played.id || played.id !== sess.workoutId) return null;
    sess.ownWork = !played.sourceTrainerId;
    return sess.ownWork;
  }
  function sessionIsOwn(sess) {
    return !!(sess && sess.id && sess.ownWork === true);
  }
  function readLog(storage) {
    try {
      var raw = storage.getItem(LOG_KEY);
      if (!raw) return [];
      var rows = JSON.parse(raw);
      if (!Array.isArray(rows)) return null;
      return rows;
    } catch (e) { return null; }
  }
  function rememberSession(storage, sess, played) {
    if (classifySession(sess, played) !== true) return false;
    var rows = readLog(storage);
    if (rows == null) return false;
    if (rows.some(function (r) { return r && r.id === sess.id; })) return false;
    var copy;
    try { copy = JSON.parse(JSON.stringify(sess)); } catch (e) { return false; }
    rows.push(copy);
    try { storage.setItem(LOG_KEY, JSON.stringify(rows.slice(-60))); } catch (e2) { return false; }
    return true;
  }
  // Own workouts and their logged sets, for a push. Null means the local read
  // failed or was not a list: the caller must not upload or delete anything.
  function payload(data, log) {
    if (!data || !Array.isArray(data.workouts) || !Array.isArray(log)) return null;
    var sessions = [];
    var seen = {};
    function add(list) {
      (list || []).forEach(function (s) {
        if (!sessionIsOwn(s) || seen[s.id]) return;
        seen[s.id] = true;
        sessions.push(s);
      });
    }
    if (Array.isArray(data.sessions)) add(data.sessions);
    else if (data.sessions != null) return null;
    add(log);
    return {
      workouts: data.workouts.filter(isOwnWorkout).map(function (w) {
        return { localId: String(w.id), name: w.name || 'Workout', items: Array.isArray(w.items) ? w.items : [] };
      }),
      sessions: sessions.map(function (s) {
        return {
          localId: String(s.id),
          workoutId: s.workoutId || '',
          workoutName: s.workoutName || '',
          startedAt: s.startedAt == null ? null : s.startedAt,
          endedAt: s.endedAt == null ? null : s.endedAt,
          results: Array.isArray(s.results) ? s.results : []
        };
      })
    };
  }

  var api = {
    LOG_KEY: LOG_KEY, NOTE: NOTE, UNAVAILABLE: UNAVAILABLE,
    esc: esc, initialState: initialState, isUnavailable: isUnavailable,
    parseSetting: parseSetting, parseStatus: parseStatus, reduce: reduce,
    clientPlaceText: clientPlaceText, clientBioText: clientBioText, clientPlaceHtml: clientPlaceHtml,
    birthdayDisplay: birthdayDisplay, sexDisplay: sexDisplay,
    shouldPush: shouldPush, showSwitch: showSwitch,
    linkOption: linkOption, accountCard: accountCard, unavailableHtml: unavailableHtml, errorHtml: errorHtml,
    setLine: setLine, whenLabel: whenLabel,
    isOwnWorkout: isOwnWorkout, classifySession: classifySession, sessionIsOwn: sessionIsOwn,
    readLog: readLog, rememberSession: rememberSession, payload: payload
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBSharing = api;
})(typeof window !== 'undefined' ? window : this);
