// Speed Skills setup: cone-drag distance fill and Save keeps the drawn heading.
// node tests/speed-skills-cone-distance-save.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const root = path.join(__dirname, '..');
const drillsSrc = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');

function near(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps == null ? 0.001 : eps), (label || 'value') + ': ' + actual + ' vs ' + expected);
}
function byN(cones, n) {
  return cones.filter(function (cone) { return cone.n === n; })[0];
}
function headingDeg(cones) {
  var a = byN(cones, 1);
  var b = byN(cones, 2);
  return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
}
function norm(deg) {
  while (deg > 180) deg -= 360;
  while (deg <= -180) deg += 360;
  return deg;
}

const formatSrc = drillsSrc.match(/function formatNum\(n\) \{[\s\S]*?\n  \}/);
assert.ok(formatSrc, 'formatNum is present');
const formatNum = new Function('finite', 'return (' + formatSrc[0] + ');')(function (n) {
  return typeof n === 'number' && isFinite(n);
});
assert.strictEqual(formatNum(10), '10');
assert.strictEqual(formatNum(10.0), '10');
assert.strictEqual(formatNum(12.5), '12.5');
assert.strictEqual(formatNum(4.572), '4.6');
assert.strictEqual(formatNum(10.25), '10.3');
assert.strictEqual(formatNum(0.04), '0.1');
assert.strictEqual(formatNum(9.14), '9.1');

const autoSrc = drillsSrc.match(/function formatAutoDistance\(n\) \{[\s\S]*?\n  \}/);
assert.ok(autoSrc, 'formatAutoDistance is present');
const formatAutoDistance = new Function('finite', 'return (' + autoSrc[0] + ');')(function (n) {
  return typeof n === 'number' && isFinite(n);
});
assert.strictEqual(formatAutoDistance(42.426), '42.4');
assert.strictEqual(formatAutoDistance(19.295), '19.3');
assert.strictEqual(formatAutoDistance(30), '30');
assert.strictEqual(formatAutoDistance(30.000), '30');
assert.strictEqual(formatAutoDistance(12.5), '12.5');
const fillSeg = drillsSrc.slice(drillsSrc.indexOf('function fillSegDistance(seg)'), drillsSrc.indexOf('function fillConeDistances(coneN)'));
assert.ok(fillSeg.indexOf('seg.distanceText = formatAutoDistance(n);') !== -1, 'cone auto-fill uses 1-decimal rounding');
assert.ok(drillsSrc.indexOf("t.dataset.dist != null") !== -1 && drillsSrc.indexOf('t.select()') !== -1, 'focusing a distance box selects its number');

assert.ok(drillsSrc.indexOf('function fillConeDistances(coneN)') !== -1, 'cone moves refill connected distance boxes');
assert.ok(drillsSrc.indexOf('fillSegDistance(nextSeg);') !== -1, 'placing a 2nd cone fills the new distance box');
assert.ok(drillsSrc.indexOf('applyConeDistanceFill(act.coneN);') !== -1, 'dropping a dragged cone fills distances');
assert.ok(drillsSrc.indexOf('applyConeDistanceFill(active.coneN);') !== -1, 'an interrupted cone drag still fills distances');
assert.ok(drillsSrc.indexOf("seg.from !== coneN && seg.to !== coneN") !== -1, 'every leg that touches the moved cone is updated');
assert.ok(drillsSrc.indexOf('paintDistanceBoxes();') !== -1, 'filled distances are written into the editable boxes');

var saveBody = drillsSrc.slice(drillsSrc.indexOf('function save(asNew)'));
saveBody = saveBody.slice(0, saveBody.indexOf('\n  function cleanup('));
assert.ok(saveBody.indexOf('math().fitDrill(draft.cones, parsed, draft.start)') !== -1, 'Save keeps the drawn heading');
assert.ok(saveBody.indexOf('math().layoutDrill(') === -1, 'Save no longer forces leg 1 horizontal');
assert.ok(saveBody.indexOf("fail('That drill does not fit on the field.')") !== -1, 'Save still rejects a drill that does not fit');
assert.ok(saveBody.indexOf('pruneSavedHurdles(laid);') !== -1, 'Save still drops hurdles that no longer fit');

