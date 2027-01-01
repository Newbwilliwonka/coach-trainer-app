// Cone turns and yard / foot / meter scale. No DOM and no database.
// node tests/drill-math.test.js
const assert = require('assert');
const G = require('../drill-math.js');

const M_PER_YD = 0.9144;
function nearDim(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-9, label + ': ' + actual + ' vs ' + expected);
}
nearDim(G.GRID_LENGTH_YD, 182 / M_PER_YD, 'grid length');
nearDim(G.GRID_WIDTH_YD, 97 / M_PER_YD, 'grid width');
nearDim(G.LIMIT_LENGTH_YD, 180 / M_PER_YD, 'usable length');
nearDim(G.LIMIT_WIDTH_YD, 95 / M_PER_YD, 'usable width');
nearDim(G.INSET_LENGTH_YD, 1 / M_PER_YD, 'inset length');
nearDim(G.INSET_WIDTH_YD, 1 / M_PER_YD, 'inset width');
assert.strictEqual(G.METERS_PER_YARD, 0.9144);
assert.strictEqual(G.FEET_PER_YARD, 3);

assert.strictEqual(G.convert(1, 'yd', 'ft'), 3);
assert.strictEqual(G.convert(3, 'ft', 'yd'), 1);
assert.strictEqual(G.convert(1, 'yd', 'm'), 0.9144);
assert.strictEqual(G.convert(0.9144, 'm', 'yd'), 1);
assert.strictEqual(G.convert(1, 'ft', 'm'), 0.3048);
assert.strictEqual(G.convert(10, 'm', 'yd'), 10 / 0.9144);
assert.strictEqual(G.convert(122, 'yd', 'ft'), 366);
assert.strictEqual(G.convert(55, 'yd', 'ft'), 165);
assert.strictEqual(G.convert(120, 'yd', 'm'), 109.728);
assert.strictEqual(G.convert(160 / 3, 'yd', 'ft'), 160);
assert.strictEqual(G.convert(160 / 3, 'yd', 'm'), 48.768);
assert.strictEqual(G.convert(1, 'yd', 'yards'), null);
assert.strictEqual(G.convert('10', 'yd', 'ft'), null);

const yards = G.grid('yd');
const feet = G.grid('ft');
const meters = G.grid('m');
nearDim(yards.length, 182 / M_PER_YD, 'grid yd length');
nearDim(yards.width, 97 / M_PER_YD, 'grid yd width');
nearDim(feet.length, (182 / M_PER_YD) * 3, 'grid ft length');
nearDim(feet.width, (97 / M_PER_YD) * 3, 'grid ft width');
nearDim(meters.length, 182, 'grid m length');
nearDim(meters.width, 97, 'grid m width');

const limit = G.coneLimit('yd');
nearDim(limit.length, 180 / M_PER_YD, 'limit yd length');
nearDim(limit.width, 95 / M_PER_YD, 'limit yd width');
nearDim(limit.insetLength, 1 / M_PER_YD, 'limit inset length');
nearDim(limit.insetWidth, 1 / M_PER_YD, 'limit inset width');
nearDim(G.coneLimit('m').length, 180, 'limit m length');
nearDim(G.coneLimit('m').width, 95, 'limit m width');
nearDim(G.coneLimit('ft').width, (95 / M_PER_YD) * 3, 'limit ft width');

const box = G.bounds();
nearDim(box.minX, 1 / M_PER_YD, 'minX');
nearDim(box.maxX, 181 / M_PER_YD, 'maxX');
nearDim(box.minY, 1 / M_PER_YD, 'minY');
nearDim(box.maxY, 96 / M_PER_YD, 'maxY');
nearDim((box.minX + box.maxX) / 2, 91 / M_PER_YD, 'center x');
nearDim((box.minY + box.maxY) / 2, 48.5 / M_PER_YD, 'center y');
nearDim(box.maxX - box.minX, 180 / M_PER_YD, 'usable span x');
nearDim(box.maxY - box.minY, 95 / M_PER_YD, 'usable span y');
assert.strictEqual(G.inside(box.minX, box.minY), true);
assert.strictEqual(G.inside(box.maxX, box.maxY), true);
assert.strictEqual(G.inside((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2), true);
assert.strictEqual(G.inside(box.minX - 0.01, (box.minY + box.maxY) / 2), false);
assert.strictEqual(G.inside(G.GRID_LENGTH_YD, (box.minY + box.maxY) / 2), false);
assert.strictEqual(G.inside((box.minX + box.maxX) / 2, 0), false);
assert.strictEqual(G.inside((box.minX + box.maxX) / 2, G.GRID_WIDTH_YD), false);

const a = { x: 0, y: 0 };
const b = { x: 10, y: 0 };
const straight = { x: 20, y: 0 };
const left = { x: 10, y: 10 };
const right = { x: 10, y: -10 };
assert.deepStrictEqual(G.turn(a, b, straight), { degrees: 0, side: null });
assert.deepStrictEqual(G.turn(a, b, left), { degrees: 90, side: 'left' });
assert.deepStrictEqual(G.turn(a, b, right), { degrees: 90, side: 'right' });
assert.deepStrictEqual(G.turn(a, b, a), { degrees: 180, side: null });
assert.deepStrictEqual(G.turn(a, a, b), { degrees: null, side: null });
assert.strictEqual(G.yardsBetween(a, b), 10);
assert.strictEqual(G.distance(a, b, 'ft'), 30);
assert.strictEqual(G.distance(a, b, 'm'), 9.144);

// 2 to 3, then 3 back to 2, are two corners. The return is a turnaround.
const path = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnsAlong(path), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: null }
]);

