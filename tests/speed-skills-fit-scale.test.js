// Speed Skills Fit: scale typed distances, keep the drawn direction, center on the inner field.
// node tests/speed-skills-fit-scale.test.js
const assert = require('assert');
const G = require('../drill-math.js');

function near(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps == null ? 0.001 : eps), (label || 'value') + ': ' + actual + ' vs ' + expected);
}

function byN(cones, n) {
  return cones.filter(function (cone) { return cone.n === n; })[0];
}

function headingDeg(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
}

function boxCenter(cones) {
  var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  cones.forEach(function (cone) {
    minX = Math.min(minX, cone.x);
    maxX = Math.max(maxX, cone.x);
    minY = Math.min(minY, cone.y);
    maxY = Math.max(maxY, cone.y);
  });
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function fieldCenter() {
  var box = G.bounds();
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

const center = fieldCenter();
near(center.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.000001, 'field center x');
near(center.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.000001, 'field center y');
assert.strictEqual(typeof G.fitDrill, 'function');

// Metric: 10 m north, then 20 m east after a 90° right turn. Drawn off-center.
const metricCones = [
  { n: 1, x: 8, y: 6 },
  { n: 2, x: 8, y: 14 },
  { n: 3, x: 16, y: 14 }
];
const metricSegs = [
  { from: 1, to: 2, distance: 10, distanceUnit: 'm', event: '' },
  { from: 2, to: 3, distance: 20, distanceUnit: 'm', event: '' }
];
const metric = G.fitDrill(metricCones, metricSegs, 'left');
assert.strictEqual(metric.scaled, false);
assert.strictEqual(metric.mismatch, false);
const m1 = byN(metric.cones, 1);
const m2 = byN(metric.cones, 2);
const m3 = byN(metric.cones, 3);
near(G.yardsBetween(m1, m2), 10 / 0.9144, 0.001, '10 m');
near(G.yardsBetween(m2, m3), 20 / 0.9144, 0.001, '20 m');
near(headingDeg(m1, m2), 90, 0.01, 'metric keeps north');
near(headingDeg(m2, m3), 0, 0.01, 'metric second lap east');
assert.strictEqual(metric.segments[1].angle, 90);
assert.strictEqual(metric.segments[1].side, 'right');
const mc = boxCenter(metric.cones);
near(mc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'metric center x');
near(mc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'metric center y');
assert.ok(metric.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));

// Imperial yards.
const yardFit = G.fitDrill([
  { n: 1, x: 12, y: 10 },
  { n: 2, x: 22, y: 10 },
  { n: 3, x: 22, y: 16 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: 8, distanceUnit: 'yd', event: '' }
], 'right');
near(G.yardsBetween(byN(yardFit.cones, 1), byN(yardFit.cones, 2)), 15, 0.001, '15 yd');
near(G.yardsBetween(byN(yardFit.cones, 2), byN(yardFit.cones, 3)), 8, 0.001, '8 yd');
near(headingDeg(byN(yardFit.cones, 1), byN(yardFit.cones, 2)), 0, 0.01, 'yards keep east');
const yc = boxCenter(yardFit.cones);
near(yc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'yard center x');
near(yc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'yard center y');

// Imperial feet.
const feetFit = G.fitDrill([
  { n: 1, x: 14, y: 12 },
  { n: 2, x: 20, y: 12 }
], [
  { from: 1, to: 2, distance: 30, distanceUnit: 'ft', event: '' }
], 'left');
near(G.yardsBetween(byN(feetFit.cones, 1), byN(feetFit.cones, 2)), 10, 0.001, '30 ft');
near(headingDeg(byN(feetFit.cones, 1), byN(feetFit.cones, 2)), 0, 0.01, 'feet keep east');
const fc = boxCenter(feetFit.cones);
near(fc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'feet center x');
near(fc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'feet center y');

// Drawn direction: vertical north.
const north = G.fitDrill([
  { n: 1, x: 18, y: 8 },
  { n: 2, x: 18, y: 20 }
], [
  { from: 1, to: 2, distance: 12, distanceUnit: 'yd', event: '' }
], 'left');
near(headingDeg(byN(north.cones, 1), byN(north.cones, 2)), 90, 0.01, 'north');
near(byN(north.cones, 1).x, byN(north.cones, 2).x, 0.001, 'north x');
assert.ok(byN(north.cones, 2).y > byN(north.cones, 1).y);

// Diagonal 45°.
const diag = G.fitDrill([
  { n: 1, x: 10, y: 10 },
  { n: 2, x: 18, y: 18 }
], [
  { from: 1, to: 2, distance: 9, distanceUnit: 'yd', event: '' }
], 'left');
near(headingDeg(byN(diag.cones, 1), byN(diag.cones, 2)), 45, 0.01, 'diagonal');
near(G.yardsBetween(byN(diag.cones, 1), byN(diag.cones, 2)), 9, 0.001, 'diagonal length');

// Leftward 180°.
const west = G.fitDrill([
  { n: 1, x: 40, y: 16 },
  { n: 2, x: 22, y: 16 }
], [
  { from: 1, to: 2, distance: 11, distanceUnit: 'yd', event: '' }
], 'left');
near(Math.abs(headingDeg(byN(west.cones, 1), byN(west.cones, 2))), 180, 0.01, 'west');
assert.ok(byN(west.cones, 2).x < byN(west.cones, 1).x);
near(G.yardsBetween(byN(west.cones, 1), byN(west.cones, 2)), 11, 0.001, 'west length');

// Partial typed distances: typed lap scales, blank lap keeps drawn length.
const partialCones = [
  { n: 1, x: 9, y: 7 },
  { n: 2, x: 9, y: 13 },
  { n: 3, x: 17, y: 13 }
];
const partial = G.fitDrill(partialCones, [
  { from: 1, to: 2, distance: 10, distanceUnit: 'm', event: '' },
  { from: 2, to: 3, distance: null, distanceUnit: 'm', event: '' }
], 'left');
near(G.yardsBetween(byN(partial.cones, 1), byN(partial.cones, 2)), 10 / 0.9144, 0.001, 'typed lap');
near(G.yardsBetween(byN(partial.cones, 2), byN(partial.cones, 3)), G.yardsBetween(partialCones[1], partialCones[2]), 0.001, 'blank lap');
near(headingDeg(byN(partial.cones, 1), byN(partial.cones, 2)), 90, 0.01, 'partial north');
const pc = boxCenter(partial.cones);
near(pc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'partial center x');
near(pc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'partial center y');

// All blank: keep drawn lengths and center.
const blankCones = [
  { n: 1, x: 6, y: 5 },
  { n: 2, x: 14, y: 5 },
  { n: 3, x: 14, y: 11 }
];
const blank = G.fitDrill(blankCones, [
  { from: 1, to: 2, distance: null, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: null, distanceUnit: 'yd', event: '' }
], 'left');
near(G.yardsBetween(byN(blank.cones, 1), byN(blank.cones, 2)), 8, 0.001, 'blank first');
near(G.yardsBetween(byN(blank.cones, 2), byN(blank.cones, 3)), 6, 0.001, 'blank second');
near(headingDeg(byN(blank.cones, 1), byN(blank.cones, 2)), 0, 0.01, 'blank heading');
const bc = boxCenter(blank.cones);
near(bc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'blank center x');
near(bc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'blank center y');

// Single cone centered on the inner field.
const single = G.fitDrill([{ n: 1, x: 4, y: 3 }], [], 'right');
assert.strictEqual(single.cones.length, 1);
near(single.cones[0].x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'single x');
near(single.cones[0].y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'single y');
assert.strictEqual(single.scaled, false);
assert.strictEqual(single.mismatch, false);
assert.deepStrictEqual(single.segments, []);
assert.strictEqual(single.start, 'right');

// Empty cones.
const empty = G.fitDrill([], [], 'left');
assert.deepStrictEqual(empty, { cones: [], segments: [], start: 'left', scaled: false, mismatch: false });

// Several cones with no laps: center the drawn group, keep spacing.
const noLaps = G.fitDrill([
  { n: 1, x: 5, y: 4 },
  { n: 2, x: 11, y: 8 }
], [], 'left');
near(G.yardsBetween(noLaps.cones[0], noLaps.cones[1]), Math.hypot(6, 4), 0.001, 'no laps spacing');
const nc = boxCenter(noLaps.cones);
near(nc.x, (G.bounds().minX + G.bounds().maxX) / 2, 0.001, 'no laps center x');
near(nc.y, (G.bounds().minY + G.bounds().maxY) / 2, 0.001, 'no laps center y');
assert.deepStrictEqual(noLaps.segments, []);

// Oversized drill returns scaled and leaves the drawn cones alone.
const drawnHuge = [
  { n: 1, x: 10, y: 12 },
  { n: 2, x: 18, y: 12 }
];
const huge = G.fitDrill(drawnHuge, [
  { from: 1, to: 2, distance: 200, distanceUnit: 'm', event: '' }
], 'left');
assert.strictEqual(huge.scaled, true);
assert.strictEqual(huge.cones[0].x, 10);
assert.strictEqual(huge.cones[0].y, 12);
assert.strictEqual(huge.cones[1].x, 18);
assert.strictEqual(huge.cones[1].y, 12);
near(G.yardsBetween(huge.cones[0], huge.cones[1]), 8, 0.001, 'oversized unchanged');

// Return lap with a typed distance that does not match the cones.
const badReturn = G.fitDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 40, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(badReturn.mismatch, true);

// Blank return lap does not count as a mismatch.
const blankReturn = G.fitDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: null, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(blankReturn.mismatch, false);
assert.strictEqual(blankReturn.scaled, false);
near(G.yardsBetween(byN(blankReturn.cones, 1), byN(blankReturn.cones, 2)), 15, 0.001, 'blank return length');

// Matching typed return is fine.
const goodReturn = G.fitDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 15, distanceUnit: 'yd', event: '' }
], 'right');
assert.strictEqual(goodReturn.mismatch, false);
near(G.yardsBetween(byN(goodReturn.cones, 1), byN(goodReturn.cones, 2)), 15, 0.001, 'good return');

