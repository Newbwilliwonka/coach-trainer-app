/* Email/password sign-in for the public Supabase project. No service key. */
(function (root) {
  'use strict';
  if (!root.WBAuthConfig && typeof require === 'function') {
    try { require('./auth-config.js'); } catch (e) {}
  }
  var AUTH_CFG = root.WBAuthConfig || {};
  var URL = AUTH_CFG.url || '';
  var PUBLISHABLE_KEY = AUTH_CFG.key || '';
  var REDIRECT = 'https://coachtrainerapp.com/';
  // Public Cloudflare Turnstile site key for coachtrainerapp.com and
  // www.coachtrainerapp.com. An empty string skips the captcha completely.
  // The secret key does not belong in this file. Put it only in the Supabase
  // dashboard: Authentication > Bot and Abuse Protection.
  var TURNSTILE_SITE_KEY = '0x4AAAAAAGHSgrmqI63VE2ln';
  // Bunny folder that contains 180/ and 360/.
  // A library demo is this value + "/180/" + id + ".gif" (or "/360/"). Not a secret.
  var EXERCISE_GIF_BASE = 'https://kinisiexercises.b-cdn.net';
  // Pinned self-hosted build: vendor/supabase.js is @supabase/supabase-js 2.119.0.
  // Loaded from this site. Do not swap it for a copy pulled from a CDN.
  var client = null, authWatchers = [];
  var checkoutFlight = null;
  var avatarMemo = {};
  var avatarFlight = {};
  var AVATAR_OK_MS = 50 * 60 * 1000;
  var AVATAR_MISS_MS = 15000;
  var exerciseImageMemo = {};
  var exerciseImageFlight = {};
  var exerciseImageUser = '';
  var exerciseImageEpoch = 0;
  var EXERCISE_IMAGE_OK_MS = 50 * 60 * 1000;
  var EXERCISE_IMAGE_MISS_MS = 15000;
  var EXERCISE_IMAGE_SIGN_SEC = 60 * 60;
  var EXERCISE_IMAGE_BUCKET = 'exercise-images';
  function avatarLookup(path) {
    path = String(path || '');
    if (!path) return null;
    var hit = avatarMemo[path];
    if (!hit) return null;
    if (Date.now() - hit.at > hit.ttl) {
      delete avatarMemo[path];
      return null;
    }
    return hit.url;
  }
  function rememberAvatar(path, url) {
    path = String(path || '');
    if (!path) return;
    avatarMemo[path] = { url: url || '', at: Date.now(), ttl: url ? AVATAR_OK_MS : AVATAR_MISS_MS };
  }
  function forgetAvatar(path) {
    if (!path) { avatarMemo = {}; return; }
    delete avatarMemo[String(path)];
    delete avatarFlight[String(path)];
  }
  function exerciseImageLookup(path) {
    path = String(path || '');
    if (!path) return null;
    var hit = exerciseImageMemo[path];
    if (!hit) return null;
    if (Date.now() - hit.at > hit.ttl) {
      delete exerciseImageMemo[path];
      return null;
    }
    return hit.url;
  }
  function exerciseImageCacheCurrent(epoch, userId) {
    return epoch === exerciseImageEpoch && String(userId || '') === exerciseImageUser;
  }
  function rememberExerciseImage(path, url, epoch, userId) {
    path = String(path || '');
    if (!path) return;
    if (epoch != null && !exerciseImageCacheCurrent(epoch, userId)) return;
    exerciseImageMemo[path] = { url: url || '', at: Date.now(), ttl: url ? EXERCISE_IMAGE_OK_MS : EXERCISE_IMAGE_MISS_MS };
  }
  function forgetExerciseImage(path) {
    if (!path) {
      exerciseImageMemo = {};
      exerciseImageFlight = {};
      return;
    }
    delete exerciseImageMemo[String(path)];
    delete exerciseImageFlight[String(path)];
  }
  function clearExerciseImageFlight(path, job, epoch, userId) {
    if (!exerciseImageCacheCurrent(epoch, userId)) return;
    if (exerciseImageFlight[path] === job) delete exerciseImageFlight[path];
  }
  function syncExerciseImageUser(userId) {
    userId = String(userId || '');
    if (exerciseImageUser !== userId) {
      exerciseImageEpoch += 1;
      forgetExerciseImage();
    }
    exerciseImageUser = userId;
  }
  function exerciseImageExt(blob) {
    var type = String((blob && blob.type) || '').toLowerCase();
    if (type === 'image/webp') return 'webp';
    if (type === 'image/png') return 'png';
    if (type === 'image/gif') return 'gif';
    if (type === 'image/jpeg' || type === 'image/jpg') return 'jpg';
    return 'jpg';
  }
  function exerciseImageContentType(ext) {
    if (ext === 'webp') return 'image/webp';
    if (ext === 'png') return 'image/png';
    if (ext === 'gif') return 'image/gif';
    return 'image/jpeg';
  }
  function cleanExerciseImageId(imageId) {
    imageId = String(imageId || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(imageId)) return '';
    if (imageId.indexOf('..') !== -1) return '';
    if (imageId.charAt(0) === '.' || imageId.charAt(imageId.length - 1) === '.') return '';
    return imageId;
  }
  function exerciseImageObjectPath(userId, imageId, ext) {
    userId = String(userId || '');
    imageId = cleanExerciseImageId(imageId);
    ext = String(ext || 'jpg').toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    if (!userId || !imageId) return '';
    if (!/^(webp|jpg|png|gif)$/.test(ext)) return '';
    return userId + '/' + imageId + '.' + ext;
  }
  function exerciseImageError(err) {
    var msg = (err && (err.message || err.details || err.hint || err.error)) || '';
    msg = String(msg);
    if (/bucket not found|Bucket not found|exercise-images/i.test(msg)) {
      return new Error('Custom exercise images are not available yet. Apply the exercise images SQL in the Supabase SQL editor.');
    }
    return new Error(msg || 'Could not save the image.');
  }
  function signedUrlOf(res) {
    if (!res || res.error || !res.data) return '';
    return res.data.signedUrl || res.data.signedURL || '';
  }
  var Mem = root.WBMembership;
  // Snapshot the URL before app.js routing can replace the hash. Recovery links
  // arrive as ?code= (PKCE), #access_token&type=recovery, or token_hash&type=recovery.
  var recoveryEvent = false;
  var arrival = readAuthArrival();
  // Recovery token_hash stays in memory until Update password. Never persist it.
  var heldRecoveryHash = '';
  var recoveryTokenExchanged = false;

  function loadLib() {
    if (root.supabase && root.supabase.createClient) return Promise.resolve(root.supabase);
    return Promise.reject(new Error('Could not load sign-in'));
  }
  function db() {
    if (root.__wbTestDb) return Promise.resolve(root.__wbTestDb);
    return loadLib().then(function (lib) {
      if (!client) {
        client = lib.createClient(URL, PUBLISHABLE_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
        });
        // Subscribe before getSession() so a PASSWORD_RECOVERY event fired
        // while the client reads the URL is not missed.
        client.auth.onAuthStateChange(function (event, session) {
          if (event === 'PASSWORD_RECOVERY') recoveryEvent = true;
          if (event === 'SIGNED_OUT') syncExerciseImageUser('');
          else if (session && session.user) syncExerciseImageUser(session.user.id);
          authWatchers.slice().forEach(function (fn) {
            try { fn(event, session || null); } catch (e) {}
          });
        });
      }
      return client;
    });
  }
  var PROFILE_FULL = 'id,email,membership,intended_plan,display_name,city,state,online_only,bio,avatar_path';
  var PROFILE_BASE = 'id,email,membership,intended_plan';
  var PROFILE_EXTRA = 'verified_until,banned_at,listed,service_type,billing_status,stripe_customer_id,complimentary,beta_locked,plan_ended_at,cancel_at,trainer_left_grace_until,trial_ends_at,trial_rejected_at,had_trainer_tier';
  var PROFILE_WIDE = PROFILE_FULL + ',' + PROFILE_EXTRA;
  function userOf(session) { return session && session.user ? session.user : null; }
  function profileColumnMissing(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    if (/\b42703\b|PGRST204|schema cache/i.test(msg)) return true;
    if (/display_name|online_only|avatar_path|cancel_at|plan_ended_at|banned_at|trial_ends_at|trial_rejected_at|had_trainer_tier/i.test(msg)) return true;
    return /['"]listed['"]|['"]service_type['"]|column\s+(?:profiles\.)?(?:listed|service_type)\b/i.test(msg);
  }
  function withReady(row, ready) {
    if (!row) return row;
    var out = {};
    Object.keys(row).forEach(function (k) { out[k] = row[k]; });
    out.profileReady = !!ready;
    if (!ready) return out;
    out.display_name = out.display_name || null;
    out.city = out.city || null;
    out.state = out.state || null;
    out.online_only = !!out.online_only;
    out.bio = out.bio || null;
    out.avatar_path = out.avatar_path || null;
    if (!Object.prototype.hasOwnProperty.call(out, 'verified_until')) out.verified_until = null;
    return out;
  }
  // True only when the error says the banned_at column itself does not exist.
  // A generic schema-cache error or another missing column is not proof.
  function bannedAtColumnMissing(err) {
    if (!err) return false;
    var code = String(err.code || '');
    var msg = String((err.message || '') + ' ' + (err.details || '') + ' ' + (err.hint || ''));
    if (!/banned_at/i.test(msg)) return false;
    return code === '42703' || code === 'PGRST204' || /does not exist|could not find/i.test(msg);
  }
  function withAccess(c, userId, row) {
    if (!row || !userId) return Promise.resolve(row);
    var hadBanStatus = Object.prototype.hasOwnProperty.call(row, 'banned_at');
    // The ban status could not be confirmed. Never clear banned_at here.
    // If the row had no confirmed ban status, mark the check failed so the
    // client holds the account out until a clean read confirms it.
    function banUnconfirmed() {
      if (!hadBanStatus) row.ban_check_failed = true;
      return Promise.resolve(row);
    }
    return c.from('profiles').select('banned_at').eq('id', userId).maybeSingle().then(function (v) {
      if (!v || v.error || !v.data) return banUnconfirmed();
      if (!Object.prototype.hasOwnProperty.call(v.data, 'banned_at')) return banUnconfirmed();
      row.banned_at = v.data.banned_at || null;
      row.ban_check_failed = false;
      return row;
    }, function () {
      return banUnconfirmed();
    });
  }
  function applyBilling(row, data) {
    row.billing_status = data.billing_status || null;
    row.stripe_customer_id = data.stripe_customer_id || null;
    row.complimentary = data.complimentary === true;
    row.beta_locked = data.beta_locked === true;
    row.plan_ended_at = data.plan_ended_at || null;
    row.cancel_at = data.cancel_at || null;
    row.trial_ends_at = data.trial_ends_at || null;
    row.trial_rejected_at = data.trial_rejected_at || null;
    row.had_trainer_tier = data.had_trainer_tier === true;
    return row;
  }
  function emptyBilling(row) {
    row.billing_status = null;
    row.stripe_customer_id = null;
    row.complimentary = false;
    row.beta_locked = false;
    row.plan_ended_at = null;
    row.cancel_at = null;
    row.trial_ends_at = null;
    row.trial_rejected_at = null;
    row.had_trainer_tier = false;
    return row;
  }
  function withBilling(c, userId, row) {
    if (!row || !userId) return Promise.resolve(row);
    var full = 'billing_status,stripe_customer_id,complimentary,beta_locked,plan_ended_at,cancel_at';
    var held = 'billing_status,stripe_customer_id,complimentary,beta_locked,plan_ended_at';
    var base = 'billing_status,stripe_customer_id,complimentary,beta_locked';
    var trial = full + ',trial_ends_at,trial_rejected_at,had_trainer_tier';
    function readBilling(columns, next) {
      return c.from('profiles').select(columns).eq('id', userId).maybeSingle().then(function (v) {
        if (v && !v.error && v.data) return applyBilling(row, v.data);
        if (v && v.error && profileColumnMissing(v.error) && next) return readBilling(next.columns, next.next);
        return emptyBilling(row);
      }, function () { return emptyBilling(row); });
    }
    return readBilling(trial, { columns: full, next: { columns: held, next: { columns: base, next: null } } });
  }
  function withGrace(c, userId, row) {
    if (!row || !userId) return Promise.resolve(row);
    return c.from('profiles').select('trainer_left_grace_until').eq('id', userId).maybeSingle().then(function (v) {
      if (!v || v.error || !v.data) {
        row.trainer_left_grace_until = null;
        return row;
      }
      row.trainer_left_grace_until = v.data.trainer_left_grace_until || null;
      return row;
    }, function () {
      row.trainer_left_grace_until = null;
      return row;
    });
  }
  function invokeError(res, fallback) {
    var data = res && res.data;
    if (data && data.error && !res.error) {
      var known = new Error(String(data.error));
      return Promise.reject(known);
    }
    var response = res && res.error && (res.error.context || res.response);
    if (response && typeof response.clone === 'function' && typeof response.json === 'function') {
      return response.clone().json().then(function (body) {
        var err = new Error((body && body.error) || fallback);
        if (response.status) err.status = response.status;
        throw err;
      }, function () {
        var err = new Error(fallback);
        if (response && response.status) err.status = response.status;
        throw err;
      });
    }
    var message = data && data.error ? String(data.error) : ((res && res.error && res.error.message) || fallback);
    var err = new Error(message || fallback);
    if (response && response.status) err.status = response.status;
    return Promise.reject(err);
  }
  function billingPayload(res, fallback, interpret) {
    var Bill = root.WBBilling;
    var read = interpret || (Bill && Bill.outcome);
    if (!read) return Promise.resolve({ error: fallback });
    if (res && !res.error) return Promise.resolve(read(res.data, fallback));
    var response = res && (res.response || (res.error && res.error.context));
    if (!response || typeof response.clone !== 'function' || typeof response.json !== 'function') {
      return Promise.resolve(read(res && res.data, fallback));
    }
    return response.clone().json().then(function (body) {
      return read(body, fallback);
    }, function () {
      return read(null, fallback);
    });
  }
  function within(promise, ms, fallback) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error(fallback));
      }, ms);
      Promise.resolve(promise).then(function (value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      }, function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }
  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  // The first checkout can run before the confirm-email session is stored.
  // Wait once, then fail instead of calling Checkout with no token.
  function sessionForCheckout(fallback) {
    return within(api.session(), 8000, fallback).then(function (session) {
      if (session) return session;
      return delay(400).then(function () { return within(api.session(), 4000, fallback); });
    }).then(function (session) {
      if (!session) throw new Error(fallback);
      return session;
    });
  }
  function callBilling(name, body, fallback) {
    var Bill = root.WBBilling;
    if (!Bill || !Bill.outcome) return Promise.reject(new Error(fallback));
    var checkout = name === 'create-checkout-session';
    function invoke() {
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        var opts = { body: body || {} };
        if (checkout) opts.timeout = 20000;
        return c.functions.invoke(name, opts);
      }).then(function (res) {
        return billingPayload(res, fallback);
      }, function () {
        return Bill.outcome(null, fallback);
      }).then(function (out) {
        if (!out || !out.url) throw new Error((out && out.error) || fallback);
        return out.url;
      });
    }
    if (!checkout) return invoke();
    // The invoke timeout aborts the request. Do not reject sooner than that,
    // or a retry can start a second Checkout while the first one is still open.
    return sessionForCheckout(fallback).then(invoke);
  }
  function withListing(c, userId, row) {
    if (!row || !userId) return Promise.resolve(row);
    return c.from('profiles').select('listed,service_type').eq('id', userId).maybeSingle().then(function (v) {
      if (!v || v.error || !v.data) {
        row.listed = false;
        row.service_type = null;
        return row;
      }
      row.listed = !!v.data.listed;
      row.service_type = v.data.service_type || null;
      return row;
    }, function () {
      row.listed = false;
      row.service_type = null;
      return row;
    });
  }
  function withVerified(c, userId, row) {
    if (!row || row.profileReady !== true || !userId) return Promise.resolve(row);
    return c.from('profiles').select('verified_until').eq('id', userId).maybeSingle().then(function (v) {
      row.verified_until = (!v || v.error || !v.data) ? null : (v.data.verified_until || null);
      return row;
    }, function () {
      row.verified_until = null;
      return row;
    });
  }
  function insertProfile(c, user, ready) {
    return c.from('profiles').insert({ id: user.id, email: user.email || null, membership: Mem.NONE }).select(PROFILE_BASE).single().then(function (ins) {
      if (ins.error) throw ins.error;
      if (!ready) return withReady(ins.data, false);
      return c.from('profiles').select(PROFILE_FULL).eq('id', user.id).maybeSingle().then(function (full) {
        if (full.error || !full.data) return withReady(ins.data, false);
        return withReady(full.data, true);
      });
    });
  }
  function ensureProfile(c, user) {
    return c.from('profiles').select(PROFILE_FULL).eq('id', user.id).maybeSingle().then(function (res) {
      if (res.error) {
        if (!profileColumnMissing(res.error)) throw res.error;
        return c.from('profiles').select(PROFILE_BASE).eq('id', user.id).maybeSingle().then(function (again) {
          if (again.error) throw again.error;
          if (again.data) return withReady(again.data, false);
          return insertProfile(c, user, false);
        });
      }
      if (res.data) return withReady(res.data, true);
      return insertProfile(c, user, true);
    });
  }
  function applyWide(data) {
    var row = withReady(data, true);
    row.listed = !!data.listed;
    row.service_type = data.service_type || null;
    applyBilling(row, data);
    row.trainer_left_grace_until = data.trainer_left_grace_until || null;
    row.verified_until = data.verified_until || null;
    if (Object.prototype.hasOwnProperty.call(data, 'banned_at')) {
      row.banned_at = data.banned_at || null;
      row.ban_check_failed = false;
    } else if (!Object.prototype.hasOwnProperty.call(row, 'banned_at')) {
      row.ban_check_failed = true;
    }
    return row;
  }
  // Full access comes from the server: admin, or not banned and a paid plan
  // (including an active trial), complimentary, or Free Client by invite.
  function readAccessMode(c) {
    if (!c || typeof c.rpc !== 'function') return Promise.resolve({ failed: true });
    return Promise.resolve().then(function () { return c.rpc('account_access'); }).then(function (res) {
      var data = res && !res.error ? res.data : null;
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (e) { data = null; }
      }
      if (!data || typeof data !== 'object') return { failed: true };
      return { full_access: data.full_access === true, can_join_free_client: data.can_join_free_client === true };
    }, function () { return { failed: true }; });
  }
  function withAccessMode(c, row) {
    if (!row) return Promise.resolve(row);
    return readAccessMode(c).then(function (mode) {
      if (!mode || mode.failed) {
        row.full_access = false;
        row.can_join_free_client = false;
        row.access_check_failed = true;
        return row;
      }
      row.full_access = mode.full_access;
      row.can_join_free_client = mode.can_join_free_client;
      row.access_check_failed = false;
      return row;
    });
  }
  function attachProfileExtras(c, userId, row) {
    return Promise.all([
      withVerified(c, userId, row),
      withAccess(c, userId, row),
      withListing(c, userId, row),
      withBilling(c, userId, row),
      withGrace(c, userId, row)
    ]).then(function () { return row; });
  }
  function wideReadFailed(err) {
    if (profileColumnMissing(err)) return true;
    var code = String((err && err.code) || '');
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    return code === '42703' || code === 'PGRST204' || /schema cache/i.test(msg);
  }
  function loadProfileRow(c, user) {
    return c.from('profiles').select(PROFILE_WIDE).eq('id', user.id).maybeSingle().then(function (res) {
      if (res.error) {
        if (!wideReadFailed(res.error)) throw res.error;
        return ensureProfile(c, user).then(function (row) {
          return attachProfileExtras(c, user.id, row);
        });
      }
      if (res.data) return applyWide(res.data);
      return insertProfile(c, user, true).then(function (row) {
        return attachProfileExtras(c, user.id, row);
      });
    });
  }
  function profileSaveError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    if (profileColumnMissing(err) || /bucket not found|Bucket not found|avatars/i.test(msg)) {
      return new Error('Profile details are not available yet. Apply the profile SQL in the Supabase SQL editor.');
    }
    if (/enter your name/i.test(msg)) return new Error('Enter your name.');
    if (/city and state|online only/i.test(msg)) return new Error('Enter a city and state, or choose Online only.');
    if (/only a trainer or master trainer can be listed/i.test(msg)) return new Error('Only a Trainer or Master Trainer can be listed.');
    if (/choose in person, online, or both|choose online, in person, or in person and online/i.test(msg)) {
      return new Error('Choose Online, In person, or In Person and Online.');
    }
    if (/150 characters/i.test(msg)) return new Error('Bio can be at most 150 characters.');
    return new Error(msg || 'Could not save your profile.');
  }
  function clientInfoError(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    var code = String((err && err.code) || '');
    if (code === '42P01' || code === 'PGRST205' || /could not find the table|relation ["']?public\.client_info["']? does not exist/i.test(msg)) {
      return new Error('Client info is not available yet. Apply the client info SQL in the Supabase SQL editor.');
    }
    if (/client_info_height|height_cm/i.test(msg)) return new Error('Height must be between 1 ft and 9 ft 2 in.');
    if (/client_info_weight|weight_kg/i.test(msg)) return new Error('Weight must be between 3 and 1100 lb.');
    if (code === '42501' || /row-level security|permission denied/i.test(msg)) return new Error('Only you can change your client info.');
    if (/Other goals cannot include an email/i.test(msg)) return new Error('Other goals cannot include an email.');
    if (/at most 120/i.test(msg)) return new Error('Other goals can be at most 120 characters.');
    if (/Birthday cannot be in the future/i.test(msg)) return new Error('Birthday cannot be in the future.');
    if (/Choose Male or Female/i.test(msg)) return new Error('Choose Male or Female.');
    if (/Choose a goal from the list/i.test(msg)) return new Error('Choose a goal from the list.');
    if (/Only you can change your client info/i.test(msg)) return new Error('Only you can change your client info.');
    if (code === 'PGRST202' || /could not find the function|trainer_save_client_info/i.test(msg)) {
      return new Error('Client info is not available yet. Apply the client info SQL in the Supabase SQL editor.');
    }
    return new Error((err && err.message) || 'Could not save client info.');
  }

  function decodePart(s) {
    try { return decodeURIComponent(String(s || '').replace(/\+/g, ' ')); }
    catch (e) { return String(s || ''); }
  }
  function parseAuthParams(s) {
    var out = {};
    var q = String(s || '').replace(/^[?#]/, '');
    if (!q || q.indexOf('=') === -1) return out;
    q.split('&').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      var key = decodePart(i < 0 ? part : part.slice(0, i));
      var val = decodePart(i < 0 ? '' : part.slice(i + 1));
      if (key && !out[key]) out[key] = val;
    });
    return out;
  }
  function readAuthArrival() {
    var search = '', hash = '';
    try { search = location.search || ''; hash = location.hash || ''; } catch (e) {}
    var fromSearch = parseAuthParams(search);
    var rawHash = hash.charAt(0) === '#' ? hash.slice(1) : hash;
    var fromHash = rawHash.indexOf('=') === -1 ? {} : parseAuthParams(rawHash);
    function pick(k) { return fromSearch[k] || fromHash[k] || ''; }
    return {
      type: pick('type'),
      code: pick('code'),
      tokenHash: pick('token_hash'),
      accessToken: pick('access_token'),
      refreshToken: pick('refresh_token'),
      error: pick('error'),
      errorCode: pick('error_code'),
      errorDescription: pick('error_description')
    };
  }
  function arrivalKind() {
    // Only an explicit confirm type is a sign-up link. A bare ?code= stays a
    // password reset, including after a failed sign-up.
    if (isConfirmType(arrival.type)) return 'confirm';
    // Expired links often arrive as only error/error_code, with no type left.
    // Claim those before a sign-in redirect can erase the hash.
    if (arrival.error || arrival.errorCode || arrival.errorDescription) return 'error';
    if (arrival.type === 'recovery') return 'recovery';
    if (arrival.code) return 'code';
    return '';
  }
  function liveParam(name) {
    var search = '', hash = '';
    try { search = location.search || ''; hash = location.hash || ''; } catch (e) {}
    if (parseAuthParams(search)[name]) return true;
    var raw = hash.charAt(0) === '#' ? hash.slice(1) : hash;
    if (raw.indexOf('=') === -1) return false;
    return !!parseAuthParams(raw)[name];
  }
  function invalidRecovery() {
    return { kind: 'invalid', message: 'This reset link is invalid or has expired.' };
  }
  // Signup confirmation is type=signup (or type=email). A password reset is
  // type=recovery, or a bare ?code= with no confirm type.
  function isConfirmType(type) {
    return type === 'signup' || type === 'email' || type === 'invite' || type === 'magiclink';
  }
  function looksLikeJwt(token) {
    return typeof token === 'string' && token.length > 20 && token.split('.').length === 3;
  }
  // PKCE clients reject implicit hash tokens. A recovery link that still has
  // access_token/refresh_token, or a token_hash from the email template, is
  // exchanged here so routing cannot drop it first.
  function holdRecoveryToken() {
    if (arrival.tokenHash && arrival.type === 'recovery' && !recoveryTokenExchanged) {
      heldRecoveryHash = arrival.tokenHash;
      return { kind: 'recovery-held', tokenHash: heldRecoveryHash };
    }
    return null;
  }
  function recoveryHoldActive() {
    return !!(heldRecoveryHash && !recoveryTokenExchanged);
  }
  function authFail(err, fallback) {
    var out = err instanceof Error ? err : new Error((err && err.message) || fallback || 'Could not update the password.');
    if (err && err.code && !out.code) out.code = err.code;
    if (err && err.status && !out.status) out.status = err.status;
    return out;
  }
  function establishRecovery() {
    // token_hash recovery is held until submit. Do not verify it here.
    if (arrival.type === 'recovery' && looksLikeJwt(arrival.accessToken) && arrival.refreshToken) {
      return db().then(function (c) {
        return c.auth.setSession({ access_token: arrival.accessToken, refresh_token: arrival.refreshToken });
      }).then(function (res) {
        if (res.error || !res.data || !res.data.session) return invalidRecovery();
        recoveryEvent = true;
        return { kind: 'recovery', session: res.data.session };
      }, function () { return invalidRecovery(); });
    }
    return Promise.resolve(invalidRecovery());
  }
  function otpType() {
    if (arrival.type === 'email' || arrival.type === 'invite' || arrival.type === 'magiclink') return arrival.type;
    return 'signup';
  }
  function confirmPending() {
    return { kind: 'confirm-pending' };
  }
  // PKCE rejects implicit hash tokens. A confirm link still has to become a
  // session when Supabase put the tokens in the URL, then the normal sign-in
  // path. A code Supabase could not exchange still means the email is confirmed.
  function establishConfirm() {
    if (arrival.tokenHash) {
      return db().then(function (c) {
        return c.auth.verifyOtp({ type: otpType(), token_hash: arrival.tokenHash });
      }).then(function (res) {
        if (res.error || !res.data || !res.data.session) return confirmPending();
        return { kind: 'signed-in', session: res.data.session };
      }, function () { return confirmPending(); });
    }
    if (looksLikeJwt(arrival.accessToken) && arrival.refreshToken && liveParam('access_token')) {
      return db().then(function (c) {
        return c.auth.setSession({ access_token: arrival.accessToken, refresh_token: arrival.refreshToken });
      }).then(function (res) {
        if (res.error || !res.data || !res.data.session) return confirmPending();
        return { kind: 'signed-in', session: res.data.session };
      }, function () { return confirmPending(); });
    }
    return Promise.resolve(confirmPending());
  }
  function classifyConfirm(session) {
    if (arrival.tokenHash) return establishConfirm();
    if (looksLikeJwt(arrival.accessToken) && arrival.refreshToken && liveParam('access_token')) return establishConfirm();
    if (session) return { kind: 'signed-in', session: session };
    return establishConfirm();
  }
  function classifyArrival(session) {
    if (arrivalKind() === 'confirm') return classifyConfirm(session);
    // Use the captured token_hash, not liveParam after URL cleanup, so a
    // signed-in device opening ?token_hash=&type=recovery is never treated as
    // a recovery session for the account already on the phone.
    var held = holdRecoveryToken();
    if (held) return held;
    if (recoveryEvent && session) return { kind: 'recovery', session: session };
    if (arrival.type === 'recovery' && session && !arrival.tokenHash && !liveParam('code') && !liveParam('access_token')) {
      return { kind: 'recovery', session: session };
    }
    if (arrival.type === 'recovery') return establishRecovery();
    if (arrival.code) {
      if (session && !liveParam('code')) return { kind: 'signed-in', session: session };
      return invalidRecovery();
    }
    if (session) return { kind: 'signed-in', session: session };
    return { kind: 'none' };
  }
  function isUuid(id) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id || ''));
  }
  // Empty clientId is the signed-in person. A real id is that client, and
  // row level security still decides whether this person can read or write it.
  function explicitOwner(user, clientId) {
    if (!user) return '';
    if (clientId == null || clientId === '') return user.id;
    if (!isUuid(clientId)) return '';
    return String(clientId);
  }
  function shareTableMissing(err) {
    var msg = String((err && (err.message || err.code || err.details || err.hint)) || '');
    return /shared_dashboards|42P01|PGRST205|schema cache|does not exist/i.test(msg);
  }
  function layoutTableMissing(err) {
    var msg = String((err && (err.message || err.code || err.details || err.hint)) || '');
    return /dashboard_layouts|42P01|PGRST205|schema cache|does not exist/i.test(msg);
  }
  function layoutList(cards) {
    var allow = (root.WBDashboard && root.WBDashboard.CARDS) || ['plan', 'workouts', 'strength', 'volume', 'records', 'calendar', 'holds', 'circuit'];
    var seen = {};
    var out = [];
    (cards || []).forEach(function (id) {
      if (allow.indexOf(id) < 0 || seen[id]) return;
      seen[id] = 1;
      out.push(id);
    });
    return out.slice(0, allow.length);
  }
  var TRACK_SET_COLS = 'id,session_id,library_exercise_id,personal_exercise_id,exercise_name,mode,set_number,status,removed,display_unit,planned_reps,planned_reps_min,planned_reps_max,planned_weight_kg,planned_bodyweight,actual_reps,actual_weight_kg,actual_bodyweight,planned_hold_sec,actual_hold_sec,planned_work_sec,actual_work_sec,planned_rest_sec,actual_rest_sec,planned_rounds,actual_rounds,planned_total_sec,actual_total_sec,planned_lap_count,actual_laps,planned_events,actual_events';
  function loadTracking(c, id) {
    var pageSize = 1000;
    var pages = root.WBHistory && root.WBHistory.collectPages;
    if (typeof pages !== 'function') return Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] });
    function page(table, cols, ownerCol) {
      return function (after, size) {
        var q = c.from(table).select(cols).eq(ownerCol, id).order('id', { ascending: true }).limit(size);
        if (table === 'workout_sessions') q = q.in('status', ['completed', 'ended_early']);
        if (table === 'workout_sets') q = q.eq('removed', false);
        if (after) q = q.gt('id', after);
        return q;
      };
    }
    return Promise.all([
      pages(page('workout_sessions', 'id,local_date,started_at,ended_at,workout_name,status,workout_id,program_id,origin', 'client_id'), pageSize),
      pages(page('workout_sets', TRACK_SET_COLS, 'client_id'), pageSize),
      pages(page('personal_exercises', 'id,stable_key', 'user_id'), pageSize)
    ]).then(function (pair) {
      var err = (pair[0] && pair[0].error) || (pair[1] && pair[1].error) || (pair[2] && pair[2].error);
      if (err) {
        var missing = /workout_sets|workout_sessions|personal_exercises|42P01|PGRST205|schema cache/i.test(String(err.message || err.code || err.details || ''));
        return { unavailable: !!missing, error: true, sets: [], sessions: [], exercises: [] };
      }
      return {
        sessions: pair[0].data || [],
        sets: pair[1].data || [],
        exercises: pair[2].data || []
      };
    });
  }
  function uuidList(ids) {
    var out = [];
    var seen = {};
    var list = Array.isArray(ids) ? ids : [ids];
    list.forEach(function (id) {
      var s = String(id || '');
      if (!isUuid(s) || seen[s]) return;
      seen[s] = 1;
      out.push(s);
    });
    return out;
  }
  function pagedRows(c, table, cols, filter) {
    var pages = root.WBHistory && root.WBHistory.collectPages;
    if (typeof pages !== 'function') {
      var q = filter(c.from(table).select(cols).limit(1000), null);
      return q.then(function (res) {
        if (!res || res.error) return { data: null, error: (res && res.error) || { message: 'read failed' } };
        return { data: res.data || [], error: null };
      });
    }
    return pages(function (after, size) {
      var query = c.from(table).select(cols).order('id', { ascending: true }).limit(size);
      query = filter(query, after);
      if (after) query = query.gt('id', after);
      return query;
    }, 1000);
  }
  function loadSchedule(c, id) {
    var pageSize = 1000;
    var pages = root.WBHistory && root.WBHistory.collectPages;
    if (typeof pages !== 'function') return Promise.resolve({ unavailable: true, entries: [] });
    function fetchPage(after, size) {
      var q = c.from('program_entries')
        .select('id,local_id,owner_id,workout_local_id,day,presence,updated_at')
        .eq('owner_id', id)
        .order('id', { ascending: true })
        .limit(size);
      if (after) q = q.gt('id', after);
      return q;
    }
    return pages(fetchPage, pageSize).then(function (page) {
      if (!page || page.error) {
        var err = page && page.error;
        var missing = /program_entries|42P01|PGRST205|schema cache/i.test(String(err && (err.message || err.code || err.details) || ''));
        return { unavailable: !!missing || !page, entries: [] };
      }
      return { entries: page.data || [] };
    });
  }
  function signedUser() {
    return db().then(function (c) {
      return c.auth.getSession().then(function (res) {
        var user = userOf(res && res.data && res.data.session);
        return { c: c, user: user && isUuid(user.id) ? user : null };
      });
    });
  }
  var api = {
    session: function () {
      return db().then(function (c) { return c.auth.getSession(); }).then(function (res) {
        if (res.error) throw res.error;
        return res.data.session || null;
      });
    },
    // getSession can hand back a saved sign-in whose access token has already expired.
    // Refresh that before a workout sync, so an expired token is not reported as offline.
    freshSession: function () {
      return api.session().then(function (session) {
        if (!session || !sessionExpired(session)) return session;
        return db().then(function (c) {
          if (!c.auth.refreshSession) return session;
          return c.auth.refreshSession().then(function (again) {
            if (again.error) {
              var failed = new Error((again.error && again.error.message) || 'Sign in again');
              if (/failed to fetch|network|timeout|load failed/i.test(failed.message)) failed.offline = true;
              else failed.auth = true;
              throw failed;
            }
            return (again.data && again.data.session) || null;
          });
        });
      });
    },
    onAuth: function (fn) {
      if (typeof fn === 'function') authWatchers.push(fn);
    },
    signUp: function (email, password, captchaToken, inviteCode, trial) {
      return db().then(function (c) {
        // type=signup survives the verify redirect, so a confirm link is not
        // read as a password reset. The reset email keeps REDIRECT unchanged.
        var trialOn = !!(trial && (trial === true || trial.trial === true));
        var trialPlan = trial && (trial.trialPlan || trial.plan);
        if (trialPlan !== 'trainer' && trialPlan !== 'master_trainer') trialPlan = '';
        var options = { emailRedirectTo: REDIRECT + '?type=signup' };
        if (trialOn) {
          options.emailRedirectTo += '&trial=1';
          if (trialPlan) options.emailRedirectTo += '&plan=' + trialPlan;
        }
        if (captchaToken) options.captchaToken = captchaToken;
        // Trial sign-up stores the offer on the auth user so a confirm link
        // opened on another tab or device still returns to the trial picker.
        // Invite codes stay on the non-trial path only.
        if (trialOn) {
          options.data = { trial_offer: true };
          if (trialPlan) options.data.trial_plan = trialPlan;
        } else {
          // The code is stored on the new auth user so a database trigger can
          // link the trainer before email confirmation or admin approval.
          var code = root.WBInvites ? root.WBInvites.normalizeCode(inviteCode) : '';
          if (root.WBInvites && root.WBInvites.codeIsWellFormed(code)) options.data = { invite_code: code };
        }
        return c.auth.signUp({ email: email, password: password, options: options });
      }).then(function (res) {
        if (res.error) throw res.error;
        return { session: res.data.session || null, needsConfirmation: !res.data.session };
      });
    },
    // Drop a code saved at sign-up once it has been applied or rejected.
    // No metadata means there is nothing to clear, so tests never touch the network.
    forgetInviteCode: function () {
      return api.session().then(function (session) {
        var user = session && session.user;
        var meta = user && (user.user_metadata || user.raw_user_meta_data);
        if (!meta || !meta.invite_code) return false;
        return db().then(function (c) {
          return c.auth.updateUser({ data: { invite_code: '' } });
        }).then(function (res) {
          if (res.error) throw res.error;
          try { if (user.user_metadata) user.user_metadata.invite_code = ''; } catch (e) {}
          return true;
        });
      });
    },
    // Drop the trial offer once a plan is active, so a later visit is not
    // sent back to the trial picker. No metadata means tests skip the network.
    forgetTrialOffer: function () {
      return api.session().then(function (session) {
        var user = session && session.user;
        var meta = user && (user.user_metadata || user.raw_user_meta_data);
        if (!meta || (meta.trial_offer !== true && meta.trial_offer !== 'true' && !meta.trial_plan)) return false;
        return db().then(function (c) {
          return c.auth.updateUser({ data: { trial_offer: false, trial_plan: '' } });
        }).then(function (res) {
          if (res.error) throw res.error;
          try {
            if (user.user_metadata) {
              user.user_metadata.trial_offer = false;
              user.user_metadata.trial_plan = '';
            }
          } catch (e) {}
          return true;
        });
      });
    },
    signIn: function (email, password, captchaToken) {
      return db().then(function (c) {
        var credentials = { email: email, password: password };
        if (captchaToken) credentials.options = { captchaToken: captchaToken };
        return c.auth.signInWithPassword(credentials);
      }).then(function (res) {
        if (res.error) throw res.error;
        return res.data.session || null;
      });
    },
    signOut: function () {
      syncExerciseImageUser('');
      return db().then(function (c) { return c.auth.signOut(); }).then(function (res) {
        if (res.error) throw res.error;
      });
    },
    // Same redirect as email confirmation. coachtrainerapp.com/** is already allowed.
    requestPasswordReset: function (email, captchaToken) {
      return db().then(function (c) {
        var options = { redirectTo: REDIRECT };
        if (captchaToken) options.captchaToken = captchaToken;
        return c.auth.resetPasswordForEmail(String(email || '').trim(), options);
      }).then(function (res) {
        if (res.error) throw res.error;
        return true;
      });
    },
    updatePassword: function (password) {
      return db().then(function (c) {
        return c.auth.updateUser({ password: password });
      }).then(function (res) {
        if (res.error) throw authFail(res.error, 'Could not update the password.');
        return true;
      });
    },
    heldRecovery: function () {
      return recoveryHoldActive() ? heldRecoveryHash : '';
    },
    dropHeldRecovery: function () {
      heldRecoveryHash = '';
      arrival.tokenHash = '';
    },
    recoveryExchanged: function () {
      return !!recoveryTokenExchanged;
    },
    recoveryHoldsToken: function () {
      return arrival.type === 'recovery' && !!arrival.tokenHash && !recoveryTokenExchanged;
    },
    // Exchange the held recovery token only when the user submits a new password.
    exchangeHeldRecovery: function () {
      if (recoveryTokenExchanged) {
        return api.session().then(function (session) {
          if (!session) throw authFail({ code: 'otp_expired', message: 'This reset link is invalid or has expired.' });
          return session;
        });
      }
      var hash = heldRecoveryHash || (arrival.type === 'recovery' ? arrival.tokenHash : '');
      if (!hash) return Promise.reject(authFail({ code: 'otp_expired', message: 'This reset link is invalid or has expired.' }));
      return db().then(function (c) {
        return c.auth.verifyOtp({ type: 'recovery', token_hash: hash });
      }).then(function (res) {
        if (res.error || !res.data || !res.data.session) {
          throw authFail(res.error || { code: 'otp_expired', message: 'This reset link is invalid or has expired.' });
        }
        heldRecoveryHash = '';
        recoveryTokenExchanged = true;
        recoveryEvent = true;
        return res.data.session;
      }, function (err) {
        throw authFail(err, 'Could not check your reset link. Try again.');
      });
    },
    // Public site key only. Empty means the sign-in screens skip Turnstile.
    TURNSTILE_SITE_KEY: TURNSTILE_SITE_KEY,
    // '', 'recovery', 'code', or 'error'. A confirm-email link is not one of these.
    recoveryArrival: function () {
      var kind = arrivalKind();
      return kind === 'confirm' ? '' : kind;
    },
    confirmArrival: function () { return arrivalKind() === 'confirm' ? 'confirm' : ''; },
    // Classify the link after the client has had a chance to read it.
    // 'recovery' shows the new-password form, 'signed-in' is an email
    // confirmation (or other non-recovery code), 'invalid' is an expired link.
    consumeAuthCallback: function () {
      if (arrivalKind() === 'error') return Promise.resolve(invalidRecovery());
      return api.session().then(function (session) {
        return classifyArrival(session);
      }, function () {
        if (arrivalKind() === 'confirm') return establishConfirm();
        var held = holdRecoveryToken();
        if (held) return held;
        if (arrival.type === 'recovery') return establishRecovery();
        if (arrival.code || arrivalKind() === 'error') return invalidRecovery();
        return { kind: 'none' };
      });
    },
    profile: function () {
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) return null;
          return loadProfileRow(c, user).then(function (row) { return withAccessMode(c, row); });
        });
      });
    },
    saveProfile: function (fields) {
      fields = fields || {};
      var row = {
        display_name: fields.display_name || null,
        online_only: !!fields.online_only,
        bio: fields.bio || null
      };
      // City and state are no longer typed on the profile. Leave any older
      // values in place. The public place comes from the service pin.
      if (fields.city) row.city = fields.city;
      if (fields.state) row.state = fields.state;
      if (fields.avatar_path) row.avatar_path = fields.avatar_path;
      var listing = null;
      if (Object.prototype.hasOwnProperty.call(fields, 'listed') || Object.prototype.hasOwnProperty.call(fields, 'service_type')) {
        listing = {
          listed: !!fields.listed,
          service_type: fields.service_type || null
        };
      }
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          function write(extra) {
            var payload = {};
            Object.keys(row).forEach(function (key) { payload[key] = row[key]; });
            if (extra) {
              payload.listed = extra.listed;
              payload.service_type = extra.service_type;
            }
            function save(columns) {
              return c.from('profiles').update(payload).eq('id', user.id).select(columns).single();
            }
            // Return banned_at with the saved row so the ban flag comes straight
            // from the database. Older databases without banned_at: save again
            // returning PROFILE_FULL only.
            return save(PROFILE_FULL + ',banned_at').then(function (saved) {
              if (saved.error && bannedAtColumnMissing(saved.error)) return save(PROFILE_FULL);
              return saved;
            }).then(function (saved) {
              if (saved.error) throw saved.error;
              return withVerified(c, user.id, withReady(saved.data, true)).then(function (ready) {
                return withAccess(c, user.id, ready);
              }).then(function (ready) {
                return withListing(c, user.id, ready);
              });
            });
          }
          return write(listing).then(function (saved) { return saved; }, function (err) {
            if (listing && !listing.listed && profileColumnMissing(err)) return write(null);
            throw err;
          });
        });
          }).then(function (saved) {
        kickGoogleCalendar();
        return saved;
      }, function (err) { throw profileSaveError(err); });
    },
    uploadAvatar: function (blob) {
      if (!blob) return Promise.reject(new Error('Choose a photo.'));
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          var path = user.id + '/avatar.jpg';
          return c.storage.from('avatars').upload(path, blob, {
            upsert: true,
            contentType: 'image/jpeg',
            cacheControl: '3600'
          }).then(function (up) {
            if (up.error) throw up.error;
            forgetAvatar(path);
            return path;
          });
        });
      }).then(function (path) { return path; }, function (err) { throw profileSaveError(err); });
    },
    clientInfo: function (clientId) {
      var cols = 'birthday,sex,height_cm,weight_kg,goals,goals_other';
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) return null;
          var owner = explicitOwner(user, clientId);
          if (!owner) throw new Error('Could not load client info.');
          return c.from('client_info').select(cols).eq('user_id', owner).limit(1);
        });
      }).then(function (res) {
        if (!res) return null;
        if (res.error) throw clientInfoError(res.error);
        var rows = res.data || [];
        return rows.length ? rows[0] : null;
      });
    },
    saveClientInfo: function (fields) {
      fields = fields || {};
      var part = fields.part;
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          var row = { user_id: user.id };
          if (part !== 'goals') {
            row.birthday = fields.birthday || null;
            row.sex = fields.sex || null;
            row.height_cm = fields.heightCm == null || fields.heightCm === '' ? null : fields.heightCm;
            row.weight_kg = fields.weightKg == null || fields.weightKg === '' ? null : fields.weightKg;
          }
          if (part !== 'metrics') {
            row.goals = Array.isArray(fields.goals) ? fields.goals : [];
            row.goals_other = fields.goalsOther || null;
          }
          return c.from('client_info').upsert(row, { onConflict: 'user_id' }).select('birthday,sex,height_cm,weight_kg,goals,goals_other');
        });
      }).then(function (res) {
        if (res.error) throw clientInfoError(res.error);
        var rows = res.data || [];
        return rows.length ? rows[0] : null;
      });
    },
    trainerSaveClientInfo: function (clientId, fields) {
      fields = fields || {};
      if (!isUuid(clientId)) return Promise.reject(new Error('Could not save client info.'));
      var payload = {};
      if (Object.prototype.hasOwnProperty.call(fields, 'height_cm')) {
        payload.height_cm = fields.height_cm == null || fields.height_cm === '' ? null : fields.height_cm;
      }
      if (Object.prototype.hasOwnProperty.call(fields, 'weight_kg')) {
        payload.weight_kg = fields.weight_kg == null || fields.weight_kg === '' ? null : fields.weight_kg;
      }
      if (Object.prototype.hasOwnProperty.call(fields, 'goals')) {
        payload.goals = Array.isArray(fields.goals) ? fields.goals : [];
      }
      if (Object.prototype.hasOwnProperty.call(fields, 'goals_other')) {
        payload.goals_other = fields.goals_other || null;
      }
      return db().then(function (c) {
        return c.rpc('trainer_save_client_info', { p_client: clientId, p_fields: payload });
      }).then(function (res) {
        if (res.error) throw clientInfoError(res.error);
        return res.data || null;
      });
    },
    deleteClientInfo: function () {
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          return c.from('client_info').delete().eq('user_id', user.id);
        });
      }).then(function (res) {
        if (res && res.error) throw clientInfoError(res.error);
        return null;
      });
    },
    biometrics: function (clientId) {
      var cols = 'saved_at,resting_hr,resting_position,recovery_hr,recovery_method,recovery_other,hrv,hrv_unit,hrv_lfhf,vo2,vo2_unit,vo2_note,body_fat,body_fat_method,lean_mass,lean_unit,goal_mass,goal_unit,goal_direction,goal_kind,goal_body_fat,goal_lean_mass,waist,hip,girth_unit,systolic,diastolic,snapshot_weight,snapshot_weight_unit';
      var colsLegacy = 'saved_at,resting_hr,resting_position,recovery_hr,recovery_method,recovery_other,hrv,hrv_unit,hrv_lfhf,vo2,vo2_unit,vo2_note,body_fat,body_fat_method,lean_mass,lean_unit,goal_mass,goal_unit,goal_direction,goal_kind,waist,hip,girth_unit,systolic,diastolic,snapshot_weight,snapshot_weight_unit';
      function missingGoalCols(err) {
        var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
        return /goal_body_fat|goal_lean_mass/i.test(msg) && (/42703|PGRST204|schema cache|does not exist|could not find/i.test(msg));
      }
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) return null;
          var owner = explicitOwner(user, clientId);
          if (!owner) throw new Error('Could not load client info.');
          function read(selectCols) {
            return c.from('biometrics_entries').select(selectCols).eq('user_id', owner).order('saved_at', { ascending: false }).limit(1);
          }
          return read(cols).then(function (got) {
            if (got && got.error && missingGoalCols(got.error)) return read(colsLegacy);
            return got;
          });
        });
      }).then(function (res) {
        if (!res) return null;
        if (res.error) throw res.error;
        var rows = res.data || [];
        return rows.length ? rows[0] : null;
      });
    },
    saveBiometrics: function (fields, clientId) {
      fields = fields || {};
      var cols = 'saved_at,resting_hr,resting_position,recovery_hr,recovery_method,recovery_other,hrv,hrv_unit,hrv_lfhf,vo2,vo2_unit,vo2_note,body_fat,body_fat_method,lean_mass,lean_unit,goal_mass,goal_unit,goal_direction,goal_kind,goal_body_fat,goal_lean_mass,waist,hip,girth_unit,systolic,diastolic,snapshot_weight,snapshot_weight_unit';
      var colsLegacy = 'saved_at,resting_hr,resting_position,recovery_hr,recovery_method,recovery_other,hrv,hrv_unit,hrv_lfhf,vo2,vo2_unit,vo2_note,body_fat,body_fat_method,lean_mass,lean_unit,goal_mass,goal_unit,goal_direction,goal_kind,waist,hip,girth_unit,systolic,diastolic,snapshot_weight,snapshot_weight_unit';
      function missingGoalCols(err) {
        var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
        return /goal_body_fat|goal_lean_mass/i.test(msg) && (/42703|PGRST204|schema cache|does not exist|could not find/i.test(msg));
      }
      function rowOf(owner, userId, withGoals) {
        var row = {
          user_id: owner,
          saved_by: userId,
          resting_hr: fields.restingHr == null ? null : fields.restingHr,
          resting_position: fields.restingPosition || null,
          recovery_hr: fields.recoveryHr == null ? null : fields.recoveryHr,
          recovery_method: fields.recoveryMethod || null,
          recovery_other: fields.recoveryOther || null,
          hrv: fields.hrv == null ? null : fields.hrv,
          hrv_unit: fields.hrvUnit || null,
          hrv_lfhf: fields.hrvLfhf == null ? null : fields.hrvLfhf,
          vo2: fields.vo2 == null ? null : fields.vo2,
          vo2_unit: fields.vo2Unit || null,
          vo2_note: fields.vo2Note || null,
          body_fat: fields.bodyFat == null ? null : fields.bodyFat,
          body_fat_method: fields.bodyFatMethod || null,
          lean_mass: fields.leanMass == null ? null : fields.leanMass,
          lean_unit: fields.leanUnit || null,
          goal_mass: fields.goalMass == null ? null : fields.goalMass,
          goal_unit: fields.goalUnit || null,
          goal_direction: fields.goalDirection || null,
          goal_kind: fields.goalKind || null,
          waist: fields.waist == null ? null : fields.waist,
          hip: fields.hip == null ? null : fields.hip,
          girth_unit: fields.girthUnit || null,
          systolic: fields.systolic == null ? null : fields.systolic,
          diastolic: fields.diastolic == null ? null : fields.diastolic,
          snapshot_weight: fields.snapshotWeight == null ? null : fields.snapshotWeight,
          snapshot_weight_unit: fields.snapshotWeightUnit || null
        };
        if (withGoals) {
          row.goal_body_fat = fields.goalBodyFat == null ? null : fields.goalBodyFat;
          row.goal_lean_mass = fields.goalLeanMass == null ? null : fields.goalLeanMass;
        }
        return row;
      }
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          var owner = explicitOwner(user, clientId);
          if (!owner) throw new Error('Could not save biometrics.');
          return c.from('biometrics_entries').insert(rowOf(owner, user.id, true)).select(cols).then(function (got) {
            if (got && got.error && missingGoalCols(got.error)) {
              return c.from('biometrics_entries').insert(rowOf(owner, user.id, false)).select(colsLegacy);
            }
            return got;
          });
        });
      }).then(function (res) {
        if (res.error) throw new Error('Could not save biometrics.');
        var rows = res.data || [];
        return rows.length ? rows[0] : null;
      });
    },
    avatarUrl: function (path) {
      path = String(path || '');
      if (!path) return Promise.resolve('');
      var known = avatarLookup(path);
      if (known != null) return Promise.resolve(known);
      if (avatarFlight[path]) return avatarFlight[path];
      var job = db().then(function (c) {
        return c.storage.from('avatars').createSignedUrl(path, 60 * 60);
      }).then(function (res) {
        var url = (!res || res.error || !res.data) ? '' : (res.data.signedUrl || res.data.signedURL || '');
        rememberAvatar(path, url);
        delete avatarFlight[path];
        return url;
      }, function () {
        rememberAvatar(path, '');
        delete avatarFlight[path];
        return '';
      });
      avatarFlight[path] = job;
      return job;
    },
    avatarUrlSync: function (path) {
      var known = avatarLookup(String(path || ''));
      return known == null ? '' : known;
    },
    avatarKnown: function (path) {
      return avatarLookup(String(path || '')) != null;
    },
    avatarUrls: function (paths) {
      var list = [];
      var seen = {};
      (Array.isArray(paths) ? paths : []).forEach(function (path) {
        path = String(path || '');
        if (!path || seen[path]) return;
        seen[path] = true;
        list.push(path);
      });
      if (!list.length) return Promise.resolve({});
      function snapshot() {
        var out = {};
        list.forEach(function (path) {
          var known = avatarLookup(path);
          out[path] = known == null ? '' : known;
        });
        return out;
      }
      var missing = [];
      var pending = [];
      list.forEach(function (path) {
        if (avatarLookup(path) != null) return;
        if (avatarFlight[path]) pending.push(avatarFlight[path]);
        else missing.push(path);
      });
      if (!missing.length) {
        return Promise.all(pending).then(snapshot, snapshot);
      }
      var warmed = {};
      function rememberOne(path, url) {
        warmed[path] = url || '';
        rememberAvatar(path, url);
      }
      function signOne(store, path) {
        return store.createSignedUrl(path, 60 * 60).then(function (res) {
          var url = (!res || res.error || !res.data) ? '' : (res.data.signedUrl || res.data.signedURL || '');
          rememberOne(path, url);
          return url;
        }, function () {
          rememberOne(path, '');
          return '';
        });
      }
      function signEach(store, chunk) {
        return Promise.all(chunk.map(function (path) { return signOne(store, path); }));
      }
      function signChunk(store, chunk) {
        if (typeof store.createSignedUrls !== 'function') return signEach(store, chunk);
        return store.createSignedUrls(chunk, 60 * 60).then(function (signed) {
          if (!signed || signed.error || !Array.isArray(signed.data)) return signEach(store, chunk);
          var rows = signed.data;
          var byPath = {};
          rows.forEach(function (row) {
            if (row && row.path) byPath[row.path] = row;
          });
          chunk.forEach(function (path, i) {
            var row = byPath[path] || rows[i] || {};
            var url = (!row || row.error) ? '' : (row.signedUrl || row.signedURL || '');
            rememberOne(path, url);
          });
        }, function () {
          return signEach(store, chunk);
        });
      }
      var job = db().then(function (c) {
        var store = c.storage.from('avatars');
        var chunks = [];
        var size = 1000;
        for (var i = 0; i < missing.length; i += size) chunks.push(missing.slice(i, i + size));
        return chunks.reduce(function (prev, chunk) {
          return prev.then(function () { return signChunk(store, chunk); });
        }, Promise.resolve());
      }).then(function () {}, function () {
        missing.forEach(function (path) {
          if (!Object.prototype.hasOwnProperty.call(warmed, path)) rememberOne(path, '');
        });
      });
      missing.forEach(function (path) {
        var pathJob = job.then(function () {
          var known = avatarLookup(path);
          if (avatarFlight[path] === pathJob) delete avatarFlight[path];
          return known == null ? '' : known;
        }, function () {
          if (avatarFlight[path] === pathJob) delete avatarFlight[path];
          return '';
        });
        avatarFlight[path] = pathJob;
      });
      return Promise.all(pending.concat([job])).then(snapshot, function () {
        missing.forEach(function (path) { delete avatarFlight[path]; });
        return snapshot();
      });
    },
    forgetAvatarUrl: function (path) { forgetAvatar(path); },
    uploadExerciseImage: function (imageId, blob) {
      if (!blob) return Promise.reject(new Error('Choose an image.'));
      imageId = cleanExerciseImageId(imageId);
      if (!imageId) return Promise.reject(new Error('Could not save the image.'));
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          syncExerciseImageUser(user.id);
          var ext = exerciseImageExt(blob);
          var path = exerciseImageObjectPath(user.id, imageId, ext);
          return c.storage.from(EXERCISE_IMAGE_BUCKET).upload(path, blob, {
            upsert: true,
            contentType: exerciseImageContentType(ext),
            cacheControl: '3600'
          }).then(function (up) {
            if (up.error) throw up.error;
            forgetExerciseImage(path);
            return path;
          });
        });
      }).then(function (path) { return path; }, function (err) { throw exerciseImageError(err); });
    },
    exerciseImageUrl: function (path) {
      path = String(path || '');
      if (!path) return Promise.resolve('');
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          var user = userOf(res && res.data && res.data.session);
          syncExerciseImageUser(user ? user.id : '');
          var known = exerciseImageLookup(path);
          if (known != null) return known;
          if (exerciseImageFlight[path]) return exerciseImageFlight[path];
          var epoch = exerciseImageEpoch;
          var userId = exerciseImageUser;
          var job = c.storage.from(EXERCISE_IMAGE_BUCKET).createSignedUrl(path, EXERCISE_IMAGE_SIGN_SEC).then(function (signed) {
            var url = signedUrlOf(signed);
            rememberExerciseImage(path, url, epoch, userId);
            clearExerciseImageFlight(path, job, epoch, userId);
            return url;
          }, function () {
            rememberExerciseImage(path, '', epoch, userId);
            clearExerciseImageFlight(path, job, epoch, userId);
            return '';
          });
          exerciseImageFlight[path] = job;
          return job;
        });
      });
    },
    exerciseImageUrlSync: function (path) {
      var known = exerciseImageLookup(String(path || ''));
      return known == null ? '' : known;
    },
    exerciseImageKnown: function (path) {
      return exerciseImageLookup(String(path || '')) != null;
    },
    warmExerciseImageUrls: function (paths) {
      var list = [];
      var seen = {};
      (Array.isArray(paths) ? paths : []).forEach(function (path) {
        path = String(path || '');
        if (!path || seen[path]) return;
        seen[path] = true;
        list.push(path);
      });
      if (!list.length) return Promise.resolve({});
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          var user = userOf(res && res.data && res.data.session);
          syncExerciseImageUser(user ? user.id : '');
          var missing = list.filter(function (path) { return exerciseImageLookup(path) == null && !exerciseImageFlight[path]; });
          var pending = list.filter(function (path) { return exerciseImageFlight[path]; }).map(function (path) {
            return exerciseImageFlight[path];
          });
          var job = Promise.resolve();
          var epoch = exerciseImageEpoch;
          var userId = exerciseImageUser;
          var warmedUrls = {};
          if (missing.length) {
            var store = c.storage.from(EXERCISE_IMAGE_BUCKET);
            if (typeof store.createSignedUrls === 'function') {
              job = store.createSignedUrls(missing, EXERCISE_IMAGE_SIGN_SEC).then(function (signed) {
                var rows = (signed && signed.data) || [];
                var byPath = {};
                rows.forEach(function (row) {
                  if (row && row.path) byPath[row.path] = row.signedUrl || row.signedURL || '';
                });
                missing.forEach(function (path, i) {
                  var row = rows[i] || {};
                  var url = byPath[path] || row.signedUrl || row.signedURL || '';
                  if (signed && signed.error) url = '';
                  warmedUrls[path] = url;
                  rememberExerciseImage(path, url, epoch, userId);
                });
              }, function () {
                missing.forEach(function (path) {
                  warmedUrls[path] = '';
                  rememberExerciseImage(path, '', epoch, userId);
                });
              });
            } else {
              job = Promise.all(missing.map(function (path) {
                return store.createSignedUrl(path, EXERCISE_IMAGE_SIGN_SEC).then(function (signed) {
                  var url = signedUrlOf(signed);
                  warmedUrls[path] = url;
                  rememberExerciseImage(path, url, epoch, userId);
                  return url;
                }, function () {
                  warmedUrls[path] = '';
                  rememberExerciseImage(path, '', epoch, userId);
                  return '';
                });
              }));
            }
            missing.forEach(function (path) {
              var pathJob = job.then(function () {
                var url = Object.prototype.hasOwnProperty.call(warmedUrls, path) ? warmedUrls[path] : '';
                clearExerciseImageFlight(path, pathJob, epoch, userId);
                return url || '';
              });
              exerciseImageFlight[path] = pathJob;
            });
          }
          return Promise.all(pending.concat(job ? [job] : [])).then(function () {
            var out = {};
            list.forEach(function (path) {
              var known = exerciseImageLookup(path);
              out[path] = known == null ? '' : known;
            });
            return out;
          });
        });
      });
    },
    deleteExerciseImage: function (path) {
      var paths = Array.isArray(path) ? path : [path];
      paths = paths.map(function (item) { return String(item || ''); }).filter(Boolean);
      if (!paths.length) return Promise.resolve([]);
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          syncExerciseImageUser(user.id);
          return c.storage.from(EXERCISE_IMAGE_BUCKET).remove(paths).then(function (removed) {
            if (removed.error) throw removed.error;
            paths.forEach(function (item) { forgetExerciseImage(item); });
            return paths;
          });
        });
      }).then(function (done) { return done; }, function (err) { throw exerciseImageError(err); });
    },
    forgetExerciseImageUrl: function (path) { forgetExerciseImage(path); },
    myVerifications: function () {
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) return [];
          return c.from('verification_requests')
            .select('id,cert_body,cert_number,expires_on,status,admin_note,created_at,reviewed_at')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });
        });
      }).then(function (res) {
        if (Array.isArray(res)) return res;
        if (res.error) throw verificationError(res.error);
        return res.data || [];
      }, function (err) { throw verificationError(err); });
    },
    submitVerification: function (fields) {
      fields = fields || {};
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          return c.from('verification_requests').insert({
            user_id: user.id,
            cert_body: fields.cert_body,
            cert_number: fields.cert_number,
            expires_on: fields.expires_on,
            status: 'pending'
          }).select('id,cert_body,cert_number,expires_on,status,admin_note,created_at,reviewed_at').single();
        });
      }).then(function (res) {
        if (res.error) throw verificationError(res.error);
        return res.data;
      }, function (err) { throw verificationError(err); });
    },
    verificationQueue: function () {
      return db().then(function (c) {
        return c.rpc('admin_verification_queue').order('created_at', { ascending: true });
      }).then(function (res) {
        if (res.error) throw verificationError(res.error);
        return res.data || [];
      }, function (err) { throw verificationError(err); });
    },
    // Approval removed: a linked, unpaid Enthusiast becomes a Free Client.
    joinAsFreeClient: function () {
      return db().then(function (c) {
        return c.rpc('join_as_free_client');
      }).then(function (res) {
        if (res.error) throw new Error(String(res.error.message || 'Could not join as a Free Client.'));
        return res.data || {};
      });
    },
    accessMode: function () {
      return db().then(function (c) { return readAccessMode(c); }).then(function (mode) {
        if (!mode || mode.failed) return { full_access: false, can_join_free_client: false };
        return mode;
      });
    },
    // Create account: ask before any account exists. Resolves ok, notFound, used, canceled, expired, or cap.
    // If the live database does not have invite_check yet, or cannot be reached, it resolves ok and sign-up carries on as before.
    checkInvite: function (code) {
      return db().then(function (c) {
        return c.rpc('invite_check', { p_code: code });
      }).then(function (res) {
        if (res.error || typeof res.data !== 'string') return 'ok';
        return res.data;
      }, function () { return 'ok'; });
    },
    publicProfile: function (id) {
      if (!isUuid(id)) return Promise.resolve(null);
      return db().then(function (c) {
        return c.rpc('public_profile', { p_id: id });
      }).then(function (res) {
        if (!res || res.error || res.data == null) return null;
        return res.data;
      }, function () { return null; });
    },
    hubPosts: function () {
      var cols = 'id,title,body,created_at,updated_at,activity_at,author_name,author_role,author_verified,author_avatar_path,reply_count,reported,mine';
      function load(selectCols) {
        return db().then(function (c) {
          return c.from('hub_feed').select(selectCols).order('activity_at', { ascending: false }).limit(200);
        });
      }
      function feedCols(withWelcome, withAuthor) {
        var selectCols = cols;
        if (withWelcome) selectCols += ',welcome_pinned_at';
        if (withAuthor) selectCols += ',author_id';
        return selectCols;
      }
      function missingHubCol(err) {
        return /welcome_pinned_at|author_id|schema cache|could not find|PGRST204/i.test(String((err && (err.message || err.code)) || ''));
      }
      // Also fetch the Welcome pin itself, so it still reaches the feed (and
      // can be pinned with its unread badge) when 200 newer posts push it out
      // of the recent slice. If this extra read fails, keep the recent feed.
      function loadPinned(selectCols) {
        return db().then(function (c) {
          return c.from('hub_feed').select(selectCols).not('welcome_pinned_at', 'is', null);
        }).then(function (res) { return res; }, function () { return null; });
      }
      function loadRecent(selectCols) {
        return Promise.all([load(selectCols), loadPinned(selectCols)]).then(function (pair) {
          var res = pair[0];
          var pin = pair[1];
          if (!res || res.error || !pin || pin.error || !Array.isArray(pin.data) || !pin.data.length) return res;
          var rows = (res.data || []).slice();
          var seen = {};
          rows.forEach(function (row) { if (row && row.id != null) seen[String(row.id)] = true; });
          pin.data.forEach(function (row) {
            if (!row || row.id == null || seen[String(row.id)]) return;
            seen[String(row.id)] = true;
            rows.push(row);
          });
          return { data: rows, error: null };
        });
      }
      return loadRecent(feedCols(true, true)).then(function (res) {
        if (res && res.error && missingHubCol(res.error)) {
          var msg = String((res.error && (res.error.message || res.error.code)) || '');
          if (/author_id/i.test(msg) && !/welcome_pinned_at/i.test(msg)) return loadRecent(feedCols(true, false));
          if (/welcome_pinned_at/i.test(msg) && !/author_id/i.test(msg)) return load(feedCols(false, true));
          return load(cols);
        }
        return res;
      }).then(function (res) {
        if (res && res.error && missingHubCol(res.error)) return load(cols);
        return res;
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return (res.data || []).map(hubPostRow);
      }, function (err) { throw hubError(err); });
    },
    hubPost: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That post is not available.'));
      var cols = 'id,title,body,created_at,updated_at,activity_at,author_name,author_role,author_verified,author_avatar_path,reply_count,reported,mine';
      var replyCols = 'id,post_id,body,created_at,updated_at,author_name,author_role,author_verified,author_avatar_path,reported,mine';
      function load(selectCols, replySelect) {
        return db().then(function (c) {
          return Promise.all([
            c.from('hub_feed').select(selectCols).eq('id', id).maybeSingle(),
            c.from('hub_reply_feed').select(replySelect || replyCols).eq('post_id', id).order('created_at', { ascending: true })
          ]);
        });
      }
      function missingHubCol(err) {
        return /welcome_pinned_at|author_id|schema cache|could not find|PGRST204/i.test(String((err && (err.message || err.code)) || ''));
      }
      return load(cols + ',welcome_pinned_at,author_id', replyCols + ',author_id').then(function (pair) {
        var postRes = pair[0];
        var replyRes = pair[1];
        var err = (postRes && postRes.error) || (replyRes && replyRes.error);
        if (err && missingHubCol(err)) {
          var msg = String((err && (err.message || err.code)) || '');
          if (/author_id/i.test(msg) && !/welcome_pinned_at/i.test(msg)) {
            return load(cols + ',welcome_pinned_at', replyCols);
          }
          if (/welcome_pinned_at/i.test(msg) && !/author_id/i.test(msg)) {
            return load(cols + ',author_id', replyCols + ',author_id');
          }
          return load(cols, replyCols);
        }
        return pair;
      }).then(function (pair) {
        var postRes = pair[0];
        var replyRes = pair[1];
        var err = (postRes && postRes.error) || (replyRes && replyRes.error);
        if (err && /welcome_pinned_at|author_id|schema cache|could not find|PGRST204/i.test(String((err && (err.message || err.code)) || ''))) {
          return load(cols, replyCols);
        }
        return pair;
      }).then(function (pair) {
        var postRes = pair[0], replyRes = pair[1];
        if (postRes.error) throw hubError(postRes.error);
        if (replyRes.error) throw hubError(replyRes.error);
        if (!postRes.data) throw new Error('That post is not available.');
        return { post: hubPostRow(postRes.data), replies: (replyRes.data || []).map(hubReplyRow) };
      }, function (err) { throw hubError(err); });
    },
    hubSavePost: function (row) {
      row = row || {};
      return signedUser().then(function (ctx) {
        if (!ctx.user) throw new Error('Sign in first.');
        if (row.existing) {
          return ctx.c.from('hub_posts').update({ title: row.title, body: row.body }).eq('id', row.id).select('id').single();
        }
        return ctx.c.from('hub_posts').insert({
          id: row.id,
          author_id: ctx.user.id,
          title: row.title,
          body: row.body
        }).select('id').single();
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return res.data;
      }, function (err) { throw hubError(err); });
    },
    hubDeletePost: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That post is not available.'));
      return db().then(function (c) {
        return c.from('hub_posts').delete().eq('id', id);
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return true;
      }, function (err) { throw hubError(err); });
    },
    hubSaveReply: function (row) {
      row = row || {};
      return signedUser().then(function (ctx) {
        if (!ctx.user) throw new Error('Sign in first.');
        if (row.existing) {
          return ctx.c.from('hub_replies').update({ body: row.body }).eq('id', row.id).select('id').single();
        }
        return ctx.c.from('hub_replies').insert({
          id: row.id,
          post_id: row.postId,
          author_id: ctx.user.id,
          body: row.body
        }).select('id').single();
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return res.data;
      }, function (err) { throw hubError(err); });
    },
    hubDeleteReply: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That reply is not available.'));
      return db().then(function (c) {
        return c.from('hub_replies').delete().eq('id', id);
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return true;
      }, function (err) { throw hubError(err); });
    },
    hubReport: function (row) {
      row = row || {};
      return signedUser().then(function (ctx) {
        if (!ctx.user) throw new Error('Sign in first.');
        var payload = { reporter_id: ctx.user.id, post_id: row.postId };
        if (row.replyId) payload.reply_id = row.replyId;
        return ctx.c.from('hub_reports').insert(payload).select('id').single();
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return res.data;
      }, function (err) { throw hubError(err); });
    },
    hubReports: function () {
      return db().then(function (c) {
        return c.from('hub_report_queue').select('id,post_id,reply_id,kind,created_at,title,body,author_name,author_role,author_verified,author_avatar_path,reporter_name,reporter_avatar_path').order('created_at', { ascending: true });
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return (res.data || []).map(hubReportRow);
      }, function (err) { throw hubError(err); });
    },
    hubDismissReport: function (id) {
      if (!id) return Promise.reject(new Error('That report is not available.'));
      return db().then(function (c) {
        return c.from('hub_reports').update({ status: 'dismissed' }).eq('id', id).select('id').single();
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return res.data;
      }, function (err) { throw hubError(err); });
    },
    hubDeleteReported: function (row) {
      row = row || {};
      return db().then(function (c) {
        if (row.kind === 'reply' && row.replyId) return c.from('hub_replies').delete().eq('id', row.replyId);
        if (!row.postId) throw new Error('That post is not available.');
        return c.from('hub_posts').delete().eq('id', row.postId);
      }).then(function (res) {
        if (res.error) throw hubError(res.error);
        return true;
      }, function (err) { throw hubError(err); });
    },
    reviewVerification: function (id, status, note) {
      var patch = { status: status };
      if (status === 'declined') patch.admin_note = note || null;
      if (status === 'approved') patch.admin_note = null;
      return db().then(function (c) {
        return c.from('verification_requests').update(patch).eq('id', id).select('id,status,admin_note,reviewed_at').single();
      }).then(function (res) {
        if (res.error) throw verificationError(res.error);
        return res.data;
      }, function (err) { throw verificationError(err); });
    },
    betaPricing: function () {
      return db().then(function (c) {
        if (!c || !c.rpc) return null;
        return c.rpc('beta_mode_enabled');
      }).then(function (res) {
        if (!res || res.error) return null;
        if (res.data === true || res.data === false) return res.data;
        return null;
      }, function () { return null; });
    },
    betaPricingStatus: function () {
      return db().then(function (c) {
        if (!c || !c.rpc) throw new Error('Beta pricing is not available yet.');
        return c.rpc('beta_pricing_status');
      }).then(function (res) {
        if (!res || res.error) {
          var err = new Error((res && res.error && res.error.message) || 'Beta pricing is not available yet.');
          throw err;
        }
        return res.data || {};
      });
    },
    setBetaMode: function (enabled) {
      var fallback = 'Beta pricing could not be changed.';
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        return c.functions.invoke('set-beta-mode', { body: { enabled: enabled === true } });
      }).then(function (res) {
        if (res && !res.error && res.data && res.data.beta_enabled === enabled) return res.data;
        var message = (res && res.data && res.data.error) || (res && res.error && res.error.message) || fallback;
        throw new Error(message);
      }, function () {
        throw new Error(fallback);
      });
    },
    startCheckout: function (planId) {
      if (checkoutFlight && checkoutFlight.plan === planId) return checkoutFlight.promise;
      var promise = callBilling('create-checkout-session', { plan: planId }, 'Checkout could not be started.');
      checkoutFlight = { plan: planId, promise: promise };
      function clear() {
        if (checkoutFlight && checkoutFlight.promise === promise) checkoutFlight = null;
      }
      promise.then(clear, clear);
      return promise;
    },
    confirmTrialCheckout: function (sessionId) {
      var fallback = 'Checkout could not be confirmed.';
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        return c.functions.invoke('confirm-checkout-session', { body: { session_id: sessionId }, timeout: 20000 });
      }).then(function (res) {
        function withHttp(body, httpStatus) {
          var out = body && typeof body === 'object' ? body : { error: fallback };
          out.httpStatus = httpStatus;
          return out;
        }
        if (res && !res.error) return withHttp(res.data, 200);
        var response = res && (res.response || (res.error && res.error.context));
        var status = response && response.status ? Number(response.status) : 0;
        if (!response || typeof response.clone !== 'function' || typeof response.json !== 'function') {
          return withHttp(res && res.data, status || 502);
        }
        return response.clone().json().then(function (body) {
          return withHttp(body, status || 502);
        }, function () {
          return withHttp(null, status || 502);
        });
      }, function () {
        var err = new Error(fallback);
        err.status = 0;
        throw err;
      });
    },
    startTrialCheckout: function (planId) {
      var fallback = 'Checkout could not be started.';
      var Bill = root.WBBilling;
      if (!Bill || !Bill.trialOutcome) return Promise.reject(new Error(fallback));
      if (planId !== 'trainer' && planId !== 'master_trainer') return Promise.reject(new Error(fallback));
      var flightKey = 'trial:' + planId;
      if (checkoutFlight && checkoutFlight.plan === flightKey) return checkoutFlight.promise;
      var promise = sessionForCheckout(fallback).then(function () {
        return db().then(function (c) {
          if (!c.functions || !c.functions.invoke) throw new Error(fallback);
          return c.functions.invoke('create-checkout-session', { body: { plan: planId, trial: true }, timeout: 20000 });
        }).then(function (res) {
          return billingPayload(res, fallback, Bill.trialOutcome);
        }, function () {
          return Bill.trialOutcome(null, fallback);
        }).then(function (out) {
          if (out && out.code === 'trial_already_used') {
            var used = new Error(out.error || fallback);
            used.code = 'trial_already_used';
            throw used;
          }
          if (out && out.started === true) return out;
          if (out && out.url) return out;
          throw new Error((out && out.error) || fallback);
        });
      });
      checkoutFlight = { plan: flightKey, promise: promise };
      function clear() {
        if (checkoutFlight && checkoutFlight.promise === promise) checkoutFlight = null;
      }
      promise.then(clear, clear);
      return promise;
    },
    openBilling: function () {
      return callBilling('create-portal-session', {}, 'The billing page could not be opened.');
    },
    changePlan: function (planId) {
      var fallback = 'That plan could not be changed.';
      var Bill = root.WBBilling;
      if (!Bill || !Bill.switchOutcome) return Promise.reject(new Error(fallback));
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        return c.functions.invoke('change-subscription', { body: { plan: planId } });
      }).then(function (res) {
        return billingPayload(res, fallback, Bill.switchOutcome);
      }, function () {
        return Bill.switchOutcome(null, fallback);
      }).then(function (out) {
        if (!out || out.error || (out.status !== 'ok' && out.status !== 'payment_failed' && out.status !== 'requires_action')) {
          throw new Error((out && out.error) || fallback);
        }
        return out;
      });
    },
    endTrialNow: function () {
      var fallback = 'That plan could not be changed.';
      var Bill = root.WBBilling;
      if (!Bill || !Bill.switchOutcome) return Promise.reject(new Error(fallback));
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        return c.functions.invoke('change-subscription', { body: { end_trial_now: true } });
      }).then(function (res) {
        return billingPayload(res, fallback, Bill.switchOutcome);
      }, function () {
        return Bill.switchOutcome(null, fallback);
      }).then(function (out) {
        if (!out || out.error || (out.status !== 'ok' && out.status !== 'payment_failed' && out.status !== 'requires_action')) {
          throw new Error((out && out.error) || fallback);
        }
        return out;
      });
    },
    saveIntended: function (planId) {
      if (!Mem.canSelectIntended(planId)) throw new Error('A trainer invite is required for Free Client.');
      return db().then(function (c) {
        return c.auth.getSession().then(function (res) {
          if (res.error) throw res.error;
          var user = userOf(res.data.session);
          if (!user) throw new Error('Sign in first.');
          return ensureProfile(c, user).then(function () {
            return c.from('profiles').update({ intended_plan: planId }).eq('id', user.id).select('id,email,membership,intended_plan').single();
          });
        });
      }).then(function (res) {
        if (res.error) throw res.error;
        return res.data;
      });
    },
    roster: function () { return rpc('invite_roster'); },
    createInvite: function () { return rpc('invite_create'); },
    cancelInvite: function (code) { return rpc('invite_cancel', { p_code: code }); },
    redeemInvite: function (code, share) {
      var withShare = typeof share === 'boolean';
      return db().then(function (c) {
        var args = { p_code: code };
        if (withShare) args.p_share = share;
        return c.rpc('invite_redeem', args).then(function (res) {
          // The live database may still have invite_redeem(text) until the
          // sharing migration is applied. Linking must keep working.
          if (res.error && withShare && shareArgMissing(res.error)) {
            return c.rpc('invite_redeem', { p_code: code }).then(function (again) {
              return { res: again, stored: false };
            }, function (err) {
              throw inviteError(err, { status: 0, statusText: err && err.message });
            });
          }
          return { res: res, stored: withShare && !res.error };
        }, function (err) {
          throw inviteError(err, { status: 0, statusText: err && err.message });
        });
      }).then(function (out) {
        var failed = inviteError(out.res && out.res.error, out.res);
        if (failed) throw failed;
        var data = out.res.data;
        if (out.stored && data && typeof data === 'object') data = Object.assign({}, data, { shareStored: true });
        kickGoogleCalendar();
        return data;
      });
    },
    shareSetting: function () { return shareRpc('share_setting'); },
    setShare: function (on) {
      if (typeof on !== 'boolean') return Promise.reject(new Error('Choose on or off.'));
      return shareRpc('share_set', { p_on: on }).then(function (row) {
        kickGoogleCalendar();
        return row;
      });
    },
    saveTrackedSession: function (payload) {
      if (!payload || !payload.session || !Array.isArray(payload.sets)) return Promise.resolve({ ok: false });
      return db().then(function (c) {
        return c.rpc('tracking_save_session', { p_session: payload.session, p_sets: payload.sets });
      }).then(function (res) {
        if (!res || res.error) return { ok: false };
        return { ok: true, id: res.data || null };
      }, function () { return { ok: false }; });
    },
    pushOwn: function (workouts, sessions, expectedUserId) {
      if (!Array.isArray(workouts) || !Array.isArray(sessions)) {
        return Promise.reject(new Error('Could not read workouts to share.'));
      }
      return api.session().then(function (session) {
        var user = userOf(session);
        if (!user || !isUuid(user.id)) return { skipped: true, reason: 'signed_out' };
        var expected = expectedUserId && isUuid(expectedUserId) ? expectedUserId : user.id;
        return shareRpc('share_push', {
          p_workouts: workouts,
          p_sessions: sessions,
          p_expected_user: expected
        }).then(null, function (err) {
          if (sharePushAuthError(err) || !sharePushFnMissing(err)) throw err;
          return { skipped: true, reason: 'fn_missing' };
        });
      });
    },
    clientStatus: function (clientId) { return shareRpc('share_status', { p_client: clientId }); },
    clientWorkouts: function (clientId) {
      return db().then(function (c) {
        return c.from('own_workouts').select('local_id,name,items,updated_at').eq('owner_id', clientId).order('updated_at', { ascending: false });
      }).then(function (res) {
        if (res.error) throw shareError(res.error);
        if (!Array.isArray(res.data)) throw new Error('Could not load workouts.');
        return res.data.map(function (row) {
          return {
            localId: row.local_id,
            name: row.name,
            items: Array.isArray(row.items) ? row.items : [],
            updatedAt: row.updated_at
          };
        });
      });
    },
    clientSessions: function (clientId) {
      return db().then(function (c) {
        return c.from('own_sessions').select('local_id,workout_id,workout_name,started_at,ended_at,results').eq('owner_id', clientId).order('ended_at', { ascending: false });
      }).then(function (res) {
        if (res.error) throw shareError(res.error);
        if (!Array.isArray(res.data)) throw new Error('Could not load workouts.');
        return res.data.map(function (row) {
          return {
            localId: row.local_id,
            workoutId: row.workout_id || '',
            workoutName: row.workout_name || '',
            startedAt: row.started_at,
            endedAt: row.ended_at,
            results: Array.isArray(row.results) ? row.results : []
          };
        });
      });
    },
    endConnection: function (clientId) {
      return rpc('invite_end', { p_client: clientId && clientId !== 'self' ? clientId : null }).then(function (row) {
        kickGoogleCalendar();
        return row;
      });
    },
    accountIsAdmin: function () {
      return db().then(function (c) {
        if (!c.rpc) return false;
        return c.rpc('account_is_admin');
      }).then(function (res) {
        if (!res || res.error) return false;
        return res.data === true;
      }, function () { return false; });
    },
    settleTrainerGrace: function () {
      return db().then(function (c) {
        if (!c.rpc) return null;
        return c.rpc('settle_trainer_left_grace');
      }).then(function (res) {
        if (!res || res.error || !res.data || typeof res.data !== 'object') return null;
        return {
          membership: res.data.membership || null,
          trainerLeftGraceUntil: res.data.trainer_left_grace_until || null,
          expired: res.data.expired === true
        };
      }, function () { return null; });
    },
    deleteAccount: function (password, confirmText) {
      var fallback = 'Could not delete the account.';
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error('Account deletion is not available yet.');
        return c.functions.invoke('delete-account', { body: { password: password, confirm: confirmText } });
      }).then(function (res) {
        if (res && res.data && res.data.ok === true && !res.error) return { ok: true };
        return invokeError(res, fallback);
      });
    },
    threads: function () { return messageRpc('message_threads'); },
    navBadges: function () {
      return db().then(function (c) { return c.rpc('nav_badges'); }).then(function (res) {
        if (!res || res.error || res.data == null || typeof res.data !== 'object') return null;
        var data = res.data;
        return {
          messages: Math.max(0, Number(data.messages) || 0),
          hub: Math.max(0, Number(data.hub) || 0),
          tracking: Math.max(0, Number(data.tracking) || 0),
          workouts: Math.max(0, Number(data.workouts) || 0)
        };
      }, function () { return null; });
    },
    navMarkSeen: function (section) {
      if (section !== 'messages' && section !== 'hub' && section !== 'tracking' && section !== 'workouts') return Promise.resolve(null);
      return db().then(function (c) { return c.rpc('nav_mark_seen', { p_section: section }); }).then(function (res) {
        if (!res || res.error) return null;
        return res.data || null;
      }, function () { return null; });
    },
    messages: function (personId) { return messageRpc('message_open', { p_person: personId }); },
    sendMessage: function (personId, messageId, body) {
      return messageRpc('message_send', { p_person: personId, p_id: messageId, p_body: body });
    },
    submitFeedback: function (page, type, message) {
      return db().then(function (c) {
        return c.from('feedback').insert({
          page: page,
          type: type,
          message: message
        }).select('id,page,type,message,status,created_at').single();
      }).then(function (res) {
        if (res.error) throw feedbackError(res.error);
        return res.data;
      }, function (err) { throw feedbackError(err); });
    },
    feedbackList: function () {
      return db().then(function (c) {
        return c.from('feedback_admin').select('id,user_id,display_name,page,type,message,status,created_at,replied_at').order('created_at', { ascending: false });
      }).then(function (res) {
        if (res.error) throw feedbackError(res.error);
        return (res.data || []).map(feedbackRow);
      }, function (err) { throw feedbackError(err); });
    },
    setFeedbackStatus: function (id, status) {
      if (status !== 'new' && status !== 'replied' && status !== 'fixed') {
        return Promise.reject(new Error('Choose a status.'));
      }
      return db().then(function (c) {
        return c.from('feedback').update({ status: status }).eq('id', id).select('id,status,replied_at').single();
      }).then(function (res) {
        if (res.error) throw feedbackError(res.error);
        return res.data;
      }, function (err) { throw feedbackError(err); });
    },
    // Always the admin function. A direct Messages send is read-only once a
    // temporary conversation expires, and this function renews that path.
    replyFeedback: function (personId, feedbackId, body) {
      return feedbackRpc('feedback_reply', { p_id: feedbackId, p_body: body });
    },
    markRead: function (personId) { return messageRpc('message_read', { p_person: personId }); },
    moderationNotices: function () { return moderationRpc('moderation_notices_list'); },
    adminModerationMembers: function (search, filter, limit, offset) {
      return moderationRpc('admin_moderation_members', {
        p_search: search || null,
        p_filter: filter || 'all',
        p_limit: limit == null ? 50 : limit,
        p_offset: offset == null ? 0 : offset
      });
    },
    adminModerationHistory: function (userId) {
      return moderationRpc('admin_moderation_history', { p_user: userId });
    },
    adminWarnUser: function (row) {
      row = row || {};
      return moderationRpc('admin_warn_user', {
        p_user: row.userId,
        p_rule_number: row.ruleNumber,
        p_rule_name: row.ruleName,
        p_reason: row.reason,
        p_message_body: row.messageBody
      });
    },
    adminMuteUser: function (row) {
      row = row || {};
      return moderationRpc('admin_mute_user', {
        p_user: row.userId,
        p_hours: row.hours,
        p_rule_number: row.ruleNumber,
        p_rule_name: row.ruleName,
        p_reason: row.reason || null,
        p_message_body: row.messageBody
      });
    },
    adminUnmuteUser: function (userId, reason) {
      return moderationRpc('admin_unmute_user', { p_user: userId, p_reason: reason || null });
    },
    adminDeleteHubItem: function (kind, id, reason) {
      return moderationRpc('admin_delete_hub_item', { p_kind: kind, p_id: id, p_reason: reason || null });
    },
    adminBanUser: function (body) {
      var fallback = 'Could not update that ban.';
      return db().then(function (c) {
        if (!c.functions || !c.functions.invoke) throw new Error(fallback);
        return c.functions.invoke('admin-ban-user', { body: body || {} });
      }).then(function (res) {
        if (res && !res.error && res.data && res.data.ok === true) return res.data;
        return invokeError(res, fallback);
      }, function () {
        throw new Error(fallback);
      });
    },
    trainerSearch: function (mode, lat, lng) {
      var args = { p_mode: mode || 'online', p_lat: null, p_lng: null };
      if (mode === 'near' && lat != null && lng != null && isFinite(Number(lat)) && isFinite(Number(lng))) {
        args.p_lat = Number(lat);
        args.p_lng = Number(lng);
      }
      return findRpc('trainer_search', args);
    },
    myServiceLocations: function () { return findRpc('my_service_locations'); },
    saveServiceLocation: function (pin) {
      pin = pin || {};
      return findRpc('save_service_location', {
        p_lat: pin.latitude,
        p_lng: pin.longitude,
        p_city: pin.city || '',
        p_region: pin.region || pin.state || '',
        p_country: pin.country || ''
      });
    },
    removeServiceLocation: function () { return findRpc('remove_service_location'); },
    myClientLocation: function () { return findRpc('my_client_location'); },
    saveClientLocation: function (pin) {
      pin = pin || {};
      return findRpc('save_client_location', {
        p_lat: pin.latitude,
        p_lng: pin.longitude,
        p_city: pin.city || '',
        p_region: pin.region || pin.state || '',
        p_country: pin.country || ''
      });
    },
    removeClientLocation: function () { return findRpc('remove_client_location'); },
    trainerRequestSend: function (trainerId, note) { return findRpc('trainer_request_send', { p_trainer: trainerId, p_note: note || '' }); },
    trainerRequestDecide: function (id, approve) { return findRpc('trainer_request_decide', { p_id: id, p_approve: !!approve }); },
    trainerRequests: function () { return findRpc('trainer_request_inbox'); },
    trainerRequestCount: function () { return findRpc('trainer_request_count'); },
    endTemporary: function (personId) { return findRpc('trainer_temp_end', { p_person: personId }); },
    workoutCopies: function () { return workoutRpc('workout_mine'); },
    circuitSaveRun: function (run) {
      return db().then(function (c) { return c.rpc('circuit_save_run', { p_run: run || {} }); }).then(function (res) {
        if (res.error) throw circuitSaveError(res.error);
        return res.data;
      });
    },
    saveDrillRun: function (run) {
      return db().then(function (c) { return c.rpc('drill_save_run', { p_run: run || {} }); }).then(function (res) {
        if (res.error) throw drillRunError(res.error);
        return res.data;
      });
    },
    mergeDrillManualPlayer: function (playerId, clientId) {
      return db().then(function (c) {
        return c.rpc('drill_merge_manual_player', { p_player_id: playerId, p_client_id: clientId });
      }).then(function (res) {
        if (res.error) throw drillRunError(res.error);
        return res.data;
      });
    },
    filterDrillHistoryRows: function (sessions, drills, players, tries, userId, clientId) {
      return filterDrillHistoryRows(sessions, drills, players, tries, userId, clientId);
    },
    loadDrillHistory: function (clientId, opts) {
      opts = opts || {};
      var limit = Math.max(1, Number(opts.limit) || 30);
      var cursor = opts.cursor && opts.cursor.id ? opts.cursor : null;
      var sessionCols = 'id,trainer_id,run_id,status,started_at,ended_at,local_date,timezone,created_at';
      function stripEmbed(rows) {
        return (Array.isArray(rows) ? rows : []).map(function (row) {
          if (!row || !row.drill_session_players) return row;
          var copy = {};
          Object.keys(row).forEach(function (key) {
            if (key !== 'drill_session_players') copy[key] = row[key];
          });
          return copy;
        });
      }
      function quoteFilter(value) {
        return '"' + String(value == null ? '' : value).replace(/"/g, '') + '"';
      }
      function applyCursor(query) {
        if (!cursor) return query;
        if (cursor.endedAt) {
          return query.or('ended_at.lt.' + quoteFilter(cursor.endedAt) + ',and(ended_at.eq.' + quoteFilter(cursor.endedAt) + ',id.lt.' + quoteFilter(cursor.id) + ')');
        }
        return query.or('and(ended_at.is.null,id.lt.' + quoteFilter(cursor.id) + '),ended_at.not.is.null');
      }
      function pageSessions(c, uid, kind) {
        var query = c.from('drill_sessions').select(kind === 'coached' ? sessionCols : sessionCols + ',drill_session_players!inner(client_id)');
        if (kind === 'coached') query = query.eq('trainer_id', uid);
        else query = query.eq('drill_session_players.client_id', kind === 'client' ? clientId : uid);
        query = applyCursor(query);
        return query.order('ended_at', { ascending: false }).order('id', { ascending: false }).limit(limit).then(function (res) {
          if (res.error) throw res.error;
          return stripEmbed(res.data);
        });
      }
      function sessionCmp(a, b) {
        var ae = a && a.ended_at ? String(a.ended_at) : '';
        var be = b && b.ended_at ? String(b.ended_at) : '';
        if (ae !== be) {
          if (!ae) return -1;
          if (!be) return 1;
          return ae < be ? 1 : -1;
        }
        var ai = String(a && a.id || '');
        var bi = String(b && b.id || '');
        if (ai === bi) return 0;
        return ai < bi ? 1 : -1;
      }
      function mergeOwn(coached, played) {
        var seen = {};
        var merged = [];
        coached.concat(played).forEach(function (row) {
          if (!row || !row.id || seen[row.id]) return;
          seen[row.id] = true;
          merged.push(row);
        });
        merged.sort(sessionCmp);
        return merged;
      }
      function chunkIds(ids, size) {
        var out = [];
        var i;
        for (i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
        return out;
      }
      function loadInChunks(c, table, cols, col, ids, orderCol) {
        var chunks = chunkIds(ids, 50);
        return chunks.reduce(function (prev, chunk) {
          return prev.then(function (acc) {
            return c.from(table).select(cols).in(col, chunk).order(orderCol, { ascending: true }).then(function (res) {
              if (res.error) throw res.error;
              return acc.concat(Array.isArray(res.data) ? res.data : []);
            });
          });
        }, Promise.resolve([]));
      }
      function loadTriesPaged(c, drillIds) {
        var chunks = chunkIds(drillIds, 50);
        return chunks.reduce(function (prev, chunk) {
          return prev.then(function (acc) {
            function page(from) {
              return c.from('drill_session_tries')
                .select('id,session_drill_id,player_id,try_number,total_ms,lap_splits_ms,event_results,recorded_at')
                .in('session_drill_id', chunk)
                .order('id', { ascending: true })
                .range(from, from + 999)
                .then(function (res) {
                  if (res.error) throw res.error;
                  var rows = Array.isArray(res.data) ? res.data : [];
                  acc = acc.concat(rows);
                  if (rows.length < 1000) return acc;
                  return page(from + 1000);
                });
            }
            return page(0);
          });
        }, Promise.resolve([]));
      }
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
        var pagesP = clientId
          ? pageSessions(ctx.c, ctx.user.id, 'client').then(function (rows) {
            return { sessions: rows, hasMore: rows.length === limit };
          })
          : Promise.all([
            pageSessions(ctx.c, ctx.user.id, 'coached'),
            pageSessions(ctx.c, ctx.user.id, 'played')
          ]).then(function (pair) {
            var merged = mergeOwn(pair[0], pair[1]);
            return {
              sessions: merged.slice(0, limit),
              hasMore: pair[0].length === limit || pair[1].length === limit || merged.length > limit
            };
          });
        return pagesP.then(function (page) {
            var sessions = page.sessions;
            var hasMore = page.hasMore;
            var last = sessions.length ? sessions[sessions.length - 1] : null;
            var nextCursor = last ? { endedAt: last.ended_at || null, id: last.id } : null;
            if (!sessions.length) {
              return { sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
            }
            var ids = sessions.map(function (row) { return row.id; });
            return Promise.all([
              loadInChunks(ctx.c, 'drill_session_drills', 'id,session_id,position,drill_id,drill_name,unit,word,tries_per_player,drill_snapshot', 'session_id', ids, 'position'),
              loadInChunks(ctx.c, 'drill_session_players', 'id,session_id,line_order,client_id,display_name,manual_expires_at,merged_at', 'session_id', ids, 'line_order')
            ]).then(function (parts) {
              var drills = parts[0];
              var players = parts[1];
              var drillIds = drills.map(function (row) { return row.id; }).filter(Boolean);
              var triesP = drillIds.length ? loadTriesPaged(ctx.c, drillIds) : Promise.resolve([]);
              return triesP.then(function (tries) {
                var filtered = filterDrillHistoryRows(sessions, drills, players, tries, ctx.user.id, clientId);
                filtered.hasMore = hasMore;
                filtered.cursor = nextCursor;
                return filtered;
              });
            });
        });
      }).then(function (out) { return out; }, function () {
        return { error: true, sessions: [], drills: [], players: [], tries: [], hasMore: false, cursor: null };
      });
    },
    sendWorkout: function (deliveries, name, items, sourceId) {
      return workoutRpc('workout_send', {
        p_deliveries: deliveries || [],
        p_name: name || '',
        p_items: items || [],
        p_source: sourceId || ''
      });
    },
    saveWorkoutCopy: function (id, name, items) {
      return workoutRpc('workout_save', { p_id: id, p_name: name || '', p_items: items || [] });
    },
    deleteWorkoutCopy: function (id) { return workoutRpc('workout_delete', { p_id: id }); },
    accountPull: function () { return accountRpc('account_workout_pull'); },
    accountImport: function (workout) { return accountRpc('account_workout_import', { p_workout: workout || {} }); },
    accountPush: function (change) { return accountRpc('account_workout_push', { p_change: change || {} }); },
    clientAccountWorkouts: function (clientId) { return accountRpc('account_client_workouts', { p_client: clientId }); },
    saveClientWorkout: function (clientId, change) { return accountRpc('account_client_save', { p_client: clientId, p_change: change || {} }); },
    clientSentWorkouts: function (clientId) { return accountRpc('workout_sent', { p_client: clientId }); },
    saveClientCopy: function (id, name, items) {
      return accountRpc('workout_trainer_save', { p_id: id, p_name: name || '', p_items: items || [] });
    },
    deleteClientCopy: function (id) { return accountRpc('workout_trainer_delete', { p_id: id }); },
    watchMessages: function (handler) {
      return db().then(function (c) {
        var channel = c.channel('wb-messages-' + Math.random().toString(36).slice(2));
        channel.on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, function () {
          try { handler(); } catch (e) {}
        });
        channel.subscribe();
        return function () { try { c.removeChannel(channel); } catch (e2) {} };
      });
    },
    hubUnreadReplies: function () {
      return db().then(function (c) { return c.rpc('hub_unread_replies'); }).then(function (res) {
        if (!res || res.error || !Array.isArray(res.data)) return [];
        return res.data.map(function (row) {
          return {
            postId: row && (row.post_id || row.postId),
            unread: Math.max(0, Number(row && row.unread) || 0)
          };
        }).filter(function (row) { return row.postId && row.unread; });
      }, function () { return []; });
    },
    hubMarkPostSeen: function (postId) {
      if (!isUuid(postId)) return Promise.resolve(null);
      return db().then(function (c) { return c.rpc('hub_mark_post_seen', { p_post: postId }); }).then(function (res) {
        if (!res || res.error) return null;
        return res.data || null;
      }, function () { return null; });
    },
    hubWelcomeUnread: function () {
      return db().then(function (c) { return c.rpc('hub_welcome_unread'); }).then(function (res) {
        if (!res || res.error) return null;
        var unread = res.data === true || res.data === 't' || res.data === 'true';
        if (!unread) return { unread: false, postId: '' };
        return db().then(function (c) {
          return c.from('hub_feed').select('id').not('welcome_pinned_at', 'is', null).limit(1);
        }).then(function (feed) {
          var row = feed && !feed.error && feed.data && feed.data[0];
          return { unread: true, postId: row && row.id ? row.id : '010266e3-597b-4eef-b476-d86c3e547e15' };
        }, function () { return { unread: true, postId: '' }; });
      }, function () { return null; });
    },
    hubMarkPostRead: function (postId) {
      if (!isUuid(postId)) return Promise.resolve(null);
      return db().then(function (c) { return c.rpc('mark_hub_post_read', { p_post_id: postId }); }).then(function (res) {
        if (!res || res.error) return null;
        return res.data || null;
      }, function () { return null; });
    },
    // New Hub replies, requests, messages, shared dashboards, and workout
    // copies. The row is not used. The caller re-reads nav_badges() for the
    // signed-in person. No session means no subscription, so a signed-out
    // page does not listen.
    watchHub: function (handler) {
      return db().then(function (c) {
        if (!c.auth || !c.auth.getSession) return function () {};
        return c.auth.getSession().then(function (res) {
          var session = res && res.data && res.data.session;
          var uid = session && session.user && session.user.id;
          if (!uid) return function () {};
          var channel = c.channel('wb-hub-' + Math.random().toString(36).slice(2));
          function ping(payload) {
            try { handler(payload); } catch (e) {}
          }
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'hub_replies' }, ping);
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'trainer_requests' }, ping);
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, ping);
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'shared_dashboards' }, ping);
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'workout_copies' }, ping);
          channel.on('postgres_changes', { event: '*', schema: 'public', table: 'drill_session_copies' }, ping);
          channel.subscribe();
          return function () { try { c.removeChannel(channel); } catch (e2) {} };
        });
      });
    },
    myConnection: function () {
      return rpc('invite_mine').then(function (row) { return row && row.trainerId ? row : null; });
    },
    // Read-only. The signed-in person's own finished sessions. Never another client's.
    myHistory: function () {
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { sets: [], sessions: [], exercises: [] };
        return loadTracking(ctx.c, ctx.user.id);
      }).then(function (out) { return out; }, function () {
        return { error: true, sets: [], sessions: [], exercises: [] };
      });
    },
    // A trainer's read of one connected client's sessions. Row level security
    // returns nothing when the link is missing or has ended.
    clientTracking: function (clientId) {
      if (!isUuid(clientId)) return Promise.resolve({ error: true, sets: [], sessions: [], exercises: [] });
      return signedUser().then(function (ctx) {
        if (!ctx.user || ctx.user.id === clientId) return { error: true, sets: [], sessions: [], exercises: [] };
        return loadTracking(ctx.c, clientId);
      }).then(function (out) { return out; }, function () {
        return { error: true, sets: [], sessions: [], exercises: [] };
      });
    },
    // The signed-in person's own program calendar, every page. updated_at is
    // included so a local removal loses to a newer server copy, the same way
    // the calendar brings that day back. A missing table hides the streak; it
    // does not fail the rest of the dashboard.
    mySchedule: function () {
      // collectPages reads every program_entries page, including updated_at.
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { entries: [] };
        return loadSchedule(ctx.c, ctx.user.id);
      }).then(function (out) { return out; }, function () {
        return { unavailable: true, entries: [] };
      });
    },
    clientSchedule: function (clientId) {
      if (!isUuid(clientId)) return Promise.resolve({ unavailable: true, entries: [] });
      return signedUser().then(function (ctx) {
        if (!ctx.user || ctx.user.id === clientId) return { unavailable: true, entries: [] };
        return loadSchedule(ctx.c, clientId);
      }).then(function (out) { return out; }, function () {
        return { unavailable: true, entries: [] };
      });
    },
    // Shared copies for the signed-in client. A missing table is an empty
    // list, so Tracking still opens before the SQL is applied.
    myShares: function () {
      return db().then(function (c) {
        return c.from('shared_dashboards')
          .select('id,trainer_id,trainer_name,as_of,cards,created_at,viewed_at')
          .order('created_at', { ascending: false });
      }).then(function (res) {
        if (!res || res.error) {
          if (res && shareTableMissing(res.error)) return { unavailable: true, shares: [] };
          return { error: true, shares: [] };
        }
        return { shares: res.data || [] };
      }, function () {
        return { error: true, shares: [] };
      });
    },
    shareDashboard: function (input) {
      input = input || {};
      if (!isUuid(input.clientId)) return Promise.resolve({ ok: false });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.asOf || ''))) return Promise.resolve({ ok: false });
      if (!Array.isArray(input.cards) || !input.cards.length || input.cards.length > 10) return Promise.resolve({ ok: false });
      var name = String(input.trainerName || '').replace(/^\s+|\s+$/g, '').slice(0, 80);
      if (!name || name.indexOf('@') !== -1) name = 'Trainer';
      return signedUser().then(function (ctx) {
        if (!ctx.user || ctx.user.id === input.clientId) return { ok: false };
        return ctx.c.from('shared_dashboards').insert({
          client_id: input.clientId,
          trainer_id: ctx.user.id,
          trainer_name: name,
          as_of: input.asOf,
          cards: input.cards
        }).select('id').single().then(function (ins) {
          if (!ins || ins.error) {
            if (ins && shareTableMissing(ins.error)) return { ok: false, unavailable: true };
            return { ok: false };
          }
          return { ok: true, id: ins.data && ins.data.id };
        });
      }).then(function (out) { return out; }, function () {
        return { ok: false };
      });
    },
    // The signed-in trainer's own card order. Null means they have never saved one.
    // The workout numbers stay live; this row is only the order.
    myDashboardLayout: function () {
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { cards: null };
        return ctx.c.from('dashboard_layouts').select('cards').eq('user_id', ctx.user.id).maybeSingle().then(function (res) {
          if (!res || res.error) {
            if (res && layoutTableMissing(res.error)) return { unavailable: true, cards: null };
            return { error: true, cards: null };
          }
          var cards = res.data && res.data.cards;
          return { cards: Array.isArray(cards) ? cards : null };
        });
      }).then(function (out) { return out; }, function () {
        return { error: true, cards: null };
      });
    },
    saveDashboardLayout: function (cards) {
      var list = layoutList(cards);
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { ok: false };
        return ctx.c.from('dashboard_layouts').upsert({
          user_id: ctx.user.id,
          cards: list
        }, { onConflict: 'user_id' }).then(function (res) {
          if (!res || res.error) {
            if (res && layoutTableMissing(res.error)) return { ok: false, unavailable: true };
            return { ok: false };
          }
          return { ok: true, cards: list };
        });
      }).then(function (out) { return out; }, function () {
        return { ok: false };
      });
    },
    resetDashboardLayout: function () {
      return signedUser().then(function (ctx) {
        if (!ctx.user) return { ok: false };
        return ctx.c.from('dashboard_layouts').delete().eq('user_id', ctx.user.id).then(function (res) {
          if (!res || res.error) {
            if (res && layoutTableMissing(res.error)) return { ok: false, unavailable: true };
            return { ok: false };
          }
          return { ok: true };
        });
      }).then(function (out) { return out; }, function () {
        return { ok: false };
      });
    },
    markShareViewed: function (id) {
      if (!isUuid(id)) return Promise.resolve({ ok: false });
      return db().then(function (c) {
        return c.from('shared_dashboards')
          .update({ viewed_at: new Date().toISOString() })
          .eq('id', id)
          .select('id,viewed_at')
          .maybeSingle();
      }).then(function (res) {
        if (!res || res.error) {
          var msg = String(res && res.error && (res.error.message || res.error.details || res.error.code) || '');
          if (/already opened/i.test(msg)) return { ok: true, already: true };
          if (shareTableMissing(res && res.error)) return { ok: false, unavailable: true };
          return { ok: false };
        }
        if (!res.data) return { ok: true, already: true };
        return { ok: true, viewed_at: res.data.viewed_at };
      }, function () {
        return { ok: false };
      });
    },
    gifBase: EXERCISE_GIF_BASE,
    searchExercises: function (query, filters, limit, offset) {
      filters = filters || {};
      return db().then(function (c) {
        return c.rpc('search_exercises', {
          p_query: query || '',
          p_body_part: filters.bodyPart || '',
          p_equipment: filters.equipment || '',
          p_target: filters.target || '',
          p_limit: limit || 20,
          p_offset: offset || 0
        });
      }).then(function (res) {
        if (res.error) throw libraryError(res.error);
        return res.data || [];
      });
    },
    exerciseFilters: function () {
      return db().then(function (c) { return c.rpc('exercise_filter_options'); }).then(function (res) {
        if (res.error) throw libraryError(res.error);
        return res.data || { bodyParts: [], equipment: [], targets: [] };
      });
    },
    // Library rows for animations the user already saved, so a custom name can
    // bring that animation to the top. Reads the existing catalog by id.
    exercisesByIds: function (ids) {
      var seen = {}, list = [];
      (ids || []).forEach(function (id) {
        var s = String(id || '').trim();
        if (!/^[A-Za-z0-9_-]{1,32}$/.test(s) || seen[s]) return;
        seen[s] = 1;
        list.push(s);
      });
      if (!list.length) return Promise.resolve([]);
      return db().then(function (c) {
        return c.from('exercises').select('id,name,body_part,equipment,target,description').in('id', list);
      }).then(function (res) {
        if (res.error) throw libraryError(res.error);
        return res.data || [];
      });
    },
    circuitGuestPlacements: function (clientId) {
      if (!isUuid(clientId)) return Promise.resolve([]);
      return db().then(function (c) {
        return c.rpc('circuit_guest_placements', { p_client: clientId });
      }).then(function (res) {
        if (!res || res.error) return [];
        return Array.isArray(res.data) ? res.data : [];
      }, function () { return []; });
    },
    circuitGuestRemove: function (placementId) {
      var placement = String(placementId || '').replace(/^\s+|\s+$/g, '');
      if (!placement) return Promise.reject(new Error('That circuit was not found.'));
      return db().then(function (c) {
        return c.rpc('circuit_guest_remove', { p_placement: placement });
      }).then(function (res) {
        if (res && res.error) throw programError(res.error);
        return true;
      });
    },
    circuitGuestView: function (clientId, placementId) {
      if (!isUuid(clientId)) return Promise.resolve([]);
      var placement = String(placementId || '').replace(/^\s+|\s+$/g, '');
      if (!placement) return Promise.resolve([]);
      return db().then(function (c) {
        return c.rpc('circuit_guest_view', { p_client: clientId, p_placement: placement });
      }).then(function (res) {
        if (!res || res.error) return [];
        return Array.isArray(res.data) ? res.data : [];
      }, function () { return []; });
    },
    programEntries: function (ownerId) {
      // id is the page key. A single select stops at PostgREST's 1000-row cap,
      // and a short page would look like those calendar rows were deleted.
      var base = 'id,local_id,owner_id,workout_local_id,workout_name,items,day,presence,updated_at';
      function load(cols) {
        return db().then(function (c) {
          return pagedRows(c, 'program_entries', cols, function (q) {
            return q.eq('owner_id', ownerId);
          });
        }).then(function (page) {
          if (page && page.error && cols.indexOf('invitees') !== -1 && inviteColumnMissing(page.error)) {
            return load(cols.replace(',invitees', ''));
          }
          return page;
        });
      }
      return load(base + ',invitees,starts_at,ends_at').then(function (page) {
        if (page && page.error && timeColumnMissing(page.error)) {
          return load(base + ',invitees').then(function (page2) {
            if (!page2 || page2.error) throw programError(page2 && page2.error);
            var rows = Array.isArray(page2.data) ? page2.data : [];
            rows.timesPending = true;
            return rows;
          });
        }
        if (!page || page.error) throw programError(page && page.error);
        return Array.isArray(page.data) ? page.data : [];
      });
    },
    // One read for every calendar the trainer is allowed to open. Callers
    // pass only people they can already see. Row level security still drops
    // anything this account cannot read.
    programEntriesFor: function (ownerIds) {
      var ids = uuidList(ownerIds);
      if (!ids.length) return Promise.resolve([]);
      var base = 'id,local_id,owner_id,workout_local_id,workout_name,items,day,presence,updated_at';
      function load(cols) {
        return db().then(function (c) {
          return pagedRows(c, 'program_entries', cols, function (q) {
            return q.in('owner_id', ids);
          });
        }).then(function (page) {
          if (page && page.error && cols.indexOf('invitees') !== -1 && inviteColumnMissing(page.error)) {
            return load(cols.replace(',invitees', ''));
          }
          return page;
        });
      }
      return load(base + ',invitees,starts_at,ends_at').then(function (page) {
        if (page && page.error && timeColumnMissing(page.error)) {
          return load(base + ',invitees').then(function (page2) {
            if (!page2 || page2.error) throw programError(page2 && page2.error);
            var rows = Array.isArray(page2.data) ? page2.data : [];
            rows.timesPending = true;
            return rows;
          });
        }
        if (!page || page.error) throw programError(page && page.error);
        return Array.isArray(page.data) ? page.data : [];
      });
    },
    // Finished sessions for the people on screen, in pages, not one query per day.
    // An empty list leaves the on-device log as the check marks.
    calendarSessions: function (ownerIds) {
      var ids = uuidList(ownerIds);
      if (!ids.length) return Promise.resolve([]);
      var cols = 'id,client_id,local_id,workout_id,workout_name,program_id,local_date,started_at,ended_at,status';
      return signedUser().then(function (ctx) {
        if (!ctx.user) return [];
        return pagedRows(ctx.c, 'workout_sessions', cols, function (q) {
          return q.in('client_id', ids).in('status', ['completed', 'ended_early']);
        }).then(function (page) {
          if (!page || page.error) return [];
          return page.data || [];
        });
      }).then(function (rows) {
        return Array.isArray(rows) ? rows : [];
      }, function () {
        return [];
      });
    },
    saveProgramEntry: function (entry) {
      var inviteIds = [];
      (Array.isArray(entry && entry.invites) ? entry.invites : []).forEach(function (id) {
        if (isUuid(id) && inviteIds.indexOf(id) < 0) inviteIds.push(id);
      });
      var sendInvites = !!(entry && Array.isArray(entry.invites));
      function row(withTimes, withInvites) {
        var out = {
          owner_id: entry.ownerId,
          local_id: entry.id,
          workout_local_id: entry.workoutId,
          workout_name: entry.workoutName || 'Workout',
          items: Array.isArray(entry.items) ? entry.items : [],
          day: entry.date,
          presence: entry.presence === 'trainer' ? 'trainer' : 'solo'
        };
        if (withTimes && entry.start && entry.end) {
          out.starts_at = String(entry.start).slice(0, 5);
          out.ends_at = String(entry.end).slice(0, 5);
        }
        if (withInvites) out.invitees = inviteIds;
        return out;
      }
      function upsert(withTimes, withInvites) {
        return db().then(function (c) {
          return c.from('program_entries').upsert(row(withTimes, withInvites), { onConflict: 'owner_id,local_id' });
        });
      }
      function withoutInvites(res, withTimes) {
        if (!(res && res.error && inviteColumnMissing(res.error))) return null;
        if (inviteIds.length) throw new Error('Invites stay on this device until the circuit invite SQL is applied.');
        return upsert(withTimes, false);
      }
      var timed = !!(entry && entry.start && entry.end);
      return upsert(timed, sendInvites).then(function (res) {
        var dropped = withoutInvites(res, timed);
        if (dropped) return dropped.then(function (res2) { return finish(res2, timed, false); });
        return finish(res, timed, sendInvites);
      });
      function timesLocalError() {
        var err = new Error('Start and end times are saved on this device until the program times SQL is applied.');
        err.timesLocal = true;
        return err;
      }
      function finish(res, withTimes, withInvites) {
        if (res.error && withTimes && timeColumnMissing(res.error)) {
          return upsert(false, withInvites).then(function (res2) {
            var droppedTimes = withoutInvites(res2, false);
            if (droppedTimes) {
              return droppedTimes.then(function (res3) {
                if (res3.error) return finish(res3, false, false);
                throw timesLocalError();
              });
            }
            if (res2.error) throw programError(res2.error);
            throw timesLocalError();
          });
        }
        var dropped = withoutInvites(res, withTimes);
        if (dropped) return dropped.then(function (res2) { return finish(res2, withTimes, false); });
        if (res.error) throw programError(res.error);
        kickGoogleCalendar();
        return true;
      }
    },
    deleteProgramEntry: function (ownerId, localId) {
      return db().then(function (c) {
        return c.from('program_entries').delete().eq('owner_id', ownerId).eq('local_id', localId);
      }).then(function (res) {
        if (res.error) throw programError(res.error);
        kickGoogleCalendar();
        return true;
      });
    },
    googleCalendarStatus: function () {
      return db().then(function (c) {
        return c.rpc('gcal_connection_status');
      }).then(function (res) {
        if (res.error) throw res.error;
        var data = res.data || {};
        return {
          connected: !!data.connected,
          calendar_summary: data.calendar_summary || 'Coach Trainer',
          needs_reconnect: !!data.needs_reconnect
        };
      }, function () {
        return { connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false };
      });
    },
    connectGoogleCalendar: function (origin) {
      return callGcal('start', { origin: origin || '' }).then(function (data) {
        if (!data || !data.url) throw new Error('Couldn\'t connect Google Calendar. Please try again.');
        return { url: data.url };
      });
    },
    disconnectGoogleCalendar: function () {
      return callGcal('disconnect', {}).then(function () { return { ok: true }; });
    },
    syncGoogleCalendar: function () {
      return kickGoogleCalendar();
    },
    // preferToken is ignored. The database creates the token and discards
    // any value the browser used to send.
    calendarFeed: function (zone) {
      return saveCalendarFeed(zone, false);
    },
    resetCalendarFeed: function (zone) {
      return saveCalendarFeed(zone, true);
    },
    circuits: function () {
      return db().then(function (c) {
        return c.from('circuits').select('id,name,data,created_at,updated_at').order('updated_at', { ascending: false });
      }).then(function (res) {
        if (res.error) throw circuitError(res.error);
        return Array.isArray(res.data) ? res.data : [];
      });
    },
    saveCircuit: function (row) {
      row = row || {};
      var payload = { name: row.name, data: row.data };
      return db().then(function (c) {
        var query = isUuid(row.id)
          ? c.from('circuits').update(payload).eq('id', row.id)
          : c.from('circuits').insert(payload);
        return query.select('id,name,data,created_at,updated_at').single();
      }).then(function (res) {
        if (res.error) throw circuitError(res.error);
        kickGoogleCalendar();
        return res.data;
      });
    },
    deleteCircuit: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That circuit was not found.'));
      return db().then(function (c) {
        return c.from('circuits').delete().eq('id', id).select('id');
      }).then(function (res) {
        if (res.error) throw circuitError(res.error);
        if (!res.data || !res.data.length) throw new Error('That circuit was not found.');
        kickGoogleCalendar();
        return true;
      });
    },
    drills: function () {
      return db().then(function (c) {
        return c.from('saved_drills').select('id,name,unit,sort_order,data,created_at,updated_at').order('sort_order', { ascending: true }).order('created_at', { ascending: true });
      }).then(function (res) {
        if (res.error) throw drillError(res.error);
        return Array.isArray(res.data) ? res.data : [];
      });
    },
    reorderDrills: function (ids) {
      if (!Array.isArray(ids)) return Promise.reject(new Error('That order could not be saved.'));
      for (var i = 0; i < ids.length; i++) {
        if (!isUuid(ids[i])) return Promise.reject(new Error('That drill was not found.'));
      }
      return db().then(function (c) {
        return c.rpc('saved_drills_reorder', { ids: ids });
      }).then(function (res) {
        if (res.error) throw drillError(res.error);
        return true;
      });
    },
    deleteDrill: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That drill was not found.'));
      return db().then(function (c) {
        return c.from('saved_drills').delete().eq('id', id).select('id');
      }).then(function (res) {
        if (res.error) throw drillError(res.error);
        if (!res.data || !res.data.length) throw new Error('That drill was not found.');
        return true;
      });
    },
    saveDrill: function (row) {
      row = row || {};
      var payload = { name: row.name, unit: row.unit, data: row.data };
      var updating = isUuid(row.id);
      return db().then(function (c) {
        var query = updating
          ? c.from('saved_drills').update(payload).eq('id', row.id)
          : c.from('saved_drills').insert(payload);
        return query.select('id,name,unit,sort_order,data,created_at,updated_at').single();
      }).then(function (res) {
        if (res.error) throw drillError(res.error);
        return res.data;
      });
    },
    drillSessions: function () {
      return db().then(function (c) {
        return c.from('saved_drill_sessions')
          .select('id,name,sort_order,created_at,updated_at,saved_drill_session_drills(drill_id,position)')
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true });
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        return (Array.isArray(res.data) ? res.data : []).map(function (row) {
          var links = Array.isArray(row.saved_drill_session_drills) ? row.saved_drill_session_drills.slice() : [];
          links.sort(function (a, b) { return (Number(a.position) || 0) - (Number(b.position) || 0); });
          return {
            id: row.id,
            name: row.name,
            sortOrder: row.sort_order,
            drillIds: links.map(function (link) { return link.drill_id; }),
            createdAt: row.created_at,
            updatedAt: row.updated_at
          };
        });
      });
    },
    saveDrillSession: function (row) {
      row = row || {};
      return db().then(function (c) {
        return c.rpc('saved_drill_session_save', {
          p_id: row.id || null,
          p_name: row.name || '',
          p_drill_ids: Array.isArray(row.drillIds) ? row.drillIds : []
        });
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        return res.data;
      });
    },
    reorderDrillSessions: function (ids) {
      if (!Array.isArray(ids)) return Promise.reject(new Error('That order could not be saved.'));
      for (var i = 0; i < ids.length; i++) {
        if (!isUuid(ids[i])) return Promise.reject(new Error('That session was not found.'));
      }
      return db().then(function (c) {
        return c.rpc('saved_drill_sessions_reorder', { ids: ids });
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        return true;
      });
    },
    deleteDrillSession: function (id) {
      if (!isUuid(id)) return Promise.reject(new Error('That session was not found.'));
      return db().then(function (c) {
        return c.from('saved_drill_sessions').delete().eq('id', id).select('id');
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        if (!res.data || !res.data.length) throw new Error('That session was not found.');
        return true;
      });
    },
    sendDrillSession: function (deliveries, sessionId) {
      return db().then(function (c) {
        return c.rpc('drill_session_send', {
          p_deliveries: deliveries || [],
          p_session_id: sessionId
        });
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        return res.data;
      });
    },
    drillSessionCopies: function () {
      return db().then(function (c) {
        return c.rpc('drill_session_copies_mine');
      }).then(function (res) {
        if (res.error) throw drillSessionError(res.error);
        return Array.isArray(res.data) ? res.data : [];
      });
    }
  };
  function kickGoogleCalendar() {
    try {
      var pending = db().then(function (c) {
        if (!c || !c.functions || typeof c.functions.invoke !== 'function') return null;
        return c.functions.invoke('gcal-sync', { body: {} });
      });
      if (pending && typeof pending.then === 'function') pending.then(function () {}, function () {});
    } catch (e) {}
    return Promise.resolve();
  }
  function callGcal(action, body) {
    var payload = Object.assign({ action: action }, body || {});
    return db().then(function (c) {
      if (!c.functions || typeof c.functions.invoke !== 'function') {
        throw new Error('Couldn\'t connect Google Calendar. Please try again.');
      }
      return c.functions.invoke('gcal-oauth', { body: payload });
    }).then(function (res) {
      if (res && !res.error) return res.data || {};
      var response = res && (res.response || (res.error && res.error.context));
      if (!response || typeof response.clone !== 'function') {
        throw new Error((res && res.error && res.error.message) || 'Couldn\'t connect Google Calendar. Please try again.');
      }
      return response.clone().json().then(function (parsed) {
        throw new Error((parsed && parsed.error) || 'Couldn\'t connect Google Calendar. Please try again.');
      }, function () {
        throw new Error('Couldn\'t connect Google Calendar. Please try again.');
      });
    });
  }
  function feedZone(zone) {
    var z = String(zone || '').trim();
    if (/^[A-Za-z0-9_+-]{1,64}(\/[A-Za-z0-9_+-]{1,64}){0,3}$/.test(z)) return z;
    return 'UTC';
  }
  function feedMissing(err) {
    var msg = (err && (err.message || err.details || err.hint || err.code)) || '';
    return /schema cache|could not find|does not exist|PGRST202|PGRST205|42P01|calendar_feeds|calendar_feed_save/i.test(String(msg));
  }
  function feedLocal(err) {
    var e = err || new Error('The calendar link is saved on this device until the calendar feed SQL is applied.');
    e.local = true;
    return e;
  }
  function feedRow(data, preview) {
    return { token: data.token, timezone: data.time_zone, preview: !!preview };
  }
  function saveCalendarFeed(zone, reset) {
    var tz = feedZone(zone);
    return db().then(function (c) {
      return c.auth.getSession().then(function (res) {
        if (res.error) throw res.error;
        var user = userOf(res.data.session);
        if (!user) {
          var signedOut = new Error('Sign in first.');
          signedOut.auth = true;
          throw signedOut;
        }
        return c.rpc('calendar_feed_save', { p_zone: tz, p_reset: !!reset }).then(function (out) {
          if (out.error) throw out.error;
          var data = out.data || {};
          if (!data.token) throw new Error('Could not make the calendar link.');
          return feedRow(data, false);
        });
      });
    }).catch(function (err) {
      if (err && (err.local || err.auth)) throw err;
      if (feedMissing(err)) throw feedLocal();
      throw new Error((err && err.message) || 'Could not make the calendar link.');
    });
  }
  function timeColumnMissing(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    return /starts_at|ends_at/i.test(msg);
  }
  function inviteColumnMissing(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    return /invitees/i.test(msg) && /schema cache|could not find|PGRST204|42703|does not exist/i.test(msg);
  }
  function circuitSaveError(err) {
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    var code = String(err && err.code || '');
    var out;
    if (/schema cache|could not find the function|PGRST202|PGRST205|42883|42P01/i.test(msg + ' ' + code)) {
      out = new Error('Saving a circuit is not available yet.');
    } else {
      var line = msg.split('\n')[0];
      out = new Error(line || 'Could not save the circuit.');
    }
    if (code) out.code = code;
    return out;
  }
  function circuitError(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    if (/schema cache|could not find|PGRST205|PGRST202|42P01/i.test(msg)) {
      return new Error('Group circuits are not available yet. Apply the circuits SQL in the Supabase SQL editor.');
    }
    var known = [
      'Only a trainer can save a circuit.',
      'You can only change your own circuit.',
      'You can only delete your own circuit.',
      'That circuit cannot be reassigned.',
      'Choose a plan to continue.',
      'Name this circuit.',
      'That name is too long.',
      'Add a station.',
      'The grid is full.',
      'Choose an exercise for every station.',
      'Name every station before saving.',
      'Tap every station to close the loop.',
      'Two stations are on the same square.',
      'Move that station onto the grid.',
      'Name every client.',
      'That client is already on this circuit.',
      'Too many clients.',
      'Enter the work time.',
      'Enter the move time.',
      'Enter the rounds.',
      'This circuit is too large.',
      'Take out reps and weight. Circuits track time only.',
      'That circuit could not be saved.',
      'That circuit was not found.'
    ];
    for (var i = 0; i < known.length; i++) {
      if (msg.indexOf(known[i]) !== -1) return new Error(known[i]);
    }
    if (/row-level security|42501|permission denied/i.test(msg)) return new Error('You can only change your own circuit.');
    var line = msg.split('\n')[0];
    if (line && line.length < 180) return new Error(line);
    return new Error('Could not use group circuits.');
  }
  function filterDrillHistoryRows(sessions, drills, players, tries, userId, clientId) {
    sessions = Array.isArray(sessions) ? sessions.slice() : [];
    drills = Array.isArray(drills) ? drills.slice() : [];
    players = Array.isArray(players) ? players.slice() : [];
    tries = Array.isArray(tries) ? tries.slice() : [];
    var uid = userId == null ? '' : String(userId);
    if (clientId) {
      players = players.filter(function (row) { return row && String(row.client_id) === String(clientId); });
      var keepPlayers = {};
      players.forEach(function (row) { keepPlayers[row.id] = true; });
      tries = tries.filter(function (row) { return keepPlayers[row.player_id]; });
      var keepSessions = {};
      players.forEach(function (row) { keepSessions[row.session_id] = true; });
      sessions = sessions.filter(function (row) { return keepSessions[row.id]; });
      drills = drills.filter(function (row) { return keepSessions[row.session_id]; });
    } else if (uid) {
      var coached = {};
      sessions.forEach(function (row) {
        if (row && String(row.trainer_id) === uid) coached[row.id] = true;
      });
      var played = {};
      players.forEach(function (row) {
        if (row && String(row.client_id) === uid) played[row.session_id] = true;
      });
      sessions = sessions.filter(function (row) { return row && (coached[row.id] || played[row.id]); });
      var keep = {};
      sessions.forEach(function (row) { keep[row.id] = true; });
      drills = drills.filter(function (row) { return row && keep[row.session_id]; });
      players = players.filter(function (row) {
        if (!row || !keep[row.session_id]) return false;
        if (coached[row.session_id]) return true;
        return String(row.client_id) === uid;
      });
    }
    var drillIds = {};
    drills.forEach(function (row) { drillIds[row.id] = true; });
    var playerIds = {};
    players.forEach(function (row) { playerIds[row.id] = true; });
    tries = tries.filter(function (row) { return row && drillIds[row.session_drill_id] && playerIds[row.player_id]; });
    return { sessions: sessions, drills: drills, players: players, tries: tries };
  }
  function drillRunError(err) {
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    var code = String(err && err.code || '');
    var out;
    if (/schema cache|could not find the function|PGRST202|PGRST205|42883|42P01/i.test(msg + ' ' + code)) {
      out = new Error('Saving a Speed Skills run is not available yet.');
    } else {
      var line = msg.split('\n')[0];
      out = new Error(line || 'Could not save the run.');
    }
    if (code) out.code = code;
    return out;
  }
  function drillSessionMissing(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    return /schema cache|could not find|PGRST205|PGRST202|42P01|42883/i.test(msg);
  }
  function drillSessionError(err) {
    if (drillSessionMissing(err)) return new Error('Saved sessions are not available yet.');
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    var known = [
      'Name this session.',
      'That name is too long.',
      'Speed drills are part of Master Trainer.',
      'Choose a plan to continue.',
      'Choose a linked client.',
      'You can only change your own session.',
      'That order could not be saved.',
      'That session could not be saved.',
      'That session could not be sent.',
      'That session could not be scheduled.',
      'Could not send that session.',
      'Pick at least one drill.',
      'Sign in first.'
    ];
    for (var i = 0; i < known.length; i++) {
      if (msg.indexOf(known[i]) !== -1) return new Error(known[i]);
    }
    var line = msg.split('\n')[0];
    if (line && line.length < 180) return new Error(line);
    return new Error('Could not use saved sessions.');
  }
  function drillError(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    if (/schema cache|could not find|PGRST205|PGRST202|42P01/i.test(msg)) {
      return new Error('Saved drills are not available yet.');
    }
    var known = [
      'Speed drills are part of Master Trainer.',
      'You can only change your own drill.',
      'You can only delete your own drill.',
      'That drill cannot be reassigned.',
      'Choose a plan to continue.',
      'Name this drill.',
      'That name is too long.',
      'Choose yards and feet, or meters.',
      'That order could not be saved.',
      'Too many cones.',
      'Too many segments.',
      'Number the cones from 1.',
      'Move that cone inside the field.',
      'That path uses a missing cone.',
      'A segment needs two different cones.',
      'Enter the distance.',
      'Use meters for this drill.',
      'Use yards or feet for this drill.',
      'Enter a turn from 0 to 180.',
      'Mark the turn left or right.',
      'A straight path has no turn.',
      'Put the start on the left or right.',
      'That event name could not be saved.',
      'This drill is too large.',
      'That drill could not be saved.',
      'That drill was not found.'
    ];
    for (var i = 0; i < known.length; i++) {
      if (msg.indexOf(known[i]) !== -1) return new Error(known[i]);
    }
    if (/row-level security|42501|permission denied/i.test(msg)) return new Error('You can only change your own drill.');
    var line = msg.split('\n')[0];
    if (line && line.length < 180) return new Error(line);
    return new Error('Could not use speed drills.');
  }
  function programError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    if (timeColumnMissing(err)) {
      return new Error('Start and end times are saved on this device until the program times SQL is applied.');
    }
    if (/schema cache|could not find|does not exist|PGRST202|PGRST205|42P01|program_entries/i.test(msg)) {
      return new Error('The calendar is not on the server yet. Apply the programs SQL in the Supabase SQL editor.');
    }
    return new Error(msg || 'Could not save the calendar.');
  }
  function libraryError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    try { console.error(err); } catch (e) {}
    if (/schema cache|could not find the function|does not exist|PGRST202|PGRST205/i.test(msg)) {
      return new Error('The exercise library is not ready yet.');
    }
    if (/JWT|not authenticated|permission denied|42501/i.test(msg)) {
      return new Error('Sign in to search the exercise library.');
    }
    return new Error('Could not search the exercise library.');
  }
  function rpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      var failed = inviteError(res && res.error, res);
      if (failed) throw failed;
      return res.data;
    }, function (err) {
      throw inviteError(err, { status: 0, statusText: err && err.message });
    });
  }
  function messageRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) throw messageError(res.error);
      return res.data;
    });
  }
  function moderationRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) {
        var msg = String((res.error && (res.error.message || res.error.details || res.error.hint)) || 'Could not update moderation.');
        throw new Error(msg.split('\n')[0]);
      }
      return res.data;
    });
  }
  function workoutRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) throw workoutError(res.error);
      return res.data;
    });
  }
  function accountMissing(err) {
    var msg = (err && (err.message || err.details || err.hint || err.code)) || '';
    return /schema cache|could not find the function|PGRST202|PGRST205|42883|42P01/i.test(String(msg));
  }
  function accountRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) throw accountSaveError(res.error);
      return res.data;
    });
  }
  function sessionExpired(session) {
    var exp = session && session.expires_at;
    if (typeof exp !== 'number' || !isFinite(exp)) return false;
    var ms = exp > 1e12 ? exp : exp * 1000;
    return ms <= Date.now() + 60000;
  }
  function accountSaveError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    if (accountMissing(err)) {
      var missing = new Error('Workouts stay on this device until the account workout SQL is applied.');
      missing.missing = true;
      return missing;
    }
    var out = new Error(msg || 'Could not save that workout.');
    if (/failed to fetch|networkerror|load failed|timeout/i.test(msg)) out.offline = true;
    else if (/jwt expired|invalid jwt|invalid claim|not authenticated|sign in first|pgrst301|invalid token|permission denied|42501/i.test(msg)) out.auth = true;
    else if (/up to 6 workouts|enter a workout name|could not save that workout|that workout could not be saved|you cannot (save|edit|delete)|cannot be reassigned|there is no connection|only view these workouts|choose a linked client|only an enthusiast|was not found/i.test(msg)) out.permanent = true;
    return out;
  }
  function workoutError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    if (/schema cache|could not find the function|does not exist|PGRST202|PGRST205|42P01/i.test(msg)) {
      return new Error('Sending workouts is not available yet. Apply the workout SQL in the Supabase SQL editor.');
    }
    return new Error(msg || 'Could not send that workout.');
  }
  function findError(err, name) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    if (/schema cache|could not find|does not exist|PGRST202|PGRST205|42P01/i.test(msg)) {
      var fn = String(name || '');
      if (fn.indexOf('client_location') !== -1) {
        return new Error('Location is not available yet. Apply the client pin SQL in the Supabase SQL editor.');
      }
      if (fn.indexOf('service_location') !== -1) {
        return new Error('Service location is not available yet. Apply the near-me SQL in the Supabase SQL editor.');
      }
      return new Error('Find a trainer is not available yet. Apply the trainer search SQL in the Supabase SQL editor.');
    }
    if (/for clients and enthusiasts/i.test(msg)) return new Error('Find a trainer is for clients and enthusiasts.');
    if (/not available/i.test(msg)) return new Error('That trainer is not available.');
    if (/this person is already connected/i.test(msg)) return new Error('This person is already connected.');
    if (/already connected/i.test(msg)) return new Error('You are already connected to this trainer.');
    if (/already have a conversation/i.test(msg)) return new Error('You already have a conversation with this trainer.');
    if (/already sent a request/i.test(msg)) return new Error('You already sent a request.');
    if (/again later/i.test(msg)) return new Error('You can request this trainer again later.');
    if (/3 open requests/i.test(msg)) return new Error('You already have 3 open requests.');
    if (/keep the note short/i.test(msg)) return new Error('Keep the note short.');
    if (/not open/i.test(msg)) return new Error('That request is not open.');
    if (/already open/i.test(msg)) return new Error('A conversation is already open.');
    if (/no conversation to end/i.test(msg)) return new Error('There is no conversation to end.');
    if (/choose a plan to continue/i.test(msg)) return new Error('Choose a plan to continue.');
    if (/read-only/i.test(msg)) return new Error('This conversation is read-only.');
    if (/choose a location/i.test(msg)) return new Error('Choose a location.');
    if (/only a trainer or master trainer can set a service location/i.test(msg)) return new Error('Only a Trainer or Master Trainer can set a service location.');
    if (/choose a place with a city and state/i.test(msg)) return new Error('Choose a place with a city and state.');
    if (/drop a pin/i.test(msg)) return new Error('Drop a pin on the map.');
    if (/location pin is for clients and enthusiasts/i.test(msg)) return new Error('A location pin is for clients and enthusiasts.');
    return new Error((msg || 'Could not use trainer search.').split('\n')[0]);
  }
  function findRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) throw findError(res.error, name);
      return res.data;
    });
  }
  function feedbackRow(row) {
    row = row || {};
    return {
      id: row.id,
      userId: row.user_id,
      name: row.display_name || '',
      page: row.page || '',
      type: row.type || '',
      message: row.message || '',
      status: row.status || 'new',
      createdAt: row.created_at,
      repliedAt: row.replied_at
    };
  }
  function feedbackError(err) {
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    if (/schema cache|could not find|does not exist|PGRST202|PGRST205|42P01|feedback_admin|feedback_reply/i.test(msg)) {
      return new Error('Feedback is not ready yet. Apply the feedback SQL in the Supabase SQL editor.');
    }
    if (/only the admin can reply/i.test(msg)) return new Error('Only the admin can reply to feedback.');
    if (/only the admin can update/i.test(msg)) return new Error('Only the admin can update feedback.');
    if (/wait a moment/i.test(msg)) return new Error('Please wait a moment before sending again.');
    if (/that message is too long/i.test(msg)) return new Error('That message is too long.');
    if (/enter a message/i.test(msg)) return new Error('Enter a message.');
    if (/choose bug, idea, or other/i.test(msg)) return new Error('Choose Bug, Idea, or Other.');
    if (/you cannot message yourself/i.test(msg)) return new Error('You cannot message yourself.');
    if (!msg) return new Error('Could not send feedback.');
    var line = msg.split('\n')[0];
    return new Error(line.length < 180 ? line : 'Could not send feedback.');
  }
  function feedbackRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) throw feedbackError(res.error);
      return res.data;
    }, function (err) { throw feedbackError(err); });
  }
  function messageError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    if (/schema cache|could not find the function|does not exist|PGRST202|PGRST205|42P01/i.test(msg)) {
      return new Error('Messages are not available yet. Apply the messages SQL in the Supabase SQL editor.');
    }
    if (/invalid input syntax for type uuid/i.test(msg)) return new Error('There is no connection.');
    return new Error(msg || 'Could not use messages');
  }
  function shareArgMissing(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    return /schema cache|could not find the function|PGRST202/i.test(msg);
  }
  function sharePushAuthError(err) {
    var status = err && (err.status || err.statusCode);
    var code = String((err && err.code) || '');
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    return status === 401 || status === 403
      || code === 'PGRST301' || code === '42501'
      || /jwt expired|invalid jwt|permission denied|sign in first/i.test(msg);
  }
  function sharePushFnMissing(err) {
    var code = String((err && err.code) || '');
    var msg = String((err && (err.message || err.details || err.hint)) || '');
    return code === 'PGRST202'
      || /could not find the function|schema cache|PGRST202|share_push.*(mismatch|no function matches)|could not choose the best candidate function/i.test(msg);
  }
  function shareRpc(name, args) {
    return db().then(function (c) { return c.rpc(name, args || {}); }).then(function (res) {
      if (res.error) {
        if (res.status != null && res.error.status == null) res.error.status = res.status;
        throw shareError(res.error);
      }
      return res.data;
    });
  }
  function hubText(value) {
    var text = String(value == null ? '' : value);
    return text.indexOf('@') === -1 ? text : '';
  }
  function hubPostRow(row) {
    row = row || {};
    return {
      id: row.id,
      title: row.title || '',
      body: row.body || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      activityAt: row.activity_at,
      replyCount: row.reply_count || 0,
      reported: !!row.reported,
      mine: !!row.mine,
      welcomePinnedAt: row.welcome_pinned_at || row.welcomePinnedAt || null,
      author: {
        id: row.author_id || row.authorId || '',
        name: hubText(row.author_name),
        role: hubText(row.author_role),
        verified: !!row.author_verified,
        avatarPath: row.author_avatar_path || row.authorAvatarPath || ''
      }
    };
  }
  function hubReplyRow(row) {
    row = row || {};
    return {
      id: row.id,
      postId: row.post_id,
      body: row.body || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      reported: !!row.reported,
      mine: !!row.mine,
      author: {
        id: row.author_id || row.authorId || '',
        name: hubText(row.author_name),
        role: hubText(row.author_role),
        verified: !!row.author_verified,
        avatarPath: row.author_avatar_path || row.authorAvatarPath || ''
      }
    };
  }
  function hubReportRow(row) {
    row = row || {};
    return {
      id: row.id,
      postId: row.post_id,
      replyId: row.reply_id || '',
      kind: row.kind === 'reply' ? 'reply' : 'post',
      createdAt: row.created_at,
      title: row.title || '',
      body: row.body || '',
      authorName: hubText(row.author_name),
      authorRole: hubText(row.author_role),
      authorVerified: !!row.author_verified,
      authorAvatarPath: row.author_avatar_path || row.authorAvatarPath || '',
      reporterName: hubText(row.reporter_name),
      reporterAvatarPath: row.reporter_avatar_path || row.reporterAvatarPath || ''
    };
  }
  function hubError(err) {
    if (err instanceof Error && err.hub) return err;
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || '');
    var code = String((err && err.code) || '');
    var duplicate = code === '23505' || /23505|duplicate key|already exists/i.test(msg);
    var friendly = msg;
    if (duplicate) {
      if (/already reported|hub_reports_one_open/i.test(msg)) friendly = 'You already reported this.';
      else if (!/duplicate key|23505|already exists/i.test(friendly)) friendly = (msg ? msg + ' ' : '') + '23505';
    } else if (/schema cache|could not find|does not exist|PGRST205|PGRST202|42P01/i.test(msg)) {
      friendly = 'Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.';
    } else if (/a little while/i.test(msg)) {
      friendly = /reply/i.test(msg) ? 'You can reply again in a little while.' : (/report/i.test(msg) ? 'You can report again in a little while.' : 'You can post again in a little while.');
    } else if (/already reported|hub_reports_one_open/i.test(msg)) friendly = 'You already reported this.';
    else if (/cannot report your own reply/i.test(msg)) friendly = 'You cannot report your own reply.';
    else if (/cannot report your own/i.test(msg)) friendly = 'You cannot report your own post.';
    else if (/enter a title/i.test(msg)) friendly = 'Enter a title.';
    else if (/enter a post/i.test(msg)) friendly = 'Enter a post.';
    else if (/enter a reply/i.test(msg)) friendly = 'Enter a reply.';
    else if (/title is too long/i.test(msg)) friendly = 'That title is too long.';
    else if (/post is too long/i.test(msg)) friendly = 'That post is too long.';
    else if (/reply is too long/i.test(msg)) friendly = 'That reply is too long.';
    else if (/choose a plan to continue/i.test(msg)) friendly = 'Choose a plan to continue.';
    else if (/only the admin/i.test(msg)) friendly = 'Only the admin can review a report.';
    else if (/only edit your own|only delete your own|only post as yourself|only reply as yourself|only report as yourself/i.test(msg)) {
      friendly = 'You can only change your own posts.';
    } else if (/muted until/i.test(msg)) {
      friendly = msg;
    } else if (!friendly) friendly = 'Could not use Trainer Hub.';
    var out = new Error(friendly.split('\n')[0]);
    out.hub = true;
    return out;
  }
  function verificationError(err) {
    var msg = (err && (err.message || err.details || err.hint || err.code)) || '';
    msg = String(msg);
    if (/schema cache|could not find|does not exist|PGRST205|PGRST202|42P01|verification_requests|verification_queue|admin_verification_queue/i.test(msg)) {
      return new Error('Verification is not available yet. Apply the verification SQL in the Supabase SQL editor.');
    }
    if (/already pending|verification_requests_one_pending|duplicate key/i.test(msg)) {
      return new Error('A request is already pending review.');
    }
    if (/already verified/i.test(msg)) return new Error('You are already verified.');
    if (/only a master trainer/i.test(msg)) return new Error('Only a Master Trainer can request verification.');
    if (/must be in the future/i.test(msg)) return new Error('Expiration date must be in the future.');
    if (/enter a note/i.test(msg)) return new Error('Enter a note.');
    if (/keep the note short/i.test(msg)) return new Error('Keep the note short.');
    if (/only the admin/i.test(msg)) return new Error('Only the admin can review a verification.');
    if (/certification body and number|certifying organization and number/i.test(msg)) return new Error('Enter the certifying organization and number.');
    if (/too long/i.test(msg)) return new Error('Certification details are too long.');
    return new Error(msg || 'Could not save verification.');
  }
  function shareError(err) {
    var msg = (err && (err.message || err.details || err.hint)) || '';
    var out;
    if (/schema cache|could not find the function|does not exist|PGRST202|PGRST205|42P01|share_with_trainer|own_workouts|own_sessions/i.test(msg)) {
      out = new Error('Sharing workouts is not available yet. Apply the sharing SQL in the Supabase SQL editor.');
    } else {
      out = new Error(msg || 'Could not update sharing.');
    }
    if (err && (err.status != null || err.statusCode != null)) out.status = err.status != null ? err.status : err.statusCode;
    if (err && err.code != null) out.code = err.code;
    return out;
  }
  function inviteError(err, res) {
    res = res || {};
    if (!err && res.error) err = res.error;
    var status = typeof res.status === 'number' ? res.status : undefined;
    if (!err && !(status === 0 || (typeof status === 'number' && status >= 400))) return null;
    var payload = {
      error: err || null,
      status: status,
      statusText: res.statusText || (err && err.message) || ''
    };
    if (root.WBInvites && root.WBInvites.redeemResponseError) return root.WBInvites.redeemResponseError(payload);
    if (root.WBInvites && root.WBInvites.wrapInviteError) return root.WBInvites.wrapInviteError(payload.error, payload);
    var out = new Error((err && err.message) || 'Could not use invites');
    if (typeof status === 'number') out.status = status;
    if (status === 0) out.offline = true;
    try { out.cause = err; } catch (e) {}
    return out;
  }
  root.WBAuth = api;
})(typeof window !== 'undefined' ? window : globalThis);
