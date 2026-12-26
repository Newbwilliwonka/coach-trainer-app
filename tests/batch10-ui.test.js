// Batch 10 r5 backgrounds and approved surfaces. No live database.
// node tests/batch10-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const M = require('../model.js');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';

function workout() {
  const w = M.newWorkout('Upper Body Strength');
  const mk = function (o) { return M.normalizeExercise(M.newExercise(o)); };
  w.items = [
    mk({ name: 'Dumbbell bench press', sets: 3, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 90 } }),
    mk({ name: 'One-arm dumbbell row', sets: 3, weight: { unit: 'lb', value: 45 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 60 } })
  ];
  return w;
}

(async () => {
  const browser = await pp.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const cdp = await page.target().createCDPSession();
  await cdp.send('Debugger.enable');
  let appScriptId = null;
  cdp.on('Debugger.scriptParsed', function (script) {
    if ((script.url || '').split('?')[0].endsWith('/app.js')) appScriptId = script.scriptId;
  });
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js').stubAuth(page, {
    session: { user: { id: 'allow-test', email: 'kinisiathletics@gmail.com' } },
    profile: { id: 'allow-test', email: 'kinisiathletics@gmail.com', membership: 'master_trainer', intended_plan: 'master_trainer', display_name: 'Coach Lee' }
  });

  const w = workout();
  const data = M.emptyData();
  data.workouts.push(w);
  await page.goto(URL);
  await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));
  await page.reload();

  async function r5State() {
    return page.evaluate(function () {
      var tiles = document.querySelectorAll('#r5-bg .r5-tile');
      var last = tiles[tiles.length - 1];
      var host = document.getElementById('r5-bg');
      return {
        r5: document.body.classList.contains('r5-page') && !!host,
        exercise: document.body.classList.contains('r5-exercise'),
        drill: document.body.classList.contains('r5-drillsetup'),
        play: document.body.classList.contains('r5-play'),
        tiles: tiles.length,
        covers: !!(host && last && (last.offsetTop + last.offsetHeight) >= Math.max(document.body.scrollHeight, document.documentElement.clientHeight) - 2)
      };
    });
  }

  await page.goto(URL + '#/w/' + w.id + '/ex/new');
  await page.waitForSelector('.ex-form');
  let r5 = await r5State();
  assert.strictEqual(r5.r5, true);
  assert.strictEqual(r5.exercise, true);
  assert.ok(r5.tiles >= 1);
  assert.strictEqual(r5.covers, true);
  await page.waitForSelector('#lib-q');
  const lib = await page.evaluate(function () {
    var thumb = document.querySelector('.lib-thumb');
    var hit = document.querySelector('.lib-hit');
    var equip = document.querySelector('label[for=lib-equip]');
    var target = document.querySelector('label[for=lib-target]');
    var name = document.querySelector('[data-b=name]');
    return {
      thumbBg: thumb ? getComputedStyle(thumb).backgroundColor : '',
      thumbRadius: thumb ? getComputedStyle(thumb).borderRadius : '',
      hitBg: hit ? getComputedStyle(hit).backgroundColor : '',
      hitRadius: hit ? getComputedStyle(hit).borderRadius : '',
      equip: equip ? equip.textContent : '',
      target: target ? target.textContent : '',
      body: !!document.getElementById('lib-body'),
      nameBg: name ? getComputedStyle(name).backgroundColor : '',
      nameRadius: name ? getComputedStyle(name).borderRadius : ''
    };
  });
  if (lib.thumbBg) {
    assert.strictEqual(lib.thumbBg, 'rgba(243, 244, 246, 0.3)');
    assert.strictEqual(lib.thumbRadius, '4px');
  }
  if (lib.hitBg) {
    assert.ok(lib.hitBg === 'rgba(0, 0, 0, 0)' || lib.hitBg === 'transparent');
    assert.strictEqual(lib.hitRadius, '0px');
  }
  assert.strictEqual(lib.equip, 'Equipment used');
  assert.strictEqual(lib.target, 'Target muscle');
  assert.strictEqual(lib.body, false);
  assert.strictEqual(lib.nameBg, 'rgb(255, 255, 255)');
  assert.strictEqual(lib.nameRadius, '4px');

  await page.click('[data-seg=source][data-v=custom]');
  await page.waitForSelector('[data-b=notes]');
  const manual = await page.evaluate(function () {
    var name = document.querySelector('[data-b=name]');
    var notes = document.querySelector('[data-b=notes]');
    return {
      nameBg: name ? getComputedStyle(name).backgroundColor : '',
      nameRadius: name ? getComputedStyle(name).borderRadius : '',
      notesBg: notes ? getComputedStyle(notes).backgroundColor : '',
      notesRadius: notes ? getComputedStyle(notes).borderRadius : '',
      save: (document.querySelector('[data-a=save]') || {}).textContent || '',
      cancel: (document.querySelector('[data-a=cancel]') || {}).textContent || '',
      image: document.body.innerText
    };
  });
  assert.strictEqual(manual.nameBg, 'rgb(255, 255, 255)');
  assert.strictEqual(manual.nameRadius, '4px');
  assert.strictEqual(manual.notesBg, 'rgb(255, 255, 255)');
  assert.strictEqual(manual.notesRadius, '4px');
  assert.strictEqual(manual.save.indexOf('Save exercise') !== -1, true);
  assert.strictEqual(manual.cancel, 'Cancel');
  assert.ok(manual.image.indexOf('Optional image') !== -1);
  assert.ok(manual.image.indexOf('Optional photo') === -1);

  await page.goto(URL + '#/w/' + w.id + '/ex/' + w.items[0].id);
  await page.waitForSelector('.ex-form');
  r5 = await r5State();
  assert.strictEqual(r5.exercise, true);
  assert.strictEqual(await page.$eval('[data-a=save]', function (el) { return el.textContent; }), 'Save exercise');

  await page.goto(URL + '#/drills/new');
  await page.waitForSelector('#drill-setup.ex-form, #level-note');
  r5 = await r5State();
  assert.strictEqual(r5.r5, true);
  assert.strictEqual(r5.drill, true);
  const drill = await page.evaluate(function () {
    var bar = document.querySelector('#drill-setup .drill-savebar');
    var canvas = document.querySelector('.drill-canvas-wrap');
    var name = document.getElementById('drill-name');
    var setup = document.getElementById('drill-setup');
    return {
      barBg: bar ? getComputedStyle(bar).backgroundColor : '',
      barShadow: bar ? getComputedStyle(bar).boxShadow : '',
      canvasRadius: canvas ? getComputedStyle(canvas).borderRadius : '',
      nameBg: name ? getComputedStyle(name).backgroundColor : '',
      setupPad: setup ? getComputedStyle(setup).paddingBottom : '',
      fit: !!document.getElementById('drill-fit-apply'),
      save: bar ? bar.innerText : ''
    };
  });
  assert.strictEqual(drill.barBg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(drill.barShadow, 'none');
  assert.strictEqual(drill.canvasRadius, '4px');
  assert.strictEqual(drill.nameBg, '', 'Drill name field moved to the header');
  assert.ok(parseFloat(drill.setupPad) >= 96);
  assert.strictEqual(drill.fit, true);
  assert.ok(drill.save.indexOf('Save') !== -1);

  // Direct open and reload of an existing drill setup must apply the r5 background
  // after the async load finishes, same as New drill and in-app navigation.
  const setupId = 'dddddddd-dddd-4ddd-8ddd-000000000099';
  await page.evaluateOnNewDocument(function (id) {
    var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
    if (!desc || !desc.set) return;
    var prev = desc.set;
    Object.defineProperty(window, 'WBAuth', {
      configurable: true,
      enumerable: true,
      get: desc.get,
      set: function (value) {
        prev(value);
        if (!value) return;
        value.drills = function () {
          return Promise.resolve([{
            id: id,
            name: '5-10-5 Pro Agility',
            unit: 'imperial',
            sort_order: 1,
            created_at: '2026-12-06T00:00:01Z',
            updated_at: '2026-12-06T01:00:00Z',
            data: {
              start: 'right',
              cones: [{ n: 1, x: 40, y: 27.5 }, { n: 2, x: 45, y: 27.5 }, { n: 3, x: 35, y: 27.5 }],
              segments: [
                { from: 1, to: 2, distance: 5, distanceUnit: 'yd', event: 'Touch line', move: 'sprint', turn: 'auto' },
                { from: 2, to: 3, distance: 10, distanceUnit: 'yd', event: 'Touch line', move: 'sprint', turn: 'auto' }
              ]
            }
          }]);
        };
      }
    });
  }, setupId);
  await page.goto(URL + '#/drills/' + setupId + '/setup');
  await page.reload();
  await page.waitForSelector('#drill-setup.ex-form');
  await page.waitForFunction(function () {
    return document.body.classList.contains('r5-drillsetup') && document.body.classList.contains('r5-page');
  });
  r5 = await r5State();
  assert.strictEqual(r5.r5, true, 'direct open of drill setup gets the seamless r5 background');
  assert.strictEqual(r5.drill, true, 'direct open of drill setup gets r5-drillsetup');
  assert.ok(r5.tiles >= 1, 'direct open of drill setup paints r5 tiles');

  await page.reload();
  await page.waitForSelector('#drill-setup.ex-form');
  await page.waitForFunction(function () {
    return document.body.classList.contains('r5-drillsetup') && document.body.classList.contains('r5-page');
  });
  r5 = await r5State();
  assert.strictEqual(r5.r5, true, 'reload of drill setup keeps the seamless r5 background');
  assert.strictEqual(r5.drill, true, 'reload of drill setup keeps r5-drillsetup');
  assert.ok(r5.tiles >= 1, 'reload of drill setup paints r5 tiles');

  await page.goto(URL + '#/play/' + w.id);
  await page.waitForSelector('.pl-screen');
  r5 = await r5State();
  assert.strictEqual(r5.r5, true);
  assert.strictEqual(r5.play, true);
  assert.ok(r5.tiles >= 1);
  const play = await page.evaluate(function () {
    var screen = document.querySelector('.pl-screen');
    var still = document.querySelector('.pl-stillbox');
    var track = document.querySelector('.pl-track');
    var step = document.querySelector('.pl-track .pl-step');
    var notes = document.querySelector('.pl-notes-btn');
    var end = document.querySelector('.pl-endw');
    var after = getComputedStyle(document.body, '::after');
    return {
      playing: document.body.classList.contains('playing'),
      screenBg: getComputedStyle(screen).backgroundColor,
      screenRadius: getComputedStyle(screen).borderRadius,
      stillBg: still ? getComputedStyle(still).backgroundColor : '',
      stillRadius: still ? getComputedStyle(still).borderRadius : '',
      trackBg: getComputedStyle(track).backgroundColor,
      trackRadius: getComputedStyle(track).borderRadius,
      stepBg: step ? getComputedStyle(step).backgroundColor : '',
      notesRadius: notes ? getComputedStyle(notes).borderRadius : '',
      endRadius: end ? getComputedStyle(end).borderRadius : '',
      endW: end ? getComputedStyle(end).width : '',
      afterContent: after.content,
      afterH: after.height
    };
  });
  assert.strictEqual(play.playing, true);
  assert.strictEqual(play.screenBg, 'rgb(255, 255, 255)');
  assert.strictEqual(play.screenRadius, '16px');
  assert.strictEqual(play.stillBg, 'rgb(229, 231, 235)');
  assert.strictEqual(play.stillRadius, '12px');
  assert.strictEqual(play.trackBg, 'rgba(243, 244, 246, 0.3)');
  assert.strictEqual(play.trackRadius, '4px');
  assert.strictEqual(play.stepBg, 'rgb(255, 255, 255)');
  assert.strictEqual(play.notesRadius, '4px');
  assert.strictEqual(play.endRadius, '4px');
  assert.strictEqual(play.endW, '117px');
  assert.ok(play.afterContent === 'none' || play.afterH === '0px');

  await page.goto(URL + '#/view/' + w.id);
  await page.waitForSelector('.pl-screen');
  r5 = await r5State();
  assert.strictEqual(r5.play, true);
  const preview = await page.evaluate(function () {
    return {
      chip: (document.getElementById('pv-not-tracked') || {}).textContent || document.body.innerText,
      track: (document.querySelector('.pl-untracked, .pl-th') || {}).textContent || ''
    };
  });
  assert.ok(String(preview.chip).indexOf('Preview, not tracked') !== -1);
  assert.ok((await page.evaluate(function () { return document.body.innerText; })).indexOf('Not tracked') !== -1);

  async function playClasses() {
    return page.evaluate(function () {
      return {
        hash: location.hash,
        r5: document.body.classList.contains('r5-page'),
        play: document.body.classList.contains('r5-play'),
        workouts: document.body.classList.contains('r5-workouts'),
        playing: document.body.classList.contains('playing'),
        mounted: !!document.querySelector('main#app .pl'),
        list: !!document.getElementById('saved-workouts') || !!document.getElementById('home-tiles'),
        text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 180)
      };
    });
  }

  await page.goto(URL + '#/play/' + w.id);
  await page.waitForSelector('.pl-screen');
  let playRoute = await playClasses();
  assert.strictEqual(playRoute.r5, true, 'valid play keeps r5-page');
  assert.strictEqual(playRoute.play, true, 'valid play keeps r5-play');
  assert.strictEqual(playRoute.mounted, true);

  await page.goto(URL + '#/view/' + w.id);
  await page.waitForSelector('.pl-screen');
  playRoute = await playClasses();
  assert.strictEqual(playRoute.r5, true, 'valid preview keeps r5-page');
  assert.strictEqual(playRoute.play, true, 'valid preview keeps r5-play');
  assert.strictEqual(playRoute.mounted, true);

  await page.goto(URL + '#/play/' + w.id);
  await page.waitForSelector('.pl-screen');
  page.once('dialog', function (dialog) { dialog.accept(); });
  await page.click('.pl-endw');
  await page.waitForSelector('main#app .pl-done');
  const doneBefore = await page.evaluate(function () {
    return {
      hash: location.hash,
      playing: document.body.classList.contains('playing'),
      done: !!document.querySelector('main#app .pl-done'),
      pl: !!document.querySelector('main#app .pl'),
      r5: document.body.classList.contains('r5-page'),
      play: document.body.classList.contains('r5-play')
    };
  });
  assert.ok(String(doneBefore.hash).indexOf('#/play/') === 0, 'finished workout keeps the play hash: ' + JSON.stringify(doneBefore));
  assert.strictEqual(doneBefore.playing, true, 'finished workout stays in playing');
  assert.strictEqual(doneBefore.done, true);
  // Resize repaints the r5 background but does not recompute page classes.
  // Pause inside that paint, then call the app's own syncChrome() so the
  // finished summary is checked after chrome actually resyncs.
  assert.ok(appScriptId, 'app.js script id');
  const paintLine = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8').split('\n').findIndex(function (line) {
    return line.indexOf('function paintR5Background') !== -1;
  });
  assert.ok(paintLine >= 0, 'paintR5Background line');
  await cdp.send('Debugger.setBreakpoint', { location: { scriptId: appScriptId, lineNumber: paintLine } });
  const paused = new Promise(function (resolve) { cdp.once('Debugger.paused', resolve); });
  await page.setViewport({ width: 390, height: 780, isMobile: true, hasTouch: true });
  page.evaluate(function () { window.dispatchEvent(new Event('resize')); }).catch(function () {});
  const hit = await Promise.race([paused, new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 5000); })]);
  assert.ok(hit, 'resize reached the r5 background paint');
  let synced = false;
  for (const frame of hit.callFrames) {
    const kind = await cdp.send('Debugger.evaluateOnCallFrame', { callFrameId: frame.callFrameId, expression: 'typeof syncChrome' });
    if (kind.result && kind.result.value === 'function') {
      await cdp.send('Debugger.evaluateOnCallFrame', { callFrameId: frame.callFrameId, expression: 'syncChrome()' });
      synced = true;
      break;
    }
  }
  assert.ok(synced, 'syncChrome ran after the finished summary');
  await cdp.send('Debugger.resume');
  await cdp.send('Debugger.disable');
  const doneAfter = await page.evaluate(function () {
    return {
      hash: location.hash,
      playing: document.body.classList.contains('playing'),
      done: !!document.querySelector('main#app .pl-done'),
      pl: !!document.querySelector('main#app .pl'),
      r5: document.body.classList.contains('r5-page'),
      play: document.body.classList.contains('r5-play'),
      bg: !!document.getElementById('r5-bg')
    };
  });
  assert.strictEqual(doneAfter.done, true, 'summary stays mounted');
  assert.strictEqual(doneAfter.playing, true);
  assert.strictEqual(doneAfter.r5, true, 'finished workout keeps r5-page: ' + JSON.stringify(doneAfter));
  assert.strictEqual(doneAfter.play, true, 'finished workout keeps r5-play: ' + JSON.stringify(doneAfter));

  const empty = M.newWorkout('Empty workout');
  await page.evaluate(function (key, raw) {
    var data = JSON.parse(localStorage.getItem(key) || '{}');
    data.workouts = (data.workouts || []).filter(function (item) { return item.id !== raw.id; });
    data.workouts.push(raw);
    localStorage.setItem(key, JSON.stringify(data));
  }, M.STORAGE_KEY, empty);

  async function expectListNotPlay(hash, label) {
    await page.goto(URL + hash);
    await page.waitForFunction(function () {
      return !!document.getElementById('saved-workouts') || !!document.getElementById('home-tiles') || (document.body.innerText || '').indexOf('Saved workouts') !== -1;
    });
    const state = await playClasses();
    assert.strictEqual(state.mounted, false, label + ' should not mount the player: ' + JSON.stringify(state));
    assert.strictEqual(state.play, false, label + ' must not get r5-play: ' + JSON.stringify(state));
    assert.strictEqual(state.playing, false, label + ' must not stay in playing: ' + JSON.stringify(state));
    assert.strictEqual(state.list, true, label + ' should show the workouts list: ' + JSON.stringify(state));
  }

  await expectListNotPlay('#/play', 'empty #/play');
  await expectListNotPlay('#/play/missing', 'missing #/play/missing');
  await expectListNotPlay('#/play/' + empty.id, 'unplayable workout');

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('BATCH 10 UI OK');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
