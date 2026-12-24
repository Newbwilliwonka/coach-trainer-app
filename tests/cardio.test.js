// Cardio config, live segments, history, and the 8-week dashboard card.
// No browser and no database.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const C = require('../cardio.js');
const T = require('../tracking.js');
const H = require('../history.js');
const D = require('../dashboard.js');

function ex(over) {
  return M.normalizeExercise(M.newExercise(over));
}

const treadmill = ex({
  name: 'Treadmill run (example)',
  mode: 'cardio',
  modeConfig: {
    timeSec: 20 * 60,
    pace: 12.5,
    paceUnit: 'mph',
    level: 15.5,
    levelKind: 'incline',
    rpe: 6
  }
});
assert.strictEqual(treadmill.sets, 1);
assert.strictEqual(treadmill.weight.unit, 'bodyweight');
assert.strictEqual(treadmill.weight.value, null);
assert.strictEqual(treadmill.modeConfig.pace, 12.5);
assert.strictEqual(treadmill.modeConfig.level, 15.5);
assert.deepStrictEqual(M.validateExercise(treadmill), []);
assert.strictEqual(M.summarize(treadmill), '20:00 · 12.5 mph · Incline 15.5 · RPE 6');
assert.ok(!/set/.test(M.summarize(treadmill)));

assert.deepStrictEqual(M.validateExercise(ex({
  name: 'Easy spin',
  mode: 'cardio',
  modeConfig: { timeSec: 10 * 60, pace: null, paceUnit: 'kph', level: null, levelKind: 'level', rpe: null }
})), []);
assert.strictEqual(M.summarize(ex({
  name: 'Easy spin', mode: 'cardio', modeConfig: { timeSec: 600, pace: null, level: null, rpe: null }
})), '10:00');

assert.ok(M.validateExercise(ex({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 0 } })).some(function (m) { return /Time must/.test(m); }));
assert.ok(M.validateExercise(ex({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 100 * 60 } })).some(function (m) { return /99:59/.test(m); }));
assert.ok(M.validateExercise(M.newExercise({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 60, pace: 12.55 } })).some(function (m) { return /Pace/.test(m); }));
assert.ok(M.validateExercise(ex({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 60, level: 100 } })).some(function (m) { return /Level/.test(m); }));
assert.ok(M.validateExercise(ex({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 60, rpe: 11 } })).some(function (m) { return /RPE/.test(m); }));
assert.deepStrictEqual(M.validateExercise(ex({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 75, pace: 0, level: 0, rpe: 1 } })), []);

// 1:75 rolls into 2:15, and 99:59 is the ceiling. Same rule as the other time fields.
assert.strictEqual(M.toSec(1, 75), 135);
assert.strictEqual(M.toSec(99, 59), 99 * 60 + 59);
const rolled = ex({ name: 'Roll', mode: 'cardio', modeConfig: { timeSec: M.toSec(1, 75) } });
assert.strictEqual(rolled.modeConfig.timeSec, 135);
assert.strictEqual(M.summarize(rolled), '2:15');

// A saved reps workout still loads, and cardio does not require a new schema version.
const old = {
  version: 4,
  workouts: [{
    id: 'w', name: 'Old', items: [ex({ name: 'Squat', sets: 3, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 } })],
    createdAt: 1, updatedAt: 1
  }],
  sessions: [],
  programs: []
};
const mem = { s: {}, getItem: function (k) { return this.s[k] || null; }, setItem: function (k, v) { this.s[k] = String(v); } };
mem.setItem(M.STORAGE_KEY, JSON.stringify(old));
const loaded = M.load(mem);
assert.strictEqual(loaded.workouts[0].items[0].mode, 'reps');
assert.strictEqual(loaded.workouts[0].items[0].modeConfig.count, 8);
assert.deepStrictEqual(M.validateExercise(loaded.workouts[0].items[0]), []);

