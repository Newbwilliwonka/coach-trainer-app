// Cardio in supersets (PR 3): queue, builder, player, rest edits, summary, tracking.
// node tests/cardio-superset.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const C = require('../cardio.js');
const T = require('../tracking.js');
const H = require('../history.js');
const D = require('../dashboard.js');

const needle = ['Cardio is not', 'available in supersets'].join(' ');
(function noNoteLeft() {
  const root = path.join(__dirname, '..');
  const hits = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
      if (ent.name === 'node_modules' || ent.name === '.git') return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) return walk(full);
      if (!/\.(js|css|html|md)$/.test(ent.name)) return;
      const text = fs.readFileSync(full, 'utf8');
      if (text.indexOf(needle) >= 0) hits.push(path.relative(root, full));
    });
  })(root);
  assert.deepStrictEqual(hits, []);
})();

const mk = o => M.normalizeExercise(M.newExercise(o));
function cardio(name, sec) {
  return mk({
    name: name, sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio',
    modeConfig: { timeSec: sec == null ? 600 : sec, pace: 7.5, paceUnit: 'mph', level: 7, levelKind: 'incline', rpe: 7 }
  });
}
function reps(name, sets, rest) {
  return mk({ name: name, sets: sets, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: rest == null ? 30 : rest } });
}
function queueLabels(w) {
  return M.buildPlayQueue(w).map(function (s) {
    const it = w.items.filter(function (x) { return x.id === s.exerciseId; })[0];
    return it.name + ' ' + s.set + '/' + s.of + (s.groupId ? ' g' : '');
  });
}

(function linkAndQueue() {
  const w = M.newWorkout('Mix');
  const squat = reps('Goblet squat', 2, 30);
  const run = cardio('Cardio');
  w.items = [run, squat];
  assert.strictEqual(run.sets, 1);
  M.linkSuperset(w, [run.id, squat.id]);
  assert.ok(run.groupId && run.groupId === squat.groupId);
  assert.strictEqual(run.sets, 1);
  assert.deepStrictEqual(queueLabels(w), ['Cardio 1/2 g', 'Goblet squat 1/2 g', 'Cardio 2/2 g', 'Goblet squat 2/2 g']);

  const wide = M.newWorkout('Wide');
  const c = cardio('Cardio');
  const a = reps('A', 3, 0);
  const b = reps('B', 2, 10);
  wide.items = [c, a, b];
  M.linkSuperset(wide, [c.id, a.id, b.id]);
  assert.deepStrictEqual(queueLabels(wide), [
    'Cardio 1/3 g', 'A 1/3 g', 'B 1/2 g',
    'Cardio 2/3 g', 'A 2/3 g', 'B 2/2 g',
    'Cardio 3/3 g', 'A 3/3 g'
  ]);

  const only = M.newWorkout('Only cardio');
  const c1 = cardio('Bike');
  const c2 = cardio('Row');
  c1.sets = 4;
  c2.sets = 3;
  only.items = [c1, c2];
  M.linkSuperset(only, [c1.id, c2.id]);
  assert.deepStrictEqual(queueLabels(only), ['Bike 1/1 g', 'Row 1/1 g']);

  const solo = M.newWorkout('Solo');
  const one = cardio('Easy');
  solo.items = [one];
  assert.deepStrictEqual(M.buildPlayQueue(solo).map(function (s) { return s.set + '/' + s.of + ':' + s.groupId; }), ['1/1:null']);

  const merge = M.newWorkout('Merge');
  const p1 = reps('Press', 2, 10);
  const p2 = reps('Curl', 2, 10);
  const ride = cardio('Ride');
  merge.items = [p1, p2, ride];
  M.linkSuperset(merge, [p1.id, p2.id]);
  M.linkSuperset(merge, [p1.id, ride.id]);
  assert.strictEqual(p1.groupId, p2.groupId);
  assert.strictEqual(p1.groupId, ride.groupId);
  assert.strictEqual(ride.sets, 1);

  const both = M.newWorkout('Two cardio');
  const x = cardio('Bike');
  const y = cardio('Row');
  const z = reps('Squat', 1, 0);
  both.items = [x, y, z];
  M.linkSuperset(both, [x.id, y.id, z.id]);
  assert.strictEqual(x.groupId, y.groupId);
  assert.strictEqual(y.groupId, z.groupId);

  const kept = mk({ name: 'Kept', sets: 9, mode: 'cardio', groupId: 'g1', modeConfig: { timeSec: 60, pace: 6, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 5 } });
  assert.strictEqual(kept.sets, 1);
  assert.strictEqual(kept.groupId, 'g1');
  assert.deepStrictEqual(M.validateExercise(kept), []);
  assert.ok(M.validateExercise(mk({ name: 'x', mode: 'cardio', modeConfig: { timeSec: 0 } })).some(function (m) { return /Time must/.test(m); }));
})();

