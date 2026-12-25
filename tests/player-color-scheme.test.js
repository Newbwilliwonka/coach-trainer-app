// The player stays on its light design in every color scheme.
// #/play uses the seamless r5 mirror. No prefers-color-scheme
// override may restyle the player.
// node tests/player-color-scheme.test.js [url] [screenshotDir]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const pp = require('puppeteer-core');
const M = require('../model.js');

const root = path.join(__dirname, '..');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const SHOTS = process.argv[3] || '';
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');

const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

function darkBlocks(text) {
  var blocks = [];
  var re = /@media\s[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{/g;
  var match;
  while ((match = re.exec(text))) {
    var i = match.index + match[0].length;
    var depth = 1;
    var start = i;
    while (i < text.length && depth) {
      if (text.charAt(i) === '{') depth += 1;
      else if (text.charAt(i) === '}') depth -= 1;
      i += 1;
    }
    blocks.push(text.slice(start, i - 1));
  }
  return blocks;
}

const PLAYER_SEL = /body\.playing|\.pl(?:-|[,\s{.:#])|\.cd-clock|\.cd-tap|\.cd-head|\.cd-row|\.cd-hint|\.cd\s|\.is-rest|\.is-work|\.is-interval|\.is-static|\.is-choose|#pv-not-tracked|#rest-veil/;
darkBlocks(css).forEach(function (block) {
  assert.ok(!PLAYER_SEL.test(block), 'dark color-scheme block still styles the player:\n' + block.slice(0, 240));
});
assert.strictEqual(css.indexOf('prefers-color-scheme'), -1, 'style.css still has a prefers-color-scheme rule');
assert.ok(css.indexOf('background:#0b0f17') === -1, 'player dark field is still in the stylesheet');

const plateStart = css.indexOf('html.wb-app:has(body.playing){background:#c5d4e6;min-height:100dvh}');
assert.ok(plateStart > 0, 'player plate rule is missing');
const plate = css.slice(plateStart, css.indexOf('/* Messages */'));
[
  'html.wb-app body.playing{position:relative;background:transparent;min-height:100dvh}',
  'linear-gradient(180deg,rgba(197,212,230,.25) 0%,rgba(197,212,230,.12) 48%,#c5d4e6 100%)',
  'url("assets/bg/app-bg-phone.webp")',
  'url("assets/bg/app-bg-phone.jpg")',
  'background-size:100% 1120px,135% auto',
  'background-position:center top,center top',
  'linear-gradient(to bottom,#000 0%,#000 800px,transparent 1120px)',
  'top:auto;bottom:0;height:560px;transform:scaleY(-1)',
  'linear-gradient(to bottom,#000 0%,#000 35%,transparent 100%)',
  'url("assets/bg/app-bg-wide.webp")',
  'url("assets/bg/app-bg-wide.jpg")',
  'linear-gradient(180deg,rgba(197,212,230,.25) 0%,rgba(197,212,230,.12) 42%,rgba(197,212,230,.2) 100%)'
].forEach(function (bit) {
  assert.ok(plate.indexOf(bit) !== -1, 'plate is missing ' + bit);
});
assert.ok(plate.indexOf('filter:') === -1, 'player plate adds a filter the approved plate does not use');
assert.ok(plate.indexOf('#fff') === -1 && plate.indexOf('#ffffff') === -1, 'player page plate is painted white');

assert.ok(/\.pl-screen\{[^}]*background:#fff/.test(css), 'media window is not white');
assert.ok(css.indexOf('radial-gradient(120% 90% at 30% 20%,#1e293b') === -1, 'cardio clock still uses the dark gradient');
assert.ok(/\.pl-chip\{[^}]*background:#111827/.test(css), 'mode chip is not the dark chip');
assert.ok(/\.pl-ro\{[^}]*color:#111827/.test(css), 'player digits are not black');
assert.strictEqual(css.indexOf('.cd-clock'), -1, 'old cardio clock box css remains');
assert.strictEqual(css.indexOf('.cd-tap'), -1, 'old cardio tap css remains');
assert.strictEqual(css.indexOf('.cd-head'), -1, 'old cardio head css remains');

assert.ok(html.indexOf('<meta name="theme-color" content="#111827">') !== -1, 'theme-color left the dark header bar');
assert.ok(!/theme-color[^>]*prefers-color-scheme/.test(html), 'theme-color switches with the color scheme');
assert.ok(app.indexOf("settingsRow('settings-appearance', 'sun', 'Appearance', 'Switch between light and dark mode', soonPill(), 'div')") !== -1);
['player.js', 'app.js', 'preview.js', 'style.css', 'index.html'].forEach(function (rel) {
  assert.ok(fs.readFileSync(path.join(root, rel), 'utf8').indexOf('prefers-color-scheme') === -1, rel);
});

function plateOf() {
  var before = getComputedStyle(document.body, '::before');
  var after = getComputedStyle(document.body, '::after');
  var htmlBg = getComputedStyle(document.documentElement).backgroundColor;
  var bodyBg = getComputedStyle(document.body).backgroundColor;
  var name = document.querySelector('.pl-name, .cd-head b');
  var tile = document.querySelector('#r5-bg .r5-tile');
  var screen = document.querySelector('.pl-screen');
  var still = document.querySelector('.pl-stillbox');
  var track = document.querySelector('.pl-track');
  var step = document.querySelector('.pl-track .pl-step');
  return {
    app: document.documentElement.classList.contains('wb-app'),
    playing: document.body.classList.contains('playing'),
    r5: document.body.classList.contains('r5-page') && document.body.classList.contains('r5-play') && !!document.getElementById('r5-bg'),
    tiles: document.querySelectorAll('#r5-bg .r5-tile').length,
    tileImg: tile ? getComputedStyle(tile).backgroundImage : '',
    htmlBg: htmlBg,
    bodyBg: bodyBg,
    beforeImg: before.backgroundImage,
    beforeContent: before.content,
    afterContent: after.content,
    afterH: after.height,
    name: name ? getComputedStyle(name).color : '',
    screenBg: screen ? getComputedStyle(screen).backgroundColor : '',
    screenRadius: screen ? getComputedStyle(screen).borderRadius : '',
    stillBg: still ? getComputedStyle(still).backgroundColor : '',
    stillRadius: still ? getComputedStyle(still).borderRadius : '',
    trackBg: track ? getComputedStyle(track).backgroundColor : '',
    trackRadius: track ? getComputedStyle(track).borderRadius : '',
    stepBg: step ? getComputedStyle(step).backgroundColor : '',
    stepRadius: step ? getComputedStyle(step).borderRadius : ''
  };
}

(async function () {
  const mk = function (o) { return M.normalizeExercise(M.newExercise(o)); };
  const w = M.newWorkout('Light player');
  w.items = [
    mk({ name: 'Goblet squat', sets: 1, weight: { unit: 'lb', value: 135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 }, notes: 'Chest up' }),
    mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 15, repsType: 'static' } }),
    mk({ name: 'Treadmill run', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 1200, pace: 6, paceUnit: 'mph', level: 2, levelKind: 'incline', rpe: 5 } })
  ];
  const data = M.emptyData();
  data.workouts.push(w);

  const browser = await pp.launch({ executablePath: CHROME, args: ['--no-sandbox', '--hide-scrollbars'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (d) { return d.accept(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js')(page);
  await page.goto(URL);
  await page.evaluate(function (key, raw) { localStorage.setItem(key, raw); }, M.STORAGE_KEY, JSON.stringify(data));

  async function openPlayer(scheme) {
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await page.goto(URL + '#/play/' + w.id);
    await page.reload();
    await page.waitForSelector('.pl-screen');
    await page.waitForFunction(function () {
      return document.documentElement.classList.contains('wb-app') && document.body.classList.contains('playing');
    });
  }

  function assertPlate(info, scheme) {
    assert.strictEqual(info.app, true, scheme);
    assert.strictEqual(info.playing, true, scheme);
    assert.strictEqual(info.r5, true, scheme + ' r5 mirror');
    assert.ok(info.tiles >= 1, scheme + ' r5 tiles ' + info.tiles);
    assert.ok(info.tileImg.indexOf('app-bg-phone') !== -1, scheme + ' ' + info.tileImg);
    assert.strictEqual(info.htmlBg, 'rgb(197, 212, 230)', scheme + ' page field ' + info.htmlBg);
    assert.strictEqual(info.bodyBg, 'rgba(0, 0, 0, 0)', scheme + ' body ' + info.bodyBg);
    assert.ok(!info.beforeImg || info.beforeImg === 'none' || info.beforeImg.indexOf('app-bg-phone') === -1, scheme + ' old plate still painted');
    assert.ok(info.afterContent === 'none' || info.afterH === '0px', scheme + ' old flipped plate still painted');
    assert.strictEqual(info.name, 'rgb(17, 24, 39)', scheme + ' title ' + info.name);
    assert.strictEqual(info.screenBg, 'rgb(255, 255, 255)', scheme + ' media window');
    assert.strictEqual(info.screenRadius, '16px', scheme + ' media corners');
    assert.strictEqual(info.stillBg, 'rgb(229, 231, 235)', scheme + ' carousel fill');
    assert.strictEqual(info.stillRadius, '12px', scheme + ' carousel corners');
    assert.strictEqual(info.trackBg, 'rgba(243, 244, 246, 0.3)', scheme + ' tracking box ' + info.trackBg);
    assert.strictEqual(info.trackRadius, '4px', scheme + ' tracking corners');
    assert.strictEqual(info.stepBg, 'rgb(255, 255, 255)', scheme + ' stepper');
    assert.strictEqual(info.stepRadius, '4px', scheme + ' stepper corners');
  }

  await openPlayer('dark');
  const dark = await page.evaluate(plateOf);
  assertPlate(dark, 'dark');
  const darkScreen = await page.evaluate(function () {
    var screen = getComputedStyle(document.querySelector('.pl-screen'));
    var step = getComputedStyle(document.querySelector('.pl-track .pl-step'));
    return { screen: screen.backgroundColor, step: step.backgroundColor };
  });
  assert.strictEqual(darkScreen.screen, 'rgb(255, 255, 255)');
  assert.strictEqual(darkScreen.step, 'rgb(255, 255, 255)');
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, 'player-dark-strength.png'), fullPage: true });
    await page.click('[data-sel="1"]');
    await page.waitForFunction(function () { return document.querySelector('.pl-name') && document.querySelector('.pl-name').textContent === 'Wall sit'; });
    await page.screenshot({ path: path.join(SHOTS, 'player-dark-hold.png'), fullPage: true });
    await page.click('[data-sel="2"]');
    await page.waitForSelector('.pl.cd .pl-screen');
    const cardio = await page.evaluate(function () {
      var clock = getComputedStyle(document.querySelector('.pl.cd .pl-screen'));
      var chip = getComputedStyle(document.querySelector('.cd .pl-chip'));
      var digits = getComputedStyle(document.querySelector('.cd .pl-ro'));
      return { clock: clock.backgroundColor, chip: chip.backgroundColor, chipText: chip.color, digits: digits.color };
    });
    assert.strictEqual(cardio.clock, 'rgb(255, 255, 255)');
    assert.strictEqual(cardio.chip, 'rgb(17, 24, 39)');
    assert.strictEqual(cardio.chipText, 'rgb(255, 255, 255)');
    assert.strictEqual(cardio.digits, 'rgb(17, 24, 39)');
    await page.screenshot({ path: path.join(SHOTS, 'player-dark-cardio.png'), fullPage: true });
  } else {
    await page.click('[data-sel="2"]');
    await page.waitForSelector('.pl.cd .pl-screen');
    const cardio = await page.evaluate(function () {
      return {
        clock: getComputedStyle(document.querySelector('.pl.cd .pl-screen')).backgroundColor,
        chip: getComputedStyle(document.querySelector('.cd .pl-chip')).backgroundColor,
        digits: getComputedStyle(document.querySelector('.cd .pl-ro')).color
      };
    });
    assert.strictEqual(cardio.clock, 'rgb(255, 255, 255)');
    assert.strictEqual(cardio.chip, 'rgb(17, 24, 39)');
    assert.strictEqual(cardio.digits, 'rgb(17, 24, 39)');
  }

  await openPlayer('light');
  const light = await page.evaluate(plateOf);
  assertPlate(light, 'light');
  assert.strictEqual(light.tileImg, dark.tileImg);
  assert.strictEqual(light.tiles, dark.tiles);
  assert.strictEqual(light.htmlBg, dark.htmlBg);
  assert.strictEqual(light.screenRadius, dark.screenRadius);
  assert.strictEqual(light.stillRadius, dark.stillRadius);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'player-light-strength.png'), fullPage: true });

  assert.deepStrictEqual(errors, []);
  await browser.close();
  console.log('player color scheme ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