// Tenths, including a value wide enough for 00.0.
assert.deepStrictEqual(C.tenth('12.5'), { ok: true, value: 12.5 });
assert.deepStrictEqual(C.tenth('15.5'), { ok: true, value: 15.5 });
assert.deepStrictEqual(C.tenth('6'), { ok: true, value: 6 });
assert.deepStrictEqual(C.tenth(''), { ok: true, value: null });
assert.strictEqual(C.tenth('12.55').ok, false);
assert.strictEqual(C.tenth('100').ok, false);
assert.deepStrictEqual(C.rpeValue('10'), { ok: true, value: 10 });
assert.strictEqual(C.rpeValue('0').ok, false);
assert.strictEqual(C.stepPace(6, 0.5), 6.5);
assert.strictEqual(C.stepPace(0, -0.5), 0);
assert.strictEqual(C.stepPace(99.9, 0.5), 99.9);
assert.strictEqual(C.stepLevel(15.5, 1), 16.5);
assert.strictEqual(C.stepRpe(10, 1), 10);
assert.strictEqual(C.stepRpe(1, -1), 1);

// Pause time is not part of a segment. A change closes the active time and starts the next.
const live = C.liveState({ timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 });
assert.strictEqual(C.applyLive(live, 5000, { pace: 6.5 }), true);
assert.strictEqual(live.segments.length, 1);
assert.strictEqual(live.segments[0].ms, 5000);
assert.strictEqual(live.segments[0].pace, 6);
assert.strictEqual(C.applyLive(live, 5000, { pace: 6.5 }), false);
C.seal(live, 8000);
assert.strictEqual(live.segments.length, 2);
assert.strictEqual(live.segments[1].ms, 3000);
assert.strictEqual(live.segments[1].pace, 6.5);
assert.strictEqual(C.totalMs(live), 8000);

// Re-entering a step resets the countdown to 0 while the sealed segments stay.
// The new elapsed time must still close a new segment.
const again = C.liveState({ timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 });
assert.strictEqual(C.applyLive(again, 5000, { pace: 6.5 }), true);
C.noteClock(again);
assert.strictEqual(C.activeMs(again, 0), 0);
assert.strictEqual(C.activeMs(again, 3000), 3000);
assert.strictEqual(C.applyLive(again, 3000, { pace: 7 }), true);
assert.strictEqual(again.segments.length, 2);
assert.strictEqual(again.segments[1].ms, 3000);
assert.strictEqual(again.segments[1].pace, 6.5);
C.seal(again, 4000);
assert.strictEqual(again.segments.length, 3);
assert.strictEqual(again.segments[2].ms, 1000);
assert.strictEqual(again.segments[2].pace, 7);
// The same reset without a new clock mark records nothing.
const stuck = C.liveState({ timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 });
assert.strictEqual(C.applyLive(stuck, 5000, { pace: 6.5 }), true);
assert.strictEqual(C.activeMs(stuck, 3000), 0);
assert.strictEqual(C.applyLive(stuck, 3000, { pace: 7 }), true);
assert.strictEqual(stuck.segments.length, 1);
assert.strictEqual(stuck.pace, 7);

