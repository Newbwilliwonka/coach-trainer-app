// Home page JSON-LD prices and trial wording must match membership.js and terms.html.
// node tests/home-schema.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const membershipSrc = fs.readFileSync(path.join(root, 'membership.js'), 'utf8');
const trialUtilsSrc = fs.readFileSync(path.join(root, 'supabase/functions/_shared/trial-utils.mjs'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const Mem = require('../membership.js');

const PAID = ['enthusiast', 'trainer', 'master_trainer'];
const TRIAL_PHRASES = ['2-week free trial', '$0 today', 'Cancel anytime before it ends'];

function jsonLdBlocks(src) {
  const blocks = [];
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let match;
  while ((match = re.exec(src))) blocks.push(match[1]);
  return blocks;
}

function graphNodes(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data['@graph'])) return data['@graph'];
  return data ? [data] : [];
}

function dollars(label) {
  return String(label || '').replace(/^\$/, '');
}

function termsBetaPrice(name) {
  const re = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ': \\$([0-9]+\\.[0-9]{2}) per month during Beta');
  const match = terms.match(re);
  assert.ok(match, 'terms.html Beta price for ' + name);
  return match[1];
}

function trialPhrasesIn(src) {
  return TRIAL_PHRASES.filter(function (phrase) { return src.indexOf(phrase) !== -1; });
}

