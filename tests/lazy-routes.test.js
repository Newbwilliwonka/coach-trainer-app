// First screen scripts stay in index.html. Other page modules load on demand.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const spinner = fs.readFileSync(path.join(root, 'spinner.js'), 'utf8');

const landing = fs.readFileSync(path.join(root, 'landing.js'), 'utf8');
const eager = [
  'auth-config.js',
  'vendor/supabase.js',
  'model.js',
  'membership.js',
  'landing.js',
  'spinner.js',
  'profile.js',
  'invites.js',
  'sharing.js',
  'library.js',
  'media.js',
  'delete-account.js',
  'feedback.js',
  'billing.js',
  'download-data.js',
  'sheet-drag.js',
  'auth.js',
  'app.js'
];
eager.forEach(function (src) {
  assert.ok(html.indexOf("'" + src + "'") !== -1, src);
});
assert.ok(html.indexOf("['auth-config.js', 'membership.js', 'landing.js']") !== -1);
assert.ok(landing.indexOf("'vendor/supabase.js'") !== -1);
assert.ok(landing.indexOf("'app.js'") !== -1);
const scripts = eager;
assert.ok(html.indexOf('leaflet.js') === -1);
assert.ok(html.indexOf('leaflet.css') === -1);
assert.ok(app.indexOf('function showModuleSpinner') !== -1);
assert.ok(app.indexOf('WBSpinner.html') !== -1);
assert.ok(spinner.indexOf('img/spinner-face.png') !== -1);
['public-profile.js', 'messages.js', 'hub.js', 'player.js', 'preview.js', 'circuits.js', 'tracking.js', 'vendor/leaflet/leaflet.js', 'places.js', 'drills.js', 'drills-run.js', 'drill-math.js', 'drills.css'].forEach(function (file) {
  assert.ok(app.indexOf("'" + file + "'") !== -1, file);
  assert.ok(scripts.indexOf(file) === -1, file + ' is not on the first screen');
});
assert.ok(app.indexOf('el.onerror = fail') !== -1);
assert.ok(app.indexOf('setTimeout(fail, 8000)') !== -1);
assert.ok(app.indexOf('delete scriptJobs[src]') !== -1);
assert.ok(app.indexOf('delete styleJobs[href]') !== -1);
assert.ok(app.indexOf('scriptDone[src] = true') !== -1);
assert.ok(app.indexOf('function circuitQueueWaiting') !== -1);
assert.ok(app.indexOf("localStorage.getItem('wb.circuitRuns.v1')") !== -1);
assert.ok(app.indexOf('if (!circuitQueueWaiting(userId)) return;') !== -1);
assert.ok(app.indexOf('var profileOpenGen = 0;') !== -1);
assert.ok(app.indexOf('if (ticket !== profileOpenGen) return;') !== -1);
assert.ok(app.indexOf('onload="WBScriptReady') !== -1);
assert.ok(!/el\.onerror = finish/.test(app));
assert.ok(app.indexOf('programs.js') < app.indexOf('preview.js') || app.indexOf("var PREVIEW_FILES") !== -1);
assert.ok(app.indexOf("'clock.js', 'player.js'") !== -1);
assert.ok(app.indexOf('renderEditor') !== -1);

const url = process.argv[2];
if (!url) {
  console.log('lazy-routes source ok', { eager: scripts.length });
  process.exit(0);
}

const pp = require('puppeteer-core');
(async function () {
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const seen = [];
  page.on('request', function (req) {
    if (req.resourceType() === 'script') seen.push(req.url());
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(function () {
    var landing = document.getElementById('landing');
    return landing && getComputedStyle(landing).display !== 'none' && document.body.innerText.indexOf('Simple Plans for Every Coach') !== -1;
  });
  const first = seen.filter(function (item) { return /\/(messages|hub|player|preview|circuits|leaflet)\.js(\?|$)/.test(item); });
  assert.deepStrictEqual(first, [], 'landing does not load later page modules');
  await page.evaluate(function () { location.hash = '#/messages'; });
  await page.waitForFunction(function () {
    return !!document.getElementById('module-loading') || !!document.getElementById('thread-list') || !!document.getElementById('messages-wait') || !!document.querySelector('h2');
  });
  await page.waitForFunction(function () { return !!window.WBMessages; });
  const loadedMessages = seen.some(function (item) { return /\/messages\.js(\?|$)/.test(item); });
  assert.strictEqual(loadedMessages, true);
  const spin = await page.$('#module-loading .face-spin img, .face-spin img');
  assert.ok(spin || await page.$('#thread-list, #messages-wait, h2'), 'messages route shows the spinner or the page');
  await browser.close();
  console.log('lazy-routes ok', { eager: scripts.length, requests: seen.length });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
