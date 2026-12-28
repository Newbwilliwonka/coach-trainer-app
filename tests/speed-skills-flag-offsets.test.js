// Flag offset clamp, rotate, flip reflection, and Play/Run rendering math.
// node tests/speed-skills-flag-offsets.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const root = path.join(__dirname, '..');
const drillsSrc = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261228033000_speed_skills_flag_offsets.sql'), 'utf8');

function near(actual, expected, eps, label) {
  assert.ok(Math.abs(actual - expected) <= (eps == null ? 1e-9 : eps), (label || 'value') + ': ' + actual + ' vs ' + expected);
}

assert.strictEqual(G.FLAG_RADIUS, 2);
assert.deepStrictEqual(G.clampFlagOffset(0, 0), { dx: 0, dy: 0 });
assert.deepStrictEqual(G.cloneFlagOffset({ dx: 0, dy: 0 }), null);
assert.deepStrictEqual(G.cloneFlagOffset({ dx: -0, dy: -0 }), null);
assert.strictEqual(Object.is(G.clampFlagOffset(-0, 0).dx, 0), true, 'normalize -0');

const inside = G.clampFlagOffset(1.23456789, -0.5);
assert.strictEqual(inside.dx, 1.234568);
assert.strictEqual(inside.dy, -0.5);

const edge = G.clampFlagOffset(2, 0);
assert.deepStrictEqual(edge, { dx: 2, dy: 0 });
const outside = G.clampFlagOffset(3, 4);
near(Math.hypot(outside.dx, outside.dy), 2, 1e-6, 'clamp to radius 2');
near(outside.dx / outside.dy, 3 / 4, 1e-6, 'clamp keeps direction');

const rounded = G.clampFlagOffset(1.414213562, 1.414213562);
assert.ok(Math.hypot(rounded.dx, rounded.dy) <= 2.000001, 'rounded offset stays inside radius');
assert.strictEqual(String(rounded.dx).split('.')[1].length <= 6, true);

const cloned = G.cloneFlagOffset({ dx: 0.25, dy: -0.5 });
cloned.dx = 9;
assert.deepStrictEqual(G.cloneFlagOffset({ dx: 0.25, dy: -0.5 }), { dx: 0.25, dy: -0.5 }, 'clone is independent');

assert.deepStrictEqual(G.rotateFlagOffset({ dx: 1, dy: 0 }, 'left'), { dx: 0, dy: 1 });
assert.deepStrictEqual(G.rotateFlagOffset({ dx: 1, dy: 0 }, 'right'), { dx: 0, dy: -1 });
assert.deepStrictEqual(G.rotateFlagOffset({ dx: 0, dy: 1 }, 'left'), { dx: -1, dy: 0 });
assert.strictEqual(G.rotateFlagOffset(null, 'left'), null);

// Horizontal leg: left/right is world y. Blind dx = -dx would leave (0, 1) unchanged.
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0, dy: 1 }, { x: 1, y: 0 }), { dx: 0, dy: -1 });
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 1, dy: 0 }, { x: 1, y: 0 }), { dx: 1, dy: 0 });
// After a 90° rotate the first leg runs north, so reflection is across x.
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 1, dy: 0 }, { x: 0, y: 1 }), { dx: -1, dy: 0 });
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0, dy: 1 }, { x: 0, y: 1 }), { dx: 0, dy: 1 });
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0.4, dy: 0.7 }, { x: 1, y: 0 }), { dx: 0.4, dy: -0.7 });
assert.notDeepStrictEqual(
  G.reflectFlagOffset({ dx: 0.4, dy: 0.7 }, { x: 1, y: 0 }),
  { dx: -0.4, dy: 0.7 },
  'flip is not a blind dx negation'
);

const tee = [
  { n: 1, x: 40, y: 40 },
  { n: 2, x: 70, y: 40 },
  { n: 3, x: 70, y: 55 }
];
const plan = G.runnerPlan(tee, 'right', null, 10);
assert.ok(plan.startFlag && plan.finishFlag, 'default flags exist');
const shifted = G.applyFlagOffsets(plan, { dx: 1, dy: 0.5 }, { dx: -0.25, dy: 0 }, 10, false);
assert.strictEqual(shifted.startFlag.x, plan.startFlag.x + 10);
assert.strictEqual(shifted.startFlag.y, plan.startFlag.y + 5);
assert.strictEqual(shifted.finishFlag.x, plan.finishFlag.x - 2.5);
assert.strictEqual(shifted.startFlagAnchor.x, plan.startFlag.x, 'anchor stays on the default spot');
assert.notStrictEqual(shifted.startFlag, plan.startFlag, 'shifted flag is a clone');
shifted.startFlag.x = 0;
assert.strictEqual(plan.startFlag.x !== 0, true, 'source plan is not aliased');

