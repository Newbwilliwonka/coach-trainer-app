// Group circuit rules: loop order, the closed loop, and the save guard.
const assert = require('assert');
const C = require('../circuit-model.js');

const ADA = '22222222-2222-4222-8222-222222222222';
const ROW = '11111111-1111-4111-8111-111111111111';

function build(count, name) {
  let doc = C.blank();
  doc.name = name || 'Morning circuit';
  const ids = [];
  for (let i = 0; i < count; i++) {
    const added = C.addStation(doc);
    assert.strictEqual(added.ok, true, added.error);
    doc = added.circuit;
    const set = C.setExercise(doc, added.station.id, { source: 'manual', name: 'Move ' + (i + 1) });
    assert.strictEqual(set.ok, true, set.error);
    doc = set.circuit;
    ids.push(added.station.id);
  }
  ids.forEach(function (id) {
    doc.order = C.tapStation(doc.stations, doc.order, id);
  });
  doc.clock = C.syncRounds(doc.clock, doc.stations.length, true);
  return doc;
}

assert.strictEqual(C.blank().clock.workSec, 45);
assert.strictEqual(C.blank().clock.moveSec, 15);
assert.strictEqual(C.blank().clock.rounds, 0);
assert.deepStrictEqual(C.splitClock(45), { m: 0, s: 45 });
assert.deepStrictEqual(C.splitClock(15), { m: 0, s: 15 });
assert.strictEqual(C.joinClock('0', '45'), 45);
assert.strictEqual(C.joinClock('0', '15'), 15);
assert.strictEqual(C.joinClock('0', '00'), 0);
assert.strictEqual(C.joinClock('0', '60'), 60);
assert.strictEqual(C.joinClock('0', '90'), 90);
assert.strictEqual(C.joinClock('1', '60'), 120);
assert.strictEqual(C.joinClock('59', '60'), 3600);
assert.strictEqual(C.joinClock('60', '1'), 3601);
assert.strictEqual(C.joinClock('98', '99'), 98 * 60 + 99);
assert.strictEqual(C.joinClock('99', '59'), 99 * 60 + 59);
assert.strictEqual(C.joinClock('99', '99'), null);
assert.strictEqual(C.joinClock('', '15'), null);
const rolled = build(1, 'Rolled clock');
rolled.clock = { workSec: C.joinClock('0', '60'), moveSec: C.joinClock('0', '15'), rounds: 1 };
const rolledSave = C.toPayload(rolled);
assert.strictEqual(rolledSave.ok, true, (rolledSave.errors || []).join(' '));
assert.strictEqual(rolledSave.data.clock.workSec, 60);

assert.strictEqual(C.publicName('Ada'), 'Ada');
assert.strictEqual(C.publicName('  '), 'Client');
assert.strictEqual(C.publicName('ada@example.com'), 'Client');
assert.strictEqual(C.initial('Ada'), 'A');
assert.strictEqual(C.initial('ada@example.com'), 'C');
assert.strictEqual(C.initial(''), 'C');

const six = build(6, 'Saturday class');
assert.strictEqual(six.stations.length, 6);
assert.deepStrictEqual(six.stations.map(function (s) { return s.col + ',' + s.row; }), ['0,0', '1,0', '2,0', '2,1', '1,1', '0,1']);
assert.strictEqual(C.visibleRows([]), 2);
assert.strictEqual(C.visibleRows(six.stations), 3);
assert.strictEqual(C.visibleRows([{ row: 5 }]), 6);
(function () {
  var narrow = C.blank();
  for (var i = 0; i < 4; i++) {
    var added = C.addStation(narrow, 3);
    assert.strictEqual(added.ok, true);
    narrow = added.circuit;
  }
  assert.deepStrictEqual(narrow.stations.map(function (s) { return s.col + ',' + s.row; }), ['0,0', '1,0', '2,0', '2,1']);
  assert.strictEqual(C.visibleRows(narrow.stations), 3);
})();
assert.strictEqual(C.loopComplete(six.stations, six.order), true);
assert.deepStrictEqual(six.order.map(function (id) { return C.stationNumber(six.order, id); }), [1, 2, 3, 4, 5, 6]);
const edges = C.loopEdges(six.order);
assert.strictEqual(edges.length, 6);
assert.strictEqual(edges[0].close, false);
assert.strictEqual(edges[0].from, six.order[0]);
assert.strictEqual(edges[0].to, six.order[1]);
assert.strictEqual(edges[5].close, true);
assert.strictEqual(edges[5].from, six.order[5]);
assert.strictEqual(edges[5].to, six.order[0]);
assert.strictEqual(six.clock.rounds, 6);

const again = C.tapStation(six.stations, six.order, six.order[2]);
assert.deepStrictEqual(again, six.order);
assert.deepStrictEqual(C.tapStation(six.stations, six.order, 'st_missing1'), six.order);
assert.deepStrictEqual(C.clearOrder(), []);
assert.strictEqual(C.loopComplete(six.stations, C.clearOrder()), false);

const partial = Object.assign({}, six, { order: six.order.slice(0, 5) });
const partialSave = C.guard(partial);
assert.strictEqual(partialSave.ok, false);
assert.ok(partialSave.errors.indexOf('Tap every station to close the loop.') >= 0);

const dupOrder = Object.assign({}, six, { order: six.order.concat([six.order[0]]) });
assert.strictEqual(C.guard(dupOrder).ok, false);

const one = build(1);
assert.strictEqual(C.loopComplete(one.stations, one.order), true);
assert.deepStrictEqual(C.loopEdges(one.order), []);
assert.strictEqual(C.guard(one).ok, true);

