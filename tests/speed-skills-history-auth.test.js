// Mixed Speed Skills History: a coach keeps every visible player on sessions they
// ran, and only their own row on another trainer's session. No network.
// node tests/speed-skills-history-auth.test.js
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

assert.strictEqual(typeof global.WBAuth.filterDrillHistoryRows, 'function');

const COACH = '11111111-1111-4111-8111-111111111111';
const OTHER = '99999999-9999-4999-8999-999999999999';
const CLIENT = '22222222-2222-4222-8222-222222222222';

const sessions = [
  { id: 's-own', trainer_id: COACH },
  { id: 's-linked', trainer_id: OTHER },
  { id: 's-unrelated', trainer_id: OTHER }
];
const drills = [
  { id: 'd-own', session_id: 's-own' },
  { id: 'd-linked', session_id: 's-linked' },
  { id: 'd-unrelated', session_id: 's-unrelated' }
];
const players = [
  { id: 'p-own-maya', session_id: 's-own', client_id: CLIENT },
  { id: 'p-own-walk', session_id: 's-own', client_id: null },
  { id: 'p-linked-coach', session_id: 's-linked', client_id: COACH },
  { id: 'p-linked-other', session_id: 's-linked', client_id: CLIENT },
  { id: 'p-unrelated', session_id: 's-unrelated', client_id: CLIENT }
];
const tries = [
  { id: 't1', session_drill_id: 'd-own', player_id: 'p-own-maya' },
  { id: 't2', session_drill_id: 'd-own', player_id: 'p-own-walk' },
  { id: 't3', session_drill_id: 'd-linked', player_id: 'p-linked-coach' },
  { id: 't4', session_drill_id: 'd-linked', player_id: 'p-linked-other' },
  { id: 't5', session_drill_id: 'd-unrelated', player_id: 'p-unrelated' }
];

const mixed = global.WBAuth.filterDrillHistoryRows(sessions, drills, players, tries, COACH, '');
assert.deepStrictEqual(mixed.sessions.map(function (row) { return row.id; }), ['s-own', 's-linked']);
assert.deepStrictEqual(mixed.players.map(function (row) { return row.id; }).sort(), ['p-linked-coach', 'p-own-maya', 'p-own-walk']);
assert.deepStrictEqual(mixed.tries.map(function (row) { return row.id; }).sort(), ['t1', 't2', 't3']);
assert.ok(mixed.players.every(function (row) { return row.session_id !== 's-linked' || row.client_id === COACH; }));

const asClient = global.WBAuth.filterDrillHistoryRows(sessions, drills, players, tries, CLIENT, '');
assert.deepStrictEqual(asClient.sessions.map(function (row) { return row.id; }).sort(), ['s-linked', 's-own', 's-unrelated']);
assert.deepStrictEqual(asClient.players.map(function (row) { return row.id; }).sort(), ['p-linked-other', 'p-own-maya', 'p-unrelated']);

console.log('SPEED SKILLS HISTORY AUTH OK');
