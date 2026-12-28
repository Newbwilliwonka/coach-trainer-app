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
assert.ok(authSrc.indexOf('.range(offset, offset + limit - 1)') === -1);
assert.ok(authSrc.indexOf('.limit(limit)') !== -1);
assert.ok(authSrc.indexOf('ended_at.lt.') !== -1);
assert.ok(authSrc.indexOf(".eq('trainer_id', uid)") !== -1);
assert.ok(authSrc.indexOf('limit: 30') !== -1 || authSrc.indexOf('|| 30') !== -1);
assert.ok(authSrc.indexOf('.range(from, from + 999)') !== -1);
assert.ok(authSrc.indexOf('chunkIds(ids, 50)') !== -1);
assert.ok(appSrc.indexOf('history-drill-error') !== -1);
assert.ok(appSrc.indexOf("Couldn't load Speed Skills history") !== -1);
assert.ok(appSrc.indexOf('history-drill-more') !== -1);
assert.ok(appSrc.indexOf('history-drill-retry') !== -1);
assert.ok(appSrc.indexOf('{ cursor: cursor, limit: 30 }') !== -1);
assert.ok(appSrc.indexOf('moreFailed') !== -1);
assert.ok(authSrc.indexOf("drill_session_players!inner(client_id)") !== -1);
assert.ok(authSrc.indexOf("kind === 'client' ? clientId : uid") !== -1);
assert.ok(appSrc.indexOf('seen[id]') !== -1);
assert.ok(appSrc.indexOf('historyDrillBusy = false') !== -1);

const CLIENT_OLD = '22222222-2222-4222-8222-222222222222';
let dbSessions = [];
const sessionCalls = [];

