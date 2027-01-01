// Speed Skills opens for the same Master Trainer rule as Circuits.
// node tests/speed-skills-access.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const run = fs.readFileSync(path.join(root, 'drills-run.js'), 'utf8');
const mem = require('../membership.js');
const master = mem.tier('master_trainer');

assert.strictEqual(app.indexOf('speedSkillsOwnerOnly'), -1);
assert.ok(/function circuitsAllowed\(profile\) \{[\s\S]*ent\.tier\.id === 'master_trainer'/.test(app));
assert.ok(app.indexOf("if (page === 'drills') {\n          if (!circuitsAllowed(profile) && !drillSessionViewOpen()) return renderLevelNote(profile);") !== -1);
assert.ok(app.indexOf('if (!circuitsAllowed(profile) && !guestCircuitHash()) return renderLevelNote(profile);') !== -1);
assert.strictEqual(app.indexOf("page === 'drills') {\n          if (!circuitsAllowed(profile) && !guestCircuitHash()"), -1);
assert.ok(app.indexOf('function drillsOnNow') < 0);
assert.ok(app.indexOf("if (!circuitsAllowed(cachedProfile)) return renderLevelNote(cachedProfile);") !== -1);
assert.ok(app.indexOf('<span class="speed-soon">Beta</span>') !== -1);
assert.strictEqual(app.indexOf('Speed Skills is coming soon'), -1);
assert.ok(app.indexOf("if (a === 'speed-skills') {\n        if (!circuitsAllowed(cachedProfile)) {\n          levelNoteOn = true;\n          return renderList();\n        }\n        return go('#/drills');") !== -1);

assert.deepStrictEqual(master.comingSoon, []);
assert.ok(master.available.indexOf('Create group speed and agility drills') !== -1);
assert.strictEqual(master.available.indexOf('Coming soon'), -1);

assert.ok(run.indexOf('state.pendingPayload = body;') !== -1);
assert.ok(run.indexOf("state.saveErrorText = (err && err.message === 'Speed drills are part of Master Trainer.') ? err.message : '';") !== -1);
assert.ok(run.indexOf('esc(state.saveErrorText || \'Could not save this session.\')') !== -1);
assert.ok(run.indexOf('id="ss-retry"') !== -1);
assert.ok(/state\.saveError = true;\n      state\.saveErrorText = \(err && err\.message === 'Speed drills are part of Master Trainer\.'\) \? err\.message : '';\n      paint\(\);/.test(run));
assert.strictEqual(/state\.saveError = true;[\s\S]{0,180}state\.pendingPayload = null/.test(run), false);

const landingSrc = fs.readFileSync(path.join(__dirname, '..', 'landing.js'), 'utf8');
const landing = landingSrc.slice(landingSrc.indexOf('function landingPlansHtml('), landingSrc.indexOf('function readBetaRpc('));
const trial = app.slice(app.indexOf('function renderTrialPicker('), app.indexOf('function drawSubscriptions('));
const subs = app.slice(app.indexOf('function drawSubscriptions('), app.indexOf('function renderSimpleAccount('));
[landing, trial, subs].forEach(function (block, i) {
  assert.ok(block.indexOf('t.available.forEach') !== -1, 'card surface ' + i + ' lists available features');
  assert.ok(block.indexOf('if (t.comingSoon.length)') !== -1, 'card surface ' + i + ' only shows Coming soon when a tier still has that list');
});
mem.TIERS.forEach(function (tier) {
  assert.deepStrictEqual(tier.comingSoon, [], tier.id + ' has no Coming soon features');
});

console.log('SPEED SKILLS ACCESS OK');
