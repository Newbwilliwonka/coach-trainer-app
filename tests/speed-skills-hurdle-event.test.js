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
assert.ok(drillsSrc.indexOf('coneSpanFromPoint') !== -1, 'placement uses the cone-to-cone span on the runner path');
assert.ok(drillsSrc.indexOf('pointOnConeSpan') !== -1, 'drawing uses the cone-to-cone span');
assert.ok(drillsSrc.indexOf('clampEventT(raw') === -1, 'drawing does not re-clamp saved spots');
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

  var shortYd = G.toYards(4.9, 'm');
  assert.strictEqual(G.eventLegFitsHurdle(shortYd), false);
  assert.strictEqual(G.placeEventSpot([], 0.5, shortYd), null, 'leg shorter than 5 m fits no hurdles');
  assert.strictEqual(G.eventLegFitsHurdle(G.toYards(4, 'm')), false, 'a 4 m leg is under the 5 m minimum');
  assert.strictEqual(G.eventLegFitsHurdle(G.toYards(5, 'm')), true);
  assert.strictEqual(G.eventLegFitsHurdle(5 / 0.9144), true, '5 m measured in yards');
  var exact = G.placeEventSpot([], 0.5, G.toYards(5, 'm'));
  assert.ok(exact && exact.length === 1, 'a 5 m leg can fit a hurdle');
  six(exact[0]);

  assert.deepStrictEqual(G.normalizeEventSpots([0, 0.4, 1]), [0.001, 0.4, 0.999], 'saved spots stay backward compatible');
})();

console.log('speed skills hurdle event ok');