let removed = C.removeStation(six, six.stations[1].id);
assert.strictEqual(removed.stations.length, 5);
assert.ok(removed.order.indexOf(six.stations[1].id) < 0);
assert.strictEqual(C.loopComplete(removed.stations, removed.order), true);
assert.strictEqual(C.stationNumber(removed.order, removed.stations[0].id), 1);
removed.clock = C.syncRounds(removed.clock, removed.stations.length, true);
assert.strictEqual(C.guard(removed).ok, true);

const moved = C.moveStation(six, six.stations[5].id, 3, 2);
assert.strictEqual(moved.ok, true);
assert.strictEqual(moved.circuit.stations[5].col, 3);
assert.strictEqual(moved.circuit.stations[5].row, 2);
assert.strictEqual(C.moveStation(moved.circuit, six.stations[5].id, 0, 0).ok, false);
assert.strictEqual(C.moveStation(six, six.stations[0].id, -1, 0).ok, false);
assert.strictEqual(C.moveStation(six, six.stations[0].id, 4, 0).ok, false);
const same = C.moveStation(six, six.stations[0].id, 0, 0);
assert.strictEqual(same.ok, true);

let full = C.blank();
for (let i = 0; i < 12; i++) {
  const added = C.addStation(full, C.COLS);
  assert.strictEqual(added.ok, true, added.error);
  full = added.circuit;
  assert.ok(added.station.col <= 2 && added.station.row <= 3);
}
assert.strictEqual(C.nextCell(full.stations, 3, 4), null);
assert.strictEqual(C.addStation(full).ok, false);
assert.strictEqual(C.addStation(full, C.COLS).error, 'The grid is full.');
let phoneFull = C.blank();
for (let i = 0; i < 12; i++) {
  const added = C.addStation(phoneFull);
  assert.strictEqual(added.ok, true, added.error);
  phoneFull = added.circuit;
  assert.ok(added.station.col <= 2 && added.station.row <= 3);
}
assert.strictEqual(C.addStation(phoneFull).error, 'The grid is full.');

const library = C.setExercise(one, one.stations[0].id, { source: 'library', name: 'Squat', libraryId: 'squat_1' });
assert.strictEqual(library.ok, true);
assert.deepStrictEqual(library.circuit.stations[0].exercise, { source: 'library', name: 'Squat', libraryId: 'squat_1' });
assert.strictEqual(C.setExercise(one, one.stations[0].id, { source: 'library', name: 'Squat', libraryId: '' }).ok, false);
assert.strictEqual(C.setExercise(one, one.stations[0].id, { source: 'manual', name: '  ' }).ok, false);
assert.strictEqual(C.normalizeExercise({ source: 'manual', name: 'Farmer carry', libraryId: 'nope' }).libraryId, null);

let clients = C.toggleLinked([], { id: ADA, name: 'Ada Client', email: 'ada@example.com' });
assert.deepStrictEqual(clients, [{ source: 'linked', id: ADA, name: 'Ada Client' }]);
assert.ok(!('email' in clients[0]));
const pictured = C.toggleLinked([], { id: ADA, name: 'Ada Client', avatarPath: 'ada/avatar.jpg', email: 'ada@example.com' });
assert.strictEqual(pictured[0].avatarPath, 'ada/avatar.jpg');
assert.ok(!('email' in pictured[0]));
assert.ok(!C.linkedClient({ id: ADA, name: 'Ada Client', avatar_path: 'ada@example.com' }).avatarPath);
clients = C.toggleLinked(clients, { id: ADA, name: 'Ada Client' });
assert.deepStrictEqual(clients, []);
clients = C.toggleLinked([], { id: ADA, display_name: 'ada@example.com' });
assert.strictEqual(clients[0].name, 'Client');
const manual = C.addManualClient(clients, ' Walk-in ');
assert.strictEqual(manual.ok, true);
assert.deepStrictEqual(manual.clients[1], { source: 'manual', name: 'Walk-in' });
assert.strictEqual(C.addManualClient(manual.clients, 'walk-in').ok, false);
assert.strictEqual(C.addManualClient(manual.clients, 'guest@gym.com').ok, false);
assert.strictEqual(C.addManualClient(manual.clients, '   ').error, 'Enter a name.');
const without = C.removeManualClient(manual.clients, 'Walk-in');
assert.strictEqual(without.length, 1);

const ready = build(6);
ready.clients = manual.clients;
ready.name = 'Saturday class';
const saved = C.toPayload(ready);
assert.strictEqual(saved.ok, true);
assert.strictEqual(saved.name, 'Saturday class');
assert.strictEqual(saved.data.clock.workSec, 45);
assert.strictEqual(saved.data.clock.moveSec, 15);
assert.strictEqual(saved.data.clock.rounds, 6);
assert.strictEqual(saved.data.stations.length, 6);
assert.ok(!saved.data.clients);
assert.ok(!('reps' in saved.data));
assert.ok(!('weight' in saved.data));
saved.data.stations.forEach(function (station) {
  assert.ok(!('reps' in station) && !('weight' in station) && !('sets' in station));
  assert.ok(station.exercise.source === 'manual' || station.exercise.source === 'library');
});
const opened = C.fromRow({ id: ROW, name: saved.name, data: saved.data });
assert.strictEqual(opened.ok, true);
assert.strictEqual(opened.value.id, ROW);
assert.deepStrictEqual(opened.value.stations, saved.data.stations);
assert.deepStrictEqual(opened.value.order, saved.data.order);
assert.deepStrictEqual(C.summary(opened.value), { name: 'Saturday class', stations: 6, clients: 0 });

assert.strictEqual(C.guard(C.blank()).ok, false);
assert.ok(C.guard(Object.assign({}, ready, { name: '' })).errors.indexOf('Name this circuit.') >= 0);
assert.ok(C.guard(Object.assign({}, ready, { name: 'a'.repeat(81) })).errors.indexOf('That name is too long.') >= 0);
assert.ok(C.guard(Object.assign({}, ready, { name: 'coach@gym.com' })).errors.indexOf('Name this circuit.') >= 0);

