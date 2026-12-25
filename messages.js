/* One conversation per active trainer/client link. */
(function (root) {
  'use strict';

  function cleanBody(s) {
    return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
  }
  function mergeById(list, extras) {
    var map = {}, order = [];
    function add(m) {
      if (!m || m.id == null || m.id === '') return;
      var key = String(m.id);
      if (!map[key]) order.push(key);
      map[key] = m;
    }
    (list || []).forEach(add);
    (extras || []).forEach(add);
    return order.map(function (key) { return map[key]; });
  }
  function timeValue(m) {
    var t = new Date(m && m.at).getTime();
    return isNaN(t) ? null : t;
  }
  function byTime(a, b) {
    var ta = timeValue(a), tb = timeValue(b);
    if (ta == null && tb == null) return 0;
    if (ta == null) return 1;
    if (tb == null) return -1;
    if (ta !== tb) return ta - tb;
    var ia = String(a.id), ib = String(b.id);
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }
  // The server list is the newest window. A cached row that is missing from
  // it is kept only when it is newer than that window (a send the fetch
  // missed). Older rows are not new, and the result is always time order.
  function applyServerList(serverList, cached) {
    var server = serverList || [];
    var seen = {};
    var newest = null;
    server.forEach(function (m) {
      if (!m || m.id == null) return;
      seen[String(m.id)] = 1;
      var t = timeValue(m);
      if (t != null && (newest == null || t > newest)) newest = t;
    });
    var extra = (cached || []).filter(function (m) {
      if (!m || m.id == null || seen[String(m.id)]) return false;
      var t = timeValue(m);
      if (newest == null) return t != null;
      return t != null && t > newest;
    });
    return mergeById(server, extra).sort(byTime);
  }
  // Same text keeps the same id, so a retry cannot mint a second message.
  function prepareAttempt(prev, text, makeId) {
    text = cleanBody(text);
    if (!text) return null;
    if (prev && prev.id && prev.body === text) return { id: prev.id, body: text };
    return { id: makeId(), body: text };
  }
  function toneOf(name) {
    var s = String(name || '');
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i);
    return 'c' + ((n % 7) + 1);
  }
  function initials(name) {
    var raw = String(name || '').trim();
    if (!raw || raw.indexOf('@') !== -1) return '?';
    var bits = raw.split(/\s+/).filter(Boolean);
    if (bits.length >= 2) return (bits[0].charAt(0) + bits[1].charAt(0)).toUpperCase();
    var compact = raw.replace(/[^a-z0-9]/gi, '');
    if (compact.length >= 2) return compact.slice(0, 2).toUpperCase();
    return (raw.charAt(0) || '?').toUpperCase();
  }
  // The server may put an email in the name field when no display name is saved.
  function daysLabel(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    if (n === 1) return '1 day left';
    return n + ' days left';
  }
  var SYSTEM_THREAD = '00000000-0000-0000-0000-000000000001';
  var mutedUntil = null;
  function isSystemThread(id) {
    return String(id || '') === SYSTEM_THREAD;
  }
  function isMutedNow() {
    if (!mutedUntil) return false;
    var t = new Date(mutedUntil).getTime();
    return !isNaN(t) && t > Date.now();
  }
  function formatMuteUntil(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function muteBannerHtml() {
    if (!isMutedNow()) return '';
    return '<div class="mute-banner" id="msg-mute-banner"><b>Posting and messaging are muted</b> until ' +
      esc(formatMuteUntil(mutedUntil)) +
      '. Workouts, Calendar, and Tracking keep working.</div>';
  }
  function threadHeading(person) {
    person = person || {};
    if (person.system || isSystemThread(person.id)) {
      return { sub: '', life: '' };
    }
    var plan = person.plan || '';
    if (person.temporary) {
      return {
        sub: plan,
        life: person.canSend === false ? 'Read only' : daysLabel(person.daysLeft)
      };
    }
    return {
      sub: plan ? plan + (plan !== 'Trainer' ? ' · Linked' : '') : '',
      life: ''
    };
  }
  function personTitle(p) {
    p = p || {};
    if (p.system || isSystemThread(p.id)) return 'Coach Trainer App';
    var raw = String(p.display_name || p.name || '').replace(/^\s+|\s+$/g, '');
    var plan = String(p.plan || p.membership || '');
    // Check Master Trainer before the generic trainer fallback. "Master Trainer"
    // contains "trainer", and the profile label helper used to collapse it too.
    if ((!raw || raw.indexOf('@') !== -1) && /master[\s_-]*trainer/i.test(plan)) return 'Master Trainer';
    if (root.WBProfile && root.WBProfile.label) {
      var labeled = root.WBProfile.label(p);
      if (labeled) return labeled;
    }
    if (raw && raw.indexOf('@') === -1) return raw;
    if (/enthusiast/i.test(plan)) return 'Enthusiast';
    if (/master[\s_-]*trainer/i.test(plan)) return 'Master Trainer';
    if (/trainer/i.test(plan)) return 'Trainer';
    return 'Client';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function whenLabel(value) {
    if (!value) return '';
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  function whenParts(value) {
    if (!value) return { date: '', time: '', today: false };
    var d = new Date(value);
    if (isNaN(d.getTime())) return { date: '', time: '', today: false };
    var now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return { date: 'Today', time: d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), today: true };
    }
    var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return { date: 'Yesterday', time: '', today: false };
    return { date: d.toLocaleDateString([], { month: 'short', day: 'numeric' }), time: '', today: false };
  }
  function knownTier(label) {
    return label === 'Free Client' || label === 'Enthusiast' || label === 'Trainer' || label === 'Master Trainer';
  }
  function profileTierHtml(label) {
    var text = String(label || '');
    if (!knownTier(text)) return '<span class="mute">' + esc(text) + '</span>';
    var paid = text !== 'Free Client';
    return '<span class="profile-tier ' + (paid ? 'is-paid' : 'is-free') + '">' + esc(text) + '</span>';
  }
  function newId() {
    var c = (root && root.crypto) || (typeof crypto !== 'undefined' ? crypto : null);
    if (c && c.randomUUID) return c.randomUUID();
    var hex = '';
    for (var i = 0; i < 32; i++) hex += Math.floor(Math.random() * 16).toString(16);
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-a' + hex.slice(17, 20) + '-' + hex.slice(20, 32);
  }
  function pollMs() {
    var n = Number(root && root.__wbMessagePollMs);
    if (n >= 200 && n <= 60000) return n;
    return 5000;
  }
  function currentThread() {
    var raw = typeof location !== 'undefined' && location.hash ? location.hash : '';
    var parts = raw.replace(/^#\/?/, '').split('?')[0].split('/');
    if (parts[0] !== 'messages' || !parts[1]) return '';
    try { return decodeURIComponent(parts[1]); } catch (e) { return parts[1]; }
  }
  function isUnavailable(err) {
    return !!(err && /not available yet|not ready/i.test(err.message || ''));
  }
  function isClosed(err) {
    return !!(err && /no connection/i.test(err.message || ''));
  }

  var ctx = null, gen = 0, openId = '', timer = 0, unwatch = null, onVis = null, listSeq = 0;
  var drafts = {}, draftGen = {}, attempts = {}, inflight = {}, cache = {}, threadSeq = {}, marked = {};

  function saveDraftFromDom() {
    if (typeof document === 'undefined' || !openId) return;
    var box = document.getElementById('msg-text');
    if (!box) return;
    drafts[openId] = box.value;
  }
  function stop() {
    saveDraftFromDom();
    mutedUntil = null;
    if (ctx && ctx.titleEl) ctx.titleEl.classList.remove('title-system');
    openId = '';
    gen += 1;
    if (timer) clearInterval(timer);
    timer = 0;
    if (onVis && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVis);
      onVis = null;
    }
    if (unwatch) {
      var off = unwatch;
      unwatch = null;
      try { off(); } catch (e) {}
    }
  }
  function ensureLive(refresh) {
    if (timer) return;
    var myGen = gen;
    timer = setInterval(function () {
      if (myGen !== gen || (typeof document !== 'undefined' && document.hidden)) return;
      refresh();
    }, pollMs());
    onVis = function () {
      if (myGen !== gen || document.hidden) return;
      refresh();
    };
    document.addEventListener('visibilitychange', onVis);
    var auth = root.WBAuth;
    if (!auth || !auth.watchMessages) return;
    auth.watchMessages(function () {
      if (myGen !== gen || document.hidden) return;
      refresh();
    }).then(function (off) {
      if (myGen !== gen) { if (off) off(); return; }
      unwatch = off;
    }).catch(function () {});
  }
  function syncButton(id) {
    if (currentThread() !== id || typeof document === 'undefined') return;
    var btn = document.getElementById('msg-send');
    if (btn) btn.disabled = !!inflight[id];
  }
  function applyServer(id, serverList) {
    cache[id] = applyServerList(serverList, cache[id]);
  }
  function absorb(id, row) {
    if (!row || row.id == null) return;
    cache[id] = mergeById(cache[id] || [], [{
      id: row.id,
      mine: row.mine !== false,
      body: row.body,
      at: row.at,
      readAt: row.readAt || null
    }]).sort(byTime);
  }
  function paintBubbles(id) {
    var thread = document.getElementById('thread');
    if (!thread) return;
    var list = cache[id] || [];
    var sig = list.map(function (m) { return m.id; }).join(',');
    if (list.length && thread.getAttribute('data-sig') === sig) return;
    var html = list.map(function (m) {
      return '<div class="bubble' + (m.mine ? ' me' : '') + '" data-id="' + esc(m.id) + '"><span>' + esc(m.body) + '</span><span class="when">' + esc(whenLabel(m.at)) + '</span></div>';
    }).join('');
    if (!list.length) html = '<p class="mute" id="thread-empty">' + (isSystemThread(id) ? 'No notices yet.' : 'No messages yet.') + '</p>';
    var prev = thread.getAttribute('data-sig');
    thread.innerHTML = html;
    thread.setAttribute('data-sig', sig);
    var box = document.getElementById('msg-text');
    if (list.length && prev !== sig && box && document.activeElement !== box) {
      var last = thread.lastElementChild;
      if (last && last.scrollIntoView) last.scrollIntoView({ block: 'end' });
    }
  }
  function profileTap(personId, name, inner) {
    if (!personId || (root.WBPublicProfile && !WBPublicProfile.hitHtml)) return inner;
    if (root.WBPublicProfile && WBPublicProfile.hitHtml) {
      return WBPublicProfile.hitHtml(personId, name, inner);
    }
    return inner;
  }
  function personFace(title, path) {
    if (root.WBProfile && WBProfile.avatarMarkup) {
      return WBProfile.avatarMarkup({
        name: title,
        path: path || '',
        initials: initials(title),
        className: 'av ' + toneOf(title),
        attrs: ' aria-hidden="true"'
      });
    }
    return '<span class="av ' + toneOf(title) + '" aria-hidden="true">' + esc(initials(title)) + '</span>';
  }
  function personPlanHtml(p) {
    if (p.system || isSystemThread(p.id)) return '<span class="mute">Official notices</span>';
    var heading = threadHeading(p);
    var plan = heading.life ? (heading.sub || '') : (p.plan || '');
    var html = '<span class="person-tier-copy">';
    if (plan) html += profileTierHtml(plan);
    if (heading.life) html += '<span class="mute tier-note">' + (plan ? ' · ' : '') + esc(heading.life) + '</span>';
    html += '</span>';
    return html;
  }
  function personRow(p) {
    var unread = Number(p.unread) || 0;
    var title = personTitle(p);
    var when = whenParts(p.at);
    var system = !!(p.system || isSystemThread(p.id));
    var face = personFace(title, p.avatarPath || '');
    if (!system) face = profileTap(p.id, title, face);
    return '<button type="button" class="person" data-thread="' + esc(p.id) + '">' +
      '<span class="person-head">' +
      face +
      '<span class="grow"><span class="person-line"><span class="name">' + (root.WBProfile ? WBProfile.nameHtml(title, !!p.verified) : esc(title)) + '</span>' +
      '<span class="mute person-when">' + esc(when.date) + '</span></span>' +
      '<span class="person-line person-tier-line">' + personPlanHtml(p) +
      (when.time ? '<span class="mute person-time">' + esc(when.time) + '</span>' : '') +
      '</span></span></span>' +
      '<span class="person-preview"><span class="preview">' + esc(p.preview || 'No messages yet') + '</span>' +
      (unread ? '<span class="count">' + esc(unread) + '</span>' : '') + '</span></button>';
  }
  function ask(message) {
    if (root && typeof root.confirm === 'function') return root.confirm(message);
    return true;
  }
  function decideRequest(id, approve) {
    var auth = root.WBAuth;
    if (!auth || !auth.trainerRequestDecide) return;
    Promise.resolve().then(function () { return auth.trainerRequestDecide(id, approve); }).then(function () {
      if (ctx && ctx.toast) ctx.toast(approve ? 'Approved. They can message you for 7 days.' : 'Declined.');
      if (ctx && ctx.onBadges) ctx.onBadges();
      loadThreads(true);
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast((err && err.message) || 'Could not update that request.');
    });
  }
  function endTemporary() {
    var id = currentThread();
    if (!id || !ask('End this conversation?')) return;
    var auth = root.WBAuth;
    if (!auth || !auth.endTemporary) return;
    Promise.resolve().then(function () { return auth.endTemporary(id); }).then(function () {
      if (ctx) ctx.go('#/messages');
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast((err && err.message) || 'Could not end that conversation.');
    });
  }
  function onClick(e) {
    if (root.WBPublicProfile && WBPublicProfile.handleEvent && WBPublicProfile.handleEvent(e)) return;
    var t = e.target && e.target.closest ? e.target.closest('#msg-send, #temp-end, [data-thread-back], [data-thread], [data-request-approve], [data-request-decline], [data-public-profile]') : null;
    if (!t || !ctx) return;
    if (t.hasAttribute('data-public-profile')) return;
    if (t.id === 'msg-send') return sendCurrent();
    if (t.id === 'temp-end') return endTemporary();
    if (t.hasAttribute('data-thread-back')) return ctx.go('#/messages');
    var approveId = t.getAttribute('data-request-approve');
    if (approveId) return decideRequest(approveId, true);
    var declineId = t.getAttribute('data-request-decline');
    if (declineId) return decideRequest(declineId, false);
    var id = t.getAttribute('data-thread');
    if (id) ctx.go('#/messages/' + encodeURIComponent(id));
  }
  function showUnavailable(err) {
    if (!ctx) return;
    openId = '';
    ctx.titleEl.textContent = 'Messages';
    ctx.backBtn.hidden = true;
    var detail = (err && err.message) || 'Messages are not available yet. Apply the messages SQL in the Supabase SQL editor.';
    ctx.app.innerHTML = '<div class="card" id="messages-wait"><div class="name">Not available yet</div><p class="mute">' + esc(detail) + '</p></div>';
    ctx.app.onclick = null;
  }
  function showClosed() {
    if (!ctx) return;
    openId = '';
    ctx.titleEl.textContent = 'Messages';
    ctx.backBtn.hidden = false;
    ctx.app.innerHTML = '<div class="card" id="messages-closed"><div class="name">Conversation closed</div>' +
      '<p class="mute">This conversation is hidden because the connection has ended.</p></div>' +
      '<button type="button" data-thread-back style="width:100%">All messages</button>';
    ctx.app.onclick = onClick;
  }
  function showFailure(err) {
    if (isUnavailable(err)) return showUnavailable(err);
    if (isClosed(err)) return showClosed();
    if (!ctx) return;
    openId = '';
    ctx.titleEl.textContent = 'Messages';
    ctx.backBtn.hidden = true;
    ctx.app.innerHTML = '<div class="errs" id="messages-error">' + esc((err && err.message) || 'Could not load messages') + '</div>';
    ctx.app.onclick = null;
  }
  function facePaths(rows) {
    var out = [];
    (rows || []).forEach(function (row) {
      if (row && (row.avatarPath || row.avatar_path)) out.push(row.avatarPath || row.avatar_path);
    });
    return out;
  }
  function showList(data) {
    if (!ctx) return Promise.resolve();
    var seq = listSeq;
    var myGen = gen;
    data = data || {};
    // Always take the fresh server value so an unmute (null) clears the banner.
    mutedUntil = data.mutedUntil || null;
    var threads = (data.threads || []).slice();
    threads.sort(function (a, b) {
      var as = a && (a.system || isSystemThread(a.id)) ? 0 : 1;
      var bs = b && (b.system || isSystemThread(b.id)) ? 0 : 1;
      return as - bs;
    });
    var requests = data.requests || [];
    var paths = facePaths(threads).concat(facePaths(requests));
    var warm = (root.WBAuth && typeof root.WBAuth.avatarUrls === 'function')
      ? Promise.resolve().then(function () { return root.WBAuth.avatarUrls(paths); }).then(function () {}, function () {})
      : (root.WBProfile && WBProfile.warmAvatars ? WBProfile.warmAvatars(paths) : Promise.resolve());
    return warm.then(function () {
      if (!ctx || myGen !== gen || seq !== listSeq || currentThread()) return;
      openId = '';
      ctx.titleEl.textContent = 'Messages';
      ctx.backBtn.hidden = true;
      var h = muteBannerHtml();
      if (requests.length && root.WBHub && root.WBHub.requestCardsHtml) {
        h += '<h2 class="hub-replies-h" id="request-heading">Requests</h2><div id="request-list">' + root.WBHub.requestCardsHtml(requests) + '</div>';
      }
      if (!threads.length) {
        h += '<div class="empty" id="thread-list">' + (data.role === 'trainer' ? 'No linked people yet.' : 'You are not connected to a trainer.') + '</div>';
      } else {
        h += '<div id="thread-list">';
        threads.forEach(function (p) { h += personRow(p); });
        h += '</div>';
      }
      ctx.app.innerHTML = h;
      ctx.app.onclick = onClick;
      if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
    });
  }
  function showThread(id, data) {
    if (!ctx) return;
    var person = (data && data.person) || {};
    if (data && data.mutedUntil) mutedUntil = data.mutedUntil;
    var heading = threadHeading(person);
    var system = !!(person.system || isSystemThread(id) || isSystemThread(person.id));
    var canSend = !system && !isMutedNow() && person.canSend !== false && (person.temporary ? person.canSend !== false : true);
    var shell = document.getElementById('talk');
    var existing = document.getElementById('msg-text');
    if (shell && shell.getAttribute('data-person') === id && shell.getAttribute('data-send') === (canSend ? '1' : '0') && (existing || !canSend)) {
      var life = document.getElementById('days-left');
      if (life) life.textContent = heading.life;
      paintBubbles(id);
      syncButton(id);
      return;
    }
    openId = id;
    var title = personTitle(person);
    var nameHtml = (root.WBProfile && person.verified) ? WBProfile.nameHtml(title, true) : esc(title);
    var path = person.avatarPath || person.avatar_path || '';
    function paintTitle() {
      if (!ctx || !ctx.titleEl || openId !== id || currentThread() !== id) return;
      ctx.titleEl.classList.toggle('title-system', isSystemThread(id) || !!person.system);
      var face = '';
      if (path && root.WBProfile && WBProfile.avatarMarkup) {
        var markup = personFace(title, path);
        if (markup.indexOf('<img') !== -1) face = markup;
      }
      if (face) ctx.titleEl.innerHTML = face + nameHtml;
      else if (root.WBProfile && person.verified) ctx.titleEl.innerHTML = nameHtml;
      else ctx.titleEl.textContent = title;
    }
    var known = !path || (root.WBAuth && root.WBAuth.avatarKnown && root.WBAuth.avatarKnown(path));
    if (!known && root.WBProfile && WBProfile.warmAvatars) WBProfile.warmAvatars([path]).then(paintTitle);
    paintTitle();
    ctx.backBtn.hidden = false;
    var h = muteBannerHtml() + '<div id="talk" data-person="' + esc(id) + '" data-send="' + (canSend ? '1' : '0') + '">';
    if (!system && root.WBPublicProfile && WBPublicProfile.bundleHtml) {
      h += WBPublicProfile.bundleHtml({
        id: person.id || id,
        name: title,
        plan: person.plan || heading.sub,
        role: person.plan,
        verified: !!person.verified,
        avatarPath: path,
        temporary: !!person.temporary,
        system: false
      });
      if (heading.life) h += '<p id="days-left">' + esc(heading.life) + '</p>';
      if (WBPublicProfile.talkRuleHtml) h += WBPublicProfile.talkRuleHtml();
    } else if (heading.sub) {
      h += '<p class="mute" id="with">' + esc(heading.sub) + '</p>';
      if (heading.life) h += '<p id="days-left">' + esc(heading.life) + '</p>';
    } else if (heading.life) {
      h += '<p id="days-left">' + esc(heading.life) + '</p>';
    }
    if (person.temporary) {
      h += '<button type="button" id="temp-end">End conversation</button>';
      if (canSend && heading.sub && heading.sub !== 'Trainer') {
        h += '<p class="mute" id="temp-note">To take this person on, send a link code from Account.</p>';
      }
    }
    h += '<div class="thread" id="thread"></div></div>';
    if (canSend) {
      h += '<div class="dock"><div class="inner composer"><input id="msg-text" placeholder="Message" autocomplete="off" maxlength="2000">' +
        '<button type="button" class="pri" id="msg-send"' + (inflight[id] ? ' disabled' : '') + '>Send</button></div></div>';
    } else if (system) {
      h += '<p class="mute" id="thread-readonly">Official notices from Coach Trainer App. Replies are disabled.</p>';
    } else if (isMutedNow()) {
      h += '<p class="mute" id="thread-readonly">Messaging is muted until ' + esc(formatMuteUntil(mutedUntil)) + '.</p>';
    } else {
      h += '<p class="mute" id="thread-readonly">This conversation is read-only.</p>';
    }
    ctx.app.innerHTML = h;
    ctx.app.onclick = onClick;
    if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
    var box = document.getElementById('msg-text');
    if (box) {
      box.value = drafts[id] || '';
      box.oninput = function () {
        drafts[id] = box.value;
        draftGen[id] = (draftGen[id] || 0) + 1;
        if (attempts[id] && attempts[id].body !== cleanBody(box.value) && !inflight[id]) delete attempts[id];
      };
      box.onkeydown = function (e) {
        if (e.key === 'Enter') { e.preventDefault(); sendCurrent(); }
      };
    }
    paintBubbles(id);
  }
  function noteRead(id, messages) {
    var auth = root.WBAuth;
    if (!auth || !auth.markRead) return;
    var fresh = [];
    (messages || []).forEach(function (m) {
      if (m && !m.mine && !m.readAt && !marked[m.id]) fresh.push(m.id);
    });
    if (!fresh.length) return;
    fresh.forEach(function (mid) { marked[mid] = 1; });
    Promise.resolve(auth.markRead(id)).then(function () {
      if (ctx && ctx.onBadges) ctx.onBadges();
    }, function () {
      fresh.forEach(function (mid) { delete marked[mid]; });
    });
  }
  function loadThreads(quiet) {
    var auth = root.WBAuth;
    var myGen = gen;
    var seq = ++listSeq;
    if (!ctx) return Promise.resolve();
    if (!auth || !auth.threads) { showUnavailable(); return Promise.resolve(); }
    if (!quiet) {
      ctx.titleEl.textContent = 'Messages';
      ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    }
    return Promise.resolve().then(function () { return auth.threads(); }).then(function (data) {
      if (myGen !== gen || seq !== listSeq || currentThread()) return;
      return showList(data || {}).then(function () {
        if (myGen !== gen || seq !== listSeq || currentThread()) return;
        ensureLive(function () { loadThreads(true); });
      });
    }, function (err) {
      if (myGen !== gen || seq !== listSeq || currentThread()) return;
      if (quiet && (document.getElementById('thread-list') || document.getElementById('messages-wait'))) return;
      showFailure(err);
    });
  }
  function loadThread(id, quiet) {
    var auth = root.WBAuth;
    var myGen = gen;
    var seq = (threadSeq[id] = (threadSeq[id] || 0) + 1);
    if (!ctx) return Promise.resolve();
    if (!auth || !auth.messages) { showUnavailable(); return Promise.resolve(); }
    if (!quiet && !document.getElementById('msg-text')) {
      ctx.titleEl.textContent = 'Messages';
      ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    }
    var muteP = auth.moderationNotices
      ? Promise.resolve().then(function () { return auth.moderationNotices(); }).catch(function () { return null; })
      : (auth.threads ? Promise.resolve().then(function () { return auth.threads(); }).catch(function () { return null; }) : Promise.resolve(null));
    return Promise.all([
      Promise.resolve().then(function () { return auth.messages(id); }),
      muteP
    ]).then(function (pair) {
      var data = pair[0] || {};
      var extra = pair[1] || {};
      if (extra.mutedUntil) mutedUntil = extra.mutedUntil;
      else if (extra.mutedUntil === null) mutedUntil = null;
      if (myGen !== gen || threadSeq[id] !== seq || currentThread() !== id) return;
      applyServer(id, (data && data.messages) || []);
      noteRead(id, data && data.messages);
      showThread(id, data || {});
      ensureLive(function () { if (currentThread() === id) loadThread(id, true); });
    }, function (err) {
      if (myGen !== gen || threadSeq[id] !== seq || currentThread() !== id) return;
      if (isClosed(err)) {
        if (timer) clearInterval(timer);
        timer = 0;
        return showClosed();
      }
      if (quiet && document.getElementById('talk')) return;
      showFailure(err);
    });
  }
  function settle(id, attemptId) {
    if (inflight[id] && inflight[id].id === attemptId) delete inflight[id];
    syncButton(id);
  }
  function finishOk(id, attempt, text, genAt, row) {
    settle(id, attempt.id);
    if (attempts[id] && attempts[id].id === attempt.id) delete attempts[id];
    if ((draftGen[id] || 0) === genAt) {
      drafts[id] = '';
      if (currentThread() === id && typeof document !== 'undefined') {
        var input = document.getElementById('msg-text');
        if (input && cleanBody(input.value) === text) input.value = '';
      }
    }
    // Do not bump the load sequence. A send that finishes after this
    // conversation was closed and opened again must not throw away the
    // load that replaces "Loading…".
    absorb(id, row);
    if (currentThread() === id) paintBubbles(id);
  }
  function finishErr(id, attempt, err) {
    settle(id, attempt.id);
    if (currentThread() === id && ctx && ctx.toast) ctx.toast((err && err.message) || 'Could not send');
  }
  function sendCurrent() {
    var id = currentThread();
    if (!id || inflight[id] || isSystemThread(id) || isMutedNow()) return;
    var box = typeof document !== 'undefined' ? document.getElementById('msg-text') : null;
    if (!box) return;
    var text = cleanBody(box.value);
    if (!text) return;
    var auth = root.WBAuth;
    if (!auth || !auth.sendMessage) return showUnavailable();
    var genAt = draftGen[id] || 0;
    var attempt = prepareAttempt(attempts[id], text, newId);
    attempts[id] = attempt;
    inflight[id] = { id: attempt.id, body: text };
    // The request settles the button. A timer must not call this a failure,
    // or a slow success could be sent again as a second message.
    syncButton(id);
    Promise.resolve().then(function () {
      return auth.sendMessage(id, attempt.id, text);
    }).then(function (row) {
      finishOk(id, attempt, text, genAt, row);
    }, function (err) {
      finishErr(id, attempt, err);
    });
  }
  function refresh() {
    if (!ctx) return Promise.resolve();
    var id = currentThread();
    if (id) return loadThread(id, true);
    return loadThreads(true);
  }
  function mount(next) {
    stop();
    ctx = next || null;
    if (!ctx) return;
    ctx.backBtn.hidden = false;
    if (currentThread()) loadThread(currentThread(), false);
    else loadThreads(false);
  }

  var api = {
    cleanBody: cleanBody,
    mergeById: mergeById,
    applyServerList: applyServerList,
    prepareAttempt: prepareAttempt,
    initials: initials,
    daysLabel: daysLabel,
    threadHeading: threadHeading,
    personTitle: personTitle,
    SYSTEM_THREAD: SYSTEM_THREAD,
    mount: mount,
    stop: stop,
    refresh: refresh
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBMessages = api;
})(typeof window !== 'undefined' ? window : globalThis);