// Cone-to-cone span: t is the fraction of the straight distance between the
// leg's two cones, drawn level with that spot on the runner line.
(function () {
  function build(cones, segs, start, zoom) {
    var order = [];
    segs.forEach(function (sg, i) {
      if (!i) order.push(cones.filter(function (c) { return c.n === sg.from; })[0]);
      order.push(cones.filter(function (c) { return c.n === sg.to; })[0]);
    });
    var screen = order.map(function (c) { return { n: c.n, x: 50 + c.x * zoom, y: 50 + (55 - c.y) * zoom }; });
    var square = zoom >= 4 ? zoom : zoom * 5;
    if (start === 'metric') square = square / 0.9144;
    var choices = [];
    segs.forEach(function (sg, i) { choices[i + 1] = sg.turn || 'auto'; });
    return { screen: screen, plan: G.runnerPlan(screen, start === 'left' ? 'left' : 'right', choices, square) };
  }
  var cases = {
    straight: [[{ n: 1, x: 10, y: 27 }, { n: 2, x: 30, y: 27 }, { n: 3, x: 50, y: 27 }], [{ from: 1, to: 2 }, { from: 2, to: 3 }]],
    turn90: [[{ n: 1, x: 10, y: 10 }, { n: 2, x: 30, y: 10 }, { n: 3, x: 30, y: 30 }], [{ from: 1, to: 2 }, { from: 2, to: 3 }]],
    shuttle: [[{ n: 1, x: 40, y: 27 }, { n: 2, x: 52, y: 27 }, { n: 3, x: 28, y: 27 }], [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 1 }]],
    aroundLeft: [[{ n: 1, x: 10, y: 20 }, { n: 2, x: 30, y: 20 }, { n: 3, x: 10, y: 20 }], [{ from: 1, to: 2, turn: 'left' }, { from: 2, to: 3 }]],
    aroundRight: [[{ n: 1, x: 10, y: 20 }, { n: 2, x: 30, y: 20 }, { n: 3, x: 10, y: 20 }], [{ from: 1, to: 2, turn: 'right' }, { from: 2, to: 3 }]],
    crossover: [[{ n: 1, x: 10, y: 20 }, { n: 2, x: 30, y: 20 }, { n: 3, x: 20, y: 35 }, { n: 4, x: 40, y: 20 }], [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 4 }]]
  };
  Object.keys(cases).forEach(function (name) {
    var cones = cases[name][0];
    var segs = cases[name][1];
    var rel = {};
    [3, 6, 12].forEach(function (zoom) {
      ['right', 'metric'].forEach(function (mode) {
        var b = build(cones, segs, mode, zoom);
        b.plan.legs.forEach(function (leg, i) {
          var A = b.screen[i];
          var B = b.screen[i + 1];
          var span = Math.hypot(B.x - A.x, B.y - A.y);
          [0.1, 0.25, 0.5, 0.75, 0.9].forEach(function (t) {
            var at = G.pointOnConeSpan(leg, A, B, t);
            assert.ok(at, name + ' leg ' + i + ' maps t ' + t);
            var f = G.coneSpanFraction(A, B, at);
            assert.ok(Math.abs(f - t) < 1e-6, name + ' leg ' + i + ' t ' + t + ' drawn level at ' + f);
            assert.ok(f > 0 && f < 1, name + ' stays between the cones');
            var onPath = G.projectOnLeg(leg, at.x, at.y);
            assert.ok(onPath.dist < 1e-6, name + ' hurdle sits on the runner line');
            var back = G.coneSpanFromPoint(leg, A, B, at.x, at.y);
            assert.ok(Math.abs(back.t - t) < 1e-6, name + ' tap on a hurdle reads back its t');
            // Position relative to cone A, in grid units, must not change with zoom or units.
            var key = name + ':' + i + ':' + t;
            // Along the leg, in yards. The runner line sits a fixed 15 px beside
            // the cones, so only the along-leg position is a field position.
            var ux = (B.x - A.x) / span;
            var uy = (B.y - A.y) / span;
            var rx = ((at.x - A.x) * ux + (at.y - A.y) * uy) / zoom;
            var ry = 0;
            if (!rel[key]) rel[key] = { x: rx, y: ry };
            else {
              assert.ok(Math.abs(rel[key].x - rx) < 1e-6 && Math.abs(rel[key].y - ry) < 1e-6,
                key + ' stays put across zoom and units');
            }
            assert.ok(span > 0);
          });
        });
      });
    });
  });

  // Tapping the start extension, the finish extension, or a turn arc reads as
  // outside the cone span (or past the buffer), and placement clamps it inside.
  var b = build(cases.aroundLeft[0], cases.aroundLeft[1], 'right', 6);
  var leg0 = b.plan.legs[0];
  var A = b.screen[0];
  var B = b.screen[1];
  var first = leg0[0];
  var startTap = G.coneSpanFromPoint(leg0, A, B, first.x, first.y);
  assert.ok(startTap.t < 0, 'start extension is before the start cone: ' + startTap.t);
  var legYards = 20;
  var placedStart = G.placeEventSpot([], startTap.t, legYards);
  assert.ok(placedStart[0] >= G.toYards(2, 'm') / legYards - 1e-9, 'tap before the start cone lands 2 m past it');
  var far = leg0[leg0.length - 4];
  var arcTap = G.coneSpanFromPoint(leg0, A, B, far.x, far.y);
  assert.ok(arcTap.t > 1, 'far side of the around turn is past the end cone: ' + arcTap.t);
  var placedArc = G.placeEventSpot([], arcTap.t, legYards);
  assert.ok(placedArc[0] <= 1 - G.toYards(2, 'm') / legYards + 1e-9, 'tap on the turn arc lands 2 m before the end cone');
  var lastLeg = b.plan.legs[b.plan.legs.length - 1];
  var lastA = b.screen[b.screen.length - 2];
  var lastB = b.screen[b.screen.length - 1];
  var tail = lastLeg[lastLeg.length - 1];
  var finTap = G.coneSpanFromPoint(lastLeg, lastA, lastB, tail.x, tail.y);
  assert.ok(finTap.t > 1, 'finish extension is past the finish cone: ' + finTap.t);
})();

