// pushOwn skips share_push when signed out, sends p_expected_user, falls back
// to the 2-arg RPC when the live function is still old, and keeps auth errors.
// No live database.
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

const USER = '33333333-3333-4333-8333-333333333333';
const OTHER = '11111111-1111-4111-8111-111111111111';

let session = { user: { id: USER, email: 'fan@example.com' } };
const rpcCalls = [];
let rpcImpl = function () {
  return Promise.resolve({ data: { ok: true, workouts: 0, sessions: 0 }, error: null });
};

global.__wbTestDb = {
  auth: {
    getSession: function () {
      return Promise.resolve({ data: { session: session }, error: null });
    }
  },
  rpc: function (name, args) {
    rpcCalls.push({ name: name, args: args });
    return rpcImpl(name, args);
  }
};

(async function () {
  session = null;
  rpcCalls.length = 0;
  const signedOut = await global.WBAuth.pushOwn([], []);
  assert.deepStrictEqual(signedOut, { skipped: true, reason: 'signed_out' });
  assert.strictEqual(rpcCalls.length, 0);

  session = { user: { id: USER, email: 'fan@example.com' } };
  rpcCalls.length = 0;
  rpcImpl = function () {
    return Promise.resolve({ data: { ok: true, workouts: 0, sessions: 0 }, error: null });
  };
  await global.WBAuth.pushOwn([{ localId: 'wo_1' }], []);
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(rpcCalls[0].name, 'share_push');
  assert.deepStrictEqual(rpcCalls[0].args, {
    p_workouts: [{ localId: 'wo_1' }],
    p_sessions: [],
    p_expected_user: USER
  });

  rpcCalls.length = 0;
  await global.WBAuth.pushOwn([], [], OTHER);
  assert.strictEqual(rpcCalls[0].args.p_expected_user, OTHER);

  rpcCalls.length = 0;
  rpcImpl = function (name, args) {
    if (args && Object.prototype.hasOwnProperty.call(args, 'p_expected_user')) {
      return Promise.resolve({
        data: null,
        status: 404,
        error: {
          code: 'PGRST202',
          message: 'Could not find the function public.share_push(p_expected_user, p_sessions, p_workouts) in the schema cache'
        }
      });
    }
    return Promise.resolve({ data: { ok: true, workouts: 1, sessions: 0 }, error: null });
  };
  const fellBack = await global.WBAuth.pushOwn([{ localId: 'wo_1' }], []);
  assert.strictEqual(fellBack.ok, true);
  assert.strictEqual(rpcCalls.length, 2);
  assert.deepStrictEqual(rpcCalls[0].args.p_expected_user, USER);
  assert.deepStrictEqual(rpcCalls[1].args, { p_workouts: [{ localId: 'wo_1' }], p_sessions: [] });

  rpcCalls.length = 0;
  rpcImpl = function () {
    return Promise.resolve({
      data: null,
      status: 401,
      error: { status: 401, code: 'PGRST301', message: 'JWT expired' }
    });
  };
  await assert.rejects(function () { return global.WBAuth.pushOwn([], []); }, function (err) {
    assert.strictEqual(err.status, 401);
    assert.strictEqual(err.code, 'PGRST301');
    assert.match(String(err.message), /JWT expired/i);
    return true;
  });
  assert.strictEqual(rpcCalls.length, 1);
  assert.strictEqual(rpcCalls[0].args.p_expected_user, USER);

  rpcCalls.length = 0;
  rpcImpl = function () {
    return Promise.resolve({
      data: null,
      status: 403,
      error: { status: 403, code: '42501', message: 'permission denied for function share_push' }
    });
  };
  await assert.rejects(function () { return global.WBAuth.pushOwn([], []); }, function (err) {
    assert.strictEqual(err.status, 403);
    assert.strictEqual(err.code, '42501');
    return true;
  });
  assert.strictEqual(rpcCalls.length, 1);

  console.log('SHARE PUSH AUTH OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