// R336: taps within 1.5s join one segment. The window is the player clock
// passed as the last argument, not the workout elapsed time.
function liveRun() {
  return C.liveState({ timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 });
}
(function burst() {
  const s = liveRun();
  const t0 = 50000;
  assert.strictEqual(C.applyLive(s, 10000, { pace: 6.5 }, t0), true);
  assert.strictEqual(C.applyLive(s, 11000, { pace: 7 }, t0 + 1000), true);
  assert.strictEqual(C.applyLive(s, 12000, { pace: 7.5 }, t0 + 2000), true);
  assert.strictEqual(C.applyLive(s, 13000, { pace: 8 }, t0 + 3000), true);
  assert.strictEqual(C.applyLive(s, 14000, { pace: 8.5 }, t0 + 4000), true);
  assert.strictEqual(C.applyLive(s, 15000, { level: 3 }, t0 + 5000), true);
  assert.strictEqual(C.applyLive(s, 16000, { level: 4 }, t0 + 6000), true);
  assert.strictEqual(C.applyLive(s, 17000, { rpe: 6 }, t0 + 7000), true);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.segments[0].ms, 10000);
  assert.strictEqual(s.segments[0].pace, 6);
  assert.strictEqual(s.segments[0].level, 2);
  assert.strictEqual(s.segments[0].rpe, 5);
  C.seal(s, 18000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 8000);
  assert.strictEqual(s.segments[1].pace, 8.5);
  assert.strictEqual(s.segments[1].level, 4);
  assert.strictEqual(s.segments[1].rpe, 6);
  assert.strictEqual(s.adjustAt, undefined);
  assert.strictEqual(JSON.stringify(s.segments).indexOf('adjustAt'), -1);
})();
(function twoSecondsApart() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 0);
  C.applyLive(s, 7000, { pace: 7 }, 2000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[0].ms, 5000);
  assert.strictEqual(s.segments[0].pace, 6);
  assert.strictEqual(s.segments[1].ms, 2000);
  assert.strictEqual(s.segments[1].pace, 6.5);
  assert.strictEqual(s.pace, 7);
})();
(function boundary() {
  const join = liveRun();
  C.applyLive(join, 5000, { pace: 6.5 }, 10000);
  C.applyLive(join, 6500, { pace: 7 }, 11500);
  assert.strictEqual(join.segments.length, 1);
  assert.strictEqual(join.pace, 7);
  const split = liveRun();
  C.applyLive(split, 5000, { pace: 6.5 }, 10000);
  C.applyLive(split, 6501, { pace: 7 }, 11501);
  assert.strictEqual(split.segments.length, 2);
  assert.strictEqual(split.segments[1].ms, 1501);
  assert.strictEqual(split.segments[1].pace, 6.5);
  assert.strictEqual(split.pace, 7);
})();
(function typedAndReturn() {
  const s = liveRun();
  assert.strictEqual(C.applyLive(s, 5000, { pace: 9.5 }, 10000), true);
  assert.strictEqual(C.applyLive(s, 6000, { pace: 6 }, 11000), true);
  assert.strictEqual(s.segments.length, 1);
  C.seal(s, 8000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 3000);
  assert.strictEqual(s.segments[1].pace, 6);
})();
(function unchangedDoesNotRenew() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 10000);
  assert.strictEqual(C.applyLive(s, 6000, { pace: 6.5 }, 11000), false);
  C.applyLive(s, 7000, { pace: 7 }, 11600);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 2000);
  assert.strictEqual(s.segments[1].pace, 6.5);
})();
(function pauseKeepsTheWindow() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 10000);
  C.applyLive(s, 5000, { pace: 7 }, 11000);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.pace, 7);
  C.seal(s, 8000);
  assert.strictEqual(s.segments[1].ms, 3000);
  assert.strictEqual(s.segments[1].pace, 7);
})();
(function pausePastTheWindow() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 10000);
  C.applyLive(s, 7000, { pace: 7 }, 12000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 2000);
  assert.strictEqual(s.segments[1].pace, 6.5);
  assert.strictEqual(s.pace, 7);
})();
(function sealWhileOpen() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 10000);
  C.applyLive(s, 6000, { pace: 7 }, 11000);
  C.seal(s, 20000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 15000);
  assert.strictEqual(s.segments[1].pace, 7);
  assert.strictEqual(s.adjustAt, undefined);
  const packed = C.pack({ timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 }, s.segments);
  assert.ok(packed.events.every(function (ev) { return String(ev.name).indexOf('wb.cardio') === 0 && String(ev.name).indexOf('adjustAt') === -1; }));
})();
(function readyWindowResets() {
  const s = liveRun();
  C.applyLive(s, 0, { pace: 6.5 }, 1000);
  assert.strictEqual(s.segments.length, 0);
  C.noteClock(s);
  C.applyLive(s, 5000, { pace: 7 }, 2000);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.segments[0].ms, 5000);
  assert.strictEqual(s.segments[0].pace, 6.5);
  assert.strictEqual(s.pace, 7);
})();

