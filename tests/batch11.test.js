// Background Sweep Batch 11 source checks: Calendar, circuit setup, live/preview r5.
// node tests/batch11.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const previewSrc = fs.readFileSync(path.join(root, 'preview.js'), 'utf8');
const circuitsSrc = fs.readFileSync(path.join(root, 'circuits.js'), 'utf8');
const sessionSrc = fs.readFileSync(path.join(root, 'session.js'), 'utf8');

assert.ok(/function r5Batch11Kind\(\) \{[\s\S]*page === 'programs' \|\| page === 'preview'[\s\S]*parts\[1\] === 'new'[\s\S]*parts\[2\] === 'run' \|\| parts\[2\] === 'view'/.test(appSrc), 'Batch 11 r5 covers Calendar, circuit setup, and live/preview');
assert.ok(/if \(r5Batch11Kind\(\)\) return true;/.test(appSrc), 'r5PageOn includes Batch 11');
assert.ok(/document\.body\.classList\.toggle\('r5-calendar', batch11 === 'calendar'\);/.test(appSrc), 'r5-calendar follows the Calendar');
assert.ok(/document\.body\.classList\.toggle\('r5-circuitsetup', batch11 === 'setup'\);/.test(appSrc), 'r5-circuitsetup follows Set up circuit');
assert.ok(/document\.body\.classList\.toggle\('r5-circuitlive', batch11 === 'live'\);/.test(appSrc), 'r5-circuitlive follows Run, Trainer View, and Client View');
assert.ok(/html\.wb-app body\.r5-page\.pv-on:not\(\.playing\)::before,[\s\S]*html\.wb-app body\.r5-page\.circuit-on\.circuit-run::after\{[\s\S]*content:none/.test(cssSrc), 'Batch 11 hides the old Calendar and circuit photo plates');
assert.ok(/body\.r5-calendar #pv-role-note,[\s\S]*body\.r5-calendar #pv-schedule-hint\{[\s\S]*background:rgba\(243,244,246,0\.30\)[\s\S]*border-radius:4px[\s\S]*padding:12px 14px[\s\S]*font-size:15px;[\s\S]*color:#111827/.test(cssSrc), 'Calendar notes use the 30% light-gray 4px container');
assert.ok(/body\.r5-calendar \.client-pill\{[\s\S]*background:#ffffff;border-radius:4px/.test(cssSrc), 'Trainer client picker stays white with 4px corners');
assert.ok(/body\.r5-calendar \.pv-day\{[\s\S]*background:#ffffff;border:0;border-radius:4px/.test(cssSrc), 'Week day cells stay solid white with 4px corners');
assert.ok(/body\.r5-calendar button\.pv-cell\{[\s\S]*background:#ffffff;border:1px solid #e5e7eb;border-radius:4px/.test(cssSrc), 'Month day cells stay solid white with 4px corners');
assert.ok(/body\.r5-calendar \.pv-day \.pv-session,[\s\S]*border-radius:4px/.test(cssSrc), 'scheduled workout chips use 4px corners');
assert.ok(/body\.r5-calendar \.pv-pick-card,[\s\S]*background:#ffffff;border-radius:4px/.test(cssSrc), 'workout carousel cards stay solid white with 4px corners');
assert.ok(previewSrc.indexOf('Drag a workout or tap a day to schedule.') !== -1, 'helper note uses the approved one-line copy');
assert.ok(previewSrc.indexOf('Drag a workout to the calendar or tap a day to schedule.') === -1, 'old helper copy is gone');
assert.ok(previewSrc.indexOf('Tap a day to view scheduled workouts.') !== -1, 'Free Client helper copy stays');
assert.ok(/onRendered: function \(\) \{ syncChrome\(\); \}/.test(appSrc), 'Calendar and circuit mounts sync chrome after render');
assert.ok(/typeof options\.onRendered === 'function'/.test(previewSrc), 'Calendar calls onRendered after paint and unmount');
assert.ok(/typeof ctx\.onRendered === 'function'/.test(circuitsSrc), 'Set up circuit calls onRendered after paint');
assert.ok(/typeof ctx\.onRendered === 'function'/.test(sessionSrc), 'Live circuit calls onRendered after paint');
assert.ok(/body\.r5-circuitlive\.circuit-run \.wb-tile \.circuit-num,[\s\S]*display:none/.test(cssSrc), 'Live circuit hides station number badges');
assert.ok(/html\.wb-app body\.r5-page\.r5-circuitsetup,[\s\S]*html\.wb-app body\.r5-page\.r5-circuitlive\{[\s\S]*background:transparent/.test(cssSrc), 'Circuit setup and live bodies are transparent so the mirrored r5 photo shows');
assert.ok(cssSrc.indexOf('text-align:center') === -1 || !/body\.r5-circuitlive\.circuit-run \.wb-tile \.circuit-tag\{[\s\S]*text-align:center/.test(cssSrc), 'Live Manual centering rule is removed');
assert.ok(/body\.r5-circuitlive \.circuit-tag\{[\s\S]*display:none/.test(cssSrc), 'Live circuit and preview hide the Manual label');
assert.ok(/body\.circuit-on\.circuit-edit \.circuit-setup \.wb-tile \.circuit-num\{/.test(cssSrc), 'Set up circuit keeps station number badges');
assert.ok(/body\.circuit-on \.circuit-toprow \.circuit-pill\{[^}]*border-radius:999px/.test(cssSrc), 'Work Move Rounds pills stay 999px');
assert.ok(cssSrc.indexOf('body.r5-circuitsetup .circuit-toprow') === -1, 'Batch 11 does not restyle the setup top bar');
assert.ok(cssSrc.indexOf('body.r5-circuitlive .circuit-toprow') === -1, 'Batch 11 does not restyle the live top bar');

assert.ok(/body\.r5-calendar button\.pv-cell\.today:not\(\.pv-over\)\{box-shadow:0 0 0 2px var\(--pri\)\}/.test(cssSrc), 'Today ring does not override the green drop highlight');
assert.ok(/button\.pv-cell\.today\.pv-over\{box-shadow:0 0 0 2px #0b5c3e\}/.test(cssSrc), 'Today drop target stays green');
assert.ok(/body\.r5-circuitlive\.circuit-on\.circuit-run \.circuit-top::before\{[\s\S]*content:""[\s\S]*background-image:[\s\S]*app-bg-phone/.test(cssSrc), 'Live clock bar keeps a photo backdrop so scrolled stations cannot show through');
assert.ok(!/body\.r5-circuitlive\.circuit-on\.circuit-run \.circuit-top::before\{[\s\S]*content:none/.test(cssSrc), 'Live clock bar backdrop is not removed');

console.log('BATCH 11 SOURCE OK');
