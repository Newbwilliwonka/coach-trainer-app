// trainerSaveClientInfo payload, uuid gate, and friendly errors. No network.
const assert = require('assert');

global.window = global;
global.WBAuth = null;
require('../auth.js');

const ADA = '33333333-3333-4333-8333-333333333333';

(async () => {
  const bad = await WBAuth.trainerSaveClientInfo('not-a-uuid', { height_cm: 170 }).then(
    function () { return ''; },
    function (err) { return err.message; }
  );
  assert.strictEqual(bad, 'Could not save client info.');

  let seen = null;
  global.__wbTestDb = {
    rpc: function (name, args) {
      seen = { name: name, args: args };
      return Promise.resolve({
        data: { birthday: '1991-03-14', sex: 'female', height_cm: 170.2, weight_kg: 64.41, goals: ['General health and fitness'], goals_other: null },
        error: null
      });
    }
  };
  const saved = await WBAuth.trainerSaveClientInfo(ADA, {
    height_cm: 170.2,
    weight_kg: 64.41,
    birthday: '1990-01-01',
    sex: 'male'
  });
  assert.strictEqual(seen.name, 'trainer_save_client_info');
  assert.strictEqual(seen.args.p_client, ADA);
  assert.deepStrictEqual(seen.args.p_fields, { height_cm: 170.2, weight_kg: 64.41 });
  assert.strictEqual(saved.birthday, '1991-03-14');

  seen = null;
  await WBAuth.trainerSaveClientInfo(ADA, { goals: ['Athletic performance'], goals_other: '' });
  assert.deepStrictEqual(seen.args.p_fields, { goals: ['Athletic performance'], goals_other: null });

  global.__wbTestDb = {
    rpc: function () {
      return Promise.resolve({
        data: null,
        error: { code: '23514', message: 'new row for relation "client_info" violates check constraint "client_info_weight"' }
      });
    }
  };
  const weightErr = await WBAuth.trainerSaveClientInfo(ADA, { weight_kg: 1 }).then(
    function () { return ''; },
    function (err) { return err.message; }
  );
  assert.strictEqual(weightErr, 'Weight must be between 3 and 1100 lb.');

  global.__wbTestDb = {
    rpc: function () {
      return Promise.resolve({
        data: null,
        error: { code: '23514', message: 'new row for relation "client_info" violates check constraint "client_info_height"' }
      });
    }
  };
  const heightErr = await WBAuth.trainerSaveClientInfo(ADA, { height_cm: 1 }).then(
    function () { return ''; },
    function (err) { return err.message; }
  );
  assert.strictEqual(heightErr, 'Height must be between 1 ft and 9 ft 2 in.');

  console.log('CLIENT VIEW AUTH OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
