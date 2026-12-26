// Live circuit Run and Preview grid station cards use 6px top padding.
// node tests/circuit-card-top-padding.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');

assert.ok(
  /body\.r5-circuitlive\.circuit-on\.circuit-run \.wb-grid \.wb-tile\{\s*padding-top:6px\s*\}/.test(cssSrc),
  'Live circuit Run and Preview grid station cards use 6px top padding'
);
assert.ok(
  /body\.circuit-on\.circuit-run \.wb-tile\{[^}]*padding:22px 4px 6px/.test(cssSrc),
  'The shared run tile rule still sets the original 22px top padding that the live grid rule overrides'
);
assert.ok(
  /body\.circuit-on\.circuit-edit \.circuit-setup \.wb-tile\{[^}]*padding:22px 4px 8px/.test(cssSrc),
  'Set up circuit grid cards keep their 22px top padding'
);
assert.ok(
  /body\.circuit-on\.circuit-run \.circuit-run-row\{[^}]*padding:4px 8px/.test(cssSrc),
  'Live circuit List view rows keep 4px 8px padding'
);
assert.ok(
  /body\.circuit-on\.circuit-edit \.circuit-list-row\{[^}]*padding:4px 8px/.test(cssSrc),
  'Set up circuit List view rows keep 4px 8px padding'
);
assert.ok(
  /\.wb-ghost\.wb-card-ghost \.wb-tile\{[^}]*padding:8px 4px/.test(cssSrc),
  'The drag ghost card keeps its own padding'
);
assert.ok(
  cssSrc.indexOf('body.r5-circuitsetup.circuit-on.circuit-run .wb-grid .wb-tile') === -1 &&
  cssSrc.indexOf('body.r5-circuitsetup .wb-grid .wb-tile{') === -1,
  'Set up circuit is not given the live 6px top padding'
);

console.log('CIRCUIT CARD TOP PADDING OK');
