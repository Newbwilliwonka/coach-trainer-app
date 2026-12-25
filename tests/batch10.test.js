// Background Sweep Batch 10 source checks: exercise, Speed Skills setup, player r5.
// node tests/batch10.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const drillCss = fs.readFileSync(path.join(root, 'drills.css'), 'utf8');

assert.ok(/function r5Batch10Kind\(\) \{[\s\S]*page === 'play' \|\| page === 'view'[\s\S]*parts\[2\] === 'ex'[\s\S]*parts\[1\] === 'new' \|\| parts\[2\] === 'setup'/.test(appSrc), 'Batch 10 r5 covers exercise, drill setup, and player');
assert.ok(/if \(r5Batch10Kind\(\)\) return true;/.test(appSrc), 'r5PageOn includes Batch 10');
assert.ok(/document\.body\.classList\.toggle\('r5-exercise', batch10 === 'exercise'\);/.test(appSrc), 'r5-exercise follows New/Edit exercise');
assert.ok(/document\.body\.classList\.toggle\('r5-drillsetup', batch10 === 'drill'\);/.test(appSrc), 'r5-drillsetup follows Speed Skills setup');
assert.ok(/document\.body\.classList\.toggle\('r5-play', batch10 === 'play'\);/.test(appSrc), 'r5-play follows the workout player and preview');
assert.ok(/html\.wb-app body\.r5-page\.playing::before,[\s\S]*html\.wb-app body\.r5-page\.playing::after\{[\s\S]*content:none/.test(cssSrc), 'r5 player hides the old playing plate');
assert.ok(/body\.r5-exercise \.lib-thumb\{[\s\S]*background:rgba\(243,244,246,0\.30\)/.test(cssSrc), 'library placeholder thumbs use 30% light gray');
assert.ok(/body\.r5-exercise \.lib-hit\{[\s\S]*background:transparent[\s\S]*border-radius:0/.test(cssSrc), 'library rows sit on the seamless background');
assert.ok(/body\.r5-exercise \.ex-form input:not\(\[type=checkbox\]\):not\(\[type=file\]\),[\s\S]*background:#ffffff;border-radius:4px/.test(cssSrc), 'exercise text fields stay solid white with 4px corners');
assert.ok(/#drill-setup \.drill-savebar\{[\s\S]*background:rgba\(243,244,246,0\.30\)[\s\S]*backdrop-filter:blur\(6px\)/.test(drillCss), 'drill save bar matches the 30% builder dock');
assert.ok(/#drill-setup\.ex-form\{padding-bottom:96px\}/.test(drillCss), 'drill setup keeps the last lap above the save bar');
assert.ok(/\.drill-canvas-wrap\{[\s\S]*border-radius:4px/.test(drillCss), 'drill canvas keeps 4px corners');
assert.ok(/body\.r5-play \.pl-track\{[\s\S]*background:rgba\(243,244,246,0\.30\)[\s\S]*border-radius:4px/.test(cssSrc), 'player tracking box uses 30% light gray');
assert.ok(/\.pl-screen\{[^}]*border-radius:16px;[^}]*background:#fff/.test(cssSrc), 'exercise media window stays white with 16px corners');
assert.ok(/\.pl-stillbox\{[^}]*border-radius:12px;[^}]*background:#e5e7eb/.test(cssSrc), 'carousel stills stay #e5e7eb with 12px corners');
assert.ok(cssSrc.indexOf('body.r5-play .pl-screen') === -1, 'Batch 10 does not restyle the media window');
assert.ok(cssSrc.indexOf('body.r5-play .pl-stillbox') === -1, 'Batch 10 does not restyle the carousel');

assert.ok(/onRendered: function \(\) \{ syncChrome\(\); \}/.test(appSrc), 'drill setup syncs chrome after the form renders');
assert.ok(/ctx\.onRendered/.test(fs.readFileSync(path.join(root, 'drills.js'), 'utf8')), 'drill setup calls onRendered after paint');

assert.ok(/page === 'play' \|\| page === 'view'\) && document\.body\.classList\.contains\('playing'\) && document\.querySelector\('main#app \.pl, main#app \.pl-done, main#app #play-empty'\)/.test(appSrc), 'play background stays for the mounted player, finished summary, and empty player');

console.log('BATCH 10 SOURCE OK');
