/* Public profile pop-up card and Conversation body bundle. */
(function (root) {
  'use strict';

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
  var ROLES = { 'Free Client': 1, Enthusiast: 1, Trainer: 1, 'Master Trainer': 1, Member: 1 };
  var overlay = null;
  var lastTrigger = null;
  var openGen = 0;
  var keyBound = false;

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
  function stateAbbrev(state) {
    var text = clean(state);
    if (!text) return '';
    return STATE_ABBR[text.toLowerCase()] || text;
  }
  function placeText(profile) {
    profile = profile || {};
    if (profile.onlineOnly) return 'Online only';
    var city = clean(profile.city);
    var state = stateAbbrev(profile.state);
    if (city && state) return city + ', ' + state;
    return city || state;
  }
  function ariaFor(name) {
    return 'View ' + publicName(name, '') + '\'s profile';
  }
  function sealHtml(size) {
    if (!(root.WBProfile && root.WBProfile.sealHtml)) return '';
    return '<span class="pp-seal" style="width:' + size + 'px;height:' + size + 'px">' + root.WBProfile.sealHtml() + '</span>';
  }
  function faceMarkup(name, path, className) {
    var letters = initialsOf(name);
    if (root.WBProfile && root.WBProfile.avatarMarkup) {
      return root.WBProfile.avatarMarkup({
        name: name,
        path: path || '',
        initials: letters,
        className: className,
        attrs: ' aria-hidden="true"'
      });
    }
    return '<span class="' + className + '" aria-hidden="true">' + esc(letters) + '</span>';
  }
  function hitHtml(personId, name, inner, extraClass) {
    if (!personId) return inner;
    return '<span class="pp-hit' + (extraClass ? ' ' + extraClass : '') + '" role="button" tabindex="0" data-public-profile="' +
      esc(personId) + '" aria-label="' + esc(ariaFor(name)) + '">' + inner + '</span>';
  }
  function tierClass(role) {
    return roleOf(role) === 'Free Client' ? 'is-free' : 'is-paid';
  }
  function cardHtml(profile) {
    if (profile && profile.loading) {
      return '<div class="pp-card" role="dialog" aria-modal="true" aria-labelledby="pp-missing">' +
        '<p class="pp-missing" id="pp-missing">Loading…</p>' +
        '<button type="button" class="pp-close" id="pp-close">Close</button></div>';
    }
    if (!profile) {
      return '<div class="pp-card" role="dialog" aria-modal="true" aria-labelledby="pp-missing">' +
        '<p class="pp-missing" id="pp-missing">This profile isn\'t available.</p>' +
        '<button type="button" class="pp-close" id="pp-close">Close</button></div>';
    }
    var name = publicName(profile.name, profile.role);
    var role = roleOf(profile.role);
    var place = placeText(profile);
    var bio = clean(profile.bio);
    var h = '<div class="pp-card" role="dialog" aria-modal="true" aria-labelledby="pp-name">';
    h += '<div class="pp-head">';
    h += faceMarkup(name, profile.avatarPath || profile.avatar_path || '', 'av pp-av ' + toneOf(name));
    h += '<div class="pp-head-text"><div class="pp-name-line"><span class="pp-name" id="pp-name">' + esc(name) + '</span>';
    if (profile.verified) h += sealHtml(18);
    h += '</div><div class="pp-tier ' + tierClass(role) + '">' + esc(role.toUpperCase()) + '</div></div></div>';
    if (place) {
      h += '<p class="pp-place"><svg class="pp-pin" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false">' +
        '<path fill="none" stroke="#6b7280" stroke-width="1.8" stroke-linejoin="round" d="M12 21s6.5-5.2 6.5-10.2A6.5 6.5 0 0 0 5.5 10.8C5.5 15.8 12 21 12 21z"/>' +
        '<circle cx="12" cy="10.6" r="2.1" fill="none" stroke="#6b7280" stroke-width="1.8"/></svg>' +
        '<span>' + esc(place) + '</span></p>';
    }
    if (bio) h += '<p class="pp-bio">' + esc(bio) + '</p>';
    h += '<button type="button" class="pp-close" id="pp-close">Close</button></div>';
    return h;
  }
  function bundleHtml(person) {
    person = person || {};
    if (person.system) return '';
    var name = publicName(person.name || person.display_name, person.plan || person.role);
    var role = roleOf(person.plan || person.role);
    var linked = !person.temporary && role !== 'Trainer' && role !== 'Master Trainer' && role !== 'Member';
    var path = person.avatarPath || person.avatar_path || '';
    var id = person.id || '';
    var h = '<button type="button" class="pp-bundle" id="with" data-public-profile="' + esc(id) + '" aria-label="' + esc(ariaFor(name)) + '">';
    h += faceMarkup(name, path, 'av pp-bundle-av ' + toneOf(name));
    h += '<span class="pp-bundle-text"><span class="pp-bundle-name"><span class="nm">' + esc(name) + '</span>';
    if (person.verified) h += sealHtml(16);
    h += '</span><span class="pp-bundle-tier ' + tierClass(role) + '">' + esc(role.toUpperCase());
    if (linked) h += '<span class="pp-linked"> · LINKED</span>';
    h += '</span></span></button>';
    return h;
  }
  function talkRuleHtml() {
    return '<div class="pp-talk-rule" aria-hidden="true"></div>';
  }
  function ensureOverlay() {
    if (overlay && overlay.parentNode) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'pp-scrim';
    overlay.className = 'pp-scrim';
    overlay.hidden = true;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('.pp-card')) close();
    });
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    return overlay;
  }
  function close() {
    openGen += 1;
    if (overlay) {
      overlay.hidden = true;
      overlay.innerHTML = '';
    }
    var trigger = lastTrigger;
    lastTrigger = null;
    if (trigger && trigger.isConnected !== false && typeof trigger.focus === 'function') {
      try { trigger.focus(); } catch (e) {}
    }
  }
  function paintCard(profile) {
    var node = ensureOverlay();
    node.hidden = false;
    node.innerHTML = cardHtml(profile);
    var closeBtn = document.getElementById('pp-close');
    if (closeBtn) {
      closeBtn.onclick = function () { close(); };
      try { closeBtn.focus(); } catch (e) {}
    }
    if (root.WBProfile && root.WBProfile.fillAvatars) root.WBProfile.fillAvatars(node);
    var path = profile && (profile.avatarPath || profile.avatar_path);
    if (path && root.WBAuth && typeof root.WBAuth.avatarUrl === 'function') {
      var known = root.WBAuth.avatarUrlSync && root.WBAuth.avatarUrlSync(path);
      if (!known) {
        Promise.resolve().then(function () { return root.WBAuth.avatarUrl(path); }).then(function () {
          if (overlay && !overlay.hidden && root.WBProfile && root.WBProfile.fillAvatars) {
            root.WBProfile.fillAvatars(overlay);
          }
        }, function () {});
      }
    }
  }
  function goClient(id) {
    close();
    if (root.location) root.location.hash = '#/account/client/' + encodeURIComponent(id);
  }
  function open(id, trigger) {
    lastTrigger = trigger || (typeof document !== 'undefined' ? document.activeElement : null);
    var myGen = ++openGen;
    paintCard({ loading: true });
    var auth = root.WBAuth;
    var job = (!auth || typeof auth.publicProfile !== 'function')
      ? Promise.resolve(null)
      : Promise.resolve().then(function () { return auth.publicProfile(id); });
    return job.then(function (profile) {
      if (myGen !== openGen) return null;
      if (profile && profile.isLinkedClient && profile.id) {
        goClient(profile.id);
        return profile;
      }
      paintCard(profile || null);
      return profile || null;
    }, function () {
      if (myGen !== openGen) return null;
      paintCard(null);
      return null;
    });
  }
  function targetFrom(e) {
    if (!e || !e.target || !e.target.closest) return null;
    return e.target.closest('[data-public-profile]');
  }
  function handleEvent(e) {
    var hit = targetFrom(e);
    if (!hit) return false;
    if (e.type === 'keydown') {
      if (e.key !== 'Enter' && e.key !== ' ') return false;
      e.preventDefault();
    }
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var id = hit.getAttribute('data-public-profile');
    if (!id) return true;
    open(id, hit);
    return true;
  }
  function bindDoc() {
    if (keyBound || typeof document === 'undefined') return;
    keyBound = true;
    document.addEventListener('keydown', function (e) {
      if (overlay && !overlay.hidden && e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var hit = targetFrom(e);
      if (!hit) return;
      handleEvent(e);
    });
    root.addEventListener('hashchange', function () { close(); });
  }
  bindDoc();

  var api = {
    cardHtml: cardHtml,
    bundleHtml: bundleHtml,
    talkRuleHtml: talkRuleHtml,
    hitHtml: hitHtml,
    placeText: placeText,
    publicName: publicName,
    open: open,
    close: close,
    handleEvent: handleEvent,
    ariaFor: ariaFor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBPublicProfile = api;
})(typeof window !== 'undefined' ? window : globalThis);