(function reviseLastOnly() {
  const s = C.liveState({ pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 });
  s.segments = [
    { ms: 4000, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 },
    { ms: 6000, pace: 6.5, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 }
  ];
  const first = JSON.stringify(s.segments[0]);
  assert.strictEqual(C.reviseLast(s, { pace: 8, level: 3 }), true);
  assert.strictEqual(s.segments.length, 2);
  assert.strictEqual(s.segments[1].ms, 6000);
  assert.strictEqual(s.segments[1].pace, 8);
  assert.strictEqual(s.segments[1].level, 3);
  assert.strictEqual(s.segments[1].rpe, 5);
  assert.strictEqual(s.pace, 8);
  assert.strictEqual(s.level, 3);
  assert.strictEqual(JSON.stringify(s.segments[0]), first);
  assert.strictEqual(s.adjustAt, undefined);
  assert.strictEqual(s.adjustOpened, undefined);
  assert.strictEqual(s.adjustHold, undefined);
  assert.strictEqual(C.reviseLast(s, { pace: 8 }), false);

  const empty = C.liveState({ pace: 6, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 4 });
  assert.strictEqual(C.reviseLast(empty, { rpe: 7 }), true);
  assert.strictEqual(empty.segments.length, 0);
  assert.strictEqual(empty.rpe, 7);
  assert.strictEqual(empty.adjustAt, undefined);

  const live = C.liveState({ pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 });
  C.applyLive(live, 3000, { pace: 7 }, 0);
  assert.strictEqual(live.segments.length, 1);
  assert.strictEqual(live.segments[0].pace, 6);
  assert.strictEqual(live.pace, 7);
  assert.ok(live.adjustOpened);
})();

(function trackingTwoRounds() {
  const run = cardio('Treadmill run', 600);
  const gob = reps('Goblet squat', 2, 30);
  run.media = { kind: 'library', libraryId: 'tread1', view: '180' };
  gob.media = { kind: 'library', libraryId: 'goblet1', view: '180' };
  const w = M.newWorkout('Superset day');
  w.items = [M.normalizeExercise(run), M.normalizeExercise(gob)];
  M.linkSuperset(w, [w.items[0].id, w.items[1].id]);
  const queue = M.buildPlayQueue(w);
  const seg = function (ms, pace) {
    return { ms: ms, pace: pace, paceUnit: 'mph', level: 7, levelKind: 'incline', rpe: 7 };
  };
  const built = T.build({
    track: true,
    id: 'ses_ss_cardio',
    workout: w,
    queue: queue,
    results: {
      0: { name: 'Treadmill run', mode: 'cardio', logged: true, segments: [seg(4000, 7.5), seg(6000, 8)] },
      1: { name: 'Goblet squat', mode: 'reps', logged: true, reps: 10, weight: 135, unit: 'lb' },
      2: { name: 'Treadmill run', mode: 'cardio', logged: true, segments: [seg(10000, 8.5)] },
      3: { name: 'Goblet squat', mode: 'reps', logged: true, reps: 8, weight: 135, unit: 'lb' }
    },
    startedAt: Date.parse('2026-12-14T15:00:00.000Z'),
    endedAt: Date.parse('2026-12-14T15:20:00.000Z'),
    ownWork: true
  });
  const cardioRows = built.sets.filter(function (row) { return row.exerciseName === 'Treadmill run'; });
  const gobRows = built.sets.filter(function (row) { return row.exerciseName === 'Goblet squat'; });
  assert.deepStrictEqual(cardioRows.map(function (row) { return row.setNumber; }), [1, 2]);
  assert.deepStrictEqual(gobRows.map(function (row) { return row.setNumber; }), [1, 2]);
  assert.ok(cardioRows.every(function (row) { return row.mode === 'timer' && row.status === 'completed' && row.actualEvents.some(function (ev) { return String(ev.name).indexOf('wb.cardio') === 0; }); }));
  const session = { id: 'ses_ss_cardio', local_date: '2026-12-14', started_at: '2026-12-14T15:00:00.000Z', workout_name: 'Superset day', status: 'completed' };
  const hist = H.fromRows([session], built.sets.map(function (set) {
    return {
      session_id: 'ses_ss_cardio',
      library_exercise_id: set.libraryExerciseId,
      exercise_name: set.exerciseName,
      mode: set.mode,
      set_number: set.setNumber,
      status: set.status,
      display_unit: set.displayUnit,
      planned_work_sec: set.plannedWorkSec,
      actual_work_sec: set.actualWorkSec,
      actual_laps: set.actualLaps,
      actual_events: set.actualEvents,
      planned_reps: set.plannedReps,
      actual_reps: set.actualReps
    };
  }), []);
  const histCardio = hist.filter(function (row) { return row.exerciseName === 'Treadmill run'; });
  assert.strictEqual(histCardio.length, 2);
  assert.deepStrictEqual(histCardio.map(function (row) { return row.setNumber; }), [1, 2]);
  assert.ok(histCardio.every(function (row) { return row.mode === 'cardio' && row.cardio && row.cardio.segments.length; }));
  const detail = H.sessionHtml(H.sessionDetail(hist, 'ses_ss_cardio'), {});
  assert.ok(detail.indexOf('Treadmill run') >= 0, detail);
  assert.ok(detail.indexOf('Goblet squat') >= 0, detail);
  const now = new Date(2026, 11, 14, 18, 0, 0);
  const model = D.build({
    sets: hist.map(function (row) {
      return {
        sessionId: row.sessionId,
        localDate: '2026-12-14',
        status: row.status,
        mode: row.mode,
        key: row.key,
        libraryExerciseId: row.libraryExerciseId,
        exerciseName: row.exerciseName,
        setNumber: row.setNumber,
        actualLaps: row.actualLaps || [],
        actualEvents: row.actualEvents || [],
        cardio: row.cardio || null,
        actualWorkSec: row.actualWorkSec
      };
    }),
    sessions: [{ id: 'ses_ss_cardio', localDate: '2026-12-14', status: 'completed' }],
    now: now
  });
  assert.ok(model && model.cardio && model.cardio.minutes >= 0, JSON.stringify(model && model.cardio));
  const html = D.editorHtml(model, ['cardio'], { self: true, membership: 'trainer' });
  assert.ok(html.indexOf('id="dashboard-cardio"') >= 0, html.slice(0, 200));
  assert.ok(D.html(model).indexOf('id="dashboard-cardio"') < 0);
})();

