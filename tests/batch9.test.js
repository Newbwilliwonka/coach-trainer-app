// Background Sweep Batch 9 source checks: r5 routes, biometrics permission, workouts subtitles.
// node tests/batch9.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

assert.ok(/function r5Batch9Kind\(\) \{[\s\S]*ownAccountPage\(\)[\s\S]*page === 'workouts'[\s\S]*parts\[2\] === 'edit'/.test(appSrc), 'Batch 9 r5 covers own Account, Workouts list, and Workout builder');
assert.ok(/if \(r5Batch5Kind\(\) \|\| r5Batch7Kind\(\) \|\| r5Batch8Kind\(\) \|\| r5Batch9Kind\(\)\) return true;/.test(appSrc), 'r5PageOn includes Batch 9');
assert.ok(/document\.body\.classList\.toggle\('r5-account', batch9 === 'account'\);/.test(appSrc), 'r5-account follows own Account');
assert.ok(/document\.body\.classList\.toggle\('r5-workouts', batch9 === 'workouts'\);/.test(appSrc), 'r5-workouts follows the Workouts list');
assert.ok(/function canEditBiometrics\(profile\) \{[\s\S]*if \(clientAccountView\) return true;[\s\S]*WBProfile\.isAdminEmail[\s\S]*return id === 'trainer' \|\| id === 'master_trainer';/.test(appSrc), 'canEditBiometrics keeps client view and admin, and drops Enthusiast');
assert.ok(appSrc.indexOf('id === \'enthusiast\' || id === \'trainer\' || id === \'master_trainer\'') === -1, 'Enthusiast is no longer a biometrics editor');
assert.ok(appSrc.indexOf('bio-gate') === -1, 'Account biometrics no longer renders the upgrade notice');
assert.ok(appSrc.indexOf('The following metrics should be filled out with the help of your trainer') === -1, 'Account uses the short trainer note');
assert.ok(/id="bio-close"/.test(appSrc), 'Biometrics View ends with Close');
assert.ok(/id="bio-mode-seg"/.test(appSrc), 'Trainer and Master Trainer get the View | Edit switch');
assert.ok(appSrc.indexOf('You can run it') === -1 && appSrc.indexOf('You can edit it') === -1, 'Workouts list rows omit the extra permission subtitle');
assert.ok(/body\.wp-account #bio-close\{[\s\S]*background:#e5e7eb;color:#111827/.test(cssSrc), 'Close is the light-gray beveled button');
assert.ok(/body\.wp-account #client-info #bio-metrics \.client-stat,[\s\S]*background:rgba\(243,244,246,0\.30\)/.test(cssSrc), 'Account read-only boxes use 30% light gray');
assert.ok(/html\.wb-app body\.r5-page\.field-page::before\{[\s\S]*background:transparent/.test(cssSrc), 'r5 field pages hide the old photo plate');

console.log('BATCH 9 SOURCE OK');
