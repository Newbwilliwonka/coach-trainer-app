// Raw Home HTML must already contain the same plans, prices, and trial link
// that landing.js / membership.js / terms.html define.
// node tests/home-pricing-html.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const landingSrc = fs.readFileSync(path.join(root, 'landing.js'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const Mem = require('../membership.js');

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function planPriceHtml(t, betaOn) {
  var label = t.priceLabel;
  var cents = t.priceCents;
  var was = '';
  if (t.paysInApp && !betaOn) {
    label = t.standardPriceLabel || t.priceLabel;
    cents = t.standardPriceCents != null ? t.standardPriceCents : t.priceCents;
  } else if (t.paysInApp && betaOn && (t.standardPriceLabel || t.oldPriceLabel)) {
    was = t.standardPriceLabel || t.oldPriceLabel;
  }
  var h = '<div class="price">';
  if (was) h += '<span class="was">' + esc(was) + '</span>';
  h += '<span class="now">' + esc(label) + '</span>';
  if (cents) h += '<span class="per">/ month</span>';
  h += '</div>';
  return h;
}

function landingPlansHtml(betaOn) {
  var h = '<div class="sales">';
  h += '<svg class="landing-plans-chevron" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true" focusable="false"><path d="M1 1.2 6 6.2 11 1.2" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  h += '<h2>Simple Plans for Every Coach</h2>';
  h += '<p class="beta-note">' + esc(betaOn ? 'Lifetime beta pricing for the first 100 subscribers' : 'Standard monthly pricing.') + '</p>';
  h += '<div class="plan-grid">';
  Mem.TIERS.forEach(function (t) {
    h += '<article class="card plan' + (t.recommended ? ' recommended' : '') + '">';
    h += '<div class="row"><h3 class="grow">' + esc(t.name) + '</h3>';
    if (t.recommended) h += '<span class="pill solid">Recommended</span>';
    if (t.beta && betaOn) h += '<span class="pill amber">Beta</span>';
    h += '</div>';
    h += planPriceHtml(t, betaOn);
    h += '<p class="value">' + esc(t.value) + '</p>';
    if (t.includes) h += '<p class="includes">' + esc(t.includes) + '</p>';
    h += '<ul>';
    t.available.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
    h += '</ul>';
    if (t.highlight) h += '<div class="hub"><span class="hub-badge">Trainer Hub</span><p>' + esc(t.highlight) + '</p></div>';
    if (t.comingSoon.length) {
      h += '<p class="soon">Coming soon</p><ul>';
      t.comingSoon.forEach(function (line) { h += '<li>' + esc(line) + '</li>'; });
      h += '</ul>';
    }
    if (t.paysInApp) h += '<button type="button" class="pri" data-landing-plan="' + esc(t.id) + '" style="width:100%;margin-top:16px">Subscribe</button>';
    else if (t.inviteOnly) h += '<button type="button" class="pri lp1-join" data-landing-join="1">Join with invite code</button>';
    h += '</article>';
  });
  h += '</div></div>';
  return h;
}

const plansStart = html.indexOf('<div id="landing-plans" class="landing-pricing">');
const plansEnd = html.indexOf('<p class="landing-end">');
assert.ok(plansStart > 0 && plansEnd > plansStart, 'Home page has #landing-plans before the closing sign-in line');
const plansHost = html.slice(plansStart, plansEnd);
assert.ok(plansHost.indexOf('<div id="landing-plans" class="landing-pricing"></div>') === -1, 'raw #landing-plans is filled');
const innerStart = plansHost.indexOf('>') + 1;
const inner = plansHost.slice(innerStart, plansHost.lastIndexOf('</div>')).trim();
assert.strictEqual(inner, landingPlansHtml(true), 'prefilled Home plans match the Beta-on landingPlansHtml render');

