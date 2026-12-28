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

const fs = require('fs');
const path = require('path');
const authSrc = fs.readFileSync(path.join(__dirname, '../auth.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
assert.ok(authSrc.indexOf('.range(offset, offset + limit - 1)') !== -1);
assert.ok(authSrc.indexOf('limit: 30') !== -1 || authSrc.indexOf('|| 30') !== -1);
assert.ok(authSrc.indexOf('.range(from, from + 999)') !== -1);
assert.ok(authSrc.indexOf('chunkIds(ids, 50)') !== -1);
assert.ok(appSrc.indexOf('history-drill-error') !== -1);
assert.ok(appSrc.indexOf("Couldn't load Speed Skills history") !== -1);
assert.ok(appSrc.indexOf('history-drill-more') !== -1);
assert.ok(appSrc.indexOf('history-drill-retry') !== -1);
assert.ok(appSrc.indexOf('{ offset: 0, limit: 30 }') !== -1);
assert.ok(authSrc.indexOf("drill_session_players!inner(client_id)") !== -1);
assert.ok(authSrc.indexOf(".eq('drill_session_players.client_id', clientId)") !== -1);
assert.ok(appSrc.indexOf('seen[id]') !== -1);
assert.ok(appSrc.indexOf('historyDrillBusy = false') !== -1);

const CLIENT_OLD = '22222222-2222-4222-8222-222222222222';
const pageSessions = [];
for (let i = 0; i < 31; i++) {
  pageSessions.push({
    id: 's' + String(i).padStart(2, '0'),
    trainer_id: COACH,
    ended_at: '2026-12-' + String(28 - Math.min(i, 27)).padStart(2, '0') + 'T12:00:00Z',
    client_id: i === 30 ? CLIENT_OLD : OTHER
  });
}
function query(table) {
  const state = { table: table, filters: {}, innerClient: '', from: 0, to: 999 };
  const api = {
    select: function (cols) {
      if (String(cols).indexOf('drill_session_players!inner') !== -1) state.innerClient = 'pending';
      return api;
    },
    eq: function (col, value) {
      state.filters[col] = value;
      return api;
    },
    in: function (col, values) {
      state.filters[col] = values;
      return api;
    },
    order: function () { return api; },
    range: function (from, to) {
      state.from = from;
      state.to = to;
      return api;
    },
    then: function (resolve, reject) {
      try {
        let rows = [];
        if (state.table === 'drill_sessions') {
          rows = pageSessions.filter(function (row) {
            if (state.filters['drill_session_players.client_id']) {
              return row.client_id === state.filters['drill_session_players.client_id'];
            }
            return true;
          }).slice(state.from, state.to + 1).map(function (row) {
            const out = { id: row.id, trainer_id: row.trainer_id, ended_at: row.ended_at };
            if (state.innerClient) out.drill_session_players = [{ client_id: row.client_id }];
            return out;
          });
        } else if (state.table === 'drill_session_drills') {
          rows = (state.filters.session_id || []).map(function (id) {
            return { id: id + '-d', session_id: id, position: 1, drill_name: 'Shuttle' };
          });
        } else if (state.table === 'drill_session_players') {
          rows = (state.filters.session_id || []).map(function (id) {
            const session = pageSessions.filter(function (row) { return row.id === id; })[0];
            return { id: id + '-p', session_id: id, client_id: session.client_id, display_name: 'Player', line_order: 1 };
          });
        } else if (state.table === 'drill_session_tries') {
          rows = (state.filters.session_drill_id || []).map(function (id) {
            return { id: id + '-t', session_drill_id: id, player_id: id.replace(/-d$/, '-p'), try_number: 1, total_ms: 9000 };
          });
        }
        return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
      } catch (err) {
        return Promise.reject(err).then(resolve, reject);
      }
    }
  };
  return api;
}
global.__wbTestDb = {
  auth: {
    getSession: function () {
      return Promise.resolve({ data: { session: { user: { id: COACH } } }, error: null });
    }
  },
  from: query
};

global.WBAuth.loadDrillHistory(CLIENT_OLD, { offset: 0, limit: 30 }).then(function (pack) {
  assert.strictEqual(pack.error, undefined);
  assert.deepStrictEqual(pack.sessions.map(function (row) { return row.id; }), ['s30']);
  assert.ok(pack.sessions.every(function (row) { return !row.drill_session_players; }));
  assert.strictEqual(pack.hasMore, false);
  return global.WBAuth.loadDrillHistory('', { offset: 0, limit: 30 });
}).then(function (me) {
  assert.strictEqual(me.sessions.length, 30);
  assert.strictEqual(me.hasMore, true);
  assert.ok(me.sessions.every(function (row) { return row.id !== 's30'; }));
  console.log('SPEED SKILLS HISTORY AUTH OK');
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
