// Public sitemap and robots.txt. Source checks only.
// node tests/seo-files.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

const publicLocs = [
  'https://coachtrainerapp.com/',
  'https://coachtrainerapp.com/privacy.html',
  'https://coachtrainerapp.com/terms.html',
  'https://coachtrainerapp.com/guidelines.html'
];
const locs = [];
sitemap.replace(/<loc>([^<]+)<\/loc>/g, function (_, loc) { locs.push(loc); return _; });
assert.deepStrictEqual(locs, publicLocs);
assert.ok(sitemap.indexOf('<loc>https://coachtrainerapp.com/privacy.html</loc>\n    <lastmod>2026-12-29</lastmod>') !== -1);
assert.strictEqual((sitemap.match(/<lastmod>2026-12-28<\/lastmod>/g) || []).length, 1);
assert.strictEqual((sitemap.match(/<lastmod>2026-12-21<\/lastmod>/g) || []).length, 2);
assert.ok(sitemap.indexOf('http://www.sitemaps.org/schemas/sitemap/0.9') !== -1);
['#/account', '#/tracking', '#/history', '#/signin', '#/reset', 'index.html', 'dashboard'].forEach(function (blocked) {
  assert.strictEqual(sitemap.indexOf(blocked), -1, blocked + ' is not in the sitemap');
});

assert.ok(robots.indexOf('User-agent: *') !== -1);
assert.ok(robots.indexOf('Allow: /') !== -1);
assert.ok(robots.indexOf('Allow: /privacy.html') !== -1);
assert.ok(robots.indexOf('Allow: /terms.html') !== -1);
assert.ok(robots.indexOf('Allow: /guidelines.html') !== -1);
assert.ok(robots.indexOf('Sitemap: https://coachtrainerapp.com/sitemap.xml') !== -1);
assert.ok(robots.indexOf('Disallow: /?invite=') !== -1);
assert.ok(robots.indexOf('Disallow: /?code=') !== -1);
assert.ok(robots.indexOf('Disallow: /?wbout=') !== -1);

assert.ok(sw.indexOf("path === '/robots.txt' || path === '/sitemap.xml'") !== -1);

console.log('SEO FILES OK');