const renderStart = landingSrc.indexOf('function landingPlansHtml(');
const renderEnd = landingSrc.indexOf('function readBetaRpc(');
assert.ok(renderStart > 0 && renderEnd > renderStart);
const render = landingSrc.slice(renderStart, renderEnd);
[
  'Simple Plans for Every Coach',
  'Lifetime beta pricing for the first 100 subscribers',
  'Standard monthly pricing.',
  'WBMembership.TIERS.forEach',
  't.priceLabel',
  't.standardPriceLabel',
  't.value',
  't.includes',
  't.available.forEach',
  'data-landing-plan',
  'data-landing-join',
  '>Subscribe</button>',
  '>Join with invite code</button>'
].forEach(function (piece) {
  assert.ok(landingSrc.indexOf(piece) !== -1, 'landing.js still defines ' + piece);
});
assert.ok(render.indexOf('t.value') !== -1);
assert.ok(landingSrc.indexOf('function fillPlans() {\n    if (!landingEl || !root.WBMembership) return;\n    var host = landingEl.querySelector(\'#landing-plans\');\n    if (!host) return;\n    function paint() { host.innerHTML = landingPlansHtml(); }\n    paint();') !== -1);
assert.strictEqual(landingSrc.slice(landingSrc.indexOf('function fillPlans('), landingSrc.indexOf('function trialStoreRemove(')).indexOf('childElementCount'), -1);
assert.ok(landingSrc.indexOf('function bindPlanClicks(') !== -1);
assert.ok(landingSrc.indexOf("landingEl.getAttribute('data-plan-clicks')") !== -1);
assert.strictEqual(appSrc.indexOf('function landingPlansHtml('), -1);
assert.ok(appSrc.indexOf('WBLanding.fillPlans()') !== -1);

Mem.TIERS.forEach(function (tier) {
  assert.ok(inner.indexOf(esc(tier.name)) !== -1, tier.name);
  assert.ok(inner.indexOf(esc(tier.value)) !== -1, tier.id + ' description');
  if (tier.includes) assert.ok(inner.indexOf(esc(tier.includes)) !== -1, tier.id + ' includes');
  assert.ok(inner.indexOf(esc(tier.priceLabel)) !== -1, tier.priceLabel);
  if (tier.paysInApp) {
    assert.ok(inner.indexOf('<span class="was">' + esc(tier.standardPriceLabel || tier.oldPriceLabel) + '</span>') !== -1, tier.id + ' crossed-out standard price');
    assert.ok(inner.indexOf('<span class="now">' + esc(tier.priceLabel) + '</span>') !== -1, tier.id + ' beta price');
  }
  tier.available.forEach(function (line) {
    assert.ok(inner.indexOf('<li>' + esc(line) + '</li>') !== -1, line);
  });
  (tier.comingSoon || []).forEach(function (line) {
    assert.ok(inner.indexOf('<li>' + esc(line) + '</li>') !== -1, line);
  });
});

assert.ok(terms.indexOf('Enthusiast: $9.99 per month during Beta, and $19.99 per month at the standard price.') !== -1);
assert.ok(terms.indexOf('Trainer: $19.99 per month during Beta, and $39.99 per month at the standard price.') !== -1);
assert.ok(terms.indexOf('Master Trainer: $29.99 per month during Beta, and $59.99 per month at the standard price.') !== -1);
assert.strictEqual(Mem.tier('enthusiast').priceLabel, '$9.99');
assert.strictEqual(Mem.tier('enthusiast').standardPriceLabel, '$19.99');
assert.strictEqual(Mem.tier('trainer').priceLabel, '$19.99');
assert.strictEqual(Mem.tier('trainer').standardPriceLabel, '$39.99');
assert.strictEqual(Mem.tier('master_trainer').priceLabel, '$29.99');
assert.strictEqual(Mem.tier('master_trainer').standardPriceLabel, '$59.99');
assert.ok(inner.indexOf('$9.99') !== -1 && inner.indexOf('$19.99') !== -1 && inner.indexOf('$29.99') !== -1);
assert.ok(inner.indexOf('$39.99') !== -1 && inner.indexOf('$59.99') !== -1);
assert.ok(inner.indexOf('Lifetime beta pricing for the first 100 subscribers') !== -1);

const trialRow = '<div class="landing-trial"><h1>Professional training tools for managing clients and coaching programs.</h1><div class="landing-trial-slot"><a href="/?trial=1"><span class="trial-label">Start free trial</span></a></div></div>';
assert.strictEqual(html.split(trialRow).length - 1, 1, 'Start free trial stays in the raw Home HTML');
assert.ok(html.indexOf('href="/?trial=1"') !== -1);
assert.strictEqual(inner.indexOf('2-week free trial'), -1, 'Home plan cards do not add trial copy that landingPlansHtml does not render');
assert.strictEqual(inner.indexOf('$0 today'), -1);
assert.strictEqual(inner.indexOf('Cancel anytime before it ends'), -1);
assert.strictEqual(Mem.isTrialPlan('enthusiast'), false);
assert.strictEqual(Mem.isTrialPlan('trainer'), true);
assert.strictEqual(Mem.isTrialPlan('master_trainer'), true);
assert.ok(appSrc.indexOf('Start free trial') === -1 || html.indexOf('Start free trial') !== -1);
assert.ok(html.indexOf("'app.js'") > html.indexOf('id="landing-plans"'));

console.log('HOME PRICING HTML OK');