const screen = G.applyFlagOffsets(plan, { dx: 1, dy: 1 }, null, 8, true);
assert.strictEqual(screen.startFlag.x, plan.startFlag.x + 8);
assert.strictEqual(screen.startFlag.y, plan.startFlag.y - 8, 'screen y grows downward');
assert.strictEqual(screen.finishFlag.x, plan.finishFlag.x, 'missing finish offset leaves the finish flag');

const fromPoint = G.flagOffsetFromPoint({ x: 10, y: 20 }, { x: 20, y: 10 }, 10, true);
assert.deepStrictEqual(fromPoint, { dx: 1, dy: 1 });
const clampedPoint = G.flagOffsetFromPoint({ x: 0, y: 0 }, { x: 50, y: 0 }, 10, true);
near(Math.hypot(clampedPoint.dx, clampedPoint.dy), 2, 1e-9, 'drag clamp');

assert.strictEqual(G.flagUnitYards('imperial'), 1);
near(G.flagUnitYards('metric'), 1 / G.METERS_PER_YARD, 1e-12, 'metric unit is one meter');

// Deleting a lap still leaves a valid two-cone path and default flag anchors.
const afterDelete = G.deleteLap(tee, [
  { from: 1, to: 2, distance: 30, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: 15, distanceUnit: 'yd', event: '' }
], 1);
assert.ok(afterDelete.segments.length >= 1, 'delete keeps a remaining lap');
const remainPts = [afterDelete.cones.filter(function (c) { return c.n === afterDelete.segments[0].from; })[0]];
afterDelete.segments.forEach(function (seg) {
  remainPts.push(afterDelete.cones.filter(function (c) { return c.n === seg.to; })[0]);
});
const remainPlan = G.applyFlagOffsets(G.runnerPlan(remainPts, 'right', null, 10), { dx: 0.5, dy: 0 }, { dx: 0, dy: 0.5 }, 10, false);
assert.ok(remainPlan.startFlag && remainPlan.finishFlag, 'flags still place after delete');
assert.ok(remainPlan.startFlagAnchor && remainPlan.finishFlagAnchor, 'anchors still compute after delete');

assert.ok(drillsSrc.indexOf("id=\"drill-flip\"") !== -1, 'Flip button is on the Fit bar');
assert.ok(drillsSrc.indexOf('aria-label="Flip start side"') !== -1, 'Flip accessible name');
assert.ok(drillsSrc.indexOf('drill-start-side') === -1, 'Start side button removed');
assert.ok(drillsSrc.indexOf('Start flag') !== -1 && drillsSrc.indexOf('Finish flag') !== -1);
assert.ok(drillsSrc.indexOf('cloneFlagOffset(draft.startFlag)') !== -1, 'save clones start offset');
assert.ok(drillsSrc.indexOf('if (savedStart) payload.data.startFlag = savedStart;') !== -1, 'zero start offset omitted');
assert.ok(drillsSrc.indexOf('if (savedFinish) payload.data.finishFlag = savedFinish;') !== -1, 'zero finish offset omitted');
assert.ok(drillsSrc.indexOf('applyFlagOffsets') !== -1, 'setup applies saved offsets');
assert.ok(sql.indexOf("new.data - 'start' - 'word' - 'startFlag' - 'finishFlag'") !== -1);
assert.ok(sql.indexOf('Move that flag closer to its spot.') !== -1);


