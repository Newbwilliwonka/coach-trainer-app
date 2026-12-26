// Speed Skills grid: 180 by 95 meter usable field, 1 meter border, 182 by 97 meter outer grid.
// node tests/speed-skills-grid-180x95.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const M = G.METERS_PER_YARD;
function near(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps == null ? 0.001 : eps), (label || 'value') + ': ' + actual + ' vs ' + expected);
}
function byN(cones, n) {
  return cones.filter(function (cone) { return cone.n === n; })[0];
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
function assertCentered(cones, label) {
  var c = boxCenter(cones);
  var f = fieldCenter();
  near(c.x, f.x, 0.001, label + ' center x');
  near(c.y, f.y, 0.001, label + ' center y');
  assert.ok(cones.every(function (cone) { return G.inside(cone.x, cone.y); }), label + ' stays inside the field');
}

// Dimensions.
near(G.coneLimit('m').length, 180, 1e-9, 'usable length m');
near(G.coneLimit('m').width, 95, 1e-9, 'usable width m');
near(G.coneLimit('m').insetLength, 1, 1e-9, 'border m');
near(G.coneLimit('m').insetWidth, 1, 1e-9, 'border m width');
near(G.grid('m').length, 182, 1e-9, 'outer grid m length');
near(G.grid('m').width, 97, 1e-9, 'outer grid m width');

// A 180 m horizontal drill fits on Fit and on Save, and is centered.
const hCones = [{ n: 1, x: 10, y: 10 }, { n: 2, x: 30, y: 10 }];
const hSegs = [{ from: 1, to: 2, distance: 180, distanceUnit: 'm', event: '' }];
const hFit = G.fitDrill(hCones, hSegs, 'left');
assert.strictEqual(hFit.scaled, false, '180 m fits on Fit');
near(G.yardsBetween(byN(hFit.cones, 1), byN(hFit.cones, 2)) * M, 180, 0.001, '180 m length after Fit');
assertCentered(hFit.cones, '180 m Fit');
const hSave = G.layoutDrill(hCones, hSegs, 'left');
assert.strictEqual(hSave.scaled, false, '180 m fits on Save');
near(G.yardsBetween(byN(hSave.cones, 1), byN(hSave.cones, 2)) * M, 180, 0.001, '180 m length after Save');
assertCentered(hSave.cones, '180 m Save');

// A 95 m vertical drill fits on Fit and on Save, and is centered.
const vCones = [{ n: 1, x: 10, y: 10 }, { n: 2, x: 10, y: 30 }];
const vSegs = [{ from: 1, to: 2, distance: 95, distanceUnit: 'm', event: '' }];
const vFit = G.fitDrill(vCones, vSegs, 'left');
assert.strictEqual(vFit.scaled, false, '95 m fits on Fit');
near(G.yardsBetween(byN(vFit.cones, 1), byN(vFit.cones, 2)) * M, 95, 0.001, '95 m length after Fit');
assertCentered(vFit.cones, '95 m Fit');
const vSave = G.layoutDrill(vCones, vSegs, 'left');
assert.strictEqual(vSave.scaled, false, '95 m fits on Save');
near(G.yardsBetween(byN(vSave.cones, 1), byN(vSave.cones, 2)) * M, 95, 0.001, '95 m length after Save');
assertCentered(vSave.cones, '95 m Save');

// Too long or too wide does not fit. Fit leaves the drawn cones unchanged.
const longFit = G.fitDrill(hCones, [{ from: 1, to: 2, distance: 185, distanceUnit: 'm', event: '' }], 'left');
assert.strictEqual(longFit.scaled, true, '185 m does not fit on Fit');
assert.deepStrictEqual(longFit.cones, hCones);
const longSave = G.layoutDrill(hCones, [{ from: 1, to: 2, distance: 185, distanceUnit: 'm', event: '' }], 'left');
assert.strictEqual(longSave.scaled, true, '185 m does not fit on Save');
const tallFit = G.fitDrill(vCones, [{ from: 1, to: 2, distance: 100, distanceUnit: 'm', event: '' }], 'left');
assert.strictEqual(tallFit.scaled, true, '100 m does not fit on Fit');
assert.deepStrictEqual(tallFit.cones, vCones);
// Save turns the first lap horizontal, so a straight vertical line is laid out
// along the length. A 100 m leg across the width is what Save rejects.
const tallSave = G.layoutDrill(
  [{ n: 1, x: 10, y: 10 }, { n: 2, x: 30, y: 10 }, { n: 3, x: 30, y: 30 }],
  [
    { from: 1, to: 2, distance: 20, distanceUnit: 'm', event: '' },
    { from: 2, to: 3, distance: 100, distanceUnit: 'm', event: '', turn: 'right' }
  ],
  'left'
);
assert.strictEqual(tallSave.scaled, true, '100 m across the width does not fit on Save');

// Corner label: usable field in the selected unit.
const src = fs.readFileSync(path.join(__dirname, '..', 'drills.js'), 'utf8');
const start = src.indexOf('function gridCaption()');
const end = src.indexOf('function clampToField(');
assert.ok(start > 0 && end > start, 'gridCaption found');
const captionSrc = src.slice(start, end);
function caption(unit) {
  const fn = new Function('draft', 'math', captionSrc + '\nreturn gridCaption();');
  return fn(unit == null ? null : { unit: unit }, function () { return G; });
}
assert.strictEqual(caption('metric'), '180 × 95 m');
assert.strictEqual(caption('imperial'), '196.9 × 103.9 yd');
assert.strictEqual(caption(null), '196.9 × 103.9 yd');

// Existing saved drills used the old 120 by 53 1/3 yard field (x 1..121, y 5/6..54 1/6).
// Those spots are still inside the new field, so loading keeps them unchanged.
const box = G.bounds();
// The new 1 m border (1.094 yd) is a little wider than the old 1 yd / 5/6 yd
// border, so only a strip under 0.27 yd on the old left and bottom edges is
// outside the new usable field. Loading clamps that strip inward.
[[1.1, 1.1], [121, 5 / 6 + 0.3], [1.1, 55 - 5 / 6], [121, 55 - 5 / 6], [61, 27.5]].forEach(function (p) {
  assert.strictEqual(G.inside(p[0], p[1]), true, 'old saved spot ' + p.join(','));
});
assert.ok(box.maxX > 121 && box.maxY > 55 - 5 / 6);
assert.ok(box.minX - 1 < 0.1 && box.minY - 5 / 6 < 0.27);
const oldCones = [{ n: 1, x: 20, y: 15 }, { n: 2, x: 30, y: 15 }, { n: 3, x: 25, y: 15 + Math.sqrt(75) }];
const oldFit = G.fitDrill(oldCones, [
  { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: null, distanceUnit: 'yd', event: '' },
  { from: 3, to: 1, distance: null, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(oldFit.scaled, false);
assertCentered(oldFit.cones, 'older saved drill Fit');
near(G.yardsBetween(byN(oldFit.cones, 1), byN(oldFit.cones, 2)), 10, 0.001, 'older drill keeps 10 yd');

console.log('speed-skills-grid-180x95 tests passed');