const fit = G.scale(G.GRID_LENGTH_YD * 10, G.GRID_WIDTH_YD * 10);
assert.strictEqual(fit.pxPerYard, 10);
nearDim(fit.lengthPx, G.GRID_LENGTH_YD * 10, 'fit length px');
nearDim(fit.widthPx, G.GRID_WIDTH_YD * 10, 'fit width px');
const narrow = G.scale(G.GRID_LENGTH_YD * 5, G.GRID_WIDTH_YD * 10);
assert.strictEqual(narrow.pxPerYard, 5);
nearDim(narrow.lengthPx, G.GRID_LENGTH_YD * 5, 'narrow length px');
nearDim(narrow.widthPx, G.GRID_WIDTH_YD * 5, 'narrow width px');
assert.deepStrictEqual(G.toPixels(10, 4, fit.pxPerYard), { x: 100, y: 40 });
assert.strictEqual(G.scale(0, 100), null);
assert.strictEqual(G.toPixels(1, 1, 0), null);

// A 180 keeps a side. The start side is the first turnaround. The next one flips.
const around = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnSides(around, 'left'), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: 'left' }
]);
assert.deepStrictEqual(G.turnSides(around, 'right'), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: 'right' }
]);
const shuttle = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 0, y: 0 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnSides(shuttle, 'left'), [
  { degrees: 180, side: 'left' },
  { degrees: 180, side: 'right' }
]);
assert.deepStrictEqual(G.turnSides(shuttle, 'right'), [
  { degrees: 180, side: 'right' },
  { degrees: 180, side: 'left' }
]);
assert.deepStrictEqual(G.turnSides([
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 20, y: 0 }
], 'right'), [
  { degrees: 0, side: null }
]);
assert.strictEqual(G.startFromSegments([
  { angle: 0, side: null },
  { angle: 180, side: 'right' }
]), 'right');
assert.strictEqual(G.startFromSegments([
  { angle: 180, side: 'left' },
  { angle: 180, side: 'right' }
]), 'left');
assert.strictEqual(G.startFromSegments([{ angle: 90, side: 'left' }]), 'left');

assert.strictEqual(G.editedName('Pro agility', 'Pro agility'), 'Pro agility (edited)');
assert.strictEqual(G.editedName('Pro agility', '  Pro agility  '), 'Pro agility (edited)');
assert.strictEqual(G.editedName('Pro agility', 'Shuttle'), 'Shuttle');
assert.strictEqual(G.editedName('Pro agility (edited)', 'Pro agility (edited)'), 'Pro agility (edited) (edited)');
assert.strictEqual(G.editedName('A'.repeat(80), 'A'.repeat(80)).length, 80);
assert.ok(G.editedName('A'.repeat(80), 'A'.repeat(80)).endsWith(' (edited)'));
assert.strictEqual(G.editedName('Shuttle', 'Lane'), 'Lane');

const ell = G.fitDrill([
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 },
  { n: 3, x: 40, y: 40 }
], [
  { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: 5, distanceUnit: 'yd', event: 'cut' }
], 'left');
assert.strictEqual(ell.scaled, false);
assert.strictEqual(ell.start, 'left');
assert.strictEqual(ell.segments[0].angle, 0);
assert.strictEqual(ell.segments[0].side, null);
assert.strictEqual(ell.segments[1].angle, 90);
assert.strictEqual(ell.segments[1].side, 'left');
assert.strictEqual(ell.segments[1].event, 'cut');
const remembered = G.annotateSegments(ell.cones, [
  { from: ell.segments[0].from, to: ell.segments[0].to, distance: ell.segments[0].distance, distanceUnit: 'yd', event: '', move: 'shuffle', turn: 'auto' },
  { from: ell.segments[1].from, to: ell.segments[1].to, distance: ell.segments[1].distance, distanceUnit: 'yd', event: '', move: 'backpedal', turn: 'left' }
], 'left');
assert.strictEqual(remembered[0].move, 'shuffle');
assert.strictEqual(remembered[0].turn, 'auto');
assert.strictEqual(remembered[1].move, 'backpedal');
assert.strictEqual(remembered[1].turn, 'left');
const legacy = G.annotateSegments(ell.cones, [
  { from: ell.segments[0].from, to: ell.segments[0].to, distance: ell.segments[0].distance, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(legacy[0].move, undefined);
assert.strictEqual(legacy[0].turn, undefined);
const c1 = ell.cones[0];
const c2 = ell.cones[1];
const c3 = ell.cones[2];
assert.ok(Math.abs(G.yardsBetween(c1, c2) - 10) < 0.001);
assert.ok(Math.abs(G.yardsBetween(c2, c3) - 5) < 0.001);
assert.ok((c2.x - c1.x) * (c3.y - c2.y) - (c2.y - c1.y) * (c3.x - c2.x) > 0);
assert.ok(ell.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));

const back = G.fitDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 },
  { n: 3, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 15, distanceUnit: 'yd', event: '' }
], 'right');
assert.strictEqual(back.segments[1].angle, 180);
assert.strictEqual(back.segments[1].side, 'right');
assert.strictEqual(back.mismatch, false);
assert.ok(Math.abs(G.yardsBetween(back.cones[0], back.cones[1]) - 15) < 0.001);
const longReturn = G.fitDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 40, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(longReturn.mismatch, true);
assert.ok(Math.abs(G.yardsBetween(longReturn.cones[0], longReturn.cones[1]) - 15) < 0.001);

