// Speed Skills cone snapping to every 7.5 degrees. No network and no live database.
// node tests/speed-skills-cone-snap.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

function heading(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
}
function near(actual, expected, message, tol) {
  assert.ok(Math.abs(actual - expected) <= (tol == null ? 0.001 : tol), message + ' (got ' + actual + ', expected ' + expected + ')');
}
function onStep(deg) {
  var steps = deg / 7.5;
  return Math.abs(steps - Math.round(steps)) < 0.001;
}
function aimFrom(origin, headingDeg, dist) {
  var rad = headingDeg * Math.PI / 180;
  return { x: origin.x + dist * Math.cos(rad), y: origin.y + dist * Math.sin(rad) };
}
function label(degrees) {
  var shown = Math.round(degrees * 1000) / 1000;
  if (Math.abs(shown - Math.round(shown)) < 0.0005) shown = Math.round(shown);
  return shown + '°';
}

const c1 = { n: 1, x: 30, y: 20 };
const drop2 = G.snapConeSpot([c1], [], aimFrom(c1, 43, 20));
near(heading(c1, drop2), 45, 'dropping cone 2 at 43° snaps to the 45° field axis');
near(Math.hypot(drop2.x - c1.x, drop2.y - c1.y), 20, 'cone 2 keeps its distance', 0.001);
const drop2b = G.snapConeSpot([c1], [], aimFrom(c1, 8, 18));
near(heading(c1, drop2b), 7.5, 'dropping cone 2 at 8° snaps to the 7.5° field axis');
const drop2c = G.snapConeSpot([c1], [], aimFrom(c1, -11, 16));
near(heading(c1, drop2c), -7.5, 'dropping cone 2 below the axis snaps to -7.5°');

const c2 = { n: 2, x: 50, y: 20 };
const segs2 = [{ from: 1, to: 2 }];
function drop3(deg) {
  return G.snapConeSpot([c1, c2], segs2, aimFrom(c2, deg, 12));
}
[[43, 45], [47, 45], [88, 90], [92, 90], [21, 22.5], [24, 22.5]].forEach(function (pair) {
  var spot = drop3(pair[0]);
  var turn = G.turn(c1, c2, spot);
  near(turn.degrees, pair[1], 'dropping cone 3 at ' + pair[0] + '° snaps to ' + pair[1] + '°');
  assert.ok(onStep(turn.degrees), 'snapped turn is a 7.5° step');
});

// Dragging cone 3, then a 2–3° thumb-lift jitter before pointerup.
const c3 = { n: 3, x: 58.485281, y: 28.485281 };
const segs3 = [{ from: 1, to: 2 }, { from: 2, to: 3 }];
[45, 90].forEach(function (locked) {
  var settled = G.snapConeSpot([c1, c2, c3], segs3, aimFrom(c2, locked, 12), 3);
  near(G.turn(c1, c2, settled).degrees, locked, 'drag settles cone 3 on ' + locked + '°');
  [2, -2, 3, -3].forEach(function (jitter) {
    var lifted = G.snapConeSpot([c1, c2, c3], segs3, aimFrom(c2, locked + jitter, 12), 3);
    near(G.turn(c1, c2, lifted).degrees, locked, 'thumb-lift jitter of ' + jitter + '° stays locked at ' + locked + '°');
  });
});

// Dragging cone 2 while it is still the end of the path snaps to the field axis.
const drag2 = G.snapConeSpot([c1, c2], segs2, aimFrom(c1, 26, 22), 2);
near(heading(c1, drag2), 22.5, 'dragging cone 2 snaps to the 22.5° field axis');

// Dragging cone 1 keeps the first segment on a 7.5° field-axis heading.
const drag1 = G.snapConeSpot([c1, c2], segs2, { x: 28, y: 17 }, 1);
assert.ok(drag1 && isFinite(drag1.x) && isFinite(drag1.y), 'dragging cone 1 stays finite');
near(Math.abs(heading(drag1, c2)), 7.5, 'dragging cone 1 keeps cone 1 to cone 2 on a 7.5° field axis', 0.01);

// Dragging a middle cone stays finite and on a 7.5° incoming heading.
const mid = G.snapConeSpot([c1, c2, { n: 3, x: 50, y: 32 }], segs3, { x: 46, y: 26 }, 2);
assert.ok(mid && isFinite(mid.x) && isFinite(mid.y), 'dragging a middle cone stays finite');
assert.ok(onStep(heading(c1, mid)), 'middle-cone drag keeps the incoming heading on a 7.5° step');

// Field edge: shorten along the snapped ray instead of skewing the angle.
const far = aimFrom(c2, 43, 80);
const edge = G.snapConeSpot([c1, c2], segs2, far);
assert.ok(G.inside(edge.x, edge.y), 'edge-clamped cone stays inside the field');
near(G.turn(c1, c2, edge).degrees, 45, 'field-edge clamping keeps the exact 45° turn');
assert.ok(Math.hypot(edge.x - c2.x, edge.y - c2.y) < 80, 'edge clamp shortens the distance');