const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const near = (n, want, msg) => assert.ok(Math.abs(n - want) <= 2, (msg || '') + ' ' + n + ' want ' + want);

(async () => {
  const run = cardio('Treadmill run', 4);
  const gob = reps('Goblet squat', 2, 20);
  const pair = M.newWorkout('Pair');
  pair.items = [run, gob];
  M.linkSuperset(pair, [run.id, gob.id]);

  const gobFirst = reps('Goblet squat', 2, 20);
  const runLast = cardio('Treadmill run', 3);
  const last = M.newWorkout('Cardio last');
  last.items = [gobFirst, runLast];
  M.linkSuperset(last, [gobFirst.id, runLast.id]);

  const gobOnce = reps('Goblet squat', 1, 0);
  const runEnd = cardio('Treadmill run', 3);
  const ending = M.newWorkout('Cardio ends');
  ending.items = [gobOnce, runEnd];
  M.linkSuperset(ending, [gobOnce.id, runEnd.id]);

  const bike = cardio('Bike', 2);
  const row = cardio('Row', 2);
  const squat = reps('Goblet squat', 1, 15);
  const two = M.newWorkout('Two cardio');
  two.items = [bike, row, squat];
  M.linkSuperset(two, [bike.id, row.id, squat.id]);

  const soloRun = cardio('Easy spin', 3);
  const solo = M.newWorkout('Solo cardio');
  solo.items = [soloRun];

  const curl = reps('Curl', 2, 20);
  const press = reps('Press', 2, 20);
  const easy = cardio('Easy run', 600);
  const list = M.newWorkout('Builder');
  list.items = [curl, press, easy];

  const data = M.emptyData();
  [pair, last, ending, two, solo, list].forEach(function (w) { data.workouts.push(w); });

  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', d => d.accept());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const fire = async sel => {
    await p.evaluate(s => document.querySelector(s).click(), sel);
    await wait(40);
  };
  const advance = async ms => {
    await p.evaluate(n => { window.__wbClockOffset = (window.__wbClockOffset || 0) + n; }, ms);
    await p.evaluate(() => WBPlayer.step());
    await wait(40);
  };
  async function openHash(hash) {
    await p.goto(URL);
    await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
    await p.goto(URL + hash);
    await p.reload();
  }
  async function openPlay(w, view) {
    await openHash((view ? '#/view/' : '#/play/') + w.id);
    await p.waitForSelector('.pl-screen', { timeout: 15000 });
    await wait(40);
  }

  await openHash('#/w/' + list.id + '/edit');
  await p.waitForSelector('[data-a=link]');
  const boxes = await p.evaluate(() => {
    function card(name) {
      return [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === name);
    }
    const runBox = card('Easy run').querySelector('[data-sel]');
    const curlBox = card('Curl').querySelector('[data-sel]');
    return {
      note: document.body.innerText.indexOf('available in supersets') >= 0,
      runHtml: runBox.outerHTML,
      curlHtml: curlBox.outerHTML,
      linkOff: document.querySelector('[data-a=link]').disabled
    };
  });
  assert.strictEqual(boxes.note, false);
  assert.ok(boxes.runHtml.indexOf('type="checkbox"') >= 0 && boxes.runHtml.indexOf('class="sel"') >= 0, boxes.runHtml);
  assert.ok(boxes.runHtml.indexOf('aria-label="Select for superset"') >= 0, boxes.runHtml);
  assert.ok(boxes.curlHtml.indexOf('aria-label="Select for superset"') >= 0);
  assert.strictEqual(boxes.linkOff, true);
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Easy run');
    card.querySelector('[data-sel]').click();
  });
  const stayed = await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Easy run');
    return card.querySelector('[data-sel]').checked;
  });
  assert.strictEqual(stayed, true);
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Curl');
    card.querySelector('[data-sel]').click();
  });
  assert.strictEqual(await p.$eval('[data-a=link]', el => el.disabled), false);
  await p.click('[data-a=link]');
  await wait(50);
  const linked = await p.evaluate(() => {
    const rail = document.querySelector('.wp-ss-rail');
    const head = document.querySelector('.ss-head');
    return {
      toast: document.getElementById('toast').textContent,
      inSs: !!document.querySelector('.ss'),
      names: [...document.querySelectorAll('.ss .name')].map(el => el.textContent),
      rail: rail ? getComputedStyle(rail).backgroundColor : '',
      tags: /\bA\d\b/.test(document.body.innerText),
      note: document.body.innerText.indexOf('available in supersets') >= 0,
      head: head ? head.textContent : ''
    };
  });
  assert.strictEqual(linked.toast, 'Superset linked — only the final rest period will function in each set');
  assert.strictEqual(linked.inSs, true);
  assert.ok(linked.names.indexOf('Curl') >= 0 && linked.names.indexOf('Easy run') >= 0, linked.names.join(','));
  assert.strictEqual(linked.rail, 'rgb(220, 38, 38)');
  assert.strictEqual(linked.tags, false);
  assert.strictEqual(linked.note, false);
  assert.ok(linked.head.indexOf('Superset') >= 0, linked.head);
  await p.click('[data-a=unlink]');
  await wait(40);
  const unlinked = await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Easy run');
    return { ss: !!document.querySelector('.ss'), box: !!card.querySelector('[data-sel]') };
  });
  assert.strictEqual(unlinked.ss, false);
  assert.strictEqual(unlinked.box, true);

  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Curl');
    card.querySelector('[data-sel]').click();
  });
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Press');
    card.querySelector('[data-sel]').click();
  });
  await p.click('[data-a=link]');
  await p.waitForSelector('.ss');
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Curl');
    card.querySelector('[data-a=edit]').click();
  });
  await p.waitForSelector('[data-seg=mode][data-v=reps]');
  const editor = await p.evaluate(() => ({
    modes: [...document.querySelectorAll('[data-seg=mode]')].map(el => el.getAttribute('data-v')),
    warn: document.querySelector('.warn') ? document.querySelector('.warn').textContent : '',
    note: document.body.innerText.indexOf('available in supersets') >= 0
  }));
  assert.deepStrictEqual(editor.modes, ['reps', 'intervals', 'timer', 'cardio']);
  assert.ok(editor.warn.indexOf('Only the final rest period will function in each set of a superset') >= 0, editor.warn);
  assert.strictEqual(editor.note, false);
  await p.click('[data-seg=mode][data-v=cardio]');
  await p.waitForSelector('[data-seg=mode][data-v=cardio].on');
  const chosen = await p.evaluate(() => ({
    warn: !!document.querySelector('.warn'),
    sets: !!document.querySelector('[data-b=sets]'),
    rest: !!document.querySelector('[data-b="cfg.rm"]')
  }));
  assert.strictEqual(chosen.warn, false);
  assert.strictEqual(chosen.sets, false);
  assert.strictEqual(chosen.rest, false);
  await p.click('[data-a=save]');
  await p.waitForFunction(() => location.hash.indexOf('/ex/') < 0);
  await p.waitForSelector('.ss');
  const saved = await p.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key));
    const w = data.workouts.find(x => x.name === 'Builder');
    const curl = w.items.find(x => x.name === 'Curl');
    const press = w.items.find(x => x.name === 'Press');
    return { mode: curl.mode, sets: curl.sets, group: curl.groupId, same: curl.groupId === press.groupId, inSs: !!document.querySelector('.ss .name') };
  }, M.STORAGE_KEY);
  assert.strictEqual(saved.mode, 'cardio');
  assert.strictEqual(saved.sets, 1);
  assert.ok(saved.group && saved.same, JSON.stringify(saved));
  const drafted = await p.evaluate(() => {
    const ex = WB.newExercise({ name: 'Treadmill run', sets: 4, mode: 'cardio', groupId: 'grp_keep', modeConfig: { timeSec: 600, pace: 6, paceUnit: 'mph', level: 1, levelKind: 'incline', rpe: 5 } });
    const d = WB_makeDraft(ex);
    const built = WB_buildFromDraft(d);
    return { sets: built.ex.sets, groupId: built.ex.groupId, mode: built.ex.mode, errors: built.errors };
  });
  assert.strictEqual(drafted.sets, 1);
  assert.strictEqual(drafted.groupId, 'grp_keep');
  assert.strictEqual(drafted.mode, 'cardio');
  assert.deepStrictEqual(drafted.errors, []);

  await openPlay(pair);
  let lay = await p.evaluate(() => {
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    const chips = [...document.querySelectorAll('.pl-chip')].map(el => {
      const r = el.getBoundingClientRect();
      return { t: el.textContent, x: r.x, r: r.right };
    });
    const order = [...document.querySelector('.pl').children].map(el => {
      if (el.classList.contains('pl-stage')) return 'stage';
      if (el.classList.contains('cd-controls')) return 'track';
      if (el.classList.contains('pl-agenda')) return 'agenda';
      if (el.classList.contains('cd-sofar')) return 'sofar';
      if (el.classList.contains('pl-endw')) return 'end';
      return el.className;
    });
    return {
      hint: document.querySelector('.pl-hint').textContent,
      header: document.querySelector('.cd-controls .pl-th span').textContent,
      chips: chips,
      cap: document.querySelector('.pl-ci.cur .pl-set').textContent,
      caps: [...document.querySelectorAll('.pl-set')].map(el => el.textContent),
      chain: document.querySelectorAll('.pl-chain').length,
      rows: document.querySelectorAll('.pl-upnext .pl-round-row.in-ss').length,
      kids: [...document.querySelector('.pl-meta').children].map(el => el.textContent),
      order: order,
      now: !!document.getElementById('cd-now'),
      phase: window.__wbPlayer.phase,
      screenRight: screen.right
    };
  });
  assert.strictEqual(lay.hint, 'Tap to start');
  assert.strictEqual(lay.phase, 'ready');
  assert.strictEqual(lay.header, 'Treadmill run · 1/2');
  assert.strictEqual(lay.chips[0].t, 'Cardio');
  assert.strictEqual(lay.chips[1].t, 'Superset');
  near(lay.chips[0].x, 24, 'cardio pill left');
  near(lay.chips[1].r, lay.screenRight - 12, 'superset pill right');
  assert.strictEqual(lay.cap, 'Cardio 1/2');
  assert.deepStrictEqual(lay.caps, ['Cardio 1/2', 'Set 1/2', 'Cardio 2/2', 'Set 2/2']);
  assert.ok(lay.chain >= 1);
  assert.ok(lay.rows >= 1);
  assert.strictEqual(lay.kids[0], 'Current');
  assert.strictEqual(lay.kids[1], 'Total time 0:04');
  assert.ok(/^Segment 1/.test(lay.kids[2]), lay.kids.join('|'));
  assert.deepStrictEqual(lay.order, ['stage', 'track', 'agenda', 'sofar', 'end']);
  assert.strictEqual(lay.now, true);

  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(1200);
  await fire('[data-cd="pace"][data-d="0.5"]');
  await advance(5000);
  await p.waitForFunction(() => {
    const S = window.__wbPlayer;
    return S.w.items.find(x => x.id === S.queue[S.idx].exerciseId).name === 'Goblet squat';
  });
  const moved = await p.evaluate(() => {
    const S = window.__wbPlayer;
    const ex = S.w.items.find(x => x.id === S.queue[S.idx].exerciseId);
    return {
      name: ex.name, phase: S.phase, rest: !!document.querySelector('.pl-screen.is-rest'),
      veil: !!document.getElementById('rest-veil'), logged: !!S.results[0].logged, segs: S.results[0].segments.length
    };
  });
  assert.strictEqual(moved.name, 'Goblet squat');
  assert.strictEqual(moved.phase, 'work');
  assert.strictEqual(moved.rest, false);
  assert.strictEqual(moved.veil, false);
  assert.strictEqual(moved.logged, true);
  assert.ok(moved.segs >= 1);

  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  const rest = await p.evaluate(() => {
    const blocks = [...document.querySelectorAll('.pl-track-g')];
    const pace = document.querySelector('.pl-track-g.cd [data-cd-in="pace"]');
    const step = document.querySelector('.pl-track-g.cd .pl-step').getBoundingClientRect();
    const key = document.querySelector('.pl-track-g.cd .pl-step button').getBoundingClientRect();
    const other = document.querySelector('.pl-track-g:not(.cd) .pl-step').getBoundingClientRect();
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    const chips = [...document.querySelectorAll('.pl-chip')].map(el => {
      const r = el.getBoundingClientRect();
      return { t: el.textContent, x: r.x, r: r.right };
    });
    const sofar = document.querySelector('.cd-sofar');
    const agenda = document.querySelector('.pl-agenda');
    const list = document.querySelector('.pl-list');
    const S = window.__wbPlayer;
    const r0 = S.results[0];
    return {
      names: blocks.map(g => g.querySelector('.pl-th b').textContent),
      header: blocks[0].querySelector('.pl-th span').textContent,
      status: blocks[0].querySelector('.pl-ok, .pl-untracked, .mute').textContent,
      labels: [...blocks[0].querySelectorAll('.pl-f > span')].map(el => el.textContent),
      note: blocks[0].querySelector('.cd-note').innerText,
      si: pace.getAttribute('data-si'),
      gobSi: document.querySelector('.pl-track-g:not(.cd) [data-st="reps"]').getAttribute('data-si'),
      step: { w: step.width, h: step.height },
      key: { w: key.width, h: key.height },
      other: { w: other.width, h: other.height },
      chips: chips,
      screenRight: screen.right,
      kids: [...document.querySelector('.pl-meta').children].map(el => el.textContent),
      restColor: getComputedStyle(document.querySelector('.pl-meta-rest')).color,
      veil: !!document.getElementById('rest-veil'),
      sofarAfterAgenda: !!(agenda.compareDocumentPosition(sofar) & Node.DOCUMENT_POSITION_FOLLOWING),
      sofarBeforeList: !!(sofar.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      kicker: sofar.querySelector('.cd-kicker').textContent,
      now: !!document.querySelector('.cd-sofar .is-now, #cd-now'),
      rows: sofar.querySelectorAll('.cd-row').length,
      n: r0.segments.length,
      ms: r0.segments.map(s => s.ms),
      paces: r0.segments.map(s => s.pace),
      adjust: r0.adjustAt,
      reps: S.results[1].reps
    };
  });
  assert.deepStrictEqual(rest.names, ['Treadmill run', 'Goblet squat']);
  assert.strictEqual(rest.header, 'Treadmill run · 1/2');
  assert.strictEqual(rest.status, '✓ Logged');
  assert.deepStrictEqual(rest.labels, ['Pace (mph)', 'RPE (1–10)', 'Incline']);
  assert.ok(rest.note.indexOf('Live changes in the tracker') >= 0, rest.note);
  assert.strictEqual(rest.si, '0');
  assert.strictEqual(rest.gobSi, '1');
  near(rest.step.w, 166, 'cardio step width');
  near(rest.step.h, 54, 'cardio step height');
  near(rest.key.w, 48, 'cardio key width');
  near(rest.key.h, 40, 'cardio key height');
  near(rest.other.w, 166, 'goblet step width');
  near(rest.other.h, 54, 'goblet step height');
  assert.strictEqual(rest.chips[0].t, 'Rest');
  assert.strictEqual(rest.chips[1].t, 'Superset');
  near(rest.chips[0].x, 24, 'rest pill left');
  near(rest.chips[1].r, rest.screenRight - 12, 'superset on rest');
  assert.strictEqual(rest.kids[0], 'Completed');
  assert.ok(/rest$/.test(rest.kids[1]), rest.kids.join('|'));
  assert.strictEqual(rest.restColor, 'rgb(18, 109, 73)');
  assert.strictEqual(rest.veil, true);
  assert.strictEqual(rest.sofarAfterAgenda, true);
  assert.strictEqual(rest.sofarBeforeList, true);
  assert.strictEqual(rest.kicker, 'Segments so far');
  assert.strictEqual(rest.now, false);
  assert.strictEqual(rest.rows, rest.n);

  const beforeEdit = { n: rest.n, ms: rest.ms.slice(), first: rest.paces[0] };
  await fire('.pl-track-g.cd [data-cd="pace"][data-d="0.5"]');
  await p.evaluate(() => {
    const el = document.querySelector('.pl-track-g.cd [data-cd-in="level"]');
    el.focus();
    el.value = '4';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.blur();
  });
  await wait(40);
  const edited = await p.evaluate(() => {
    const r = window.__wbPlayer.results[0];
    const g = window.__wbPlayer.results[1];
    return {
      n: r.segments.length,
      ms: r.segments.map(s => s.ms),
      paces: r.segments.map(s => s.pace),
      lastLevel: r.segments[r.segments.length - 1].level,
      livePace: r.pace,
      liveLevel: r.level,
      adjust: r.adjustAt,
      opened: r.adjustOpened,
      hold: r.adjustHold,
      reps: g.reps,
      shown: document.querySelector('.pl-track-g.cd [data-cd-in="level"]').value
    };
  });
  assert.strictEqual(edited.n, beforeEdit.n);
  assert.deepStrictEqual(edited.ms, beforeEdit.ms);
  assert.strictEqual(edited.paces[0], beforeEdit.first);
  assert.ok(edited.paces[edited.paces.length - 1] > beforeEdit.first, JSON.stringify(edited.paces));
  assert.strictEqual(edited.lastLevel, 4);
  assert.strictEqual(edited.liveLevel, 4);
  assert.strictEqual(edited.adjust, undefined);
  assert.strictEqual(edited.opened, undefined);
  assert.strictEqual(edited.hold, undefined);
  assert.strictEqual(edited.shown, '4');
  await fire('.pl-track-g:not(.cd) [data-st="reps"][data-d="1"]');
  assert.strictEqual(await p.evaluate(() => window.__wbPlayer.results[1].reps), rest.reps + 1);

  await fire('.pl-screen');
  await p.waitForFunction(() => {
    const S = window.__wbPlayer;
    return S.phase === 'ready' && S.queue[S.idx].set === 2;
  });
  const round2 = await p.evaluate(() => {
    const S = window.__wbPlayer;
    const r = S.results[S.idx];
    return {
      hint: document.querySelector('.pl-hint').textContent,
      header: document.querySelector('.cd-controls .pl-th span').textContent,
      cap: document.querySelector('.pl-ci.cur .pl-set').textContent,
      ro: document.getElementById('ro').textContent,
      segs: r.segments.length,
      round1: S.results[0].segments.length,
      nowWord: document.querySelector('.cd-now-word').textContent,
      rest: !!document.querySelector('.pl-screen.is-rest')
    };
  });
  assert.strictEqual(round2.hint, 'Tap to start');
  assert.strictEqual(round2.header, 'Treadmill run · 2/2');
  assert.strictEqual(round2.cap, 'Cardio 2/2');
  assert.strictEqual(round2.ro, '0:04');
  assert.strictEqual(round2.segs, 0);
  assert.ok(round2.round1 >= 1);
  assert.strictEqual(round2.nowWord, 'now');
  assert.strictEqual(round2.rest, false);

  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(5000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'work' && window.__wbPlayer.queue[window.__wbPlayer.idx].set === 2 && window.__wbPlayer.w.items.find(x => x.id === window.__wbPlayer.queue[window.__wbPlayer.idx].exerciseId).mode === 'reps');
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  await fire('.pl-endw');
  await p.waitForSelector('.pl-sum');
  const summary = await p.evaluate(() => [...document.querySelectorAll('.pl-sum .pl-row span.mute')].map(el => el.textContent));
  assert.ok(summary.indexOf('cardio 1/2') >= 0, summary.join('|'));
  assert.ok(summary.indexOf('cardio 2/2') >= 0, summary.join('|'));

  await openPlay(pair);
  await fire('[data-sel="1"]');
  await p.waitForFunction(() => window.__wbPlayer.idx === 1);
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  const skipped = await p.evaluate(() => {
    const S = window.__wbPlayer;
    const box = document.querySelector('.pl-track-g.cd');
    return {
      logged: !!S.results[0].logged,
      status: box.querySelector('.pl-untracked, .pl-ok, .mute').textContent,
      sofar: !!document.querySelector('.cd-sofar'),
      phase: S.phase
    };
  });
  assert.strictEqual(skipped.logged, false);
  assert.strictEqual(skipped.status, 'Not tracked');
  assert.strictEqual(skipped.sofar, false);
  assert.strictEqual(skipped.phase, 'rest');
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase !== 'rest');
  assert.strictEqual(await p.evaluate(() => !!window.__wbPlayer.results[0].logged), false);

  async function reachRest() {
    await openPlay(pair);
    await fire('#cd-tap');
    await p.waitForFunction(() => window.__wbPlayer.running);
    await advance(5000);
    await p.waitForFunction(() => {
      const S = window.__wbPlayer;
      return S.w.items.find(x => x.id === S.queue[S.idx].exerciseId).mode === 'reps';
    });
    await fire('.pl-screen');
    await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  }
  async function typeLevel(value) {
    await p.evaluate(v => {
      const el = document.querySelector('.pl-track-g.cd [data-cd-in="level"]');
      el.focus();
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }
  async function cardioLevel() {
    return p.evaluate(() => {
      const r = window.__wbPlayer.results[0];
      const lastSeg = r.segments[r.segments.length - 1];
      return {
        phase: window.__wbPlayer.phase,
        n: r.segments.length,
        ms: r.segments.map(s => s.ms),
        level: r.level,
        lastLevel: lastSeg.level,
        focused: document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-cd-in')
      };
    });
  }

  await reachRest();
  const beforeExpire = await cardioLevel();
  await typeLevel('8');
  assert.strictEqual((await cardioLevel()).focused, 'level');
  await advance(25000);
  await p.waitForFunction(() => window.__wbPlayer.phase !== 'rest');
  const expired = await cardioLevel();
  assert.notStrictEqual(expired.phase, 'rest');
  assert.strictEqual(expired.level, 8);
  assert.strictEqual(expired.lastLevel, 8);
  assert.strictEqual(expired.n, beforeExpire.n);
  assert.deepStrictEqual(expired.ms, beforeExpire.ms);

  await reachRest();
  const beforeSkip = await cardioLevel();
  await typeLevel('6');
  assert.strictEqual((await cardioLevel()).focused, 'level');
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase !== 'rest');
  const skippedEdit = await cardioLevel();
  assert.notStrictEqual(skippedEdit.phase, 'rest');
  assert.strictEqual(skippedEdit.level, 6);
  assert.strictEqual(skippedEdit.lastLevel, 6);
  assert.strictEqual(skippedEdit.n, beforeSkip.n);
  assert.deepStrictEqual(skippedEdit.ms, beforeSkip.ms);

  await openPlay(last);
  assert.strictEqual(await p.evaluate(() => window.__wbPlayer.phase), 'work');
  await fire('.pl-screen');
  await p.waitForFunction(() => {
    const S = window.__wbPlayer;
    return S.w.items.find(x => x.id === S.queue[S.idx].exerciseId).mode === 'cardio';
  });
  const cardioLast = await p.evaluate(() => ({
    hint: document.querySelector('.pl-hint').textContent,
    rest: !!document.querySelector('.pl-screen.is-rest'),
    veil: !!document.getElementById('rest-veil'),
    chips: [...document.querySelectorAll('.pl-chip')].map(el => el.textContent),
    cap: document.querySelector('.pl-ci.cur .pl-set').textContent
  }));
  assert.strictEqual(cardioLast.hint, 'Tap to start');
  assert.strictEqual(cardioLast.rest, false);
  assert.strictEqual(cardioLast.veil, false);
  assert.deepStrictEqual(cardioLast.chips, ['Cardio', 'Superset']);
  assert.strictEqual(cardioLast.cap, 'Cardio 1/2');
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(4000);
  await p.waitForFunction(() => window.__wbPlayer.queue[window.__wbPlayer.idx].set === 2);
  const afterLast = await p.evaluate(() => ({
    phase: window.__wbPlayer.phase,
    rest: !!document.querySelector('.pl-screen.is-rest'),
    name: document.querySelector('.pl-name').textContent
  }));
  assert.strictEqual(afterLast.phase, 'work');
  assert.strictEqual(afterLast.rest, false);
  assert.strictEqual(afterLast.name, 'Goblet squat');

  await openPlay(ending);
  await fire('.pl-screen');
  await p.waitForFunction(() => document.querySelector('.pl-hint') && document.querySelector('.pl-hint').textContent === 'Tap to start');
  const oneRound = await p.evaluate(() => document.querySelector('.cd-controls .pl-th span').textContent);
  assert.strictEqual(oneRound, 'Treadmill run');
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(4000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'complete');
  assert.strictEqual(await p.evaluate(() => !!document.querySelector('.pl-screen.is-rest')), false);

  await openPlay(two);
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(3000);
  await p.waitForFunction(() => document.querySelector('.pl-hint') && document.querySelector('.pl-hint').textContent === 'Tap to start');
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(3000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'work');
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  const kickers = await p.evaluate(() => [...document.querySelectorAll('.cd-sofar .cd-kicker')].map(el => el.textContent));
  assert.deepStrictEqual(kickers, ['Segments so far · Bike', 'Segments so far · Row']);
  assert.strictEqual(await p.evaluate(() => document.querySelectorAll('.cd-sofar .is-now').length), 0);

  await openPlay(pair, true);
  const pv = await p.evaluate(() => {
    const screen = document.querySelector('.pl-screen').getBoundingClientRect();
    const tag = document.getElementById('pv-not-tracked').getBoundingClientRect();
    return {
      chips: [...document.querySelectorAll('.pl-chip')].map(el => el.textContent),
      hint: document.querySelector('.pl-hint').textContent,
      left: tag.x - screen.x,
      bottom: screen.bottom - tag.bottom,
      header: document.querySelector('.cd-controls .pl-th span').textContent
    };
  });
  assert.deepStrictEqual(pv.chips, ['Cardio', 'Superset']);
  assert.strictEqual(pv.hint, 'Tap to start');
  assert.strictEqual(pv.header, 'Treadmill run · 1/2');
  near(pv.left, 12, 'preview left');
  near(pv.bottom, 12, 'preview bottom');
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(5000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'work');
  await fire('.pl-screen');
  await p.waitForFunction(() => window.__wbPlayer.phase === 'rest');
  const pvRest = await p.evaluate(() => ({
    chips: [...document.querySelectorAll('.pl-chip')].map(el => el.textContent),
    preview: !!document.getElementById('pv-not-tracked'),
    names: [...document.querySelectorAll('.pl-track-g .pl-th b')].map(el => el.textContent),
    sofar: !!document.querySelector('.cd-sofar'),
    status: document.querySelector('.pl-track-g.cd .pl-untracked, .pl-track-g.cd .pl-ok').textContent
  }));
  assert.deepStrictEqual(pvRest.chips, ['Rest', 'Superset']);
  assert.strictEqual(pvRest.preview, true);
  assert.deepStrictEqual(pvRest.names, ['Treadmill run', 'Goblet squat']);
  assert.strictEqual(pvRest.status, 'Not tracked');

  await openPlay(solo);
  await fire('#cd-tap');
  await p.waitForFunction(() => window.__wbPlayer.running);
  await advance(4000);
  await p.waitForFunction(() => window.__wbPlayer.phase === 'complete');
  assert.strictEqual(await p.evaluate(() => !!document.querySelector('.pl-chip.ss')), false);
  await fire('[data-p=endnow]');
  await p.waitForSelector('.pl-sum');
  const soloLabel = await p.evaluate(() => document.querySelector('.pl-sum .pl-row span.mute').textContent);
  assert.strictEqual(soloLabel.trim(), 'cardio');
  assert.ok(soloLabel.indexOf('/') < 0, soloLabel);

  assert.deepStrictEqual(errs, []);
  console.log('CARDIO SUPERSET OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