const hugeDrawn = [
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 }
];
const huge = G.fitDrill(hugeDrawn, [
  { from: 1, to: 2, distance: 200, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(huge.scaled, true);
assert.deepStrictEqual(huge.cones, hugeDrawn);

const shape = G.coneShape();
assert.strictEqual(shape.oldWidth, 18);
assert.strictEqual(shape.oldHeight, 20);
assert.strictEqual(shape.width, 11);
assert.strictEqual(shape.height, 12);

// Screen space, y down. A -> B -> A comes straight back. A -> B -> C turns.
assert.strictEqual(G.runnerPlan([
  { n: 1, x: 0, y: 0 },
  { n: 2, x: 10, y: 0 },
  { n: 1, x: 0, y: 0 }
], 'right').turns[1].kind, 'back');
assert.strictEqual(G.runnerPlan([
  { n: 2, x: 0, y: 0 },
  { n: 3, x: 10, y: 0 },
  { n: 2, x: 0, y: 0 }
], 'right').turns[1].kind, 'back');
assert.strictEqual(G.runnerPlan([
  { n: 1, x: 0, y: 40 },
  { n: 2, x: 40, y: 40 },
  { n: 3, x: 40, y: 80 }
], 'right').turns[1].kind, 'right');
assert.strictEqual(G.runnerPlan([
  { n: 3, x: 40, y: 80 },
  { n: 2, x: 40, y: 40 },
  { n: 4, x: 80, y: 40 }
], 'right').turns[1].kind, 'right');
assert.strictEqual(G.runnerPlan([
  { n: 1, x: 0, y: 40 },
  { n: 2, x: 40, y: 40 },
  { n: 3, x: 80, y: 40 }
], 'right').turns[1].degrees, 0);
const shuttlePts = [
  { n: 1, x: 40, y: 80 },
  { n: 2, x: 140, y: 80 },
  { n: 3, x: 90, y: 20 },
  { n: 2, x: 140, y: 80 },
  { n: 4, x: 180, y: 50 }
];
const shuttleTurns = G.runnerPlan(shuttlePts, 'right').turns;
assert.strictEqual(shuttleTurns[1].kind, 'left');
assert.strictEqual(shuttleTurns[2].kind, 'back');
assert.strictEqual(shuttleTurns[3].kind, 'left');
const teePts = [
  { n: 1, x: 150, y: 180 },
  { n: 2, x: 50, y: 180 },
  { n: 1, x: 150, y: 180 },
  { n: 3, x: 250, y: 180 },
  { n: 1, x: 150, y: 180 }
];
const teeTurns = G.runnerPlan(teePts, 'right').turns;
assert.strictEqual(teeTurns[1].kind, 'back');
assert.strictEqual(teeTurns[2].degrees, 0);
assert.strictEqual(teeTurns[3].kind, 'back');

function assertRouteClear(points, start) {
  ['left', 'right'].forEach(function (side) {
    const plan = G.runnerPlan(points, side || start, null, 28);
    assert.ok(plan.lane.length > 1, 'route has a line');
    plan.lane.forEach(function (pt, index) {
      if (!plan.lane[index + 1]) return;
      points.forEach(function (cone) {
        assert.strictEqual(G.segmentHitsLowerHalf(pt, plan.lane[index + 1], cone), false);
      });
    });
  });
}
// Screen space, y down. Separated enough that the triangles do not overlap.
assertRouteClear([
  { n: 1, x: 70, y: 150 },
  { n: 2, x: 190, y: 150 },
  { n: 3, x: 130, y: 70 },
  { n: 2, x: 190, y: 150 },
  { n: 4, x: 250, y: 110 }
], 'left');
assertRouteClear([
  { n: 1, x: 150, y: 120 },
  { n: 2, x: 60, y: 120 },
  { n: 1, x: 150, y: 120 },
  { n: 3, x: 240, y: 120 },
  { n: 1, x: 150, y: 120 }
], 'left');
assertRouteClear([{ n: 1, x: 140, y: 190 }, { n: 2, x: 140, y: 70 }], 'left');
assertRouteClear([{ n: 1, x: 220, y: 180 }, { n: 2, x: 80, y: 60 }], 'left');
assertRouteClear([{ n: 1, x: 230, y: 120 }, { n: 2, x: 70, y: 120 }], 'left');
assertRouteClear([{ n: 1, x: 70, y: 120 }, { n: 2, x: 230, y: 120 }], 'left');
assertRouteClear([{ n: 1, x: 140, y: 70 }, { n: 2, x: 140, y: 190 }], 'left');

function assertFlagClear(cone, next, side) {
  const plan = G.runnerPlan([cone, next], side, null, 28);
  const flag = plan.startFlag;
  const dx = next.x - cone.x;
  const dy = next.y - cone.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const gap = Math.hypot(flag.x - plan.start.x, flag.y - plan.start.y) - G.DOT_R;
  assert.ok(Math.abs(gap - 14) < 0.6, 'pole base is half a square behind the dot edge, gap=' + gap);
  const along = (flag.x - plan.start.x) * ux + (flag.y - plan.start.y) * uy;
  const cross = (flag.x - plan.start.x) * -uy + (flag.y - plan.start.y) * ux;
  assert.ok(Math.abs(along + G.DOT_R + 14) < 0.6, 'start flag is behind the dot, along=' + along);
  assert.ok(Math.abs(cross) < 0.6, 'start flag stays on the run line');
}
assertFlagClear({ x: 140, y: 180 }, { x: 140, y: 60 }, 'left');
assertFlagClear({ x: 140, y: 180 }, { x: 140, y: 60 }, 'right');
assertFlagClear({ x: 210, y: 180 }, { x: 80, y: 70 }, 'left');
assertFlagClear({ x: 210, y: 180 }, { x: 80, y: 70 }, 'right');
assertFlagClear({ x: 230, y: 120 }, { x: 70, y: 120 }, 'left');
assertFlagClear({ x: 230, y: 120 }, { x: 70, y: 120 }, 'right');
assertFlagClear({ x: 70, y: 120 }, { x: 230, y: 120 }, 'left');

// William's T: up, left, across, back to the stem, home.
// A right start finishes on the opposite side of cone 1. A left start is the mirror.
const teeRun = [
  { n: 1, x: 150, y: 180 },
  { n: 2, x: 150, y: 80 },
  { n: 3, x: 70, y: 80 },
  { n: 4, x: 230, y: 80 },
  { n: 2, x: 150, y: 80 },
  { n: 1, x: 150, y: 180 }
];
const rightRun = G.runnerPlan(teeRun, 'right');
const leftRun = G.runnerPlan(teeRun.map(function (p) {
  return { n: p.n, x: 150 - (p.x - 150), y: p.y };
}), 'left');
assert.strictEqual(rightRun.turns[1].kind, 'left');
assert.strictEqual(rightRun.turns[1].degrees, 90);
assert.strictEqual(rightRun.turns[2].kind, 'back');
assert.strictEqual(rightRun.turns[3].kind, 'back');
assert.ok(rightRun.start.x > teeRun[0].x, 'right start stands one square to the runner\'s right');
assert.ok(rightRun.start.y > teeRun[0].y, 'right start stands one square back from an upward lap');
const teeDirs = G.labelDirs(teeRun);
assert.ok(teeDirs[1].y > 0.9, 'cone 1 number is behind the upward first lap');
assert.ok(teeDirs[2].y > 0.9, 'cone 2 keeps the first arrival, from cone 1');
assert.ok(teeDirs[3].x > 0.9, 'cone 3 number is on the incoming side');
assert.ok(teeDirs[4].x < -0.9, 'cone 4 number is on the incoming side');
assert.ok(rightRun.finish.x < teeRun[0].x, 'T finish is on the opposite side of cone 1');
assert.ok(rightRun.finish.y > teeRun[0].y, 'T finish is one square past cone 1');
assert.ok(Math.abs(rightRun.finishFlag.x - rightRun.finish.x) < 0.6, 'T finish flag is in line with the downward lap');
assert.ok(rightRun.finishFlag.y > rightRun.finish.y + G.DOT_R, 'finish pole base is past the dot edge');
assert.ok(rightRun.startFlag.y > rightRun.start.y + G.DOT_R, 'start pole base is behind the dot edge');
assert.strictEqual(leftRun.turns[1].kind, 'right');
assert.ok(leftRun.start.x < 150, 'left start stands one square to the runner\'s left');
rightRun.lane.forEach(function (pt, index) {
  if (!rightRun.lane[index + 1]) return;
  teeRun.forEach(function (cone) {
    assert.strictEqual(G.segmentHitsLowerHalf(pt, rightRun.lane[index + 1], cone), false);
  });
});
const shuttleBack = G.runnerPlan([
  { n: 1, x: 40, y: 120 },
  { n: 2, x: 160, y: 120 },
  { n: 1, x: 40, y: 120 }
], 'right');
assert.strictEqual(shuttleBack.turns[1].kind, 'back');
assert.strictEqual(shuttleBack.turns[1].degrees, 180);

function unit(ax, ay) {
  const len = Math.hypot(ax, ay) || 1;
  return { x: ax / len, y: ay / len };
}
function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}
function assertDotAndFlags(points, side, square) {
  const plan = G.runnerPlan(points, side || 'right', null, square);
  const first = unit(points[1].x - points[0].x, points[1].y - points[0].y);
  const prev = points[points.length - 2];
  const last = points[points.length - 1];
  const fin = unit(last.x - prev.x, last.y - prev.y);
  const startAlong = (plan.start.x - points[0].x) * first.x + (plan.start.y - points[0].y) * first.y;
  const startSide = (plan.start.x - points[0].x) * -first.y + (plan.start.y - points[0].y) * first.x;
  const sideSign = (side || 'right') === 'left' ? -1 : 1;
  assert.ok(Math.abs(startAlong + square) < 0.05, 'dot center is one square before cone 1, along=' + startAlong);
  assert.ok(Math.abs(startSide - sideSign * square) < 0.05, 'dot is one square to the start side, side=' + startSide);
  const finAlong = (plan.finish.x - last.x) * fin.x + (plan.finish.y - last.y) * fin.y;
  const finSide = (plan.finish.x - last.x) * -fin.y + (plan.finish.y - last.y) * fin.x;
  assert.ok(Math.abs(finAlong - square) < 0.05, 'dot center is one square past the final cone, along=' + finAlong);
  if (points.length === 2) {
    assert.ok(Math.abs(finSide - sideSign * square) < 0.05, 'straight finish stays on the start side, side=' + finSide);
  }
  [plan.startFlag, plan.finishFlag].forEach(function (flag, index) {
    const dot = index === 0 ? plan.start : plan.finish;
    const dir = index === 0 ? first : fin;
    const sign = index === 0 ? -1 : 1;
    const edgeGap = Math.hypot(flag.x - dot.x, flag.y - dot.y) - G.DOT_R;
    assert.ok(Math.abs(edgeGap - square * 0.5) < 0.6, 'pole base is half a square from the dot edge, gap=' + edgeGap);
    const along = (flag.x - dot.x) * dir.x + (flag.y - dot.y) * dir.y;
    const cross = (flag.x - dot.x) * -dir.y + (flag.y - dot.y) * dir.x;
    assert.ok(Math.abs(along - sign * (G.DOT_R + square * 0.5)) < 0.6, 'flag is in line with the run, along=' + along);
    assert.ok(Math.abs(cross) < 0.6, 'flag is not offset sideways');
    assert.strictEqual(flag.square, G.iconSize(), 'flag cloth uses the shared icon size');
    assert.strictEqual(G.iconSize(), G.coneShape().height, 'icon size is the cone height');
    assert.strictEqual(flag.ay, -1, 'the pole stands upright');
  });
  const seen = {};
  points.forEach(function (cone) {
    if (seen[cone.n]) return;
    seen[cone.n] = true;
    const dir = G.labelDirs(points)[cone.n];
    const label = G.coneLabelAt(cone, dir, 8);
    const along = (label.x - cone.x) * dir.x + (label.y - cone.y) * dir.y;
    const cross = (label.x - cone.x) * -dir.y + (label.y - cone.y) * dir.x;
    assert.ok(along > 8, 'number ' + cone.n + ' sits off the cone, along=' + along);
    assert.ok(Math.abs(cross) < 0.05, 'number ' + cone.n + ' is centered on the lap line');
  });
  const firstDir = unit(points[1].x - points[0].x, points[1].y - points[0].y);
  const behind = G.labelDirs(points)[points[0].n];
  assert.ok(Math.abs(behind.x + firstDir.x) < 0.01 && Math.abs(behind.y + firstDir.y) < 0.01, 'cone 1 number is behind the first lap');
  const endCone = points[points.length - 1];
  if (endCone.n !== points[0].n) {
    const approach = { x: -fin.x, y: -fin.y };
    const before = G.labelDirs(points)[endCone.n];
    const firstVisit = points.findIndex(function (cone) { return cone.n === endCone.n; });
    if (firstVisit === points.length - 1) {
      assert.ok(Math.abs(before.x - approach.x) < 0.01 && Math.abs(before.y - approach.y) < 0.01, 'final cone number is on the arriving line');
    }
  }
  assert.strictEqual(G.flagHitsCone(plan.startFlag, points[0]), false, 'start flag misses cone 1');
  assert.strictEqual(G.flagHitsCone(plan.finishFlag, last), false, 'finish flag misses the final cone');
  plan.lane.forEach(function (pt, index) {
    if (!plan.lane[index + 1]) return;
    const a = plan.lane[index];
    const b = plan.lane[index + 1];
    [plan.startFlag, plan.finishFlag].forEach(function (flag) {
      assert.ok(distToSeg(flag, a, b) >= G.DOT_R - 0.75, 'flag stays out of the run space');
    });
  });
  return plan;
}
const SQUARE = 28;
assertDotAndFlags([{ n: 1, x: 80, y: 120 }, { n: 2, x: 200, y: 120 }], 'right', SQUARE);
assertDotAndFlags([{ n: 1, x: 200, y: 120 }, { n: 2, x: 80, y: 120 }], 'left', SQUARE);
assertDotAndFlags([{ n: 1, x: 120, y: 180 }, { n: 2, x: 120, y: 60 }], 'right', SQUARE);
assertDotAndFlags([{ n: 1, x: 120, y: 60 }, { n: 2, x: 120, y: 180 }], 'right', SQUARE);
assertDotAndFlags([
  { n: 1, x: 40, y: 150 },
  { n: 2, x: 150, y: 150 },
  { n: 3, x: 90, y: 90 },
  { n: 2, x: 150, y: 150 },
  { n: 4, x: 210, y: 70 }
], 'right', SQUARE);
assertDotAndFlags(teeRun, 'right', SQUARE);

// Shuttle: east 1 -> 2, then a left turn toward the northwest. A left first
// turn starts on the runner's right, which is one grid square down.
const shuttleEast = [
  { n: 1, x: 80, y: 140 },
  { n: 2, x: 180, y: 140 },
  { n: 3, x: 140, y: 70 }
];
const shuttleDot = G.runnerPlan(shuttleEast, 'right', null, SQUARE);
assert.strictEqual(shuttleDot.turns[1].kind, 'left');
assert.ok(Math.abs((shuttleDot.start.x - shuttleEast[0].x) + SQUARE) < 0.05, 'shuttle dot is one square back');
assert.ok(Math.abs((shuttleDot.start.y - shuttleEast[0].y) - SQUARE) < 0.05, 'shuttle dot is one square down');
assert.strictEqual(G.sideOfRun(1, 0, 0, 10), 'right', 'below an eastbound leg is the runner\'s right');
assert.strictEqual(G.sideOfRun(1, 0, 0, -10), 'left', 'above an eastbound leg is the runner\'s left');
assert.strictEqual(G.sideOfRun(1, 0, 0, 0), '', 'on the leg there is no side');
assert.strictEqual(G.coneCoversDot(200, 150), true, 'a dot above the cone base is behind the cone');
assert.strictEqual(G.coneCoversDot(200, 250), false, 'a dot below the cone base is in front of the cone');
assert.strictEqual(G.coneCoversDot(200, 200), false, 'a dot level with the base is not behind it');

// Rules 4, 5, 8 and 9 are symmetric: the start pole base is as far from
// cone 1 as the finish pole base is from the final cone, even on a diagonal.
function poleSquares(points, side) {
  const plan = G.runnerPlan(points, side, null, SQUARE);
  const first = points[0];
  const last = points[points.length - 1];
  return {
    start: Math.hypot(plan.startFlag.x - first.x, plan.startFlag.y - first.y) / SQUARE,
    finish: Math.hypot(plan.finishFlag.x - last.x, plan.finishFlag.y - last.y) / SQUARE
  };
}
function assertSamePoleDistance(name, points, side) {
  const d = poleSquares(points, side);
  assert.ok(Math.abs(d.start - d.finish) < 0.001, name + ' start ' + d.start + ' finish ' + d.finish);
}
assertSamePoleDistance('shuttle', [
  { n: 1, x: 80, y: 140 },
  { n: 2, x: 200, y: 140 },
  { n: 3, x: 150, y: 80 },
  { n: 2, x: 200, y: 140 },
  { n: 4, x: 160, y: 60 }
], 'right');
assertSamePoleDistance('T-drill', teeRun, 'right');
function assertPlaybackMeetsDots(name, points, side) {
  const plan = G.runnerPlan(points, side, null, SQUARE);
  const first = plan.legs[0][0];
  const lastLeg = plan.legs[plan.legs.length - 1];
  const last = lastLeg[lastLeg.length - 1];
  assert.ok(Math.hypot(first.x - plan.start.x, first.y - plan.start.y) < 0.01, name + ' playback starts on the resting dot');
  assert.ok(Math.hypot(last.x - plan.finish.x, last.y - plan.finish.y) < 0.01, name + ' playback ends on the resting finish dot');
  assert.ok(Math.hypot(plan.lane[0].x - plan.start.x, plan.lane[0].y - plan.start.y) < 0.01, name + ' route begins at the start dot');
  assert.ok(Math.hypot(plan.lane[plan.lane.length - 1].x - plan.finish.x, plan.lane[plan.lane.length - 1].y - plan.finish.y) < 0.01, name + ' route ends at the finish dot');
}
assertPlaybackMeetsDots('straight', [{ n: 1, x: 80, y: 120 }, { n: 2, x: 200, y: 120 }], 'right');
assertPlaybackMeetsDots('T-drill', teeRun, 'right');
assertPlaybackMeetsDots('shuttle', [
  { n: 1, x: 80, y: 140 },
  { n: 2, x: 200, y: 140 },
  { n: 3, x: 150, y: 80 },
  { n: 2, x: 200, y: 140 },
  { n: 4, x: 160, y: 60 }
], 'right');
assertSamePoleDistance('diagonal last lap', [
  { n: 1, x: 40, y: 180 },
  { n: 2, x: 140, y: 100 },
  { n: 3, x: 220, y: 40 }
], 'left');

// The hit box is the drawn pole and cloth, padded, and at least 44px on
// each side. A corner of that cloth sits outside the old 16px base radius.
function assertFlagHit(name, flag) {
  const drawn = G.flagBox(flag);
  const hit = G.flagHitBox(flag);
  const clothH = G.coneShape().height;
  const corners = [
    [drawn.left, drawn.top],
    [drawn.right, drawn.top],
    [drawn.left, drawn.bottom],
    [drawn.right, drawn.bottom]
  ];
  let far = 0;
  corners.forEach(function (c) {
    const d = Math.hypot(c[0] - flag.x, c[1] - flag.y);
    if (d > far) far = d;
    assert.strictEqual(G.flagContains(flag, c[0], c[1]), true, name + ' drawn corner is a hit');
  });
  assert.ok(far > 16, name + ' cloth reaches past the old 16px base radius, far=' + far);
  assert.ok(Math.abs((drawn.bottom - drawn.top) - clothH * 1.25) < 0.2, name + ' pole is 1.25 cloth heights');
  assert.ok(Math.max(drawn.right - drawn.left, drawn.bottom - drawn.top) >= clothH - 0.2, name + ' cloth matches the cone');
  assert.strictEqual(G.flagContains(flag, flag.x, flag.y), true, name + ' pole base is a hit');
  assert.ok(hit.right - hit.left >= 44, name + ' hit width');
  assert.ok(hit.bottom - hit.top >= 44, name + ' hit height');
  assert.ok(hit.left <= drawn.left && hit.right >= drawn.right && hit.top <= drawn.top && hit.bottom >= drawn.bottom, name + ' hit covers the drawn flag');
  assert.strictEqual(G.flagContains(flag, flag.x + 400, flag.y + 400), false, name + ' far tap misses');
}
const hitPlan = G.runnerPlan(teeRun, 'right', null, SQUARE);
assertFlagHit('start flag', hitPlan.startFlag);
assertFlagHit('finish flag', hitPlan.finishFlag);
const zoomed = G.runnerPlan(teeRun, 'right', null, SQUARE * 4);
assert.strictEqual(zoomed.startFlag.square, hitPlan.startFlag.square, 'flag size does not follow the grid square');
assert.strictEqual(zoomed.finishFlag.square, G.iconSize(), 'finish flag uses the shared icon size');

function byN(list, n) {
  return list.filter(function (cone) { return cone.n === n; })[0];
}
function pairGap(list, a, b) {
  return G.yardsBetween(byN(list, a), byN(list, b));
}
const sideline = [
  { n: 1, x: 118, y: 10 },
  { n: 2, x: 120, y: 10 },
  { n: 3, x: 120, y: 20 }
];
const runDir = { x: 1, y: 0 };
const mirrored = G.mirrorCones(sideline, sideline[0], runDir);
const fieldBox = G.bounds();
mirrored.forEach(function (cone) {
  assert.ok(cone.x >= fieldBox.minX - 1e-6 && cone.x <= fieldBox.maxX + 1e-6, 'mirrored cone stays in the field ' + cone.n);
  assert.ok(cone.y >= fieldBox.minY - 1e-6 && cone.y <= fieldBox.maxY + 1e-6, 'mirrored cone stays in the field ' + cone.n);
});
assert.ok(Math.abs(pairGap(mirrored, 1, 3) - pairGap(sideline, 1, 3)) < 1e-4, 'a sideline mirror keeps the distances');
assert.ok(Math.abs((byN(mirrored, 1).y - byN(mirrored, 3).y) - 10) < 1e-4, 'the whole drill shifts instead of clamping one cone');
const beforeTurn = G.turn(sideline[0], sideline[1], sideline[2]);
const afterTurn = G.turn(byN(mirrored, 1), byN(mirrored, 2), byN(mirrored, 3));
assert.strictEqual(afterTurn.degrees, beforeTurn.degrees, 'a mirror keeps the turn angle');
assert.strictEqual(beforeTurn.side, 'left');
assert.strictEqual(afterTurn.side, 'right', 'a mirror flips the turn side');
const saved = G.annotateSegments(mirrored, [
  { from: 1, to: 2, distance: 2, distanceUnit: 'yd' },
  { from: 2, to: 3, distance: pairGap(sideline, 2, 3), distanceUnit: 'yd' }
], 'right');
assert.strictEqual(saved[1].angle, beforeTurn.degrees, 'save reads the mirrored angle');
assert.strictEqual(saved[1].side, 'right', 'save reads the mirrored side');
const roundTrip = G.mirrorCones(mirrored, byN(mirrored, 1), runDir);
function rel(list) {
  const origin = byN(list, 1);
  return [2, 3].map(function (n) {
    const cone = byN(list, n);
    return { x: cone.x - origin.x, y: cone.y - origin.y };
  });
}
const backRel = rel(roundTrip);
const startRel = rel(sideline);
assert.ok(Math.abs(backRel[0].x - startRel[0].x) < 1e-4 && Math.abs(backRel[0].y - startRel[0].y) < 1e-4, 'a second mirror restores cone 2');
assert.ok(Math.abs(backRel[1].x - startRel[1].x) < 1e-4 && Math.abs(backRel[1].y - startRel[1].y) < 1e-4, 'a second mirror restores the shape');

const corner = [
  { n: 1, x: 3, y: 3 },
  { n: 2, x: 13, y: 3 },
  { n: 3, x: 0, y: 12 }
];
const cornerOut = G.mirrorCones(corner, corner[0], { x: 1, y: 0 });
cornerOut.forEach(function (cone) {
  assert.ok(cone.x >= fieldBox.minX - 1e-6 && cone.x <= fieldBox.maxX + 1e-6, 'corner mirror stays inside ' + cone.n);
  assert.ok(cone.y >= fieldBox.minY - 1e-6 && cone.y <= fieldBox.maxY + 1e-6, 'corner mirror stays inside ' + cone.n);
});
assert.ok(Math.abs(pairGap(cornerOut, 1, 2) - pairGap(corner, 1, 2)) < 1e-4, 'a shift keeps the first-lap distance');
assert.ok(Math.abs(pairGap(cornerOut, 1, 3) - pairGap(corner, 1, 3)) < 1e-4, 'a shift keeps the other distance');
assert.ok(byN(cornerOut, 1).x !== corner[0].x && byN(cornerOut, 1).y !== corner[0].y, 'the whole drill shifts in x and in y');

const blocked = { n: 1, x: 0, y: 0 };
const approach = { x: -30, y: 1 };
const finishDot = { x: 12, y: -1 };
assert.strictEqual(G.segmentHitsLowerHalf(approach, finishDot, blocked), true, 'the straight finish join crosses the cone');
const hop = G.joinWaypoint(approach, finishDot, [blocked]);
assert.ok(hop, 'a finish join gets a waypoint');
assert.strictEqual(G.segmentHitsLowerHalf(approach, hop, blocked), false, 'the run reaches the waypoint off the base');
assert.strictEqual(G.segmentHitsLowerHalf(hop, finishDot, blocked), false, 'the run reaches the finish off the base');
const jx = finishDot.x - approach.x;
const jy = finishDot.y - approach.y;
const jLen = jx * jx + jy * jy;
const jt = ((hop.x - approach.x) * jx + (hop.y - approach.y) * jy) / jLen;
assert.ok(jt >= 0 && jt <= 1, 'the finish waypoint stays between the ends, t=' + jt);
const backFrom = { x: -4, y: 0 };
const backTo = { x: 16, y: 0 };
const backCone = { n: 1, x: 0, y: 0 };
assert.strictEqual(G.segmentHitsLowerHalf(backFrom, backTo, backCone), true, 'the backward case crosses the cone');
const backHop = G.joinWaypoint(backFrom, backTo, [backCone]);
assert.ok(backHop, 'the backward case still gets a waypoint');
assert.strictEqual(G.segmentHitsLowerHalf(backFrom, backHop, backCone), false, 'the side-step leaves the base');
assert.strictEqual(G.segmentHitsLowerHalf(backHop, backTo, backCone), false, 'the side-step reaches the far side');
const bvx = backTo.x - backFrom.x;
const bvy = backTo.y - backFrom.y;
const bt = ((backHop.x - backFrom.x) * bvx + (backHop.y - backFrom.y) * bvy) / (bvx * bvx + bvy * bvy);
assert.ok(bt >= 0 && bt <= 1, 'the waypoint is not behind the runner, t=' + bt);

assert.strictEqual(G.paceWord(), 'lap');
assert.strictEqual(G.paceWord('leg'), 'leg');
assert.strictEqual(G.paceWord('Lap'), 'lap');

const cones3 = [
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 25, y: 20 },
  { n: 3, x: 15, y: 20 }
];
assert.deepStrictEqual(G.coneNumbers(cones3), [1, 2, 3]);
assert.strictEqual(G.nextConeChoice(cones3, 1, 3), 3);
assert.strictEqual(G.nextConeChoice(cones3, 1, 1), 2);
assert.strictEqual(G.defaultLapTo([{ from: 1, to: 2 }], cones3), 1);
assert.strictEqual(G.defaultLapTo([{ from: 1, to: 2 }, { from: 2, to: 1 }], cones3), 2);
assert.strictEqual(G.defaultLapTo([{ from: 2, to: 3 }], [{ n: 2, x: 0, y: 0 }, { n: 3, x: 1, y: 0 }]), 2);

const route = [
  { from: 1, to: 2, event: '' },
  { from: 2, to: 3, event: '' },
  { from: 3, to: 1, event: '' }
];
const cascaded = G.setLapDestination(route, cones3, 1, 1);
assert.deepStrictEqual(cascaded.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 1], [1, 3]]);
assert.ok(cascaded.every(function (seg) { return seg.from !== seg.to; }), 'cascade never leaves a self-loop');

const added = G.appendLap([{ from: 1, to: 2, move: 'sprint' }], cones3, { event: '', move: 'sprint' });
assert.deepStrictEqual(added.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 1]]);

const deletedMid = G.deleteLap(cones3, route, 1);
assert.deepStrictEqual(deletedMid.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2], [2, 1]]);
assert.deepStrictEqual(deletedMid.cones.map(function (cone) { return cone.n; }), [1, 2]);

const deletedLast = G.deleteLap(cones3, [{ from: 1, to: 2 }, { from: 2, to: 3 }], 1);
assert.deepStrictEqual(deletedLast.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2]]);
assert.strictEqual(deletedLast.cones.length, 2);

const deletedOnly = G.deleteLap(cones3.slice(0, 2), [{ from: 1, to: 2 }], 0);
assert.deepStrictEqual(deletedOnly, { cones: [], segments: [] });

const pruned = G.pruneUnusedCones(cones3, [{ from: 1, to: 2 }]);
assert.deepStrictEqual(pruned.cones.map(function (cone) { return cone.n; }), [1, 2]);
assert.deepStrictEqual(pruned.segments.map(function (seg) { return [seg.from, seg.to]; }), [[1, 2]]);