// fitDrill is the Save layout: heading, start, hurdles, and field bounds.
const horizontal = [{ n: 1, x: 40, y: 40 }, { n: 2, x: 70, y: 40 }, { n: 3, x: 70, y: 55 }];
const segs = [
  { from: 1, to: 2, distance: 30, distanceUnit: 'yd', event: 'Hurdle', eventIcon: 'hurdle', eventSpots: [0.4] },
  { from: 2, to: 3, distance: 15, distanceUnit: 'yd', event: '' }
];
['left', 'right'].forEach(function (dir) {
  [1, 2, 3].forEach(function (turns) {
    var cones = horizontal;
    for (var i = 0; i < turns; i++) cones = G.rotateCones(cones, dir);
    var laid = G.fitDrill(cones, segs, 'left');
    assert.strictEqual(laid.scaled, false, dir + ' x' + turns + ' fits');
    assert.strictEqual(laid.start, 'left');
    near(norm(headingDeg(laid.cones) - headingDeg(cones)), 0, 0.05, dir + ' x' + turns + ' heading kept');
    near(G.yardsBetween(byN(laid.cones, 1), byN(laid.cones, 2)), 30, 0.001, dir + ' x' + turns + ' length');
    assert.strictEqual(laid.segments[0].eventIcon, 'hurdle');
    assert.deepStrictEqual(laid.segments[0].eventSpots, [0.4]);
  });
});

const angled = [{ n: 1, x: 30, y: 20 }, { n: 2, x: 48, y: 32 }];
const angledSegs = [{ from: 1, to: 2, distance: G.distance(angled[0], angled[1], 'yd'), distanceUnit: 'yd', event: '' }];
const angledSave = G.fitDrill(angled, angledSegs, 'right');
assert.strictEqual(angledSave.scaled, false);
assert.strictEqual(angledSave.start, 'right');
near(headingDeg(angledSave.cones), headingDeg(angled), 0.05, 'freehand heading kept');

const upright = [{ n: 1, x: 50, y: 10 }, { n: 2, x: 50, y: 40 }];
const tooTall = G.fitDrill(upright, [{ from: 1, to: 2, distance: 100, distanceUnit: 'm', event: '' }], 'left');
assert.strictEqual(tooTall.scaled, true, '100 m upright does not fit');
assert.deepStrictEqual(tooTall.cones, upright);

const flattened = G.layoutDrill(upright, [{ from: 1, to: 2, distance: 100, distanceUnit: 'm', event: '' }], 'left');
assert.strictEqual(flattened.scaled, false, 'layoutDrill still turns the first lap horizontal');
near(headingDeg(flattened.cones), 0, 0.05, 'layoutDrill heading is still +x');


assert.strictEqual(formatAutoDistance(0.04), '0.1', 'a tiny positive auto distance shows 0.1 instead of 0');
assert.strictEqual(formatAutoDistance(0.049), '0.1');
assert.strictEqual(formatAutoDistance(0.05), '0.1');
assert.strictEqual(formatAutoDistance(0), '');
assert.strictEqual(formatAutoDistance(-1), '');
assert.ok(drillsSrc.indexOf('function distanceForCheck(seg)') !== -1, 'Fit and Save can use the measured auto-filled length');
assert.ok(drillsSrc.indexOf('distance: distanceForCheck(seg)') !== -1, 'saved checks use the measured auto-filled length');

// A closed triangle whose 1-decimal rounding drifts by more than 0.05 yards.
const closed = [
  { n: 1, x: 77.273429, y: 49.177317 },
  { n: 2, x: 84.273427, y: 49.177317 },
  { n: 3, x: 88.686944, y: 54.929124 }
];
const closedSegs = [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 1 }];
const closedExact = closedSegs.map(function (seg) {
  return G.distance(byN(closed, seg.from), byN(closed, seg.to), 'yd');
});
const closedRounded = closedExact.map(function (n) { return Math.round(n * 10) / 10; });
function closedLayout(values) {
  return G.fitDrill(closed, closedSegs.map(function (seg, i) {
    return { from: seg.from, to: seg.to, distance: values[i], distanceUnit: 'yd' };
  }), 'right');
}
assert.strictEqual(closedLayout(closedRounded).mismatch, true, 'rounded closed-return distances disagree with the drawn cones');
assert.strictEqual(closedLayout(closedExact).mismatch, false, 'measured closed-return distances match the drawn cones');
const manualWrong = closedRounded.slice();
manualWrong[2] = 4;
assert.strictEqual(closedLayout(manualWrong).mismatch, true, 'a manually typed impossible return still mismatches');

console.log('speed skills cone distance and save heading ok');
