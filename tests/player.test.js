// Headless phone-size player test: node tests/player.test.js [url] [screenshotPath]
const assert = require('assert'); const M = require('../model.js'); const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/', SHOT = process.argv[3] || '/workspace/player-screenshot.png';
const w = M.newWorkout('Agility + Strength'); const mk = o => M.normalizeExercise(M.newExercise(o));
w.items = [
  mk({ name: 'Goblet squat', sets: 2, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 30 }, notes: 'Chest up\nHeels down' }), // rest ignored (non-final)
  mk({ name: 'Plank', sets: 2, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 20, restSec: 15, repsType: null } }), // final: rest applies
  mk({ name: 'Bike sprints', sets: 2, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 20, repsType: 'number', count: 15 } }),
  mk({ name: 'Jump rope', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'intervals', modeConfig: { workSec: 10, repsType: null } }),
  mk({ name: 'Kettlebell swings', sets: 1, weight: { unit: 'kg', value: 16 }, mode: 'timer', modeConfig: { workSec: 30, restSec: 10, repsType: 'range', min: 10, max: 15 } }),
  mk({ name: 'Cone shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch', modeConfig: { lapsEnabled: true, lapCount: 3 } }),
  mk({ name: 'Dumbbell row', sets: 1, weight: { unit: 'kg', value: 22.5 }, mode: 'reps', modeConfig: { repsType: 'range', min: 8, max: 12, restSec: 60 } }),
];
M.linkSuperset(w, [w.items[0].id, w.items[1].id]);
const data = M.emptyData(); data.workouts.push(w);
(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await require('./allow.js').blockLiveSupabase(p);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js')(p);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(URL); await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
  await p.goto(URL + '#/w/' + w.id); await p.reload(); await p.waitForSelector('[data-a=play]');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = async s => { await p.click(s); await wait(80); };
  const adv = async ms => { await p.evaluate(ms => { window.__wbClockOffset = (window.__wbClockOffset || 0) + ms; }, ms); await wait(150); };
  const st = () => p.evaluate(() => { const S = window.__wbPlayer; const on = document.querySelector('.pl-info .pl-name') || document.querySelector('.pl-th b');
    return { idx: S.idx, phase: S.phase, rep: S.rep, beeps: S.beeps || 0, name: on && on.textContent,
    track: document.querySelector('.pl-th b') && document.querySelector('.pl-th b').textContent, ro: document.getElementById('ro') && document.getElementById('ro').textContent, results: S.results }; });
  await click('[data-a=play]');
  let s = await st(); assert.strictEqual(s.name, 'Goblet squat');
  assert.strictEqual(await p.$eval('.pl-info .pl-meta', e => e.textContent), 'Current');
  assert.ok(!/Set \d+ of/.test(await p.$eval('.pl-info', e => e.textContent)));
  assert.strictEqual(await p.$eval('.pl-chip.ss', e => e.textContent), 'Superset');
  assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Tap for next');
  assert.strictEqual(await p.$$eval('.pl-info', a => a.length), 1); // one frame, under the media
  assert.strictEqual(await p.$('.pl-ss-extra'), null);
  assert.strictEqual(await p.evaluate(() => !!document.querySelector('.pl-info').closest('.pl-screen')), false);
  assert.ok(await p.$('.pl-car .pl-chain')); // chain stays on the carousel
  assert.strictEqual(await p.$$eval('.pl-list .pl-chain', a => a.length), 0);
  assert.strictEqual(await p.$$eval('.pl-ci', a => a[1].getAttribute('aria-label')), 'Plank'); // A1 -> B1 order, name is the accessible label
  assert.strictEqual(await p.$$eval('.pl-ci b', a => a.length), 0); // tiles no longer show the exercise name
  assert.strictEqual(await p.$$eval('.pl-ci', a => a.length), 9); assert.strictEqual(await p.$eval('.pl-ci', e => e.classList.contains('cur')), true);
  const ring = () => p.evaluate(() => {
    const tiles = [...document.querySelectorAll('.pl-ci')];
    const cur = document.querySelector('.pl-ci.cur');
    const mark = cur && getComputedStyle(cur.querySelector('.pl-stillbox'), '::after');
    return {
      n: tiles.filter(t => t.classList.contains('cur')).length,
      label: cur && cur.getAttribute('aria-label'),
      set: cur && cur.querySelector('.pl-set').textContent,
      shadow: mark ? mark.boxShadow : ''
    };
  });
  const blueRing = h => h.n === 1 && h.shadow.indexOf('rgb(37, 99, 235)') !== -1 && /inset/.test(h.shadow);
  const h0 = await ring();
  assert.ok(blueRing(h0), JSON.stringify(h0));
  assert.strictEqual(h0.label, 'Goblet squat');
  assert.strictEqual(h0.set, 'Set 1/2');
  assert.ok(/Set 1\/2/.test(await p.$eval('.pl-ci', e => e.innerText)));
  const tile0 = await p.$$eval('.pl-ci', a => a.map(e => ({
    label: e.getAttribute('aria-label'),
    set: e.querySelector('span').textContent,
    named: e.textContent.includes(e.getAttribute('aria-label')),
    miss: e.querySelector('.pl-miss') && e.querySelector('.pl-miss').textContent,
    up: !!(e.querySelector('.pl-upnext'))
  })));
  assert.deepStrictEqual(tile0.map(t => t.label), ['Goblet squat', 'Plank', 'Goblet squat', 'Plank', 'Bike sprints', 'Bike sprints', 'Jump rope', 'Kettlebell swings', 'Dumbbell row']);
  assert.deepStrictEqual(tile0.map(t => t.set), ['Set 1/2', 'Set 1/2', 'Set 2/2', 'Set 2/2', 'Interval 1/2', 'Interval 2/2', 'Interval 1/1', 'Set 1/1', 'Set 1/1']);
  assert.ok(tile0.every(t => t.named && !t.miss));
  assert.deepStrictEqual(tile0.map(t => t.up), [false, false, false, false, false, false, false, false, false]);
  assert.ok(await p.$('.pl-agenda .pl-upnext'));
  assert.strictEqual(await p.$$eval('.pl-car .pl-notes-btn', a => a.length), 0);
  assert.strictEqual(await p.$$eval('.pl-list .pl-notes-btn', a => a.length), 6);
  assert.strictEqual(await p.$$eval('.pl-li.cur, .pl-li.fin', a => a.length), 0);
  assert.strictEqual(await p.$eval('.pl-li .pl-notes-btn', e => e.disabled), false);
  assert.strictEqual(await p.$$eval('.pl-li', a => a[1].querySelector('.pl-notes-btn').disabled), true); // Plank has no notes
  assert.strictEqual(await p.$('.pl-li small'), null);
  assert.strictEqual(await p.$('.pl-cnt'), null);
  const beforeTap = (await st()).idx;
  await click('.pl-li b');
  assert.strictEqual((await st()).idx, beforeTap); // workout list name is not navigation
  await click('.pl-li .pl-notes-btn');
  assert.strictEqual(await p.$eval('.pl-notes', e => e.textContent), 'Chest up\nHeels down');
  assert.strictEqual((await st()).idx, beforeTap);
  assert.strictEqual((await st()).phase, 'work');
  const notesFit = await p.evaluate(() => {
    const items = [...document.querySelectorAll('.pl-li')];
    const n = document.querySelector('.pl-notes').getBoundingClientRect();
    const a = items[0].getBoundingClientRect();
    const b = items[1].getBoundingClientRect();
    return {
      inside: n.top >= a.top - 1 && n.bottom <= a.bottom + 1,
      separated: b.top >= a.bottom - 1
    };
  });
  assert.ok(notesFit.inside && notesFit.separated, JSON.stringify(notesFit));
  await click('.pl-li .pl-notes-btn');
  assert.strictEqual(await p.$('.pl-notes'), null);
  assert.strictEqual(await p.$$eval('.pl-ctl,.pl-go', a => a.length), 0); assert.ok(await p.$('.pl-endw')); assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Tap for next');
  await wait(400); await p.screenshot({ path: '/workspace/player-superset-v3.png' }); await p.screenshot({ path: '/workspace/player-superset.png' });
  await click('[data-sel="1"]'); assert.strictEqual((await st()).name, 'Plank'); // carousel tap jumps
  assert.ok(await p.$('.pl-agenda .pl-upnext')); // next list stays up, including on the last exercise of a round
  assert.strictEqual(await p.$$eval('.pl-info .pl-name', a => a.map(e => e.textContent).join('|')), 'Plank');
  assert.strictEqual(await p.$('.pl-ss-extra'), null);
  const stay = (await st()).idx;
  await p.evaluate(() => [...document.querySelectorAll('.pl-li')].find(e => e.querySelector('b').textContent === 'Goblet squat').querySelector('b').click());
  await wait(80); assert.strictEqual((await st()).idx, stay); // workout row does not jump
  await click('[data-sel="0"]'); assert.strictEqual((await st()).idx, 0);
  // edit tracking bar: reps +2, weight typed 140
  await click('[data-st=reps][data-d="1"]'); await click('[data-st=reps][data-d="1"]');
  await p.$eval('[data-f=weight]', e => e.value = ''); await p.type('[data-f=weight]', '140');
  await click('[data-p=primary]'); s = await st();
  // Goblet is non-final: no rest, logs on advance to Plank
  assert.strictEqual(s.idx, 1); assert.strictEqual(s.name, 'Plank'); assert.ok(s.results[0].logged);
  const hPlank = await ring();
  assert.ok(blueRing(hPlank), JSON.stringify(hPlank));
  assert.strictEqual(hPlank.label, 'Plank');
  assert.strictEqual(hPlank.set, 'Set 1/2');
  assert.deepStrictEqual([s.results[0].reps, s.results[0].weight], [12, 140]);
  assert.ok(await p.$('.pl-ci.done .pl-ck')); // Goblet logged in carousel
  // Plank (final): standoff -> work -> rest 15 with Up next
  await click('[data-p=primary]'); s = await st(); assert.strictEqual(s.phase, 'standoff'); assert.strictEqual(s.ro, '0:05');
  assert.ok((await p.evaluate(() => window.__wbPlayer.pending.map(x => x.t + x.kind[0]).join(' '))).includes('5g'));
  await adv(5100); assert.strictEqual((await st()).phase, 'work'); await adv(10000); assert.strictEqual((await st()).ro, '0:10');
  await adv(10100); s = await st(); assert.strictEqual(s.phase, 'rest'); assert.ok(s.results[1].logged); assert.ok(s.results[0].logged); assert.strictEqual(s.ro, '0:15');
  const hRest = await ring();
  assert.ok(blueRing(hRest), JSON.stringify(hRest));
  assert.strictEqual(hRest.label, 'Plank');
  assert.strictEqual(hRest.set, 'Set 1/2');
  assert.strictEqual(await p.$('.pl-up'), null); // next exercise lives in the info frame, not a second overlay
  assert.deepStrictEqual(await p.$$eval('.pl-ci', a => a.map(e => !!e.querySelector('.pl-upnext'))), [false, false, false, false, false, false, false, false, false]);
  assert.strictEqual(await p.$eval('.pl-info .pl-name', e => e.textContent), 'Plank');
  const restInfo = await p.$eval('.pl-info', e => e.textContent);
  assert.ok(!/Up next|Set \d+ of/.test(restInfo), restInfo);
  assert.ok((await p.$eval('.pl-agenda', e => e.textContent)).includes('Goblet squat'));
  assert.strictEqual(await p.$('.pl-screen.is-rest .pl-media'), null); // demo is gone for the green rest screen
  const veilWidth = () => p.evaluate(() => {
    const v = document.getElementById('rest-veil').getBoundingClientRect();
    const f = document.querySelector('.pl-info').getBoundingClientRect();
    return { veil: v.width, frame: f.width, right: Math.abs(v.right - f.right) };
  });
  let vw = await veilWidth();
  assert.ok(vw.veil > vw.frame * 0.9, JSON.stringify(vw)); // cover is full as rest starts
  await adv(7000);
  vw = await veilWidth();
  assert.ok(vw.veil < vw.frame * 0.7 && vw.veil > vw.frame * 0.15 && vw.right < 2, JSON.stringify(vw));
  assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Tap to Skip');
  assert.strictEqual(await p.$eval('#rest-veil', e => getComputedStyle(e).boxShadow), 'none');
  assert.strictEqual(await p.$$eval('.pl-track-g', a => a.length), 2); // stacked tracking during shared rest
  assert.strictEqual(await p.$$eval('.pl-ok', a => a.length), 2); // both sets logged when shared rest starts
  await wait(400); await p.screenshot({ path: '/workspace/player-rest-upnext.png' });
  const tonesAtSkip = await p.evaluate(() => (window.__wbPlayer.toneLog || []).length);
  const loggedAtSkip = await p.evaluate(() => [window.__wbPlayer.results[0].logged, window.__wbPlayer.results[1].logged]);
  await click('[data-p=primary]'); // skip the rest that is left; same continuation as the rest ending
  s = await st();
  assert.strictEqual(s.idx, 2);
  assert.deepStrictEqual(loggedAtSkip, [true, true]);
  assert.ok(s.results[0].logged); assert.ok(s.results[1].logged);
  assert.strictEqual(await p.evaluate(() => (window.__wbPlayer.toneLog || []).length), tonesAtSkip); // no beep after skip
  await adv(9000); s = await st(); assert.strictEqual(s.idx, 2); assert.ok(s.results[0].logged); assert.ok(s.results[1].logged);
  assert.strictEqual(s.name, 'Goblet squat'); // A2
  // A2 tap: non-final logs now and jumps to B2
  await click('[data-p=primary]'); s = await st(); assert.strictEqual(s.idx, 3); assert.ok(s.results[2].logged);
  assert.strictEqual(await p.$$eval('.pl-li.cur, .pl-li.fin', a => a.length), 0); // finished Goblet squat stays a plain name row
  // carousel keeps every set; round-1 + A2 logged
  assert.strictEqual(await p.$$eval('.pl-ci', a => a.length), 9); assert.strictEqual(await p.$$eval('.pl-ci.done .pl-ck', a => a.length), 3);
  await wait(400); await p.screenshot({ path: '/workspace/player-carousel.png' });
  await click('[data-sel="0"]'); s = await st(); assert.strictEqual(s.idx, 0);
  assert.strictEqual(await p.$eval('[data-f=reps]', e => e.value), '12'); assert.strictEqual(await p.$eval('[data-f=weight]', e => e.value), '140');
  assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Logged · tap to redo'); // round 1 logged
  await click('[data-st=reps][data-d="-1"]'); assert.strictEqual((await st()).results[0].reps, 11); assert.ok((await st()).results[0].logged);
  await click('[data-sel="1"]'); await click('[data-sel="0"]'); assert.strictEqual(await p.$eval('[data-f=reps]', e => e.value), '11'); // edit kept
  // B2 via carousel, finish Plank (final of round 2) with its rest; A2 already logged from tap
  await click('[data-sel="3"]');
  await click('[data-p=primary]'); await adv(5100); await adv(20100); s = await st(); assert.strictEqual(s.phase, 'rest');
  assert.ok(s.results[2].logged); assert.ok(s.results[3].logged); // final logs when shared rest starts
  await adv(15100); s = await st(); assert.ok(s.results[2].logged); assert.ok(s.results[3].logged);
  assert.strictEqual(s.idx, 4); assert.strictEqual(s.name, 'Bike sprints');
  // intervals: ready shows mm:ss; carousel says Interval; Start -> 5s standoff -> auto-run all intervals -> stop
  assert.ok(!/Interval \d+ of|Set \d+ of/.test(await p.$eval('.pl-info', e => e.textContent)));
  assert.strictEqual(await p.$eval('.pl-th span', e => e.textContent), 'Bike sprints · 1/2');
  assert.ok(!/Interval \d+\/\d+|Set \d+\/\d+/.test(await p.$eval('.pl-track', e => e.textContent)));
  assert.ok((await p.$eval('.pl-th', e => e.textContent)).indexOf('Log') === -1);
  assert.strictEqual(await p.$eval('.pl-chip', e => e.textContent), 'Interval');
  await p.screenshot({ path: '/workspace/player-v2.png' });
  assert.strictEqual((await st()).ro, '0:20'); assert.strictEqual(await p.$$eval('.pl-ci', a => a[5].querySelector('span').textContent), 'Interval 2/2');
  assert.deepStrictEqual(await p.$$eval('.pl-ci', a => a.map(e => !!e.querySelector('.pl-upnext'))), [false, false, false, false, false, false, false, false, false]);
  const sched = await p.evaluate(() => WBPlayer.toneSchedule(20, 2));
  assert.deepStrictEqual(sched.map(x => x.t + x.kind[0]).join(' '), '0t 1t 2t 3t 4t 5g 22t 23t 24t 25g 42t 43t 44t 45d');
  await click('[data-st=reps][data-d="-1"]'); await click('[data-p=primary]'); s = await st();
  assert.strictEqual(s.phase, 'standoff'); assert.strictEqual(s.ro, '0:05');
  assert.deepStrictEqual(await p.evaluate(() => window.__wbPlayer.pending.length), 14);
  await adv(2000); assert.strictEqual((await st()).ro, '0:03');
  await click('[data-p=primary]'); assert.strictEqual(await p.evaluate(() => window.__wbPlayer.nodes.length), 0); // pause cancels tones
  await adv(30000); await click('[data-p=primary]'); assert.strictEqual(await p.evaluate(() => window.__wbPlayer.pending[0].t), 3); // resume reschedules remaining
  await adv(3100); s = await st(); assert.strictEqual(s.phase, 'work'); assert.strictEqual(s.idx, 4);
  await adv(10000); assert.strictEqual((await st()).ro, '0:10');
  await adv(10000); s = await st(); assert.strictEqual(s.idx, 5); assert.strictEqual(s.phase, 'work'); // auto-advanced, no tap
  assert.ok(await p.$('.pl-agenda .pl-upnext')); // the next exercise is a different one, and it stays on the list
  assert.ok(s.results[4].logged); assert.strictEqual(s.results[4].reps, 14);
  assert.strictEqual(await p.$eval('.pl-th span', e => e.textContent), 'Bike sprints · 2/2');
  assert.ok(!/Interval \d+\/\d+|Set \d+\/\d+/.test(await p.$eval('.pl-track', e => e.textContent)));
  assert.ok((await p.$eval('.pl-th', e => e.textContent)).indexOf('Log') === -1);
  assert.ok(!/Interval \d+ of/.test(await p.$eval('.pl-info', e => e.textContent)));
  await adv(20100); s = await st(); assert.strictEqual(s.idx, 6); assert.ok(s.results[5].logged); assert.strictEqual(s.name, 'Jump rope');
  await adv(15000); s = await st(); assert.strictEqual(s.phase, 'ready'); assert.strictEqual(s.ro, '0:10'); // next interval exercise does NOT auto-start
  assert.ok(await p.$('.pl-agenda .pl-upnext')); // Jump rope's single interval still lists the following exercise
  await click('[data-p=primary]'); assert.strictEqual((await st()).phase, 'standoff'); await adv(5100); await adv(10100);
  s = await st(); assert.ok(s.results[6].logged); assert.strictEqual(s.idx, 7);
  // timer: work then rest
  assert.strictEqual(s.results[7].reps, 15); await p.$eval('[data-f=reps]', e => e.value = ''); await p.type('[data-f=reps]', '11');
  await click('[data-p=primary]'); assert.strictEqual(await p.evaluate(() => window.__wbPlayer.pending.map(x => x.t + x.kind[0]).join(' ')), '0t 1t 2t 3t 4t 5g 32t 33t 34t 35g 42t 43t 44t 45d');
  await adv(5100); await wait(300); await p.screenshot({ path: '/workspace/player-media-v3.png' }); await adv(30050); s = await st(); assert.strictEqual(s.phase, 'rest'); assert.ok(s.results[7].logged); assert.strictEqual(s.results[7].reps, 11); assert.strictEqual(s.name, 'Kettlebell swings');
  assert.ok(await p.$('.pl-agenda .pl-upnext'));
  await adv(10000); s = await st(); assert.strictEqual(s.name, 'Dumbbell row'); assert.ok(s.results[7].logged);
  assert.ok(await p.$('.pl-info'));
  assert.strictEqual(await p.$('.pl-chip'), null);
  assert.strictEqual(await p.$eval('.pl-hint', e => e.textContent), 'Tap to finish');
  await p.screenshot({ path: SHOT });
  await click('[data-p=primary]'); s = await st(); assert.strictEqual(s.phase, 'rest'); assert.ok(s.results[8].logged);
  await p.waitForFunction(() => !document.querySelector('.pl-upnext-track.is-sliding'));
  assert.strictEqual(await p.$('.pl-agenda .pl-upnext'), null); // last tile has nothing after it
  await click('[data-st=reps][data-d="1"]'); assert.strictEqual((await st()).results[8].reps, 13); assert.strictEqual((await st()).phase, 'rest');
  await adv(10000); await click('.pl-endw'); await wait(100); // End during rest keeps the already-logged set
  assert.ok((await p.content()).includes('Workout complete'));
  const saved = await p.evaluate(k => JSON.parse(localStorage.getItem(k)), M.STORAGE_KEY);
  assert.strictEqual(saved.sessions.length, 1); assert.strictEqual(saved.workouts.length, 1);
  assert.strictEqual(saved.sessions[0].workoutId, saved.workouts[0].id);
  assert.ok(saved.sessions[0].results.length > 0 && saved.sessions[0].results.every(function (row) { return row.logged; }));
  await p.waitForFunction(function () {
    var note = document.querySelector('[data-save-note]');
    return note && note.textContent === 'Session not saved.';
  });
  assert.ok(!(await p.content()).includes('history is off'));
  const r = await p.evaluate(() => window.__wbPlayer.done.results);
  assert.strictEqual(r.length, 9); assert.strictEqual(r[0].reps, 11); assert.strictEqual(r[0].weight, 140); assert.strictEqual(r[8].reps, 13);
  assert.ok(!r.some(function (row) { return row.mode === 'stopwatch' || row.name === 'Cone shuttle'; }));
  console.log('session results:', r.map(x => x.name + '#' + x.set).join(', '));
  assert.deepStrictEqual(errs, []); console.log('PLAYER OK'); await b.close();
})().catch(e => { console.error(e); process.exit(1); });