// Bent L-shape Flip: the whole drill mirrors across leg 1 (startDir = (1, 0)),
// so an adjusted finish flag (0, +1) must become (0, -1), not stay (0, +1).
const lShapeStartDir = { x: 1, y: 0 };
const lShapeFinishDir = { x: 0, y: 1 };
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0, dy: 1 }, lShapeStartDir), { dx: 0, dy: -1 }, 'L-shape finish flag mirrors across startDir');
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0, dy: 1 }, lShapeFinishDir), { dx: 0, dy: 1 }, 'mirroring across the last leg would leave it unchanged');
assert.deepStrictEqual(G.reflectFlagOffset({ dx: 0.5, dy: 0.75 }, lShapeStartDir), { dx: 0.5, dy: -0.75 }, 'L-shape start flag mirrors across startDir');
const flipStart = drillsSrc.indexOf("if (t.id === 'drill-flip') {");
const flipEnd = drillsSrc.indexOf("if (t.id === 'drill-replay')", flipStart);
assert.ok(flipStart !== -1 && flipEnd > flipStart, 'flip handler found');
const flipSrc = drillsSrc.slice(flipStart, flipEnd);
assert.ok(flipSrc.indexOf('draft.startFlag = math().reflectFlagOffset(draft.startFlag, startDir);') !== -1, 'start flag reflects across startDir');
assert.ok(flipSrc.indexOf('draft.finishFlag = math().reflectFlagOffset(draft.finishFlag, startDir);') !== -1, 'finish flag reflects across startDir');
assert.ok(flipSrc.indexOf('finishDir') === -1, 'finish flag is not reflected across the last leg');
assert.ok(flipSrc.indexOf('startDir = { x: 1, y: 0 };') !== -1, 'missing start direction falls back to horizontal');

// A failed Rotate must not turn the flag offsets while the cones stay put.
const rotStart = drillsSrc.indexOf("if (t.id === 'drill-fit-apply' || t.id === 'drill-rotate-left' || t.id === 'drill-rotate-right') {");
const rotEnd = drillsSrc.indexOf("if (t.id === 'drill-save')", rotStart);
assert.ok(rotStart !== -1 && rotEnd > rotStart, 'rotate handler found');
const rotSrc = drillsSrc.slice(rotStart, rotEnd);
const startRotAt = rotSrc.indexOf('draft.startFlag = math().rotateFlagOffset(draft.startFlag, turn);');
const finishRotAt = rotSrc.indexOf('draft.finishFlag = math().rotateFlagOffset(draft.finishFlag, turn);');
const notLaidAt = rotSrc.indexOf("if (!laid) return fail('Move the cones apart.');");
const mismatchAt = rotSrc.indexOf("if (laid.mismatch) return fail('That return does not match the cones.');");
const scaledAt = rotSrc.indexOf("if (laid.scaled) return fail('That drill does not fit on the field.');");
const conesAt = rotSrc.indexOf('draft.cones.forEach(function (cone) {');
assert.ok(startRotAt !== -1 && finishRotAt !== -1, 'rotate turns both flag offsets');
assert.ok(notLaidAt !== -1 && mismatchAt !== -1 && scaledAt !== -1 && conesAt !== -1, 'rotate failure checks found');
assert.ok(startRotAt > notLaidAt && finishRotAt > notLaidAt, 'failed rotate (!laid) leaves flag offsets unchanged');
assert.ok(startRotAt > mismatchAt && finishRotAt > mismatchAt, 'mismatched rotate leaves flag offsets unchanged');
assert.ok(startRotAt > scaledAt && finishRotAt > scaledAt, 'rotate that does not fit leaves flag offsets unchanged');
assert.ok(startRotAt < conesAt && finishRotAt < conesAt, 'flag offsets turn together with the cones');

// Unit switch rescales flag offsets so a flag keeps its real distance from its spot.
const unitStart = drillsSrc.indexOf('function setUnit(next) {');
const unitEnd = drillsSrc.indexOf('function onClick(e) {', unitStart);
assert.ok(unitStart !== -1 && unitEnd > unitStart, 'setUnit found');
const unitSrc = drillsSrc.slice(unitStart, unitEnd);
assert.ok(unitSrc.indexOf('math().flagUnitYards(prevUnit) / math().flagUnitYards(next)') !== -1, 'unit switch scales by flag square size');
assert.ok(unitSrc.indexOf('draft.startFlag = math().cloneFlagOffset({ dx: draft.startFlag.dx * scale') !== -1, 'unit switch rescales start offset');
assert.ok(unitSrc.indexOf('draft.finishFlag = math().cloneFlagOffset({ dx: draft.finishFlag.dx * scale') !== -1, 'unit switch rescales finish offset');
assert.ok(unitSrc.indexOf('draft.unit = next;') > unitSrc.indexOf('var prevUnit'), 'previous unit captured before switching');
const toMetric = G.flagUnitYards('imperial') / G.flagUnitYards('metric');
const toYard = G.flagUnitYards('metric') / G.flagUnitYards('imperial');
near(toMetric, G.METERS_PER_YARD, 1e-12, 'Yard -> Meter scale');
near(toYard, 1 / G.METERS_PER_YARD, 1e-12, 'Meter -> Yard scale');
const edgeMetric = G.cloneFlagOffset({ dx: 0, dy: 2 * toYard });
assert.deepStrictEqual(edgeMetric, { dx: 0, dy: 2 }, 'Meter edge offset clamps to radius 2 in Yard');

