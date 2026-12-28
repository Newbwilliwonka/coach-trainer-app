// Agility ladder event icons, save sanitizing, and 22.5° direction views.
// node tests/speed-skills-ladder-event.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const root = path.join(__dirname, '..');
const drillsSrc = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'drills.css'), 'utf8');

assert.strictEqual(G.eventIconOk('hurdle'), true);
assert.strictEqual(G.eventIconOk('agility_ladder'), true);
assert.strictEqual(G.eventIconOk('agility_ladder_elevated'), true);
assert.strictEqual(G.eventIconOk('high_hurdle'), false);
assert.strictEqual(G.eventIconOk('Agility_ladder'), false);
assert.strictEqual(G.eventIconOk(''), false);
assert.strictEqual(G.eventIconOk(null), false);

assert.ok(drillsSrc.indexOf('data-event-pick="agility_ladder"') !== -1);
assert.ok(drillsSrc.indexOf('data-event-pick="agility_ladder_elevated"') !== -1);
assert.ok(drillsSrc.indexOf('Agility ladder (elevated)') !== -1);
assert.ok(drillsSrc.indexOf('drawLadders') !== -1);
assert.ok(drillsSrc.indexOf('pointOnConeSpan(leg, cones[i], cones[i + 1], 0.5)') !== -1, 'ladder sits at t = 0.5 on the runner line');
assert.ok(drillsSrc.indexOf("seg.eventIcon !== 'hurdle'") !== -1, 'hurdle pruning stays scoped to hurdle');
assert.ok(cssSrc.indexOf('.drill-event-tiles{display:grid;grid-template-columns:1fr 1fr') !== -1);

function packed(seg) {
  const saved = {};
  G.copyEventFields(seg, saved);
  return saved;
}

assert.deepStrictEqual(packed({ eventIcon: 'agility_ladder' }), { eventIcon: 'agility_ladder' });
assert.deepStrictEqual(packed({ eventIcon: 'agility_ladder_elevated' }), { eventIcon: 'agility_ladder_elevated' });
assert.deepStrictEqual(
  packed({ eventIcon: 'agility_ladder', eventSpots: [0.5] }),
  { eventIcon: 'agility_ladder' },
  'flat ladder save strips eventSpots'
);
assert.deepStrictEqual(
  packed({ eventIcon: 'agility_ladder_elevated', eventSpots: [0.25, 0.75] }),
  { eventIcon: 'agility_ladder_elevated' },
  'elevated ladder save strips eventSpots'
);
assert.deepStrictEqual(
  packed({ eventIcon: 'hurdle', eventSpots: [0.4] }),
  { eventIcon: 'hurdle', eventSpots: [0.4] },
  'hurdle save still keeps spots'
);
assert.deepStrictEqual(packed({ eventIcon: 'high_hurdle', eventSpots: [0.4] }), {});

const cloned = G.cloneSeg({
  from: 1, to: 2, event: 'Agility ladder',
  eventIcon: 'agility_ladder', eventSpots: [0.5]
});
assert.strictEqual(cloned.eventIcon, 'agility_ladder');
assert.ok(!('eventSpots' in cloned), 'cloneSeg strips ladder spots');

const cones = [
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 32, y: 20 },
  { n: 3, x: 32, y: 32 }
];
const segs = [
  { from: 1, to: 2, distance: 12, distanceUnit: 'yd', event: 'Agility ladder', eventIcon: 'agility_ladder', eventSpots: [0.5] },
  { from: 2, to: 3, distance: 12, distanceUnit: 'yd', event: 'Agility ladder (elevated)', eventIcon: 'agility_ladder_elevated', eventSpots: [0.4] }
];
const annotated = G.annotateSegments(cones, segs, 'right');
assert.strictEqual(annotated[0].eventIcon, 'agility_ladder');
assert.ok(!('eventSpots' in annotated[0]));
assert.strictEqual(annotated[1].eventIcon, 'agility_ladder_elevated');
assert.ok(!('eventSpots' in annotated[1]));