// Coincident first lap returns null.
assert.strictEqual(G.fitDrill([
  { n: 1, x: 10, y: 10 },
  { n: 2, x: 10, y: 10 }
], [
  { from: 1, to: 2, distance: 5, distanceUnit: 'yd', event: '' }
], 'left'), null);

// Existing layoutDrill behavior is unchanged: first lap still runs along +x, and oversized drills still shrink.
const ell = G.layoutDrill([
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 },
  { n: 3, x: 40, y: 40 }
], [
  { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: 5, distanceUnit: 'yd', event: 'cut' }
], 'left');
assert.strictEqual(ell.scaled, false);
near(headingDeg(byN(ell.cones, 1), byN(ell.cones, 2)), 0, 0.01, 'save still points right');
near(G.yardsBetween(byN(ell.cones, 1), byN(ell.cones, 2)), 10, 0.001, 'save first lap');
near(G.yardsBetween(byN(ell.cones, 2), byN(ell.cones, 3)), 5, 0.001, 'save second lap');
assert.strictEqual(ell.segments[1].angle, 90);
assert.strictEqual(ell.segments[1].side, 'left');

const savedHuge = G.layoutDrill([
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 }
], [
  { from: 1, to: 2, distance: 200, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(savedHuge.scaled, true);
assert.ok(savedHuge.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));
assert.ok(G.yardsBetween(savedHuge.cones[0], savedHuge.cones[1]) < G.LIMIT_LENGTH_YD + 0.01);

console.log('speed-skills-fit-scale tests passed');
