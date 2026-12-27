// Hurdle views, runner-line projection, and eventIcon / eventSpots persistence.
// node tests/speed-skills-hurdle-event.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const root = path.join(__dirname, '..');
const drillsSrc = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'drills.css'), 'utf8');

assert.ok(drillsSrc.indexOf('Event icon') !== -1);
assert.ok(drillsSrc.indexOf("eventIcon = 'hurdle'") !== -1 || drillsSrc.indexOf("seg.eventIcon = 'hurdle'") !== -1);
assert.ok(drillsSrc.indexOf('projectOnLeg') !== -1, 'placement uses the runner path');
assert.ok(drillsSrc.indexOf('hurdleView') !== -1);
assert.ok(drillsSrc.indexOf('drawHurdles') !== -1);
assert.ok(cssSrc.indexOf('.drill-event-icon.is-on') !== -1);
assert.ok(cssSrc.indexOf('#93c5fd') !== -1);

assert.strictEqual(G.snapHurdleHeading(0), 0);
assert.strictEqual(G.snapHurdleHeading(10), 0);
assert.strictEqual(G.snapHurdleHeading(12), 22.5);
assert.strictEqual(G.snapHurdleHeading(90), 90);
assert.strictEqual(G.snapHurdleHeading(180), 180);
assert.strictEqual(G.snapHurdleHeading(270), 270);
assert.strictEqual(G.snapHurdleHeading(-10), 0);
assert.strictEqual(G.headingFromDelta(10, 0), 0);
assert.ok(Math.abs(G.headingFromDelta(0, 10) - 90) < 1e-9);
assert.ok(Math.abs(G.headingFromDelta(-10, 0) - 180) < 1e-9);
assert.ok(Math.abs(G.headingFromDelta(0, -10) - 270) < 1e-9);

function postsVertical(view) {
  // post segments are order[0] and order[2]
  [view[0], view[2]].forEach(function (post) {
    assert.ok(Math.abs(post[0].sx - post[1].sx) < 1e-9, 'post stays vertical');
    assert.ok(post[0].sy < post[1].sy, 'post top is above its base');
  });
}

[0, 22.5, 45, 67.5, 90, 135, 180, 225, 270, 315].forEach(function (deg) {
  const view = G.hurdleView(deg);
  assert.strictEqual(view.length, 5);
  postsVertical(view);
  assert.strictEqual(view[4][2], 2.2);
  assert.strictEqual(view[0][2], 1.8);
});

const v0 = G.hurdleView(0);
const W = 14.4;
// 0°: approach-side post sits upper-right of the other post; feet extend left.
const postA0 = v0.filter(function (part) { return Math.abs(part[0].sx - part[1].sx) < 1e-9; });
assert.ok(postA0.length >= 2);
const bases0 = [v0[0][1], v0[2][1]];
const leftFoot = v0[1][1].sx < v0[1][0].sx || v0[3][1].sx < v0[3][0].sx;
assert.ok(leftFoot, '0° feet point left, toward the approach');
assert.ok(Math.abs(bases0[0].sx - bases0[1].sx) > 0.2 * W, '0° posts do not collapse edge-on');

const v90 = G.hurdleView(90);
assert.ok(Math.abs(v90[4][0].sy - v90[4][1].sy) < 0.4, '90° crossbar stays nearly horizontal');
postsVertical(v90);

const v180 = G.hurdleView(180);
const rightFoot = v180[1][1].sx > v180[1][0].sx || v180[3][1].sx > v180[3][0].sx;
assert.ok(rightFoot, '180° feet point right, toward the approach');

const line = [{ x: 0, y: 10 }, { x: 100, y: 10 }];
assert.strictEqual(G.legLength(line), 100);
const mid = G.pointOnLeg(line, 0.5);
assert.ok(Math.abs(mid.x - 50) < 1e-9 && Math.abs(mid.y - 10) < 1e-9);
assert.ok(Math.abs(mid.t - 0.5) < 1e-9, 'pointOnLeg keeps the requested t');
assert.strictEqual(G.snapHurdleHeading(mid.heading), 0);
const hit = G.projectOnLeg(line, 40, 16);
assert.ok(Math.abs(hit.x - 40) < 1e-9 && Math.abs(hit.y - 10) < 1e-9);
assert.ok(Math.abs(hit.t - 0.4) < 1e-9);
assert.ok(Math.abs(hit.dist - 6) < 1e-9);
assert.strictEqual(G.clampEventT(0, 100, 5.5), 0.055);
assert.strictEqual(G.clampEventT(1, 100, 5.5), 0.945);
assert.strictEqual(G.clampEventT(0.0001, 1000, 0), 0.001);
assert.strictEqual(G.clampEventT(1.2, 1000, 0), 0.999);
assert.deepStrictEqual(G.normalizeEventSpots([0, 0.4, 1, 'x']), [0.001, 0.4, 0.999]);
assert.strictEqual(G.normalizeEventSpots(new Array(25).fill(0.5)).length, 20);