const overlap = build(2);
overlap.stations[1].col = overlap.stations[0].col;
overlap.stations[1].row = overlap.stations[0].row;
assert.ok(C.guard(overlap).errors.indexOf('Two stations are on the same square.') >= 0);
const off = build(1);
off.stations[0].row = 9;
assert.ok(C.guard(off).errors.indexOf('Move that station onto the grid.') >= 0);

const weighted = build(1);
weighted.stations[0].exercise.weight = 40;
assert.ok(C.guard(weighted).errors.indexOf('Take out reps and weight. Circuits track time only.') >= 0);
const reps = build(1);
reps.clock.reps = 10;
assert.ok(C.guard(reps).errors.indexOf('Take out reps and weight. Circuits track time only.') >= 0);

const badClock = build(1);
badClock.clock = { workSec: 45, moveSec: 15, rounds: 0 };
assert.ok(C.guard(badClock).errors.indexOf('Enter the rounds.') >= 0);
badClock.clock = { workSec: null, moveSec: 15, rounds: 1 };
assert.ok(C.guard(badClock).errors.indexOf('Enter the work time.') >= 0);
badClock.clock = { workSec: 45, moveSec: 100 * 60, rounds: 1 };
assert.ok(C.guard(badClock).errors.indexOf('Enter the move time.') >= 0);
badClock.clock = { workSec: 45, moveSec: 1.5, rounds: 1 };
assert.ok(C.guard(badClock).errors.indexOf('Enter the move time.') >= 0);

const mailed = build(1);
mailed.clients = [{ source: 'manual', name: 'a@b.com' }];
assert.strictEqual(C.guard(mailed).ok, true);
assert.ok(!C.toPayload(mailed).data.clients);

const huge = build(1);
huge.blob = 'x'.repeat(C.DATA_MAX + 1);
assert.ok(C.guard(huge).errors.indexOf('This circuit is too large.') >= 0);

const emptyExercise = build(1);
emptyExercise.stations[0].exercise = null;
emptyExercise.order = [];
const unnamedOnly = C.guard(emptyExercise);
assert.deepStrictEqual(unnamedOnly.errors, ['Name every station before saving.']);

const desktop = build(2);
desktop.stations[1].col = 3;
desktop.stations[1].row = 0;
const fitted = C.fitLayout(desktop.stations, 3);
assert.deepStrictEqual(fitted.map(function (s) { return s.col; }), [0, 1]);
assert.ok(fitted.every(function (s) { return s.col >= 0 && s.col <= 2; }));
const crowd = [];
for (let i = 0; i < 20; i++) {
  crowd.push({ id: 'st_crowd' + i, col: i % 4, row: Math.floor(i / 4), exercise: null });
}
const spread = C.fitLayout(crowd, 3);
assert.strictEqual(spread.length, 20);
assert.ok(spread.some(function (s) { return s.row >= 6; }));

function cellGrid(cols, rows) {
  const size = 100;
  const gap = 16;
  const cells = {};
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const left = c * (size + gap);
      const top = r * (size + gap);
      cells[c + ',' + r] = {
        col: c, row: r, left: left, top: top, right: left + size, bottom: top + size,
        cx: left + size / 2, cy: top + size / 2
      };
    }
  }
  return cells;
}
function interiorHits(points, cells) {
  const hits = [];
  for (let i = 1; i < points.length; i++) {
    const ax = points[i - 1][0];
    const ay = points[i - 1][1];
    const bx = points[i][0];
    const by = points[i][1];
    assert.ok(Math.abs(ax - bx) < 0.6 || Math.abs(ay - by) < 0.6, 'segment is not orthogonal');
    for (let step = 1; step <= 24; step++) {
      const t = step / 24;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      Object.keys(cells).forEach(function (key) {
        const cell = cells[key];
        if (x > cell.left + 0.6 && x < cell.right - 0.6 && y > cell.top + 0.6 && y < cell.bottom - 0.6) {
          hits.push(key);
        }
      });
    }
  }
  return hits;
}
function checkLoop(placed, cells, label) {
  const order = placed.map(function (_, i) { return 's' + i; });
  const tiles = {};
  const occupied = {};
  placed.forEach(function (spot, i) {
    const box = cells[spot.join(',')];
    tiles['s' + i] = box;
    occupied[spot.join(',')] = box;
  });
  const edges = C.loopEdges(order);
  const routes = C.arrowRoutes(edges, tiles, cells);
  assert.strictEqual(routes.length, edges.length, label + ' route count');
  routes.forEach(function (route) {
    const edge = route;
    const b = tiles[edge.to];
    const points = route.points;
    assert.ok(points.length >= 2, label + ' missing arrow');
    const hits = interiorHits(points, occupied);
    assert.deepStrictEqual(hits, [], label + ' ' + edge.from + '->' + edge.to + ' crosses ' + hits.join(','));
    if (edge.close) {
      const tip = points[points.length - 1];
      const near = [b.left, b.right, b.top, b.bottom].some(function (edgePos, i) {
        return i < 2 ? Math.abs(tip[0] - edgePos) < 12 : Math.abs(tip[1] - edgePos) < 12;
      });
      assert.ok(near, label + ' closing arrow does not reach the first station');
      if (label === 'snake') {
        const boardLeft = cells['0,0'].left;
        const boardRight = cells['2,0'].right;
        points.forEach(function (p) {
          assert.ok(p[0] >= boardLeft - 1 && p[0] <= boardRight + 1, 'closing arrow leaves the board');
        });
      }
    }
  });
}
// The screenshot: six stations, Jacks dragged down under Squat, loop back to station 1.
const shotCells = cellGrid(3, 4);
checkLoop([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2]], shotCells, 'six');
const snakeCells = cellGrid(3, 2);
checkLoop([[0, 0], [1, 0], [2, 0], [2, 1], [1, 1], [0, 1]], snakeCells, 'snake');
// Eight stations packed on three columns. The closing edge skips a column and two rows.
const packedCells = cellGrid(3, 4);
checkLoop([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2]], packedCells, 'eight');

