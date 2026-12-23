// Background Sweep Batch 6: Sign in, Create account, and Forgot password.
// node tests/auth-bg.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

assert.ok(/function r5Batch6Kind\(\) \{[\s\S]*page === 'signin' \|\| page === 'join' \|\| page === 'forgot'/.test(appSrc), 'Batch 6 r5 covers sign-in, create account, and forgot password');
assert.ok(/if \(r5Batch2Kind\(\) \|\| r5Batch4Kind\(\) \|\| r5Batch6Kind\(\)\) return true;/.test(appSrc), 'r5PageOn includes Batch 6 auth screens');
assert.ok(/document\.body\.classList\.toggle\('r5-auth', r5Batch6Kind\(\) === 'auth'\);/.test(appSrc), 'r5-auth class follows the three Batch 6 routes');
assert.ok(!/page === 'reset'/.test(appSrc.slice(appSrc.indexOf('function r5Batch6Kind'), appSrc.indexOf('function r5PageOn'))), 'reset stays off Batch 6');
assert.ok(/body\.r5-auth \.gate input\{[^}]*background-color:#ffffff;border:1px solid #6b7280;border-radius:4px/.test(cssSrc), 'auth fields are solid white with 4px corners');
assert.ok(/body\.r5-auth \.gate input\{[^}]*box-shadow:0 1px 2px rgba\(17,24,39,\.08\) inset,0 1px 0 rgba\(255,255,255,\.8\)/.test(cssSrc), 'auth fields keep the approved inset');
assert.ok(/body\.r5-auth \.gate button\.pri\{[^}]*border-radius:4px/.test(cssSrc), 'auth primary buttons use 4px corners');
assert.ok(/body\.r5-auth \.gate button\.pri\{[^}]*box-shadow:0 1px 0 rgba\(255,255,255,\.35\) inset,0 -3px 0 rgba\(0,0,0,\.28\) inset,0 2px 4px rgba\(17,24,39,\.35\)/.test(cssSrc), 'auth primary buttons keep the blue bevel');
assert.ok(/body\.r5-auth \.gate label,\s*body\.r5-auth \.gate \.lede\{color:#374151\}/.test(cssSrc), 'auth labels and helper lines darken for the photo');
assert.ok(!/body\.r5-auth \.gate \.linkish/.test(cssSrc), 'auth text links keep their live size and color');
assert.ok(/\.switch\{[^}]*border-radius:999px/.test(cssSrc), 'on/off switches stay rounded pills');

const replaceSrc = appSrc.slice(appSrc.indexOf('function replaceAuthHash'), appSrc.indexOf('// A plan the person can use'));
assert.ok(/syncChrome\(\);\s*\}\s*$/.test(replaceSrc.trimEnd()), 'replaceAuthHash re-syncs chrome and r5 styling after rewriting the hash');
assert.ok(/function syncChrome\(\) \{[\s\S]*?syncFieldPage\(\);\s*\}/.test(appSrc) && /function syncFieldPage\(\) \{[\s\S]*?syncTrialPage\(\);/.test(appSrc) && /function syncTrialPage\(\) \{[\s\S]*?syncR5Page\(\);/.test(appSrc), 'syncChrome reaches syncR5Page');

console.log('auth bg rules ok');