const spots = [0.3, 0.6];
const original = {
  from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: 'Hurdle',
  eventIcon: 'hurdle', eventSpots: spots
};
const cloned = G.cloneSeg(original);
assert.deepStrictEqual(cloned.eventSpots, spots);
cloned.eventSpots[0] = 0.9;
assert.strictEqual(original.eventSpots[0], 0.3, 'cloneSeg copies eventSpots');
const cleared = G.cloneSeg({ from: 1, to: 2, event: '', eventIcon: '', eventSpots: [0.4] });
assert.ok(!('eventIcon' in cleared));
assert.ok(!('eventSpots' in cleared));

const cones = [
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 30, y: 20 },
  { n: 3, x: 30, y: 30 }
];
const segs = [
  { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: 'Hurdle', eventIcon: 'hurdle', eventSpots: [0.35] },
  { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: '', eventSpots: [0.5] }
];
const annotated = G.annotateSegments(cones, segs, 'right');
assert.strictEqual(annotated[0].eventIcon, 'hurdle');
assert.deepStrictEqual(annotated[0].eventSpots, [0.35]);
annotated[0].eventSpots[0] = 0.8;
assert.strictEqual(segs[0].eventSpots[0], 0.35, 'annotateSegments copies eventSpots');
assert.ok(!('eventIcon' in annotated[1]));
assert.ok(!('eventSpots' in annotated[1]), 'spots without an icon are omitted');

const laid = G.layoutDrill(cones, segs, 'right');
assert.strictEqual(laid.segments[0].eventIcon, 'hurdle');
assert.deepStrictEqual(laid.segments[0].eventSpots, [0.35]);
const fitted = G.fitDrill(cones, segs, 'right');
assert.strictEqual(fitted.segments[0].eventIcon, 'hurdle');
assert.deepStrictEqual(fitted.segments[0].eventSpots, [0.35]);

const dest = G.setLapDestination(annotated, cones, 1, 1);
assert.strictEqual(dest[0].eventIcon, 'hurdle');
assert.deepStrictEqual(dest[0].eventSpots, [0.8]);
dest[0].eventSpots.push(0.2);
assert.strictEqual(annotated[0].eventSpots.length, 1, 'setLapDestination copies eventSpots');

const added = G.appendLap(annotated, cones, { event: '', move: 'sprint' });
assert.strictEqual(added[0].eventIcon, 'hurdle');

const deleted = G.deleteLap(cones, [
  { from: 1, to: 2, event: 'Hurdle', eventIcon: 'hurdle', eventSpots: [0.4] },
  { from: 2, to: 3, event: '' },
  { from: 3, to: 1, event: '' }
], 1);
assert.strictEqual(deleted.segments[0].eventIcon, 'hurdle');
assert.deepStrictEqual(deleted.segments[0].eventSpots, [0.4]);

const pruned = G.pruneUnusedCones(cones, [
  { from: 1, to: 2, event: 'Hurdle', eventIcon: 'hurdle', eventSpots: [0.22] }
]);
assert.strictEqual(pruned.segments[0].eventIcon, 'hurdle');
assert.deepStrictEqual(pruned.segments[0].eventSpots, [0.22]);
pruned.segments[0].eventSpots[0] = 0.7;
assert.notStrictEqual(pruned.segments[0].eventSpots[0], 0.22);

const packed = {};
G.copyEventFields({ eventIcon: 'hurdle', eventSpots: [] }, packed);
assert.strictEqual(packed.eventIcon, 'hurdle');
assert.ok(!('eventSpots' in packed), 'empty spots are omitted');
G.copyEventFields({ event: '' }, packed);
assert.ok(!('eventIcon' in packed) && !('eventSpots' in packed), 'Clear omits both keys');

