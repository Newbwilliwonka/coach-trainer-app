/* Trainer Hub. Public to approved accounts. No network in the helpers. */
(function (root) {
  'use strict';

  var TITLE_MAX = 120;
  var POST_MAX = 4000;
  var REPLY_MAX = 2000;
  var NOTE_MAX = 300;
  var ROLES = { 'Free Client': 1, Enthusiast: 1, Trainer: 1, 'Master Trainer': 1, Member: 1 };
  var hubIsAdmin = false;
  var hubMutedUntil = null;

  function clean(s) {
    return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function roleOf(value) {
    var role = clean(value);
    return ROLES[role] ? role : 'Member';
  }
  function publicName(name, role) {
    var text = clean(name);
    var label = roleOf(role);
    if (!text || text.indexOf('@') !== -1) {
      if (label === 'Free Client') return 'Client';
      return label;
    }
    return text;
  }
  function authorOf(row) {
    row = row || {};
    var nested = row.author || {};
    var path = nested.avatarPath || nested.avatar_path || row.avatarPath || row.avatar_path || row.authorAvatarPath || row.author_avatar_path || '';
    return {
      id: nested.id || row.authorId || row.author_id || '',
      name: publicName(nested.name != null ? nested.name : row.authorName, nested.role != null ? nested.role : row.authorRole),
      role: roleOf(nested.role != null ? nested.role : row.authorRole),
      verified: !!(nested.verified != null ? nested.verified : row.authorVerified),
      avatarPath: String(path || '')
    };
  }
  function validatePost(input) {
    input = input || {};
    var title = clean(input.title);
    var body = clean(input.body);
    if (!title) return { ok: false, message: 'Enter a title.' };
    if (title.length > TITLE_MAX) return { ok: false, message: 'That title is too long.' };
    if (!body) return { ok: false, message: 'Enter a post.' };
    if (body.length > POST_MAX) return { ok: false, message: 'That post is too long.' };
    return { ok: true, message: '', title: title, body: body };
  }
  function validateReply(input) {
    var body = clean(input && (input.body != null ? input.body : input));
    if (!body) return { ok: false, message: 'Enter a reply.' };
    if (body.length > REPLY_MAX) return { ok: false, message: 'That reply is too long.' };
    return { ok: true, message: '', body: body };
  }
  function validateRequest(note) {
    var text = clean(note);
    if (text.length > NOTE_MAX) return { ok: false, message: 'Keep the note short.', note: text };
    return { ok: true, message: '', note: text };
  }
  function serviceLabel(value) {
    if (root.WBProfile && root.WBProfile.serviceLabel) return root.WBProfile.serviceLabel(value);
    if (value === 'online') return 'Online';
    if (value === 'in_person') return 'In person';
    if (value === 'both') return 'In Person and Online';
    return '';
  }
  // Search result cards and the request form. The profile picker stays "Online".
  function searchServiceLabel(value) {
    var label = serviceLabel(value);
    if (label === 'Online') return 'Online only';
    return label;
  }
  function offeredOnline(row) {
    var service = row && (row.serviceType || row.service_type);
    return service === 'online' || service === 'both';
  }
  function viewerOf(profile) {
    var P = root.WBProfile;
    return {
      finder: !!(P && P.canFindTrainers && P.canFindTrainers(profile)),
      inbox: !!(P && P.canListInSearch && P.canListInSearch(profile))
    };
  }
  function isMutedNow() {
    if (!hubMutedUntil) return false;
    var t = new Date(hubMutedUntil).getTime();
    return !isNaN(t) && t > Date.now();
  }
  function formatMuteUntil(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function muteBannerHtml() {
    if (!isMutedNow()) return '';
    return '<div class="mute-banner" id="hub-mute-banner"><b>Posting and messaging are muted</b> until ' +
      esc(formatMuteUntil(hubMutedUntil)) +
      '. Workouts, Calendar, and Tracking keep working.</div>';
  }
  function applyViewerFlags(profile, notices) {
    var email = profile && profile.email;
    hubIsAdmin = !!(root.WBProfile && root.WBProfile.isAdminEmail && root.WBProfile.isAdminEmail(email));
    hubMutedUntil = notices && notices.mutedUntil ? notices.mutedUntil : null;
  }
  function loadViewerFlags() {
    var auth = root.WBAuth;
    var profileP = auth && auth.profile
      ? Promise.resolve().then(function () { return auth.profile(); }).catch(function () { return null; })
      : Promise.resolve(null);
    var noticeP = auth && auth.moderationNotices
      ? Promise.resolve().then(function () { return auth.moderationNotices(); }).catch(function () { return null; })
      : Promise.resolve(null);
    return Promise.all([profileP, noticeP]).then(function (pair) {
      applyViewerFlags(pair[0], pair[1]);
      return pair[0];
    });
  }
  function deleteBtnClass() {
    return hubIsAdmin ? 'sm hub-del' : 'sm danger';
  }
  function previewText(body) {
    var text = clean(body).replace(/\s+/g, ' ');
    if (text.length > 140) return text.slice(0, 139) + '…';
    return text;
  }
  function timeValue(value) {
    var t = new Date(value).getTime();
    return isNaN(t) ? 0 : t;
  }
  function welcomePinned(row) {
    return !!(row && row.welcomeUnread && (row.welcomePinnedAt || row.welcome_pinned_at));
  }
  function sortPosts(rows) {
    return (rows || []).slice().sort(function (a, b) {
      var pin = (welcomePinned(b) ? 1 : 0) - (welcomePinned(a) ? 1 : 0);
      if (pin) return pin;
      var d = timeValue(b.activityAt || b.createdAt) - timeValue(a.activityAt || a.createdAt);
      if (d) return d;
      return String(b.id).localeCompare(String(a.id));
    });
  }
  function sortReplies(rows) {
    return (rows || []).slice().sort(function (a, b) {
      var d = timeValue(a.createdAt) - timeValue(b.createdAt);
      if (d) return d;
      return String(a.id).localeCompare(String(b.id));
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
  function profileTierHtml(role) {
    var label = roleOf(role);
    if (!knownTier(label)) return '<span class="mute">' + esc(label) + '</span>';
    var paid = label !== 'Free Client';
    return '<span class="profile-tier ' + (paid ? 'is-paid' : 'is-free') + '">' + esc(label) + '</span>';
  }
  function replyLabel(n) {
    n = Number(n) || 0;
    return n === 1 ? '1 reply' : (n + ' replies');
  }
  function nameHtml(author) {
    var name = author.name;
    if (root.WBProfile && root.WBProfile.nameHtml) return root.WBProfile.nameHtml(name, !!author.verified);
    return esc(name);
  }
  function toneOf(name) {
    var s = String(name || '');
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i);
    return 'c' + ((n % 7) + 1);
  }
  function initialsOf(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length || String(name).indexOf('@') !== -1) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  function badgeHtml(role) {
    var label = roleOf(role);
    return '<span class="pill blue role" data-role="' + esc(label) + '">' + esc(label) + '</span>';
  }
  function faceHtml(name, path) {
    if (root.WBProfile && WBProfile.avatarMarkup) {
      return WBProfile.avatarMarkup({
        name: name,
        path: path || '',
        initials: initialsOf(name),
        className: 'av ' + toneOf(name),
        attrs: ' aria-hidden="true"'
      });
    }
    return '<span class="av ' + toneOf(name) + '" aria-hidden="true">' + esc(initialsOf(name)) + '</span>';
  }
  function profileTap(personId, name, inner, extraClass) {
    if (root.WBPublicProfile && WBPublicProfile.hitHtml) {
      return WBPublicProfile.hitHtml(personId, name, inner, extraClass);
    }
    return inner;
  }
  function faceTapHtml(name, path, personId) {
    return profileTap(personId, name, faceHtml(name, path));
  }
  function bylineHtml(author) {
    author = author || {};
    return '<span class="hub-by">' + faceHtml(author.name, author.avatarPath) + '<span class="name">' + nameHtml(author) + '</span>' + badgeHtml(author.role) + '</span>';
  }
  // Settled profile block: tier under the name, avatar centered between the two lines.
  function profileHeadHtml(author, when, personId) {
    author = author || {};
    var id = personId || author.id || '';
    var face = id ? faceTapHtml(author.name, author.avatarPath, id) : faceHtml(author.name, author.avatarPath);
    var name = id ? profileTap(id, author.name, '<span class="name">' + nameHtml(author) + '</span>', 'pp-name-hit') : ('<span class="name">' + nameHtml(author) + '</span>');
    var h = '<span class="hub-head">' + face;
    h += '<span class="grow"><span class="hub-head-line">' + name;
    if (when) h += '<span class="mute hub-when">' + esc(when) + '</span>';
    h += '</span><span class="hub-head-line hub-tier-line">' + profileTierHtml(author.role) + '</span></span></span>';
    return h;
  }
  function newId() {
    var c = (root && root.crypto) || (typeof crypto !== 'undefined' ? crypto : null);
    if (c && c.randomUUID) return c.randomUUID();
    var hex = '';
    for (var i = 0; i < 32; i++) hex += Math.floor(Math.random() * 16).toString(16);
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-a' + hex.slice(17, 20) + '-' + hex.slice(20, 32);
  }
  function parts() {
    var raw = typeof location !== 'undefined' && location.hash ? location.hash : '';
    var bits = raw.replace(/^#\/?/, '').split('?')[0].split('/');
    bits = bits.map(function (bit) {
      try { return decodeURIComponent(bit); } catch (e) { return bit; }
    });
    return bits[0] === 'hub' ? bits : ['hub'];
  }
  function listTools(opts) {
    opts = opts || {};
    var h = '';
    if (opts.finder) {
      h += '<button type="button" class="pri" id="hub-find" style="width:100%;margin-bottom:12px">Find a trainer</button>';
    }
    if (opts.inbox) {
      var n = Math.max(0, Number(opts.requestCount) || 0);
      h += '<button type="button" id="hub-requests" style="width:100%;margin-bottom:12px">Requests';
      if (n) {
        h += '<span class="request-count" aria-label="' + esc(n === 1 ? '1 request' : (n + ' requests')) + '">' + esc(String(n)) + '</span>';
      }
      h += '</button>';
    }
    return h;
  }
  function listHtml(rows, opts) {
    var posts = sortPosts(rows);
    var tools = listTools(opts);
    var muted = isMutedNow();
    var newBtn = '<button type="button" class="pri" id="hub-new" style="width:100%;margin-bottom:12px"' + (muted ? ' disabled' : '') + '>New post</button>';
    if (!posts.length) {
      return muteBannerHtml() + tools + newBtn +
        '<div class="empty" id="hub-empty">No posts yet.</div>';
    }
    var h = muteBannerHtml() + tools + newBtn + '<div id="hub-list">';
    posts.forEach(function (row) {
      var author = authorOf(row);
      var when = whenParts(row.activityAt || row.createdAt);
      h += '<button type="button" class="hub-card" data-post="' + esc(row.id) + '">';
      if (welcomePinned(row)) {
        h += '<span class="hub-pin"><svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M9.7 1.4 14.6 6.3l-1.2 1.2-.8-.3-2.2 2.2.3 2.5-1.2 1.2-2.6-2.6-3.5 3.5-.9-.9 3.5-3.5-2.6-2.6 1.2-1.2 2.5.3 2.2-2.2-.3-.8z"/></svg>Pinned</span>';
      }
      h += '<span class="hub-head">' + faceTapHtml(author.name, author.avatarPath, author.id);
      h += '<span class="grow"><span class="hub-head-line"><b>' + nameHtml(author) + '</b>';
      h += '<span class="mute hub-when">' + esc(when.date) + '</span></span>';
      h += '<span class="hub-head-line hub-tier-line">' + profileTierHtml(author.role);
      if (when.time) h += '<span class="mute hub-time">' + esc(when.time) + '</span>';
      h += '</span></span></span>';
      h += '<span class="row hub-line"><span class="name">' + esc(row.title || '') + '</span></span>';
      h += '<span class="hub-body">' + esc(previewText(row.body)) + '</span>';
      h += '<span class="hub-reply-meta"><span class="mute">' + esc(replyLabel(row.replyCount)) + '</span>';
      var unread = Math.max(0, Number(row.unreadReplies) || 0);
      if (unread) {
        h += '<span class="request-count" aria-label="' + esc(unread === 1 ? '1 unread reply' : (unread + ' unread replies')) + '">' + esc(String(unread)) + '</span>';
      }
      h += '</span></button>';
    });
    h += '</div>';
    return h;
  }
  function formHtml(post) {
    var editing = !!(post && post.id);
    var title = editing ? post.title : '';
    var body = editing ? post.body : '';
    var h = '<form id="hub-form" data-id="' + esc(editing ? post.id : '') + '">';
    h += '<label for="hub-title">Title</label>';
    h += '<input id="hub-title" maxlength="' + TITLE_MAX + '" autocomplete="off" value="' + esc(title) + '">';
    h += '<label for="hub-body">Post</label>';
    h += '<textarea id="hub-body" maxlength="' + POST_MAX + '" rows="8">' + esc(body) + '</textarea>';
    h += '<p class="errs" id="hub-error" hidden></p>';
    h += '<button type="button" class="pri" id="hub-save" style="width:100%;margin-top:12px">' + (editing ? 'Save' : 'Post') + '</button>';
    h += '</form>';
    return h;
  }
  function replyCardHtml(reply, editingId) {
    var author = authorOf(reply);
    var h = '<article class="card hub-reply" data-reply="' + esc(reply.id) + '">';
    h += profileHeadHtml(author, whenLabel(reply.createdAt), author.id);
    if (editingId && editingId === reply.id) {
      h += '<label for="hub-reply-edit">Reply</label>';
      h += '<textarea id="hub-reply-edit" maxlength="' + REPLY_MAX + '" rows="4">' + esc(reply.body || '') + '</textarea>';
      h += '<p class="errs" id="hub-reply-error" hidden></p>';
      h += '<div class="actions"><button type="button" class="pri" data-reply-save="' + esc(reply.id) + '">Save</button>';
      h += '<button type="button" data-reply-cancel>Cancel</button></div>';
    } else {
      h += '<p class="hub-body">' + esc(reply.body || '') + '</p><div class="actions">';
      if (reply.mine) {
        h += '<button type="button" class="sm" data-reply-edit="' + esc(reply.id) + '"' + (isMutedNow() ? ' disabled' : '') + '>Edit</button>';
        h += '<button type="button" class="' + deleteBtnClass() + '" data-reply-delete="' + esc(reply.id) + '">Delete</button>';
      } else {
        if (reply.reported) {
          h += '<button type="button" class="sm" disabled>Reported</button>';
        } else {
          h += '<button type="button" class="sm" data-reply-report="' + esc(reply.id) + '">Report</button>';
        }
        if (hubIsAdmin) {
          h += '<button type="button" class="sm hub-del" data-reply-delete="' + esc(reply.id) + '">Delete</button>';
        }
      }
      h += '</div>';
    }
    h += '</article>';
    return h;
  }
  function postHtml(post, replies, editingId) {
    var author = authorOf(post);
    var h = '<article class="card" id="hub-post">';
    h += profileHeadHtml(author, whenLabel(post.createdAt), author.id);
    h += '<h2 class="hub-title">' + esc(post.title || '') + '</h2>';
    h += '<p class="hub-body">' + esc(post.body || '') + '</p><div class="actions">';
    if (post.mine) {
      h += '<button type="button" class="sm" id="hub-edit"' + (isMutedNow() ? ' disabled' : '') + '>Edit</button>';
      h += '<button type="button" class="' + deleteBtnClass() + '" id="hub-delete">Delete</button>';
    } else {
      if (post.reported) {
        h += '<button type="button" class="sm" disabled>Reported</button>';
      } else {
        h += '<button type="button" class="sm" id="hub-report">Report</button>';
      }
      if (hubIsAdmin) h += '<button type="button" class="sm hub-del" id="hub-delete">Delete</button>';
    }
    h += '</div></article>';
    h += '<h3 class="hub-replies-h">Replies</h3><div id="hub-replies">';
    var list = sortReplies(replies);
    if (!list.length) h += '<p class="mute" id="hub-no-replies">No replies yet.</p>';
    list.forEach(function (reply) { h += replyCardHtml(reply, editingId); });
    h += '</div>';
    h += '<div class="dock"><div class="inner composer">';
    h += '<textarea id="hub-reply" rows="2" maxlength="' + REPLY_MAX + '" placeholder="Write a reply"' + (isMutedNow() ? ' disabled' : '') + '></textarea>';
    h += '<button type="button" class="pri" id="hub-reply-send"' + (isMutedNow() ? ' disabled' : '') + '>Reply</button>';
    h += '</div></div>';
    return muteBannerHtml() + h;
  }
  function personBits(row) {
    row = row || {};
    var bits = authorOf({
      authorName: row.name != null ? row.name : row.authorName,
      authorRole: row.role != null ? row.role : row.authorRole,
      authorVerified: row.verified != null ? row.verified : row.authorVerified,
      avatarPath: row.avatarPath || row.avatar_path || ''
    });
    bits.id = row.clientId || row.client_id || row.id || bits.id || '';
    return bits;
  }
  function distanceLabel(row) {
    if (!row || (row.distanceMiles == null && row.distance == null)) return '';
    var n = Number(row.distanceMiles != null ? row.distanceMiles : row.distance);
    if (!isFinite(n)) return '';
    var miles = Math.round(n);
    if (miles < 1) miles = 1;
    return miles === 1 ? 'About 1 mi' : ('About ' + miles + ' mi');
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
  function stateAbbrev(state) {
    var text = clean(state);
    if (!text) return '';
    return STATE_ABBR[text.toLowerCase()] || text;
  }
  function placeLabel(row) {
    var city = clean(row && row.city);
    var state = stateAbbrev(row && (row.state != null ? row.state : row.region));
    if (city && state) return city + ', ' + state;
    return city || state;
  }
  function placeText(row, withDistance) {
    var service = row && (row.serviceType || row.service_type);
    if (service === 'online') return '';
    var text = placeLabel(row);
    if (withDistance) {
      var dist = distanceLabel(row);
      if (dist) text = text ? (text + ' · ' + dist) : dist;
    }
    return text;
  }
  function placeLine(row, withDistance) {
    var text = placeText(row, withDistance);
    if (!text) return '';
    return '<p class="mute find-place">' + esc(text) + '</p>';
  }
  function metaLine(row, near) {
    var service = searchServiceLabel(row && (row.serviceType || row.service_type));
    var place = placeText(row, near);
    var parts = [];
    if (service) parts.push(service);
    if (place) parts.push(place);
    if (!parts.length) return '';
    return '<p class="mute find-place">' + esc(parts.join(' · ')) + '</p>';
  }
  function isLinkedTrainer(row) {
    return !!(row && (row.isLinked === true || row.is_linked === true));
  }
  function arrangeTrainers(rows) {
    var linked = null;
    (rows || []).forEach(function (row) {
      if (!linked && isLinkedTrainer(row)) linked = row;
    });
    var others = [];
    (rows || []).forEach(function (row) {
      if (!row || isLinkedTrainer(row)) return;
      if (linked && linked.id != null && String(row.id) === String(linked.id)) return;
      others.push(row);
    });
    return { linked: linked, others: others };
  }
  function trainerCardHtml(row, near, linked) {
    var person = personBits(row);
    var h = '';
    if (linked) {
      h += '<button type="button" class="card find-person find-linked" data-message="' + esc(row.id) + '">';
      h += '<span class="tag find-yours">Your trainer</span>';
    h += profileHeadHtml(person, '', person.id);
    h += metaLine(row, near);
      h += '</button>';
      return h;
    }
    var state = row.request || 'none';
    h += '<article class="card find-person" data-trainer="' + esc(row.id) + '">';
    h += profileHeadHtml(person, '', person.id);
    h += metaLine(row, near);
    if (state === 'open') {
      h += '<button type="button" class="pri" disabled>Requested</button>';
    } else if (state === 'cooldown') {
      h += '<button type="button" class="pri" disabled>Unavailable</button>';
      h += '<p class="mute">You can request this trainer again later.</p>';
    } else {
      h += '<button type="button" class="pri" data-request="' + esc(row.id) + '">Request to message</button>';
    }
    h += '</article>';
    return h;
  }
  function findResultsHtml(result) {
    result = result || {};
    var near = result.mode === 'near';
    var noPin = !!(near && result.noPin);
    var trainers = result.trainers || [];
    if (noPin) trainers = trainers.filter(offeredOnline);
    var h = '<div class="seg" id="find-modes" role="group" aria-label="Search">';
    h += '<button type="button" id="find-online"' + (near ? '' : ' class="on"') + ' aria-pressed="' + (near ? 'false' : 'true') + '">Online only</button>';
    h += '<button type="button" id="find-near"' + (near ? ' class="on"' : '') + ' aria-pressed="' + (near ? 'true' : 'false') + '">Near me</button></div>';
    if (near) {
      h += '<form id="find-near-form" class="card find-near-box">';
      h += '<p class="mute" id="find-near-privacy">Your location is used only for this search and is not saved.</p>';
      if (result.usingSavedPin) h += '<p class="mute" id="find-near-saved">Using your saved pin.</p>';
      h += '<button type="button" class="pri" id="find-locate">Use my location</button>';
      h += '<label for="find-city">Or a city</label>';
      h += '<div class="pin-search-row"><input id="find-city" maxlength="80" autocomplete="address-level2" placeholder="City" enterkeyhint="search">';
      h += '<button type="submit" id="find-city-go">Search</button></div>';
      h += '<p class="errs" id="find-near-error" hidden></p>';
      if (result.unavailable) h += '<p class="mute" id="find-near-wait">' + esc(result.unavailable) + '</p>';
      h += '</form>';
    }
    if (noPin) h += '<p class="mute" id="find-near-pin">Set a pin in your profile to see trainers near you.</p>';
    if (near && !result.searched && !noPin) return h;
    var arranged = arrangeTrainers(trainers);
    if (!arranged.linked && !arranged.others.length) {
      if (noPin) return h;
      h += '<div class="empty" id="find-empty">' + (near
        ? 'No trainers are near that place right now.'
        : 'No trainers are available online right now.') + '</div>';
      return h;
    }
    var showDistance = near && !noPin;
    h += '<div id="find-list">';
    if (arranged.linked) h += trainerCardHtml(arranged.linked, showDistance, true);
    arranged.others.forEach(function (row) {
      h += trainerCardHtml(row, showDistance, false);
    });
    h += '</div>';
    if (arranged.linked && !arranged.others.length) {
      h += '<p class="mute" id="find-none">No other trainers are listed yet.</p>';
    }
    return h;
  }
  function requestFormHtml(trainer) {
    trainer = trainer || {};
    var person = personBits(trainer);
    var service = searchServiceLabel(trainer.serviceType || trainer.service_type);
    var h = '<form id="find-request" data-trainer="' + esc(trainer.id || '') + '">';
    h += '<div class="card find-ask"><div class="find-ask-head">' + faceTapHtml(person.name, person.avatarPath, person.id || trainer.id);
    h += '<div class="grow">' + profileTap(person.id || trainer.id, person.name, '<span class="name">' + nameHtml(person) + '</span>', 'pp-name-hit') + profileTierHtml(person.role) + '</div></div>';
    if (service) h += '<p class="mute">' + esc(service) + '</p>';
    h += placeLine(trainer, false);
    h += '</div>';
    h += '<label for="find-note">Note (optional)</label>';
    h += '<textarea id="find-note" maxlength="' + NOTE_MAX + '" rows="4" placeholder="Say hello"></textarea>';
    h += '<p class="mute bio-count" id="find-count">0/' + NOTE_MAX + '</p>';
    h += '<p class="errs" id="find-error" hidden></p>';
    h += '<button type="button" class="pri" id="find-send" style="width:100%;margin-top:12px">Send request</button>';
    h += '</form>';
    return h;
  }
  function requestCardsHtml(rows) {
    var list = rows || [];
    if (!list.length) return '<div class="empty" id="request-empty">No requests waiting.</div>';
    return list.map(function (row) {
      var person = personBits(row);
      var clientId = row.clientId || row.client_id || '';
      var note = clean(row.note || '');
      var h = '<article class="card" data-request-card="' + esc(row.id) + '">';
      h += '<div class="request-head">' + faceTapHtml(person.name, person.avatarPath, clientId);
      h += '<div class="grow">' + profileTap(clientId, person.name, '<b>' + nameHtml(person) + '</b>', 'pp-name-hit') + profileTierHtml(person.role) + '</div></div>';
      if (note) h += '<div class="mute request-note">' + esc(note) + '</div>';
      h += '<div class="req-actions">';
      h += '<button type="button" class="pri sm" data-request-approve="' + esc(row.id) + '">Approve</button>';
      h += '<button type="button" class="sm" data-request-decline="' + esc(row.id) + '">Decline</button>';
      h += '</div></article>';
      return h;
    }).join('');
  }
  function reportCardsHtml(rows) {
    var list = rows || [];
    if (!list.length) return '<div class="empty" id="hub-reports-empty">No reports waiting.</div>';
    return list.map(function (row) {
      var author = authorOf({
        authorName: row.authorName != null ? row.authorName : (row.author && row.author.name),
        authorRole: row.authorRole != null ? row.authorRole : (row.author && row.author.role),
        authorVerified: row.authorVerified != null ? row.authorVerified : (row.author && row.author.verified),
        avatarPath: row.authorAvatarPath || row.author_avatar_path || (row.author && (row.author.avatarPath || row.author.avatar_path)) || ''
      });
      var reporter = publicName(row.reporterName, 'Member');
      var reporterPath = row.reporterAvatarPath || row.reporter_avatar_path || '';
      var kind = row.kind === 'reply' ? 'reply' : 'post';
      var h = '<article class="card" data-report="' + esc(row.id) + '">';
      h += '<div class="row" style="width:100%;margin:0">' + bylineHtml(author) + '</div>';
      h += '<p class="mute">' + (kind === 'reply' ? 'Reply' : 'Post') + ' · ' + esc(whenLabel(row.createdAt || row.created_at)) + '</p>';
      if (row.title) h += '<p class="hub-report-title">' + esc(row.title) + '</p>';
      h += '<p class="hub-body">' + esc(row.body || '') + '</p>';
      if (reporter) {
        h += '<p class="mute hub-reporter">' + faceHtml(reporter, reporterPath) + '<span>Reported by ' + esc(reporter) + '</span></p>';
      }
      h += '<div class="actions">';
      h += '<button type="button" data-hub-report="view" data-post="' + esc(row.postId || row.post_id || '') + '">View</button>';
      h += '<button type="button" class="danger" data-hub-report="delete" data-id="' + esc(row.id) + '" data-kind="' + kind + '" data-post="' + esc(row.postId || row.post_id || '') + '" data-reply="' + esc(row.replyId || row.reply_id || '') + '">Delete</button>';
      h += '<button type="button" data-hub-report="dismiss" data-id="' + esc(row.id) + '">Dismiss</button>';
      h += '</div></article>';
      return h;
    }).join('');
  }

  var ctx = null, gen = 0, editingReply = '', replyDrafts = {}, postAttempt = null, replyAttempt = null, openCache = null, findCache = null, findSeq = 0, pinSeq = 0, listSeq = 0;

  function ask(message) {
    if (root && typeof root.confirm === 'function') return root.confirm(message);
    return true;
  }
  function failMessage(err, fallback) {
    return (err && err.message) || fallback;
  }
  function showError(id, message) {
    var el = document.getElementById(id);
    if (!el) {
      if (ctx && ctx.toast) ctx.toast(message);
      return;
    }
    el.hidden = false;
    el.textContent = message;
  }
  function stop() {
    gen += 1;
    findSeq += 1;
    listSeq += 1;
    editingReply = '';
    openCache = null;
    ctx = null;
  }
  function showUnavailable(err) {
    if (!ctx) return;
    ctx.titleEl.textContent = 'Trainer Hub';
    ctx.backBtn.hidden = true;
    var detail = failMessage(err, 'Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.');
    ctx.app.innerHTML = '<div class="card" id="hub-wait"><div class="name">Not available yet</div><p class="mute">' + esc(detail) + '</p></div>';
    ctx.app.onclick = null;
  }
  function showFailure(err) {
    if (!ctx) return;
    var msg = failMessage(err, 'Could not load Trainer Hub.');
    if (/not available yet/i.test(msg)) return showUnavailable(err);
    ctx.titleEl.textContent = 'Trainer Hub';
    ctx.backBtn.hidden = true;
    ctx.app.innerHTML = '<div class="errs" id="hub-error">' + esc(msg) + '</div>';
    ctx.app.onclick = null;
  }
  function warmFaces(paths) {
    var auth = root.WBAuth;
    if (auth && typeof auth.avatarUrls === 'function') {
      return Promise.resolve().then(function () { return auth.avatarUrls(paths || []); }).then(function () {}, function () {});
    }
    if (root.WBProfile && WBProfile.warmAvatars) return WBProfile.warmAvatars(paths);
    return Promise.resolve();
  }
  function reportFacePaths(rows) {
    var paths = [];
    (rows || []).forEach(function (row) {
      if (!row) return;
      var authorPath = row.authorAvatarPath || row.author_avatar_path || (row.author && (row.author.avatarPath || row.author.avatar_path)) || '';
      var reporterPath = row.reporterAvatarPath || row.reporter_avatar_path || '';
      if (authorPath) paths.push(authorPath);
      if (reporterPath) paths.push(reporterPath);
    });
    return paths;
  }
  function showList(rows, viewer, requestCount) {
    if (!ctx) return Promise.resolve();
    var seq = listSeq;
    var myGen = gen;
    var paths = [];
    (rows || []).forEach(function (row) {
      var author = authorOf(row);
      if (author.avatarPath) paths.push(author.avatarPath);
    });
    return warmFaces(paths).then(function () {
      if (!ctx || myGen !== gen || seq !== listSeq) return;
      editingReply = '';
      ctx.titleEl.textContent = 'Trainer Hub';
      ctx.backBtn.hidden = true;
      ctx.app.innerHTML = listHtml(rows || [], {
        finder: !!(viewer && viewer.finder),
        inbox: !!(viewer && viewer.inbox),
        requestCount: requestCount
      });
      ctx.app.onclick = onClick;
      if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
    });
  }
  function showComposer(post) {
    if (!ctx) return;
    if (isMutedNow()) {
      ctx.go('#/hub');
      return;
    }
    ctx.titleEl.textContent = post && post.id ? 'Edit post' : 'New post';
    ctx.backBtn.hidden = false;
    ctx.app.innerHTML = muteBannerHtml() + formHtml(post);
    ctx.app.onclick = onClick;
    var form = document.getElementById('hub-form');
    if (form) form.onsubmit = function (e) { e.preventDefault(); savePost(); };
    var box = document.getElementById('hub-body');
    if (box) box.oninput = function () { postAttempt = null; };
  }
  function threadFacePaths(post, replies) {
    var paths = [];
    var author = authorOf(post);
    if (author.avatarPath) paths.push(author.avatarPath);
    (replies || []).forEach(function (reply) {
      var who = authorOf(reply);
      if (who.avatarPath) paths.push(who.avatarPath);
    });
    return paths;
  }
  function holdInitials(scope) {
    if (!scope || !scope.querySelectorAll) return;
    var nodes = scope.querySelectorAll('[data-avatar-fallback]');
    Array.prototype.forEach.call(nodes, function (node) {
      if (node.querySelector && node.querySelector('img')) return;
      var letters = node.getAttribute('data-avatar-fallback') || '';
      if (letters && !node.textContent) node.textContent = letters;
    });
  }
  function showThread(post, replies) {
    if (!ctx || !post) return;
    openCache = { id: post.id, post: post, replies: replies || [] };
    var myGen = gen;
    var postId = post.id;
    ctx.titleEl.textContent = 'Trainer Hub';
    ctx.backBtn.hidden = false;
    ctx.app.innerHTML = postHtml(post, replies || [], editingReply);
    ctx.app.onclick = onClick;
    holdInitials(ctx.app);
    var box = document.getElementById('hub-reply');
    if (box) {
      box.value = replyDrafts[post.id] || '';
      box.oninput = function () {
        replyDrafts[post.id] = box.value;
        replyAttempt = null;
      };
    }
    warmFaces(threadFacePaths(post, replies)).then(function () {
      if (!ctx || myGen !== gen || !openCache || openCache.id !== postId) return;
      if (root.WBProfile && WBProfile.fillAvatars) WBProfile.fillAvatars(ctx.app);
    });
  }
  function paintThread() {
    if (!openCache) return;
    var draft = '';
    var box = document.getElementById('hub-reply');
    if (box) draft = box.value;
    showThread(openCache.post, openCache.replies);
    var again = document.getElementById('hub-reply');
    if (again && openCache) {
      again.value = draft;
      replyDrafts[openCache.id] = draft;
    }
  }
  function withUnread(rows, counts, welcome) {
    var map = {};
    (counts || []).forEach(function (row) {
      if (!row) return;
      var id = row.postId || row.post_id;
      if (!id) return;
      map[String(id)] = Math.max(0, Number(row.unread) || 0);
    });
    var welcomeId = welcome && welcome.unread && welcome.postId ? String(welcome.postId) : '';
    return (rows || []).map(function (row) {
      if (!row) return row;
      var n = map[String(row.id)] || 0;
      var pinned = !!(welcomeId && String(row.id) === welcomeId && (row.welcomePinnedAt || row.welcome_pinned_at));
      if (pinned && !n) n = 1;
      if (!n && !row.unreadReplies && !pinned && !row.welcomeUnread) return row;
      var copy = {};
      Object.keys(row).forEach(function (key) { copy[key] = row[key]; });
      copy.unreadReplies = n;
      copy.welcomeUnread = pinned;
      return copy;
    });
  }
  function loadListData() {
    var auth = root.WBAuth;
    var postsP = Promise.resolve().then(function () { return auth.hubPosts(); });
    var profileP = auth.profile
      ? Promise.resolve().then(function () { return auth.profile(); }).catch(function () { return null; })
      : Promise.resolve(null);
    var countP = auth.trainerRequestCount
      ? Promise.resolve().then(function () { return auth.trainerRequestCount(); }).catch(function () { return 0; })
      : Promise.resolve(0);
    var unreadP = auth.hubUnreadReplies
      ? Promise.resolve().then(function () { return auth.hubUnreadReplies(); }).catch(function () { return []; })
      : Promise.resolve([]);
    var welcomeP = auth.hubWelcomeUnread
      ? Promise.resolve().then(function () { return auth.hubWelcomeUnread(); }).catch(function () { return null; })
      : Promise.resolve(null);
    return Promise.all([postsP, profileP, countP, unreadP, welcomeP]).then(function (pair) {
      return {
        posts: withUnread(pair[0] || [], pair[3] || [], pair[4] || null),
        viewer: pair[1],
        requests: pair[2]
      };
    });
  }
  function loadList(myGen) {
    var auth = root.WBAuth;
    if (!ctx) return;
    if (!auth || !auth.hubPosts) return showUnavailable();
    var seq = ++listSeq;
    ctx.titleEl.textContent = 'Trainer Hub';
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    loadListData().then(function (data) {
      if (!ctx || myGen !== gen || seq !== listSeq || parts()[1]) return;
      return loadViewerFlags().then(function () {
        if (!ctx || myGen !== gen || seq !== listSeq || parts()[1]) return;
        showList(data.posts, viewerOf(data.viewer), data.requests);
      });
    }, function (err) {
      if (!ctx || myGen !== gen || seq !== listSeq) return;
      showFailure(err);
    });
  }
  function hubListShown() {
    return !!(document.getElementById('hub-list') || document.getElementById('hub-empty') || document.getElementById('hub-error') || document.getElementById('hub-wait'));
  }
  function refreshLive() {
    if (!ctx || parts()[1]) return;
    var auth = root.WBAuth;
    if (!auth || !auth.hubPosts) return;
    var myGen = gen;
    var seq = ++listSeq;
    loadListData().then(function (data) {
      if (!ctx || myGen !== gen || seq !== listSeq || parts()[1]) return;
      return loadViewerFlags().then(function () {
        if (!ctx || myGen !== gen || seq !== listSeq || parts()[1]) return;
        showList(data.posts, viewerOf(data.viewer), data.requests);
      });
    }, function () {
      if (!ctx || myGen !== gen || seq !== listSeq || parts()[1] || hubListShown()) return;
      loadList(myGen);
    });
  }
  function markPostSeen(id) {
    var auth = root.WBAuth;
    if (!id || !auth) return;
    var seenP = auth.hubMarkPostSeen
      ? Promise.resolve().then(function () { return auth.hubMarkPostSeen(id); })
      : Promise.resolve(null);
    var readP = auth.hubMarkPostRead
      ? Promise.resolve().then(function () { return auth.hubMarkPostRead(id); })
      : Promise.resolve(null);
    Promise.all([seenP, readP]).then(function () {
      if (ctx && typeof ctx.onBadges === 'function') {
        try { ctx.onBadges(); } catch (e) {}
      }
    }, function () {
      if (ctx && typeof ctx.onBadges === 'function') {
        try { ctx.onBadges(); } catch (e2) {}
      }
    });
  }
  function onFindList() {
    return parts()[1] === 'find' && !parts()[2];
  }
  function findCurrent(seq, myGen) {
    return !!(ctx && myGen === gen && seq === findSeq && onFindList());
  }
  function cityDraft() {
    var city = document.getElementById('find-city');
    if (!city) return null;
    return {
      value: city.value,
      focused: document.activeElement === city,
      start: city.selectionStart,
      end: city.selectionEnd
    };
  }
  function restoreCity(saved) {
    if (!saved) return;
    var city = document.getElementById('find-city');
    if (!city) return;
    if (saved.value) city.value = saved.value;
    if (!saved.focused) return;
    city.focus();
    if (typeof saved.start === 'number' && city.setSelectionRange) {
      try { city.setSelectionRange(saved.start, saved.end); } catch (e) {}
    }
  }
  function paintFind(result) {
    if (!ctx) return Promise.resolve();
    var seq = findSeq;
    var myGen = gen;
    if (result && result.trainers && result.trainers.length) findCache = result;
    else if (result && result.mode === 'online') findCache = result;
    var paths = [];
    ((result && result.trainers) || []).forEach(function (row) {
      var person = personBits(row);
      if (person.avatarPath) paths.push(person.avatarPath);
    });
    return warmFaces(paths).then(function () {
      if (!ctx || myGen !== gen || seq !== findSeq) return;
      var draft = cityDraft();
      ctx.titleEl.textContent = 'Find a trainer';
      ctx.backBtn.hidden = false;
      ctx.app.innerHTML = findResultsHtml(result || {});
      ctx.app.onclick = onClick;
      restoreCity(draft);
      if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
      var form = document.getElementById('find-near-form');
      if (form) form.onsubmit = function (e) { e.preventDefault(); searchNearCity(); };
    });
  }
  function showFind() {
    var auth = root.WBAuth;
    var seq = ++findSeq;
    var myGen = gen;
    if (!ctx) return;
    ctx.titleEl.textContent = 'Find a trainer';
    ctx.backBtn.hidden = false;
    if (!auth || !auth.trainerSearch) return showUnavailable(new Error('Find a trainer is not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    if (!onFindList()) return;
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.resolve().then(function () { return auth.trainerSearch('online'); }).then(function (result) {
      if (!findCurrent(seq, myGen)) return;
      result = result || {};
      result.mode = 'online';
      paintFind(result);
    }, function (err) {
      if (!findCurrent(seq, myGen)) return;
      showFailure(err);
    });
  }
  function nearPoint(pin) {
    if (!pin || typeof pin !== 'object' || Array.isArray(pin)) return null;
    var lat = Number(pin.latitude);
    var lng = Number(pin.longitude);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { latitude: lat, longitude: lng };
  }
  function showNearPrompt() {
    var seq = ++findSeq;
    var pins = ++pinSeq;
    var myGen = gen;
    if (!ctx || !onFindList()) return;
    paintFind({ mode: 'near', trainers: [], searched: false });
    var auth = root.WBAuth;
    function stillHere() {
      return !!(ctx && myGen === gen && seq === findSeq && pins === pinSeq && onFindList());
    }
    function browse() {
      if (!stillHere()) return;
      // The note is up immediately. Typing a city keeps the field and still shows the list.
      paintFind({ mode: 'near', trainers: [], searched: false, noPin: true });
      if (!auth || !auth.trainerSearch) return;
      // A locate or city search bumps the sequence. Do not start the fallback
      // list after that, or it would replace the search the person just asked for.
      Promise.resolve().then(function () {
        if (!stillHere()) return null;
        return auth.trainerSearch('online');
      }).then(function (result) {
        if (result == null || !stillHere()) return;
        paintFind({
          mode: 'near',
          trainers: (result && result.trainers) || [],
          searched: false,
          noPin: true
        });
      }, function () {
        if (!stillHere()) return;
        paintFind({ mode: 'near', trainers: [], searched: false, noPin: true });
      });
    }
    if (!auth || typeof auth.myClientLocation !== 'function') return browse();
    Promise.resolve().then(function () { return auth.myClientLocation(); }).then(function (pin) {
      if (!ctx || myGen !== gen || seq !== findSeq || pins !== pinSeq || !onFindList()) return;
      var point = nearPoint(pin);
      if (!point) return browse();
      runNear(point.latitude, point.longitude, 'pin');
    }, function () {
      browse();
    });
  }
  function runNear(lat, lng, source) {
    var auth = root.WBAuth;
    var seq = ++findSeq;
    var myGen = gen;
    if (!ctx || myGen !== gen || !onFindList()) return;
    if (!auth || !auth.trainerSearch) return showUnavailable(new Error('Find a trainer is not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.resolve().then(function () { return auth.trainerSearch('near', lat, lng); }).then(function (result) {
      if (!findCurrent(seq, myGen)) return;
      result = result || {};
      result.mode = 'near';
      result.searched = true;
      result.usingSavedPin = source === 'pin';
      if (result.comingSoon) {
        paintFind({
          mode: 'near',
          trainers: [],
          searched: false,
          unavailable: 'Near me is not available yet. Apply the near-me SQL in the Supabase SQL editor.'
        });
        return;
      }
      paintFind(result);
    }, function (err) {
      if (!findCurrent(seq, myGen)) return;
      showFailure(err);
    });
  }
  function useMyLocation() {
    var geo = root.navigator && root.navigator.geolocation;
    var seq = findSeq;
    var myGen = gen;
    if (!geo || !geo.getCurrentPosition) {
      showError('find-near-error', 'This browser has no location. Type a city instead.');
      return;
    }
    // Drop a pin lookup that has not started a search. findSeq stays put, so a
    // search that is already running remains until this one has coordinates.
    pinSeq += 1;
    var button = document.getElementById('find-locate');
    if (button) button.disabled = true;
    geo.getCurrentPosition(function (pos) {
      if (!ctx || myGen !== gen || seq !== findSeq || !onFindList()) return;
      var coords = pos && pos.coords;
      var point = nearPoint({ latitude: coords && coords.latitude, longitude: coords && coords.longitude });
      if (!point) {
        var again = document.getElementById('find-locate');
        if (again) again.disabled = false;
        showError('find-near-error', 'Location permission is off. Type a city instead.');
        return;
      }
      runNear(point.latitude, point.longitude);
    }, function () {
      if (!ctx || myGen !== gen || seq !== findSeq || !onFindList()) return;
      var again = document.getElementById('find-locate');
      if (again) again.disabled = false;
      showError('find-near-error', 'Location permission is off. Type a city instead.');
    }, { enableHighAccuracy: false, maximumAge: 60000, timeout: 12000 });
  }
  function searchNearCity() {
    var input = document.getElementById('find-city');
    var button = document.getElementById('find-city-go');
    var seq = findSeq;
    var myGen = gen;
    if (!input || !ctx || !onFindList()) return;
    var places = root.WBPlaces;
    if (!places || !places.searchPlace) {
      showError('find-near-error', 'Place search is not available.');
      return;
    }
    if (button) button.disabled = true;
    var query = input.value;
    if (String(query == null ? '' : query).replace(/^\s+|\s+$/g, '').length >= 2) pinSeq += 1;
    places.searchPlace(query).then(function (hit) {
      if (!ctx || myGen !== gen || seq !== findSeq || !onFindList()) return;
      var point = nearPoint({ latitude: hit && hit.latitude, longitude: hit && hit.longitude });
      if (!point) {
        var again = document.getElementById('find-city-go');
        if (again) again.disabled = false;
        showError('find-near-error', 'No place found. Try a city name.');
        return;
      }
      runNear(point.latitude, point.longitude);
    }, function (err) {
      if (!ctx || myGen !== gen || seq !== findSeq || !onFindList()) return;
      var again = document.getElementById('find-city-go');
      if (again) again.disabled = false;
      showError('find-near-error', (err && err.message) || 'No place found. Try a city name.');
    });
  }
  function trainerFromCache(id) {
    var rows = (findCache && findCache.trainers) || [];
    return rows.filter(function (row) { return row && String(row.id) === String(id); })[0] || null;
  }
  function showRequestForm(id, myGen) {
    var auth = root.WBAuth;
    if (!ctx) return;
    ctx.titleEl.textContent = 'Request to message';
    ctx.backBtn.hidden = false;
    function draw(trainer) {
      if (!ctx || myGen !== gen || parts()[1] !== 'find' || parts()[2] !== id) return;
      if (!trainer) return showFailure(new Error('That trainer is not available.'));
      var person = personBits(trainer);
      var paths = person.avatarPath ? [person.avatarPath] : [];
      return warmFaces(paths).then(function () {
        if (!ctx || myGen !== gen || parts()[1] !== 'find' || parts()[2] !== id) return;
        ctx.app.innerHTML = requestFormHtml(trainer);
        ctx.app.onclick = onClick;
        if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
        var form = document.getElementById('find-request');
        var box = document.getElementById('find-note');
        var count = document.getElementById('find-count');
        if (form) form.onsubmit = function (e) { e.preventDefault(); sendRequest(id); };
        if (box && count) box.oninput = function () { count.textContent = box.value.length + '/' + NOTE_MAX; };
      });
    }
    var cached = trainerFromCache(id);
    if (cached) return draw(cached);
    if (!auth || !auth.trainerSearch) return showUnavailable(new Error('Find a trainer is not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.resolve().then(function () { return auth.trainerSearch('online'); }).then(function (result) {
      draw(((result && result.trainers) || []).filter(function (row) { return row && String(row.id) === String(id); })[0]);
    }, function (err) {
      if (!ctx || myGen !== gen) return;
      showFailure(err);
    });
  }
  function showRequests(myGen) {
    var auth = root.WBAuth;
    if (!ctx) return;
    ctx.titleEl.textContent = 'Requests';
    ctx.backBtn.hidden = false;
    if (!auth || !auth.trainerRequests) return showUnavailable(new Error('Requests are not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.resolve().then(function () { return auth.trainerRequests(); }).then(function (rows) {
      if (!ctx || myGen !== gen || parts()[1] !== 'requests') return;
      var paths = [];
      (rows || []).forEach(function (row) {
        var person = personBits(row);
        if (person.avatarPath) paths.push(person.avatarPath);
      });
      return warmFaces(paths).then(function () {
        if (!ctx || myGen !== gen || parts()[1] !== 'requests') return;
        ctx.app.innerHTML = '<div id="request-list">' + requestCardsHtml(rows || []) + '</div>';
        ctx.app.onclick = onClick;
        if (root.WBProfile) WBProfile.fillAvatars(ctx.app);
      });
    }, function (err) {
      if (!ctx || myGen !== gen) return;
      showFailure(err);
    });
  }
  function sendRequest(id) {
    var box = document.getElementById('find-note');
    var button = document.getElementById('find-send');
    if (!box || !ctx) return;
    var check = validateRequest(box.value);
    if (!check.ok) return showError('find-error', check.message);
    var auth = root.WBAuth;
    if (!auth || !auth.trainerRequestSend) return showUnavailable(new Error('Find a trainer is not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    if (button) button.disabled = true;
    Promise.resolve().then(function () { return auth.trainerRequestSend(id, check.note); }).then(function () {
      if (ctx && ctx.toast) ctx.toast('Request sent.');
      if (ctx) ctx.go('#/hub/find');
    }, function (err) {
      if (button) button.disabled = false;
      showError('find-error', failMessage(err, 'Could not send that request.'));
    });
  }
  function decideRequest(id, approve) {
    var auth = root.WBAuth;
    if (!auth || !auth.trainerRequestDecide) return showUnavailable(new Error('Requests are not available yet. Apply the trainer search SQL in the Supabase SQL editor.'));
    var myGen = gen;
    Promise.resolve().then(function () { return auth.trainerRequestDecide(id, approve); }).then(function () {
      if (ctx && ctx.toast) ctx.toast(approve ? 'Approved. They can message you for 7 days.' : 'Declined.');
      if (ctx && myGen === gen && parts()[1] === 'requests') showRequests(myGen);
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast(failMessage(err, 'Could not update that request.'));
    });
  }
  function loadPost(id, myGen, edit) {
    var auth = root.WBAuth;
    if (!ctx) return;
    if (!auth || !auth.hubPost) return showUnavailable();
    ctx.titleEl.textContent = edit ? 'Edit post' : 'Trainer Hub';
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    Promise.resolve().then(function () { return auth.hubPost(id); }).then(function (data) {
      if (!ctx || myGen !== gen || parts()[1] !== id) return;
      var post = data && data.post;
      if (!post) return showFailure(new Error('That post is not available.'));
      markPostSeen(post.id);
      return loadViewerFlags().then(function () {
        if (!ctx || myGen !== gen || parts()[1] !== id) return;
        if (edit) {
          if (!post.mine) {
            ctx.go('#/hub/' + id);
            return;
          }
          if (isMutedNow()) {
            ctx.go('#/hub/' + id);
            return;
          }
          return showComposer(post);
        }
        showThread(post, (data && data.replies) || []);
      });
    }, function (err) {
      if (!ctx || myGen !== gen) return;
      showFailure(err);
    });
  }
  function render() {
    var myGen = gen;
    var bits = parts();
    var id = bits[1] || '';
    if (!id) return loadList(myGen);
    if (id === 'find') {
      if (bits[2]) return showRequestForm(bits[2], myGen);
      return showFind();
    }
    if (id === 'requests') return showRequests(myGen);
    if (id === 'new') {
      return loadViewerFlags().then(function () {
        if (!ctx || myGen !== gen) return;
        showComposer(null);
      });
    }
    if (bits[2] === 'edit') return loadPost(id, myGen, true);
    return loadPost(id, myGen, false);
  }
  function duplicate(err) {
    return !!(err && /duplicate key|already exists|23505/i.test(String(err.message || err.details || '')));
  }
  function savePost() {
    var form = document.getElementById('hub-form');
    var title = document.getElementById('hub-title');
    var body = document.getElementById('hub-body');
    var button = document.getElementById('hub-save');
    if (!form || !title || !body || !ctx) return;
    var existing = form.getAttribute('data-id') || '';
    if (isMutedNow()) return showError('hub-error', 'Your posting and messaging permissions are muted until ' + formatMuteUntil(hubMutedUntil) + '.');
    var check = validatePost({ title: title.value, body: body.value });
    if (!check.ok) return showError('hub-error', check.message);
    var auth = root.WBAuth;
    if (!auth || !auth.hubSavePost) return showUnavailable();
    var id = existing;
    if (!existing) {
      if (!postAttempt || postAttempt.title !== check.title || postAttempt.body !== check.body) {
        postAttempt = { id: newId(), title: check.title, body: check.body };
      }
      id = postAttempt.id;
    }
    if (button) button.disabled = true;
    Promise.resolve().then(function () {
      return auth.hubSavePost({ id: id, title: check.title, body: check.body, existing: !!existing });
    }).then(function () {
      postAttempt = null;
      if (ctx) ctx.go('#/hub/' + id);
    }, function (err) {
      if (button) button.disabled = false;
      if (!existing && duplicate(err)) {
        postAttempt = null;
        if (ctx) ctx.go('#/hub/' + id);
        return;
      }
      showError('hub-error', failMessage(err, 'Could not save that post.'));
    });
  }
  function saveReply(postId, replyId) {
    var source = replyId ? document.getElementById('hub-reply-edit') : document.getElementById('hub-reply');
    var button = replyId ? document.querySelector('[data-reply-save]') : document.getElementById('hub-reply-send');
    if (!source || !ctx) return;
    if (isMutedNow()) {
      if (ctx.toast) ctx.toast('Your posting and messaging permissions are muted until ' + formatMuteUntil(hubMutedUntil) + '.');
      return;
    }
    var check = validateReply(source.value);
    if (!check.ok) {
      if (replyId) return showError('hub-reply-error', check.message);
      if (ctx.toast) ctx.toast(check.message);
      return;
    }
    var auth = root.WBAuth;
    if (!auth || !auth.hubSaveReply) return showUnavailable();
    var id = replyId;
    if (!replyId) {
      if (!replyAttempt || replyAttempt.postId !== postId || replyAttempt.body !== check.body) {
        replyAttempt = { id: newId(), postId: postId, body: check.body };
      }
      id = replyAttempt.id;
    }
    if (button) button.disabled = true;
    var myGen = gen;
    Promise.resolve().then(function () {
      return auth.hubSaveReply({ id: id, postId: postId, body: check.body, existing: !!replyId });
    }).then(function () {
      if (!replyId) {
        replyAttempt = null;
        replyDrafts[postId] = '';
      }
      editingReply = '';
      if (ctx && myGen === gen) loadPost(postId, myGen, false);
    }, function (err) {
      if (button) button.disabled = false;
      if (!replyId && duplicate(err)) {
        replyAttempt = null;
        replyDrafts[postId] = '';
        if (ctx && myGen === gen) loadPost(postId, myGen, false);
        return;
      }
      var message = failMessage(err, 'Could not save that reply.');
      if (replyId) showError('hub-reply-error', message);
      else if (ctx && ctx.toast) ctx.toast(message);
    });
  }
  function removePost(id) {
    if (!ask('Delete this post? This cannot be undone.')) return;
    var auth = root.WBAuth;
    var mine = !!(openCache && openCache.post && openCache.post.mine);
    var run;
    if (hubIsAdmin && !mine && auth && auth.adminDeleteHubItem) {
      run = function () { return auth.adminDeleteHubItem('post', id); };
    } else if (auth && auth.hubDeletePost) {
      run = function () { return auth.hubDeletePost(id); };
    } else {
      return showUnavailable();
    }
    Promise.resolve().then(run).then(function () {
      if (ctx) ctx.go('#/hub');
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast(failMessage(err, 'Could not delete that post.'));
    });
  }
  function removeReply(postId, replyId) {
    if (!ask('Delete this reply? This cannot be undone.')) return;
    var auth = root.WBAuth;
    var reply = ((openCache && openCache.replies) || []).filter(function (row) { return row && row.id === replyId; })[0];
    var mine = !!(reply && reply.mine);
    var run;
    if (hubIsAdmin && !mine && auth && auth.adminDeleteHubItem) {
      run = function () { return auth.adminDeleteHubItem('reply', replyId); };
    } else if (auth && auth.hubDeleteReply) {
      run = function () { return auth.hubDeleteReply(replyId); };
    } else {
      return showUnavailable();
    }
    var myGen = gen;
    Promise.resolve().then(run).then(function () {
      if (ctx && myGen === gen) loadPost(postId, myGen, false);
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast(failMessage(err, 'Could not delete that reply.'));
    });
  }
  function sendReport(postId, replyId) {
    var auth = root.WBAuth;
    if (!auth || !auth.hubReport) return showUnavailable();
    Promise.resolve().then(function () {
      return auth.hubReport({ postId: postId, replyId: replyId || null });
    }).then(function () {
      if (ctx && ctx.toast) ctx.toast('Reported.');
      var myGen = gen;
      if (ctx && openCache && openCache.id === postId) loadPost(postId, myGen, false);
    }, function (err) {
      if (ctx && ctx.toast) ctx.toast(failMessage(err, 'Could not report that.'));
    });
  }
  function onClick(e) {
    if (!ctx || !e.target || !e.target.closest) return;
    if (root.WBPublicProfile && WBPublicProfile.handleEvent && WBPublicProfile.handleEvent(e)) return;
    var t = e.target.closest('#hub-new, #hub-save, #hub-edit, #hub-delete, #hub-report, #hub-reply-send, #hub-find, #hub-requests, #find-send, #find-online, #find-near, #find-locate, [data-message], [data-request], [data-request-approve], [data-request-decline], [data-post], [data-reply-edit], [data-reply-save], [data-reply-cancel], [data-reply-delete], [data-reply-report]');
    if (!t) return;
    if (t.id === 'hub-find') return ctx.go('#/hub/find');
    if (t.id === 'hub-requests') return ctx.go('#/hub/requests');
    if (t.id === 'find-online') return showFind();
    if (t.id === 'find-near') return showNearPrompt();
    if (t.id === 'find-locate') return useMyLocation();
    if (t.id === 'find-send') return sendRequest(t.closest('form') && t.closest('form').getAttribute('data-trainer'));
    var messageId = t.getAttribute('data-message');
    if (messageId) return ctx.go('#/messages/' + encodeURIComponent(messageId));
    var askId = t.getAttribute('data-request');
    if (askId) return ctx.go('#/hub/find/' + encodeURIComponent(askId));
    var approveId = t.getAttribute('data-request-approve');
    if (approveId) return decideRequest(approveId, true);
    var declineId = t.getAttribute('data-request-decline');
    if (declineId) return decideRequest(declineId, false);
    if (t.id === 'hub-new') return ctx.go('#/hub/new');
    if (t.id === 'hub-save') return savePost();
    var postId = (openCache && openCache.id) || parts()[1];
    if (t.id === 'hub-edit' && postId) return ctx.go('#/hub/' + postId + '/edit');
    if (t.id === 'hub-delete' && postId) return removePost(postId);
    if (t.id === 'hub-report' && postId) return sendReport(postId, null);
    if (t.id === 'hub-reply-send' && postId) return saveReply(postId, '');
    if (t.hasAttribute('data-post') && !t.getAttribute('data-hub-report')) {
      var id = t.getAttribute('data-post');
      if (id) {
        var pill = t.querySelector('.request-count');
        if (pill) pill.remove();
        markPostSeen(id);
        ctx.go('#/hub/' + encodeURIComponent(id));
      }
      return;
    }
    var editId = t.getAttribute('data-reply-edit');
    if (editId) {
      editingReply = editId;
      paintThread();
      var area = document.getElementById('hub-reply-edit');
      if (area) { try { area.focus(); } catch (err) {} }
      return;
    }
    if (t.hasAttribute('data-reply-cancel')) {
      editingReply = '';
      paintThread();
      return;
    }
    var saveId = t.getAttribute('data-reply-save');
    if (saveId && postId) return saveReply(postId, saveId);
    var dropId = t.getAttribute('data-reply-delete');
    if (dropId && postId) return removeReply(postId, dropId);
    var reportId = t.getAttribute('data-reply-report');
    if (reportId && postId) return sendReport(postId, reportId);
  }
  function mount(next) {
    stop();
    ctx = next || null;
    if (!ctx) return;
    ctx.backBtn.hidden = false;
    render();
  }

  var api = {
    TITLE_MAX: TITLE_MAX,
    POST_MAX: POST_MAX,
    REPLY_MAX: REPLY_MAX,
    NOTE_MAX: NOTE_MAX,
    clean: clean,
    esc: esc,
    roleOf: roleOf,
    publicName: publicName,
    authorOf: authorOf,
    validatePost: validatePost,
    validateReply: validateReply,
    validateRequest: validateRequest,
    serviceLabel: serviceLabel,
    viewerOf: viewerOf,
    previewText: previewText,
    sortPosts: sortPosts,
    welcomePinned: welcomePinned,
    withUnread: withUnread,
    sortReplies: sortReplies,
    listHtml: listHtml,
    distanceLabel: distanceLabel,
    nearPoint: nearPoint,
    placeLabel: placeLabel,
    findResultsHtml: findResultsHtml,
    requestFormHtml: requestFormHtml,
    requestCardsHtml: requestCardsHtml,
    formHtml: formHtml,
    postHtml: postHtml,
    reportCardsHtml: reportCardsHtml,
    reportFacePaths: reportFacePaths,
    mount: mount,
    stop: stop,
    refreshLive: refreshLive
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBHub = api;
})(typeof window !== 'undefined' ? window : globalThis);