const zero = G.snapConeSpot([c1, c2], segs2, { x: c2.x, y: c2.y });
assert.ok(zero && isFinite(zero.x) && isFinite(zero.y), 'zero-distance tap does not produce NaN');
const first = G.snapConeSpot([], [], { x: 40, y: 20 });
assert.ok(first && isFinite(first.x) && isFinite(first.y), 'first cone stays finite');

[0, 7.5, 22.5, 45, 90, 180].forEach(function (deg) {
  var a = { x: 0, y: 0 };
  var b = { x: 10, y: 0 };
  var c = aimFrom(b, deg, 10);
  var shown = G.turnBetween(a, b, c);
  near(shown.degrees, deg, 'turnBetween keeps ' + deg);
  assert.strictEqual(label(shown.degrees), deg + '°', 'display renders ' + deg + '° cleanly');
});
assert.strictEqual(label(45), '45°');
assert.strictEqual(label(7.5), '7.5°');
assert.strictEqual(label(22.5), '22.5°');
assert.strictEqual(label(90), '90°');

const drills = fs.readFileSync(path.join(__dirname, '..', 'drills.js'), 'utf8');
assert.ok(drills.indexOf('snapConeSpot') !== -1, 'setup uses snapConeSpot when dropping or dragging');
assert.ok(drills.indexOf('return Math.round(degrees) + \'°\';') === -1, 'degree labels no longer round half degrees away');


// Edge/corner anchor: an outward tap must not collapse the segment onto the anchor.
const box = G.bounds();
const leftEdge = { n: 1, x: box.minX, y: 20 };
const leftOut = G.snapConeSpot([leftEdge], [], { x: box.minX - 2, y: 20 });
const leftDist = Math.hypot(leftOut.x - leftEdge.x, leftOut.y - leftEdge.y);
assert.ok(leftDist > 1e-6, 'outward tap from a left-edge cone does not collapse, dist=' + leftDist);
assert.ok(G.inside(leftOut.x, leftOut.y), 'left-edge fallback stays inside the field');
assert.ok(onStep(heading(leftEdge, leftOut)), 'left-edge fallback lands on a 7.5° field-axis ray');

const corner = { n: 1, x: box.minX, y: box.minY };
const cornerOut = G.snapConeSpot([corner], [], { x: box.minX - 1, y: box.minY - 1 });
const cornerDist = Math.hypot(cornerOut.x - corner.x, cornerOut.y - corner.y);
assert.ok(cornerDist > 1e-6, 'outward corner tap does not collapse, dist=' + cornerDist);
assert.ok(G.inside(cornerOut.x, cornerOut.y), 'corner fallback stays inside the field');
assert.ok(onStep(heading(corner, cornerOut)), 'corner fallback lands on a 7.5° field-axis ray');

const rightEdge = { n: 2, x: box.maxX, y: 30 };
const rightPrev = { n: 1, x: box.maxX - 16, y: 30 };
const rightOut = G.snapConeSpot([rightPrev, rightEdge], [{ from: 1, to: 2 }], { x: box.maxX + 3, y: 30 });
const rightDist = Math.hypot(rightOut.x - rightEdge.x, rightOut.y - rightEdge.y);
assert.ok(rightDist > 1e-6, 'outward tap past the right edge does not collapse, dist=' + rightDist);
assert.ok(G.inside(rightOut.x, rightOut.y), 'right-edge fallback stays inside the field');
assert.ok(onStep(G.turn(rightPrev, rightEdge, rightOut).degrees), 'right-edge fallback keeps a 7.5° turn step');

// Path returns to cone 1: dragging cone 1 keeps segment 1 -> 2 on a 7.5° field axis.
const start = { n: 1, x: 30, y: 20 };
const second = { n: 2, x: 50, y: 20 };
const third = { n: 3, x: 50, y: 32 };
const shuttleDrag = G.snapConeSpot([start, second], [{ from: 1, to: 2 }, { from: 2, to: 1 }], { x: 28, y: 17 }, 1);
assert.ok(shuttleDrag && isFinite(shuttleDrag.x) && isFinite(shuttleDrag.y), 'shuttle drag of cone 1 stays finite');
assert.ok(onStep(heading(shuttleDrag, second)), 'shuttle drag of cone 1 keeps 1 to 2 on a 7.5° field axis, heading=' + heading(shuttleDrag, second));
const loopDrag = G.snapConeSpot([start, second, third], [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 1 }], { x: 28, y: 17 }, 1);
assert.ok(loopDrag && isFinite(loopDrag.x) && isFinite(loopDrag.y), 'loop drag of cone 1 stays finite');
assert.ok(onStep(heading(loopDrag, second)), 'loop drag of cone 1 keeps 1 to 2 on a 7.5° field axis, heading=' + heading(loopDrag, second));

console.log('speed-skills-cone-snap ok');
