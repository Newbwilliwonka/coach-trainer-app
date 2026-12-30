/* Live group circuit. Placement, one shared clock, rotation, bench, and a time summary.
   Nothing is written to the database. Browser: window.WBCircuitSession. */
(function (root) {
  'use strict';

  var KEY = 'wb.circuit.live';
  var ctx = null;
  var doc = null;
  var mode = 'place';
  var view = 'grid';
  var assigned = {};
  var state = null;
  var selected = '';
  var running = false;
  var anchorWall = 0;
  var anchorElapsed = 0;
  var startedAt = null;
  var runnerId = '';
  var ownerId = '';
  var sessionReady = null;
  var record = null;
  var summaryStatus = 'completed';
  var tracking = true;
  var sched = null;
  var toneMark = -1;
  var nodes = [];
  var noBeep = false;
  var raf = 0;
  var loadToken = 0;
  var arrowObserver = null;
  var arrowFrame = 0;
  var lastPersist = 0;
  var suppressClick = false;
  var drag = null;
  var played = false;
  var plusKey = '';
  var viewerKey = '';
  var guest = false;
  var formError = '';
  var placeSeq = 1;

  function model() { return root.WBCircuit; }
  function clockApi() { return root.WBClock; }
  function wall() { return Date.now() + (root.__wbClockOffset || 0); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function hashParts() {
    var body = '';
    try { body = String(location.hash || '').replace(/^#\/?/, '').split('?')[0]; }
    catch (e) { body = ''; }
    return body.split('/');
  }
  function markPage() {
    try {
      document.body.classList.add('circuit-on');
      if (mode === 'summary') document.body.classList.remove('circuit-run');
      else document.body.classList.add('circuit-run');
    } catch (e) {}
  }
  function clearPage() {
    try {
      document.body.classList.remove('circuit-on');
      document.body.classList.remove('circuit-run');
      document.body.classList.remove('is-face-drag');
    } catch (e2) {}
  }
  function fmtLeft(ms) {
    var sec = Math.ceil(Math.max(0, ms) / 1000);
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtSec(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function editorCols() {
    return 3;
  }
  function usedRows(stations) {
    var rows = 1;
    (stations || []).forEach(function (s) {
      if (s && typeof s.row === 'number' && s.row + 1 > rows) rows = s.row + 1;
    });
    return rows;
  }
  function liveElapsed() {
    if (!state) return 0;
    if (!running) return state.elapsedMs;
    return anchorElapsed + Math.max(0, wall() - anchorWall);
  }
  function syncAnchor() {
    anchorElapsed = state ? state.elapsedMs : 0;
    anchorWall = wall();
  }
  function stopTones() {
    (nodes || []).forEach(function (o) { try { o.stop(); } catch (e) {} });
    nodes = [];
  }
  function stopArrows() {
    if (arrowObserver) { arrowObserver.disconnect(); arrowObserver = null; }
    if (arrowFrame) { cancelAnimationFrame(arrowFrame); arrowFrame = 0; }
  }
  function findLive(key) {
    var people = state && state.people || [];
    for (var i = 0; i < people.length; i++) if (people[i].key === key) return people[i];
    return null;
  }
  function views() {
    var C = model();
    if (mode === 'place') {
      return (doc.clients || []).map(function (c) {
        var key = C.personKey(c);
        var spot = assigned[key] || {};
        return {
          key: key,
          name: C.publicName(c.name),
          manual: c.source === 'manual',
          avatarPath: c.source === 'manual' ? '' : (c.avatarPath || c.avatar_path || ''),
          benched: !!spot.bench,
          stationId: spot.bench ? '' : (spot.stationId || ''),
          spotId: spot.bench ? (spot.stationId || '') : '',
          at: spot.at || 0
        };
      });
    }
    if (!state) return [];
    return (state.people || []).map(function (p, i) {
      var sid = C.spotStation(state, p);
      return {
        key: p.key,
        name: p.name,
        manual: p.source === 'manual',
        avatarPath: p.source === 'manual' ? '' : (p.avatarPath || ''),
        benched: !!p.benched,
        stationId: p.benched ? '' : sid,
        spotId: p.benched ? sid : '',
        at: i + 1
      };
    });
  }
  function isList() { return !!(doc && doc.format === 'list'); }
  var failedFacePaths = {};
  function facePath(person) {
    if (!person || person.manual || person.source === 'manual') return '';
    var path = String(person.avatarPath || person.avatar_path || '');
    return path && failedFacePaths[path] ? '' : path;
  }
  function faceHtml(person) {
    var C = model();
    var manual = !!(person && (person.manual || person.source === 'manual'));
    var letters = C.initials(person && person.name);
    var color = manual ? '' : C.avatarColor(person && person.name);
    var cls = 'c-ava' + (manual ? ' is-manual' : '');
    var path = facePath(person);
    var style = color ? ' style="background:' + color + '"' : '';
    if (path && root.WBProfile && WBProfile.avatarMarkup) {
      var html = WBProfile.avatarMarkup({
        name: person.name,
        path: path,
        initials: letters,
        className: cls,
        attrs: style + ' aria-hidden="true"'
      });
      if (html.indexOf('data-avatar-fallback') === -1) {
        html = html.replace('<span class="', '<span data-avatar-fallback="' + esc(letters) + '" class="');
      }
      return html.replace(/<img /g, '<img draggable="false" ');
    }
    return '<span class="' + cls + '"' + style + ' aria-hidden="true">' + esc(letters) + '</span>';
  }
  function facePaths() {
    var paths = [];
    var seen = {};
    function add(person) {
      var path = facePath(person);
      if (!path || seen[path]) return;
      seen[path] = 1;
      paths.push(path);
    }
    if (mode === 'summary') {
      ((record && record.people) || []).forEach(add);
    } else {
      views().forEach(add);
    }
    return paths;
  }
  function failFace(img) {
    var node = img && img.parentNode;
    if (!node || !node.classList || !node.classList.contains('c-ava')) return;
    var letters = node.getAttribute('data-avatar-fallback') || '';
    var path = node.getAttribute('data-avatar-path') || '';
    if (path) failedFacePaths[path] = 1;
    node.removeAttribute('data-avatar-path');
    if (node.classList) node.classList.remove('has-photo');
    node.textContent = letters;
  }
  function bindFaceErrors(scope) {
    if (!scope || !scope.querySelectorAll) return;
    if (!scope.__cFaceWatch) {
      scope.__cFaceWatch = true;
      scope.addEventListener('error', function (e) {
        if (e && e.target && e.target.tagName === 'IMG') failFace(e.target);
      }, true);
    }
    Array.prototype.forEach.call(scope.querySelectorAll('.c-ava img'), function (img) {
      img.setAttribute('draggable', 'false');
      if (img.getAttribute('data-c-face') === '1') return;
      img.setAttribute('data-c-face', '1');
      img.onerror = function () { failFace(img); };
    });
  }
  function paintFaces(scope) {
    if (!scope) return;
    dropFailedFaces(scope);
    if (root.WBProfile && WBProfile.fillAvatars) WBProfile.fillAvatars(scope);
    bindFaceErrors(scope);
  }
  function dropFailedFaces(scope) {
    if (!scope.querySelectorAll) return;
    Array.prototype.forEach.call(scope.querySelectorAll('.c-ava[data-avatar-path]'), function (node) {
      var path = node.getAttribute('data-avatar-path') || '';
      if (!path || !failedFacePaths[path]) return;
      var letters = node.getAttribute('data-avatar-fallback') || '';
      node.removeAttribute('data-avatar-path');
      node.classList.remove('has-photo');
      node.textContent = letters;
    });
  }
  // Avatar URLs finished signing: fill the circles in place so an active drag is never interrupted.
  function refreshFaces(expectedMode) {
    if (!ctx || !ctx.app) return;
    if (expectedMode && mode !== expectedMode) return;
    paintFaces(ctx.app);
    var ghost = document.querySelector('.wb-ghost.wb-face-ghost');
    if (ghost) paintFaces(ghost);
  }
  function warmFaces() {
    if (!root.WBProfile || !WBProfile.warmAvatars) return Promise.resolve();
    return WBProfile.warmAvatars(facePaths());
  }
  function personButton(person, picked, compact) {
    var C = model();
    return '<button type="button" class="c-person' + (person.manual ? ' is-manual' : '') + (picked ? ' is-picked' : '') + (compact ? ' is-compact' : '') + '" data-person="' + esc(person.key) + '" data-label="' + esc(C.firstName(person.name)) + '" aria-label="' + esc(person.name) + '">' +
      faceHtml(person) +
      (compact ? '' : '<span class="c-name">' + esc(C.firstName(person.name)) + '</span>') + '</button>';
  }
  function spotHtml(person) {
    return '<div class="c-spot" data-person="' + esc(person.key) + '" data-label="' + esc(model().firstName(person.name)) + '">' +
      '<span class="c-spot-ring" aria-hidden="true"></span><span class="c-name">spot</span></div>';
  }
  function facesAt(stationId) {
    var html = '';
    views().forEach(function (person) {
      if (person.stationId === stationId) html += personButton(person, selected === person.key);
      if (person.spotId === stationId) html += spotHtml(person);
    });
    return html ? '<div class="c-faces">' + html + '</div>' : '<div class="c-faces"></div>';
  }
  var PLAY_TRI = 'M0 0 L14 7 L0 14 Z';
  function iconPause() {
    return '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="0" width="4" height="14" rx="0.8" fill="currentColor"></rect><rect x="9" y="0" width="4" height="14" rx="0.8" fill="currentColor"></rect></svg>';
  }
  function iconPlay() {
    return '<svg viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="' + PLAY_TRI + '"></path></svg>';
  }
  function iconSkip() {
    return '<svg viewBox="0 0 20 14" aria-hidden="true"><path fill="currentColor" d="' + PLAY_TRI + '"></path><rect x="16" y="0" width="4" height="14" rx="0.8" fill="currentColor"></rect></svg>';
  }
  function phaseNow() {
    if (!state || !doc) return null;
    return model().phaseInfo(state.elapsedMs, state.clock);
  }
  function roundLabel(info) {
    var n = doc && doc.clock ? doc.clock.rounds : 1;
    var m = (mode === 'live' && info && info.round) ? info.round : 1;
    return 'Round ' + m + '/' + n;
  }
  function shownTimes() {
    var work = fmtSec(doc.clock.workSec);
    var move = fmtSec(doc.clock.moveSec);
    var info = phaseNow();
    if (!played || !info) return { work: work, move: move, info: info };
    var left = fmtLeft(Math.max(0, info.phaseEnd - state.elapsedMs));
    if (info.name === 'standoff' || info.name === 'work') work = left;
    else if (info.name === 'move') move = left;
    return { work: work, move: move, info: info };
  }
  function workLabel() {
    var info = phaseNow();
    if (mode === 'live' && info && info.name === 'move') return '<span class="circuit-pill work is-next">Work</span>';
    return '<span class="circuit-pill work">Work</span>';
  }
  function moveLabel() {
    if (mode !== 'live') return '<span class="circuit-pill move">Move</span>';
    var info = phaseNow();
    if (info && info.name === 'move') return '<span class="circuit-pill move">Move</span>';
    return '<span class="circuit-pill move is-next">Move</span>';
  }
  function phaseFill(which) {
    if (!played || !state) return '0%';
    var info = phaseNow();
    if (!info || !info.dur || info.name === 'done') return '0%';
    var on = which === 'move' ? info.name === 'move' : (info.name === 'work' || info.name === 'standoff');
    if (!on) return '0%';
    return Math.max(0, Math.min(100, (state.elapsedMs - info.phaseStart) / info.dur * 100)).toFixed(1) + '%';
  }
  function phaseBar(which) {
    if (!played || !state) return '';
    var info = phaseNow();
    if (!info || info.name === 'done') return '';
    var on = which === 'move' ? info.name === 'move' : (info.name === 'work' || info.name === 'standoff');
    if (!on) return '';
    var id = which === 'move' ? 'c-move-bar' : 'c-bar';
    return '<div class="circuit-phase-bar" aria-hidden="true"><i id="' + id + '" style="width:' + phaseFill(which) + '"></i></div>';
  }
  function topHtml() {
    var times = shownTimes();
    var info = times.info;
    var armed = mode === 'live';
    var playLabel = running ? 'Pause' : (played ? 'Resume' : 'Play');
    return '<div class="circuit-top circuit-toprow" id="circuit-top">' +
      '<div class="circuit-phase work"><div class="kicker">' + workLabel() + '</div><div class="time wb-digits" id="c-time">' + times.work + '</div>' + phaseBar('work') + '</div>' +
      '<div class="circuit-phase move"><div class="kicker">' + moveLabel() + '</div><div class="time wb-digits" id="c-move">' + times.move + '</div>' + phaseBar('move') + '</div>' +
      '<div class="circuit-phase round"><div class="kicker"><span class="circuit-pill rounds" id="c-round">' + esc(roundLabel(info)) + '</span></div>' +
      '<div class="circuit-plays">' +
      '<button type="button" class="circuit-play" data-act="pause" aria-label="' + playLabel + '"' + (armed ? '' : ' disabled') + '>' + (running ? iconPause() : iconPlay()) + '</button>' +
      '<button type="button" class="circuit-play" data-act="skip" aria-label="Skip"' + (armed && played ? '' : ' disabled') + '>' + iconSkip() + '</button>' +
      '</div></div></div>';
  }
  function stationName(station) {
    return station.exercise && station.exercise.name ? station.exercise.name : 'Station';
  }
  function stepsAdjacent() {
    if (!doc || !doc.order || doc.order.length < 2) return false;
    var byId = {};
    (doc.stations || []).forEach(function (s) { if (s && s.id) byId[s.id] = s; });
    for (var i = 0; i < doc.order.length - 1; i++) {
      var a = byId[doc.order[i]];
      var b = byId[doc.order[i + 1]];
      if (!a || !b) return false;
      var beside = a.row === b.row && Math.abs(a.col - b.col) === 1;
      var stacked = a.col === b.col && Math.abs(a.row - b.row) === 1;
      if (!beside && !stacked) return false;
    }
    return true;
  }
  function peopleAtStation(stationId) {
    var list = views().filter(function (person) { return person.stationId === stationId; });
    list.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    return list;
  }
  function facesHtml(stationId) {
    var people = peopleAtStation(stationId);
    if (!people.length) return '<div class="c-faces"></div>';
    var shown = people.slice(0, 2);
    var extra = people.length - shown.length;
    var h = '<div class="c-faces">';
    shown.forEach(function (person) { h += personButton(person, selected === person.key, true); });
    if (extra > 0) {
      h += '<button type="button" class="c-plus' + (plusKey === stationId ? ' is-open' : '') + '" data-act="plus" data-station="' + esc(stationId) + '" aria-label="Show ' + people.length + ' clients">+' + extra + '</button>';
    }
    return h + '</div>';
  }
  function faceBoxInner(stationId) {
    var people = peopleAtStation(stationId);
    if (!people.length) return '';
    var shown = people.slice(0, 2);
    var extra = people.length - shown.length;
    var h = '';
    shown.forEach(function (person) { h += personButton(person, selected === person.key, true); });
    if (extra > 0) {
      h += '<button type="button" class="c-plus' + (plusKey === stationId ? ' is-open' : '') + '" data-act="plus" data-station="' + esc(stationId) + '" aria-label="Show ' + people.length + ' clients">+' + extra + '</button>';
    }
    return h;
  }
  function gridHtml() {
    var shown = doc.stations || [];
    var cols = editorCols();
    shown.forEach(function (s) {
      if (s && typeof s.col === 'number' && s.col + 1 > cols) cols = s.col + 1;
    });
    if (cols > 4) cols = 4;
    var rows = usedRows(shown);
    var byPos = {};
    shown.forEach(function (s) { if (s) byPos[s.col + ',' + s.row] = s; });
    var colCss = cols > 3 ? 'repeat(' + cols + ',minmax(0,1fr))' : 'repeat(' + cols + ',84px)';
    var h = '<div class="circuit-board" id="circuit-board">' +
      '<svg class="circuit-arrows" aria-hidden="true"></svg>' +
      '<div class="wb-grid' + (cols > 3 ? ' wb-grid-fit' : '') + '" role="grid" aria-label="Circuit stations" style="grid-template-columns:' + colCss + '">';
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var station = byPos[c + ',' + r];
        h += '<div class="wb-cell" role="gridcell" data-col="' + c + '" data-row="' + r + '"' + (station ? ' data-station="' + esc(station.id) + '"' : '') + '>';
        if (station) {
          var n = model().stationNumber(doc.order, station.id);
          var manual = station.exercise && station.exercise.source === 'manual' ? '<span class="circuit-tag">Manual</span>' : '';
          h += '<div class="wb-tile" data-station="' + esc(station.id) + '">' +
            '<span class="circuit-num">' + (n || '·') + '</span>' + manual +
            '<div class="circuit-ex"><span class="circuit-name">' + esc(stationName(station)) + '</span></div>' +
            (tracking ? facesHtml(station.id) : '') + '</div>';
        }
        h += '</div>';
      }
    }
    return h + '</div></div>';
  }
  function listHtml() {
    var h = '<div class="circuit-run-list" id="circuit-run-list">';
    (doc.order || []).forEach(function (id) {
      var station = (doc.stations || []).filter(function (s) { return s && s.id === id; })[0];
      if (!station) return;
      var n = model().stationNumber(doc.order, station.id);
      var people = peopleAtStation(station.id);
      var manual = station.exercise && station.exercise.source === 'manual' ? '<span class="circuit-tag">Manual</span>' : '';
      h += '<div class="circuit-run-row" data-station="' + esc(station.id) + '">';
      if (tracking) {
        h += '<div class="circuit-facebox' + (people.length ? '' : ' is-empty') + '" data-station="' + esc(station.id) + '">' + faceBoxInner(station.id) + '</div>';
      }
      h += '<span class="circuit-num">' + n + '</span>' +
        '<div class="circuit-list-name"><span class="circuit-name">' + esc(stationName(station)) + '</span>' + manual + '</div></div>';
    });
    return h + '</div>';
  }
  function clientsHtml() {
    if (mode !== 'place') return '';
    var pending = views().filter(function (person) { return !person.stationId && !person.benched; });
    var you = !!guest;
    var h = '<div class="circuit-rule"></div><div class="circuit-clients" id="circuit-clients"><div class="circuit-section"><h2>' + (you ? 'You' : 'Clients') + '</h2>';
    if (you) h += '<p class="circuit-hint" id="circuit-hint">Drag your face to your station.</p>';
    if (!you) h += '<button type="button" class="circuit-sm ghost" data-act="manual-open">+ Manual client</button>';
    h += '</div>';
    if (formError) h += '<p class="errs" id="circuit-err">' + esc(formError) + '</p>';
    h += '<div class="circuit-people-wrap"><div class="circuit-people' + (you ? ' is-you' : '') + '">';
    pending.forEach(function (person) { h += personButton(person, selected === person.key, false); });
    return h + '</div></div></div>';
  }
  function benchHtml() {
    if (mode !== 'live') return '';
    var people = views().filter(function (person) { return person.benched; });
    var h = '<div class="circuit-rule"></div><div class="circuit-bench" data-bench="1"><div class="circuit-bench-head"><div class="circuit-bench-label">Bench</div><div class="circuit-bench-hint">Drag back in to rejoin</div></div><div class="circuit-bench-grid">';
    people.forEach(function (person) {
      h += '<div class="circuit-bench-person">' + personButton(person, selected === person.key, false) + '</div>';
    });
    return h + '</div></div>';
  }
  function plusHtml() {
    if (!plusKey) return '';
    var station = (doc.stations || []).filter(function (s) { return s && s.id === plusKey; })[0];
    var people = peopleAtStation(plusKey);
    if (!station || people.length < 3) return '';
    var h = '<div class="circuit-plus-pop" id="circuit-plus" role="dialog">' +
      '<div class="circuit-plus-title">' + esc(stationName(station)) + ' · ' + people.length + (people.length === 1 ? ' client' : ' clients') + '</div>' +
      '<div class="circuit-plus-rule"></div><span class="circuit-plus-caret" aria-hidden="true"></span>';
    people.forEach(function (person) {
      h += '<button type="button" class="circuit-plus-row' + (selected === person.key ? ' is-picked' : '') + '" data-person="' + esc(person.key) + '" data-label="' + esc(model().firstName(person.name)) + '" aria-label="' + esc(person.name) + '">' +
        faceHtml(person) + '<span>' + esc(person.name) + '</span></button>';
    });
    return h + '</div>';
  }
  function summaryHtml() {
    var people = record && record.people || [];
    var h = '<div class="circuit-summary" id="circuit-summary">';
    h += '<p class="circuit-sum-title">' + esc(doc.name || 'Circuit') + '</p>';
    if (!people.length) h += '<p class="mute">No clients were in this session.</p>';
    people.forEach(function (person) {
      h += '<div class="card circuit-sum"><div class="circuit-sum-who">' +
        faceHtml(person) + '<span>' + esc(person.name) + '</span></div>';
      (person.stations || []).forEach(function (row) {
        h += '<div class="circuit-sum-row"><span>' + esc(row.name) + '</span><b>' + fmtSec(row.seconds) + '</b></div>';
      });
      h += '<div class="circuit-sum-row is-total"><span>Total</span><b>' + fmtSec(person.total) + '</b></div></div>';
    });
    h += '<button type="button" class="pri circuit-start" data-act="done">Done</button></div>';
    return h;
  }
  function canStart() {
    return !!(doc && (doc.clients || []).length && runnerId && clockApi());
  }
  function paintClock() {
    if (!state || !doc) return;
    var times = shownTimes();
    var info = times.info;
    var work = document.getElementById('c-time');
    var move = document.getElementById('c-move');
    var round = document.getElementById('c-round');
    var workBar = document.getElementById('c-bar');
    var moveBar = document.getElementById('c-move-bar');
    if (work) work.textContent = times.work;
    if (move) move.textContent = times.move;
    if (round && info) round.textContent = roundLabel(info);
    if (workBar) workBar.style.width = phaseFill('work');
    if (moveBar) moveBar.style.width = phaseFill('move');
  }
  function placePlus() {
    var pop = document.getElementById('circuit-plus');
    var chip = document.querySelector('.c-plus.is-open');
    if (!pop || !chip) return;
    var r = chip.getBoundingClientRect();
    var width = 176;
    var left = r.left + r.width / 2 - width / 2;
    if (left < 8) left = 8;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    pop.style.left = left + 'px';
    pop.style.top = '0px';
    pop.classList.remove('is-below');
    var height = pop.offsetHeight || 80;
    var top = r.top - height - 10;
    var floor = 56;
    if (top < floor) {
      top = r.bottom + 10;
      pop.classList.add('is-below');
    }
    pop.style.top = top + 'px';
    var caret = pop.querySelector('.circuit-plus-caret');
    if (caret) {
      var at = r.left + r.width / 2 - left - 6;
      caret.style.left = Math.max(10, Math.min(width - 22, at)) + 'px';
    }
  }
  function paint() {
    if (!ctx || !doc) return;
    markPage();
    try { document.body.classList.remove('is-face-drag'); } catch (e) {}
    ctx.backBtn.hidden = false;
    ctx.titleEl.textContent = viewTitle();
    if (mode === 'summary') {
      ctx.app.innerHTML = summaryHtml();
      ctx.app.onclick = onClick;
      ctx.app.onpointerdown = null;
      stopArrows();
      paintFaces(ctx.app);
      warmFaces().then(function () { if (ctx && mode === 'summary') paintFaces(ctx.app); });
      if (typeof ctx.onRendered === 'function') ctx.onRendered();
      return;
    }
    var h = '<div class="circuit-live" id="circuit-live"' + (tracking ? '' : ' data-track="0"') + '>';
    h += topHtml();
    h += isList() ? listHtml() : gridHtml();
    if (tracking) {
      if (mode === 'place' && !guest) h += '<p class="circuit-hint" id="circuit-hint">Drag your clients to their station.</p>';
      if (mode === 'place') h += clientsHtml();
      else h += benchHtml();
      if (mode === 'place') {
        if (!runnerId) h += '<p class="mute" id="circuit-signin">Sign in to run a class.</p>';
        h += '<div class="circuit-go-wrap"><button type="button" class="pri circuit-go" data-act="start"' + (canStart() ? '' : ' disabled') + '>Start</button></div>';
      } else {
        h += '<div class="circuit-go-wrap"><button type="button" class="circuit-end" data-act="end">End session</button></div>';
      }
      h += plusHtml();
    }
    h += '</div>';
    ctx.app.innerHTML = h;
    ctx.app.onclick = onClick;
    ctx.app.onpointerdown = tracking ? onPointerDown : null;
    if (isList()) stopArrows();
    else watchArrows();
    if (plusKey) requestAnimationFrame(placePlus);
    if (tracking) {
      paintFaces(ctx.app);
      warmFaces().then(function () { if (ctx && ctx.app) paintFaces(ctx.app); });
    }
    if (typeof ctx.onRendered === 'function') ctx.onRendered();
  }
  function boardPoint(el, board) {
    var rect = el.getBoundingClientRect();
    var box = board.getBoundingClientRect();
    return {
      left: rect.left - box.left,
      top: rect.top - box.top,
      right: rect.right - box.left,
      bottom: rect.bottom - box.top,
      cx: rect.left - box.left + rect.width / 2,
      cy: rect.top - box.top + rect.height / 2,
      col: Number(el.getAttribute('data-col')),
      row: Number(el.getAttribute('data-row'))
    };
  }
  function retractEnds(points, px) {
    if (!points || points.length < 2) return points;
    function pull(from, to) {
      var dx = to[0] - from[0];
      var dy = to[1] - from[1];
      var len = Math.sqrt(dx * dx + dy * dy) || 1;
      var back = Math.min(px, len * 0.35);
      return [to[0] - dx / len * back, to[1] - dy / len * back];
    }
    var copy = points.map(function (p) { return [p[0], p[1]]; });
    copy[0] = pull(copy[1], copy[0]);
    copy[copy.length - 1] = pull(copy[copy.length - 2], copy[copy.length - 1]);
    return copy;
  }
  function paintArrows() {
    var board = document.getElementById('circuit-board');
    var C = model();
    if (!board || !doc || !C) return;
    var svg = board.querySelector('.circuit-arrows');
    if (!svg) return;
    var box = board.getBoundingClientRect();
    if (!box.width || !box.height) return;
    svg.setAttribute('viewBox', '0 0 ' + box.width + ' ' + box.height);
    var cells = {};
    var tiles = {};
    Array.prototype.forEach.call(board.querySelectorAll('.wb-cell'), function (cell) {
      var spot = boardPoint(cell, board);
      cells[spot.col + ',' + spot.row] = spot;
      var tile = cell.querySelector('.wb-tile');
      if (!tile) return;
      var box = boardPoint(tile, board);
      box.col = spot.col;
      box.row = spot.row;
      tiles[tile.getAttribute('data-station')] = box;
    });
    if (stepsAdjacent() && C.boardFlow) return paintFlowArrows(svg, tiles);
    var html = '<defs><marker id="session-arrowhead" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#047857"></path></marker></defs>';
    C.arrowRoutes(C.loopEdges(doc.order), tiles, cells).forEach(function (edge) {
      var points = retractEnds(edge.points, 6);
      if (!points || points.length < 2) return;
      html += '<polyline points="' + points.map(function (p) {
        return p[0].toFixed(1) + ',' + p[1].toFixed(1);
      }).join(' ') + '" fill="none" stroke="#047857" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" marker-end="url(#session-arrowhead)"></polyline>';
    });
    svg.innerHTML = html;
  }
  function flowTriangle(cx, cy, dir) {
    var s = 16;
    var pts;
    if (dir === 'right') pts = [[cx - s * 0.45, cy - s * 0.5], [cx + s * 0.55, cy], [cx - s * 0.45, cy + s * 0.5]];
    else if (dir === 'left') pts = [[cx + s * 0.45, cy - s * 0.5], [cx - s * 0.55, cy], [cx + s * 0.45, cy + s * 0.5]];
    else if (dir === 'down') pts = [[cx - s * 0.5, cy - s * 0.45], [cx + s * 0.5, cy - s * 0.45], [cx, cy + s * 0.55]];
    else pts = [[cx - s * 0.5, cy + s * 0.45], [cx + s * 0.5, cy + s * 0.45], [cx, cy - s * 0.55]];
    return '<polygon class="flow-gap" points="' + pts.map(function (p) {
      return p[0].toFixed(1) + ',' + p[1].toFixed(1);
    }).join(' ') + '" fill="#047857" stroke="#fff" stroke-width="4" stroke-linejoin="round"></polygon>';
  }
  function paintFlowArrows(svg, tiles) {
    var boxes = [];
    (doc.order || []).forEach(function (id) {
      if (tiles[id]) boxes.push(tiles[id]);
    });
    var flow = model().boardFlow(boxes);
    var html = '';
    (flow.gaps || []).forEach(function (mark) {
      html += flowTriangle(mark.x, mark.y, mark.dir);
    });
    if (flow.back) {
      if (flow.back.line && flow.back.line.length > 1) {
        html += '<polyline class="flow-back-line" points="' + flow.back.line.map(function (p) {
          return p[0].toFixed(1) + ',' + p[1].toFixed(1);
        }).join(' ') + '" fill="none" stroke="#047857" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></polyline>';
      }
      html += flowTriangle(flow.back.x, flow.back.y, flow.back.dir).replace('flow-gap', 'flow-back');
    }
    svg.innerHTML = html;
  }
  function watchArrows() {
    stopArrows();
    arrowFrame = requestAnimationFrame(function () {
      arrowFrame = 0;
      paintArrows();
    });
    var board = document.getElementById('circuit-board');
    if (board && root.ResizeObserver) {
      arrowObserver = new root.ResizeObserver(function () { paintArrows(); });
      arrowObserver.observe(board);
    }
  }
  function playDue(toMs) {
    if (!sched) { toneMark = toMs; return; }
    if (noBeep) { toneMark = toMs; return; }
    var prev = toneMark == null ? -1 : toneMark;
    var due = [];
    sched.forEach(function (ev) {
      var ms = ev.t * 1000;
      if (ms > prev && ms <= toMs + 0.5) due.push(ev);
    });
    toneMark = toMs;
    if (!due.length || !clockApi()) return;
    clockApi().fireTone(due[due.length - 1].kind, { nodes: nodes, phase: state && state.phase, vis: null, at: Math.round(toMs) });
  }
  function showSummary(keepFinish) {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!keepFinish) stopTones();
    if (clockApi()) clockApi().unlockScreen();
    record = model().sessionRecord(doc, state, startedAt, Date.now());
    mode = 'summary';
    clearStore();
    paint();
    saveCircuit(record, summaryStatus || 'completed');
    summaryStatus = 'completed';
  }
  function catchUp(sound) {
    if (mode !== 'live' || !state || !running) return;
    var target = liveElapsed();
    var prevPhase = state.phase;
    var prevRound = state.round;
    if (target > state.elapsedMs) state = model().advanceSession(state, target);
    syncAnchor();
    if (sound) playDue(state.elapsedMs);
    else toneMark = state.elapsedMs;
    if (state.done) return showSummary(!!sound);
    if (state.phase !== prevPhase || state.round !== prevRound) paint();
    else paintClock();
    var now = wall();
    if (now - lastPersist >= 1000) { lastPersist = now; persist(); }
  }
  function frame() {
    raf = 0;
    if (!ctx || mode !== 'live' || !running) return;
    catchUp(true);
    if (ctx && mode === 'live' && running) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (mode === 'live' && running) raf = requestAnimationFrame(frame);
  }
  function otherLiveSnap() {
    var snap = readStore();
    if (!snap || snap.mode !== 'live' || !snap.state) return null;
    var currentId = doc && doc.id ? String(doc.id) : '';
    if (currentId && String(snap.circuitId || '') === currentId) return null;
    return snap;
  }
  function persist() {
    if (!tracking || !doc || mode === 'summary') return;
    if (mode !== 'live' && otherLiveSnap()) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({
        circuitId: doc.id || '',
        doc: {
          id: doc.id || '',
          name: doc.name,
          stations: doc.stations,
          order: doc.order,
          clients: doc.clients,
          clock: doc.clock,
          format: doc.format === 'list' ? 'list' : 'grid'
        },
        mode: mode,
        view: doc.format === 'list' ? 'list' : 'grid',
        assigned: assigned,
        state: state,
        running: running,
        played: played,
        wallAt: wall(),
        startedAt: startedAt,
        ownerId: ownerId
      }));
      lastPersist = wall();
    } catch (e) {}
  }
  function readStore() {
    try {
      var raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function clearStore() {
    if (!tracking) return;
    if (mode !== 'live' && mode !== 'summary' && otherLiveSnap()) return;
    try { localStorage.removeItem(KEY); } catch (e) {}
  }
  function hashQuery(flag) {
    var q = '';
    try { q = String(location.hash || '').split('?')[1] || ''; } catch (e) {}
    return new RegExp('(^|&)' + flag + '(&|$)').test(q);
  }
  function fromCalendar() {
    return hashQuery('from=calendar');
  }
  function fromList() {
    return hashQuery('from=list');
  }
  function armSchedule() {
    var C = model();
    var api = clockApi();
    if (!api || !doc) { sched = []; return; }
    sched = C.withoutFinalMove(
      api.timerSchedule(doc.clock.workSec, doc.clock.moveSec, doc.clock.rounds, true),
      doc.clock.workSec,
      doc.clock.moveSec,
      doc.clock.rounds
    );
  }
  function onStart() {
    if (!tracking || !canStart()) return;
    var C = model();
    var nextAssigned = {};
    (doc.clients || []).slice().sort(function (a, b) {
      var aa = assigned[C.personKey(a)] || {};
      var bb = assigned[C.personKey(b)] || {};
      return (aa.at || 0) - (bb.at || 0);
    }).forEach(function (person) {
      var key = C.personKey(person);
      var spot = assigned[key];
      if (spot && spot.stationId && !spot.bench) nextAssigned[key] = { stationId: spot.stationId, at: spot.at || 0 };
      else nextAssigned[key] = { bench: true, at: spot && spot.at || 0 };
    });
    doc.clients = (doc.clients || []).slice().sort(function (a, b) {
      return ((nextAssigned[C.personKey(a)] || {}).at || 0) - ((nextAssigned[C.personKey(b)] || {}).at || 0);
    });
    assigned = nextAssigned;
    ownerId = runnerId;
    state = C.beginRun(doc, assigned);
    if (state) state.running = false;
    startedAt = Date.now();
    running = false;
    played = false;
    mode = 'live';
    syncAnchor();
    armSchedule();
    toneMark = -1;
    nodes = [];
    if (clockApi()) clockApi().ensureAudio();
    persist();
    paint();
  }
  function onPause() {
    if (mode !== 'live' || !state) return;
    if (clockApi()) clockApi().ensureAudio();
    if (!played) {
      played = true;
      running = true;
      syncAnchor();
      toneMark = state.elapsedMs;
      if (clockApi()) clockApi().lockScreen();
      persist();
      paint();
      kick();
      return;
    }
    if (running) {
      state = model().advanceSession(state, liveElapsed());
      running = false;
      syncAnchor();
      stopTones();
      toneMark = state.elapsedMs;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    } else if (!state.done) {
      running = true;
      syncAnchor();
      toneMark = state.elapsedMs;
      if (clockApi()) clockApi().lockScreen();
      kick();
    }
    persist();
    paint();
  }
  function onSkip() {
    if (mode !== 'live' || !state || state.done || !played) return;
    if (clockApi()) clockApi().ensureAudio();
    noBeep = true;
    var was = running;
    var nowMs = was ? liveElapsed() : state.elapsedMs;
    state = model().skipPhase(state, nowMs);
    noBeep = false;
    toneMark = state.elapsedMs;
    stopTones();
    if (state.done) return showSummary();
    running = was;
    syncAnchor();
    persist();
    paint();
    kick();
  }
  function saveCircuit(done, status) {
    if (!tracking || !root.WBCircuitHistory || !done) return;
    var stations = (doc && doc.stations || []).map(function (station) {
      var exercise = station && station.exercise || {};
      return { id: station.id, name: exercise.name || 'Station', libraryId: exercise.libraryId || exercise.library_id || '' };
    });
    var started = done.startedAt ? new Date(done.startedAt).toISOString() : new Date().toISOString();
    var ended = done.endedAt ? new Date(done.endedAt).toISOString() : new Date().toISOString();
    var body = {
      name: doc && doc.name,
      circuitId: doc && doc.id,
      startedAt: started,
      endedAt: ended,
      clock: done.clock,
      stations: stations,
      people: done.people
    };
    var stamped = ownerId;
    if (!stamped) {
      if (ctx && ctx.toast) ctx.toast('Sign in to run a class.');
      return;
    }
    var who = root.WBAuth && root.WBAuth.session ? Promise.resolve().then(function () { return WBAuth.session(); }) : Promise.resolve(null);
    who.then(function (session) {
      var current = session && session.user && session.user.id || '';
      return WBCircuitHistory.saveRecord(body, status, stamped, current);
    }, function () {
      return WBCircuitHistory.saveRecord(body, status, stamped, '');
    }).then(function () {}, function (err) {
      if (!ctx || !ctx.toast) return;
      if (err && err.permanent) ctx.toast('Could not save ' + (err.circuitName || 'that circuit') + '.');
      else if (err && err.signin) ctx.toast('Sign in to run a class.');
      else ctx.toast('Saved on this phone. It will send when you have a signal.');
    });
  }
  function onEnd() {
    if (mode !== 'live' || !state) return;
    if (!confirm('End session?')) return;
    var early = state.phase !== 'done';
    var nowMs = running ? liveElapsed() : state.elapsedMs;
    state = model().finishSession(state, nowMs);
    summaryStatus = early ? 'ended_early' : 'completed';
    showSummary();
  }
  function ownFaceOnly(key) {
    return !tracking && viewerKey && key !== viewerKey;
  }
  function placeKey(key, stationId) {
    if (mode !== 'place' || !stationId || ownFaceOnly(key)) return;
    var prev = assigned[key] || {};
    assigned[key] = { stationId: stationId, at: prev.at || placeSeq++ };
    selected = '';
    formError = '';
    persist();
    paint();
  }
  function unplaceKey(key) {
    if (mode !== 'place' || ownFaceOnly(key)) return;
    delete assigned[key];
    selected = '';
    persist();
    paint();
  }
  function roundNow(st) {
    var info = model().phaseInfo(st.elapsedMs, st.clock);
    if (!info || info.name === 'standoff') return 1;
    return info.round || st.round || 1;
  }
  function startIndexFor(order, stationId, round) {
    var list = order || [];
    var n = list.length;
    var target = list.indexOf(stationId);
    if (target < 0 || !n) return 0;
    var r = Math.floor(Number(round) || 1);
    return ((target - (r - 1)) % n + n) % n;
  }
  function moveLiveTo(key, stationId) {
    if (mode !== 'live' || !state || !stationId) return;
    var nowMs = running ? liveElapsed() : state.elapsedMs;
    var held = model().benchPerson(state, key, nowMs);
    var person = null;
    (held.people || []).forEach(function (p) { if (p && p.key === key) person = p; });
    if (!person) return;
    person.startIndex = startIndexFor(held.order, stationId, roundNow(held));
    person.benched = true;
    state = model().rejoinPerson(held, key, held.elapsedMs);
    syncAnchor();
    toneMark = state.elapsedMs;
    selected = '';
    persist();
    paint();
    if (running) kick();
  }
  function onManual() {
    if (guest || mode !== 'place' || !doc) return;
    var typed = '';
    try { typed = window.prompt('Client name') || ''; } catch (e) { typed = ''; }
    if (!typed) return;
    var added = model().addManualClient(doc.clients, typed);
    if (!added.ok) { formError = added.error || 'Enter a name.'; paint(); return; }
    doc.clients = added.clients;
    formError = '';
    persist();
    paint();
  }
  function clearFrames() {
    Array.prototype.forEach.call(document.querySelectorAll('.wb-open, .wb-over'), function (el) {
      el.classList.remove('wb-open');
      el.classList.remove('wb-over');
    });
  }
  function nearestStation(x, y) {
    var best = null;
    var bestD = Infinity;
    Array.prototype.forEach.call(document.querySelectorAll('#circuit-board .wb-tile, #circuit-run-list .circuit-run-row'), function (tile) {
      var r = tile.getBoundingClientRect();
      var cx = Math.max(r.left, Math.min(x, r.right));
      var cy = Math.max(r.top, Math.min(y, r.bottom));
      var d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bestD) { bestD = d; best = tile; }
    });
    return best;
  }
  function hitAt(x, y) {
    var ghost = document.querySelector('.wb-face-ghost');
    if (ghost) ghost.style.visibility = 'hidden';
    var under = document.elementFromPoint(x, y);
    if (ghost) ghost.style.visibility = '';
    if (!under || !under.closest) return null;
    if (under.closest('#circuit-clients')) return { kind: 'clients' };
    if (under.closest('[data-bench]')) return { kind: 'bench' };
    var station = under.closest('[data-station]');
    if (!station) {
      var board = document.getElementById('circuit-board') || document.getElementById('circuit-run-list');
      if (board) {
        var box = board.getBoundingClientRect();
        if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) station = nearestStation(x, y);
      }
    }
    if (!station) return null;
    return { kind: 'station', id: station.getAttribute('data-station') };
  }
  function showFrames(hit) {
    clearFrames();
    Array.prototype.forEach.call(document.querySelectorAll('#circuit-live .wb-cell[data-station], #circuit-live .circuit-facebox'), function (el) {
      var id = el.getAttribute('data-station');
      if (hit && hit.kind === 'station' && id === hit.id) el.classList.add('wb-over');
      else el.classList.add('wb-open');
    });
  }
  function benchKey(key) {
    if (mode !== 'live') return;
    var nowMs = running ? liveElapsed() : state.elapsedMs;
    state = model().benchPerson(state, key, nowMs);
    syncAnchor();
    toneMark = state.elapsedMs;
    selected = '';
    persist();
    paint();
  }
  function rejoinKey(key) {
    if (mode !== 'live') return;
    var nowMs = running ? liveElapsed() : state.elapsedMs;
    state = model().rejoinPerson(state, key, nowMs);
    syncAnchor();
    toneMark = state.elapsedMs;
    selected = '';
    persist();
    paint();
  }
  function swallowClick() {
    function eat(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      document.removeEventListener('click', eat, true);
    }
    document.addEventListener('click', eat, true);
    setTimeout(function () { document.removeEventListener('click', eat, true); }, 700);
  }
  function nearBench(x, y) {
    var bench = document.querySelector('.circuit-live [data-bench]');
    if (!bench) return false;
    var rect = bench.getBoundingClientRect();
    return x >= rect.left - 12 && x <= rect.right + 12 && y >= rect.top - 12 && y <= rect.bottom + 36;
  }
  function trackEndTap(e) {
    var pointerId = e.pointerId;
    var startX = e.clientX;
    var startY = e.clientY;
    function finish(ev) {
      if (ev.pointerId !== pointerId) return;
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
      if (ev.type === 'pointercancel') return;
      var dist = Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY);
      if (dist >= 8) { swallowClick(); return; }
      if (nearBench(ev.clientX, ev.clientY) || nearBench(startX, startY)) return;
      var under = document.elementFromPoint(ev.clientX, ev.clientY);
      if (!under || !under.closest || !under.closest('[data-act=end]')) return;
      onEnd();
    }
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
  }
  function onPointerDown(e) {
    if (e.button != null && e.button !== 0) return;
    var endBtn = e.target.closest ? e.target.closest('[data-act=end]') : null;
    if (endBtn && ctx && ctx.app.contains(endBtn)) { trackEndTap(e); return; }
    var chip = e.target.closest ? e.target.closest('[data-person]') : null;
    if (!chip || !ctx || !ctx.app.contains(chip)) return;
    if (drag) return;
    var key = chip.getAttribute('data-person');
    if (ownFaceOnly(key)) return;
    var pointerId = e.pointerId;
    var startX = e.clientX;
    var startY = e.clientY;
    var moved = false;
    var ghost = null;
    function move(ev) {
      if (ev.pointerId !== pointerId) return;
      if (!moved && Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 8) return;
      if (!moved) {
        moved = true;
        ghost = document.createElement('div');
        ghost.className = 'wb-ghost wb-face-ghost';
        var ava = chip.querySelector('.c-ava');
        ghost.innerHTML = ava ? ava.outerHTML : '';
        document.body.appendChild(ghost);
        paintFaces(ghost);
        chip.classList.add('is-dim');
        try { document.body.classList.add('is-face-drag'); } catch (err0) {}
        try { chip.setPointerCapture(pointerId); } catch (err) {}
      }
      if (ev.cancelable) ev.preventDefault();
      ghost.style.left = ev.clientX + 'px';
      ghost.style.top = ev.clientY + 'px';
      showFrames(hitAt(ev.clientX, ev.clientY));
    }
    function up(ev) {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      drag = null;
      clearFrames();
      chip.classList.remove('is-dim');
      try { document.body.classList.remove('is-face-drag'); } catch (err1) {}
      var hit = moved ? hitAt(ev.clientX, ev.clientY) : null;
      if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
      if (!moved) return;
      swallowClick();
      if (!hit) return;
      if (hit.kind === 'bench') return benchKey(key);
      if (hit.kind === 'clients' && mode === 'place') return unplaceKey(key);
      if (hit.kind === 'station' && mode === 'place') return placeKey(key, hit.id);
      if (hit.kind === 'station' && mode === 'live') return moveLiveTo(key, hit.id);
    }
    drag = true;
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }
  function onClick(e) {
    if (suppressClick) return;
    if (!tracking) {
      var viewStation = e.target.closest ? e.target.closest('[data-station]') : null;
      if (viewStation) openStationSheet(viewStation.getAttribute('data-station'));
      return;
    }
    var button = e.target.closest ? e.target.closest('[data-act]') : null;
    if (button && !button.disabled) {
      var act = button.getAttribute('data-act');
      if (act === 'plus') {
        var sid = button.getAttribute('data-station');
        plusKey = plusKey === sid ? '' : sid;
        paint();
        return;
      }
      if (act === 'manual-open') return onManual();
      if (act === 'start') return onStart();
      if (act === 'pause') return onPause();
      if (act === 'skip') return onSkip();
      if (act === 'end') return;
      if (act === 'done') { if (ctx) ctx.go(fromCalendar() ? '#/programs' : '#/circuits'); return; }
      return;
    }
    if (plusKey && !(e.target.closest && (e.target.closest('#circuit-plus') || e.target.closest('[data-act=plus]')))) {
      plusKey = '';
      paint();
      return;
    }
    var personEl = e.target.closest ? e.target.closest('[data-person]') : null;
    if (personEl && personEl.classList.contains('c-spot') && selected && personEl.getAttribute('data-person') !== selected) personEl = null;
    if (personEl) {
      var key = personEl.getAttribute('data-person');
      if (mode === 'live') {
        var live = findLive(key);
        if (live && live.benched && selected === key) return rejoinKey(key);
      }
      selected = selected === key ? '' : key;
      paint();
      return;
    }
    if (e.target.closest && e.target.closest('[data-bench]')) {
      if (!selected || mode !== 'live') return;
      var picked = findLive(selected);
      if (picked && !picked.benched) benchKey(selected);
      return;
    }
    var station = e.target.closest ? e.target.closest('[data-station]') : null;
    if (!station || !selected) return;
    var stationId = station.getAttribute('data-station');
    if (!stationId) return;
    if (mode === 'place') return placeKey(selected, stationId);
    if (mode === 'live') return moveLiveTo(selected, stationId);
  }
  function onVis() {
    if (!ctx || mode !== 'live') return;
    if (document.visibilityState === 'visible' && played && clockApi()) clockApi().lockScreen();
    if (running) catchUp(true);
  }
  function restore(snap) {
    failedFacePaths = {};
    doc = snap.doc;
    if (doc && doc.format !== 'list' && snap.view === 'list') doc.format = 'list';
    assigned = snap.assigned || {};
    startedAt = snap.startedAt || null;
    ownerId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(snap.ownerId || '')) ? String(snap.ownerId) : '';
    selected = '';
    guest = false;
    viewerKey = '';
    if (snap.mode === 'live' && snap.state) {
      var extra = snap.running ? Math.max(0, wall() - (snap.wallAt || wall())) : 0;
      state = model().advanceSession(snap.state, (snap.state.elapsedMs || 0) + extra);
      mode = 'live';
      played = snap.played != null ? !!snap.played : true;
      running = !!snap.running && !state.done && played;
      syncAnchor();
      armSchedule();
      toneMark = state.elapsedMs;
      if (state.done) return showSummary();
      if (played && clockApi()) clockApi().lockScreen();
      paint();
      warmFaces().then(function () { refreshFaces('live'); });
      if (running) kick();
      return;
    }
    mode = 'place';
    state = null;
    running = false;
    played = false;
    ownerId = '';
    paint();
    warmFaces().then(function () { refreshFaces('place'); });
  }
  function ensureRunner() {
    if (sessionReady) return sessionReady;
    var auth = root.WBAuth;
    if (!auth || !auth.session) {
      sessionReady = Promise.resolve('');
      return sessionReady;
    }
    sessionReady = Promise.resolve().then(function () { return auth.session(); }).then(function (session) {
      runnerId = session && session.user && session.user.id || '';
      if (runnerId && tracking && root.WBCircuitHistory) WBCircuitHistory.flush(runnerId);
      if (ctx && mode === 'place') paint();
      return runnerId;
    }, function () {
      runnerId = '';
      if (ctx && mode === 'place') paint();
      return '';
    });
    return sessionReady;
  }
  function unavailable(err) {
    return (err && err.message) || 'Group circuits are not available yet. Apply the circuits SQL in the Supabase SQL editor.';
  }
  function showError(message) {
    if (!ctx) return;
    ctx.titleEl.textContent = 'Group Circuit Training';
    ctx.backBtn.hidden = false;
    ctx.app.innerHTML = '<div class="errs">' + esc(message) + '</div><button type="button" id="circuit-back-miss">Back</button>';
    ctx.app.onclick = function () { if (ctx) ctx.go(fromCalendar() ? '#/programs' : '#/circuits'); };
    if (typeof ctx.onRendered === 'function') ctx.onRendered();
  }
  function queryValue(name) {
    var q = '';
    try { q = String(location.hash || '').split('?')[1] || ''; } catch (e) {}
    var bits = q.split('&');
    for (var i = 0; i < bits.length; i++) {
      var pair = bits[i].split('=');
      var key = pair[0] || '';
      try { key = decodeURIComponent(key); } catch (e2) {}
      if (key !== name) continue;
      var value = pair.slice(1).join('=');
      try { return decodeURIComponent(value); } catch (e3) { return value; }
    }
    return '';
  }
  function readProfile() {
    var auth = root.WBAuth;
    if (!auth || !auth.profile) return Promise.resolve(null);
    return Promise.resolve().then(function () { return auth.profile(); }).then(function (profile) {
      return profile || null;
    }, function () { return null; });
  }
  function readRoster() {
    var auth = root.WBAuth;
    if (!auth || !auth.roster) return Promise.resolve([]);
    return Promise.resolve().then(function () { return auth.roster(); }).then(function (res) {
      var out = [];
      ((res && res.clients) || []).forEach(function (person) {
        var linked = model().linkedClient(person);
        if (linked) out.push(linked);
      });
      return out;
    }, function () { return []; });
  }
  function viewerFrom(userId, profile) {
    if (!userId) return null;
    var name = profile && (profile.display_name || profile.name) || '';
    return model().linkedClient({
      id: userId,
      name: name,
      avatarPath: profile && (profile.avatar_path || profile.avatarPath) || ''
    });
  }
  function beginPlace(opened, clients, viewer) {
    failedFacePaths = {};
    doc = opened.value;
    doc.clients = clients || [];
    viewerKey = viewer ? model().personKey(viewer) : '';
    assigned = {};
    state = null;
    mode = 'place';
    running = false;
    played = false;
    selected = '';
    record = null;
    plusKey = '';
    formError = '';
    placeSeq = 1;
    paint();
    if (tracking) warmFaces().then(function () { refreshFaces('place'); });
  }
  function guestData(row) {
    var data = row && (row.circuit_data || row.circuitData);
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { data = null; }
    }
    return data && typeof data === 'object' ? data : null;
  }
  function loadGuest(token, placement) {
    guest = true;
    tracking = false;
    var auth = root.WBAuth;
    var viewFn = auth && auth.circuitGuestView;
    if (!viewFn) return showError('That circuit is not available.');
    Promise.all([
      ensureRunner(),
      readProfile()
    ]).then(function (pair) {
      if (token !== loadToken || !ctx) return null;
      var clientId = queryValue('client') || pair[0];
      var other = !!(clientId && pair[0] && String(clientId) !== String(pair[0]));
      return Promise.all([
        Promise.resolve().then(function () { return viewFn(clientId, placement); }),
        other ? readRoster() : Promise.resolve([])
      ]).then(function (got) {
        return { rows: got[0], userId: pair[0], profile: pair[1], clientId: clientId, roster: got[1], other: other };
      });
    }).then(function (pack) {
      if (!pack || token !== loadToken || !ctx) return;
      var row = pack.rows && pack.rows[0];
      var data = guestData(row);
      if (!row || !data) return showError('That circuit is not available.');
      var opened = model().fromRow({
        id: row.circuit_id || row.circuitId || '',
        name: row.circuit_name || row.circuitName || 'Circuit',
        data: data
      });
      if (!opened.ok) return showError('That circuit is not available.');
      var person = null;
      if (pack.other) {
        var found = null;
        (pack.roster || []).forEach(function (item) {
          if (item && String(item.id) === String(pack.clientId)) found = item;
        });
        person = found || model().linkedClient({ id: pack.clientId, name: '' });
      } else {
        person = viewerFrom(pack.userId, pack.profile);
      }
      beginPlace(opened, person ? [person] : [], person);
    }, function () {
      if (token !== loadToken || !ctx) return;
      showError('That circuit is not available.');
    });
  }
  function load(id) {
    var token = ++loadToken;
    if (!ctx) return;
    if (id === 'guest' && queryValue('placement')) return loadGuest(token, queryValue('placement'));
    ctx.titleEl.textContent = viewTitle();
    ctx.app.innerHTML = '<p class="mute">Loading…</p>';
    if (tracking) {
      var snap = readStore();
      if (snap && String(snap.circuitId) === String(id) && snap.doc && snap.mode === 'live') {
        restore(snap);
        ensureRunner();
        return;
      }
    }
    var pending;
    try {
      pending = root.WBAuth && root.WBAuth.circuits ? root.WBAuth.circuits() : Promise.reject(new Error(unavailable()));
    } catch (e) { pending = Promise.reject(e); }
    Promise.all([
      Promise.resolve(pending),
      ensureRunner(),
      readRoster(),
      readProfile()
    ]).then(function (pair) {
      if (token !== loadToken || !ctx) return;
      var row = (pair[0] || []).filter(function (item) { return item && String(item.id) === String(id); })[0];
      if (!row) return showError('That circuit was not found.');
      var opened = model().fromRow(row);
      if (!opened.ok) return showError(opened.errors && opened.errors[0] || 'That circuit could not be opened.');
      beginPlace(opened, pair[2], null);
    }, function (err) {
      if (token !== loadToken || !ctx) return;
      showError(unavailable(err));
    });
  }
  function mount(next) {
    stop();
    ctx = next || null;
    if (!ctx) return;
    markPage();
    ctx.backBtn.hidden = false;
    document.addEventListener('visibilitychange', onVis);
    if (!root.WBCircuit || !root.WBClock) return showError('Group circuits are not available yet.');
    var parts = hashParts();
    if (parts[0] !== 'circuits' || !parts[1]) return showError('That circuit was not found.');
    if (parts[2] === 'prepare') {
      var dest = '#/circuits/' + encodeURIComponent(parts[1]) + (hashQuery('track=0') ? '/view' : '/run');
      var q = [];
      if (fromCalendar()) q.push('from=calendar');
      ctx.go(dest + (q.length ? '?' + q.join('&') : ''));
      return;
    }
    if (parts[2] !== 'run' && parts[2] !== 'view') return showError('That circuit was not found.');
    tracking = parts[2] !== 'view';
    guest = parts[1] === 'guest' && !!queryValue('placement');
    if (guest) tracking = false;
    load(parts[1]);
  }
  function viewTitle() {
    if (!tracking && doc && doc.name) return doc.name;
    return 'Group Circuit Training';
  }
  function sheetGrabHtml() {
    if (root.WBSheetDrag && WBSheetDrag.grabHtml) return WBSheetDrag.grabHtml();
    return '<div class="pv-grab" data-sheet-grab="1" role="button" aria-label="Close"></div>';
  }
  function stationFor(id) {
    var found = null;
    ((doc && doc.stations) || []).forEach(function (station) {
      if (station && String(station.id) === String(id)) found = station;
    });
    return found;
  }
  function stationPlayerExercise(station) {
    var exercise = station && station.exercise;
    if (exercise && exercise.source === 'library' && exercise.libraryId) {
      return { name: stationName(station), media: { kind: 'library', libraryId: exercise.libraryId, view: '180' } };
    }
    return { name: stationName(station), media: null };
  }
  function stationMediaHtml(station) {
    var playerEx = stationPlayerExercise(station);
    var html = '';
    if (root.WBPlayer && typeof WBPlayer.mediaHtml === 'function') html = WBPlayer.mediaHtml(playerEx);
    if (!playerEx.media) {
      html = String(html || '').replace(/Exercise media coming soon/g, 'No Image Provided');
      if (html.indexOf('No Image Provided') === -1) html = '<span>No Image Provided</span>';
    }
    return html;
  }
  function closeStationSheet() {
    var sheet = document.getElementById('pv-sheet');
    if (sheet && sheet.getAttribute('data-circuit-sheet') === '1' && sheet.parentNode) sheet.parentNode.removeChild(sheet);
  }
  function onStationSheetClick(e) {
    if (!e || !e.target) return;
    if (e.target.id === 'pv-sheet' || (e.target.closest && e.target.closest('[data-circuit-sheet="close"]'))) {
      closeStationSheet();
    }
  }
  function openStationSheet(stationId) {
    var station = stationFor(stationId);
    if (!station) return;
    closeStationSheet();
    var name = stationName(station);
    var wrap = document.createElement('div');
    wrap.innerHTML = '<div class="pv-sheet" id="pv-sheet" data-circuit-sheet="1"><div class="pv-sheet-card" id="circuit-ex-sheet" role="dialog" aria-modal="true" aria-label="' + esc(name) + '">' +
      sheetGrabHtml() +
      '<h3 class="name">' + esc(name) + '</h3>' +
      '<div class="pl-screen is-static"><div class="pl-media">' + stationMediaHtml(station) + '</div></div>' +
      '<button type="button" data-circuit-sheet="close">Close</button>' +
      '</div></div>';
    var sheet = wrap.firstChild;
    document.body.appendChild(sheet);
    sheet.onclick = onStationSheetClick;
    if (root.WBSheetDrag && WBSheetDrag.bind) WBSheetDrag.bind(sheet, closeStationSheet);
    if (root.WBMedia && WBMedia.bind) WBMedia.bind(sheet);
  }
  function hashPage() {
    return hashParts()[0] || '';
  }
  function stillOnCircuitPage() {
    var parts = hashParts();
    return parts[0] === 'circuits' && (parts[2] === 'run' || parts[2] === 'view' || parts[2] === 'prepare');
  }
  function forgetStaleCircuitClient() {
    try {
      sessionStorage.removeItem('wb.circuit.backDay');
      sessionStorage.removeItem('wb.circuit.backClient');
      sessionStorage.removeItem('wb.circuit.backReturn');
    } catch (e) {}
  }
  function markCircuitReturn() {
    try { sessionStorage.setItem('wb.circuit.backReturn', 'programs'); } catch (e) {}
  }
  function stop() {
    var leaving = !!ctx;
    loadToken++;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    stopTones();
    stopArrows();
    closeStationSheet();
    document.removeEventListener('visibilitychange', onVis);
    if (clockApi()) clockApi().unlockScreen();
    if (ctx && ctx.app) {
      ctx.app.onclick = null;
      ctx.app.onpointerdown = null;
    }
    clearPage();
    if (leaving && !stillOnCircuitPage()) {
      if (hashPage() === 'programs') markCircuitReturn();
      else forgetStaleCircuitClient();
    }
    ctx = null;
    doc = null;
    state = null;
    mode = 'place';
    running = false;
    played = false;
    plusKey = '';
    viewerKey = '';
    guest = false;
    formError = '';
    drag = null;
    runnerId = '';
    ownerId = '';
    sessionReady = null;
    tracking = true;
    failedFacePaths = {};
  }
  function back() {
    if (!ctx) return false;
    var parts = hashParts();
    if (parts[0] !== 'circuits' || (parts[2] !== 'run' && parts[2] !== 'view' && parts[2] !== 'prepare')) return false;
    if (mode === 'summary') { ctx.go(fromCalendar() ? '#/programs' : '#/circuits'); return true; }
    if (mode === 'live') { onEnd(); return true; }
    clearStore();
    if (fromCalendar()) { ctx.go('#/programs'); return true; }
    if (fromList()) { ctx.go('#/circuits'); return true; }
    ctx.go(doc && doc.id && doc.id !== 'guest' ? '#/circuits/' + doc.id : '#/circuits');
    return true;
  }

  var api = { mount: mount, stop: stop, back: back };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBCircuitSession = api;
})(typeof window !== 'undefined' ? window : globalThis);