function sessionPlayers(row) {
  if (Array.isArray(row.players)) return row.players;
  return [{ client_id: row.client_id }];
}
function cmpSession(a, b) {
  const ae = a.ended_at || '';
  const be = b.ended_at || '';
  if (ae !== be) {
    if (!ae) return -1;
    if (!be) return 1;
    return ae < be ? 1 : -1;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}
function afterCursor(row, expr) {
  if (!expr) return true;
  const dated = expr.match(/ended_at\.lt\."([^"]*)",and\(ended_at\.eq\."([^"]*)",id\.lt\."([^"]*)"\)/);
  if (dated) {
    const ended = row.ended_at || '';
    if (!ended) return false;
    if (ended < dated[1]) return true;
    return ended === dated[2] && String(row.id) < dated[3];
  }
  const blank = expr.match(/ended_at\.is\.null,id\.lt\."([^"]*)"\),ended_at\.not\.is\.null/);
  if (blank) {
    if (!row.ended_at) return String(row.id) < blank[1];
    return true;
  }
  return true;
}
function query(table) {
  const state = { table: table, filters: {}, innerClient: '', limit: 1000, or: '' };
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
    or: function (expr) {
      state.or = expr;
      return api;
    },
    limit: function (n) {
      state.limit = n;
      return api;
    },
    range: function (from, to) {
      state.from = from;
      state.to = to;
      return api;
    },
    then: function (resolve, reject) {
      try {
        let rows = [];
        if (state.table === 'drill_sessions') {
          sessionCalls.push({
            trainer: state.filters.trainer_id || '',
            client: state.filters['drill_session_players.client_id'] || '',
            or: state.or,
            limit: state.limit
          });
          rows = dbSessions.filter(function (row) {
            if (state.filters.trainer_id && row.trainer_id !== state.filters.trainer_id) return false;
            if (state.filters['drill_session_players.client_id']) {
              const want = state.filters['drill_session_players.client_id'];
              if (!sessionPlayers(row).some(function (player) { return player.client_id === want; })) return false;
            }
            return afterCursor(row, state.or);
          }).sort(cmpSession).slice(0, state.limit).map(function (row) {
            const out = { id: row.id, trainer_id: row.trainer_id, ended_at: row.ended_at };
            if (state.innerClient) out.drill_session_players = sessionPlayers(row);
            return out;
          });
        } else if (state.table === 'drill_session_drills') {
          rows = (state.filters.session_id || []).map(function (id) {
            return { id: id + '-d', session_id: id, position: 1, drill_name: 'Shuttle' };
          });
        } else if (state.table === 'drill_session_players') {
          rows = [];
          (state.filters.session_id || []).forEach(function (id) {
            const session = dbSessions.filter(function (row) { return row.id === id; })[0];
            sessionPlayers(session).forEach(function (player, index) {
              rows.push({ id: id + '-p' + index, session_id: id, client_id: player.client_id, display_name: 'Player', line_order: index + 1 });
            });
          });
        } else if (state.table === 'drill_session_tries') {
          rows = (state.filters.session_drill_id || []).map(function (id) {
            return { id: id + '-t', session_drill_id: id, player_id: id.replace(/-d$/, '-p0'), try_number: 1, total_ms: 9000 };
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

function dayStamp(i) {
  return '2026-12-' + String(28 - Math.min(i, 27)).padStart(2, '0') + 'T12:00:00Z';
}

dbSessions = [];
for (let i = 0; i < 31; i++) {
  dbSessions.push({
    id: 's' + String(i).padStart(2, '0'),
    trainer_id: COACH,
    ended_at: dayStamp(i),
    client_id: i === 30 ? CLIENT_OLD : OTHER
  });
}

global.WBAuth.loadDrillHistory(CLIENT_OLD, { limit: 30 }).then(function (pack) {
  assert.strictEqual(pack.error, undefined);
  assert.deepStrictEqual(pack.sessions.map(function (row) { return row.id; }), ['s30']);
  assert.ok(pack.sessions.every(function (row) { return !row.drill_session_players; }));
  assert.strictEqual(pack.hasMore, false);
  assert.ok(sessionCalls.some(function (call) { return call.client === CLIENT_OLD && call.limit === 30 && !call.or; }));
  return global.WBAuth.loadDrillHistory('', { limit: 30 });
}).then(function (me) {
  assert.strictEqual(me.sessions.length, 30);
  assert.strictEqual(me.hasMore, true);
  assert.ok(me.cursor && me.cursor.id);
  assert.ok(sessionCalls.some(function (call) { return call.trainer === COACH; }));
  assert.ok(sessionCalls.some(function (call) { return call.client === COACH; }));
  return global.WBAuth.loadDrillHistory('', { limit: 30, cursor: me.cursor });
}).then(function (meMore) {
  assert.strictEqual(meMore.sessions.length, 1);
  assert.strictEqual(meMore.hasMore, false);
  const firstIds = {};
  return global.WBAuth.loadDrillHistory('', { limit: 30 }).then(function (again) {
    again.sessions.forEach(function (row) { firstIds[row.id] = true; });
    assert.ok(!firstIds[meMore.sessions[0].id]);
    return again;
  });
}).then(function () {
  dbSessions = [];
  for (let i = 0; i < 42; i++) {
    dbSessions.push({
      id: 'f' + String(i).padStart(2, '0'),
      trainer_id: OTHER,
      ended_at: '2026-12-28T' + String(10 + Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + ':00Z',
      client_id: CLIENT
    });
  }
  for (let i = 0; i < 5; i++) {
    dbSessions.push({
      id: 'own' + i,
      trainer_id: COACH,
      ended_at: '2026-11-0' + (i + 1) + 'T12:00:00Z',
      client_id: CLIENT
    });
  }
  dbSessions.push({
    id: 'both',
    trainer_id: COACH,
    ended_at: '2026-11-10T12:00:00Z',
    players: [{ client_id: COACH }, { client_id: CLIENT }]
  });
  dbSessions.push({
    id: 'played',
    trainer_id: OTHER,
    ended_at: '2026-11-11T12:00:00Z',
    players: [{ client_id: COACH }]
  });
  dbSessions.push({
    id: 'blank',
    trainer_id: COACH,
    ended_at: null,
    client_id: CLIENT
  });
  return global.WBAuth.loadDrillHistory('', { limit: 30 });
}).then(function (own) {
  const ids = own.sessions.map(function (row) { return row.id; });
  assert.ok(ids.indexOf('own0') !== -1);
  assert.ok(ids.indexOf('own4') !== -1);
  assert.ok(ids.indexOf('both') !== -1);
  assert.ok(ids.indexOf('played') !== -1);
  assert.ok(ids.indexOf('blank') !== -1);
  assert.strictEqual(ids.filter(function (id) { return id === 'both'; }).length, 1);
  assert.ok(ids.every(function (id) { return id.indexOf('f') !== 0; }));
  assert.strictEqual(own.sessions.length, 8);
  assert.strictEqual(own.hasMore, false);
  assert.strictEqual(ids[0], 'blank');

  dbSessions = [];
  for (let i = 0; i < 35; i++) {
    dbSessions.push({
      id: 'c' + String(i).padStart(2, '0'),
      trainer_id: COACH,
      ended_at: '2026-10-' + String(28 - Math.floor(i / 2)).padStart(2, '0') + 'T' + String(10 + (i % 2)).padStart(2, '0') + ':00:00Z',
      client_id: CLIENT
    });
  }
  return global.WBAuth.loadDrillHistory('', { limit: 30 });
}).then(function (page1) {
  assert.strictEqual(page1.sessions.length, 30);
  assert.strictEqual(page1.hasMore, true);
  const page1Ids = page1.sessions.map(function (row) { return row.id; });
  dbSessions.unshift({
    id: 'newer',
    trainer_id: COACH,
    ended_at: '2026-12-31T12:00:00Z',
    client_id: CLIENT
  });
  return global.WBAuth.loadDrillHistory('', { limit: 30, cursor: page1.cursor }).then(function (page2) {
    const page2Ids = page2.sessions.map(function (row) { return row.id; });
    assert.strictEqual(page2Ids.indexOf('newer'), -1);
    page2Ids.forEach(function (id) { assert.strictEqual(page1Ids.indexOf(id), -1); });
    const all = page1Ids.concat(page2Ids).sort();
    const expected = [];
    for (let i = 0; i < 35; i++) expected.push('c' + String(i).padStart(2, '0'));
    assert.deepStrictEqual(all, expected.sort());
    assert.strictEqual(page2.hasMore, false);
  });
}).then(function () {
  dbSessions = [];
  for (let i = 0; i < 31; i++) {
    dbSessions.push({
      id: 'k' + String(i).padStart(2, '0'),
      trainer_id: COACH,
      ended_at: dayStamp(i),
      client_id: CLIENT_OLD
    });
  }
  sessionCalls.length = 0;
  return global.WBAuth.loadDrillHistory(CLIENT_OLD, { limit: 30 });
}).then(function (clientPage) {
  assert.strictEqual(clientPage.sessions.length, 30);
  assert.strictEqual(clientPage.hasMore, true);
  assert.ok(sessionCalls.every(function (call) { return call.client === CLIENT_OLD; }));
  assert.ok(clientPage.sessions.every(function (row) { return !row.drill_session_players; }));
  sessionCalls.length = 0;
  return global.WBAuth.loadDrillHistory(CLIENT_OLD, { limit: 30, cursor: clientPage.cursor }).then(function (clientMore) {
    assert.strictEqual(clientMore.sessions.length, 1);
    assert.strictEqual(clientMore.hasMore, false);
    assert.ok(sessionCalls.some(function (call) { return call.client === CLIENT_OLD && call.or.indexOf('ended_at.lt.') !== -1; }));
    assert.strictEqual(clientPage.sessions.concat(clientMore.sessions).length, 31);
    console.log('SPEED SKILLS HISTORY AUTH OK');
  });
}).catch(function (err) {
  console.error(err);
  process.exit(1);
});
