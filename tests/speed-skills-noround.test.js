// Speed Skills times truncate to hundredths and never round up.
// node tests/speed-skills-noround.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const H = require('../history.js');

const root = path.join(__dirname, '..');
const runSrc = fs.readFileSync(path.join(root, 'drills-run.js'), 'utf8');
const historySrc = fs.readFileSync(path.join(root, 'history.js'), 'utf8');
const modelSrc = fs.readFileSync(path.join(root, 'model.js'), 'utf8');
const mainModelSrc = execFileSync('git', ['show', 'origin/main:model.js'], { cwd: root, encoding: 'utf8' });

assert.strictEqual(modelSrc, mainModelSrc);
assert.ok(modelSrc.indexOf('formatSpeedSplit') === -1);
assert.ok(modelSrc.indexOf('formatSpeedClock') === -1);
assert.ok(runSrc.indexOf('Math.round(ms / 10)') === -1);
assert.ok(historySrc.indexOf('Math.round(Number(ms) / 10)') === -1);
assert.ok(runSrc.indexOf('formatSpeedClock') === -1);
assert.ok(runSrc.indexOf('formatSpeedSplit') === -1);
assert.ok(historySrc.indexOf('formatSpeedSplit') === -1);
assert.ok(runSrc.indexOf('totalMs: Math.max(1, Math.floor(state.elapsed))') !== -1);
assert.ok(runSrc.indexOf('Math.round(state.elapsed)') === -1);

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start !== -1, name);
  let i = src.indexOf('{', start);
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('unclosed ' + name);
}

const runFns = [
  extractFn(runSrc, 'formatClock'),
  extractFn(runSrc, 'formatHundredths'),
  extractFn(runSrc, 'formatSplit'),
  extractFn(runSrc, 'formatTry')
].join('\n');
const run = {};
vm.runInNewContext(runFns + '\nthis.formatClock = formatClock; this.formatSplit = formatSplit; this.formatTry = formatTry;', run);

assert.strictEqual(run.formatClock(9996), '0:09.99');
assert.strictEqual(run.formatClock(9999.6), '0:09.99');
assert.strictEqual(run.formatClock(59999), '0:59.99');
assert.strictEqual(run.formatSplit(9996), '9.99');
assert.strictEqual(run.formatSplit(9999.6), '9.99');
assert.strictEqual(run.formatSplit(59999), '59.99');
assert.strictEqual(run.formatSplit(290), '0.29');
assert.strictEqual(run.formatSplit(1150), '1.15');
assert.strictEqual(run.formatSplit(2496), '2.49');
assert.strictEqual(run.formatSplit(2505), '2.50');
assert.strictEqual(run.formatSplit(10238), '10.23');
assert.strictEqual(run.formatSplit(null), '-');
assert.strictEqual(run.formatTry(9996), '9.99');
assert.strictEqual(run.formatTry(null), '–');
assert.strictEqual(run.formatTry(9991), '9.99');

const laps = [2496, 2498, 2497, 2505].map(run.formatSplit);
assert.deepStrictEqual(laps, ['2.49', '2.49', '2.49', '2.50']);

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
assert.ok(html.indexOf('0.29') === -1);

const tenth = H.drillHistoryHtml({
  sessions: [{ id: 'ds1', local_date: '2026-12-29' }],
  drills: [{ id: 'dd1', session_id: 'ds1', drill_name: 'Shuttle', word: 'lap' }],
  players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz' }],
  tries: [{ session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 1150, lap_splits_ms: [290, 860], event_results: {} }]
});
assert.ok(tenth.indexOf('Try 1 · 1.15') !== -1);
assert.ok(tenth.indexOf('>0.29<') !== -1);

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

// New History still formats when the cached main model.js is the one loaded.
const mixed = { console: console };
vm.runInNewContext(mainModelSrc, mixed);
assert.strictEqual(typeof mixed.WB.formatSpeedSplit, 'undefined');
const historyMixed = { WB: mixed.WB, console: console };
vm.runInNewContext(historySrc, historyMixed);
const mixedHtml = historyMixed.WBHistory.drillHistoryHtml({
  sessions: [{ id: 'ds1', local_date: '2026-12-29' }],
  drills: [{ id: 'dd1', session_id: 'ds1', drill_name: 'Shuttle', word: 'lap' }],
  players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz' }],
  tries: [{ session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 9996, lap_splits_ms: [2496, 2498, 2497, 2505], event_results: {} }]
});
assert.ok(mixedHtml.indexOf('Try 1 · 9.99') !== -1);
assert.ok(mixedHtml.indexOf('>2.49<') !== -1);

console.log('SPEED SKILLS NO ROUND OK');
