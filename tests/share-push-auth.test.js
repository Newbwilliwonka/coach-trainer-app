// pushOwn skips share_push when signed out and sends p_expected_user when signed in.
// No live database.
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

const USER = '33333333-3333-4333-8333-333333333333';
const OTHER = '11111111-1111-4111-8111-111111111111';

let session = { user: { id: USER, email: 'fan@example.com' } };
const rpcCalls = [];

global.__wbTestDb = {
  auth: {
    getSession: function () {
      return Promise.resolve({ data: { session: session }, error: null });
    }
  },
  rpc: function (name, args) {
    rpcCalls.push({ name: name, args: args });
    return Promise.resolve({ data: { ok: true, workouts: 0, sessions: 0 }, error: null });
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

  console.log('SHARE PUSH AUTH OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