const laid = G.layoutDrill(cones, segs, 'right');
assert.strictEqual(laid.segments[0].eventIcon, 'agility_ladder');
assert.ok(!('eventSpots' in laid.segments[0]));
assert.strictEqual(laid.segments[1].eventIcon, 'agility_ladder_elevated');
assert.ok(!('eventSpots' in laid.segments[1]));
const fitted = G.fitDrill(cones, segs, 'right');
assert.strictEqual(fitted.segments[0].eventIcon, 'agility_ladder');
assert.ok(!('eventSpots' in fitted.segments[0]));
assert.strictEqual(fitted.segments[1].eventIcon, 'agility_ladder_elevated');
assert.ok(!('eventSpots' in fitted.segments[1]));

assert.strictEqual(G.snapLadderHeading(0), 0);
assert.strictEqual(G.snapLadderHeading(10), 0);
assert.strictEqual(G.snapLadderHeading(12), 22.5);
assert.strictEqual(G.snapLadderHeading(90), 90);
assert.strictEqual(G.snapLadderHeading(180), 0);
assert.strictEqual(G.snapLadderHeading(202.5), 22.5);
assert.strictEqual(G.snapLadderHeading(270), 90);
assert.strictEqual(G.snapLadderHeading(337.5), 157.5);
assert.strictEqual(G.snapLadderHeading(-10), 0);

function near(a, b, label) {
  assert.ok(Math.abs(a - b) < 1e-9, label + ' ' + a + ' vs ' + b);
}
function samePoint(a, b, label) {
  near(a.x, b.x, label + '.x');
  near(a.y, b.y, label + '.y');
}
function sameView(a, b, label) {
  assert.strictEqual(a.heading, b.heading, label + ' heading');
  ['c0', 'c1', 'c2', 'c3'].forEach(function (key) {
    samePoint(a[key], b[key], label + ' ' + key);
  });
  assert.strictEqual(a.rungs.length, 4, label + ' has 4 rungs');
  a.rungs.forEach(function (rung, i) {
    samePoint(rung[0], b.rungs[i][0], label + ' rung ' + i + 'a');
    samePoint(rung[1], b.rungs[i][1], label + ' rung ' + i + 'b');
  });
}

const v0 = G.ladderView(0);
samePoint(v0.c0, { x: -13, y: 2.5 }, '0° c0');
samePoint(v0.c1, { x: 8, y: 2.5 }, '0° c1');
samePoint(v0.c2, { x: 13, y: -2.5 }, '0° c2');
samePoint(v0.c3, { x: -8, y: -2.5 }, '0° c3');
assert.strictEqual(v0.rungs.length, 4);
assert.strictEqual(v0.railWidth, 2);
assert.strictEqual(v0.rungWidth, 1.8);
assert.strictEqual(v0.fill, '#cbd5e1');
// Approved 32×32 icon is the 0° view centered at (16, 16).
samePoint({ x: v0.c0.x + 16, y: v0.c0.y + 16 }, { x: 3, y: 18.5 }, 'svg rail A start');
samePoint({ x: v0.c1.x + 16, y: v0.c1.y + 16 }, { x: 24, y: 18.5 }, 'svg rail A end');
samePoint({ x: v0.c3.x + 16, y: v0.c3.y + 16 }, { x: 8, y: 13.5 }, 'svg rail B start');
samePoint({ x: v0.c2.x + 16, y: v0.c2.y + 16 }, { x: 29, y: 13.5 }, 'svg rail B end');

const v90 = G.ladderView(90);
samePoint(v90.c0, { x: -2.5, y: -13 }, '90° c0');
samePoint(v90.c1, { x: -2.5, y: 8 }, '90° c1');
samePoint(v90.c2, { x: 2.5, y: 13 }, '90° c2');
samePoint(v90.c3, { x: 2.5, y: -8 }, '90° c3');

[0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5].forEach(function (deg) {
  const view = G.ladderView(deg);
  assert.strictEqual(view.heading, deg);
  assert.strictEqual(view.corners.length, 4);
  assert.strictEqual(view.rungs.length, 4);
  sameView(view, G.ladderView(deg + 180), deg + '° matches ' + (deg + 180) + '°');
  sameView(view, G.ladderView(deg + 360), deg + '° matches ' + (deg + 360) + '°');
  const midX = (view.c0.x + view.c1.x + view.c2.x + view.c3.x) / 4;
  const midY = (view.c0.y + view.c1.y + view.c2.y + view.c3.y) / 4;
  near(midX, 0, deg + '° centered x');
  near(midY, 0, deg + '° centered y');
});

console.log('speed skills ladder event ok');
