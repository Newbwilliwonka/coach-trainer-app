/* Group circuit rules. No DOM and no network.
   Browser: window.WBCircuit. Node: require('./circuit-model.js').
   A circuit is stations on a grid, one closed loop, a client list, and a clock.
   Tracking is time per station. There are no reps and no weight. */
(function (root) {
  'use strict';

  var COLS = 4;
  var ROWS = 6;
  var STATION_MAX = COLS * ROWS;
  var NAME_MAX = 80;
  var CLIENT_MAX = 40;
  var CLOCK_MAX = 99 * 60 + 59;
  var ROUNDS_MAX = 99;
  var DATA_MAX = 80000;
  var WORK_DEFAULT = 45;
  var MOVE_DEFAULT = 15;
  var LIBRARY_ID = /^[A-Za-z0-9_-]{1,32}$/;
  var STATION_ID = /^st_[a-z0-9]{6,20}$/;
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  var BANNED = { reps: 1, weight: 1, sets: 1, rest: 1, restSec: 1, repetitions: 1, mode: 1, modeConfig: 1 };

  function clean(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function newId() {
    var s = '';
    while (s.length < 12) s += Math.random().toString(36).slice(2);
    return 'st_' + s.replace(/[^a-z0-9]/g, '').slice(0, 10);
  }
  function utf8Length(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function bytesOf(value) {
    try { return utf8Length(JSON.stringify(value)); }
    catch (e) { return DATA_MAX + 1; }
  }
  function exactKeys(obj, keys) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
    var got = Object.keys(obj).sort();
    var want = keys.slice().sort();
    if (got.length !== want.length) return false;
    for (var i = 0; i < got.length; i++) if (got[i] !== want[i]) return false;
    return true;
  }
  function exerciseKeysOk(exercise) {
    if (!exercise || typeof exercise !== 'object' || Array.isArray(exercise)) return false;
    if (exercise.source === 'library') return exactKeys(exercise, ['source', 'name', 'libraryId']);
    if (exercise.source === 'manual') {
      if (exactKeys(exercise, ['source', 'name'])) return true;
      return exactKeys(exercise, ['source', 'name', 'libraryId']) && exercise.libraryId == null;
    }
    return false;
  }
  function hasBanned(value, depth) {
    if (!value || typeof value !== 'object' || depth > 8) return false;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) if (hasBanned(value[i], depth + 1)) return true;
      return false;
    }
    var keys = Object.keys(value);
    for (var k = 0; k < keys.length; k++) {
      if (BANNED[keys[k]]) return true;
      if (hasBanned(value[keys[k]], depth + 1)) return true;
    }
    return false;
  }
  function integer(value, lo, hi) {
    if (typeof value === 'number' && isFinite(value) && Math.floor(value) === value) {
      if (value < lo || value > hi) return null;
      return value;
    }
    if (typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)) {
      var n = Number(value);
      if (n >= lo && n <= hi) return n;
    }
    return null;
  }
  function publicName(value) {
    var text = clean(value);
    if (!text || text.indexOf('@') !== -1) return 'Client';
    return text.length > NAME_MAX ? text.slice(0, NAME_MAX) : text;
  }
  function initial(value) {
    return publicName(value).charAt(0).toUpperCase();
  }
  function blank() {
    return {
      name: '',
      stations: [],
      order: [],
      clients: [],
      format: 'grid',
      clock: { workSec: WORK_DEFAULT, moveSec: MOVE_DEFAULT, rounds: 0 }
    };
  }
  function splitClock(sec) {
    var n = integer(sec, 0, CLOCK_MAX);
    if (n == null) n = 0;
    return { m: Math.floor(n / 60), s: n % 60 };
  }
  function joinClock(min, sec) {
    var m = clean(min);
    var s = clean(sec);
    if (!/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(s)) return null;
    var mv = Number(m), sv = Number(s);
    if (mv > 99 || sv > 99) return null;
    var total = mv * 60 + sv;
    if (Math.floor(total / 60) > 99) return null;
    return total;
  }
  function syncRounds(clock, count, follows) {
    var base = clock || {};
    var next = {
      workSec: base.workSec == null ? WORK_DEFAULT : base.workSec,
      moveSec: base.moveSec == null ? MOVE_DEFAULT : base.moveSec,
      rounds: base.rounds == null ? 0 : base.rounds
    };
    if (follows) next.rounds = count > 0 ? count : 0;
    return next;
  }
  function columnCount(cols) {
    var width = integer(cols, 1, COLS);
    return width == null ? COLS : width;
  }
  // Rows on screen: every row that has a station, plus one empty row, and never fewer than 2.
  function visibleRows(stations) {
    var used = 0;
    (stations || []).forEach(function (s) {
      if (s && typeof s.row === 'number' && s.row + 1 > used) used = s.row + 1;
    });
    var shown = Math.max(2, used + 1);
    return shown > ROWS ? ROWS : shown;
  }
  function nextCell(stations, cols, rowLimit) {
    var width = columnCount(cols);
    var maxRow = ROWS;
    if (rowLimit != null) {
      var capped = integer(rowLimit, 1, ROWS);
      if (capped != null) maxRow = capped;
    }
    var used = {};
    (stations || []).forEach(function (s) {
      if (s && typeof s.col === 'number' && typeof s.row === 'number') used[s.col + ',' + s.row] = 1;
    });
    var snake = width === 3;
    for (var r = 0; r < maxRow; r++) {
      for (var i = 0; i < width; i++) {
        var c = (snake && r % 2 === 1) ? (width - 1 - i) : i;
        if (!used[c + ',' + r]) return { col: c, row: r };
      }
    }
    return null;
  }
  // Keep a desktop circuit inside the 3-column loop. A column past the width
  // moves to the next free snake cell, so two stations never share a square.
  function fitLayout(stations, cols) {
    var width = columnCount(cols == null ? 3 : cols);
    var used = {};
    var limit = ROWS;
    var placed = [];
    function free() {
      var r, i, c, guard;
      for (guard = 0; guard < 40; guard++) {
        for (r = 0; r < limit; r++) {
          for (i = 0; i < width; i++) {
            c = (r % 2 === 1) ? (width - 1 - i) : i;
            if (!used[c + ',' + r]) return { col: c, row: r };
          }
        }
        limit += 1;
      }
      return { col: 0, row: limit };
    }
    (stations || []).forEach(function (station) {
      if (!station) return;
      var copy = clone(station);
      var col = integer(station.col, 0, COLS - 1);
      var row = integer(station.row, 0, 80);
      var cell = null;
      if (col != null && row != null && col < width && !used[col + ',' + row]) cell = { col: col, row: row };
      if (!cell) cell = free();
      used[cell.col + ',' + cell.row] = 1;
      copy.col = cell.col;
      copy.row = cell.row;
      placed.push(copy);
    });
    return placed;
  }
  // Display positions for a finished loop. Does not change the stations it is
  // given. Null until every station is in the order. Station 1 is the top-left
  // cell, then across the row, then back the other way on the next row.
  function displaySnake(stations, order, cols) {
    var width = columnCount(cols == null ? 3 : cols);
    if (!loopComplete(stations, order)) return null;
    var byId = {};
    (stations || []).forEach(function (s) { if (s && s.id) byId[s.id] = s; });
    var placed = [];
    for (var i = 0; i < order.length; i++) {
      var station = byId[order[i]];
      if (!station) return null;
      var row = Math.floor(i / width);
      var col = i % width;
      if (row % 2 === 1) col = width - 1 - col;
      var copy = clone(station);
      copy.col = col;
      copy.row = row;
      placed.push(copy);
    }
    return placed;
  }
  // Saved positions for that same snake. The station list keeps its order; only
  // col/row change. Null when the loop is open or the snake would leave the grid.
  function applySnake(stations, order, cols) {
    var placed = displaySnake(stations, order, cols == null ? 3 : cols);
    if (!placed) return null;
    for (var i = 0; i < placed.length; i++) {
      if (placed[i].col > COLS - 1 || placed[i].row > ROWS - 1) return null;
    }
    var byId = {};
    placed.forEach(function (s) { byId[s.id] = s; });
    return (stations || []).map(function (s) {
      var next = s && byId[s.id];
      if (!next) return s;
      var copy = clone(s);
      copy.col = next.col;
      copy.row = next.row;
      return copy;
    });
  }
  // What the live grid draws. A finished loop is the snake, even when the saved
  // squares are still the order the trainer tapped.
  function gridLayout(stations, order, cols) {
    var snake = displaySnake(stations, order, cols == null ? 3 : cols);
    if (snake) return snake;
    return fitLayout(stations, cols == null ? 3 : cols);
  }
  function gapMark(a, b) {
    if (!a || !b) return null;
    if (a.row === b.row && Math.abs(a.col - b.col) === 1) {
      return {
        x: a.col < b.col ? (a.right + b.left) / 2 : (b.right + a.left) / 2,
        y: (a.cy + b.cy) / 2,
        dir: a.col < b.col ? 'right' : 'left'
      };
    }
    if (a.col === b.col && Math.abs(a.row - b.row) === 1) {
      return {
        x: (a.cx + b.cx) / 2,
        y: a.row < b.row ? (a.bottom + b.top) / 2 : (b.bottom + a.top) / 2,
        dir: a.row < b.row ? 'down' : 'up'
      };
    }
    return null;
  }
  // Flow triangles sit in the gaps. The return to station 1 is a straight line
  // up the outside left edge, or a single up triangle when the last station
  // is already directly under the first.
  function boardFlow(boxes) {
    var gaps = [];
    var i;
    for (i = 0; i < (boxes || []).length - 1; i++) {
      var mark = gapMark(boxes[i], boxes[i + 1]);
      if (mark) gaps.push(mark);
    }
    var back = null;
    if (boxes && boxes.length > 1) {
      var first = boxes[0];
      var last = boxes[boxes.length - 1];
      var direct = last.col === first.col && last.row === first.row + 1;
      if (direct) {
        back = { dir: 'up', x: (first.cx + last.cx) / 2, y: (first.bottom + last.top) / 2, line: null };
      } else {
        var laneX = first.left - 14;
        var tipY = first.bottom;
        var rowBottom = last.bottom;
        boxes.forEach(function (box) {
          if (box && box.row === last.row && box.bottom > rowBottom) rowBottom = box.bottom;
        });
        var below = rowBottom + 8;
        var line = last.col === first.col
          ? [[last.left, last.cy], [laneX, last.cy], [laneX, tipY]]
          : [[last.cx, last.bottom], [last.cx, below], [laneX, below], [laneX, tipY]];
        back = { dir: 'up', x: laneX, y: tipY, line: line };
      }
    }
    return { gaps: gaps, back: back };
  }
  // New cards fill the shown 3×4 board only. Saved circuits may still use
  // columns 0–3 and rows 0–5; those cells are not a place for a new card.
  function addStation(doc, cols) {
    void cols;
    var cell = nextCell(doc && doc.stations, 3, 4);
    if (!cell) return { ok: false, error: 'The grid is full.' };
    var next = clone(doc || blank());
    var station = { id: newId(), col: cell.col, row: cell.row, exercise: null };
    next.stations = (next.stations || []).concat([station]);
    return { ok: true, circuit: next, station: station };
  }
  function normalizeExercise(exercise) {
    if (!exercise || typeof exercise !== 'object') return null;
    var source = exercise.source === 'library' ? 'library' : (exercise.source === 'manual' ? 'manual' : '');
    var name = clean(exercise.name);
    if (!source || !name || name.indexOf('@') !== -1 || name.length > NAME_MAX) return null;
    if (source === 'manual') return { source: 'manual', name: name, libraryId: null };
    var libraryId = clean(exercise.libraryId);
    if (!LIBRARY_ID.test(libraryId)) return null;
    return { source: 'library', name: name, libraryId: libraryId };
  }
  function setExercise(doc, id, exercise) {
    var cleaned = normalizeExercise(exercise);
    if (!cleaned) return { ok: false, error: 'Choose an exercise.' };
    var next = clone(doc || blank());
    var found = false;
    next.stations = (next.stations || []).map(function (s) {
      if (!s || s.id !== id) return s;
      found = true;
      var copy = clone(s);
      copy.exercise = cleaned;
      return copy;
    });
    if (!found) return { ok: false, error: 'That station is not on the grid.' };
    return { ok: true, circuit: next };
  }
  function removeStation(doc, id) {
    var next = clone(doc || blank());
    next.stations = (next.stations || []).filter(function (s) { return s && s.id !== id; });
    next.order = (next.order || []).filter(function (item) { return item !== id; });
    return next;
  }
  // Trade the two exercises. Ids, cells, and the loop order stay where they are,
  // so the number badges and the flow arrows do not move.
  function swapStations(doc, idA, idB) {
    idA = String(idA || '');
    idB = String(idB || '');
    if (!idA || !idB || idA === idB) return { ok: false, error: 'That square is taken.' };
    var a = null;
    var b = null;
    (doc && doc.stations || []).forEach(function (s) {
      if (!s) return;
      if (s.id === idA) a = s;
      if (s.id === idB) b = s;
    });
    if (!a || !b) return { ok: false, error: 'That station is not on the grid.' };
    var next = clone(doc || blank());
    next.stations = (next.stations || []).map(function (s) {
      if (!s || (s.id !== idA && s.id !== idB)) return s;
      var copy = clone(s);
      var other = s.id === idA ? b : a;
      copy.exercise = other.exercise ? clone(other.exercise) : null;
      return copy;
    });
    return { ok: true, circuit: next };
  }
  // List order: the stations already in the loop, then any leftover in reading
  // order (top to bottom, left to right). Cells are not moved.
  function orderForList(stations, order) {
    var next = [];
    var seen = {};
    (order || []).forEach(function (id) {
      var known = (stations || []).some(function (s) { return s && s.id === id; });
      if (known && !seen[id]) {
        next.push(id);
        seen[id] = 1;
      }
    });
    var rest = (stations || []).filter(function (s) { return s && s.id && !seen[s.id]; });
    rest.sort(function (a, b) {
      if (a.row !== b.row) return a.row - b.row;
      return a.col - b.col;
    });
    rest.forEach(function (s) { next.push(s.id); });
    return next;
  }
  function moveInOrder(order, id, dir) {
    var next = (order || []).slice();
    var i = next.indexOf(id);
    var j = i + dir;
    if (i < 0 || j < 0 || j >= next.length) return next;
    var held = next[i];
    next[i] = next[j];
    next[j] = held;
    return next;
  }
  function readFormat(value) {
    if (value === 'list' || value === 'grid') return value;
    return 'grid';
  }
  function moveStation(doc, id, col, row) {
    col = integer(col, 0, COLS - 1);
    row = integer(row, 0, ROWS - 1);
    if (col == null || row == null) return { ok: false, error: 'Move that station onto the grid.' };
    var taken = (doc && doc.stations || []).some(function (s) {
      return s && s.id !== id && s.col === col && s.row === row;
    });
    if (taken) return { ok: false, error: 'That square is taken.' };
    var next = clone(doc || blank());
    var found = false;
    next.stations = (next.stations || []).map(function (s) {
      if (!s || s.id !== id) return s;
      found = true;
      var copy = clone(s);
      copy.col = col;
      copy.row = row;
      return copy;
    });
    if (!found) return { ok: false, error: 'That station is not on the grid.' };
    return { ok: true, circuit: next };
  }
  function tapStation(stations, order, id) {
    var known = (stations || []).some(function (s) { return s && s.id === id; });
    var next = (order || []).slice();
    if (!known || next.indexOf(id) >= 0) return next;
    next.push(id);
    return next;
  }
  function clearOrder() { return []; }
  function stationNumber(order, id) {
    var at = (order || []).indexOf(id);
    return at < 0 ? 0 : at + 1;
  }
  function loopComplete(stations, order) {
    var ids = [];
    (stations || []).forEach(function (s) { if (s && s.id) ids.push(String(s.id)); });
    if (!Array.isArray(order) || order.length !== ids.length) return false;
    var seen = {};
    for (var i = 0; i < order.length; i++) {
      var id = String(order[i]);
      if (seen[id] || ids.indexOf(id) < 0) return false;
      seen[id] = 1;
    }
    return true;
  }
  // The last edge closes the loop, from the last station back to the first.
  function loopEdges(order) {
    var edges = [];
    if (!Array.isArray(order) || order.length < 2) return edges;
    for (var i = 0; i < order.length - 1; i++) {
      edges.push({ from: order[i], to: order[i + 1], close: false });
    }
    edges.push({ from: order[order.length - 1], to: order[0], close: true });
    return edges;
  }
  function avatarPathOf(person) {
    var path = clean(person && (person.avatarPath || person.avatar_path) || '');
    if (!path || path.indexOf('@') !== -1) return '';
    return path;
  }
  function linkedClient(person) {
    var id = String(person && person.id || '');
    if (!UUID.test(id)) return null;
    var row = { source: 'linked', id: id, name: publicName(person.name || person.display_name) };
    var path = avatarPathOf(person);
    if (path) row.avatarPath = path;
    return row;
  }
  function toggleLinked(clients, person) {
    var row = linkedClient(person);
    var next = (clients || []).slice();
    if (!row) return next;
    var at = -1;
    for (var i = 0; i < next.length; i++) {
      if (next[i] && next[i].source === 'linked' && String(next[i].id) === row.id) at = i;
    }
    if (at >= 0) next.splice(at, 1);
    else next.push(row);
    return next;
  }
  function addManualClient(clients, name) {
    var shown = clean(name);
    if (!shown || shown.indexOf('@') !== -1) return { ok: false, error: 'Enter a name.' };
    if (shown.length > NAME_MAX) return { ok: false, error: 'That name is too long.' };
    var dup = (clients || []).some(function (c) {
      return c && c.source === 'manual' && String(c.name || '').toLowerCase() === shown.toLowerCase();
    });
    if (dup) return { ok: false, error: 'That client is already on this circuit.' };
    if ((clients || []).length >= CLIENT_MAX) return { ok: false, error: 'Too many clients.' };
    return { ok: true, clients: (clients || []).concat([{ source: 'manual', name: shown }]) };
  }
  function removeManualClient(clients, name) {
    var shown = clean(name).toLowerCase();
    return (clients || []).filter(function (c) {
      return !(c && c.source === 'manual' && String(c.name || '').toLowerCase() === shown);
    });
  }
  function summary(doc) {
    return {
      name: doc && doc.name ? String(doc.name) : '',
      stations: doc && Array.isArray(doc.stations) ? doc.stations.length : 0,
      clients: doc && Array.isArray(doc.clients) ? doc.clients.length : 0
    };
  }
  function fail(errors) {
    var unique = [];
    (errors || []).forEach(function (item) {
      if (item && unique.indexOf(item) < 0) unique.push(item);
    });
    if (!unique.length) unique.push('That circuit could not be saved.');
    return { ok: false, errors: unique };
  }
  function guard(doc) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return fail(['That circuit could not be saved.']);
    if (bytesOf(doc) > DATA_MAX) return fail(['This circuit is too large.']);
    if (hasBanned(doc, 0)) return fail(['Take out reps and weight. Circuits track time only.']);
    var errors = [];
    var name = clean(doc.name);
    if (!name || name.indexOf('@') !== -1) errors.push('Name this circuit.');
    else if (name.length > NAME_MAX) errors.push('That name is too long.');
    if (doc.id != null && doc.id !== '' && !UUID.test(String(doc.id))) errors.push('That circuit could not be saved.');
    if (!Array.isArray(doc.stations)) errors.push('Add a station.');
    var stations = [];
    var seenIds = {};
    var positions = {};
    (Array.isArray(doc.stations) ? doc.stations : []).forEach(function (station) {
      if (!station || typeof station !== 'object') { errors.push('That circuit could not be saved.'); return; }
      if (!exactKeys(station, ['id', 'col', 'row', 'exercise'])) errors.push('That circuit could not be saved.');
      if (station.exercise == null) errors.push('Name every station before saving.');
      else if (!exerciseKeysOk(station.exercise)) errors.push('Choose an exercise for every station.');
      var id = String(station.id || '');
      if (!STATION_ID.test(id) || seenIds[id]) errors.push('That circuit could not be saved.');
      var col = integer(station.col, 0, COLS - 1);
      var row = integer(station.row, 0, ROWS - 1);
      if (col == null || row == null) errors.push('Move that station onto the grid.');
      else if (positions[col + ',' + row]) errors.push('Two stations are on the same square.');
      else positions[col + ',' + row] = 1;
      var exercise = station.exercise == null ? null : normalizeExercise(station.exercise);
      if (station.exercise != null && !exercise) errors.push('Choose an exercise for every station.');
      if (STATION_ID.test(id)) seenIds[id] = 1;
      if (exercise && col != null && row != null && STATION_ID.test(id) && !stations.some(function (s) { return s.id === id; })) {
        stations.push({ id: id, col: col, row: row, exercise: exercise });
      }
    });
    if (Array.isArray(doc.stations) && doc.stations.length < 1) errors.push('Add a station.');
    if (Array.isArray(doc.stations) && doc.stations.length > STATION_MAX) errors.push('The grid is full.');
    var order = [];
    var unnamed = errors.indexOf('Name every station before saving.') >= 0;
    var orderStations = stations.length === (Array.isArray(doc.stations) ? doc.stations.length : -1) ? stations : (doc.stations || []);
    if (unnamed) {
      (Array.isArray(doc.order) ? doc.order : []).forEach(function (id) { order.push(String(id)); });
    } else if (!Array.isArray(doc.order) || !loopComplete(orderStations, doc.order)) {
      errors.push('Tap every station to close the loop.');
    } else {
      doc.order.forEach(function (id) { order.push(String(id)); });
    }
    var clockIn = doc.clock;
    var clock = null;
    if (!clockIn || typeof clockIn !== 'object' || Array.isArray(clockIn)) errors.push('Enter the work time.');
    else {
      if (!exactKeys(clockIn, ['workSec', 'moveSec', 'rounds'])) errors.push('That circuit could not be saved.');
      var workSec = integer(clockIn.workSec, 0, CLOCK_MAX);
      var moveSec = integer(clockIn.moveSec, 0, CLOCK_MAX);
      var rounds = integer(clockIn.rounds, 1, ROUNDS_MAX);
      if (workSec == null) errors.push('Enter the work time.');
      if (moveSec == null) errors.push('Enter the move time.');
      if (rounds == null) errors.push('Enter the rounds.');
      if (workSec != null && moveSec != null && rounds != null) clock = { workSec: workSec, moveSec: moveSec, rounds: rounds };
    }
    if (errors.length || !clock) return fail(errors);
    var value = { name: name, stations: stations, order: order, clock: clock, format: readFormat(doc.format) };
    if (doc.id) value.id = String(doc.id);
    if (bytesOf({ stations: stations, order: order, clock: clock }) > DATA_MAX) {
      return fail(['This circuit is too large.']);
    }
    return { ok: true, errors: [], value: value };
  }
  function cellAt(cells, col, row) {
    if (!cells) return null;
    if (col != null && row != null && cells[col + ',' + row]) return cells[col + ',' + row];
    var found = null;
    Object.keys(cells).forEach(function (key) {
      var cell = cells[key];
      if (!cell) return;
      if (row != null && cell.row !== row) return;
      if (col != null && cell.col !== col) return;
      found = cell;
    });
    return found;
  }
  function rowGapY(cells, row) {
    var upper = cellAt(cells, null, row);
    var lower = cellAt(cells, null, row + 1);
    if (upper && lower) return (upper.bottom + lower.top) / 2;
    if (upper) return upper.bottom + Math.max(4, (upper.bottom - upper.top) * 0.08);
    if (lower) return lower.top - Math.max(4, (lower.bottom - lower.top) * 0.08);
    return 0;
  }
  function colGapX(cells, col) {
    var left = cellAt(cells, col, null);
    var right = cellAt(cells, col + 1, null);
    if (left && right) return (left.right + right.left) / 2;
    if (left) return left.right + Math.max(4, (left.right - left.left) * 0.08);
    if (right) return right.left - Math.max(4, (right.right - right.left) * 0.08);
    return 0;
  }
  function clampNum(n, lo, hi) {
    if (hi < lo) return (lo + hi) / 2;
    return Math.max(lo, Math.min(hi, n));
  }
  function dedupePoints(points) {
    var out = [];
    (points || []).forEach(function (p) {
      var prev = out[out.length - 1];
      if (!prev || Math.abs(prev[0] - p[0]) > 0.4 || Math.abs(prev[1] - p[1]) > 0.4) out.push(p);
    });
    return out;
  }
  function pullTip(points) {
    var last = points.length - 1;
    if (last < 1) return points;
    var prev = points[last - 1];
    var tip = points[last];
    var dx = tip[0] - prev[0];
    var dy = tip[1] - prev[1];
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var back = Math.min(7, len * 0.45);
    points[last] = [tip[0] - dx / len * back, tip[1] - dy / len * back];
    return points;
  }
  var ARROW_SIDES = ['top', 'right', 'bottom', 'left'];
  var ARROW_OUTWARD = { top: 'up', bottom: 'down', left: 'left', right: 'right' };
  var ARROW_INWARD = { top: 'down', bottom: 'up', left: 'right', right: 'left' };
  function arrowRound(n) { return Math.round(n * 10) / 10; }
  function arrowUniq(nums) {
    nums.sort(function (a, b) { return a - b; });
    var out = [];
    nums.forEach(function (n) {
      if (!out.length || n - out[out.length - 1] > 0.45) out.push(n);
    });
    return out;
  }
  function arrowSnap(v, axis) {
    var best = axis[0];
    var dist = Math.abs(v - best);
    for (var i = 1; i < axis.length; i++) {
      var d = Math.abs(v - axis[i]);
      if (d < dist) { dist = d; best = axis[i]; }
    }
    return best;
  }
  function arrowPort(box, side) {
    if (!box) return [0, 0];
    if (side === 'left') return [box.left, box.cy];
    if (side === 'right') return [box.right, box.cy];
    if (side === 'top') return [box.cx, box.top];
    return [box.cx, box.bottom];
  }
  function arrowInside(x, y, box) {
    return !!(box && x > box.left + 0.8 && x < box.right - 0.8 && y > box.top + 0.8 && y < box.bottom - 0.8);
  }
  function arrowHits(x1, y1, x2, y2, blocks) {
    var i, box, L, R, T, B, a, b;
    for (i = 0; i < blocks.length; i++) {
      box = blocks[i];
      if (!box) continue;
      L = box.left + 0.8;
      R = box.right - 0.8;
      T = box.top + 0.8;
      B = box.bottom - 0.8;
      if (R <= L || B <= T) continue;
      if (Math.abs(y1 - y2) <= 0.45) {
        var y = (y1 + y2) / 2;
        if (y <= T || y >= B) continue;
        a = Math.min(x1, x2);
        b = Math.max(x1, x2);
        if (b > L && a < R) return true;
      } else if (Math.abs(x1 - x2) <= 0.45) {
        var x = (x1 + x2) / 2;
        if (x <= L || x >= R) continue;
        a = Math.min(y1, y2);
        b = Math.max(y1, y2);
        if (b > T && a < B) return true;
      } else return true;
    }
    return false;
  }
  function arrowInCell(x, y, cells) {
    var keys = Object.keys(cells || {});
    for (var i = 0; i < keys.length; i++) {
      var cell = cells[keys[i]];
      if (cell && x > cell.left + 0.5 && x < cell.right - 0.5 && y > cell.top + 0.5 && y < cell.bottom - 0.5) return true;
    }
    return false;
  }
  function arrowOverlap(x1, y1, x2, y2, busy) {
    var extra = 0;
    (busy || []).forEach(function (seg) {
      var horiz = Math.abs(y1 - y2) < 0.8 && Math.abs(seg.y1 - seg.y2) < 0.8;
      var vert = Math.abs(x1 - x2) < 0.8 && Math.abs(seg.x1 - seg.x2) < 0.8;
      var overlap = 0;
      if (horiz && Math.abs(y1 - seg.y1) < 7) {
        overlap = Math.min(Math.max(x1, x2), Math.max(seg.x1, seg.x2)) - Math.max(Math.min(x1, x2), Math.min(seg.x1, seg.x2));
      } else if (vert && Math.abs(x1 - seg.x1) < 7) {
        overlap = Math.min(Math.max(y1, y2), Math.max(seg.y1, seg.y2)) - Math.max(Math.min(y1, y2), Math.min(seg.y1, seg.y2));
      }
      if (overlap > 10) extra += 36 + overlap * 0.15;
    });
    return extra;
  }
  function arrowSimplify(points) {
    var out = [];
    (points || []).forEach(function (p) {
      var n = out.length;
      if (n >= 2) {
        var a = out[n - 2];
        var b = out[n - 1];
        var abx = b[0] - a[0];
        var aby = b[1] - a[1];
        var bpx = p[0] - b[0];
        var bpy = p[1] - b[1];
        var sameVert = Math.abs(abx) < 0.6 && Math.abs(bpx) < 0.6;
        var sameHoriz = Math.abs(aby) < 0.6 && Math.abs(bpy) < 0.6;
        if ((sameVert || sameHoriz) && abx * bpx + aby * bpy >= -0.1) {
          out[n - 1] = p;
          return;
        }
      }
      out.push(p);
    });
    return dedupePoints(out);
  }
  function arrowSegments(points) {
    var segs = [];
    for (var i = 1; i < (points || []).length; i++) {
      segs.push({ x1: points[i - 1][0], y1: points[i - 1][1], x2: points[i][0], y2: points[i][1] });
    }
    return segs;
  }
  // Orthogonal path from one card side to another. Empty cells are open canvas.
  // Occupied station cards are the only rectangles the line may not enter.
  function arrowMesh(a, b, exitSide, enterSide, blocks, cells, busy) {
    if (!a || !b || !exitSide || !enterSide) return null;
    var rawStart = arrowPort(a, exitSide);
    var rawEnd = arrowPort(b, enterSide);
    var outward = ARROW_OUTWARD[exitSide];
    var inward = ARROW_INWARD[enterSide];
    var xs = [];
    var ys = [];
    function take(box) {
      if (!box) return;
      xs.push(box.left, box.cx, box.right);
      ys.push(box.top, box.cy, box.bottom);
    }
    (blocks || []).forEach(take);
    Object.keys(cells || {}).forEach(function (key) { take(cells[key]); });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    xs.forEach(function (n) { if (n < minX) minX = n; if (n > maxX) maxX = n; });
    ys.forEach(function (n) { if (n < minY) minY = n; if (n > maxY) maxY = n; });
    if (!isFinite(minX)) { minX = Math.min(a.left, b.left); maxX = Math.max(a.right, b.right); minY = Math.min(a.top, b.top); maxY = Math.max(a.bottom, b.bottom); }
    var pad = 18;
    xs.push(minX - pad, maxX + pad, rawStart[0], rawEnd[0]);
    ys.push(minY - pad, maxY + pad, rawStart[1], rawEnd[1]);
    var colCount = 0;
    var rowCount = 0;
    Object.keys(cells || {}).forEach(function (key) {
      var cell = cells[key];
      if (!cell) return;
      if (cell.col + 1 > colCount) colCount = cell.col + 1;
      if (cell.row + 1 > rowCount) rowCount = cell.row + 1;
    });
    for (var col = 0; col < colCount; col++) xs.push(colGapX(cells, col));
    for (var row = 0; row < rowCount; row++) ys.push(rowGapY(cells, row));
    xs = arrowUniq(xs.map(arrowRound).filter(function (n) { return isFinite(n); }));
    ys = arrowUniq(ys.map(arrowRound).filter(function (n) { return isFinite(n); }));
    if (xs.length < 2 || ys.length < 2) return null;
    var sx = arrowSnap(arrowRound(rawStart[0]), xs);
    var sy = arrowSnap(arrowRound(rawStart[1]), ys);
    var ex = arrowSnap(arrowRound(rawEnd[0]), xs);
    var ey = arrowSnap(arrowRound(rawEnd[1]), ys);
    function at(axis, v) {
      for (var i = 0; i < axis.length; i++) if (Math.abs(axis[i] - v) < 0.2) return i;
      return -1;
    }
    var sxAt = at(xs, sx);
    var syAt = at(ys, sy);
    if (sxAt < 0 || syAt < 0) return null;
    function blockedNode(x, y) {
      if (Math.abs(x - ex) < 0.2 && Math.abs(y - ey) < 0.2) return false;
      if (Math.abs(x - sx) < 0.2 && Math.abs(y - sy) < 0.2) return false;
      for (var i = 0; i < blocks.length; i++) if (arrowInside(x, y, blocks[i])) return true;
      return false;
    }
    function stateKey(x, y, dir, moved) {
      return x + ',' + y + ',' + dir + ',' + (moved ? 1 : 0);
    }
    var best = {};
    var parent = {};
    var state = {};
    var heap = [];
    function push(item) {
      heap.push(item);
      var i = heap.length - 1;
      while (i > 0) {
        var p = (i - 1) >> 1;
        if (heap[p].cost <= heap[i].cost) break;
        var tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    }
    function pop() {
      var top = heap[0];
      var last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        var i = 0;
        while (true) {
          var l = i * 2 + 1;
          var r = l + 1;
          var s = i;
          if (l < heap.length && heap[l].cost < heap[s].cost) s = l;
          if (r < heap.length && heap[r].cost < heap[s].cost) s = r;
          if (s === i) break;
          var tmp = heap[s];
          heap[s] = heap[i];
          heap[i] = tmp;
          i = s;
        }
      }
      return top;
    }
    var startKey = stateKey(sx, sy, outward, 0);
    best[startKey] = 0;
    parent[startKey] = '';
    state[startKey] = { x: sx, y: sy };
    push({ cost: 0, x: sx, y: sy, ix: sxAt, iy: syAt, dir: outward, moved: 0, key: startKey });
    var settled = {};
    var settledCount = 0;
    // Every grid point has at most four settled directions plus the unmoved
    // start, so this bound covers the whole state space and never stops early.
    var stateLimit = xs.length * ys.length * 4 + 16;
    var foundKey = '';
    while (heap.length) {
      var cur = pop();
      if (!cur || settled[cur.key]) continue;
      if (best[cur.key] != null && cur.cost > best[cur.key] + 0.01) continue;
      if (++settledCount > stateLimit) break;
      settled[cur.key] = 1;
      if (cur.moved && Math.abs(cur.x - ex) < 0.2 && Math.abs(cur.y - ey) < 0.2 && cur.dir === inward) {
        foundKey = cur.key;
        break;
      }
      var ix = cur.ix;
      var iy = cur.iy;
      if (ix == null || iy == null || ix < 0 || iy < 0) continue;
      var steps = [];
      if (ix > 0) steps.push(['left', xs[ix - 1], cur.y, ix - 1, iy]);
      if (ix + 1 < xs.length) steps.push(['right', xs[ix + 1], cur.y, ix + 1, iy]);
      if (iy > 0) steps.push(['up', cur.x, ys[iy - 1], ix, iy - 1]);
      if (iy + 1 < ys.length) steps.push(['down', cur.x, ys[iy + 1], ix, iy + 1]);
      for (var s = 0; s < steps.length; s++) {
        var dir = steps[s][0];
        var nx = steps[s][1];
        var ny = steps[s][2];
        if (!cur.moved && dir !== outward) continue;
        if (blockedNode(nx, ny)) continue;
        if (arrowHits(cur.x, cur.y, nx, ny, blocks)) continue;
        var len = Math.abs(nx - cur.x) + Math.abs(ny - cur.y);
        if (len < 0.4) continue;
        var stepCost = len;
        if (cur.moved && dir !== cur.dir) stepCost += 64;
        var midX = (cur.x + nx) / 2;
        var midY = (cur.y + ny) / 2;
        if (!arrowInCell(midX, midY, cells)) stepCost += 4;
        stepCost += arrowOverlap(cur.x, cur.y, nx, ny, busy);
        var moved = 1;
        var nk = stateKey(nx, ny, dir, moved);
        var nextCost = cur.cost + stepCost;
        if (best[nk] != null && nextCost >= best[nk] - 0.01) continue;
        best[nk] = nextCost;
        parent[nk] = cur.key;
        state[nk] = { x: nx, y: ny };
        push({ cost: nextCost, x: nx, y: ny, ix: steps[s][3], iy: steps[s][4], dir: dir, moved: moved, key: nk });
      }
    }
    if (!foundKey) return null;
    var pts = [];
    var walk = foundKey;
    var seen = {};
    while (walk && !seen[walk]) {
      seen[walk] = 1;
      var node = state[walk];
      if (!node) break;
      pts.push([node.x, node.y]);
      walk = parent[walk];
    }
    pts.reverse();
    pts = pullTip(arrowSimplify(pts));
    if (!pts || pts.length < 2) return null;
    return { points: pts, cost: best[foundKey] };
  }
  function arrowSideRank(a, b, side, role) {
    var dx = b.cx - a.cx;
    var dy = b.cy - a.cy;
    var across = Math.abs(dx) >= Math.abs(dy);
    var exitFirst = across ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top');
    var exitSecond = across ? (dy >= 0 ? 'bottom' : 'top') : (dx >= 0 ? 'right' : 'left');
    var enterFirst = across ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom');
    var enterSecond = across ? (dy >= 0 ? 'top' : 'bottom') : (dx >= 0 ? 'left' : 'right');
    var first = role === 'exit' ? exitFirst : enterFirst;
    var second = role === 'exit' ? exitSecond : enterSecond;
    if (side === first) return 0;
    if (side === second) return 1;
    return 2;
  }
  function arrowFixedKind(a, b, cells, close) {
    if (!a || !b) return '';
    if (a.row === b.row && Math.abs(a.col - b.col) === 1) return 'adjacent';
    if (a.col === b.col && Math.abs(a.row - b.row) === 1) return 'adjacent';
    if (close && a.col === b.col) return 'column';
    if (close && b.row < a.row && cellAt(cells, b.col, b.row + 1)) return 'wrap';
    return 'open';
  }
  // One arrow. Adjacent cards keep the gap line. A closing arrow on a shared
  // column, or a wrap that would land in a gap already used under station 1,
  // keeps its outside route. Any other pair is drawn by arrowRoutes, which
  // may cross empty cells and will not leave a side another arrow enters.
  function arrowPoints(a, b, cells, close, opt) {
    if (!a || !b) return [];
    var shift = close ? 5 : -5;
    if (a.row === b.row && Math.abs(a.col - b.col) === 1) {
      var y = clampNum((a.cy + b.cy) / 2 + shift, Math.max(a.top, b.top) + 6, Math.min(a.bottom, b.bottom) - 6);
      if (a.col < b.col) return [[a.right, y], [b.left, y]];
      return [[a.left, y], [b.right, y]];
    }
    if (a.col === b.col && Math.abs(a.row - b.row) === 1) {
      var x = clampNum((a.cx + b.cx) / 2 + shift, Math.max(a.left, b.left) + 6, Math.min(a.right, b.right) - 6);
      if (a.row < b.row) return [[x, a.bottom], [x, b.top]];
      return [[x, a.top], [x, b.bottom]];
    }
    // The return trip on a shared column runs along the outside edge of the
    // board, not up the gutter between columns, and meets station 1 on its
    // side rather than at a corner.
    if (close && a.col === b.col) {
      var onLeft = !cellAt(cells, a.col - 1, a.row);
      var out = Math.max(8, (a.right - a.left) * 0.12);
      var laneX = onLeft ? a.left - out : a.right + out;
      var yA = a.cy;
      var yB = b.cy;
      var edgeA = onLeft ? a.left : a.right;
      var edgeB = onLeft ? b.left : b.right;
      return pullTip(dedupePoints([
        [edgeA, yA],
        [laneX, yA],
        [laneX, yB],
        [edgeB, yB]
      ]));
    }
    // A 4-across wrap parks its arrowhead in the gap under the first station.
    // The closing arrow must not arrive through that same gap.
    if (close && b.row < a.row && cellAt(cells, b.col, b.row + 1)) {
      var outside = b.left - Math.max(10, (b.right - b.left) * 0.12);
      var drop = a.bottom + Math.max(8, (a.bottom - a.top) * 0.1);
      var mid = clampNum(b.cy, b.top + 8, b.bottom - 8);
      var leave = clampNum(a.cx, a.left + 8, a.right - 8);
      return pullTip(dedupePoints([
        [leave, a.bottom],
        [leave, drop],
        [outside, drop],
        [outside, mid],
        [b.left, mid]
      ]));
    }
    if (opt && opt.exitSide && opt.entrySide) {
      var mesh = arrowMesh(a, b, opt.exitSide, opt.entrySide, opt.blocks || [], cells, opt.busy);
      if (mesh) return mesh.points;
    }
    var up = b.row < a.row;
    var exitY = up ? a.top : a.bottom;
    var enterY = a.row < b.row ? b.top : b.bottom;
    var gyA = up ? rowGapY(cells, a.row - 1) : rowGapY(cells, a.row);
    var gyB = a.row < b.row ? rowGapY(cells, b.row - 1) : (a.row > b.row ? rowGapY(cells, b.row) : gyA);
    var lane = close ? 3 : -3;
    gyA += lane;
    gyB += lane;
    var exitX = clampNum(a.cx + shift, a.left + 8, a.right - 8);
    var enterX = clampNum(b.cx - shift, b.left + 8, b.right - 8);
    var vx = a.col === b.col ? colGapX(cells, a.col) : colGapX(cells, Math.min(a.col, b.col));
    if (!vx) vx = a.left - 8;
    return pullTip(dedupePoints([
      [exitX, exitY],
      [exitX, gyA],
      [vx, gyA],
      [vx, gyB],
      [enterX, gyB],
      [enterX, enterY]
    ]));
  }
  // Last resort when arrowMesh finds no route for any allowed side pair.
  // Searches the same orthogonal grid as arrowMesh, but a segment is refused
  // only when it crosses a station card: sharing a lane with another arrow
  // (busy) is allowed here. The route leaves arrowPort(a, exitSide) outward and
  // arrives at arrowPort(b, enterSide) inward, so it never crosses a station
  // and keeps the sides arrowRoutes picked. Returns null if no such route.
  function arrowPerimeterFallback(a, b, exitSide, enterSide, blocks, cells, relax) {
    if (!a || !b || !exitSide || !enterSide) return null;
    blocks = blocks || [];
    var rawStart = arrowPort(a, exitSide);
    var rawEnd = arrowPort(b, enterSide);
    var outward = ARROW_OUTWARD[exitSide];
    var inward = ARROW_INWARD[enterSide];
    var xs = [];
    var ys = [];
    function take(box) {
      if (!box) return;
      xs.push(box.left, box.cx, box.right);
      ys.push(box.top, box.cy, box.bottom);
    }
    blocks.forEach(take);
    Object.keys(cells || {}).forEach(function (key) { take(cells[key]); });
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    xs.forEach(function (n) { if (n < minX) minX = n; if (n > maxX) maxX = n; });
    ys.forEach(function (n) { if (n < minY) minY = n; if (n > maxY) maxY = n; });
    if (!isFinite(minX)) { minX = Math.min(a.left, b.left); maxX = Math.max(a.right, b.right); minY = Math.min(a.top, b.top); maxY = Math.max(a.bottom, b.bottom); }
    var pad = 18;
    xs.push(minX - pad, maxX + pad, rawStart[0], rawEnd[0]);
    ys.push(minY - pad, maxY + pad, rawStart[1], rawEnd[1]);
    var colCount = 0;
    var rowCount = 0;
    Object.keys(cells || {}).forEach(function (key) {
      var cell = cells[key];
      if (!cell) return;
      if (cell.col + 1 > colCount) colCount = cell.col + 1;
      if (cell.row + 1 > rowCount) rowCount = cell.row + 1;
    });
    for (var col = 0; col < colCount; col++) xs.push(colGapX(cells, col));
    for (var row = 0; row < rowCount; row++) ys.push(rowGapY(cells, row));
    xs = arrowUniq(xs.map(arrowRound).filter(function (n) { return isFinite(n); }));
    ys = arrowUniq(ys.map(arrowRound).filter(function (n) { return isFinite(n); }));
    if (xs.length < 2 || ys.length < 2) return null;
    var sx = arrowSnap(arrowRound(rawStart[0]), xs);
    var sy = arrowSnap(arrowRound(rawStart[1]), ys);
    var ex = arrowSnap(arrowRound(rawEnd[0]), xs);
    var ey = arrowSnap(arrowRound(rawEnd[1]), ys);
    function at(axis, v) {
      for (var i = 0; i < axis.length; i++) if (Math.abs(axis[i] - v) < 0.2) return i;
      return -1;
    }
    var sxAt = at(xs, sx);
    var syAt = at(ys, sy);
    if (sxAt < 0 || syAt < 0) return null;
    function blockedNode(x, y) {
      if (Math.abs(x - ex) < 0.2 && Math.abs(y - ey) < 0.2) return false;
      if (Math.abs(x - sx) < 0.2 && Math.abs(y - sy) < 0.2) return false;
      for (var i = 0; i < blocks.length; i++) if (arrowInside(x, y, blocks[i])) return true;
      return false;
    }
    function stateKey(ix, iy, dir, moved) {
      return ix + ',' + iy + ',' + dir + ',' + (moved ? 1 : 0);
    }
    var best = {};
    var parent = {};
    var node = {};
    var open = [{ cost: 0, ix: sxAt, iy: syAt, dir: outward, moved: 0, key: stateKey(sxAt, syAt, outward, 0) }];
    best[open[0].key] = 0;
    parent[open[0].key] = '';
    node[open[0].key] = { x: sx, y: sy };
    var settled = {};
    var foundKey = '';
    while (open.length) {
      var bi = 0;
      for (var q = 1; q < open.length; q++) if (open[q].cost < open[bi].cost) bi = q;
      var cur = open.splice(bi, 1)[0];
      if (settled[cur.key]) continue;
      settled[cur.key] = 1;
      var cx = xs[cur.ix];
      var cy = ys[cur.iy];
      if (cur.moved && Math.abs(cx - ex) < 0.2 && Math.abs(cy - ey) < 0.2 && (relax || cur.dir === inward)) {
        foundKey = cur.key;
        break;
      }
      var steps = [];
      if (cur.ix > 0) steps.push(['left', cur.ix - 1, cur.iy]);
      if (cur.ix + 1 < xs.length) steps.push(['right', cur.ix + 1, cur.iy]);
      if (cur.iy > 0) steps.push(['up', cur.ix, cur.iy - 1]);
      if (cur.iy + 1 < ys.length) steps.push(['down', cur.ix, cur.iy + 1]);
      for (var s = 0; s < steps.length; s++) {
        var dir = steps[s][0];
        var nix = steps[s][1];
        var niy = steps[s][2];
        var nx = xs[nix];
        var ny = ys[niy];
        if (!cur.moved && dir !== outward) continue;
        if (blockedNode(nx, ny)) continue;
        if (arrowHits(cx, cy, nx, ny, blocks)) continue;
        var len = Math.abs(nx - cx) + Math.abs(ny - cy);
        if (len < 0.4) continue;
        var stepCost = len;
        if (cur.moved && dir !== cur.dir) stepCost += 64;
        var nk = stateKey(nix, niy, dir, 1);
        var nextCost = cur.cost + stepCost;
        if (best[nk] != null && nextCost >= best[nk] - 0.01) continue;
        best[nk] = nextCost;
        parent[nk] = cur.key;
        node[nk] = { x: nx, y: ny };
        open.push({ cost: nextCost, ix: nix, iy: niy, dir: dir, moved: 1, key: nk });
      }
    }
    // Nothing arrives inward: take any clear route into the entry port rather
    // than fall back to a line that could cross a station.
    if (!foundKey && !relax) return arrowPerimeterFallback(a, b, exitSide, enterSide, blocks, cells, true);
    if (!foundKey) return null;
    var pts = [];
    var walk = foundKey;
    var seen = {};
    while (walk && !seen[walk]) {
      seen[walk] = 1;
      if (!node[walk]) break;
      pts.push([node[walk].x, node[walk].y]);
      walk = parent[walk];
    }
    pts.reverse();
    pts = pullTip(arrowSimplify(pts));
    if (!pts || pts.length < 2) return null;
    return pts;
  }
  // Every arrow in the loop.
  // Adjacent gap lines stay put. Open arrows may
  // cross empty cells, leave on a free side, and arrive on a free side.
  function arrowRoutes(edges, tiles, cells) {
    var blocks = [];
    Object.keys(tiles || {}).forEach(function (id) {
      if (tiles[id]) blocks.push(tiles[id]);
    });
    var exitOf = {};
    var entryOf = {};
    (edges || []).forEach(function (edge) {
      var a = tiles[edge.from];
      var b = tiles[edge.to];
      var kind = arrowFixedKind(a, b, cells, edge.close);
      if (kind === 'adjacent') {
        if (a.row === b.row) {
          exitOf[edge.from] = a.col < b.col ? 'right' : 'left';
          entryOf[edge.to] = a.col < b.col ? 'left' : 'right';
        } else {
          exitOf[edge.from] = a.row < b.row ? 'bottom' : 'top';
          entryOf[edge.to] = a.row < b.row ? 'top' : 'bottom';
        }
      } else if (kind === 'column') {
        var onLeft = !cellAt(cells, a.col - 1, a.row);
        var side = onLeft ? 'left' : 'right';
        exitOf[edge.from] = side;
        entryOf[edge.to] = side;
      } else if (kind === 'wrap') {
        exitOf[edge.from] = 'bottom';
        entryOf[edge.to] = 'left';
      }
    });
    var busy = [];
    var open = [];
    var routed = (edges || []).map(function (edge) {
      var a = tiles[edge.from];
      var b = tiles[edge.to];
      var kind = arrowFixedKind(a, b, cells, edge.close);
      if (kind === 'open') {
        open.push(edge);
        return { from: edge.from, to: edge.to, close: !!edge.close, points: [] };
      }
      var points = arrowPoints(a, b, cells, edge.close);
      arrowSegments(points).forEach(function (seg) { busy.push(seg); });
      return { from: edge.from, to: edge.to, close: !!edge.close, points: points };
    });
    open.forEach(function (edge) {
      var a = tiles[edge.from];
      var b = tiles[edge.to];
      var best = null;
      var bestExit = '';
      var bestEnter = '';
      ARROW_SIDES.forEach(function (exitSide) {
        if (entryOf[edge.from] === exitSide) return;
        if (exitOf[edge.from] && exitOf[edge.from] !== exitSide) return;
        ARROW_SIDES.forEach(function (enterSide) {
          if (exitOf[edge.to] === enterSide) return;
          if (entryOf[edge.to] && entryOf[edge.to] !== enterSide) return;
          var mesh = arrowMesh(a, b, exitSide, enterSide, blocks, cells, busy);
          if (!mesh) return;
          var cost = mesh.cost + arrowSideRank(a, b, exitSide, 'exit') * 0.2 + arrowSideRank(a, b, enterSide, 'enter') * 0.05;
          if (!best || cost < best.cost) {
            best = { cost: cost, points: mesh.points };
            bestExit = exitSide;
            bestEnter = enterSide;
          }
        });
      });
      var points;
      if (best) {
        points = best.points;
        exitOf[edge.from] = bestExit;
        entryOf[edge.to] = bestEnter;
      } else {
        // Keep the reserved-side rule: use the first allowed side pair, ranked
        // like the mesh search, and record it so later arrows respect it.
        var pairs = [];
        ARROW_SIDES.forEach(function (exitSide) {
          if (entryOf[edge.from] === exitSide) return;
          if (exitOf[edge.from] && exitOf[edge.from] !== exitSide) return;
          ARROW_SIDES.forEach(function (enterSide) {
            if (exitOf[edge.to] === enterSide) return;
            if (entryOf[edge.to] && entryOf[edge.to] !== enterSide) return;
            pairs.push({ exit: exitSide, enter: enterSide, rank: arrowSideRank(a, b, exitSide, 'exit') * 4 + arrowSideRank(a, b, enterSide, 'enter') });
          });
        });
        pairs.sort(function (p, q) { return p.rank - q.rank; });
        if (pairs.length) {
          // Try each allowed side pair, best ranked first, and keep the first
          // fallback route that exists. Every candidate avoids station cards.
          points = [];
          for (var pi = 0; pi < pairs.length; pi++) {
            var fb = arrowPerimeterFallback(a, b, pairs[pi].exit, pairs[pi].enter, blocks, cells);
            if (fb && fb.length >= 2) {
              points = fb;
              exitOf[edge.from] = pairs[pi].exit;
              entryOf[edge.to] = pairs[pi].enter;
              break;
            }
          }
          if (!points.length) {
            // No clear route exists for any allowed pair: still draw an arrow
            // rather than drop it, as before.
            points = arrowPoints(a, b, cells, edge.close);
            exitOf[edge.from] = pairs[0].exit;
            entryOf[edge.to] = pairs[0].enter;
          }
        } else {
          points = arrowPoints(a, b, cells, edge.close);
        }
      }
      arrowSegments(points).forEach(function (seg) { busy.push(seg); });
      for (var i = 0; i < routed.length; i++) {
        if (routed[i].from === edge.from && routed[i].to === edge.to && routed[i].close === !!edge.close) {
          routed[i].points = points;
          break;
        }
      }
    });
    return routed;
  }
  function toPayload(doc) {
    var checked = guard(doc);
    if (!checked.ok) return checked;
    var data = {
      stations: checked.value.stations,
      order: checked.value.order,
      clock: checked.value.clock
    };
    if (checked.value.format === 'list') data.format = 'list';
    return {
      ok: true,
      id: checked.value.id || '',
      name: checked.value.name,
      data: data
    };
  }
  function fromRow(row) {
    if (!row || typeof row !== 'object') return fail(['That circuit could not be opened.']);
    var data = row.data || {};
    return guard({
      id: row.id,
      name: row.name,
      stations: data.stations,
      order: data.order,
      clock: data.clock,
      format: data.format
    });
  }

  // ---------- live session: placement, rotation, time ----------
  var AVATAR_COLORS = ['#2563eb', '#0891b2', '#d97706', '#0d9488', '#db2777', '#ca8a04', '#64748b', '#059669'];
  var STAND_MS = 5000;

  function personKey(client) {
    if (!client) return '';
    if (client.source === 'linked') return 'l:' + String(client.id || '');
    return 'm:' + clean(client.name).toLowerCase();
  }
  function initials(value) {
    var text = publicName(value);
    var parts = text.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    return (parts[0] || text || 'C').charAt(0).toUpperCase();
  }
  function firstName(value) {
    var text = publicName(value);
    var parts = text.split(/\s+/).filter(Boolean);
    return parts[0] || text;
  }
  function avatarColor(value) {
    var text = publicName(value);
    var n = 0;
    for (var i = 0; i < text.length; i++) n = (n * 33 + text.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[n % AVATAR_COLORS.length];
  }
  // Round r (1-based) stands on loop[(start + r - 1) mod N].
  function stationAt(order, startIndex, round) {
    var n = (order || []).length;
    if (!n) return -1;
    var start = Math.floor(Number(startIndex) || 0);
    var r = Math.floor(Number(round) || 1);
    if (r < 1) r = 1;
    return ((start + r - 1) % n + n) % n;
  }
  function assignmentReady(clients, assigned) {
    var list = clients || [];
    if (!list.length) return false;
    for (var i = 0; i < list.length; i++) {
      var spot = assigned && assigned[personKey(list[i])];
      if (!spot) return false;
      if (spot.bench) continue;
      if (!spot.stationId) return false;
    }
    return true;
  }
  function phaseInfo(elapsedMs, clock) {
    var t = Math.max(0, Number(elapsedMs) || 0);
    var stand = STAND_MS;
    var work = Math.max(0, Number(clock && clock.workSec) || 0) * 1000;
    var move = Math.max(0, Number(clock && clock.moveSec) || 0) * 1000;
    var n = Math.max(0, Math.floor(Number(clock && clock.rounds) || 0));
    function pack(name, round, start, end) {
      return { name: name, round: round, phaseStart: start, phaseEnd: end, dur: Math.max(0, end - start) };
    }
    if (n < 1) return pack('done', 0, t, t);
    if (t < stand) return pack('standoff', 1, 0, stand);
    var u = t - stand;
    var total = move > 0 ? (n - 1) * (work + move) + work : n * work;
    if (u >= total) return pack('done', n, stand + total, stand + total);
    if (!(move > 0)) {
      var step = work > 0 ? work : total;
      var r0 = step > 0 ? Math.floor(u / step) + 1 : 1;
      var start0 = stand + (r0 - 1) * step;
      return pack('work', r0, start0, start0 + step);
    }
    var pre = (n - 1) * (work + move);
    if (u >= pre) return pack('work', n, stand + pre, stand + pre + work);
    var cycle = work + move;
    var r = Math.floor(u / cycle) + 1;
    var into = u - (r - 1) * cycle;
    var base = stand + (r - 1) * cycle;
    if (into < work) return pack('work', r, base, base + work);
    return pack('move', r, base + work, base + cycle);
  }
  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }
  function personBy(state, key) {
    var people = state.people || [];
    for (var i = 0; i < people.length; i++) if (people[i].key === key) return people[i];
    return null;
  }
  function stationIdFor(state, person, round) {
    var idx = stationAt(state.order, person.startIndex, round);
    return idx < 0 ? '' : state.order[idx];
  }
  function closeSlice(person, atMs) {
    if (!person || !person.slice) return;
    var add = Math.max(0, atMs - person.slice.from);
    var id = person.slice.stationId;
    if (id && add > 0) {
      person.ms[id] = (person.ms[id] || 0) + add;
      if (!person.rounds) person.rounds = [];
      person.rounds.push({ stationId: id, workMs: add });
    }
    person.slice = null;
  }
  function openSlice(person, stationId, atMs) {
    if (!person || person.benched || person.slice || !stationId) return;
    person.slice = { stationId: stationId, from: atMs };
  }
  function ensureWork(state, info, atMs) {
    (state.people || []).forEach(function (p) {
      if (p.benched || p.slice) return;
      openSlice(p, stationIdFor(state, p, info.round), Math.max(atMs, info.phaseStart));
    });
  }
  function advanceSession(state, elapsedMs) {
    var next = cloneState(state);
    var target = Math.max(next.elapsedMs || 0, Number(elapsedMs) || 0);
    var guard = 0;
    while (guard++ < 1000 && !next.done && next.elapsedMs < target) {
      var info = phaseInfo(next.elapsedMs, next.clock);
      if (info.name === 'done') break;
      if (info.dur <= 0) {
        next.elapsedMs = Math.max(info.phaseEnd, next.elapsedMs + 1);
        continue;
      }
      if (target < info.phaseEnd) {
        if (info.name === 'work') ensureWork(next, info, next.elapsedMs);
        next.elapsedMs = target;
        break;
      }
      if (info.name === 'work') {
        ensureWork(next, info, next.elapsedMs);
        next.people.forEach(function (p) { closeSlice(p, info.phaseEnd); });
      }
      next.elapsedMs = info.phaseEnd;
    }
    var nowInfo = phaseInfo(next.elapsedMs, next.clock);
    next.phase = nowInfo.name;
    next.round = nowInfo.round || next.round;
    if (nowInfo.name === 'done') {
      next.people.forEach(function (p) { closeSlice(p, next.elapsedMs); });
      next.done = true;
      next.running = false;
    } else if (nowInfo.name === 'work') ensureWork(next, nowInfo, next.elapsedMs);
    else next.people.forEach(function (p) { closeSlice(p, next.elapsedMs); });
    return next;
  }
  function beginRun(doc, assigned) {
    var order = (doc.order || []).slice();
    var people = (doc.clients || []).map(function (c) {
      var key = personKey(c);
      var spot = (assigned && assigned[key]) || {};
      var startIndex = 0;
      if (spot.stationId) {
        var at = order.indexOf(spot.stationId);
        if (at >= 0) startIndex = at;
      }
      var person = {
        key: key,
        source: c.source,
        id: c.source === 'linked' ? c.id : null,
        name: publicName(c.name),
        startIndex: startIndex,
        benched: !!spot.bench,
        ms: {},
        rounds: [],
        slice: null
      };
      if (c.source === 'linked') {
        var path = avatarPathOf(c);
        if (path) person.avatarPath = path;
      }
      return person;
    });
    return {
      phase: 'standoff',
      round: 1,
      elapsedMs: 0,
      running: true,
      done: false,
      people: people,
      clock: {
        workSec: doc.clock.workSec,
        moveSec: doc.clock.moveSec,
        rounds: doc.clock.rounds
      },
      order: order
    };
  }
  function benchPerson(state, key, elapsedMs) {
    var next = advanceSession(state, elapsedMs);
    var person = personBy(next, key);
    if (!person || person.benched) return next;
    closeSlice(person, next.elapsedMs);
    person.benched = true;
    return next;
  }
  function rejoinPerson(state, key, elapsedMs) {
    var next = advanceSession(state, elapsedMs);
    var person = personBy(next, key);
    if (!person || !person.benched) return next;
    person.benched = false;
    var info = phaseInfo(next.elapsedMs, next.clock);
    if (info.name === 'work') openSlice(person, stationIdFor(next, person, info.round), next.elapsedMs);
    return next;
  }
  function jumpSession(state, elapsedMs) {
    var next = cloneState(state);
    next.people.forEach(function (p) { closeSlice(p, next.elapsedMs); });
    next.elapsedMs = Math.max(next.elapsedMs, Number(elapsedMs) || 0);
    var info = phaseInfo(next.elapsedMs, next.clock);
    next.phase = info.name;
    next.round = info.round || next.round;
    if (info.name === 'done') {
      next.done = true;
      next.running = false;
    } else if (info.name === 'work') ensureWork(next, info, next.elapsedMs);
    return next;
  }
  function skipPhase(state, elapsedMs) {
    var at = advanceSession(state, elapsedMs);
    var info = phaseInfo(at.elapsedMs, at.clock);
    if (info.name === 'done' || info.dur <= 0) return at;
    return jumpSession(at, info.phaseEnd);
  }
  function finishSession(state, elapsedMs) {
    var next = advanceSession(state, elapsedMs);
    next.people.forEach(function (p) { closeSlice(p, next.elapsedMs); });
    next.done = true;
    next.phase = 'done';
    next.running = false;
    return next;
  }
  function spotStation(state, person) {
    var round = state && state.phase === 'standoff' ? 1 : (state.round || 1);
    return stationIdFor(state, person, round);
  }
  function sessionSummary(state, stations) {
    var names = {};
    (stations || []).forEach(function (s) {
      if (s && s.id) names[s.id] = (s.exercise && s.exercise.name) || 'Station';
    });
    var orderIndex = {};
    (state.order || []).forEach(function (id, i) { orderIndex[id] = i; });
    return {
      people: (state.people || []).map(function (p) {
        var rows = [];
        var totalMs = 0;
        Object.keys(p.ms || {}).forEach(function (id) {
          var ms = p.ms[id] || 0;
          if (p.slice && p.slice.stationId === id) ms += 0;
          totalMs += ms;
          var seconds = Math.round(ms / 1000);
          if (seconds <= 0) return;
          rows.push({ stationId: id, name: names[id] || 'Station', seconds: seconds });
        });
        rows.sort(function (a, b) { return (orderIndex[a.stationId] || 0) - (orderIndex[b.stationId] || 0); });
        var total = 0;
        rows.forEach(function (row) { total += row.seconds; });
        var rounds = (p.rounds || []).map(function (round) {
          return { stationId: round.stationId, workSec: Math.max(1, Math.round((round.workMs || 0) / 1000)) };
        });
        var row = { key: p.key, source: p.source, id: p.id || null, name: p.name, stations: rows, total: total, rounds: rounds };
        if (p.source === 'linked') {
          var path = avatarPathOf(p);
          if (path) row.avatarPath = path;
        }
        return row;
      })
    };
  }
  function sessionRecord(doc, state, startedAt, endedAt) {
    var summary = sessionSummary(state, doc && doc.stations);
    return {
      circuitId: doc && doc.id ? String(doc.id) : '',
      name: doc && doc.name ? String(doc.name) : '',
      startedAt: startedAt == null ? null : startedAt,
      endedAt: endedAt == null ? null : endedAt,
      clock: {
        workSec: state.clock.workSec,
        moveSec: state.clock.moveSec,
        rounds: state.clock.rounds
      },
      people: summary.people
    };
  }
  // timerSchedule(work, move, rounds, true) includes a trailing move. A circuit has no move after the last round.
  function withoutFinalMove(schedule, workSec, moveSec, rounds) {
    var work = Number(workSec) || 0;
    var move = Number(moveSec) || 0;
    var n = Math.floor(Number(rounds) || 0);
    var copy = (schedule || []).map(function (ev) { return { t: ev.t, kind: ev.kind }; });
    var end = n < 1 ? 0 : (move > 0 ? 5 + (n - 1) * (work + move) + work : 5 + n * work);
    var out = [];
    copy.forEach(function (ev) {
      if (move > 0 && n >= 1 && ev.t > end + 0.001) return;
      if (move > 0 && n >= 1 && Math.abs(ev.t - end) < 0.001 && (ev.kind === 'go' || ev.kind === 'rest')) out.push({ t: ev.t, kind: 'done' });
      else out.push(ev);
    });
    // A 0-second work can land two switch tones on the same moment. Keep one.
    var collapsed = [];
    out.forEach(function (ev) {
      var prev = collapsed[collapsed.length - 1];
      if (prev && Math.abs(prev.t - ev.t) < 0.001 && prev.kind !== 'tick' && ev.kind !== 'tick') {
        if (ev.kind === 'done' || prev.kind === 'done') prev.kind = 'done';
        else prev.kind = 'go';
        return;
      }
      collapsed.push(ev);
    });
    return collapsed;
  }

  var api = {
    COLS: COLS,
    ROWS: ROWS,
    STATION_MAX: STATION_MAX,
    NAME_MAX: NAME_MAX,
    CLIENT_MAX: CLIENT_MAX,
    CLOCK_MAX: CLOCK_MAX,
    ROUNDS_MAX: ROUNDS_MAX,
    DATA_MAX: DATA_MAX,
    WORK_DEFAULT: WORK_DEFAULT,
    MOVE_DEFAULT: MOVE_DEFAULT,
    clean: clean,
    publicName: publicName,
    initial: initial,
    blank: blank,
    splitClock: splitClock,
    joinClock: joinClock,
    syncRounds: syncRounds,
    visibleRows: visibleRows,
    nextCell: nextCell,
    fitLayout: fitLayout,
    displaySnake: displaySnake,
    applySnake: applySnake,
    gridLayout: gridLayout,
    boardFlow: boardFlow,
    addStation: addStation,
    normalizeExercise: normalizeExercise,
    setExercise: setExercise,
    removeStation: removeStation,
    moveStation: moveStation,
    swapStations: swapStations,
    orderForList: orderForList,
    moveInOrder: moveInOrder,
    tapStation: tapStation,
    clearOrder: clearOrder,
    stationNumber: stationNumber,
    loopComplete: loopComplete,
    loopEdges: loopEdges,
    arrowPoints: arrowPoints,
    arrowRoutes: arrowRoutes,
    arrowPerimeterFallback: arrowPerimeterFallback,
    linkedClient: linkedClient,
    toggleLinked: toggleLinked,
    addManualClient: addManualClient,
    removeManualClient: removeManualClient,
    summary: summary,
    guard: guard,
    toPayload: toPayload,
    fromRow: fromRow,
    personKey: personKey,
    initials: initials,
    firstName: firstName,
    avatarColor: avatarColor,
    stationAt: stationAt,
    assignmentReady: assignmentReady,
    phaseInfo: phaseInfo,
    beginRun: beginRun,
    advanceSession: advanceSession,
    benchPerson: benchPerson,
    rejoinPerson: rejoinPerson,
    skipPhase: skipPhase,
    finishSession: finishSession,
    spotStation: spotStation,
    sessionSummary: sessionSummary,
    sessionRecord: sessionRecord,
    withoutFinalMove: withoutFinalMove
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBCircuit = api;
})(typeof window !== 'undefined' ? window : globalThis);
