// Profile read uses one profiles query, and falls back to parallel extras
// when a column is missing. No network.
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

function sessionDb(from) {
  return {
    auth: {
      getSession: function () {
        return Promise.resolve({ data: { session: { user: { id: 'u1', email: 'ada@example.com' } } }, error: null });
      }
    },
    from: from,
    rpc: function () {
      return Promise.resolve({ data: { full_access: true, can_join_free_client: false }, error: null });
    }
  };
}

const wideRow = {
  id: 'u1',
  email: 'ada@example.com',
  membership: 'trainer',
  intended_plan: 'trainer',
  display_name: 'Ada Coach',
  city: null,
  state: null,
  online_only: false,
  bio: 'Hi',
  avatar_path: 'u1/avatar.jpg',
  verified_until: null,
  access_approved: true,
  listed: true,
  service_type: 'online',
  billing_status: 'active',
  stripe_customer_id: 'cus_1',
  complimentary: false,
  beta_locked: true,
  plan_ended_at: null,
  cancel_at: null,
  trainer_left_grace_until: null
};

(async function () {
  const selects = [];
  global.__wbTestDb = sessionDb(function () {
    return {
      select: function (cols) {
        return {
          eq: function () {
            return {
              maybeSingle: function () {
                selects.push(cols);
                return Promise.resolve({ data: wideRow, error: null });
              }
            };
          }
        };
      }
    };
  });
  const row = await global.WBAuth.profile();
  assert.strictEqual(selects.length, 1, 'one profiles read');
  assert.ok(selects[0].indexOf('access_approved') === -1);
  assert.ok(selects[0].indexOf('banned_at') !== -1);
  assert.ok(selects[0].indexOf('trainer_left_grace_until') !== -1);
  assert.ok(selects[0].indexOf('billing_status') !== -1);
  assert.ok(selects[0].indexOf('display_name') !== -1);
  assert.strictEqual(row.membership, 'trainer');
  assert.strictEqual(row.full_access, true);
  assert.strictEqual(row.listed, true);
  assert.strictEqual(row.service_type, 'online');
  assert.strictEqual(row.billing_status, 'active');
  assert.strictEqual(row.beta_locked, true);
  assert.strictEqual(row.profileReady, true);
  assert.strictEqual(row.avatar_path, 'u1/avatar.jpg');

  const calls = [];
  let inflight = 0;
  let maxInflight = 0;
  global.__wbTestDb = sessionDb(function () {
    return {
      select: function (cols) {
        return {
          eq: function () {
            return {
              maybeSingle: function () {
                inflight += 1;
                maxInflight = Math.max(maxInflight, inflight);
                calls.push(cols);
                return new Promise(function (resolve) {
                  setTimeout(function () {
                    inflight -= 1;
                    if (cols.indexOf('verified_until') !== -1 && cols.indexOf('display_name') !== -1) {
                      resolve({ data: null, error: { code: '42703', message: 'column verified_until does not exist' } });
                      return;
                    }
                    if (cols.indexOf('display_name') !== -1) {
                      resolve({
                        data: {
                          id: 'u1', email: 'ada@example.com', membership: 'enthusiast', intended_plan: 'enthusiast',
                          display_name: 'Ada', city: null, state: null, online_only: false, bio: null, avatar_path: null
                        },
                        error: null
                      });
                      return;
                    }
                    const data = {};
                    cols.split(',').forEach(function (name) {
                      name = name.trim();
                      if (name === 'banned_at') data.banned_at = null;
                      else if (name === 'listed') data.listed = false;
                      else data[name] = null;
                    });
                    resolve({ data: data, error: null });
                  }, 30);
                });
              }
            };
          }
        };
      }
    };
  });
  const fallback = await global.WBAuth.profile();
  assert.ok(calls.length > 1, 'fallback still reads the row');
  assert.ok(calls[0].indexOf('verified_until') !== -1, 'wide read is tried first');
  assert.ok(maxInflight >= 4, 'extra profile fields load together, saw ' + maxInflight);
  assert.strictEqual(fallback.membership, 'enthusiast');
  assert.strictEqual(fallback.banned_at, null);
  assert.strictEqual(fallback.full_access, true);
  assert.strictEqual(fallback.profileReady, true);
  delete global.__wbTestDb;
  console.log('profile-load ok', { wideSelects: selects.length, fallbackSelects: calls.length, maxInflight: maxInflight });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
