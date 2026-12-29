// Google Calendar event building, diffing, OAuth, and cleanup. No network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

(async function () {
  const gcal = await import('../supabase/functions/_shared/gcal.mjs');
  const handlers = await import('../supabase/functions/_shared/gcal-handlers.mjs');

  assert.strictEqual(gcal.SCOPE, 'https://www.googleapis.com/auth/calendar.app.created');
  assert.ok(!gcal.SCOPE.includes('calendar.events'));
  assert.ok(gcal.SCOPE !== 'https://www.googleapis.com/auth/calendar');
  const url = gcal.authUrl('abc123state', 'client-id');
  assert.strictEqual(gcal.scopeIsAppCreatedOnly(url), true);
  const params = new URL(url).searchParams;
  assert.strictEqual(params.get('client_id'), 'client-id');
  assert.strictEqual(params.get('redirect_uri'), 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth');
  assert.strictEqual(params.get('response_type'), 'code');
  assert.strictEqual(params.get('access_type'), 'offline');
  assert.strictEqual(params.get('prompt'), 'consent');
  assert.strictEqual(params.get('state'), 'abc123state');
  assert.ok(url.indexOf('https://accounts.google.com/o/oauth2/v2/auth?') === 0);
  assert.strictEqual(gcal.safeOrigin('https://evil.example'), 'https://coachtrainerapp.com');
  assert.strictEqual(gcal.safeOrigin('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.strictEqual(gcal.safeOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.strictEqual(gcal.returnUrl('https://coachtrainerapp.com', 'connected'), 'https://coachtrainerapp.com/#/programs?gcal=connected');
  assert.strictEqual(gcal.returnUrl('https://evil.example', 'nope'), 'https://coachtrainerapp.com/#/programs?gcal=error');

  assert.strictEqual(gcal.safeTitle('Morning lift – ada@example.com'), 'Morning lift – Client');
  assert.strictEqual(gcal.safeTitle('ada@example.com'), 'Client');
  assert.strictEqual(gcal.safeTitle('Coach day'), 'Coach day');
  assert.strictEqual(gcal.safeTitle(''), 'Workout');

  const zone = 'America/Guayaquil';
  const free = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Morning lift', day: '2026-11-12', start: '09:00', end: '10:30' },
    { id: 'guest-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Saturday circuit', day: '2026-11-14', start: '08:00', end: '09:00' }
  ];
  const enthusiast = [
    { id: '22222222-2222-4222-8222-222222222222', title: 'Fan lift', day: '2026-11-13', start: '06:00', end: '07:00' },
    { id: 'guest-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', title: 'Saturday circuit', day: '2026-11-14', start: null, end: null }
  ];
  const trainer = [
    { id: '33333333-3333-4333-8333-333333333333', title: 'Coach day', day: '2026-11-12', start: '07:00', end: '08:00' },
    { id: '44444444-4444-4444-8444-444444444444', title: 'Morning lift – Jane', day: '2026-11-12', start: '09:00', end: '10:30' }
  ];
  const master = [
    { id: '55555555-5555-4555-8555-555555555555', title: 'Master day', day: '2026-11-15', start: '05:00', end: '06:00' },
    { id: '66666666-6666-4666-8666-666666666666', title: 'Free lift – Client', day: '2026-11-14', start: '11:00', end: '12:00' }
  ];
  assert.ok(!master[1].title.includes('@'));
  assert.ok(trainer[1].title.indexOf('Jane') > 0);
  assert.ok(free.some(function (row) { return row.id.indexOf('guest-') === 0; }));
  assert.ok(enthusiast.some(function (row) { return row.id.indexOf('guest-') === 0; }));

  const timed = gcal.googleEvent(free[0], zone);
  assert.strictEqual(timed.summary, 'Morning lift');
  assert.strictEqual(timed.description, 'https://coachtrainerapp.com');
  assert.strictEqual(timed.start.dateTime, '2026-11-12T09:00:00');
  assert.strictEqual(timed.start.timeZone, zone);
  assert.strictEqual(timed.end.dateTime, '2026-11-12T10:30:00');
  const allday = gcal.googleEvent(enthusiast[1], zone);
  assert.strictEqual(allday.start.date, '2026-11-14');
  assert.strictEqual(allday.end.date, '2026-11-15');
  const named = gcal.googleEvent({ title: 'Morning lift – ada@example.com', day: '2026-11-12', start: '09:00', end: '10:00' }, zone);
  assert.strictEqual(named.summary, 'Morning lift – Client');
  assert.ok(JSON.stringify(named).indexOf('@') === -1);

  const hashA = await gcal.payloadHash(trainer[1], zone);
  const hashB = await gcal.payloadHash(Object.assign({}, trainer[1], { title: 'Morning lift – Janet' }), zone);
  assert.notStrictEqual(hashA, hashB);
  const same = await gcal.payloadHash(trainer[1], zone);
  assert.strictEqual(hashA, same);

  const prepared = await gcal.prepareEvents(trainer, zone);
  const plan = gcal.planDiff(prepared, [
    { source_key: trainer[0].id, google_event_id: 'g1', payload_hash: prepared[0].hash },
    { source_key: trainer[1].id, google_event_id: 'g2', payload_hash: 'stale' },
    { source_key: 'gone', google_event_id: 'g3', payload_hash: 'old' }
  ]);
  assert.deepStrictEqual(plan.insert.map(function (row) { return row.source_key; }), []);
  assert.deepStrictEqual(plan.unchanged.map(function (row) { return row.source_key; }), [trainer[0].id]);
  assert.deepStrictEqual(plan.patch.map(function (row) { return row.google_event_id; }), ['g2']);
  assert.deepStrictEqual(plan.remove.map(function (row) { return row.google_event_id; }), ['g3']);

  const fresh = gcal.planDiff(prepared, []);
  assert.strictEqual(fresh.insert.length, 2);
  assert.strictEqual(fresh.patch.length, 0);
  assert.strictEqual(fresh.remove.length, 0);

  assert.strictEqual(gcal.isInvalidGrant({ error: 'invalid_grant' }), true);
  assert.strictEqual(gcal.isNotFound(404), true);
  assert.strictEqual(gcal.isNotFound(200), false);

  const material = 'test-token-key';
  const secret = await gcal.encryptSecret('refresh-1', material);
  assert.ok(secret.indexOf('refresh-1') === -1);
  assert.strictEqual(await gcal.decryptSecret(secret, material), 'refresh-1');
  await assert.rejects(function () { return gcal.decryptSecret(secret, 'other'); });

  function memory() {
    const bag = { connections: {}, map: [], states: [], approved: {}, events: {}, queue: [] };
    return {
      bag: bag,
      async insertState(row) { bag.states.push(Object.assign({ used_at: null }, row)); },
      async consumeState(state) {
        const row = bag.states.filter(function (item) {
          return item.state === state && !item.used_at && Date.parse(item.expires_at) > Date.now();
        })[0];
        if (!row) return null;
        row.used_at = new Date().toISOString();
        return { user_id: row.user_id, return_origin: row.return_origin };
      },
      async approved(id) { return bag.approved[id] !== false; },
      async getConnection(id) { return bag.connections[id] || null; },
      async saveConnection(row) { bag.connections[row.user_id] = Object.assign({}, bag.connections[row.user_id] || {}, row); },
      async saveTokens(id, fields) { bag.connections[id] = Object.assign({}, bag.connections[id], fields); },
      async saveCalendar(id, calendarId, summary) {
        bag.connections[id].calendar_id = calendarId;
        bag.connections[id].calendar_summary = summary;
        bag.connections[id].status = 'connected';
      },
      async listEvents(id) { return bag.events[id] || { timezone: 'UTC', events: [] }; },
      async listMap(id) { return bag.map.filter(function (row) { return row.user_id === id; }); },
      async upsertMap(row) {
        bag.map = bag.map.filter(function (item) { return !(item.user_id === row.user_id && item.source_key === row.source_key); });
        bag.map.push(row);
      },
      async deleteMap(id, key) {
        bag.map = bag.map.filter(function (item) { return !(item.user_id === id && item.source_key === key); });
      },
      async clearMap(id) { bag.map = bag.map.filter(function (item) { return item.user_id !== id; }); },
      async claimSync(id) {
        const row = bag.connections[id];
        if (!row || row.status === 'needs_reconnect') return { claimed: false };
        if (row.sync_locked_until && Date.parse(row.sync_locked_until) > Date.now()) return { claimed: false };
        const token = 'lock-' + id + '-' + (bag.claims = (bag.claims || 0) + 1);
        row.sync_locked_until = new Date(Date.now() + 120000).toISOString();
        row.sync_lock_token = token;
        const queued = bag.queue.filter(function (item) { return item.user_id === id; })[0];
        return { claimed: true, dirty_at: queued ? queued.dirty_at : null, lock_token: token };
      },
      async markReconnect(id, message) {
        if (bag.connections[id]) {
          bag.connections[id].status = 'needs_reconnect';
          bag.connections[id].last_error = message;
          bag.connections[id].access_token = null;
          bag.connections[id].sync_locked_until = null;
          bag.connections[id].sync_lock_token = null;
        }
        bag.queue = bag.queue.filter(function (row) { return row.user_id !== id; });
      },
      async markSynced(id, dirtyAt) {
        const row = bag.connections[id];
        if (row) {
          row.status = row.status === 'needs_reconnect' ? row.status : 'connected';
          row.last_error = null;
        }
        const queued = bag.queue.filter(function (item) { return item.user_id === id; })[0];
        const current = queued ? queued.dirty_at : null;
        const same = current == null ? dirtyAt == null : current === dirtyAt;
        if (same) bag.queue = bag.queue.filter(function (item) { return item.user_id !== id; });
        return { kept: !same, dirty_at: current };
      },
      async releaseSync(id, token) {
        const row = bag.connections[id];
        if (!row || !token || row.sync_lock_token !== token) return;
        row.sync_locked_until = null;
        row.sync_lock_token = null;
      },
      async failQueue(id, message) {
        const queued = bag.queue.filter(function (item) { return item.user_id === id; })[0];
        if (queued) queued.last_error = message;
        else bag.queue.push({ user_id: id, dirty_at: new Date().toISOString(), last_error: message });
      },
      async deleteUserRows(id) {
        delete bag.connections[id];
        bag.map = bag.map.filter(function (item) { return item.user_id !== id; });
        bag.states = bag.states.filter(function (item) { return item.user_id !== id; });
        bag.queue = bag.queue.filter(function (item) { return item.user_id !== id; });
      },
      async queueSync(id) {
        if (bag.queue.filter(function (row) { return row.user_id === id; }).length) return;
        const now = Date.now();
        bag.queue.push({
          user_id: id,
          dirty_at: new Date(now).toISOString(),
          attempts: 0,
          next_retry_at: new Date(now + 5 * 60 * 1000).toISOString()
        });
      },
      async dueUsers() { return bag.queue.map(function (row) { return row.user_id; }); },
      async status(id) {
        const row = bag.connections[id];
        if (!row) return { connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false };
        return {
          connected: row.status === 'connected' && !!row.calendar_id,
          calendar_summary: row.calendar_summary || 'Coach Trainer',
          needs_reconnect: row.status === 'needs_reconnect'
        };
      }
    };
  }

  const env = { GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', GCAL_TOKEN_KEY: material };
  const db = memory();
  const user = '77777777-7777-4777-8777-777777777777';
  db.bag.approved[user] = true;
  db.bag.events[user] = { timezone: zone, events: free };
  const started = await handlers.startOauth({ db: db, env: env, userId: user, origin: 'https://coachtrainerapp.com' });
  assert.strictEqual(started.status, 200);
  const startedBody = JSON.parse(await started.text());
  assert.strictEqual(gcal.scopeIsAppCreatedOnly(startedBody.url), true);
  const state = new URL(startedBody.url).searchParams.get('state');
  assert.strictEqual(db.bag.states.length, 1);
  assert.strictEqual(db.bag.states[0].user_id, user);

  const calls = [];
  function fakeFetch(target, init) {
    const href = String(target);
    calls.push(init && init.method ? init.method + ' ' + href : href);
    if (href.indexOf('oauth2.googleapis.com/token') !== -1) {
      return jsonResponse(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 });
    }
    if (href.indexOf('/calendars') !== -1 && init && init.method === 'POST' && href.indexOf('/events') === -1) {
      const body = JSON.parse(init.body);
      assert.strictEqual(body.summary, 'Coach Trainer');
      return jsonResponse(200, { id: 'cal-1', summary: 'Coach Trainer' });
    }
    if (href.indexOf('/events') !== -1 && init && init.method === 'POST') {
      const body = JSON.parse(init.body);
      assert.ok(body.summary.indexOf('@') === -1);
      assert.strictEqual(gcal.validGoogleEventId(body.id), true);
      return jsonResponse(200, { id: body.id });
    }
    return jsonResponse(200, {});
  }
  const finished = await handlers.finishOauth({
    db: db,
    env: env,
    fetchImpl: fakeFetch,
    url: 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth?code=the-code&state=' + state
  });
  assert.strictEqual(finished.status, 302);
  assert.strictEqual(finished.headers.get('location'), 'https://coachtrainerapp.com/#/programs?gcal=connected');
  assert.strictEqual(db.bag.connections[user].calendar_id, 'cal-1');
  assert.ok(db.bag.connections[user].refresh_token.indexOf('refresh-1') === -1);
  assert.strictEqual(db.bag.map.length, 2);
  assert.strictEqual(db.bag.queue.filter(function (row) { return row.user_id === user; }).length, 0);
  const again = await handlers.finishOauth({
    db: db,
    env: env,
    fetchImpl: fakeFetch,
    url: 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth?code=the-code&state=' + state
  });
  assert.strictEqual(again.headers.get('location'), 'https://coachtrainerapp.com/#/programs?gcal=error');

  const status = await db.status(user);
  assert.deepStrictEqual(status, { connected: true, calendar_summary: 'Coach Trainer', needs_reconnect: false });
  assert.ok(!Object.prototype.hasOwnProperty.call(status, 'refresh_token'));

  const changed = Object.assign({}, free[0], { title: 'Morning lift updated' });
  db.bag.events[user] = { timezone: zone, events: [changed] };
  const patchCalls = [];
  const patchFetch = function (target, init) {
    patchCalls.push((init && init.method) + ' ' + String(target));
    if (String(target).indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-2', expires_in: 3600 });
    if (init && init.method === 'PATCH') return jsonResponse(200, { id: 'kept' });
    if (init && init.method === 'DELETE') return jsonResponse(204, {});
    return jsonResponse(500, { error: 'unexpected' });
  };
  db.bag.connections[user].token_expires_at = new Date(Date.now() - 1000).toISOString();
  const patched = await gcal.runSync({ db: db, google: gcal.googleClient({ fetch: patchFetch, clientId: 'client-id', clientSecret: 'client-secret' }), userId: user, material: material });
  assert.strictEqual(patched.ok, true);
  assert.ok(patchCalls.some(function (line) { return line.indexOf('PATCH') === 0; }));
  assert.ok(patchCalls.some(function (line) { return line.indexOf('DELETE') === 0; }));
  assert.strictEqual(db.bag.map.filter(function (row) { return row.user_id === user; }).length, 1);

  const lost = memory();
  lost.bag.approved[user] = true;
  lost.bag.events[user] = { timezone: 'UTC', events: master };
  lost.bag.connections[user] = {
    user_id: user,
    refresh_token: await gcal.encryptSecret('refresh-lost', material),
    access_token: null,
    token_expires_at: null,
    calendar_id: 'missing-cal',
    calendar_summary: 'Coach Trainer',
    status: 'connected'
  };
  lost.bag.map.push({ user_id: user, source_key: 'stale', google_event_id: 'old', payload_hash: 'x' });
  const lostCalls = [];
  const lostFetch = function (target, init) {
    const href = String(target);
    const method = init && init.method;
    lostCalls.push(method + ' ' + href);
    if (href.indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-lost', expires_in: 3600 });
    if (method === 'POST' && href.indexOf('/events') === -1) return jsonResponse(200, { id: 'cal-new', summary: 'Coach Trainer' });
    if (method === 'GET') return jsonResponse(404, { error: { errors: [{ reason: 'notFound' }] } });
    if (method === 'POST' && href.indexOf('/events') !== -1) return jsonResponse(200, { id: 'new-' + lostCalls.length });
    if (method === 'PATCH' || method === 'DELETE') return jsonResponse(404, { error: { code: 404 } });
    return jsonResponse(500, {});
  };
  const healed = await gcal.runSync({
    db: lost,
    google: gcal.googleClient({ fetch: lostFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(healed.ok, true);
  assert.strictEqual(healed.recreated, true);
  assert.strictEqual(lost.bag.connections[user].calendar_id, 'cal-new');
  assert.ok(lost.bag.map.every(function (row) { return row.source_key !== 'stale'; }));
  assert.strictEqual(lost.bag.map.length, 2);
  assert.ok(lostCalls.some(function (line) { return line.indexOf('POST') === 0 && line.indexOf('/calendars') !== -1 && line.indexOf('/events') === -1; }));

  const revoked = memory();
  revoked.bag.connections[user] = {
    user_id: user,
    refresh_token: await gcal.encryptSecret('revoked', material),
    calendar_id: 'cal-1',
    status: 'connected',
    calendar_summary: 'Coach Trainer'
  };
  const grantFetch = function (target) {
    if (String(target).indexOf('/token') !== -1) return jsonResponse(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
    throw new Error('events should not be called');
  };
  const broken = await gcal.runSync({
    db: revoked,
    google: gcal.googleClient({ fetch: grantFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(broken.needsReconnect, true);
  assert.strictEqual(revoked.bag.connections[user].status, 'needs_reconnect');
  const reconnect = await revoked.status(user);
  assert.strictEqual(reconnect.connected, false);
  assert.strictEqual(reconnect.needs_reconnect, true);

  const goneCalls = [];
  const goneFetch = function (target, init) {
    goneCalls.push((init && init.method) + ' ' + String(target));
    if (String(target).indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-gone', expires_in: 60 });
    if (String(target).indexOf('/revoke') !== -1) return jsonResponse(200, {});
    if (init && init.method === 'DELETE') return jsonResponse(404, {});
    return jsonResponse(500, {});
  };
  await gcal.disconnectUser({
    db: db,
    google: gcal.googleClient({ fetch: goneFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(db.bag.connections[user], undefined);
  assert.strictEqual(db.bag.map.filter(function (row) { return row.user_id === user; }).length, 0);
  assert.ok(goneCalls.some(function (line) { return line.indexOf('DELETE') === 0; }));
  assert.ok(goneCalls.some(function (line) { return line.indexOf('/revoke') !== -1; }));

  const eventKey = await gcal.googleEventId('cal-1', free[0].id);
  assert.strictEqual(gcal.validGoogleEventId(eventKey), true);
  assert.strictEqual(await gcal.googleEventId('cal-1', free[0].id), eventKey);
  assert.notStrictEqual(await gcal.googleEventId('cal-2', free[0].id), eventKey);

  const conflictDb = memory();
  const conflictUser = '99999999-9999-4999-8999-999999999999';
  conflictDb.bag.connections[conflictUser] = {
    user_id: conflictUser,
    refresh_token: await gcal.encryptSecret('refresh-conflict', material),
    access_token: await gcal.encryptSecret('access-conflict', material),
    token_expires_at: new Date(Date.now() + 3600000).toISOString(),
    calendar_id: 'cal-conflict',
    calendar_summary: 'Coach Trainer',
    status: 'connected'
  };
  conflictDb.bag.events[conflictUser] = {
    timezone: 'UTC',
    events: [{ id: 'src-1', title: 'Morning lift', day: '2026-11-12', start: '09:00', end: '10:00' }]
  };
  const conflictCalls = [];
  const conflictFetch = function (target, init) {
    const method = init && init.method;
    conflictCalls.push(method);
    if (method === 'POST') return jsonResponse(409, { error: { message: 'Conflict' } });
    if (method === 'PATCH') {
      const body = JSON.parse(init.body);
      assert.ok(!body.id);
      return jsonResponse(200, {});
    }
    return jsonResponse(500, {});
  };
  const conflicted = await gcal.runSync({
    db: conflictDb,
    google: gcal.googleClient({ fetch: conflictFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: conflictUser,
    material: material
  });
  assert.strictEqual(conflicted.ok, true);
  assert.deepStrictEqual(conflictCalls, ['POST', 'PATCH']);
  assert.strictEqual(conflictDb.bag.map[0].google_event_id, await gcal.googleEventId('cal-conflict', 'src-1'));

  const raceDb = memory();
  const raceUser = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  raceDb.bag.connections[raceUser] = {
    user_id: raceUser,
    refresh_token: await gcal.encryptSecret('refresh-race', material),
    access_token: await gcal.encryptSecret('access-race', material),
    token_expires_at: new Date(Date.now() + 3600000).toISOString(),
    calendar_id: 'cal-race',
    status: 'connected',
    calendar_summary: 'Coach Trainer'
  };
  raceDb.bag.queue.push({ user_id: raceUser, dirty_at: '2026-12-01T12:00:00.000Z' });
  let raceReads = 0;
  raceDb.listEvents = async function () {
    raceReads += 1;
    const queued = raceDb.bag.queue.filter(function (row) { return row.user_id === raceUser; })[0];
    if (queued) queued.dirty_at = '2026-12-01T12:0' + raceReads + ':00.000Z';
    if (raceReads === 1) {
      return { timezone: 'UTC', events: [{ id: 'src-a', title: 'First', day: '2026-11-12', start: '09:00', end: '10:00' }] };
    }
    return { timezone: 'UTC', events: [
      { id: 'src-a', title: 'First', day: '2026-11-12', start: '09:00', end: '10:00' },
      { id: 'src-b', title: 'Second', day: '2026-11-13', start: '09:00', end: '10:00' }
    ] };
  };
  const raceInserted = [];
  const raceFetch = function (target, init) {
    if (init && init.method === 'POST') {
      raceInserted.push(JSON.parse(init.body).summary);
      return jsonResponse(200, { id: JSON.parse(init.body).id });
    }
    return jsonResponse(200, {});
  };
  const raced = await gcal.runSync({
    db: raceDb,
    google: gcal.googleClient({ fetch: raceFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: raceUser,
    material: material
  });
  assert.strictEqual(raced.queued, true);
  assert.deepStrictEqual(raceInserted, ['First', 'Second']);
  assert.strictEqual(raceDb.bag.queue.filter(function (row) { return row.user_id === raceUser; }).length, 1);
  assert.strictEqual(raceDb.bag.connections[raceUser].sync_lock_token, null);

  let releaseFirst;
  const hold = new Promise(function (resolve) { releaseFirst = resolve; });
  const lockDb = memory();
  const lockUser = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  lockDb.bag.connections[lockUser] = {
    user_id: lockUser,
    refresh_token: await gcal.encryptSecret('refresh-lock', material),
    access_token: await gcal.encryptSecret('access-lock', material),
    token_expires_at: new Date(Date.now() + 3600000).toISOString(),
    calendar_id: 'cal-lock',
    status: 'connected',
    calendar_summary: 'Coach Trainer'
  };
  lockDb.bag.events[lockUser] = {
    timezone: 'UTC',
    events: [{ id: 'src-lock', title: 'Locked', day: '2026-11-12', start: '09:00', end: '10:00' }]
  };
  let lockReads = 0;
  let lockInserts = 0;
  const lockFetch = function (target, init) {
    if (init && init.method === 'POST') {
      lockInserts += 1;
      return jsonResponse(200, { id: JSON.parse(init.body).id });
    }
    return jsonResponse(200, {});
  };
  const lockGoogle = gcal.googleClient({ fetch: lockFetch, clientId: 'client-id', clientSecret: 'client-secret' });
  let holding = false;
  lockDb.listEvents = async function () {
    lockReads += 1;
    if (lockReads === 1) {
      holding = true;
      await hold;
    }
    return lockDb.bag.events[lockUser];
  };
  const firstSync = gcal.runSync({ db: lockDb, google: lockGoogle, userId: lockUser, material: material });
  while (!holding) await new Promise(function (resolve) { setTimeout(resolve, 5); });
  const secondSync = await gcal.runSync({ db: lockDb, google: lockGoogle, userId: lockUser, material: material });
  assert.strictEqual(secondSync.locked, true);
  releaseFirst();
  const firstResult = await firstSync;
  assert.strictEqual(firstResult.ok, true);
  assert.strictEqual(lockInserts, 1);

  const other = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const drainDb = memory();
  function connect(id) {
    drainDb.bag.connections[id] = {
      user_id: id,
      refresh_token: secret,
      access_token: secret,
      token_expires_at: new Date(Date.now() + 3600000).toISOString(),
      calendar_id: 'cal-' + id.slice(0, 8),
      status: 'connected',
      calendar_summary: 'Coach Trainer'
    };
    drainDb.bag.events[id] = { timezone: 'UTC', events: [] };
    drainDb.bag.queue.push({ user_id: id, dirty_at: '2026-12-01T12:00:00.000Z', next_retry_at: '2026-12-01T12:00:00.000Z' });
  }
  connect(user);
  connect(other);
  const drainedIds = [];
  const realSync = handlers.syncOne;
  const drainCtx = {
    userId: user,
    service: false,
    env: env,
    fetchImpl: function () { return jsonResponse(200, {}); },
    db: drainDb
  };
  drainDb.listEvents = async function (id) {
    drainedIds.push(id);
    return { timezone: 'UTC', events: [] };
  };
  const drainReq = { method: 'POST', json: async function () { return {}; } };
  const drained = await handlers.handleSync(drainReq, drainCtx);
  assert.strictEqual(drained.status, 200);
  const drainedBody = JSON.parse(await drained.text());
  assert.strictEqual(drainedBody.drained, 1);
  assert.ok(drainedIds.indexOf(user) !== -1);
  assert.ok(drainedIds.indexOf(other) !== -1);
  assert.strictEqual(realSync, handlers.syncOne);

  const authSrc = read('auth.js');
  const saveCircuit = authSrc.slice(authSrc.indexOf('saveCircuit:'), authSrc.indexOf('deleteCircuit:'));
  const deleteCircuit = authSrc.slice(authSrc.indexOf('deleteCircuit:'), authSrc.indexOf('function kickGoogleCalendar'));
  assert.ok(saveCircuit.indexOf('kickGoogleCalendar()') !== -1);
  assert.ok(deleteCircuit.indexOf('kickGoogleCalendar()') !== -1);

  const sql = read('supabase/migrations/20261201193000_gcal_sync.sql');
  [
    'gcal_oauth_states',
    'gcal_connections',
    'gcal_event_map',
    'gcal_sync_queue',
    'gcal_connection_status',
    'gcal_events_for_user',
    'calendar_feed_for_token',
    'guest-',
    'circuit_placement_invites',
    'share_with_trainer',
    'enable row level security',
    'revoke all on public.gcal_connections from public, anon, authenticated',
    'grant execute on function public.gcal_connection_status() to authenticated',
    'revoke all on function public.gcal_events_for_user(uuid) from public, anon, authenticated',
    'pg_cron',
    'exception when others then',
    'gcal_claim_sync',
    'gcal_finish_sync',
    'gcal_release_sync',
    'sync_lock_token',
    'gcal_touch_circuit',
    'gcal_circuits_touch',
    'private.gcal_sync_config',
    'GCAL_SYNC_SECRET'
  ].forEach(function (bit) {
    assert.ok(sql.indexOf(bit) !== -1, bit);
  });
  assert.ok(sql.indexOf('grant select') === -1 || sql.indexOf('grant select, insert, update, delete on public.gcal_connections to service_role') !== -1);
  assert.ok(sql.indexOf('to authenticated') === -1 || sql.indexOf('gcal_connections to authenticated') === -1);

  const config = read('supabase/config.toml');
  assert.ok(config.indexOf('[functions.gcal-oauth]') !== -1);
  assert.ok(config.indexOf('[functions.gcal-sync]') !== -1);
  assert.ok(/\[functions\.gcal-oauth\]\s*verify_jwt = false/.test(config));
  assert.ok(/\[functions\.gcal-sync\]\s*verify_jwt = false/.test(config));
  const oauthFn = read('supabase/functions/gcal-oauth/index.ts');
  const syncFn = read('supabase/functions/gcal-sync/index.ts');
  assert.ok(oauthFn.indexOf('supabase.auth.getUser(jwt)') !== -1);
  assert.ok(syncFn.indexOf('supabase.auth.getUser(jwt)') !== -1);
  assert.ok(oauthFn.indexOf("auth: 'none'") !== -1);
  assert.ok(read('supabase/functions/delete-account/index.ts').indexOf('disconnectUser') !== -1);
  const app = read('app.js');
  assert.ok(app.indexOf('settings-google') === -1);
  assert.ok(app.indexOf('loadGoogle') !== -1);
  assert.ok(app.indexOf("invoke('gcal-sync'") !== -1 || read('auth.js').indexOf("invoke('gcal-sync'") !== -1);

  const claimedAt = '2026-12-01T12:00:00.000Z';
  const newerAt = '2026-12-01T12:05:00.000Z';
  const rpcCalls = [];
  function query(table, queueRow) {
    const state = { table: table, op: '', payload: null, filters: [] };
    const api = {
      select: function () { state.op = 'select'; return api; },
      update: function (payload) { state.op = 'update'; state.payload = payload; return api; },
      insert: function (payload) {
        state.op = 'insert';
        state.payload = payload;
        rpcCalls.push(state);
        return Promise.resolve({ error: null });
      },
      eq: function (column, value) { state.filters.push([column, value]); return api; },
      maybeSingle: function () {
        rpcCalls.push(state);
        return Promise.resolve({ data: table === 'gcal_sync_queue' ? queueRow : null, error: null });
      },
      then: function (resolve, reject) {
        rpcCalls.push(state);
        return Promise.resolve({ error: null }).then(resolve, reject);
      }
    };
    return api;
  }
  const stringAdmin = {
    rpc: function (name) {
      if (name === 'gcal_claim_sync') {
        return Promise.resolve({
          data: JSON.stringify({ claimed: true, dirty_at: claimedAt, lock_token: 'lock-string' }),
          error: null
        });
      }
      if (name === 'gcal_finish_sync') {
        return Promise.resolve({
          data: JSON.stringify({ kept: true, dirty_at: newerAt }),
          error: null
        });
      }
      return Promise.resolve({ data: null, error: null });
    },
    from: function () { return query('unused', null); }
  };
  const parsedDb = handlers.supabaseDb(stringAdmin);
  const parsedClaim = await parsedDb.claimSync(user);
  assert.strictEqual(parsedClaim.claimed, true);
  assert.strictEqual(parsedClaim.dirty_at, claimedAt);
  assert.strictEqual(parsedClaim.lock_token, 'lock-string');
  const parsedFinish = await parsedDb.markSynced(user, claimedAt);
  assert.strictEqual(parsedFinish.kept, true);
  assert.strictEqual(parsedFinish.dirty_at, newerAt);

  const failAdmin = {
    rpc: function () { return Promise.resolve({ data: null, error: null }); },
    from: function (table) {
      return query(table, { attempts: 1, dirty_at: newerAt });
    }
  };
  const failDb = handlers.supabaseDb(failAdmin);
  await failDb.failQueue(user, 'Google was down', claimedAt);
  const queueUpdate = rpcCalls.filter(function (row) {
    return row.table === 'gcal_sync_queue' && row.op === 'update';
  })[0];
  assert.ok(queueUpdate, 'failQueue should update the queue');
  assert.ok(!Object.prototype.hasOwnProperty.call(queueUpdate.payload, 'next_retry_at'), JSON.stringify(queueUpdate.payload));
  assert.deepStrictEqual(queueUpdate.filters, [['user_id', user], ['dirty_at', newerAt]]);

  const freshCalls = [];
  function freshQuery(table, queueRow) {
    const state = { table: table, op: '', payload: null, filters: [] };
    const api = {
      select: function () { state.op = 'select'; return api; },
      update: function (payload) { state.op = 'update'; state.payload = payload; return api; },
      insert: function (payload) {
        state.op = 'insert';
        state.payload = payload;
        freshCalls.push(state);
        return Promise.resolve({ error: null });
      },
      eq: function (column, value) { state.filters.push([column, value]); return api; },
      maybeSingle: function () {
        freshCalls.push(state);
        return Promise.resolve({ data: table === 'gcal_sync_queue' ? queueRow : null, error: null });
      },
      then: function (resolve, reject) {
        freshCalls.push(state);
        return Promise.resolve({ error: null }).then(resolve, reject);
      }
    };
    return api;
  }
  const freshAdmin = {
    rpc: function () { return Promise.resolve({ data: null, error: null }); },
    from: function (table) { return freshQuery(table, { attempts: 0, dirty_at: newerAt }); }
  };
  await handlers.supabaseDb(freshAdmin).failQueue(user, 'Google was down', null);
  await handlers.supabaseDb(freshAdmin).failQueue(user, 'Google was down', '');
  const freshUpdates = freshCalls.filter(function (row) {
    return row.table === 'gcal_sync_queue' && row.op === 'update';
  });
  assert.strictEqual(freshUpdates.length, 2);
  freshUpdates.forEach(function (row) {
    assert.ok(!Object.prototype.hasOwnProperty.call(row.payload, 'next_retry_at'), JSON.stringify(row.payload));
    assert.deepStrictEqual(row.filters, [['user_id', user], ['dirty_at', newerAt]]);
  });

  const followDb = memory();
  const followUser = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  followDb.bag.connections[followUser] = {
    user_id: followUser,
    refresh_token: await gcal.encryptSecret('refresh-follow', material),
    access_token: await gcal.encryptSecret('access-follow', material),
    token_expires_at: new Date(Date.now() + 3600000).toISOString(),
    calendar_id: 'cal-follow',
    status: 'connected',
    calendar_summary: 'Coach Trainer'
  };
  followDb.bag.events[followUser] = {
    timezone: 'UTC',
    events: [{ id: 'src-follow', title: 'Follow', day: '2026-11-12', start: '09:00', end: '10:00' }]
  };
  followDb.claimSync = async function () {
    return { claimed: true, dirty_at: claimedAt, lock_token: 'lock-follow' };
  };
  let followReads = 0;
  followDb.listEvents = async function () {
    followReads += 1;
    if (followReads > 1) throw new Error('second pass failed');
    return followDb.bag.events[followUser];
  };
  followDb.markSynced = async function () {
    return { kept: true, dirty_at: newerAt };
  };
  const followFailures = [];
  followDb.failQueue = async function (id, message, dirtyAt) {
    followFailures.push({ id: id, dirtyAt: dirtyAt });
  };
  const followResult = await handlers.syncOne({
    db: followDb,
    env: env,
    fetchImpl: function (target, init) {
      if (init && init.method === 'POST') return jsonResponse(200, { id: JSON.parse(init.body).id });
      return jsonResponse(200, {});
    }
  }, followUser);
  assert.strictEqual(followResult.ok, false);
  assert.deepStrictEqual(followFailures, [{ id: followUser, dirtyAt: newerAt }]);

  const failFirst = memory();
  const failUser = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  failFirst.bag.approved[failUser] = true;
  failFirst.bag.events[failUser] = { timezone: 'UTC', events: free };
  const failStart = await handlers.startOauth({ db: failFirst, env: env, userId: failUser, origin: 'https://coachtrainerapp.com' });
  const failState = new URL(JSON.parse(await failStart.text()).url).searchParams.get('state');
  const failFetch = function (target, init) {
    const href = String(target);
    if (href.indexOf('oauth2.googleapis.com/token') !== -1) {
      return jsonResponse(200, { access_token: 'access-fail', refresh_token: 'refresh-fail', expires_in: 3600 });
    }
    if (href.indexOf('/calendars') !== -1 && init && init.method === 'POST' && href.indexOf('/events') === -1) {
      return jsonResponse(200, { id: 'cal-fail', summary: 'Coach Trainer' });
    }
    return jsonResponse(500, { error: 'google down' });
  };
  const failDone = await handlers.finishOauth({
    db: failFirst,
    env: env,
    fetchImpl: failFetch,
    url: 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth?code=the-code&state=' + failState
  });
  assert.strictEqual(failDone.status, 302);
  assert.strictEqual(failDone.headers.get('location'), 'https://coachtrainerapp.com/#/programs?gcal=connected');
  assert.strictEqual(failFirst.bag.connections[failUser].calendar_id, 'cal-fail');
  assert.strictEqual(failFirst.bag.queue.filter(function (row) { return row.user_id === failUser; }).length, 1);

  function queueAdmin(opts) {
    opts = opts || {};
    return {
      rpc: function () { return Promise.resolve({ data: null, error: null }); },
      from: function (table) {
        const state = { table: table, op: '', payload: null, filters: [] };
        const api = {
          select: function () { state.op = 'select'; return api; },
          update: function (payload) { state.op = 'update'; state.payload = payload; return api; },
          insert: function (payload) {
            state.op = 'insert';
            state.payload = payload;
            return Promise.resolve({ error: opts.insertError || null });
          },
          upsert: function (payload, options) {
            state.op = 'upsert';
            state.payload = payload;
            state.options = options;
            return Promise.resolve({ error: opts.upsertError || null });
          },
          eq: function () { return api; },
          maybeSingle: function () {
            if (opts.readError) return Promise.resolve({ data: null, error: opts.readError });
            return Promise.resolve({ data: opts.queueRow || null, error: null });
          },
          then: function (resolve, reject) {
            const writeError = state.op === 'update'
              ? (table === 'gcal_connections' ? opts.connError : opts.updateError)
              : null;
            return Promise.resolve({ error: writeError || null }).then(resolve, reject);
          }
        };
        return api;
      }
    };
  }
  await assert.rejects(function () {
    return handlers.supabaseDb(queueAdmin({ readError: { message: 'queue read failed' } })).failQueue(user, 'Google was down', claimedAt);
  });
  await assert.rejects(function () {
    return handlers.supabaseDb(queueAdmin({ queueRow: null, insertError: { message: 'queue insert failed', code: 'XX000' } })).failQueue(user, 'Google was down', claimedAt);
  });
  await handlers.supabaseDb(queueAdmin({ queueRow: null, insertError: { message: 'duplicate', code: '23505' } })).failQueue(user, 'Google was down', claimedAt);
  await assert.rejects(function () {
    return handlers.supabaseDb(queueAdmin({
      queueRow: { attempts: 1, dirty_at: newerAt },
      updateError: { message: 'queue update failed' }
    })).failQueue(user, 'Google was down', claimedAt);
  });
  await assert.rejects(function () {
    return handlers.supabaseDb(queueAdmin({
      queueRow: { attempts: 1, dirty_at: claimedAt },
      updateError: { message: 'queue retry update failed' }
    })).failQueue(user, 'Google was down', claimedAt);
  });
  await assert.rejects(function () {
    return handlers.supabaseDb(queueAdmin({
      queueRow: { attempts: 1, dirty_at: claimedAt },
      connError: { message: 'connection write failed' }
    })).failQueue(user, 'Google was down', claimedAt);
  });
  const capCalls = [];
  const capAdmin = queueAdmin({ queueRow: { attempts: 1000, dirty_at: claimedAt } });
  const capFrom = capAdmin.from;
  capAdmin.from = function (table) {
    const api = capFrom(table);
    const update = api.update;
    api.update = function (payload) { capCalls.push(payload); return update(payload); };
    return api;
  };
  await handlers.supabaseDb(capAdmin).failQueue(user, 'Google was down', claimedAt);
  assert.strictEqual(capCalls[0].attempts, 1000);

  const queued = [];
  const upsertAdmin = {
    rpc: function () { return Promise.resolve({ data: null, error: null }); },
    from: function () {
      return {
        upsert: function (payload, options) {
          queued.push({ payload: payload, options: options });
          return Promise.resolve({ error: null });
        }
      };
    }
  };
  await handlers.supabaseDb(upsertAdmin).queueSync(user);
  assert.strictEqual(queued.length, 1);
  assert.strictEqual(queued[0].payload.user_id, user);
  assert.strictEqual(queued[0].payload.attempts, 0);
  assert.deepStrictEqual(queued[0].options, { onConflict: 'user_id', ignoreDuplicates: true });
  assert.ok(Date.parse(queued[0].payload.next_retry_at) - Date.parse(queued[0].payload.dirty_at) === 5 * 60 * 1000);

  const logged = [];
  const realError = console.error;
  console.error = function () { logged.push(Array.prototype.slice.call(arguments).join(' ')); };
  try {
    const queueFailDb = memory();
    queueFailDb.bag.connections[user] = {
      user_id: user,
      refresh_token: await gcal.encryptSecret('refresh-queue', material),
      access_token: await gcal.encryptSecret('access-queue', material),
      token_expires_at: new Date(Date.now() + 3600000).toISOString(),
      calendar_id: 'cal-queue',
      status: 'connected',
      calendar_summary: 'Coach Trainer'
    };
    queueFailDb.bag.events[user] = { timezone: 'UTC', events: free };
    queueFailDb.failQueue = async function () { throw new Error('secret-should-not-log user ' + user); };
    const queuedFail = await handlers.syncOne({
      db: queueFailDb,
      env: env,
      fetchImpl: function () { return jsonResponse(500, { error: 'google down' }); }
    }, user);
    assert.strictEqual(queuedFail.ok, false);
    assert.deepStrictEqual(logged, ['gcal queue write failed']);
    assert.ok(logged.join(' ').indexOf('secret-should-not-log') === -1);
    assert.ok(logged.join(' ').indexOf(user) === -1);
  } finally {
    console.error = realError;
  }

  const dummySecret = 'ab'.repeat(32);
  let secretCalls = 0;
  const secretDb = {
    async syncSecretOk(secret) {
      secretCalls += 1;
      return secret === dummySecret;
    }
  };
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, ''), false);
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, null), false);
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, 'not-a-secret'), false);
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, 'A'.repeat(64)), false);
  assert.strictEqual(secretCalls, 0);
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, dummySecret), true);
  assert.strictEqual(await handlers.hasSyncSecret(secretDb, 'cd'.repeat(32)), false);
  assert.strictEqual(secretCalls, 2);
  assert.strictEqual(await handlers.hasSyncSecret({
    async syncSecretOk() { throw new Error('rpc down'); }
  }, dummySecret), false);
  assert.strictEqual(await handlers.hasSyncSecret({
    async syncSecretOk() { return 'true'; }
  }, dummySecret), false);

  const rpcErrorDb = handlers.supabaseDb({
    rpc: function () { return Promise.resolve({ data: true, error: { message: 'rpc failed' } }); }
  });
  assert.strictEqual(await rpcErrorDb.syncSecretOk(dummySecret), false);
  const rpcThrowDb = handlers.supabaseDb({
    rpc: function () { return Promise.reject(new Error('rpc threw')); }
  });
  assert.strictEqual(await rpcThrowDb.syncSecretOk(dummySecret), false);
  const rpcFalseDb = handlers.supabaseDb({
    rpc: function () { return Promise.resolve({ data: false, error: null }); }
  });
  assert.strictEqual(await rpcFalseDb.syncSecretOk(dummySecret), false);
  const rpcNullDb = handlers.supabaseDb({
    rpc: function () { return Promise.resolve({ data: null, error: null }); }
  });
  assert.strictEqual(await rpcNullDb.syncSecretOk(dummySecret), false);
  const rpcTrueDb = handlers.supabaseDb({
    rpc: function (name, args) {
      assert.strictEqual(name, 'gcal_sync_secret_ok');
      assert.strictEqual(args.p_secret, dummySecret);
      return Promise.resolve({ data: true, error: null });
    }
  });
  assert.strictEqual(await rpcTrueDb.syncSecretOk(dummySecret), true);

  const syncFnSrc = read('supabase/functions/gcal-sync/index.ts');
  assert.ok(syncFnSrc.indexOf('hasSyncSecret') !== -1);
  assert.ok(syncFnSrc.indexOf('x-gcal-sync-secret') !== -1);
  assert.ok(syncFnSrc.indexOf('syncSecretOk') === -1);
  assert.ok(/\[functions\.gcal-sync\]\s*verify_jwt = false/.test(read('supabase/config.toml')));

  const deniedDb = memory();
  deniedDb.bag.approved[user] = false;
  const deniedStart = await handlers.startOauth({ db: deniedDb, env: env, userId: user, origin: 'https://coachtrainerapp.com' });
  assert.strictEqual(deniedStart.status, 403);
  assert.strictEqual(JSON.parse(await deniedStart.text()).error, 'Choose a plan to continue.');
  const brokenAccess = memory();
  brokenAccess.approved = async function () { throw new Error('Could not connect Google Calendar.'); };
  await assert.rejects(function () {
    return handlers.startOauth({ db: brokenAccess, env: env, userId: user, origin: 'https://coachtrainerapp.com' });
  }, /Could not connect Google Calendar/);
  const gcalSrc = read('supabase/functions/_shared/gcal-handlers.mjs');
  assert.ok(gcalSrc.indexOf('access_approved') === -1);
  assert.ok(gcalSrc.indexOf('approval_removed') === -1);
  assert.ok(gcalSrc.indexOf("fail(mode.error, 'Could not connect Google Calendar.')") !== -1);

  console.log('gcal ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

function jsonResponse(status, body) {
  return {
    status: status,
    ok: status >= 200 && status < 300,
    text: async function () { return JSON.stringify(body); }
  };
}
