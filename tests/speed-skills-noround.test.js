// Speed Skills times truncate to hundredths and never round up.
// node tests/speed-skills-noround.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const H = require('../history.js');

const root = path.join(__dirname, '..');
const runSrc = fs.readFileSync(path.join(root, 'drills-run.js'), 'utf8');
const historySrc = fs.readFileSync(path.join(root, 'history.js'), 'utf8');

assert.ok(runSrc.indexOf('Math.round(ms / 10)') === -1);
assert.ok(historySrc.indexOf('Math.round(Number(ms) / 10)') === -1);
assert.ok(runSrc.indexOf('formatSpeedClock') !== -1);
assert.ok(runSrc.indexOf('formatSpeedSplit') !== -1);
assert.ok(historySrc.indexOf('formatSpeedSplit') !== -1);
assert.ok(runSrc.indexOf('totalMs: Math.max(1, Math.floor(state.elapsed))') !== -1);
assert.ok(runSrc.indexOf('Math.round(state.elapsed)') === -1);

assert.strictEqual(M.formatSpeedClock(9996), '0:09.99');
assert.strictEqual(M.formatSpeedClock(9999), '0:09.99');
assert.strictEqual(M.formatSpeedClock(9999.9), '0:09.99');
assert.strictEqual(M.formatSpeedSplit(9996), '9.99');
assert.strictEqual(M.formatSpeedSplit(9999), '9.99');
assert.strictEqual(M.formatSpeedSplit(59999), '59.99');
assert.strictEqual(M.formatSpeedClock(59999), '0:59.99');
assert.strictEqual(M.formatSpeedSplit(290), '0.29');
assert.strictEqual(M.formatSpeedSplit(1150), '1.15');
assert.strictEqual(M.formatSpeedSplit(2496), '2.49');
assert.strictEqual(M.formatSpeedSplit(2505), '2.50');
assert.strictEqual(M.formatSpeedSplit(10238), '10.23');
assert.strictEqual(M.formatStopwatch(9996), '00:09.99');
assert.strictEqual(M.formatStopwatch(9995), '00:09.99');

const laps = [2496, 2498, 2497, 2505].map(M.formatSpeedSplit);
assert.deepStrictEqual(laps, ['2.49', '2.49', '2.49', '2.50']);
assert.strictEqual(laps.reduce(function (sum, text) { return sum + Math.round(Number(text) * 100); }, 0), 997);
assert.strictEqual(M.formatSpeedSplit(9996), '9.99');

const html = H.drillHistoryHtml({
  sessions: [{ id: 'ds1', local_date: '2026-12-29' }],
  drills: [{ id: 'dd1', session_id: 'ds1', drill_name: 'Shuttle', word: 'lap' }],
  players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz' }],
  tries: [{ session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 9996, lap_splits_ms: [2496, 2498, 2497, 2505], event_results: {} }]
});
assert.ok(html.indexOf('Try 1 · 9.99') !== -1);
assert.ok(html.indexOf('>2.49<') !== -1);
assert.ok(html.indexOf('>2.50<') !== -1);
assert.ok(html.indexOf('10.00') === -1);
assert.ok(html.indexOf('>2.51<') === -1);

const longTry = H.drillHistoryHtml({
  sessions: [{ id: 'ds1', local_date: '2026-12-29' }],
  drills: [{ id: 'dd1', session_id: 'ds1', drill_name: 'Shuttle', word: 'leg' }],
  players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz' }],
  tries: [{ session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 59999, lap_splits_ms: [59999], event_results: {} }]
});
assert.ok(longTry.indexOf('Try 1 · 59.99') !== -1);
assert.ok(longTry.indexOf('Leg 1') !== -1);
assert.ok(longTry.indexOf('60.00') === -1);
assert.ok(longTry.indexOf('1:00.00') === -1);

// Best-time choice stays on recorded milliseconds. 9991 and 9996 both show 9.99.
assert.strictEqual(M.formatSpeedSplit(9991), '9.99');
assert.strictEqual(M.formatSpeedSplit(9996), '9.99');
assert.strictEqual(M.formatSpeedClock(9999.6), '0:09.99');
assert.strictEqual(M.formatSpeedSplit(9999.6), '9.99');
assert.strictEqual(M.formatSpeedSplit(2499.6), '2.49');

console.log('SPEED SKILLS NO ROUND OK');