// R340: a typed field stays one segment however long it takes. Prefixes are not applied.
(function slowTypeOneField() {
  const s = liveRun();
  C.beginField(s, 5000, 10000);
  C.applyLive(s, 9000, { pace: 8.5 }, 16000);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.segments[0].ms, 5000);
  assert.strictEqual(s.segments[0].pace, 6);
  assert.ok(!s.segments.some(function (seg) { return seg.pace === 8; }));
  assert.strictEqual(s.pace, 8.5);
  C.endField(s, 16000);
  C.seal(s, 9000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].pace, 8.5);
  assert.strictEqual(s.segments[1].ms, 4000);
  assert.strictEqual(s.adjustHold, undefined);
  assert.strictEqual(s.cardioDraft, undefined);
})();
(function threeFieldsOneSegment() {
  const s = liveRun();
  C.beginField(s, 5000, 0);
  C.applyLive(s, 8000, { pace: 7 }, 3000);
  C.endField(s, 3000);
  C.beginField(s, 9000, 4000);
  C.applyLive(s, 12000, { level: 4 }, 7000);
  C.endField(s, 7000);
  C.beginField(s, 13000, 8000);
  C.applyLive(s, 16000, { rpe: 8 }, 11000);
  C.endField(s, 11000);
  C.seal(s, 16000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].pace, 7);
  assert.strictEqual(s.segments[1].level, 4);
  assert.strictEqual(s.segments[1].rpe, 8);
  assert.strictEqual(s.segments[1].ms, 11000);
})();
(function fieldGapOpensSegment() {
  const s = liveRun();
  C.beginField(s, 5000, 0);
  C.applyLive(s, 8000, { pace: 7 }, 3000);
  C.endField(s, 3000);
  C.beginField(s, 11000, 6000);
  C.applyLive(s, 14000, { level: 4 }, 9000);
  C.endField(s, 9000);
  C.seal(s, 14000);
  assert.strictEqual(s.segments.length, 3);
  assert.strictEqual(s.segments[1].pace, 7);
  assert.strictEqual(s.segments[1].level, 2);
  assert.strictEqual(s.segments[2].level, 4);
  assert.strictEqual(s.segments[2].pace, 7);
})();
(function tapAndFieldJoin() {
  const s = liveRun();
  C.applyLive(s, 5000, { pace: 6.5 }, 10000);
  C.beginField(s, 6000, 11000);
  C.applyLive(s, 8000, { level: 5 }, 13000);
  C.endField(s, 13000);
  C.seal(s, 8000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[0].pace, 6);
  assert.strictEqual(s.segments[1].pace, 6.5);
  assert.strictEqual(s.segments[1].level, 5);
  assert.strictEqual(s.segments[1].ms, 3000);
})();
// The new segment starts when the first field is focused, not when the number is committed.
(function segmentStartsAtFirstFocus() {
  const s = liveRun();
  C.beginField(s, 4000, 0);
  C.applyLive(s, 9000, { pace: 8.5 }, 5000);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.segments[0].ms, 4000);
  assert.strictEqual(s.segments[0].pace, 6);
  assert.strictEqual(s.pace, 8.5);
  C.endField(s, 5000);
  C.seal(s, 9000);
  assert.strictEqual(s.segments[1].ms, 5000);
  assert.strictEqual(s.segments[1].pace, 8.5);
  assert.strictEqual(s.adjustFrom, undefined);
  assert.strictEqual(s.adjustOpened, undefined);
})();
// Leaving the first field unchanged still marks its focus. The next field, inside 1.5s, continues from that time.
(function unchangedFieldStillMarksTheStart() {
  const s = liveRun();
  C.beginField(s, 4000, 0);
  C.endField(s, 1000);
  C.beginField(s, 5500, 2000);
  C.applyLive(s, 9000, { level: 4 }, 5000);
  C.endField(s, 5000);
  C.seal(s, 9000);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[0].ms, 4000);
  assert.strictEqual(s.segments[0].level, 2);
  assert.strictEqual(s.segments[1].level, 4);
  assert.strictEqual(s.segments[1].ms, 5000);
})();
(function focusWithoutChangeDoesNotSplit() {
  const s = liveRun();
  C.beginField(s, 4000, 0);
  C.endField(s, 3000);
  C.seal(s, 10000);
  assert.strictEqual(s.segments.length, 1);
  assert.strictEqual(s.segments[0].ms, 10000);
  assert.strictEqual(s.segments[0].pace, 6);
  const later = liveRun();
  C.beginField(later, 2000, 0);
  C.endField(later, 1000);
  C.applyLive(later, 8000, { pace: 7 }, 4000);
  assert.strictEqual(later.segments.length, 1);
  assert.strictEqual(later.segments[0].ms, 8000);
  assert.strictEqual(later.segments[0].pace, 6);
  assert.strictEqual(later.pace, 7);
})();