function parseTrialPlans(src) {
  const match = src.match(/export const TRIAL_PLANS = \[([^\]]*)\]/);
  assert.ok(match, 'TRIAL_PLANS in trial-utils.mjs');
  return match[1].split(',').map(function (part) {
    return part.replace(/['"\s]/g, '');
  }).filter(Boolean);
}

function parseTrialDays(src) {
  const match = src.match(/export const TRIAL_DAYS = (\d+)/);
  assert.ok(match, 'TRIAL_DAYS in trial-utils.mjs');
  return Number(match[1]);
}

function trialSentence(description) {
  const parts = String(description || '').split(/(?<=\.)\s+/);
  const found = parts.filter(function (part) { return /free trial/i.test(part); });
  assert.strictEqual(found.length, 1, 'one trial sentence in the description');
  return found[0];
}

const blocks = jsonLdBlocks(html);
assert.strictEqual(blocks.length, 1, 'Home has one JSON-LD block');
const parsed = JSON.parse(blocks[0]);
const nodes = graphNodes(parsed);
const org = nodes.filter(function (node) { return node['@type'] === 'Organization'; })[0];
const app = nodes.filter(function (node) { return node['@type'] === 'SoftwareApplication'; })[0];
assert.ok(org, 'Organization');
assert.ok(app, 'SoftwareApplication');
assert.strictEqual(org.name, 'Coach Trainer App');
assert.strictEqual(org.legalName, 'Kinisi Athletics LLC');
assert.strictEqual(org.url, 'https://coachtrainerapp.com/');
assert.strictEqual(app.name, 'Coach Trainer App');
assert.ok(app.publisher, 'publisher');
assert.ok(
  app.publisher === org['@id'] || (app.publisher && app.publisher['@id'] === org['@id']),
  'publisher linked to Organization'
);

const offers = Array.isArray(app.offers) ? app.offers : [];
assert.strictEqual(offers.length, PAID.length, 'one offer per paid plan');

const schemaText = JSON.stringify(parsed);
PAID.forEach(function (id, i) {
  const tier = Mem.tier(id);
  assert.ok(tier && tier.paysInApp, id);
  const offer = offers[i];
  const membershipPrice = dollars(tier.priceLabel);
  const termsPrice = termsBetaPrice(tier.name);
  assert.strictEqual(membershipPrice, termsPrice, tier.name + ' membership.js matches terms.html');
  assert.strictEqual(offer.name, tier.name, tier.name + ' offer name');
  assert.strictEqual(String(offer.price), membershipPrice, tier.name + ' offer price matches membership.js');
  assert.strictEqual(String(offer.price), termsPrice, tier.name + ' offer price matches terms.html');
  assert.strictEqual(offer.priceCurrency, 'USD');
  const spec = offer.priceSpecification || {};
  if (spec.price != null) {
    assert.strictEqual(String(spec.price), membershipPrice, tier.name + ' unit price matches membership.js');
    assert.strictEqual(String(spec.price), termsPrice, tier.name + ' unit price matches terms.html');
  }
  assert.strictEqual(offer.billingDuration, undefined, tier.name + ' offer has no billingDuration');
  assert.strictEqual(spec.billingDuration, undefined, tier.name + ' priceSpecification has no billingDuration');
  assert.notStrictEqual(spec.billingDuration, 'MON', tier.name + ' priceSpecification is not billingDuration MON');
  assert.deepStrictEqual(spec.referenceQuantity, {
    '@type': 'QuantitativeValue',
    value: 1,
    unitCode: 'MON'
  }, tier.name + ' monthly referenceQuantity');
  assert.notStrictEqual(String(offer.price), dollars(tier.standardPriceLabel), tier.name + ' does not list the standard price');
});
assert.strictEqual(schemaText.indexOf('"billingDuration":"MON"'), -1, 'no offer contains billingDuration MON');
assert.strictEqual(html.indexOf('"billingDuration": "MON"'), -1, 'Home JSON-LD has no billingDuration MON');

const membershipTrial = trialPhrasesIn(membershipSrc);
const termsTrial = trialPhrasesIn(terms);
assert.ok(membershipTrial.length > 0, 'membership.js trial wording');
membershipTrial.concat(termsTrial).forEach(function (phrase) {
  assert.ok(schemaText.indexOf(phrase) !== -1, 'JSON-LD trial wording matches source: ' + phrase);
});
TRIAL_PHRASES.forEach(function (phrase) {
  if (schemaText.indexOf(phrase) === -1) return;
  assert.ok(
    membershipSrc.indexOf(phrase) !== -1 || terms.indexOf(phrase) !== -1,
    'JSON-LD trial wording is present in membership.js or terms.html: ' + phrase
  );
});
assert.ok(String(app.description || '').indexOf('2-week free trial') !== -1, 'trial is in the description');
const trialPlans = parseTrialPlans(trialUtilsSrc);
const trialDays = parseTrialDays(trialUtilsSrc);
assert.strictEqual(trialDays, 14, 'TRIAL_DAYS = 14');
assert.ok(trialPlans.length > 0, 'TRIAL_PLANS');
const trialNames = trialPlans.map(function (id) {
  const tier = Mem.tier(id);
  assert.ok(tier && tier.name, 'membership.js name for trial plan ' + id);
  return tier.name;
});
const sentence = trialSentence(app.description);
assert.strictEqual(sentence.indexOf('Paid plans'), -1, 'trial sentence does not say Paid plans');
assert.ok(!/every paid plan|all paid plans|paid plans include/i.test(sentence), 'trial sentence does not imply every paid plan gets a trial');
function sentenceNamesPlan(text, name) {
  if (name === 'Trainer') return /\bTrainer\b/.test(String(text).replace(/Master Trainer/g, ''));
  return String(text).indexOf(name) !== -1;
}
Mem.TIERS.forEach(function (tier) {
  if (!tier.paysInApp) return;
  const named = sentenceNamesPlan(sentence, tier.name);
  if (trialPlans.indexOf(tier.id) === -1) {
    assert.strictEqual(named, false, 'trial sentence names a plan that is not in TRIAL_PLANS: ' + tier.name);
  } else {
    assert.strictEqual(named, true, 'trial sentence leaves out TRIAL_PLANS name: ' + tier.name);
  }
});
trialNames.forEach(function (name) {
  assert.ok(sentenceNamesPlan(sentence, name), 'trial sentence includes ' + name);
});
if (sentence.indexOf('2-week') !== -1) {
  assert.strictEqual(trialDays, 14, '2-week wording matches TRIAL_DAYS = 14');
}
const pickerStart = appSrc.indexOf('function renderTrialPicker(');
const pickerEnd = appSrc.indexOf('\n  function ', pickerStart + 1);
assert.ok(pickerStart > 0 && pickerEnd > pickerStart, 'trial picker in app.js');
const picker = appSrc.slice(pickerStart, pickerEnd);
trialPlans.forEach(function (id) {
  assert.ok(picker.indexOf("t.id !== '" + id + "'") !== -1, 'trial picker includes ' + id);
});
assert.ok(picker.indexOf("t.id !== 'trainer' && t.id !== 'master_trainer'") !== -1, 'trial picker shows only Trainer and Master Trainer');
offers.forEach(function (offer) {
  assert.notStrictEqual(String(offer.price), '0', 'trial is not a $0 offer');
  assert.notStrictEqual(String(offer.price), '0.00', 'trial is not a $0 offer');
});

if (/beta rate|Beta rate|first 100|first-100/i.test(schemaText)) {
  assert.ok(/lifetime/i.test(schemaText), 'Beta rate mentions lifetime');
}

console.log('HOME SCHEMA OK');