// Start flag anchor falls back to the drawn start flag when cones exist but no lap does.
assert.ok(drillsSrc.indexOf('function flagAnchorFor(kind, plan) {') !== -1, 'flag anchor helper exists');
assert.ok(drillsSrc.indexOf('var anchor = flagAnchorFor(flagAdjust, plan);') !== -1, 'radius and drag use the anchor helper');
assert.strictEqual(drillsSrc.split('var anchor = flagAnchorFor(flagAdjust, plan);').length - 1, 2, 'radius and drag both use the anchor helper');

// A no-op button that ended flag adjustment still repaints to clear the hint.
assert.ok(drillsSrc.indexOf('function repaintClearedFlagHint(hideFlagHint) {') !== -1, 'stale flag hint repaint helper exists');
assert.ok(drillsSrc.indexOf('setUnit(t.dataset.unit);\n      repaintClearedFlagHint(hideFlagHint);') !== -1, 'unit tap repaints a cleared flag hint');
assert.ok(drillsSrc.indexOf('setWord(t.dataset.word);\n      repaintClearedFlagHint(hideFlagHint);') !== -1, 'Lap/Leg tap repaints a cleared flag hint');

// Bugbot round 2: the no-lap Start flag preview uses the same grid square as the route plan.
(function () {
  const cone = { n: 1, x: 120, y: 200 };
  const next = { n: 2, x: 120, y: 90 };
  [12, 18.5, 24, 31, 40].forEach(function (square) {
    ['left', 'right'].forEach(function (side) {
      const preview = G.startFlagAt(cone, next, side, square);
      const route = G.runnerPlan([cone, next], side, null, square).startFlag;
      near(preview.x, route.x, 1e-9, 'startFlagAt x matches runnerPlan square ' + square + ' ' + side);
      near(preview.y, route.y, 1e-9, 'startFlagAt y matches runnerPlan square ' + square + ' ' + side);
      const oneCone = G.startFlagAt(cone, null, side, square);
      const oneRoute = G.runnerPlan([cone, { n: 0, x: cone.x + 40, y: cone.y }], side, null, square).startFlag;
      near(oneCone.x, oneRoute.x, 1e-9, 'one-cone startFlagAt x matches square ' + square);
      near(oneCone.y, oneRoute.y, 1e-9, 'one-cone startFlagAt y matches square ' + square);
    });
  });
  const small = G.startFlagAt(cone, next, 'right', 12);
  const big = G.startFlagAt(cone, next, 'right', 40);
  assert.ok(Math.hypot(small.x - big.x, small.y - big.y) > 1, 'startFlagAt changes with squareSize');
  const legacy = G.startFlagAt(cone, next, 'right');
  const def = G.startFlagAt(cone, next, 'right', 24);
  near(legacy.x, def.x, 1e-9, '3-arg startFlagAt still uses 24px square');
  near(legacy.y, def.y, 1e-9, '3-arg startFlagAt still uses 24px square');
  assert.strictEqual(drillsSrc.split('math().startFlagAt(base, next, draft.start, gridSquarePx())').length - 1, 2, 'placeFlag and flagAnchorFor pass gridSquarePx()');
  assert.ok(drillsSrc.indexOf('var chosenStart = chosenNoLapStartFlag();\n    draft.cones.push(') !== -1, 'placing a cone captures a no-lap Start flag spot first');
  assert.ok(drillsSrc.indexOf('var chosenStart = chosenNoLapStartFlag();\n    if (nextCones)') !== -1, 'applyRoute captures a no-lap Start flag spot first');
})();

console.log('speed skills flag offsets ok');