const planned = { timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 };
const sample = [
  { sec: 300, pace: 4, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 3 },
  { sec: 270, pace: 5.5, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 5 },
  { sec: 210, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 },
  { sec: 240, pace: 6.5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 7 },
  { sec: 180, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 }
];
const packed = C.pack(planned, sample);
assert.strictEqual(packed.laps.length, 5);
assert.strictEqual(packed.events.length, 6);
assert.strictEqual(packed.totalSec, 1200);
assert.ok(packed.events.every(function (ev) { return ev.name.length <= 80 && ev.result === 'pass'; }));
assert.ok(packed.events[5].name.indexOf('wb.cardio plan') === 0);

const row = {
  sessionId: 'ses-cardio',
  localDate: '2026-11-12',
  startedAt: '2026-11-12T15:00:00.000Z',
  workoutName: 'Cardio Day (example)',
  exerciseName: 'Treadmill run (example)',
  libraryExerciseId: 'tread',
  mode: 'timer',
  setNumber: 1,
  status: 'completed',
  displayUnit: 'bodyweight',
  plannedWorkSec: packed.plannedSec,
  actualWorkSec: packed.totalSec,
  actualLaps: packed.laps,
  actualEvents: packed.events,
  plannedEvents: []
};
const cleaned = H.fromRows(
  [{ id: 'ses-cardio', local_date: '2026-11-12', started_at: row.startedAt, workout_name: row.workoutName, status: 'completed' }],
  [Object.assign({ session_id: 'ses-cardio' }, row)],
  []
);
assert.strictEqual(cleaned.length, 1);
assert.strictEqual(cleaned[0].mode, 'cardio');
const view = H.sessionDetail(cleaned, 'ses-cardio');
const html = H.sessionHtml(view, {});
assert.ok(html.indexOf('Cardio Day (example)') >= 0);
assert.ok(html.indexOf('Treadmill run (example)') >= 0);
assert.ok(html.indexOf('Seg 1') >= 0 && html.indexOf('Seg 5') >= 0);
assert.ok(html.indexOf('05:00') >= 0);
assert.ok(html.indexOf('planned 20:00 · 6.0 mph · Incline 2 · RPE 6') >= 0);
assert.ok(html.indexOf('hx-chg') >= 0);
assert.ok(html.indexOf('Blue = changed from the segment before.') >= 0);
assert.ok(html.indexOf('Time at each setting') >= 0);
assert.ok(html.indexOf('4.0 mph 05:00 · 5.5 mph 04:30 · 6.0 mph 06:30 · 6.5 mph 04:00') >= 0);
assert.ok(html.indexOf('1 · 09:30 · 2 · 10:30') >= 0);
assert.ok(html.indexOf('3 · 05:00 · 5 · 04:30 · 6 · 06:30 · 7 · 04:00') >= 0);
assert.ok(html.indexOf('Pace · Incline · RPE') >= 0);
// The first segment is the baseline, so nothing on it is marked changed.
assert.ok(html.indexOf('<td><span>4.0 mph</span>') >= 0);

