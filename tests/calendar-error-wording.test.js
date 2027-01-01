// Calendar load and invite-save failures use the plain coach messages.
// Stubbed database client, no live database.
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

function dbWith(handler) {
  return {
    auth: {
      getSession: function () {
        return Promise.resolve({ data: { session: { user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'ada@example.com' } } }, error: null });
      }
    },
    from: handler
  };
}

(async function () {
  global.__wbTestDb = dbWith(function () {
    var chain = {
      select: function () { return chain; },
      eq: function () { return chain; },
      in: function () { return chain; },
      order: function () { return chain; },
      limit: function () { return chain; },
      gt: function () { return chain; },
      then: function (ok, bad) {
        return Promise.resolve({
          data: null,
          error: { code: 'PGRST204', message: "Could not find the 'starts_at' column of 'program_entries' in the schema cache" }
        }).then(ok, bad);
      }
    };
    return chain;
  });
  await assert.rejects(global.WBAuth.programEntries('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t load the shared calendar. Showing what\'s saved on this device.');
    return true;
  });
  await assert.rejects(global.WBAuth.programEntriesFor(['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa']), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t load the shared calendar. Showing what\'s saved on this device.');
    return true;
  });

  global.__wbTestDb = dbWith(function () {
    return {
      upsert: function (row) {
        assert.ok(row.invitees, 'invitees stay on the save');
        return Promise.resolve({
          data: null,
          error: { code: 'PGRST204', message: "Could not find the 'invitees' column of 'program_entries' in the schema cache" }
        });
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProgramEntry({
    ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    id: 'pg-invite',
    workoutId: 'circuit',
    workoutName: 'Circuit',
    date: '2027-01-01',
    start: '09:00',
    end: '10:00',
    presence: 'trainer',
    invites: ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
  }), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t save to the server. Check your connection and try again.');
    return true;
  });

  global.__wbTestDb = dbWith(function () {
    return {
      upsert: function () {
        return Promise.resolve({
          data: null,
          error: { code: '23505', message: 'duplicate key value violates unique constraint "program_entries_owner_id_local_id_key"' }
        });
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProgramEntry({
    ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    id: 'pg-dup',
    workoutId: 'push',
    workoutName: 'Push',
    date: '2027-01-01',
    start: '09:00',
    end: '10:00',
    presence: 'solo'
  }), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t save to the server. Check your connection and try again.');
    assert.ok(err.message.indexOf('duplicate key') === -1);
    return true;
  });

  global.__wbTestDb = dbWith(function () {
    return {
      upsert: function () {
        return Promise.resolve({
          data: null,
          error: { code: 'P0001', message: 'Invite only linked clients.' }
        });
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProgramEntry({
    ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    id: 'pg-invite-rule',
    workoutId: 'circuit',
    workoutName: 'Circuit',
    date: '2027-01-01',
    start: '09:00',
    end: '10:00',
    presence: 'trainer',
    invites: ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']
  }), function (err) {
    assert.strictEqual(err.message, 'Invite only linked clients.');
    assert.strictEqual(err.code, 'P0001');
    return true;
  });

  global.__wbTestDb = {
    rpc: function () {
      return Promise.resolve({
        data: null,
        error: { code: '23505', message: 'duplicate key value violates unique constraint "program_entries_owner_id_local_id_key"' }
      });
    }
  };
  await assert.rejects(global.WBAuth.circuitGuestRemove('placement-1'), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t remove that circuit. Check your connection and try again.');
    assert.ok(err.message.indexOf('duplicate key') === -1);
    assert.notStrictEqual(err.message, 'Couldn\'t save to the server. Check your connection and try again.');
    return true;
  });

  global.__wbTestDb = {
    rpc: function () {
      return Promise.resolve({
        data: null,
        error: { code: 'P0001', message: 'That circuit was not found.' }
      });
    }
  };
  await assert.rejects(global.WBAuth.circuitGuestRemove('placement-1'), function (err) {
    assert.strictEqual(err.message, 'That circuit was not found.');
    assert.strictEqual(err.code, 'P0001');
    return true;
  });

  global.__wbTestDb = {
    rpc: function () {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
  };
  await assert.rejects(global.WBAuth.circuitGuestRemove('placement-1'), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t remove that circuit. Check your connection and try again.');
    return true;
  });

  delete global.__wbTestDb;
  console.log('calendar error wording ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
