// Batch avatar signed URLs, cache sharing, and Hub avatar field mapping.
// No network. node tests/avatar-batch-auth.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.WBMembership = require('../membership.js');
require('../auth.js');

const root = path.join(__dirname, '..');
const authSrc = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
assert.ok(authSrc.indexOf("author_avatar_path,reply_count,reported,mine") !== -1);
assert.ok(authSrc.indexOf("author_verified,author_avatar_path,reported,mine") !== -1);
assert.ok(authSrc.indexOf("author_avatar_path,reporter_name,reporter_avatar_path") !== -1);
assert.ok(authSrc.indexOf('avatarPath: row.author_avatar_path') !== -1);
assert.ok(authSrc.indexOf('reporterAvatarPath: row.reporter_avatar_path') !== -1);

let batch = 0;
let single = 0;
let mode = 'batch';
const signedChunks = [];

global.__wbTestDb = {
  storage: {
    from: function (bucket) {
      assert.strictEqual(bucket, 'avatars');
      const api = {
        createSignedUrl: function (path, ttl) {
          single += 1;
          assert.strictEqual(ttl, 3600);
          if (path.indexOf('gone') !== -1) return Promise.resolve({ data: null, error: { message: 'missing' } });
          return Promise.resolve({ data: { signedUrl: 'https://cdn.example/' + path + '?s=' + single } });
        }
      };
      if (mode !== 'missing') {
        api.createSignedUrls = function (paths, ttl) {
          batch += 1;
          signedChunks.push(paths.slice());
          assert.strictEqual(ttl, 3600);
          if (mode === 'error') return Promise.resolve({ data: null, error: { message: 'batch failed' } });
          if (mode === 'throw') return Promise.reject(new Error('batch threw'));
          return Promise.resolve({
            data: paths.map(function (item) {
              if (item.indexOf('gone') !== -1) return { path: item, signedUrl: '', error: 'missing' };
              return { path: item, signedUrl: 'https://cdn.example/' + item + '?b=' + batch };
            }),
            error: null
          });
        };
      }
      return api;
    }
  }
};

(async function () {
  const empty = await global.WBAuth.avatarUrls([]);
  assert.deepStrictEqual(empty, {});
  assert.strictEqual(batch, 0);

  const warmed = await global.WBAuth.avatarUrls([
    'ada/avatar.jpg',
    'kim/avatar.jpg',
    'ada/avatar.jpg',
    '',
    null
  ]);
  assert.strictEqual(batch, 1, 'missing paths are signed in one batch');
  assert.strictEqual(single, 0, 'batch signing does not fall back when createSignedUrls works');
  assert.deepStrictEqual(signedChunks[0], ['ada/avatar.jpg', 'kim/avatar.jpg']);
  assert.ok(warmed['ada/avatar.jpg'].indexOf('https://cdn.example/ada/avatar.jpg') !== -1);
  assert.strictEqual(global.WBAuth.avatarUrlSync('ada/avatar.jpg'), warmed['ada/avatar.jpg']);
  assert.strictEqual(await global.WBAuth.avatarUrl('kim/avatar.jpg'), warmed['kim/avatar.jpg']);
  assert.strictEqual(batch, 1);
  assert.strictEqual(single, 0);

  const again = await global.WBAuth.avatarUrls(['ada/avatar.jpg', 'kim/avatar.jpg']);
  assert.strictEqual(batch, 1, 'cached paths are not signed again');
  assert.strictEqual(again['ada/avatar.jpg'], warmed['ada/avatar.jpg']);

  const mixed = await global.WBAuth.avatarUrls(['ada/avatar.jpg', 'pat/avatar.jpg']);
  assert.strictEqual(batch, 2, 'only the missing path is signed');
  assert.deepStrictEqual(signedChunks[1], ['pat/avatar.jpg']);
  assert.ok(mixed['pat/avatar.jpg']);

  const miss = await global.WBAuth.avatarUrls(['gone/avatar.jpg']);
  assert.strictEqual(miss['gone/avatar.jpg'], '');
  assert.strictEqual(global.WBAuth.avatarKnown('gone/avatar.jpg'), true);

  global.WBAuth.forgetAvatarUrl();
  mode = 'error';
  const beforeSingle = single;
  const fallback = await global.WBAuth.avatarUrls(['lee/avatar.jpg', 'max/avatar.jpg']);
  assert.ok(single > beforeSingle, 'a batch error falls back to createSignedUrl');
  assert.ok(fallback['lee/avatar.jpg'].indexOf('https://cdn.example/lee/avatar.jpg') !== -1);
  assert.ok(fallback['max/avatar.jpg']);

  global.WBAuth.forgetAvatarUrl();
  mode = 'missing';
  const beforeMissing = single;
  const noBatch = await global.WBAuth.avatarUrls(['noa/avatar.jpg']);
  assert.ok(single > beforeMissing, 'missing createSignedUrls falls back to createSignedUrl');
  assert.ok(noBatch['noa/avatar.jpg']);

  global.WBAuth.forgetAvatarUrl();
  mode = 'throw';
  const beforeThrow = single;
  const thrown = await global.WBAuth.avatarUrls(['rio/avatar.jpg']);
  assert.ok(single > beforeThrow, 'a thrown batch request falls back to createSignedUrl');
  assert.ok(thrown['rio/avatar.jpg']);

  const many = [];
  for (let i = 0; i < 1001; i++) many.push('u' + i + '/avatar.jpg');
  global.WBAuth.forgetAvatarUrl();
  mode = 'batch';
  const beforeChunk = batch;
  signedChunks.length = 0;
  const chunked = await global.WBAuth.avatarUrls(many);
  assert.strictEqual(batch, beforeChunk + 2, 'more than 1000 paths are signed in chunks');
  assert.strictEqual(signedChunks[0].length, 1000);
  assert.strictEqual(signedChunks[1].length, 1);
  assert.ok(chunked['u0/avatar.jpg']);
  assert.ok(chunked['u1000/avatar.jpg']);

  const first = await global.WBAuth.avatarUrl('solo/avatar.jpg');
  const shared = await global.WBAuth.avatarUrls(['solo/avatar.jpg']);
  assert.strictEqual(shared['solo/avatar.jpg'], first);

  delete global.__wbTestDb;
  console.log('avatar batch auth ok', { batch: batch, single: single });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