const squat = {
  id: 'ex_squat', name: 'Squat', sets: 1,
  weight: { unit: 'lb', value: 100 },
  mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 0 }
};
const cardioEx = ex({
  id: 'ex_tread', name: 'Treadmill run (example)', mode: 'cardio',
  modeConfig: planned
});
const built = T.build({
  track: true,
  id: 'ses_cardio',
  workout: { id: 'wo', name: 'Cardio Day (example)', items: [squat, cardioEx] },
  queue: [
    { exerciseId: 'ex_squat', set: 1, of: 1, groupId: null },
    { exerciseId: 'ex_tread', set: 1, of: 1, groupId: null }
  ],
  results: {
    0: { name: 'Squat', reps: 5, weight: 100, unit: 'lb', logged: true },
    1: { name: 'Treadmill run (example)', mode: 'cardio', segments: sample, logged: true }
  },
  startedAt: Date.parse('2026-11-12T15:00:00.000Z'),
  endedAt: Date.parse('2026-11-12T15:20:00.000Z'),
  ownWork: true
});
assert.strictEqual(built.sets[0].mode, 'reps');
assert.strictEqual(built.sets[1].mode, 'timer');
assert.strictEqual(built.sets[1].plannedWorkSec, 1200);
assert.strictEqual(built.sets[1].actualWorkSec, 1200);
assert.ok(built.sets[1].actualEvents.some(function (ev) { return String(ev.name).indexOf('wb.cardio') === 0; }));
assert.strictEqual(T.build({ track: false, id: 'ses_preview', workout: built && { id: 'wo', name: 'Cardio Day', items: [cardioEx] }, queue: [{ exerciseId: 'ex_tread', set: 1, of: 1 }], results: { 0: { logged: true, segments: sample } }, startedAt: 1, endedAt: 2 }), null);

const skippedBuild = T.build({
  track: true,
  id: 'ses_skip',
  workout: { id: 'wo', name: 'Cardio Day (example)', items: [squat, cardioEx] },
  queue: [
    { exerciseId: 'ex_squat', set: 1, of: 1, groupId: null },
    { exerciseId: 'ex_tread', set: 1, of: 1, groupId: null }
  ],
  results: {
    0: { name: 'Squat', reps: 5, weight: 100, unit: 'lb', logged: true }
  },
  startedAt: Date.parse('2026-11-12T15:00:00.000Z'),
  endedAt: Date.parse('2026-11-12T15:20:00.000Z'),
  ownWork: true
});
assert.strictEqual(skippedBuild.sets[1].status, 'skipped');
assert.strictEqual(skippedBuild.sets[1].mode, 'timer');
assert.strictEqual(skippedBuild.sets[1].plannedWorkSec, 1200);
assert.strictEqual(skippedBuild.sets[1].actualWorkSec, null);
assert.ok(skippedBuild.sets[1].actualEvents.some(function (ev) { return String(ev.name).indexOf('wb.cardio plan') === 0 && String(ev.name).indexOf('p=6') >= 0; }));
const skippedRows = H.fromRows(
  [{ id: 'ses_skip', local_date: '2026-11-12', started_at: '2026-11-12T15:00:00.000Z', workout_name: 'Cardio Day (example)', status: 'ended_early' }],
  skippedBuild.sets.map(function (set, i) {
    return {
      session_id: 'ses_skip',
      library_exercise_id: set.libraryExerciseId || (set.exerciseName === 'Squat' ? 'squat' : 'tread'),
      stable_key: set.stableKey || '',
      exercise_name: set.exerciseName,
      mode: set.mode,
      set_number: set.setNumber,
      status: set.status,
      display_unit: set.displayUnit,
      planned_work_sec: set.plannedWorkSec,
      actual_work_sec: set.actualWorkSec,
      actual_laps: set.actualLaps,
      actual_events: set.actualEvents,
      planned_reps: set.plannedReps,
      actual_reps: set.actualReps,
      planned_weight_kg: null,
      actual_weight_kg: null
    };
  }),
  []
);
const skippedCardio = skippedRows.filter(function (set) { return set.exerciseName === 'Treadmill run (example)'; })[0];
assert.ok(skippedCardio, 'skipped cardio row was kept');
assert.strictEqual(skippedCardio.mode, 'cardio');
assert.strictEqual(skippedCardio.status, 'skipped');
assert.strictEqual(skippedCardio.cardio.pace, 6);
assert.strictEqual(skippedCardio.cardio.level, 2);
assert.strictEqual(skippedCardio.cardio.rpe, 6);
assert.strictEqual(skippedCardio.cardio.paceUnit, 'mph');
assert.strictEqual(skippedCardio.cardio.levelKind, 'incline');
const skippedHtml = H.sessionHtml(H.sessionDetail(skippedRows, 'ses_skip'), {});
assert.ok(skippedHtml.indexOf('Skipped') >= 0, skippedHtml);
assert.ok(skippedHtml.indexOf('6.0 mph') >= 0, skippedHtml);
assert.ok(skippedHtml.indexOf('Incline 2') >= 0, skippedHtml);
assert.ok(skippedHtml.indexOf('RPE 6') >= 0, skippedHtml);

