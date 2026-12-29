// Speed Skills event names on Run markup rules and History rows. No network.
// node tests/speed-skills-event-name.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const H = require('../history.js');

const root = path.join(__dirname, '..');
const historySrc = fs.readFileSync(path.join(root, 'history.js'), 'utf8');
const runSrc = fs.readFileSync(path.join(root, 'drills-run.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const longName = ('Event name ' + 'x'.repeat(80)).slice(0, 80);
assert.strictEqual(longName.length, 80);

assert.ok(historySrc.indexOf("case 'hurdle': return 'Hurdle'") !== -1);
assert.ok(historySrc.indexOf("case 'agility_ladder': return 'Agility ladder'") !== -1);
assert.ok(historySrc.indexOf("case 'agility_ladder_elevated': return 'Agility ladder (elevated)'") !== -1);
assert.ok(historySrc.indexOf('WBDrills') === -1 && historySrc.indexOf('WBDrillMath') === -1);
assert.ok(historySrc.indexOf('drill.drill_snapshot') !== -1);
assert.ok(runSrc.indexOf('ss-event-name') !== -1);
assert.ok(appSrc.indexOf("TRACK_FILES = ['cardio.js', 'media.js', 'history.js'") !== -1);
assert.ok(appSrc.indexOf("addFiles(files, ['drill-math.js', 'drills.js', 'drills-run.js'])") !== -1);

function pack(drill, tries) {
  return {
    sessions: [{ id: 'ds1', local_date: '2026-12-28' }],
    drills: [drill],
    players: [{ id: 'dp1', session_id: 'ds1', display_name: 'Maya Ruiz' }],
    tries: tries
  };
}

function htmlFor(drill, events, splits) {
  return H.drillHistoryHtml(pack(drill, [{
    session_drill_id: 'dd1', player_id: 'dp1', try_number: 1, total_ms: 9410,
    lap_splits_ms: splits || [9410], event_results: events || {}
  }]));
}

const named = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: '  Hurdle  ', eventIcon: 'hurdle' }, { event: '', eventIcon: 'agility_ladder_elevated' }] }
}, { 1: 'pass', 2: 'fail' }, [4120, 5290]);
assert.ok(named.indexOf('<li class="hx-lap has-event-name"><span>Lap 1</span><b>4.12</b><span class="hx-event-result"><span class="hx-event-name">Hurdle</span><span class="hx-event-sep" aria-hidden="true">·</span><span class="hx-badge">Pass</span></span></li>') !== -1);
assert.ok(named.indexOf('Agility ladder (elevated)') !== -1);
assert.ok(named.indexOf('hx-badge">Fail') !== -1);

const iconOnly = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: '   ', eventIcon: 'agility_ladder' }] }
}, { 1: 'pass' });
assert.ok(iconOnly.indexOf('>Agility ladder</span>') !== -1);

const unknown = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: '', eventIcon: 'constructor' }] }
}, { 1: 'pass' });
assert.ok(unknown.indexOf('<li class="hx-lap"><span>Lap 1</span><b>9.41</b><span class="hx-badge">Pass</span></li>') !== -1);
assert.ok(unknown.indexOf('hx-event-name') === -1);

const missing = htmlFor({ id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap' }, { 1: 'pass' });
assert.ok(missing.indexOf('<li class="hx-lap"><span>Lap 1</span><b>9.41</b><span class="hx-badge">Pass</span></li>') !== -1);

const unmarked = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: 'Hurdle', eventIcon: 'hurdle' }] }
}, {});
assert.ok(unmarked.indexOf('<li class="hx-lap"><span>Lap 1</span><b>9.41</b></li>') !== -1);
assert.ok(unmarked.indexOf('hx-badge') === -1);
assert.ok(unmarked.indexOf('Hurdle') === -1);

const capped = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: longName + 'Z' }] }
}, { 1: 'fail' });
assert.ok(capped.indexOf('>' + longName + '</span>') !== -1);
assert.ok(capped.indexOf(longName + 'Z') === -1);

const escaped = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: '<Hurdle>' }] }
}, { 1: 'pass' });
assert.ok(escaped.indexOf('&lt;Hurdle&gt;') !== -1);
assert.ok(escaped.indexOf('<Hurdle>') === -1);

const currentIgnored = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  event: 'Current drill',
  data: { segments: [{ event: 'Current drill' }] },
  drill_snapshot: { segments: [{ event: 'Saved hurdle' }] }
}, { 1: 'pass' });
assert.ok(currentIgnored.indexOf('Saved hurdle') !== -1);
assert.ok(currentIgnored.indexOf('Current drill') === -1);

const badSegs = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: { 0: { event: 'Hurdle' } } }
}, { 1: 'pass' });
assert.ok(badSegs.indexOf('hx-event-name') === -1);

const nonString = htmlFor({
  id: 'dd1', session_id: 'ds1', drill_name: 'Pro agility', word: 'lap',
  drill_snapshot: { segments: [{ event: 12, eventIcon: 'hurdle' }] }
}, { 1: 'pass' });
assert.ok(nonString.indexOf('>Hurdle</span>') !== -1);

console.log('SPEED SKILLS EVENT NAME OK');
