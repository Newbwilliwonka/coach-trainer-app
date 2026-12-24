// Legacy stopwatch data stays in storage and stays off the screen.
const assert = require('assert');
const M = require('../model.js');
const H = require('../history.js');
const D = require('../dashboard.js');

assert.deepStrictEqual(M.MODES, ['reps', 'intervals', 'timer', 'cardio']);

const squat = M.normalizeExercise(M.newExercise({
  name: 'Squat', sets: 2, weight: { unit: 'lb', value: 95 },
  mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 }
}));
const shuttle = M.normalizeExercise(M.newExercise({
  name: 'Shuttle', sets: 3, weight: { unit: 'bodyweight', value: null },
  mode: 'stopwatch', modeConfig: { lapsEnabled: true, lapCount: 4 }
}));
const w = M.newWorkout('Legacy');
w.items = [shuttle, squat];
M.linkSuperset(w, [shuttle.id, squat.id]);
const view = M.withoutStopwatch(w);
assert.deepStrictEqual(view.items.map(function (it) { return it.name; }), ['Squat']);
assert.strictEqual(view.items[0].groupId, null);
assert.strictEqual(w.items.length, 2);
assert.strictEqual(w.items[0].mode, 'stopwatch');
assert.strictEqual(w.items[1].groupId, null);
assert.strictEqual(M.buildPlayQueue(view).length, 2);

const ordered = M.newWorkout('Order');
const first = M.normalizeExercise(M.newExercise({ name: 'Squat', sets: 1, weight: { unit: 'lb', value: 45 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } }));
const hidden = M.normalizeExercise(M.newExercise({ name: 'Shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch', modeConfig: { lapsEnabled: false } }));
const second = M.normalizeExercise(M.newExercise({ name: 'Row', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 20 } }));
ordered.items = [first, hidden, second];
M.moveExercise(ordered, second.id, -1);
assert.deepStrictEqual(M.withoutStopwatch(ordered).items.map(function (it) { return it.name; }), ['Row', 'Squat']);
assert.ok(ordered.items.some(function (it) { return it.mode === 'stopwatch' && it.name === 'Shuttle'; }));
M.linkSuperset(ordered, [first.id, second.id]);
assert.notStrictEqual(ordered.items.filter(function (it) { return it.name === 'Shuttle'; })[0].groupId, ordered.items.filter(function (it) { return it.name === 'Squat'; })[0].groupId);
var shown = M.withoutStopwatch(ordered);
var shownBlock = M.blocks(shown).filter(function (b) { return b.groupId; })[0];
assert.deepStrictEqual(shownBlock.items.map(function (it) { return it.name; }), ['Row', 'Squat']);
assert.strictEqual(shownBlock.items[shownBlock.items.length - 1].id, first.id);
assert.strictEqual(M.supersetLinkSize(ordered, [first.id, second.id]), 2);
assert.ok(!M.buildPlayQueue(ordered).some(function (step) { return step.exerciseId === hidden.id; }));

const grouped = M.newWorkout('Grouped');
const left = M.normalizeExercise(M.newExercise({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 15 } }));
const right = M.normalizeExercise(M.newExercise({ name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 6, restSec: 15 } }));
const gap = M.normalizeExercise(M.newExercise({ name: 'Shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch', modeConfig: { lapsEnabled: false } }));
const tail = M.normalizeExercise(M.newExercise({ name: 'Plank', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 10, repsType: null } }));
grouped.items = [left, right, gap, tail];
M.linkSuperset(grouped, [left.id, right.id]);
M.moveGroup(grouped, left.groupId, 1);
assert.deepStrictEqual(M.withoutStopwatch(grouped).items.map(function (it) { return it.name; }), ['Plank', 'Curl', 'Press']);
assert.ok(grouped.items.some(function (it) { return it.id === gap.id && it.mode === 'stopwatch'; }));

const L = require('../library.js');
const S = require('../sends.js');
const onlyHidden = L.viewOnlyHtml({ name: 'Agility', items: [shuttle] });
assert.ok(onlyHidden.indexOf('Shuttle') < 0);
assert.ok(onlyHidden.indexOf('id="copy-run"') < 0);
const locked = S.lockedHtml({ name: 'Mix', items: [shuttle, squat] });
assert.ok(locked.indexOf('Squat') >= 0);
assert.ok(locked.indexOf('Shuttle') < 0);
assert.ok(locked.indexOf('data-details="run"') >= 0);

const sets = [
  {
    sessionId: 'mix', localDate: '2026-11-02', startedAt: 2, workoutName: 'Mixed',
    exerciseName: 'Squat', libraryExerciseId: '0101', mode: 'reps', setNumber: 1, status: 'completed',
    displayUnit: 'lb', actualReps: 8, actualWeightKg: 40
  },
  {
    sessionId: 'mix', localDate: '2026-11-02', startedAt: 2, workoutName: 'Mixed',
    exerciseName: 'Shuttle', stableKey: 'ex_shuttle', personalExerciseId: 'own-1', mode: 'stopwatch',
    setNumber: 2, status: 'completed', displayUnit: 'bodyweight', actualTotalSec: 12.5
  },
  {
    sessionId: 'only', localDate: '2026-11-01', startedAt: 1, workoutName: 'Agility',
    exerciseName: 'Shuttle', stableKey: 'ex_shuttle', personalExerciseId: 'own-1', mode: 'stopwatch',
    setNumber: 1, status: 'completed', displayUnit: 'bodyweight', actualTotalSec: 11
  }
];
assert.deepStrictEqual(H.list(sets).map(function (row) { return row.name; }), ['Squat']);
assert.deepStrictEqual(H.workouts(sets).map(function (row) { return row.id; }), ['mix']);
assert.strictEqual(H.workouts(sets)[0].sets, 1);
const opened = H.sessionDetail(sets, 'mix');
assert.deepStrictEqual(opened.exercises.map(function (ex) { return ex.name; }), ['Squat']);
assert.ok(H.sessionHtml(opened).indexOf('Shuttle') < 0);
const alone = H.sessionDetail(sets, 'only');
assert.deepStrictEqual(alone.exercises, []);
const aloneHtml = H.sessionHtml(alone);
assert.ok(aloneHtml.indexOf('hx-session') < 0);
assert.ok(aloneHtml.indexOf('id="history-empty"') >= 0);

const layout = D.editorHtml({ holds: [] }, ['plan', 'stopwatch', 'pass', 'holds'], { self: true });
assert.ok(layout.indexOf('id="dashboard-plan"') >= 0);
assert.ok(layout.indexOf('id="dashboard-holds"') >= 0);
assert.ok(layout.indexOf('id="dashboard-stopwatch"') < 0);
assert.ok(layout.indexOf('id="dashboard-pass"') < 0);
const frozen = D.snapshotHtml({
  asOf: '2026-11-16',
  trainerName: 'Coach',
  cards: [
    { type: 'plan', plan: { total: 1, hits: 1, pct: 100, rating: { label: 'Elite', color: '#0F766E' } } },
    { type: 'stopwatch', stopwatch: [{ name: 'Shuttle', value: '00:12.00', date: '2026-11-16', dateLabel: 'Nov 16' }] },
    { type: 'pass', pass: { passes: 1, total: 1, pct: 100 } }
  ]
});
assert.ok(frozen.indexOf('id="dashboard-plan"') >= 0);
assert.ok(frozen.indexOf('id="dashboard-stopwatch"') < 0);
assert.ok(frozen.indexOf('id="dashboard-pass"') < 0);
assert.ok(frozen.indexOf('Shuttle') < 0);