const timerMiss = {
  sessionId: 'ses-timer',
  localDate: '2026-11-12',
  status: 'completed',
  mode: 'timer',
  key: 'lib-swing',
  libraryExerciseId: 'swing',
  exerciseName: 'Swing',
  plannedWorkSec: 30,
  actualWorkSec: 10,
  actualLaps: [],
  actualEvents: [],
  plannedEvents: []
};
const plan = D.build({
  sets: [timerMiss, skippedCardio],
  sessions: [
    { id: 'ses-timer', localDate: '2026-11-12', status: 'completed' },
    { id: 'ses_skip', localDate: '2026-11-12', status: 'ended_early' }
  ],
  now: new Date(2026, 10, 16, 12, 0, 0)
});
assert.strictEqual(plan.plan.total, 1);
assert.strictEqual(plan.plan.hits, 0);

function iso(day) {
  const y = day.getFullYear();
  const m = day.getMonth() + 1;
  const d = day.getDate();
  return y + '-' + (m < 10 ? '0' : '') + m + '-' + (d < 10 ? '0' : '') + d;
}
const now = new Date(2026, 10, 16, 12, 0, 0);
const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
const weekMinutes = [45, 60, 0, 85, 70, 95, 110, 75];
const sets = [];
weekMinutes.forEach(function (minutes, index) {
  if (!minutes) return;
  const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() - (7 - index) * 7 + 1);
  sets.push({
    sessionId: 'week-' + (index + 1),
    localDate: iso(day),
    status: 'completed',
    mode: 'cardio',
    libraryExerciseId: 'run',
    exerciseName: 'Treadmill',
    cardio: {
      plannedSec: minutes * 60,
      pace: 6,
      paceUnit: 'mph',
      level: 2,
      levelKind: 'incline',
      rpe: 6,
      segments: [{ sec: minutes * 60, pace: index < 2 ? 3.5 : index < 4 ? 5 : index < 6 ? 6.5 : 8.5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 }]
    }
  });
});
// A kph block in the current week, kept out of the mph buckets.
sets.push({
  sessionId: 'week-kph',
  localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)),
  status: 'completed',
  mode: 'cardio',
  libraryExerciseId: 'bike',
  exerciseName: 'Bike',
  cardio: {
    plannedSec: 600,
    pace: 20,
    paceUnit: 'kph',
    level: 4,
    levelKind: 'resistance',
    rpe: 8,
    segments: [{ sec: 600, pace: 20, paceUnit: 'kph', level: 4, levelKind: 'resistance', rpe: 8 }]
  }
});
const block = C.dashboardBlock(sets, now);
assert.ok(block);
assert.deepStrictEqual(block.weeks.map(function (week) { return week.n; }), [1, 2, 3, 4, 5, 6, 7, 8]);
assert.strictEqual(block.weeks[2].minutes, 0);
assert.ok(block.pace.some(function (group) { return group.unit === 'mph'; }));
assert.ok(block.pace.some(function (group) { return group.unit === 'kph' && group.title === 'Time by pace (kph)'; }));
assert.ok(block.levels.some(function (group) { return group.kind === 'incline'; }));
assert.ok(block.levels.some(function (group) { return group.kind === 'resistance'; }));
assert.ok(block.rpe.rows.length > 0);