// Older drills with overlapping or too-close hurdles can be dragged apart.
(function () {
  var leg = 20;
  var gapT = G.toYards(1, 'm') / leg;
  var moved = G.dragEventSpot([0.5, 0.5], 1, 0.8, leg);
  assert.deepStrictEqual(moved, [0.5, 0.8], 'second of two overlapping hurdles drags away');
  moved = G.dragEventSpot([0.5, 0.5], 0, 0.2, leg);
  assert.deepStrictEqual(moved, [0.2, 0.5], 'first of two overlapping hurdles drags away');
  moved = G.dragEventSpot([0.5, 0.5], 1, 0.2, leg);
  assert.ok(Math.abs(moved[1] - moved[0]) + 1e-9 >= gapT, 'dragging toward the overlap still separates them');
  moved = G.dragEventSpot([0.4, 0.41], 1, 0.7, leg);
  assert.deepStrictEqual(moved, [0.4, 0.7], 'too-close hurdle drags apart');
  moved = G.dragEventSpot([0.4, 0.41], 0, 0.2, leg);
  assert.deepStrictEqual(moved, [0.2, 0.41], 'too-close first hurdle drags apart');
  moved = G.dragEventSpot([0.5, 0.5, 0.5], 1, 0.8, leg);
  assert.deepStrictEqual(moved, [0.5, 0.8, 0.5], 'middle of three overlaps can move out');
  // Normal drags still stop 1 m before a neighbor.
  var pair = G.dragEventSpot([0.3, 0.7], 0, 0.69, leg);
  assert.ok(Math.abs(pair[1] - pair[0]) + 1e-9 >= gapT && pair[0] < pair[1]);
})();

// Shortening a leg removes hurdles that no longer fit.
(function () {
  var short = G.fitEventSpots([0.3, 0.6], G.toYards(4.9, 'm'));
  assert.deepStrictEqual(short, { spots: [], removed: 2 }, 'leg under 5 m loses every hurdle');
  var ends = G.fitEventSpots([0.05, 0.3, 0.32, 0.7, 0.97], 20);
  assert.deepStrictEqual(ends, { spots: [0.3, 0.7], removed: 3 }, 'end buffers and 1 m gap drop the hurdles that no longer fit');
  var ok = G.fitEventSpots([0.3, 0.7], 20);
  assert.deepStrictEqual(ok, { spots: [0.3, 0.7], removed: 0 }, 'hurdles that still fit stay');
  assert.deepStrictEqual(G.fitEventSpots([], 3), { spots: [], removed: 0 });
  // A 20 yd leg shortened to 8 yd: 1 m gap is a larger fraction, so close hurdles go.
  var eight = G.fitEventSpots([0.4, 0.5], 8);
  assert.strictEqual(eight.removed, 1);
})();

