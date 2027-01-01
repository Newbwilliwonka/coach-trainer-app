// Profile read uses one profiles query. A failed wide read is reported.
// A missing-column error is not retried. A listing-rule failure shows its
// real message. No network.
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
  global.__wbTestDb = sessionDb(function () {
    return {
      select: function (cols) {
        return {
          eq: function () {
            return {
              maybeSingle: function () {
                calls.push(cols);
                return Promise.resolve({
                  data: null,
                  error: { code: '42703', message: 'column verified_until does not exist' }
                });
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.profile(), function (err) {
    assert.strictEqual(err.code, '42703');
    assert.ok(String(err.message).indexOf('verified_until') !== -1);
    return true;
  });
  assert.strictEqual(calls.length, 1, 'failed wide read is not retried');
  assert.ok(calls[0].indexOf('verified_until') !== -1, 'wide read is tried first');

  const saveCalls = [];
  global.__wbTestDb = sessionDb(function () {
    return {
      update: function () {
        return {
          eq: function () {
            return {
              select: function (cols) {
                return {
                  single: function () {
                    saveCalls.push(cols);
                    return Promise.resolve({
                      data: null,
                      error: { code: '42703', message: 'column profiles.banned_at does not exist' }
                    });
                  }
                };
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProfile({
    display_name: 'Ada Coach',
    online_only: true,
    bio: 'Hi',
    listed: true,
    service_type: 'online'
  }), function (err) {
    assert.strictEqual(err.message, 'Couldn\'t save your profile. Check your connection and try again.');
    return true;
  });
  assert.strictEqual(saveCalls.length, 1, 'missing banned_at is not retried');
  assert.ok(saveCalls[0].indexOf('banned_at') !== -1, 'save still asks for banned_at');

  const listingCalls = [];
  global.__wbTestDb = sessionDb(function () {
    return {
      update: function (payload) {
        listingCalls.push(payload);
        return {
          eq: function () {
            return {
              select: function () {
                return {
                  single: function () {
                    return Promise.resolve({
                      data: null,
                      error: {
                        code: '23514',
                        message: 'new row for relation "profiles" violates check constraint "profiles_listed_service"',
                        details: 'Failing row contains (listed, service_type).'
                      }
                    });
                  }
                };
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProfile({
    display_name: 'Ada Coach',
    online_only: false,
    bio: 'Hi',
    listed: true,
    service_type: null
  }), function (err) {
    assert.strictEqual(err.message, 'Choose Online, In person, or In Person and Online.');
    return true;
  });
  assert.strictEqual(listingCalls.length, 1, 'listing-rule failure is not retried');
  assert.strictEqual(listingCalls[0].listed, true);
  assert.strictEqual(listingCalls[0].service_type, null);

  global.__wbTestDb = sessionDb(function () {
    return {
      update: function () {
        return {
          eq: function () {
            return {
              select: function () {
                return {
                  single: function () {
                    return Promise.resolve({
                      data: null,
                      error: {
                        code: '23502',
                        message: 'null value in column "service_type" of relation "profiles" violates not-null constraint'
                      }
                    });
                  }
                };
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProfile({
    display_name: 'Ada Coach',
    online_only: false,
    bio: 'Hi',
    listed: true,
    service_type: null
  }), function (err) {
    assert.strictEqual(err.message, 'Choose Online, In person, or In Person and Online.');
    return true;
  });

  global.__wbTestDb = sessionDb(function () {
    return {
      update: function () {
        return {
          eq: function () {
            return {
              select: function () {
                return {
                  single: function () {
                    return Promise.resolve({
                      data: null,
                      error: { message: 'Failed to fetch' }
                    });
                  }
                };
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProfile({
    display_name: 'Ada Coach',
    online_only: true,
    bio: 'Hi',
    listed: true,
    service_type: 'online'
  }), function (err) {
    assert.strictEqual(err.message, 'Failed to fetch');
    return true;
  });

  global.__wbTestDb = sessionDb(function () {
    return {
      update: function () {
        return {
          eq: function () {
            return {
              select: function () {
                return {
                  single: function () {
                    return Promise.resolve({
                      data: null,
                      error: {
                        code: '23514',
                        message: 'new row for relation "profiles" violates check constraint "profiles_bio_len"'
                      }
                    });
                  }
                };
              }
            };
          }
        };
      }
    };
  });
  await assert.rejects(global.WBAuth.saveProfile({
    display_name: 'Ada Coach',
    online_only: true,
    bio: 'Hi',
    listed: false,
    service_type: null
  }), function (err) {
    assert.strictEqual(err.message, 'new row for relation "profiles" violates check constraint "profiles_bio_len"');
    return true;
  });

  delete global.__wbTestDb;
  console.log('profile-load ok', { wideSelects: selects.length, failedSelects: calls.length, saveCalls: saveCalls.length });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