// Twelve stations in the phone snake. The return from station 12 to station 1
// stays on the outside edge, left of the first column, and meets station 1
// on its side rather than at a corner or up the middle gutter.
(function () {
  var placed = [];
  for (var i = 0; i < 12; i++) {
    var row = Math.floor(i / 3);
    var col = i % 3;
    if (row % 2 === 1) col = 2 - col;
    placed.push([col, row]);
  }
  var cells = cellGrid(3, 4);
  var first = cells['0,0'];
  var last = cells[placed[11].join(',')];
  var points = C.arrowPoints(last, first, cells, true);
  assert.ok(points.length >= 2, 'twelve return arrow');
  assert.deepStrictEqual(interiorHits(points, cells), [], 'twelve return crosses a station');
  var minX = points.reduce(function (m, p) { return Math.min(m, p[0]); }, Infinity);
  var gutterLeft = first.right;
  var gutterRight = cells['1,0'].left;
  points.forEach(function (p) {
    assert.ok(p[0] < gutterLeft || p[0] > gutterRight, 'return arrow uses the middle gutter');
  });
  assert.ok(minX < first.left - 4, 'return arrow is not on the outside edge');
  var tip = points[points.length - 1];
  assert.ok(Math.abs(tip[0] - first.left) < 12, 'return arrow misses the left side of station 1');
  assert.ok(Math.abs(tip[1] - first.cy) < 8, 'return arrow misses the side of station 1');
  assert.ok(Math.abs(tip[1] - first.top) > 16 && Math.abs(tip[1] - first.bottom) > 16, 'return arrow meets station 1 at a corner');
})();

// Five stations on a 3-column grid. Empty cells are pathway. 1 leaves to the
// right and meets 2 on top. 2 leaves downward and meets 3 on the right.
// No arrow leaves a side that another arrow enters.
(function () {
  var cells = cellGrid(3, 4);
  // (col, row). Order is station 1 at row 0, then (row 2, col 1), (row 3, col 0), (row 2, col 0), (row 1, col 0).
  var placed = [[0, 0], [1, 2], [0, 3], [0, 2], [0, 1]];
  var tiles = {};
  var occupied = {};
  placed.forEach(function (spot, i) {
    tiles['s' + i] = cells[spot.join(',')];
    occupied[spot.join(',')] = cells[spot.join(',')];
  });
  var order = ['s0', 's1', 's2', 's3', 's4'];
  var routes = C.arrowRoutes(C.loopEdges(order), tiles, cells);
  function route(from, to) {
    var found = null;
    routes.forEach(function (item) { if (item.from === from && item.to === to) found = item; });
    return found;
  }
  function exitSide(points) {
    var dx = points[1][0] - points[0][0];
    var dy = points[1][1] - points[0][1];
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'bottom' : 'top';
  }
  function entrySide(points) {
    var n = points.length;
    var dx = points[n - 1][0] - points[n - 2][0];
    var dy = points[n - 1][1] - points[n - 2][1];
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'left' : 'right';
    return dy > 0 ? 'top' : 'bottom';
  }
  function bends(points) {
    var n = 0;
    for (var i = 2; i < points.length; i++) {
      var abx = points[i - 1][0] - points[i - 2][0];
      var aby = points[i - 1][1] - points[i - 2][1];
      var bcx = points[i][0] - points[i - 1][0];
      var bcy = points[i][1] - points[i - 1][1];
      if (Math.abs(abx) < 0.6 && Math.abs(bcx) > 0.6) n++;
      else if (Math.abs(aby) < 0.6 && Math.abs(bcy) > 0.6) n++;
    }
    return n;
  }
  var one = route('s0', 's1');
  var two = route('s1', 's2');
  assert.ok(one && one.points.length >= 2, '1 to 2');
  assert.strictEqual(exitSide(one.points), 'right', '1 leaves to the right');
  assert.strictEqual(entrySide(one.points), 'top', '2 is entered on top');
  assert.strictEqual(bends(one.points), 1, '1 to 2 is one right angle');
  assert.ok(interiorHits(one.points, { a: cells['1,0'] }).length || interiorHits(one.points, { a: cells['1,1'] }).length, '1 to 2 misses the empty cells');
  assert.deepStrictEqual(interiorHits(one.points, occupied), [], '1 to 2 crosses a station');
  assert.ok(two && two.points.length >= 2, '2 to 3');
  assert.strictEqual(exitSide(two.points), 'bottom', '2 leaves downward');
  assert.strictEqual(entrySide(two.points), 'right', '3 is entered on the right');
  assert.strictEqual(bends(two.points), 1, '2 to 3 is one right angle');
  assert.ok(interiorHits(two.points, { a: cells['1,3'] }).length, '2 to 3 misses the empty cell');
  assert.deepStrictEqual(interiorHits(two.points, occupied), [], '2 to 3 crosses a station');
  ['s2', 's3', 's4'].forEach(function (from, i) {
    var to = ['s3', 's4', 's0'][i];
    var gap = route(from, to);
    assert.strictEqual(gap.points.length, 2, from + ' to ' + to + ' is not a gap arrow');
    assert.ok(Math.abs(gap.points[0][0] - gap.points[1][0]) < 0.6, from + ' to ' + to + ' is not vertical');
  });
  var ports = {};
  routes.forEach(function (item) {
    if (!ports[item.from]) ports[item.from] = {};
    if (!ports[item.to]) ports[item.to] = {};
    var out = exitSide(item.points);
    var inn = entrySide(item.points);
    assert.ok(!ports[item.from].exit || ports[item.from].exit === out, item.from + ' has two exits');
    assert.ok(!ports[item.to].entry || ports[item.to].entry === inn, item.to + ' has two entries');
    ports[item.from].exit = out;
    ports[item.to].entry = inn;
  });
  Object.keys(ports).forEach(function (id) {
    assert.notStrictEqual(ports[id].exit, ports[id].entry, id + ' leaves the side another arrow enters');
  });
  assert.strictEqual(ports.s0.entry, 'bottom');
  assert.notStrictEqual(ports.s0.exit, 'bottom');
  assert.strictEqual(ports.s2.exit, 'top');
  assert.notStrictEqual(ports.s2.entry, 'top');
})();