const margins = C.dashboardBlock([{
  sessionId: 'margins',
  localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)),
  status: 'completed',
  mode: 'cardio',
  libraryExerciseId: 'run',
  cardio: {
    plannedSec: 540 * 60,
    paceUnit: 'mph',
    levelKind: 'incline',
    segments: [
      { sec: 60 * 60, pace: 3.5, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 3 },
      { sec: 150 * 60, pace: 5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 },
      { sec: 240 * 60, pace: 6.5, paceUnit: 'mph', level: 4, levelKind: 'incline', rpe: 7 },
      { sec: 90 * 60, pace: 8.5, paceUnit: 'mph', level: 6, levelKind: 'incline', rpe: 9 }
    ]
  }
}], now);
assert.strictEqual(margins.minutes, 540);
assert.strictEqual(margins.sessions, 1);
assert.deepStrictEqual(margins.pace[0].rows.map(function (row) { return row.label + ' ' + row.minutes + ' ' + row.pct; }), [
  'Under 4.0 60 11',
  '4.0 – 5.9 150 28',
  '6.0 – 7.9 240 44',
  '8.0 and up 90 17'
]);
assert.strictEqual(margins.levels[0].title, 'Time by incline (or level / resistance)');
assert.deepStrictEqual(margins.levels[0].rows.map(function (row) { return row.minutes; }), [60, 150, 240, 90]);
assert.deepStrictEqual(margins.rpe.rows.map(function (row) { return row.label; }), [
  '1 – 3 · easy', '4 – 6 · moderate', '7 – 8 · hard', '9 – 10 · max'
]);

const sheet = D.editorHtml(D.build({ sets: margins ? [{
  sessionId: 'margins',
  localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)),
  status: 'completed',
  mode: 'cardio',
  key: 'lib-run',
  libraryExerciseId: 'run',
  exerciseName: 'Treadmill',
  actualLaps: [],
  actualEvents: [],
  cardio: margins && {
    plannedSec: 540 * 60,
    segments: [
      { sec: 60 * 60, pace: 3.5, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 3 },
      { sec: 150 * 60, pace: 5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 },
      { sec: 240 * 60, pace: 6.5, paceUnit: 'mph', level: 4, levelKind: 'incline', rpe: 7 },
      { sec: 90 * 60, pace: 8.5, paceUnit: 'mph', level: 6, levelKind: 'incline', rpe: 9 }
    ]
  }
}] : [], sessions: [{ id: 'margins', localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)), status: 'completed' }], now: now }), ['cardio'], { self: true, membership: 'trainer' });
assert.ok(sheet.indexOf('id="dashboard-cardio"') >= 0);
assert.ok(sheet.indexOf('540 min') >= 0);
assert.ok(sheet.indexOf('Weeks 1–8') >= 0);
assert.ok(sheet.indexOf('>1<') >= 0 && sheet.indexOf('>8<') >= 0);
assert.ok(sheet.indexOf('Time by pace (mph)') >= 0);
assert.ok(sheet.indexOf('Time by RPE') >= 0);
assert.strictEqual(sheet.indexOf('week starting'), -1);

const frozen = D.freeze(D.build({
  sets: [{
    sessionId: 'margins',
    localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)),
    status: 'completed',
    mode: 'cardio',
    key: 'lib-run',
    libraryExerciseId: 'run',
    exerciseName: 'Treadmill',
    actualLaps: [],
    actualEvents: [],
    cardio: {
      segments: [{ sec: 600, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 6 }]
    }
  }],
  sessions: [{ id: 'margins', localDate: iso(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)), status: 'completed' }],
  now: now
}), ['cardio'], { asOf: '2026-11-16', trainerName: 'Coach Lee', membership: 'trainer' });
assert.ok(frozen.cards.some(function (card) { return card.type === 'cardio' && card.cardio.minutes === 10; }));
const shared = D.snapshotHtml(frozen);
assert.ok(shared.indexOf('id="dashboard-cardio"') >= 0);
assert.ok(shared.indexOf('Weeks 1–8') >= 0);

const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261202103000_cardio.sql'), 'utf8');
assert.ok(/jsonb_array_length\(cards\) <= 11/.test(migration));
assert.ok(/'circuit', 'cardio'/.test(migration));
assert.ok(/Do not run this from the app/.test(migration));
assert.ok(!/alter table public\.workout_sets/.test(migration));

console.log('CARDIO OK');
