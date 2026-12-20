// Custom exercise image upload, signed URLs, delete, and cache reset.
// No network. node tests/exercise-images-auth.test.js
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

let currentUser = USER_A;
let signed = 0;
let batch = 0;
const uploads = [];
const removed = [];
const signedPaths = [];

function blob(type) {
  return { type: type || 'image/jpeg', size: 12 };
}

global.__wbTestDb = {
  auth: {
    getSession: function () {
      return Promise.resolve({
        data: { session: currentUser ? { user: { id: currentUser, email: currentUser + '@example.com' } } : null },
        error: null
      });
    },
    signOut: function () {
      currentUser = '';
      return Promise.resolve({ error: null });
    }
  },
  storage: {
    from: function (bucket) {
      assert.strictEqual(bucket, 'exercise-images');
      return {
        upload: function (path, file, opts) {
          uploads.push({ path: path, type: file && file.type, opts: opts });
          return Promise.resolve({ data: { path: path }, error: null });
        },
        createSignedUrl: function (path, ttl) {
          signed += 1;
          signedPaths.push(path);
          assert.strictEqual(ttl, 3600);
          if (path.indexOf('missing') !== -1) return Promise.resolve({ data: null, error: { message: 'missing' } });
          return Promise.resolve({ data: { signedUrl: 'https://cdn.example/' + path + '?t=' + signed } });
        },
        createSignedUrls: function (paths, ttl) {
          batch += 1;
          assert.strictEqual(ttl, 3600);
          return Promise.resolve({
            data: paths.map(function (path) {
              signed += 1;
              signedPaths.push(path);
              return { path: path, signedUrl: 'https://cdn.example/' + path + '?t=' + signed };
            }),
            error: null
          });
        },
        remove: function (paths) {
          removed.push(paths.slice());
          return Promise.resolve({ data: paths, error: null });
        }
      };
    }
  }
};

(async function () {
  const path = await global.WBAuth.uploadExerciseImage('img_press', blob('image/png'));
  assert.strictEqual(path, USER_A + '/img_press.png');
  assert.strictEqual(uploads[0].path, path);
  assert.strictEqual(uploads[0].opts.contentType, 'image/png');
  assert.strictEqual(uploads[0].opts.upsert, true);

  const first = await global.WBAuth.exerciseImageUrl(path);
  const second = await global.WBAuth.exerciseImageUrl(path);
  assert.strictEqual(first, second);
  assert.strictEqual(signed, 1, 'the signed URL is reused');
  assert.strictEqual(global.WBAuth.exerciseImageUrlSync(path), first);
  assert.strictEqual(global.WBAuth.exerciseImageKnown(path), true);

  const warmed = await global.WBAuth.warmExerciseImageUrls([
    path,
    USER_A + '/img_row.webp',
    USER_A + '/img_row.webp'
  ]);
  assert.strictEqual(batch, 1, 'batch warm uses createSignedUrls');
  assert.ok(warmed[path]);
  assert.ok(warmed[USER_A + '/img_row.webp']);
  const signedAfterWarm = signed;
  await global.WBAuth.warmExerciseImageUrls([path, USER_A + '/img_row.webp']);
  assert.strictEqual(signed, signedAfterWarm, 'warmed URLs stay cached');

  const miss = await global.WBAuth.exerciseImageUrl(USER_A + '/missing.jpg');
  assert.strictEqual(miss, '');
  const beforeMiss = signed;
  await global.WBAuth.exerciseImageUrl(USER_A + '/missing.jpg');
  assert.strictEqual(signed, beforeMiss, 'a miss is not requested again immediately');

  const realNow = Date.now;
  Date.now = function () { return realNow() + 51 * 60 * 1000; };
  const refreshed = await global.WBAuth.exerciseImageUrl(path);
  Date.now = realNow;
  assert.notStrictEqual(refreshed, first);
  assert.ok(signed > signedAfterWarm, 'an expired signed URL is refreshed');

  await global.WBAuth.deleteExerciseImage([path, USER_A + '/img_row.webp']);
  assert.deepStrictEqual(removed[0], [path, USER_A + '/img_row.webp']);
  assert.strictEqual(global.WBAuth.exerciseImageKnown(path), false);

  const again = await global.WBAuth.exerciseImageUrl(USER_A + '/img_keep.jpg');
  assert.ok(again);
  await global.WBAuth.signOut();
  currentUser = USER_A;
  assert.strictEqual(global.WBAuth.exerciseImageKnown(USER_A + '/img_keep.jpg'), false, 'sign-out clears the image URL cache');

  const aUrl = await global.WBAuth.exerciseImageUrl(USER_A + '/img_keep.jpg');
  currentUser = USER_B;
  const bUrl = await global.WBAuth.exerciseImageUrl(USER_A + '/img_keep.jpg');
  assert.notStrictEqual(aUrl, bUrl, 'switching accounts does not reuse the previous signed URL');

  await assert.rejects(function () {
    return global.WBAuth.uploadExerciseImage('../etc', blob());
  }, function (err) {
    assert.strictEqual(err.message, 'Could not save the image.');
    return true;
  });

  delete global.__wbTestDb;
  console.log('exercise-images-auth ok', { signed: signed, batch: batch });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