(function () {
  var stations = [
    { id: 's0', col: 2, row: 4 },
    { id: 's1', col: 0, row: 2 },
    { id: 's2', col: 1, row: 9 },
    { id: 's3', col: 3, row: 1 },
    { id: 's4', col: 1, row: 0 },
    { id: 's5', col: 0, row: 7 }
  ];
  var before = JSON.stringify(stations);
  var order = ['s0', 's1', 's2', 's3', 's4', 's5'];
  assert.strictEqual(C.displaySnake(stations, order.slice(0, 5), 3), null);
  var shown = C.displaySnake(stations, order, 3);
  assert.strictEqual(JSON.stringify(stations), before);
  assert.deepStrictEqual(shown.map(function (s) { return s.col + ',' + s.row; }), ['0,0', '1,0', '2,0', '2,1', '1,1', '0,1']);
  assert.deepStrictEqual(order, ['s0', 's1', 's2', 's3', 's4', 's5']);
})();

function flowBoxes(n) {
  var boxes = [];
  for (var i = 0; i < n; i++) {
    var row = Math.floor(i / 3);
    var col = i % 3;
    if (row % 2 === 1) col = 2 - col;
    var left = 28 + col * 108;
    var top = 12 + row * 118;
    boxes.push({ col: col, row: row, left: left, right: left + 80, top: top, bottom: top + 90, cx: left + 40, cy: top + 45 });
  }
  return boxes;
}
(function () {
  var six = flowBoxes(6);
  var short = C.boardFlow(six);
  assert.strictEqual(short.back.line, null);
  assert.strictEqual(short.back.dir, 'up');
  assert.ok(short.back.y > six[0].bottom && short.back.y < six[5].top);
  assert.strictEqual(short.gaps[0].dir, 'right');
  assert.strictEqual(short.gaps[2].dir, 'down');
  assert.ok(Math.abs(short.gaps[0].x - (six[0].right + six[1].left) / 2) < 0.1);
  assert.ok(Math.abs(short.gaps[2].y - (six[2].bottom + six[3].top) / 2) < 0.1);

  var twelve = flowBoxes(12);
  var back = C.boardFlow(twelve).back;
  var end = twelve[11];
  assert.ok(back.line && back.line.length >= 3);
  assert.ok(Math.abs(back.line[0][0] - end.left) < 0.1 && Math.abs(back.line[0][1] - end.cy) < 0.1, 'return does not start on the last card');
  assert.ok(back.line[1][0] < end.left - 4 && Math.abs(back.line[1][1] - end.cy) < 0.1);
  back.line.slice(1).forEach(function (p) {
    assert.ok(Math.abs(p[0] - back.line[1][0]) < 0.1, 'return line is not straight up');
    assert.ok(p[0] < twelve[0].left - 4, 'return line is not outside the left edge');
  });
  assert.ok(Math.abs(back.line[back.line.length - 1][1] - twelve[0].bottom) < 0.1);
  assert.ok(back.line[back.line.length - 1][0] < twelve[0].left, 'return line curls into the first station');

  var seven = flowBoxes(7);
  var sevenBack = C.boardFlow(seven).back;
  var sevenLast = seven[6];
  assert.ok(Math.abs(sevenBack.line[0][0] - sevenLast.left) < 0.1 && Math.abs(sevenBack.line[0][1] - sevenLast.cy) < 0.1, '7-station return does not start on the last card');
  assert.ok(sevenBack.line[1][0] < sevenLast.left && Math.abs(sevenBack.line[1][1] - sevenLast.cy) < 0.1);
  assert.ok(Math.abs(sevenBack.line[2][0] - sevenBack.line[1][0]) < 0.1);
  assert.ok(Math.abs(sevenBack.line[2][1] - seven[0].bottom) < 0.1);

  var nine = flowBoxes(9);
  nine[6].bottom = nine[8].bottom + 40;
  var routed = C.boardFlow(nine).back;
  var last = nine[8];
  assert.ok(Math.abs(routed.line[0][0] - last.cx) < 0.1 && Math.abs(routed.line[0][1] - last.bottom) < 0.1, 'return does not start on the last card bottom');
  assert.ok(routed.line[1][1] >= last.bottom);
  assert.ok(routed.line[2][1] >= nine[6].bottom, 'return line crosses a taller card in the last row');
  routed.line.slice(2).forEach(function (p) {
    assert.ok(p[0] < nine[0].left - 4);
  });
})();

