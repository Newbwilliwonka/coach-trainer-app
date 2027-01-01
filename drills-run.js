/* Speed Skills run. Master Trainer times a line of players on one saved drill.
   Browser: window.WBDrillRun. */
(function (root) {
  'use strict';

  var ctx = null;
  var life = 0;
  var state = null;
  var tickRaf = 0;
  var dragFrom = -1;
  var holdDrag = null;
  var HOLD_MS = 380;
  var HOLD_SLOP = 10;
  var touchMoveBlock = null;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function trim(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function uid() {
    return 'run_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
  function nowIso() {
    return new Date().toISOString();
  }
  function localDate() {
    var d = new Date();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function zone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
    catch (e) { return 'UTC'; }
  }
  function formatClock(ms) {
    ms = Math.max(0, Math.floor(ms || 0));
    var cs = Math.floor(ms / 10);
    var m = Math.floor(cs / 6000);
    var sec = Math.floor(cs / 100) % 60;
    var h = cs % 100;
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return m + ':' + p2(sec) + '.' + p2(h);
  }
  function formatHundredths(ms) {
    var n = Math.max(0, Math.floor(Number(ms)));
    var cs = Math.floor(n / 10);
    var sec = Math.floor(cs / 100);
    var h = cs % 100;
    return sec + '.' + (h < 10 ? '0' : '') + h;
  }
  function formatSplit(ms) {
    if (ms == null || !isFinite(ms)) return '-';
    return formatHundredths(ms);
  }
  function gripHtml() {
    return '<span class="ss-grip" aria-hidden="true"><svg viewBox="0 0 12 16" width="12" height="16"><circle cx="3.2" cy="3" r="1.15" fill="currentColor"/><circle cx="8.8" cy="3" r="1.15" fill="currentColor"/><circle cx="3.2" cy="8" r="1.15" fill="currentColor"/><circle cx="8.8" cy="8" r="1.15" fill="currentColor"/><circle cx="3.2" cy="13" r="1.15" fill="currentColor"/><circle cx="8.8" cy="13" r="1.15" fill="currentColor"/></svg></span>';
  }
  function lineLocked() {
    return !!(state && (state.running || (state.splits.length > 0 && !state.finished)));
  }
  function wideOrd() {
    return !!(state && state.line.length >= 10);
  }
  function leadCol() {
    return wideOrd() ? '44px' : '36px';
  }
  function clearHoldDrag() {
    if (!holdDrag) return;
    if (holdDrag.timer) clearTimeout(holdDrag.timer);
    if (holdDrag.row) {
      holdDrag.row.classList.remove('is-dragging');
      holdDrag.row.style.removeProperty('--ss-drag-dy');
    }
    holdDrag = null;
  }
  function handleRowFromPoint(x, y, target) {
    if (!state || !target || !target.closest) return null;
    if (target.closest('.ss-x, button, .ss-try, .ss-tries-n')) return null;
    if (state.screen === 'run' && lineLocked()) return null;
    if (state.screen !== 'ready' && state.screen !== 'run') return null;
    var row = target.closest('#ss-line-edit .ss-line-row, #ss-line .ss-line-row');
    if (!row) return null;
    var grip = row.querySelector('.ss-grip');
    var name = row.querySelector('.ss-line-name');
    if (!grip || !name) return null;
    var gr = grip.getBoundingClientRect();
    var nr = name.getBoundingClientRect();
    var rr = row.getBoundingClientRect();
    if (x < gr.left - 1 || x > nr.right + 1 || y < rr.top || y > rr.bottom) return null;
    return row;
  }
  function dropIndexAt(x, y) {
    var host = document.getElementById(state && state.screen === 'ready' ? 'ss-line-edit' : 'ss-line');
    if (!host) return -1;
    var rows = host.querySelectorAll('.ss-line-row');
    if (!rows.length) return -1;
    var i;
    for (i = 0; i < rows.length; i++) {
      var box = rows[i].getBoundingClientRect();
      if (y >= box.top && y <= box.bottom) return Number(rows[i].dataset.line);
    }
    var first = rows[0].getBoundingClientRect();
    var last = rows[rows.length - 1].getBoundingClientRect();
    if (y < first.top) return 0;
    if (y > last.bottom) return rows.length - 1;
    return -1;
  }
  function reorderLine(from, to) {
    if (!state || from === to || from < 0 || to < 0) return false;
    if (from >= state.line.length || to >= state.line.length) return false;
    var idleTurn = state.screen === 'run' && !state.running && !state.finished;
    var slot = state.playerIndex;
    var moved = state.line.splice(from, 1)[0];
    if (!moved) return false;
    state.line.splice(to, 0, moved);
    if (idleTurn) {
      if (slot < 0) slot = 0;
      if (slot >= state.line.length) slot = state.line.length - 1;
      if (state.line[slot] && state.line[slot].tries.length < state.triesPerPlayer) {
        setCurrentPlayer(state.line[slot]);
      } else {
        pickNextPlayer(slot);
      }
    } else {
      currentPlayer();
    }
    return true;
  }
  function formatTry(ms) {
    if (ms == null || !isFinite(ms)) return '–';
    return formatHundredths(ms);
  }
  function wordOf(row) {
    var word = row && row.data && row.data.word;
    return word === 'leg' ? 'leg' : 'lap';
  }
  function wordLabel(word, cap) {
    var w = word === 'leg' ? 'Leg' : 'Lap';
    return cap ? w : w;
  }
  function segmentsOf(row) {
    var segs = row && row.data && row.data.segments;
    return Array.isArray(segs) ? segs : [];
  }
  function hasEvent(seg) {
    if (!seg) return false;
    var text = trim(seg.event);
    var icon = trim(seg.eventIcon);
    return !!(text || icon);
  }
  function eventIconName(icon) {
    switch (icon) {
      case 'hurdle': return 'Hurdle';
      case 'agility_ladder': return 'Agility ladder';
      case 'agility_ladder_elevated': return 'Agility ladder (elevated)';
      default: return '';
    }
  }
  function eventDisplayName(seg) {
    if (!seg) return '';
    var text = typeof seg.event === 'string' ? trim(seg.event) : '';
    if (text) return text.length > 80 ? text.slice(0, 80) : text;
    if (typeof seg.eventIcon !== 'string') return '';
    return eventIconName(trim(seg.eventIcon));
  }
  function unitOf(row) {
    return row && row.unit === 'metric' ? 'm' : 'yd';
  }
  function snapshotOf(row) {
    var data = row && row.data && typeof row.data === 'object' ? row.data : {};
    try { return JSON.parse(JSON.stringify(data)); }
    catch (e) { return { cones: [], segments: [] }; }
  }
  function initials(name) {
    var parts = trim(name).split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
  }
  function tone(name) {
    var colors = ['#059669', '#d97706', '#db2777', '#2563eb', '#4f46e5', '#0d9488', '#7c3aed'];
    var n = 0;
    var s = String(name || '');
    for (var i = 0; i < s.length; i++) n = (n + s.charCodeAt(i) * (i + 1)) % colors.length;
    return colors[n];
  }
  function spin(label) {
    return root.WBSpinner ? WBSpinner.html({ label: label || 'Saving' }) : '';
  }
  var TRY_CAP_MS = 59 * 60 * 1000 + 59 * 1000;
  var SESSION_CAP_MS = 6 * 60 * 60 * 1000;
  function elapsed() {
    if (!state) return 0;
    var ms = state.running ? state.elapsed + (performance.now() - state.startedAt) : state.elapsed;
    if (ms > TRY_CAP_MS) return TRY_CAP_MS;
    return ms;
  }
  function playerIndexById(id) {
    if (!state || !id) return -1;
    var i;
    for (i = 0; i < state.line.length; i++) {
      if (state.line[i] && state.line[i].id === id) return i;
    }
    return -1;
  }
  function currentPlayer() {
    if (!state) return null;
    var idx = playerIndexById(state.playerId);
    if (idx >= 0) {
      state.playerIndex = idx;
      return state.line[idx];
    }
    return state.line[state.playerIndex] || null;
  }
  function setCurrentPlayer(player) {
    if (!state) return;
    state.playerId = player && player.id ? player.id : '';
    state.playerIndex = player ? Math.max(0, playerIndexById(state.playerId)) : 0;
  }
  function trySaved(rec) {
    return !!(rec && !rec.skipped && rec.totalMs != null && isFinite(rec.totalMs));
  }
  function currentTryNo() {
    var player = currentPlayer();
    if (!player) return 1;
    return (player.tries.length || 0) + 1;
  }
  function lapWord() {
    return wordLabel(state && state.word);
  }
  function stopTick() {
    if (tickRaf) cancelAnimationFrame(tickRaf);
    tickRaf = 0;
  }
  function startTick() {
    stopTick();
    function frame() {
      if (!state || !state.running) return;
      var clock = document.getElementById('ss-clock');
      var now = elapsed();
      if (clock) clock.textContent = formatClock(now);
      var live = document.getElementById('ss-live-split');
      if (live) {
        var last = state.splits.length ? state.splits[state.splits.length - 1] : 0;
        live.textContent = formatSplit(now - last);
      }
      if (now >= TRY_CAP_MS) {
        state.elapsed = TRY_CAP_MS;
        state.running = false;
        state.finished = true;
        state.tryUnsaved = true;
        stopTick();
        paint();
        return;
      }
      tickRaf = requestAnimationFrame(frame);
    }
    tickRaf = requestAnimationFrame(frame);
  }
  function resetClock() {
    stopTick();
    state.running = false;
    state.elapsed = 0;
    state.startedAt = 0;
    state.splits = [];
    state.events = {};
    state.finished = false;
    state.tryUnsaved = false;
  }
  function blankLaps() {
    var segs = state.segments;
    var h = '';
    var word = lapWord();
    h += '<div class="ss-laps" id="ss-laps">';
    h += '<div class="ss-lap-head"><span></span><span></span><span class="ss-event-h">Event</span><span class="ss-time-h">Time</span></div>';
    segs.forEach(function (seg, i) {
      var done = i < state.splits.length;
      var live = state.running && i === state.splits.length;
      var split = done ? (i === 0 ? state.splits[0] : state.splits[i] - state.splits[i - 1]) : null;
      var mark = state.events[String(i + 1)] || '';
      h += '<div class="ss-lap' + (live ? ' is-live' : '') + '" data-lap="' + (i + 1) + '">';
      h += '<span class="ss-lap-name' + (live ? ' is-live' : '') + '">' + esc(word) + ' ' + (i + 1) + '</span>';
      h += '<span class="ss-check">' + (done ? '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M3.4 9.3l3.5 3.5 7.7-7.8" fill="none" stroke="#059669" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '') + '</span>';
      if (hasEvent(seg)) {
        var eventName = eventDisplayName(seg);
        if (eventName) {
          h += '<span class="ss-event-stack">';
          h += '<span class="ss-event-name">' + esc(eventName) + '</span>';
        }
        h += '<span class="ss-passfail" role="group" aria-label="Event result">';
        h += '<button type="button" data-event="' + (i + 1) + '" data-mark="pass"' + (mark === 'pass' ? ' class="on pass"' : '') + '>Pass</button>';
        h += '<button type="button" data-event="' + (i + 1) + '" data-mark="fail"' + (mark === 'fail' ? ' class="on fail"' : '') + '>Fail</button>';
        h += '</span>';
        if (eventName) h += '</span>';
      } else {
        h += '<span class="ss-passfail is-empty"></span>';
      }
      h += '<span class="ss-split' + (live ? ' is-live' : (done ? ' is-done' : '')) + '"' + (live ? ' id="ss-live-split"' : '') + '>';
      h += live ? formatSplit(elapsed() - (state.splits.length ? state.splits[state.splits.length - 1] : 0)) : (done ? formatSplit(split) : '-');
      h += '</span></div>';
    });
    h += '</div>';
    return h;
  }
  function lineTable(locked) {
    var tries = state.triesPerPlayer;
    var h = '<div class="ss-line' + (!locked && wideOrd() ? ' is-wide-ord' : '') + '" id="ss-line">';
    h += '<div class="ss-line-head"><span>Line</span>';
    h += locked
      ? '<span class="ss-lock"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3.2" y="7.2" width="9.6" height="6.4" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.4 7.2V5.3a2.6 2.6 0 0 1 5.2 0v1.9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg> Locked during the try</span>'
      : '<span class="ss-reorder">Drag to reorder</span>';
    h += '</div>';
    var cols = (locked ? '28px' : leadCol()) + ' 1fr' + new Array(tries + 1).join(' 48px') + (locked ? '' : ' 28px');
    h += '<div class="ss-line-cols" style="grid-template-columns:' + cols + '"><span></span><span></span>';
    for (var t = 1; t <= tries; t++) h += '<span>Try ' + t + '</span>';
    if (!locked) h += '<span></span>';
    h += '</div>';
    var currentIdx = playerIndexById(state.playerId);
    if (currentIdx < 0) currentIdx = state.playerIndex;
    state.line.forEach(function (player, i) {
      var now = i === currentIdx;
      var next = i === currentIdx + 1 || (currentIdx === state.line.length - 1 && i === 0 && currentTryNo() < state.triesPerPlayer);
      if (state.screen !== 'run') { now = false; next = false; }
      h += '<div class="ss-line-row" data-line="' + i + '" style="grid-template-columns:' + cols + '">';
      if (!locked) h += '<span class="ss-line-lead"><span class="ss-ord">' + (i + 1) + '</span>' + gripHtml() + '</span>';
      else h += '<span class="ss-ord">' + (i + 1) + '</span>';
      h += '<span class="ss-line-name">' + esc(player.name);
      if (now) h += ' <b class="ss-badge now">Now</b>';
      else if (next && state.screen === 'run') h += ' <b class="ss-badge next">Next</b>';
      h += '</span>';
      for (var n = 1; n <= tries; n++) {
        var rec = player.tries[n - 1];
        var saved = trySaved(rec);
        h += '<span class="ss-try' + (saved ? ' has-time' : '') + '">' + (saved ? formatTry(rec.totalMs) : '-') + '</span>';
      }
      if (!locked) h += '<button type="button" class="ss-x" data-drop="' + i + '" aria-label="Remove ' + esc(player.name) + '">×</button>';
      h += '</div>';
    });
    h += '</div>';
    return h;
  }
  function thumbSvg(row) {
    var cones = (row && row.data && row.data.cones) || [];
    var segs = (row && row.data && row.data.segments) || [];
    var w = 64;
    var h = 64;
    var pad = 8;
    var spots = [];
    cones.forEach(function (cone) {
      if (!cone || typeof cone.x !== 'number' || typeof cone.y !== 'number') return;
      spots.push(cone);
    });
    var bg = '<rect width="64" height="64" fill="#ffffff"/>';
    var grid = '';
    var g;
    for (g = 8; g < 64; g += 8) {
      grid += '<path d="M' + g + ' 0V64M0 ' + g + 'H64" stroke="#e5e7eb" stroke-width="1"/>';
    }
    if (!spots.length) {
      return '<svg class="ss-thumb-svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">' + bg + grid + '</svg>';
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
    return '<svg class="ss-thumb-svg" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">' + bg + grid +
      (d ? '<path d="' + d + '" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>' : '') +
      marks + '</svg>';
  }
  function multiDrill() {
    return !!(state && state.drills && state.drills.length > 1);
  }
  function lastDrill() {
    return !multiDrill() || state.drillIndex >= state.drills.length - 1;
  }
  function carouselHtml() {
    var rows = (state.drills && state.drills.length) ? state.drills : [state.row];
    if (rows.length < 2) {
      var row = state.row;
      return '<div class="ss-thumbs" id="ss-thumbs">' +
        '<div class="ss-thumb is-active">' + thumbSvg(row) +
        '<span class="ss-thumb-name">' + esc(row.name) + '</span></div></div>';
    }
    var h = '<div class="ss-thumbs" id="ss-thumbs">';
    var locked = state && state.screen === 'summary';
    rows.forEach(function (row, i) {
      if (locked) {
        h += '<div class="ss-thumb' + (i === state.drillIndex ? ' is-active' : '') + '">' + thumbSvg(row) +
          '<span class="ss-thumb-name">' + esc(row.name) + '</span></div>';
        return;
      }
      h += '<button type="button" class="ss-thumb' + (i === state.drillIndex ? ' is-active' : '') + '" data-drill-thumb="' + i + '">' + thumbSvg(row) +
        '<span class="ss-thumb-name">' + esc(row.name) + '</span></button>';
    });
    return h + '</div>';
  }
  function readyHtml() {
    var row = state.row;
    var h = '<div id="drill-run" class="ss-run" data-drill-mode="run" data-screen="ready" data-drill-id="' + esc(row.id) + '">';
    h += carouselHtml();
    h += '<div id="ss-grid" class="ss-grid"></div>';
    h += '<div class="ss-ready-meta">';
    h += '<div class="ss-ready-name"><div class="ss-drill-name">' + esc(row.name) + '</div>';
    h += '<div class="ss-of">1 of ' + state.triesPerPlayer + '</div></div>';
    h += '<div class="ss-stepper-wrap"><div class="ss-stepper-label">Tries / player</div>';
    h += '<div class="ss-stepper" role="group" aria-label="Tries per player">';
    h += '<button type="button" id="ss-tries-minus" aria-label="Fewer tries"' + (state.triesPerPlayer <= triesFloor(state.drillIndex) ? ' disabled' : '') + '>−</button>';
    h += '<span id="ss-tries-n">' + state.triesPerPlayer + '</span>';
    h += '<button type="button" id="ss-tries-plus" aria-label="More tries"' + (state.triesPerPlayer >= 9 ? ' disabled' : '') + '>+</button>';
    h += '</div></div></div>';
    h += '<div class="ss-create-head"><span>Create line</span><span class="ss-reorder">Drag to reorder</span></div>';
    h += '<div class="ss-line-edit' + (wideOrd() ? ' is-wide-ord' : '') + '" id="ss-line-edit">';
    state.line.forEach(function (player, i) {
      h += '<div class="ss-line-row" data-line="' + i + '">';
      h += '<span class="ss-ord">' + (i + 1) + '</span>';
      h += gripHtml();
      h += '<span class="ss-line-name">' + esc(player.name) + '</span>';
      h += '<span class="ss-tries-n">' + state.triesPerPlayer + (state.triesPerPlayer === 1 ? ' try' : ' tries') + '</span>';
      h += '<button type="button" class="ss-x" data-drop="' + i + '" aria-label="Remove ' + esc(player.name) + '">×</button>';
      h += '</div>';
    });
    h += '</div>';
    h += '<p class="ss-drag-note">Tap players into the line</p>';
    h += '<div class="ss-players" id="ss-players">';
    h += '<div class="ss-players-head"><span>Players</span><button type="button" id="ss-manual">+ Manual</button></div>';
    if (state.manualOpen) {
      h += '<div class="ss-manual-row"><input id="ss-manual-name" maxlength="80" autocomplete="off" placeholder="Player name" value="' + esc(state.manualName) + '">';
      h += '<button type="button" id="ss-manual-add">Add</button></div>';
      if (state.manualError) h += '<p class="errs" id="ss-manual-error">' + esc(state.manualError) + '</p>';
    }
    h += '<div class="ss-avatars">';
    state.pool.forEach(function (person, i) {
      h += '<button type="button" class="ss-avatar" data-pool="' + i + '" draggable="true">';
      h += '<span class="ss-face" style="background:' + tone(person.name) + '">' + esc(initials(person.name)) + '</span>';
      h += '<span class="ss-face-name">' + esc(person.short || person.name) + '</span></button>';
    });
    h += '</div></div>';
    if (multiDrill() && drillHasTries()) h += lineTable(true);
    if (multiDrill() && lineAllDone()) h += '<p class="ss-drag-note" id="ss-all-done">All tries done</p>';
    h += '<button type="button" class="pri ss-ready" id="ss-ready"' + (state.line.length && !lineAllDone() ? '' : ' disabled') + '>Ready</button>';
    if (multiDrill()) h += '<button type="button" class="ss-complete" id="ss-complete">End session</button>';
    h += '</div>';
    return h;
  }
  function runHtml() {
    var player = currentPlayer();
    var locked = lineLocked();
    var tryNo = Math.min(currentTryNo(), state.triesPerPlayer);
    var btn = 'Start';
    if (state.running) btn = state.splits.length + 1 >= state.segments.length ? 'Finish' : lapWord();
    else if (state.finished) btn = 'Start';
    var idleClock = !state.running && !state.finished;
    var h = '<div id="drill-run" class="ss-run" data-drill-mode="run" data-screen="run" data-drill-id="' + esc(state.row.id) + '">';
    h += carouselHtml();
    h += '<div class="ss-watch">';
    h += '<div class="ss-watch-name">' + esc(player ? player.name : '') + '</div>';
    h += '<div class="ss-clock' + (idleClock ? ' is-idle' : '') + '" id="ss-clock">' + formatClock(elapsed()) + '</div>';
    h += '</div>';
    h += '<div class="ss-try-meta"><span>' + esc(state.row.name) + '</span><span>Try ' + tryNo + ' of ' + state.triesPerPlayer + '</span></div>';
    h += '<div class="ss-player-line">' + esc(player ? player.name : '') + '</div>';
    h += '<button type="button" class="pri ss-go" id="ss-go">' + esc(btn) + '</button>';
    h += blankLaps();
    h += '<div class="ss-pair"><button type="button" id="ss-redo">Redo</button><button type="button" id="ss-next">Next player</button></div>';
    h += lineTable(locked);
    h += '<button type="button" class="ss-complete" id="ss-complete">' + (multiDrill() ? 'End session' : 'Drill complete') + '</button>';
    h += '</div>';
    return h;
  }
  function runPeople() {
    return multiDrill() ? sharedPlayers() : state.line;
  }
  function drillBests(drillIndex) {
    var best = {};
    var fastest = null;
    runPeople().forEach(function (player) {
      var tries = drillIndex == null ? player.tries : ((player.drillTries && player.drillTries[drillIndex]) || []);
      tries.forEach(function (rec) {
        if (!trySaved(rec)) return;
        if (best[player.id] == null || rec.totalMs < best[player.id]) best[player.id] = rec.totalMs;
        if (fastest == null || rec.totalMs < fastest) fastest = rec.totalMs;
      });
    });
    return { best: best, fastest: fastest };
  }
  function bestTimes() {
    return drillBests(null);
  }
  function tryCount() {
    var n = 0;
    if (!multiDrill()) {
      state.line.forEach(function (player) {
        player.tries.forEach(function (rec) { if (trySaved(rec)) n += 1; });
      });
      return n;
    }
    sharedPlayers().forEach(function (player) {
      var groups = player.drillTries ? player.drillTries : [player.tries];
      groups.forEach(function (tries) {
        (tries || []).forEach(function (rec) { if (trySaved(rec)) n += 1; });
      });
    });
    return n;
  }
  function summaryHtml() {
    if (!multiDrill()) {
      var stats = bestTimes();
      var oneTries = tryCount();
      var one = '<div id="drill-run" class="ss-run" data-drill-mode="run" data-screen="summary" data-drill-id="' + esc(state.row.id) + '">';
      one += carouselHtml();
      one += '<div class="ss-summary-box">';
      one += '<div class="ss-summary-kicker">Session complete</div>';
      one += '<div class="ss-summary-title">1 drill, ' + state.line.length + ' player' + (state.line.length === 1 ? '' : 's') + '</div>';
      if (state.saving) one += '<div class="ss-summary-sub">Saving to history...</div>';
      else if (state.saved) one += '<div class="ss-summary-sub">' + oneTries + ' tr' + (oneTries === 1 ? 'y' : 'ies') + ' saved to history</div>';
      one += '</div>';
      one += '<div class="ss-best"><h2>Best times</h2>';
      one += '<p class="ss-best-note">Fastest try for each player. Bold is the fastest on each drill.</p>';
      one += '<table class="ss-best-table"><thead><tr><th>Player</th><th>' + esc(state.row.name) + '</th></tr></thead><tbody>';
      state.line.forEach(function (player) {
        var ms = stats.best[player.id];
        var bold = ms != null && stats.fastest != null && ms === stats.fastest;
        one += '<tr><td>' + esc(player.name) + '</td><td' + (bold ? ' class="is-best"' : '') + '>' + (ms == null ? '–' : formatTry(ms)) + '</td></tr>';
      });
      one += '</tbody></table>';
      if (state.saved) one += '<p class="ss-saved-note">Every try and every lap is saved to each player\'s history.</p>';
      if (state.saveError) {
        one += '<p class="errs" id="ss-save-error">' + esc(state.saveErrorText || 'Could not save this session.') + '</p>';
        one += '<button type="button" class="pri" id="ss-retry">Retry</button>';
      }
      one += '<div class="ss-pair ss-summary-actions">';
      one += '<button type="button" id="ss-history">View history</button>';
      one += '<button type="button" class="pri" id="ss-done">Done</button>';
      one += '</div></div>';
      if (state.saving) one += '<div class="ss-save-wait" id="ss-save-wait">' + spin('Saving') + '</div>';
      one += '</div>';
      return one;
    }
    var tries = tryCount();
    var drills = state.drills && state.drills.length ? state.drills : [state.row];
    var people = sharedPlayers();
    var h = '<div id="drill-run" class="ss-run" data-drill-mode="run" data-screen="summary" data-drill-id="' + esc(state.row.id) + '">';
    h += carouselHtml();
    h += '<div class="ss-summary-box">';
    h += '<div class="ss-summary-kicker">Session complete</div>';
    h += '<div class="ss-summary-title">' + drills.length + ' drill' + (drills.length === 1 ? '' : 's') + ', ' + people.length + ' player' + (people.length === 1 ? '' : 's') + '</div>';
    if (state.saving) h += '<div class="ss-summary-sub">Saving to history...</div>';
    else if (state.saved) h += '<div class="ss-summary-sub">' + tries + ' tr' + (tries === 1 ? 'y' : 'ies') + ' saved to history</div>';
    h += '</div>';
    h += '<div class="ss-best"><h2>Best times</h2>';
    h += '<p class="ss-best-note">Fastest try for each player. Bold is the fastest on each drill.</p>';
    h += '<table class="ss-best-table"><thead><tr><th>Player</th>';
    drills.forEach(function (drill) { h += '<th>' + esc(drill.name) + '</th>'; });
    h += '</tr></thead><tbody>';
    people.forEach(function (player) {
      h += '<tr><td>' + esc(player.name) + '</td>';
      drills.forEach(function (drill, di) {
        var stats = drillBests(state.drills && state.drills.length > 1 ? di : null);
        var ms = stats.best[player.id];
        var bold = ms != null && stats.fastest != null && ms === stats.fastest;
        h += '<td' + (bold ? ' class="is-best"' : '') + '>' + (ms == null ? '–' : formatTry(ms)) + '</td>';
      });
      h += '</tr>';
    });
    h += '</tbody></table>';
    if (state.saved) h += '<p class="ss-saved-note">Every try and every lap is saved to each player\'s history.</p>';
    if (state.saveError) {
      h += '<p class="errs" id="ss-save-error">' + esc(state.saveErrorText || 'Could not save this session.') + '</p>';
      h += '<button type="button" class="pri" id="ss-retry">Retry</button>';
    }
    h += '<div class="ss-pair ss-summary-actions">';
    h += '<button type="button" id="ss-history">View history</button>';
    h += '<button type="button" class="pri" id="ss-done">Done</button>';
    h += '</div></div>';
    if (state.saving) h += '<div class="ss-save-wait" id="ss-save-wait">' + spin('Saving') + '</div>';
    h += '</div>';
    return h;
  }
  function paint() {
    if (!ctx || !state) return;
    clearHoldDrag();
    var fromReady = state.paintedScreen === 'ready' && state.screen === 'run';
    var toSummary = state.paintedScreen !== 'summary' && state.screen === 'summary';
    if (state.screen === 'ready') ctx.app.innerHTML = readyHtml();
    else if (state.screen === 'summary') ctx.app.innerHTML = summaryHtml();
    else ctx.app.innerHTML = runHtml();
    bind();
    if (state.screen === 'ready') mountGrid();
    var toReady = state.paintedScreen !== 'ready' && state.screen === 'ready';
    if (fromReady || toSummary || toReady) {
      try { root.scrollTo(0, 0); } catch (e) {}
    }
    state.paintedScreen = state.screen;
    if (ctx.onRendered) ctx.onRendered();
  }
  function mountGrid() {
    var host = document.getElementById('ss-grid');
    if (!host || !root.WBDrills) return;
    WBDrills.mount({
      app: host,
      titleEl: { textContent: '' },
      mode: 'preview',
      row: state.row,
      id: state.row.id,
      onRendered: function () {}
    });
  }
  function samePlayer(row, player) {
    if (!row || !player) return false;
    if (player.clientId && row.clientId) return row.clientId === player.clientId;
    return row.id === player.id;
  }
  function findSessionPlayer(player) {
    var found = null;
    (state.sessionPlayers || []).forEach(function (row) {
      if (!found && samePlayer(row, player)) found = row;
    });
    return found;
  }
  function noteParticipation(player) {
    if (!multiDrill() || !player) return player;
    var found = findSessionPlayer(player);
    if (found) return found;
    if (!state.sessionPlayers) state.sessionPlayers = [];
    var kept = {
      id: player.id,
      clientId: player.clientId || null,
      name: player.name,
      lineOrder: state.sessionPlayers.length + 1,
      tries: [],
      drillTries: []
    };
    state.sessionPlayers.push(kept);
    return kept;
  }
  function sharedPlayers() {
    var list = (state.sessionPlayers || []).slice();
    state.line.forEach(function (player) {
      if (findSessionPlayer(player)) return;
      list.push({
        id: player.id,
        clientId: player.clientId || null,
        name: player.name,
        lineOrder: list.length + 1,
        tries: player.tries || [],
        drillTries: []
      });
    });
    return list.map(function (player, index) {
      return {
        id: player.id,
        clientId: player.clientId || null,
        name: player.name,
        lineOrder: index + 1,
        tries: player.tries || [],
        drillTries: player.drillTries || []
      };
    });
  }
  function addToLine(person) {
    if (!person || state.line.length >= 20) return;
    if (person.clientId && state.line.some(function (row) { return row.clientId === person.clientId; })) return;
    var known = multiDrill() ? findSessionPlayer(person) : null;
    if (multiDrill() && !known && sharedPlayers().length >= 20) return;
    var keptTries = known && known.drillTries && known.drillTries[state.drillIndex];
    state.line.push({
      id: known ? known.id : (person.id || ('p_' + Math.random().toString(36).slice(2, 9))),
      clientId: person.clientId || null,
      name: person.name,
      tries: keptTries ? keptTries.slice() : []
    });
    if (person.clientId) {
      state.pool = state.pool.filter(function (row) { return row.clientId !== person.clientId; });
    } else {
      state.pool = state.pool.filter(function (row) { return row !== person; });
    }
  }
  function highestRecordedTry(drillIndex) {
    var high = 0;
    function consider(tries) {
      (tries || []).forEach(function (rec) {
        var n = rec && Number(rec.tryNumber);
        if (n > high) high = n;
      });
    }
    (state.sessionPlayers || []).forEach(function (player) {
      consider(player.drillTries && player.drillTries[drillIndex]);
    });
    if (state && drillIndex === state.drillIndex) {
      state.line.forEach(function (player) { consider(player.tries); });
    }
    return high;
  }
  function triesFloor(drillIndex) {
    if (!multiDrill()) return 1;
    return Math.max(1, highestRecordedTry(drillIndex));
  }
  function drillTriesCap(drillIndex) {
    var cap = (state.drillCaps && state.drillCaps[drillIndex]) || state.triesPerPlayer;
    return Math.max(Number(cap) || 1, triesFloor(drillIndex));
  }
  function removeFromLine(index) {
    var player = state.line[index];
    if (!player) return;
    if (multiDrill() && player.tries && player.tries.length) {
      var kept = noteParticipation(player);
      if (kept) {
        kept.drillTries[state.drillIndex] = player.tries.slice();
        kept.tries = player.tries.slice();
      }
    }
    var removingCurrent = state.screen === 'run' && player.id === state.playerId;
    state.line.splice(index, 1);
    state.pool.push({
      id: player.id,
      clientId: player.clientId,
      name: player.name,
      short: player.name.split(/\s+/)[0]
    });
    if (state.screen !== 'run') return;
    if (!state.line.length) {
      resetClock();
      state.playerId = '';
      state.playerIndex = 0;
      state.screen = 'ready';
      return;
    }
    if (removingCurrent) {
      resetClock();
      pickNextPlayer(index - 1);
      return;
    }
    currentPlayer();
  }
  function pickNextPlayer(fromIndex) {
    if (!state.line.length) {
      finishSession();
      return;
    }
    var i;
    for (i = 1; i <= state.line.length; i++) {
      var idx = (fromIndex + i + state.line.length) % state.line.length;
      if (state.line[idx].tries.length < state.triesPerPlayer) {
        setCurrentPlayer(state.line[idx]);
        return;
      }
    }
    if (!lastDrill()) {
      nextDrill();
      return;
    }
    finishSession();
  }
  function recordTry() {
    var player = currentPlayer();
    if (!player || !state.finished) return;
    if (player.tries && player.tries.length >= state.triesPerPlayer) return;
    if (state.tryUnsaved || state.elapsed >= TRY_CAP_MS) {
      player.tries.push({
        tryNumber: player.tries.length + 1,
        totalMs: null,
        skipped: true,
        lapSplitsMs: [],
        eventResults: {}
      });
      noteParticipation(player);
      return;
    }
    player.tries.push({
      tryNumber: player.tries.length + 1,
      totalMs: Math.max(1, Math.floor(state.elapsed)),
      lapSplitsMs: state.splits.map(function (at, i) {
        return Math.max(1, Math.floor(i === 0 ? at : at - state.splits[i - 1]));
      }),
      eventResults: Object.assign({}, state.events)
    });
    noteParticipation(player);
  }
  function advancePlayer() {
    if (state.finished) recordTry();
    resetClock();
    if (!state.line.length) {
      finishSession();
      return;
    }
    var current = currentPlayer();
    var from = current ? playerIndexById(current.id) : state.playerIndex;
    pickNextPlayer(from < 0 ? 0 : from);
    if (state.screen === 'run') paint();
  }
  function storeDrillTries() {
    if (!multiDrill()) return;
    state.line.forEach(function (player) {
      if (!player.tries.length) return;
      var kept = noteParticipation(player);
      if (!kept) return;
      kept.drillTries[state.drillIndex] = player.tries.slice();
      kept.tries = player.tries.slice();
    });
    state.drillCaps[state.drillIndex] = state.triesPerPlayer;
  }
  function runHasLoggedTries() {
    var found = false;
    function consider(tries) {
      if (tries && tries.length) found = true;
    }
    if (!state) return false;
    (state.line || []).forEach(function (player) { consider(player.tries); });
    (state.sessionPlayers || []).forEach(function (player) {
      consider(player.tries);
      (player.drillTries || []).forEach(consider);
    });
    return found;
  }
  function leaveReadyWithTries() {
    if (!state || state.screen !== 'ready' || !runHasLoggedTries()) return false;
    storeDrillTries();
    finishSession();
    return true;
  }
  function drillHasTries() {
    return state.line.some(function (player) { return player.tries && player.tries.length; });
  }
  function restoreDrillTries() {
    state.line.forEach(function (player) {
      var kept = findSessionPlayer(player);
      var tries = kept && kept.drillTries && kept.drillTries[state.drillIndex];
      player.tries = tries ? tries.slice() : [];
    });
    state.triesPerPlayer = state.drillCaps[state.drillIndex] || 3;
  }
  function lineAllDone() {
    return !!(state && state.line.length && state.line.every(function (player) {
      return player.tries && player.tries.length >= state.triesPerPlayer;
    }));
  }
  function firstOpenPlayerIndex() {
    var i;
    for (i = 0; i < state.line.length; i++) {
      if (!state.line[i].tries || state.line[i].tries.length < state.triesPerPlayer) return i;
    }
    return -1;
  }
  function showDrill(index) {
    if (!state || state.screen === 'summary') return;
    storeDrillTries();
    state.drillIndex = index;
    state.row = state.drills[state.drillIndex];
    state.word = wordOf(state.row);
    state.segments = segmentsOf(state.row);
    restoreDrillTries();
    state.screen = 'ready';
    state.playerIndex = 0;
    state.playerId = '';
    resetClock();
    paint();
  }
  function nextDrill() {
    showDrill(state.drillIndex + 1);
  }
  function payload() {
    if (!multiDrill()) {
      var oneTries = [];
      state.line.forEach(function (player, lineIndex) {
        player.tries.forEach(function (rec) {
          if (!trySaved(rec)) return;
          oneTries.push({
            drillPosition: 1,
            lineOrder: lineIndex + 1,
            tryNumber: rec.tryNumber,
            totalMs: rec.totalMs,
            lapSplitsMs: rec.lapSplitsMs,
            eventResults: rec.eventResults || {}
          });
        });
      });
      return {
        runId: state.runId,
        startedAt: state.startedIso,
        endedAt: cappedEndedAt(state.startedIso, state.endedIso || nowIso()),
        timezone: zone(),
        localDate: localDate(),
        drills: [{
          position: 1,
          drillId: state.row.id,
          drillName: state.row.name,
          unit: unitOf(state.row),
          word: state.word,
          triesPerPlayer: state.triesPerPlayer,
          drillSnapshot: snapshotOf(state.row)
        }],
        players: state.line.map(function (player, i) {
          return { lineOrder: i + 1, clientId: player.clientId, displayName: player.name };
        }),
        tries: oneTries
      };
    }
    var tries = [];
    var drills = state.drills && state.drills.length ? state.drills : [state.row];
    var people = sharedPlayers();
    people.forEach(function (player) {
      drills.forEach(function (drill, di) {
        var recs = (player.drillTries && player.drillTries[di]) || (di === 0 && drills.length === 1 ? player.tries : []);
        var cap = drillTriesCap(di);
        (recs || []).forEach(function (rec) {
          if (!trySaved(rec)) return;
          if (rec.tryNumber > cap) return;
          tries.push({
            drillPosition: di + 1,
            lineOrder: player.lineOrder || 1,
            tryNumber: rec.tryNumber,
            totalMs: rec.totalMs,
            lapSplitsMs: rec.lapSplitsMs,
            eventResults: rec.eventResults || {}
          });
        });
      });
    });
    return {
      runId: state.runId,
      startedAt: state.startedIso,
      endedAt: cappedEndedAt(state.startedIso, state.endedIso || nowIso()),
      timezone: zone(),
      localDate: localDate(),
      drills: drills.map(function (drill, i) {
        return {
          position: i + 1,
          drillId: drill.id,
          drillName: drill.name,
          unit: unitOf(drill),
          word: wordOf(drill),
          triesPerPlayer: drillTriesCap(i),
          drillSnapshot: snapshotOf(drill)
        };
      }),
      players: people.map(function (player, i) {
        return {
          lineOrder: player.lineOrder || (i + 1),
          clientId: player.clientId,
          displayName: player.name
        };
      }),
      tries: tries
    };
  }
  function cappedEndedAt(startedIso, endedIso) {
    var startMs = Date.parse(startedIso);
    var endMs = Date.parse(endedIso);
    if (!isFinite(startMs) || !isFinite(endMs)) return endedIso;
    if (endMs < startMs) return startedIso;
    if (endMs > startMs + SESSION_CAP_MS) return new Date(startMs + SESSION_CAP_MS).toISOString();
    return endedIso;
  }
  function finishSession() {
    stopTick();
    if (root.WBDrills && WBDrills.stop) WBDrills.stop();
    if (multiDrill()) storeDrillTries();
    state.endedIso = cappedEndedAt(state.startedIso, nowIso());
    state.screen = 'summary';
    state.saveError = false;
    var body = payload();
    state.pendingPayload = body;
    if (!body.tries.length) {
      state.saving = false;
      paint();
      return;
    }
    savePending();
  }
  function savePending() {
    if (!state || !state.pendingPayload || !state.pendingPayload.tries.length) {
      paint();
      return;
    }
    state.saving = true;
    state.saveError = false;
    state.saveErrorText = '';
    paint();
    var save = ctx.saveDrillRun;
    var token = life;
    var runId = state.runId;
    var savingState = state;
    Promise.resolve(save ? save(state.pendingPayload) : Promise.reject(new Error('Saving a Speed Skills run isn\'t available right now. Try again later.'))).then(function () {
      if (token !== life || !state || state !== savingState || state.runId !== runId) return;
      state.saving = false;
      state.saveError = false;
      state.saveErrorText = '';
      state.saved = true;
      paint();
    }, function (err) {
      if (token !== life || !state || state !== savingState || state.runId !== runId) return;
      state.saving = false;
      state.saveError = true;
      state.saveErrorText = (err && err.message === 'Speed drills are part of Master Trainer.') ? err.message : '';
      paint();
    });
  }
  function onGo() {
    if (!state || state.screen !== 'run') return;
    if (state.finished) return;
    if (!state.running) {
      state.running = true;
      state.startedAt = performance.now();
      state.elapsed = 0;
      state.splits = [];
      state.events = {};
      startTick();
      paint();
      startTick();
      return;
    }
    var at = elapsed();
    state.splits.push(at);
    if (state.splits.length >= state.segments.length) {
      state.elapsed = at;
      state.running = false;
      state.finished = true;
      stopTick();
    }
    paint();
    if (state.running) startTick();
  }
  function bind() {
    if (!ctx || !ctx.app) return;
    ctx.app.onclick = function (e) {
      var t = e.target.closest('button');
      if (!t) return;
      if (t.id === 'ss-tries-minus') {
        state.triesPerPlayer = Math.max(triesFloor(state.drillIndex), state.triesPerPlayer - 1);
        paint();
        return;
      }
      if (t.id === 'ss-tries-plus') {
        state.triesPerPlayer = Math.min(9, state.triesPerPlayer + 1);
        paint();
        return;
      }
      if (t.id === 'ss-manual') {
        state.manualOpen = true;
        paint();
        var input = document.getElementById('ss-manual-name');
        if (input) input.focus();
        return;
      }
      if (t.id === 'ss-manual-add') {
        var name = trim((document.getElementById('ss-manual-name') || {}).value);
        if (!name) { state.manualError = 'Enter a player name.'; state.manualName = name; paint(); return; }
        if (name.indexOf('@') !== -1) { state.manualError = 'Enter a player name.'; state.manualName = name; paint(); return; }
        if (name.length > 80) { state.manualError = 'That name is too long.'; state.manualName = name; paint(); return; }
        addToLine({ id: 'm_' + Date.now(), clientId: null, name: name, short: name.split(/\s+/)[0] });
        state.manualOpen = false;
        state.manualName = '';
        state.manualError = '';
        paint();
        return;
      }
      if (t.dataset.pool != null) {
        addToLine(state.pool[Number(t.dataset.pool)]);
        paint();
        return;
      }
      if (t.dataset.drop != null) {
        removeFromLine(Number(t.dataset.drop));
        paint();
        return;
      }
      if (t.id === 'ss-ready') {
        if (!state.line.length || lineAllDone()) return;
        if (root.WBDrills && WBDrills.stop) WBDrills.stop();
        state.screen = 'run';
        var openAt = firstOpenPlayerIndex();
        state.playerIndex = openAt < 0 ? 0 : openAt;
        state.playerId = state.line[state.playerIndex] ? state.line[state.playerIndex].id : '';
        if (!state.sessionStarted) {
          state.startedIso = nowIso();
          state.sessionStarted = true;
        }
        resetClock();
        paint();
        return;
      }
      if (t.id === 'ss-done') {
        if (ctx.go) ctx.go(ctx.backHash || '#/workouts');
        return;
      }
      if (t.id === 'ss-go') return onGo();
      if (t.dataset.event) {
        state.events[String(t.dataset.event)] = t.dataset.mark;
        paint();
        if (state.running) startTick();
        return;
      }
      if (t.id === 'ss-redo') {
        resetClock();
        paint();
        return;
      }
      if (t.id === 'ss-next') {
        if (!state.finished) return;
        advancePlayer();
        return;
      }
      if (t.dataset.drillThumb != null && t.dataset.drillThumb !== '') {
        var thumbAt = Number(t.dataset.drillThumb);
        if (state.screen === 'summary') return;
        if (!multiDrill() || thumbAt === state.drillIndex || thumbAt > state.drillIndex + 1) return;
        if (state.running) return;
        if (state.finished) recordTry();
        showDrill(thumbAt);
        return;
      }
      if (t.id === 'ss-complete') {
        if (state.running) return;
        if (multiDrill()) {
          if (!confirm('End session? Logged tries will be saved.')) return;
          if (state.finished) recordTry();
          finishSession();
          return;
        }
        if (state.finished) recordTry();
        finishSession();
        return;
      }
      if (t.id === 'ss-retry') return savePending();
      if (t.id === 'ss-history') {
        if (ctx.go) ctx.go('#/history');
      }
    };
    ctx.app.ondragstart = function (e) {
      var row = e.target.closest('[data-line], [data-pool]');
      if (!row) return;
      dragFrom = row.dataset.line != null ? Number(row.dataset.line) : -1;
      e.dataTransfer.setData('text/plain', row.dataset.pool != null ? 'pool:' + row.dataset.pool : 'line:' + row.dataset.line);
    };
    ctx.app.ondragover = function (e) { e.preventDefault(); };
    ctx.app.ondrop = function (e) {
      e.preventDefault();
      var raw = '';
      try { raw = e.dataTransfer.getData('text/plain') || ''; } catch (err) { raw = ''; }
      var lineHost = e.target.closest('#ss-line-edit, #ss-line, #ss-players');
      if (!lineHost) return;
      if (raw.indexOf('pool:') === 0 && (lineHost.id === 'ss-line-edit' || lineHost.id === 'ss-line')) {
        addToLine(state.pool[Number(raw.slice(5))]);
        paint();
        return;
      }
      if (raw.indexOf('line:') === 0) {
        var from = Number(raw.slice(5));
        var dest = e.target.closest('[data-line]');
        var to = dest ? Number(dest.dataset.line) : state.line.length - 1;
        if (!reorderLine(from, to)) return;
        paint();
      }
    };
    ctx.app.onpointerdown = function (e) {
      if (e.button != null && e.button !== 0) return;
      var row = handleRowFromPoint(e.clientX, e.clientY, e.target);
      if (!row) return;
      clearHoldDrag();
      holdDrag = {
        pointerId: e.pointerId,
        from: Number(row.dataset.line),
        row: row,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        active: false,
        timer: 0
      };
      holdDrag.timer = setTimeout(function () {
        if (!holdDrag || holdDrag.active) return;
        holdDrag.active = true;
        holdDrag.timer = 0;
        if (holdDrag.row) {
          holdDrag.row.classList.add('is-dragging');
          try { holdDrag.row.setPointerCapture(holdDrag.pointerId); } catch (err) {}
        }
      }, HOLD_MS);
    };
    ctx.app.onpointermove = function (e) {
      if (!holdDrag || holdDrag.pointerId !== e.pointerId) return;
      var dx = e.clientX - holdDrag.startX;
      var dy = e.clientY - holdDrag.startY;
      if (!holdDrag.active) {
        if ((dx * dx + dy * dy) > HOLD_SLOP * HOLD_SLOP) clearHoldDrag();
        return;
      }
      if (e.cancelable) e.preventDefault();
      holdDrag.lastX = e.clientX;
      holdDrag.lastY = e.clientY;
      if (holdDrag.row) holdDrag.row.style.setProperty('--ss-drag-dy', dy + 'px');
    };
    function finishHoldDrag(e) {
      if (!holdDrag || (e && holdDrag.pointerId !== e.pointerId)) return;
      var active = holdDrag.active;
      var from = holdDrag.from;
      var x = e && e.type === 'pointerup' ? e.clientX : holdDrag.lastX;
      var y = e && e.type === 'pointerup' ? e.clientY : holdDrag.lastY;
      var to = active ? dropIndexAt(x, y) : -1;
      clearHoldDrag();
      if (!active) return;
      if (!reorderLine(from, to)) return;
      paint();
    }
    ctx.app.onpointerup = finishHoldDrag;
    ctx.app.onpointercancel = function (e) {
      if (!holdDrag || (e && holdDrag.pointerId !== e.pointerId)) return;
      clearHoldDrag();
    };
    if (touchMoveBlock) ctx.app.removeEventListener('touchmove', touchMoveBlock);
    touchMoveBlock = function (e) {
      if (!holdDrag || !holdDrag.active) return;
      if (e.cancelable) e.preventDefault();
    };
    ctx.app.addEventListener('touchmove', touchMoveBlock, { passive: false });
  }
  function loadPool() {
    var pending;
    try { pending = ctx.loadRoster ? ctx.loadRoster() : Promise.resolve({ clients: [] }); }
    catch (err) { pending = Promise.resolve({ clients: [] }); }
    return Promise.resolve(pending).then(function (roster) {
      var clients = roster && Array.isArray(roster.clients) ? roster.clients : [];
      var selfId = ctx.selfId || '';
      state.pool = clients.filter(function (row) {
        return row && row.id && String(row.id) !== String(selfId);
      }).map(function (row) {
        var name = trim(row.name) || 'Client';
        if (name.indexOf('@') !== -1) name = 'Client';
        return { id: row.id, clientId: row.id, name: name, short: name.split(/\s+/)[0], avatarPath: row.avatarPath || '' };
      });
    }, function () {
      state.pool = [];
    });
  }
  function mount(opts) {
    ctx = opts || {};
    var token = ++life;
    stop();
    life = token;
    ctx = opts || {};
    if (ctx.titleEl) ctx.titleEl.textContent = ctx.sessionName || (ctx.row && ctx.row.name) || 'Drill';
    document.body.classList.add('field-page');
    var row = ctx.row;
    function begin(found) {
      if (token !== life) return;
      if (!found) {
        ctx.app.innerHTML = '<p class="mute" id="drill-run" data-drill-mode="run">That drill was not found.</p>';
        return;
      }
      if (ctx.titleEl) ctx.titleEl.textContent = ctx.sessionName || found.name || 'Drill';
      var drillList = Array.isArray(ctx.rows) && ctx.rows.length ? ctx.rows : [found];
      state = {
        row: drillList[0] || found,
        drills: drillList,
        drillIndex: 0,
        drillCaps: [],
        sessionPlayers: [],
        word: wordOf(found),
        segments: segmentsOf(found),
        triesPerPlayer: 3,
        line: [],
        pool: [],
        screen: 'ready',
        paintedScreen: '',
        playerIndex: 0,
        playerId: '',
        running: false,
        elapsed: 0,
        startedAt: 0,
        splits: [],
        events: {},
        finished: false,
        tryUnsaved: false,
        runId: uid(),
        startedIso: '',
        sessionStarted: false,
        endedIso: '',
        saving: false,
        saveError: false,
        saveErrorText: '',
        saved: false,
        pendingPayload: null,
        manualOpen: false,
        manualName: '',
        manualError: ''
      };
      if (!state.segments.length) {
        ctx.app.innerHTML = '<p class="mute" id="drill-run" data-drill-mode="run">Add a lap before running this drill.</p>';
        return;
      }
      loadPool().then(function () {
        if (token !== life) return;
        paint();
      });
    }
    if (row || (ctx.rows && ctx.rows[0])) return begin(row || ctx.rows[0]);
    ctx.app.innerHTML = '<div id="drill-run" data-drill-mode="run"><div class="drill-wait">' + spin('Loading') + '</div></div>';
    var pending;
    try { pending = ctx.loadDrill ? ctx.loadDrill(ctx.id) : Promise.resolve(null); }
    catch (err) { pending = Promise.reject(err); }
    Promise.resolve(pending).then(begin, function () {
      if (token !== life) return;
      ctx.app.innerHTML = '<p class="errs" id="drill-run">Could not load drills.</p>';
    });
  }
  function stop() {
    life++;
    stopTick();
    clearHoldDrag();
    if (ctx && ctx.app) {
      ctx.app.onpointerdown = null;
      ctx.app.onpointermove = null;
      ctx.app.onpointerup = null;
      ctx.app.onpointercancel = null;
      if (touchMoveBlock) ctx.app.removeEventListener('touchmove', touchMoveBlock);
    }
    touchMoveBlock = null;
    if (root.WBDrills && WBDrills.stop) WBDrills.stop();
    state = null;
    ctx = null;
  }

  function back() {
    return leaveReadyWithTries();
  }

  root.WBDrillRun = { mount: mount, stop: stop, back: back, thumbSvg: thumbSvg };
})(typeof window !== 'undefined' ? window : globalThis);
