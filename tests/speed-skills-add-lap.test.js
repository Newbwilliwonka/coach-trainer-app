// Speed Skills + lap / + leg route helpers, 0° icon, and Shuffle path.
// node tests/speed-skills-add-lap.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');

const root = path.join(__dirname, '..');
const drillsSrc = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'drills.css'), 'utf8');

assert.ok(drillsSrc.indexOf('degrees === 0') !== -1, '0° turn draws its own icon');
assert.ok(drillsSrc.indexOf('M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4') !== -1, 'Shuffle stays a line with outward arrowheads');
assert.ok(drillsSrc.indexOf('addRevisit') === -1, 'tapping an existing cone no longer adds a revisit');
assert.ok(drillsSrc.indexOf('Imperial (yards, feet)') === -1, 'Units labels are Yard and Meter');
assert.ok(drillsSrc.indexOf('>Yard</button>') !== -1 && drillsSrc.indexOf('>Meter</button>') !== -1);
assert.ok(drillsSrc.indexOf('data-word="lap"') !== -1 && drillsSrc.indexOf('data-word="leg"') !== -1);
assert.ok(drillsSrc.indexOf('Event (optional)') !== -1);
assert.ok(drillsSrc.indexOf('Touch line') === -1, 'setup does not default event text');
assert.ok(/word:\s*paceWord\(draft\.word\)/.test(drillsSrc), 'Lap | Leg is stored on the drill data payload');
assert.ok(cssSrc.indexOf('grid-template-columns:78px 6px 28px 6px 136px 6px 82px') !== -1);
assert.ok(cssSrc.indexOf('#drill-setup .drill-move') !== -1);
assert.ok(/#drill-setup \.drill-move\{[^}]*background:transparent/.test(cssSrc), 'Move icon is boxless');
assert.ok(/#drill-setup \.drill-del\{[^}]*background:#e5e7eb/.test(cssSrc), 'Delete stays gray');

const cones = [
  { n: 1, x: 40, y: 27.5 },
  { n: 2, x: 45, y: 27.5 },
  { n: 3, x: 35, y: 27.5 }
];
assert.ok(Math.abs(G.distance(cones[0], cones[1], 'm') - 4.572) < 0.001, '5 yd auto-fills as 4.572 m');
assert.ok(Math.abs(G.distance(cones[1], cones[0], 'yd') - 5) < 0.001);

const start = [{ from: 1, to: 2 }, { from: 2, to: 3 }];
const withReturn = G.appendLap(start, cones, { move: 'sprint', event: '' });
assert.deepStrictEqual(withReturn.map(function (seg) { return seg.from + '>' + seg.to; }), ['1>2', '2>3', '3>1']);

const flipped = G.setLapDestination(withReturn, cones, 1, 1);
assert.deepStrictEqual(flipped.map(function (seg) { return seg.from + '>' + seg.to; }), ['1>2', '2>1', '1>3']);

const afterDelete = G.deleteLap(cones, flipped, 2);
assert.deepStrictEqual(afterDelete.segments.map(function (seg) { return seg.from + '>' + seg.to; }), ['1>2', '2>1']);
assert.strictEqual(afterDelete.cones.length, 2, 'unused cone 3 is removed');

console.log('speed skills add lap helpers ok');

// Displayed turn angles round to at most 1 decimal place.
const degreeLabelSrc = drillsSrc.match(/function degreeLabel\(degrees\) \{[\s\S]*?\n  \}/);
assert.ok(degreeLabelSrc, 'degreeLabel is present');
const degreeLabel = new Function('return (' + degreeLabelSrc[0] + ');')();
assert.strictEqual(degreeLabel(22.5), '22.5°');
assert.strictEqual(degreeLabel(133.894), '133.9°');
assert.strictEqual(degreeLabel(176.986), '177°');
assert.strictEqual(degreeLabel(7.5), '7.5°');
assert.strictEqual(degreeLabel(0), '0°');
assert.strictEqual(degreeLabel(-0.04), '0°');
assert.strictEqual(degreeLabel(180), '180°');
assert.strictEqual(degreeLabel(null), '');

// Typing a decimal keeps the point: "3." stays "3." and then "3.5".
const shownSrc = drillsSrc.match(/function shownDistance\(raw, previous\) \{[\s\S]*?\n  \}/);
assert.ok(shownSrc, 'shownDistance is present');
const shownDistance = new Function('return (' + shownSrc[0] + ');')();
assert.strictEqual(shownDistance('3.', '3'), '3.');
assert.strictEqual(shownDistance('3.5', '3.'), '3.5');
assert.strictEqual(shownDistance('0.', '0'), '0.');
assert.strictEqual(shownDistance('.', ''), '0.');
assert.strictEqual(shownDistance('.5', '0.'), '0.5');
assert.strictEqual(shownDistance('12.25', '12.2'), '12.2');
assert.strictEqual(shownDistance('10.25', '10.2'), '10.2');
assert.strictEqual(shownDistance('3.3333', '3.333'), '3.3');
assert.strictEqual(shownDistance('1234', '123'), '123');

const parseSrc = drillsSrc.match(/function parseDistance\(text\) \{[\s\S]*?\n  \}/);
assert.ok(parseSrc, 'parseDistance is present');
const parseDistance = new Function('trim', 'return (' + parseSrc[0] + ');')(function (v) { return String(v == null ? '' : v).trim(); });
assert.strictEqual(parseDistance('3.'), 3);
assert.strictEqual(parseDistance('3.5'), 3.5);
assert.strictEqual(parseDistance('10.25'), 10.25);
assert.strictEqual(parseDistance('0.'), null);
assert.strictEqual(parseDistance('.'), null);

console.log('speed skills decimal typing ok');