// Save and open keep the cells the trainer placed. A custom tap order does not
// slide the cards into a snake.
(function () {
  var doc = build(6, 'Custom order');
  var ids = doc.stations.map(function (s) { return s.id; });
  var tapped = [ids[1], ids[0], ids[3], ids[2], ids[4], ids[5]];
  doc.order = tapped.slice();
  var before = doc.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; });
  var saved = C.toPayload(doc);
  assert.strictEqual(saved.ok, true, (saved.errors || []).join(' '));
  assert.ok(!('format' in saved.data));
  assert.deepStrictEqual(doc.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; }), before);
  function at(list, id) {
    var found = null;
    list.forEach(function (s) { if (s && s.id === id) found = s; });
    return found.col + ',' + found.row;
  }
  assert.strictEqual(at(saved.data.stations, ids[0]), '0,0');
  assert.strictEqual(at(saved.data.stations, ids[1]), '1,0');
  assert.strictEqual(at(saved.data.stations, ids[2]), '2,0');
  assert.strictEqual(at(saved.data.stations, ids[3]), '2,1');
  assert.strictEqual(at(saved.data.stations, ids[4]), '1,1');
  assert.strictEqual(at(saved.data.stations, ids[5]), '0,1');
  assert.deepStrictEqual(saved.data.order, tapped);
  saved.data.stations.forEach(function (s) { assert.strictEqual(s.exercise.name, doc.stations.filter(function (o) { return o.id === s.id; })[0].exercise.name); });

  var opened = C.fromRow({ id: ROW, name: saved.name, data: saved.data });
  assert.strictEqual(opened.ok, true);
  assert.strictEqual(opened.value.format, 'grid');
  assert.strictEqual(at(opened.value.stations, ids[1]), '1,0');
  assert.strictEqual(at(opened.value.stations, ids[0]), '0,0');

  // Clear order and tap a new loop. Squares stay put on the next save too.
  var edit = opened.value;
  var held = edit.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; });
  edit.order = C.clearOrder();
  assert.deepStrictEqual(edit.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; }), held);
  edit.order = [ids[0], ids[1], ids[2], ids[5], ids[4], ids[3]];
  assert.deepStrictEqual(edit.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; }), held);
  var saved2 = C.toPayload(edit);
  assert.strictEqual(saved2.ok, true, (saved2.errors || []).join(' '));
  assert.strictEqual(at(saved2.data.stations, ids[0]), '0,0');
  assert.strictEqual(at(saved2.data.stations, ids[1]), '1,0');
  assert.strictEqual(at(saved2.data.stations, ids[2]), '2,0');
  assert.strictEqual(at(saved2.data.stations, ids[5]), '0,1');
  assert.strictEqual(at(saved2.data.stations, ids[4]), '1,1');
  assert.strictEqual(at(saved2.data.stations, ids[3]), '2,1');
  assert.deepStrictEqual(saved2.data.order, edit.order);

  // A circuit already saved out of snake order still draws the snake, with a
  // gap arrow on every step and no line through a station.
  var messy = JSON.parse(JSON.stringify(doc.stations));
  var shown = C.gridLayout(messy, tapped, 3);
  assert.strictEqual(at(shown, ids[1]), '0,0');
  assert.strictEqual(at(shown, ids[0]), '1,0');
  assert.strictEqual(at(shown, ids[3]), '2,0');
  assert.strictEqual(at(shown, ids[2]), '2,1');
  assert.strictEqual(at(shown, ids[4]), '1,1');
  assert.strictEqual(at(shown, ids[5]), '0,1');
  assert.deepStrictEqual(messy.map(function (s) { return s.col + ',' + s.row; }), doc.stations.map(function (s) { return s.col + ',' + s.row; }));
  var placed = tapped.map(function (id) {
    var s = shown.filter(function (st) { return st.id === id; })[0];
    return [s.col, s.row];
  });
  checkLoop(placed, cellGrid(3, 2), 'reorder');
  var boxes = tapped.map(function (id) {
    var s = shown.filter(function (st) { return st.id === id; })[0];
    var left = 28 + s.col * 108;
    var top = 12 + s.row * 118;
    return { col: s.col, row: s.row, left: left, right: left + 80, top: top, bottom: top + 90, cx: left + 40, cy: top + 45 };
  });
  var flow = C.boardFlow(boxes);
  assert.strictEqual(flow.gaps.length, 5);
  assert.deepStrictEqual(flow.gaps.map(function (g) { return g.dir; }), ['right', 'right', 'down', 'left', 'left']);
  assert.strictEqual(flow.back.line, null);
  assert.strictEqual(flow.back.dir, 'up');
  var legacy = C.fromRow({
    id: ROW,
    name: 'Old class',
    data: { stations: messy, order: tapped, clock: { workSec: 45, moveSec: 15, rounds: 6 } }
  });
  assert.strictEqual(legacy.ok, true);
  assert.strictEqual(at(legacy.value.stations, ids[1]), at(doc.stations, ids[1]));
  assert.strictEqual(at(legacy.value.stations, ids[5]), at(doc.stations, ids[5]));
})();

(function () {
  var doc = build(7, 'Seven');
  var ids = doc.stations.map(function (s) { return s.id; });
  var placed = doc.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; });
  doc.order = [ids[6], ids[5], ids[4], ids[3], ids[2], ids[1], ids[0]];
  var saved = C.toPayload(doc);
  assert.strictEqual(saved.ok, true);
  assert.deepStrictEqual(saved.data.stations.map(function (s) { return s.id + ':' + s.col + ',' + s.row; }), placed);
})();