// Source checks: red inline note, and only placed hurdles are removed.
assert.ok(drillsSrc.indexOf('id="drill-hurdle-note"') !== -1, 'setup has the hurdle note');
assert.ok(drillsSrc.indexOf('Removed 1 hurdle that no longer fits the spacing.') !== -1);
assert.ok(drillsSrc.indexOf('hurdles that no longer fit the spacing.') !== -1);
assert.ok(cssSrc.indexOf('#drill-hurdle-note{') !== -1 && /#drill-hurdle-note\{[^}]*#b91c1c/.test(cssSrc), 'note is red');
assert.ok(drillsSrc.indexOf('legLength(plan.legs[lap])') === -1, 'leg length is not taken from the drawn path');

// Round 4: boxed hurdle drags check every other hurdle.
(function () {
  var leg = 20;
  var gapT = G.toYards(1, 'm') / leg;
  assert.deepStrictEqual(G.dragEventSpot([0.5, 0.5], 1, 0.8, leg), [0.5, 0.8], 'two hurdles at the same spot can be dragged apart');
  assert.deepStrictEqual(G.dragEventSpot([0.5, 0.5], 0, 0.2, leg), [0.2, 0.5], 'two hurdles at the same spot can be dragged apart the other way');
  assert.deepStrictEqual(G.dragEventSpot([0.5, 0.5, 0.5], 1, 0.8, leg), [0.5, 0.8, 0.5], 'middle of three at the same spot can move out');
  assert.deepStrictEqual(G.dragEventSpot([0.5, 0.5, 0.5], 0, 0.2, leg), [0.2, 0.5, 0.5], 'first of three at the same spot can move out');
  assert.deepStrictEqual(G.dragEventSpot([0.5, 0.5, 0.5], 2, 0.8, leg), [0.5, 0.5, 0.8], 'last of three at the same spot can move out');
  // Cramped pair plus a third hurdle that is a legal 1 m+ away from the middle one.
  var trio = [0.40, 0.41, 0.41 + gapT + 0.035];
  [0.44, 0.45, 0.46, 0.47, 0.48].forEach(function (target) {
    var out = G.dragEventSpot(trio, 1, target, leg);
    var d = Math.abs(out[1] - trio[2]);
    assert.ok(d + 1e-9 >= gapT, 'middle hurdle dragged to ' + target + ' must not crowd the legal third hurdle: ' + JSON.stringify(out));
  });
  var away = G.dragEventSpot(trio, 1, 0.2, leg);
  assert.ok(away[1] < 0.41, 'middle hurdle can still move away from the cramped side');
  // Normal drags still stop 1 m before a neighbor.
  var pair = G.dragEventSpot([0.3, 0.7], 0, 0.69, leg);
  assert.ok(Math.abs(pair[1] - pair[0]) + 1e-9 >= gapT && pair[0] < pair[1], 'normal drag keeps the 1 m gap');
})();

// Round 4: a tap on a later stretch that loops back is not placed on the straight.
(function () {
  var cones = [{ n: 1, x: 10, y: 20 }, { n: 2, x: 30, y: 20 }, { n: 3, x: 10, y: 20 }];
  ['left', 'right'].forEach(function (turn) {
    [3, 6, 12].forEach(function (zoom) {
      var screen = cones.map(function (c) { return { n: c.n, x: 50 + c.x * zoom, y: 50 + (55 - c.y) * zoom }; });
      var plan = G.runnerPlan(screen, 'right', [null, turn, null], zoom >= 4 ? zoom : zoom * 5);
      var leg = plan.legs[0];
      var A = screen[0];
      var B = screen[1];
      var looped = 0;
      for (var k = 0; k <= 200; k++) {
        var p = G.pointOnLeg(leg, k / 200);
        var hit = G.coneSpanFromPoint(leg, A, B, p.x, p.y);
        var drawn = G.pointOnConeSpan(leg, A, B, hit.t);
        var sep = Math.hypot(hit.x - drawn.x, hit.y - drawn.y);
        if (sep > 4) {
          looped++;
          assert.ok(hit.offStretch, turn + ' z' + zoom + ' later stretch tap must be off-limits');
        } else if (hit.t > 0.02 && hit.t < 0.98) {
          assert.ok(!hit.offStretch, turn + ' z' + zoom + ' tap between the cones stays allowed');
        }
      }
      assert.ok(looped > 0, turn + ' z' + zoom + ' has a later stretch that loops back');
      var far = leg[leg.length - 1];
      assert.ok(G.coneSpanFromPoint(leg, A, B, far.x, far.y).offStretch, 'far side of the around turn is off-limits');
      var mid = G.pointOnConeSpan(leg, A, B, 0.5);
      assert.ok(!G.coneSpanFromPoint(leg, A, B, mid.x, mid.y + 10).offStretch, 'tap beside the straight stretch is allowed');
    });
  });
  assert.ok(drillsSrc.indexOf('if (hit.offStretch) return true;') !== -1, 'placement ignores loop-back taps');
  assert.ok(drillsSrc.indexOf('if (hit.offStretch) return;') !== -1, 'drag ignores loop-back stretches');
})();

// Round 4: pinch ending a cone drag prunes hurdles, and Save filters saved spots.
(function () {
  var pinchChecks = drillsSrc.split("if (!pinched && active && active.kind === 'cone' && active.moved) {").length - 1;
  assert.strictEqual(pinchChecks, 2, 'both pinch-start paths finish a cone drag');
  assert.ok(drillsSrc.indexOf('applyConeDistanceFill(active.coneN);') !== -1, 'pinch ending a cone drag fills distances');
  var pruneAfterFill = drillsSrc.split('applyConeDistanceFill(active.coneN);\n        pruneHurdlesThatNoLongerFit();').length - 1;
  assert.strictEqual(pruneAfterFill, 2, 'both pinch-start paths prune after a cone drag');
  assert.ok(drillsSrc.indexOf('pruneSavedHurdles(laid);') !== -1, 'save filters hurdles against the saved leg lengths');
  assert.ok(drillsSrc.indexOf('function pruneSavedHurdles(laid)') !== -1);
  var body = drillsSrc.slice(drillsSrc.indexOf('function pruneSavedHurdles(laid)'));
  body = body.slice(0, body.indexOf('\n  function legConeScreens'));
  assert.ok(body.indexOf('math().fitEventSpots(') !== -1, 'save uses the same fit rule');
  assert.ok(body.indexOf('laid.cones') !== -1, 'save measures the saved cone positions');
  assert.ok(body.indexOf('delete seg.eventSpots') !== -1 && body.indexOf('delete draftSeg.eventSpots') !== -1, 'save keeps the draft in sync');
})();

// Round 5: the post-save removal note is tied to the saved drill id and only kept after the save succeeds.
(function () {
  assert.ok(drillsSrc.indexOf('hurdleNoteAfterSave = true') === -1, 'pending note is not a bare flag set before the save finishes');
  var prune = drillsSrc.slice(drillsSrc.indexOf('function pruneSavedHurdles(laid)'));
  prune = prune.slice(0, prune.indexOf('\n  function legConeScreens'));
  assert.ok(prune.indexOf('hurdleNoteAfterSave') === -1, 'pruning on save does not arm the post-save note');
  var saveBody = drillsSrc.slice(drillsSrc.indexOf('Promise.resolve(job).then(function (row) {'));
  var success = saveBody.slice(0, saveBody.indexOf('}, function (err) {'));
  var failure = saveBody.slice(saveBody.indexOf('}, function (err) {'), saveBody.indexOf('}, function (err) {') + 400);
  assert.ok(success.indexOf('hurdleNoteAfterSave = hurdleNoteFromSave && row && row.id ? String(row.id) : \'\';') !== -1, 'pending note stores the saved drill id only on success');
  assert.ok(failure.indexOf("hurdleNoteAfterSave = '';") !== -1, 'failed save clears the pending note');
  var mountBody = drillsSrc.slice(drillsSrc.indexOf('function mount(opts) {'));
  mountBody = mountBody.slice(0, mountBody.indexOf('draft = null;'));
  assert.ok(mountBody.indexOf('hurdleNoteAfterSave === mountId') !== -1, 'mount keeps the note only for the saved drill');
  assert.ok(mountBody.indexOf("hurdleNoteAfterSave = '';") !== -1, 'mount always clears the pending id');
  var stopBody = drillsSrc.slice(drillsSrc.indexOf('function stop() {'));
  stopBody = stopBody.slice(0, stopBody.indexOf('ctx = null;'));
  assert.ok(stopBody.indexOf('if (!hurdleNoteAfterSave) hurdleNote = \'\';') !== -1, 'leaving setup drops a note that is not waiting for its saved drill');
})();