// Saved hurdle spots must stay within the database's 6 decimal places.
assert.strictEqual(G.clampEventT(0.1234567890123), 0.123457);
assert.deepStrictEqual(G.normalizeEventSpots([0.1234567890123]), [0.123457]);
assert.strictEqual(G.clampEventT(0.0000001), 0.001);
assert.strictEqual(G.clampEventT(1.5), 0.999);
(function () {
  var re = /^(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$/;
  var samples = [0.001, 0.999, 0.1234567890123, 1 / 3, 2 / 7, 0.0004, 0.9996];
  var i;
  for (i = 0; i <= 2000; i++) samples.push(0.001 + (0.998 * i) / 2000);
  samples.forEach(function (raw) {
    [G.clampEventT(raw), G.normalizeEventSpots([raw])[0]].forEach(function (t) {
      var text = JSON.stringify(t);
      assert.ok(re.test(text), 'spot ' + raw + ' serialized as ' + text);
      assert.ok(t >= 0.001 && t <= 0.999, 'spot stays inside the lap: ' + t);
    });
  });
})();


// 2 m after the start cone and before the end cone; 1 m between hurdles.
(function () {
  var re = /^(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$/;
  var endYd = G.toYards(2, 'm');
  var gapYd = G.toYards(1, 'm');
  function six(t) {
    assert.ok(re.test(JSON.stringify(t)), 'stored t ' + JSON.stringify(t));
  }
  function checkEnds(legYards, label) {
    var endT = endYd / legYards;
    var placedStart = G.placeEventSpot([], 0, legYards);
    var placedEnd = G.placeEventSpot([], 1, legYards);
    assert.ok(placedStart && placedStart.length === 1, label + ' places near start');
    assert.ok(placedEnd && placedEnd.length === 1, label + ' places near end');
    assert.ok(placedStart[0] + 1e-9 >= endT, label + ' start buffer ' + placedStart[0] + ' < ' + endT);
    assert.ok(placedEnd[0] - 1e-9 <= 1 - endT, label + ' end buffer ' + placedEnd[0] + ' > ' + (1 - endT));
    six(placedStart[0]);
    six(placedEnd[0]);
    var dragged = G.dragEventSpot([0.5], 0, 0, legYards);
    assert.ok(dragged[0] + 1e-9 >= endT, label + ' drag start buffer ' + dragged[0]);
    dragged = G.dragEventSpot([0.5], 0, 1, legYards);
    assert.ok(dragged[0] - 1e-9 <= 1 - endT, label + ' drag end buffer ' + dragged[0]);
    six(dragged[0]);
  }
  // Yard mode: cones 10 yards apart.
  checkEnds(G.yardsBetween({ x: 0, y: 0 }, { x: 10, y: 0 }), 'yard mode');
  // Meter mode: cones 10 meters apart, stored in yards.
  checkEnds(G.toYards(10, 'm'), 'meter mode');

  var leg = 10;
  var gapT = gapYd / leg;
  var first = G.placeEventSpot([], 0.4, leg);
  assert.strictEqual(first.length, 1);
  var tooClose = G.placeEventSpot(first, first[0] + gapT * 0.5, leg);
  assert.strictEqual(tooClose, null, 'placing closer than 1 m to another hurdle is rejected');
  var far = G.placeEventSpot(first, first[0] + gapT + 0.02, leg);
  assert.ok(far && far.length === 2, 'placing at least 1 m away is allowed');
  assert.ok(Math.abs(far[1] - far[0]) + 1e-9 >= gapT, 'placed hurdles stay 1 m apart');
  six(far[0]);
  six(far[1]);

  var pair = [0.3, 0.7];
  var draggedClose = G.dragEventSpot(pair, 0, 0.69, leg);
  assert.ok(Math.abs(draggedClose[1] - draggedClose[0]) + 1e-9 >= gapT, 'drag stops 1 m before the neighbor');
  assert.ok(draggedClose[0] < draggedClose[1], 'drag does not pass the neighboring hurdle');
  six(draggedClose[0]);
  var draggedPast = G.dragEventSpot(pair, 1, 0.31, leg);
  assert.ok(Math.abs(draggedPast[1] - draggedPast[0]) + 1e-9 >= gapT, 'drag from the other side stops 1 m away');
  assert.ok(draggedPast[1] > draggedPast[0], 'drag does not cross onto the neighboring hurdle');

  var shortYd = G.toYards(3.9, 'm');
  assert.strictEqual(G.eventLegFitsHurdle(shortYd), false);
  assert.strictEqual(G.placeEventSpot([], 0.5, shortYd), null, 'leg shorter than 4 m fits no hurdles');
  assert.strictEqual(G.eventLegFitsHurdle(G.toYards(4, 'm')), true);
  var exact = G.placeEventSpot([], 0.5, G.toYards(4, 'm'));
  assert.ok(exact && exact.length === 1, 'a 4 m leg can fit a hurdle');
  six(exact[0]);

  assert.deepStrictEqual(G.normalizeEventSpots([0, 0.4, 1]), [0.001, 0.4, 0.999], 'saved spots stay backward compatible');
})();

console.log('speed skills hurdle event ok');