(function () {
  var doc = build(4, 'Swap');
  var a = doc.stations[0];
  var b = doc.stations[2];
  var swapped = C.swapStations(doc, a.id, b.id);
  assert.strictEqual(swapped.ok, true);
  assert.strictEqual(swapped.circuit.stations[0].id, a.id);
  assert.strictEqual(swapped.circuit.stations[0].col, a.col);
  assert.strictEqual(swapped.circuit.stations[0].row, a.row);
  assert.strictEqual(swapped.circuit.stations[0].exercise.name, b.exercise.name);
  assert.strictEqual(swapped.circuit.stations[2].id, b.id);
  assert.strictEqual(swapped.circuit.stations[2].exercise.name, a.exercise.name);
  assert.deepStrictEqual(swapped.circuit.order, doc.order);
  assert.strictEqual(C.stationNumber(swapped.circuit.order, a.id), C.stationNumber(doc.order, a.id));
  assert.strictEqual(C.swapStations(doc, a.id, a.id).ok, false);
  assert.strictEqual(C.swapStations(doc, a.id, 'st_missing1').ok, false);
  assert.strictEqual(C.swapStations(doc, 'st_missing1', b.id).ok, false);

  var listed = Object.assign({}, doc, { format: 'list' });
  var listSave = C.toPayload(listed);
  assert.strictEqual(listSave.ok, true);
  assert.strictEqual(listSave.data.format, 'list');
  var reopened = C.fromRow({ id: ROW, name: listSave.name, data: listSave.data });
  assert.strictEqual(reopened.value.format, 'list');
  var again = C.toPayload(reopened.value);
  assert.strictEqual(again.data.format, 'list');
  var junk = Object.assign({}, doc, { format: 'snake' });
  var junkSave = C.toPayload(junk);
  assert.ok(!('format' in junkSave.data));
  assert.strictEqual(C.fromRow({ id: ROW, name: junkSave.name, data: junkSave.data }).value.format, 'grid');

  var partialOrder = doc.order.slice(0, 2);
  var asList = C.orderForList(doc.stations, partialOrder);
  assert.deepStrictEqual(asList.slice(0, 2), partialOrder);
  assert.strictEqual(asList.length, doc.stations.length);
  var stepped = C.moveInOrder(asList, asList[1], -1);
  assert.strictEqual(stepped[0], asList[1]);
  assert.strictEqual(stepped[1], asList[0]);
  assert.deepStrictEqual(C.moveInOrder(asList, asList[0], -1), asList);
  assert.deepStrictEqual(C.moveInOrder(asList, asList[asList.length - 1], 1), asList);

  var wide = [];
  for (var i = 0; i < 13; i++) {
    wide.push({
      id: 'st_wide0' + (i < 10 ? '0' + i : i),
      col: i % 3,
      row: Math.floor(i / 3),
      exercise: { source: 'manual', name: 'Old ' + (i + 1), libraryId: null }
    });
  }
  var wideDoc = {
    name: 'Older circuit',
    stations: wide,
    order: wide.map(function (s) { return s.id; }),
    clock: { workSec: 45, moveSec: 15, rounds: 3 }
  };
  var kept = C.toPayload(wideDoc);
  assert.strictEqual(kept.ok, true, (kept.errors || []).join(' '));
  assert.strictEqual(kept.data.stations[12].row, 4);
  assert.strictEqual(kept.data.stations[12].col, 0);
  var keptOpen = C.fromRow({ id: ROW, name: kept.name, data: kept.data });
  assert.strictEqual(keptOpen.value.stations[12].row, 4);
})();

// Side helpers shared by the 4x6 and reserved-side arrow checks.
function arrowExitSide(points) {
  var dx = points[1][0] - points[0][0];
  var dy = points[1][1] - points[0][1];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}
function arrowEntrySide(points) {
  var n = points.length;
  var dx = points[n - 1][0] - points[n - 2][0];
  var dy = points[n - 1][1] - points[n - 2][1];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'left' : 'right';
  return dy > 0 ? 'top' : 'bottom';
}
function assertNoSharedSides(routes, label) {
  var exits = {};
  var entries = {};
  routes.forEach(function (route) {
    assert.ok(route.points.length >= 2, label + ' missing arrow ' + route.from + '->' + route.to);
    exits[route.from] = arrowExitSide(route.points);
    entries[route.to] = arrowEntrySide(route.points);
  });
  Object.keys(exits).forEach(function (id) {
    if (entries[id]) assert.notStrictEqual(exits[id], entries[id], label + ' ' + id + ' leaves the side another arrow enters');
  });
}
function placeTiles(placed, cells) {
  var tiles = {};
  var occupied = {};
  placed.forEach(function (spot, i) {
    tiles['s' + i] = cells[spot.join(',')];
    occupied[spot.join(',')] = cells[spot.join(',')];
  });
  return { tiles: tiles, occupied: occupied, order: placed.map(function (_, i) { return 's' + i; }) };
}

// A 4x6 board with stations spread across opposite corners and rows. Every
// arrow is found, stays orthogonal, crosses no station, and no station has an
// arrow leaving the side another arrow enters.
(function () {
  var cells = cellGrid(4, 6);
  [
    [[0, 0], [3, 0], [3, 5], [0, 5]],
    [[0, 0], [2, 1], [3, 3], [1, 5], [0, 3], [1, 2]],
    [[3, 0], [0, 1], [3, 2], [0, 4], [2, 5], [1, 3], [2, 2]],
    [[0, 5], [3, 5], [3, 0], [0, 0], [1, 2], [2, 3]]
  ].forEach(function (placed, n) {
    var p = placeTiles(placed, cells);
    var routes = C.arrowRoutes(C.loopEdges(p.order), p.tiles, cells);
    assert.strictEqual(routes.length, p.order.length, '4x6 #' + n + ' route count');
    routes.forEach(function (route) {
      var hits = interiorHits(route.points, p.occupied);
      assert.deepStrictEqual(hits, [], '4x6 #' + n + ' ' + route.from + '->' + route.to + ' crosses ' + hits.join(','));
    });
    assertNoSharedSides(routes, '4x6 #' + n);
  });
})();

