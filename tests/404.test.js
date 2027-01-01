// Branded GitHub Pages 404: copy, noindex, root-absolute links, no analytics.
// node tests/404.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, '404.html'), 'utf8');
const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

assert.ok(fs.existsSync(path.join(root, '404.html')));
assert.ok(html.indexOf('<title>Page not found | Coach Trainer App</title>') !== -1);
assert.ok(html.indexOf('<meta name="robots" content="noindex">') !== -1);
assert.ok(html.indexOf('Coach Trainer <b>App</b>') !== -1);
assert.ok(html.indexOf('>Sign up / Sign in</a>') !== -1);
assert.ok(html.indexOf('<h1>Page not found</h1>') !== -1);
assert.ok(html.indexOf('The address may be mistyped, or the page may have moved.') !== -1);
assert.ok(html.indexOf('>Back to Home</a>') !== -1);
assert.ok(html.indexOf('href="/#/signin"') !== -1);
assert.ok(html.indexOf('href="/"') !== -1);
assert.ok(html.indexOf('href="/favicon.ico"') !== -1);
assert.ok(html.indexOf('url("/assets/bg/app-bg-phone.webp")') !== -1);
assert.ok(html.indexOf('url("/assets/bg/app-bg-phone.jpg")') !== -1);
assert.ok(html.indexOf('url("/assets/bg/app-bg-wide.webp")') !== -1);
assert.ok(html.indexOf('url("/assets/bg/app-bg-wide.jpg")') !== -1);
assert.ok(fs.existsSync(path.join(root, 'favicon.ico')));
assert.ok(fs.existsSync(path.join(root, 'assets/bg/app-bg-phone.webp')));
assert.ok(fs.existsSync(path.join(root, 'assets/bg/app-bg-phone.jpg')));
assert.ok(fs.existsSync(path.join(root, 'assets/bg/app-bg-wide.webp')));
assert.ok(fs.existsSync(path.join(root, 'assets/bg/app-bg-wide.jpg')));

assert.strictEqual(html.indexOf('landing.js'), -1);
assert.strictEqual(html.indexOf('app.js'), -1);
assert.strictEqual(html.indexOf('googletagmanager'), -1);
assert.strictEqual(html.indexOf('google-analytics'), -1);
assert.strictEqual(html.indexOf('gtag('), -1);
assert.strictEqual(html.indexOf('supabase'), -1);
assert.strictEqual((html.match(/href="(?!\/)/g) || []).length, 0, 'links must be root-absolute');
assert.strictEqual(html.indexOf('<footer'), -1);
assert.strictEqual(robots.indexOf('404'), -1);
assert.strictEqual(sitemap.indexOf('404'), -1);
assert.strictEqual(sw.indexOf('/404.html'), -1, '404.html is not precached');

console.log('404 OK');