// Reserved sides. Adjacent and fixed arrows reserve a side of each station
// they touch first. The open arrows routed afterwards must never leave a side
// that is already an entry, or enter a side that is already an exit.
(function () {
  var cells = cellGrid(4, 6);
  [
    [[0, 0], [1, 0], [3, 2], [2, 4], [0, 5], [0, 3]],
    [[0, 0], [0, 1], [2, 3], [3, 5], [1, 4], [3, 1]],
    [[1, 0], [2, 0], [3, 0], [3, 5], [0, 5], [0, 2], [2, 3]]
  ].forEach(function (placed, n) {
    var p = placeTiles(placed, cells);
    var routes = C.arrowRoutes(C.loopEdges(p.order), p.tiles, cells);
    routes.forEach(function (route) {
      var hits = interiorHits(route.points, p.occupied);
      assert.deepStrictEqual(hits, [], 'reserved #' + n + ' ' + route.from + '->' + route.to + ' crosses ' + hits.join(','));
    });
    assertNoSharedSides(routes, 'reserved #' + n);
  });
})();

// Backup arrow (arrowPerimeterFallback), used only when the mesh search finds
// no route. It must never cross a station card, even when a station sits
// between the card and the outer edge, and it must leave and arrive on the
// sides it is given.
(function () {
  var cells = cellGrid(4, 6);
  var sideOf = function (p, q) {
    var dx = q[0] - p[0];
    var dy = q[1] - p[1];
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'bottom' : 'top';
  };
  [
    // Station (2,1) sits to the right of (1,1); (2,3) sits below (1,2).
    { placed: [[1, 1], [1, 2], [2, 1], [2, 3], [0, 4]], from: 0, to: 1 },
    // Station (3,2) sits to the right of (2,2), between it and the outer edge.
    { placed: [[2, 2], [0, 0], [3, 2], [1, 5], [3, 0]], from: 0, to: 1 },
    // Full 4x6 board: every outward ray from an inner card meets a station or the edge.
    { placed: (function () { var all = []; for (var r = 0; r < 6; r++) for (var c = 0; c < 4; c++) all.push([c, r]); return all; })(), from: 5, to: 9 }
  ].forEach(function (cfg, n) {
    var p = placeTiles(cfg.placed, cells);
    var blocks = cfg.placed.map(function (spot) { return cells[spot.join(',')]; });
    var a = p.tiles['s' + cfg.from];
    var b = p.tiles['s' + cfg.to];
    ['top', 'right', 'bottom', 'left'].forEach(function (exitSide) {
      ['top', 'right', 'bottom', 'left'].forEach(function (enterSide) {
        var label = 'fallback #' + n + ' ' + exitSide + '->' + enterSide;
        var points = C.arrowPerimeterFallback(a, b, exitSide, enterSide, blocks, cells);
        assert.ok(points && points.length >= 2, label + ' missing backup arrow');
        var hits = interiorHits(points, p.occupied);
        assert.deepStrictEqual(hits, [], label + ' crosses ' + hits.join(','));
        assert.strictEqual(sideOf(points[0], points[1]), exitSide, label + ' leaves the wrong side');
        var k = points.length;
        var arrive = sideOf(points[k - 2], points[k - 1]);
        var enterFrom = { right: 'left', left: 'right', top: 'bottom', bottom: 'top' }[enterSide];
        // Arrives heading into the chosen side (or, only if impossible, along it).
        var tip = points[k - 1];
        var onSide = enterSide === 'left' ? Math.abs(tip[0] - b.left) < 8
          : enterSide === 'right' ? Math.abs(tip[0] - b.right) < 8
          : enterSide === 'top' ? Math.abs(tip[1] - b.top) < 8
          : Math.abs(tip[1] - b.bottom) < 8;
        assert.ok(onSide, label + ' tip is not on the ' + enterSide + ' side');
        assert.strictEqual(arrive, enterFrom, label + ' arrives on the wrong side');
      });
    });
  });

  // The case from the review: leaving right from (1,1) with station (2,1)
  // straight to the right. The old backup line ran through that station.
  var p = placeTiles([[1, 1], [1, 4], [2, 1]], cells);
  var blocks = [[1, 1], [1, 4], [2, 1]].map(function (spot) { return cells[spot.join(',')]; });
  var right = C.arrowPerimeterFallback(p.tiles.s0, p.tiles.s1, 'right', 'right', blocks, cells);
  assert.ok(right && right.length >= 2, 'fallback right missing');
  assert.deepStrictEqual(interiorHits(right, p.occupied), [], 'fallback right crosses the station between the card and the edge');
  assert.strictEqual(sideOf(right[0], right[1]), 'right', 'fallback right leaves the right side');
})();

const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
assert.ok(/if \(page === 'circuits' && !parts\[1\]\) \{[\s\S]*wp-plan[\s\S]*circuitsAllowed\(cachedProfile\)/.test(appSrc), 'plan gate on #/circuits does not take the Circuits list r5 background');
assert.ok(/hashPage\(\) === 'circuits' && !hashBody\(\)\.split\('\/'\)\[1\][\s\S]*level-note[\s\S]*syncFieldPage\(\)/.test(appSrc), 'route clears a leftover plan note before Circuits list chrome sync');
assert.ok(/body\.r5-circuits\.circuit-on main\{background:transparent\}/.test(cssSrc), 'Circuits list lets the r5 background show through');
assert.ok(/body\.circuit-on main\{background:#f3f4f6/.test(cssSrc), 'other circuit views keep the live flat background');
assert.ok(/body\.r5-circuits main > \.card\[data-circuit\]\{[^}]*background:rgba\(243,244,246,0\.30\)/.test(cssSrc), 'circuit cards are 30% light gray');
assert.ok(/body\.r5-circuits main > \.card\[data-circuit\] > \.actions > button\.sm:not\(\.pri\)\{[^}]*background:#e5e7eb/.test(cssSrc), 'circuit list gray actions include Delete');
assert.ok(/body\.r5-circuits main > \.card\[data-circuit\] > \.actions > button\.sm:disabled\{color:#9ca3af\}/.test(cssSrc), 'disabled circuit arrows use #9ca3af');

console.log('CIRCUITS OK');
