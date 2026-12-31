// Privacy Policy, Terms of Service, and the signed-out landing footer.
// node tests/legal-pages.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
const terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
const guidelines = fs.readFileSync(path.join(root, 'guidelines.html'), 'utf8');

function landingSlice(html) {
  const start = html.indexOf('<div id="landing">');
  const end = html.indexOf('<div id="toast"');
  assert.ok(start > 0 && end > start);
  return html.slice(start, end);
}

const landing = landingSlice(indexHtml);
const legalAt = landing.indexOf('class="landing-legal"');
assert.ok(legalAt > landing.indexOf('class="landing-end"'));
assert.ok(landing.indexOf('<footer class="landing-legal" role="contentinfo">') !== -1);
assert.ok(landing.indexOf('<a href="privacy.html">Privacy Policy</a>') !== -1);
assert.ok(landing.indexOf('<a href="terms.html">Terms of Service</a>') !== -1);
assert.ok(landing.indexOf('<a href="guidelines.html">Community Rules</a>') !== -1);
assert.ok(css.indexOf('gap:2px 10px') !== -1);
assert.ok(landing.indexOf('© 2026 Kinisi Athletics LLC') !== -1);
assert.strictEqual(landing.split('>Sign up / Sign in</a>').length - 1, 2);
assert.strictEqual(landing.split('href="#/signin"').length - 1, 2);
assert.ok(css.indexOf('html.wb-app #landing{display:none !important}') !== -1);
assert.ok(css.indexOf('.landing-legal{') !== -1);
var cardRule = css.slice(css.indexOf('.legal-card{'), css.indexOf('}', css.indexOf('.legal-card{')));
assert.ok(cardRule.indexOf('box-shadow:none') !== -1, cardRule);
assert.ok(cardRule.indexOf('background:transparent') !== -1, cardRule);
assert.strictEqual(cardRule.indexOf('border-radius:14px'), -1);
var tocRule = css.slice(css.indexOf('.legal-toc{'), css.indexOf('}', css.indexOf('.legal-toc{')));
assert.strictEqual(tocRule.indexOf('border:1px'), -1);
assert.strictEqual(tocRule.indexOf('background:#f8fafc'), -1);
assert.strictEqual(css.indexOf('.legal-who'), -1);
assert.ok(css.indexOf('html.legal-page,html.legal-page body{background:#ffffff') !== -1);
var barRule = css.slice(css.indexOf('.legal-bar{'), css.indexOf('}', css.indexOf('.legal-bar{')));
assert.ok(barRule.indexOf('background:#ffffff') !== -1, barRule);
assert.ok(barRule.indexOf('border-bottom:1px solid #e5e7eb') !== -1, barRule);
assert.strictEqual(barRule.indexOf('background:#111827'), -1);
assert.ok(css.indexOf('.legal-card a{color:#374151') !== -1);
assert.ok(css.indexOf('.legal-date{margin:8px 0 0;color:#6b7280') !== -1);
assert.strictEqual(css.indexOf('.legal-brand b{color:#60a5fa'), -1);

function pageOk(html, title, otherHref, otherLabel, effective) {
  effective = effective || 'November 30, 2026';
  assert.ok(html.indexOf('<html lang="en" class="legal-page">') === 0 || html.indexOf('<html lang="en" class="legal-page">') > 0);
  assert.ok(html.indexOf('<title>' + title + '</title>') !== -1);
  assert.ok(html.indexOf('href="style.css"') !== -1);
  assert.ok(html.indexOf('Coach Trainer <b>App</b>') !== -1);
  assert.ok(html.indexOf('<a href="./">Back to Coach Trainer App</a>') !== -1);
  assert.ok(html.indexOf('Effective ' + effective) !== -1);
  assert.ok(html.indexOf('See also our <a href="' + otherHref + '">' + otherLabel + '</a>') !== -1);
  assert.ok(html.indexOf('Kinisi Athletics LLC') !== -1);
  assert.ok(html.indexOf('href="mailto:support@coachtrainerapp.com"') !== -1);
  assert.strictEqual(html.indexOf('30 N Gould'), -1);
  assert.strictEqual(html.indexOf('Sheridan, WY 82801'), -1);
  assert.strictEqual(html.indexOf('legal-who'), -1);
  assert.ok(html.indexOf('class="legal-toc"') !== -1);
  var h1At = html.indexOf('<h1>');
  var dateAt = html.indexOf('class="legal-date">Effective ' + effective);
  var firstH2 = html.indexOf('<h2>');
  assert.ok(h1At > 0 && h1At < dateAt && dateAt < firstH2);
  var head = html.slice(h1At, firstH2);
  assert.strictEqual(head.indexOf('30 N Gould'), -1);
  assert.ok(head.indexOf('See also our') !== -1);
  var contactAt = html.indexOf('id="contact"');
  assert.ok(contactAt > firstH2);
  var contact = html.slice(contactAt, contactAt + 700);
  assert.ok(contact.indexOf('class="legal-contact"') !== -1);
  assert.ok(contact.indexOf('Kinisi Athletics LLC<br><a href="mailto:support@coachtrainerapp.com">support@coachtrainerapp.com</a>') !== -1);
  assert.ok(contact.indexOf('mailto:support@coachtrainerapp.com') !== -1);
  assert.strictEqual(html.indexOf('Draft for review'), -1);
  assert.strictEqual(html.toLowerCase().indexOf('checklist'), -1);
  assert.strictEqual(html.indexOf('supabase.js'), -1);
  assert.strictEqual(html.indexOf('app.js'), -1);
  assert.strictEqual(html.indexOf('vendor/supabase'), -1);
}

[
  [privacy, 'https://coachtrainerapp.com/privacy.html'],
  [terms, 'https://coachtrainerapp.com/terms.html'],
  [guidelines, 'https://coachtrainerapp.com/guidelines.html']
].forEach(function (row) {
  assert.ok(row[0].indexOf('<link rel="canonical" href="' + row[1] + '">') !== -1, row[1] + ' canonical');
  assert.ok(row[0].indexOf('<meta property="og:url" content="' + row[1] + '">') !== -1, row[1] + ' og:url');
  assert.ok(row[0].indexOf('<meta property="og:type" content="website">') !== -1, row[1] + ' og:type');
  assert.ok(row[0].indexOf('<meta name="twitter:card" content="summary">') !== -1, row[1] + ' twitter:card');
});
assert.ok(guidelines.indexOf('<html lang="en" class="legal-page">') !== -1);
assert.ok(guidelines.indexOf('<title>Community Rules — Coach Trainer App</title>') !== -1);
assert.ok(guidelines.indexOf('<h1>Community Rules of Conduct</h1>') !== -1);
assert.ok(guidelines.indexOf('<a href="./">Back to Coach Trainer App</a>') !== -1);
assert.ok(guidelines.indexOf('Welcome! To keep Coach Trainer App helpful, welcoming, and enjoyable for everyone, please follow these guidelines.') !== -1);
[
  '1. Be respectful.',
  'Treat other members the way you want to be treated. Healthy debate and disagreement are welcome, but personal attacks, insults, name-calling, and harassment are not.',
  '2. Stay on topic.',
  'Keep Trainer Hub posts and replies focused on training, coaching, and Coach Trainer App so discussions stay helpful and easy to follow.',
  '3. No spam or unsolicited pitching.',
  'Do not flood Trainer Hub or Messages with repetitive posts, unsolicited ads, or client pitches. Sharing a training tip, resource, or link is fine when it genuinely helps the conversation.',
  '4. Protect privacy.',
  'Do not share anyone’s personal information (real name, contact info, private messages, or client workout and health data) without their explicit consent. This includes your own sensitive data.',
  '5. Keep content safe for work (SFW).',
  'Do not post graphic violence, sexually explicit material, or shocking content. If you are unsure whether something is appropriate, leave it out.',
  '6. No scams or misleading claims.',
  'Avoid scams, phishing links, and harmful misinformation. When sharing technical, training, or health claims, include a source when possible.',
  '7. Follow moderator guidance.',
  'Admins and moderators help keep Coach Trainer App running smoothly. If they ask you to edit or remove a post or step back from an argument, please respect their request. If you disagree with a decision, reach out privately through the Feedback button rather than arguing in Trainer Hub.',
  'Minor issues usually start with a friendly reminder or warning. Repeated or severe violations (such as harassment, scams, or sharing private information) may result in a temporary mute or a permanent ban.',
  'Kinisi Athletics LLC<br><a href="mailto:support@coachtrainerapp.com">support@coachtrainerapp.com</a>',
].forEach(function (line) {
  assert.ok(guidelines.indexOf(line) !== -1, line);
});
assert.ok(guidelines.indexOf('mailto:support@coachtrainerapp.com') !== -1);
assert.ok(guidelines.indexOf('Kinisi Athletics LLC') !== -1);
assert.strictEqual(guidelines.indexOf('30 N Gould'), -1);
assert.strictEqual(guidelines.indexOf('Sheridan, WY 82801'), -1);
assert.strictEqual(guidelines.toLowerCase().indexOf('hate' + ' speech'), -1);
assert.strictEqual(guidelines.indexOf('supabase.js'), -1);
assert.strictEqual(guidelines.indexOf('app.js'), -1);

pageOk(privacy, 'Privacy Policy | Coach Trainer App', 'terms.html', 'Terms of Service', 'December 29, 2026');
pageOk(terms, 'Terms of Service | Coach Trainer App', 'privacy.html', 'Privacy Policy');

[
  '1. Who we are',
  '2. Information we collect',
  '3. How we use information',
  '4. How we share information',
  '5. Third-party processors',
  '6. Google Calendar and Google API Services',
  '7. Cookies and on-device storage',
  '8. Data retention',
  '9. Your choices and deletion requests',
  '10. No sale of personal data',
  '11. U.S. state privacy rights',
  '12. EU and UK GDPR',
  '13. Children\'s privacy',
  '14. Security',
  '15. Changes to this Privacy Policy',
  '16. Contact us',
  'We do not use personal information to show third-party advertising, and we do not sell personal information.',
  'We do not store your full card number on our servers.',
  'Exact pin coordinates are not shown publicly.',
  'If you use a "Near me" search, your current location is used only for that search and is not saved.',
  'https://developers.google.com/terms/api-services-user-data-policy',
  'will not be used to train generalized artificial-intelligence or machine-learning models',
  'Free Client accounts invited by a trainer are not put through this paid-plan data hold.',
  'The Service is for adults 18 years of age or older.',
  'Account authentication, database, profile-photo storage, private custom exercise image storage, realtime updates, and background functions.',
  'Optional Google Calendar connection that keeps a separate Coach Trainer calendar updated, and a private calendar feed for other calendar apps.',
  'https://www.googleapis.com/auth/calendar.app.created'
].forEach(function (line) {
  assert.ok(privacy.indexOf(line) !== -1, line);
});

[
  'https://stripe.com/privacy',
  'https://supabase.com/privacy',
  'https://www.cloudflare.com/privacypolicy/',
  'https://www.namecheap.com/legal/general/privacy-policy/',
  'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
  'https://bunny.net/privacy',
  'https://osmfoundation.org/wiki/Privacy_Policy',
  '>Google API Services User Data Policy</a>',
  '>Namecheap Privacy Policy</a>',
  '>Bunny.net</a>',
  '>OpenStreetMap</a>',
  '<tr><th scope="row">Resend</th><td>Delivery of account and billing emails.</td></tr>',
  '<a href="https://resend.com/legal/privacy-policy" rel="noopener noreferrer">Resend</a>'
].forEach(function (line) {
  assert.ok(privacy.indexOf(line) !== -1, line);
});

[
  '1. Acceptance and eligibility',
  '2. Accounts and security',
  '3. Beta access and changes',
  '4. Subscriptions and billing',
  '5. Health, fitness, and medical disclaimer',
  '6. Independent trainers disclaimer',
  '7. User content and acceptable use',
  '8. Intellectual property',
  '9. Disclaimer of warranties',
  '10. Limitation of liability',
  '11. Indemnification',
  '12. Governing law',
  '13. Changes to these Terms',
  '14. Contact us',
  'You must be at least 18 years old to use the Service.',
  'The Service is offered in Beta.',
  'Free Client: no charge. This plan is available by invite from a trainer.',
  'Enthusiast: $9.99 per month during Beta, and $19.99 per month at the standard price.',
  'Trainer: $19.99 per month during Beta, and $39.99 per month at the standard price.',
  'Master Trainer: $29.99 per month during Beta, and $59.99 per month at the standard price.',
  'Unless required by applicable law, payments are non-refundable',
  'It does not provide medical advice, diagnosis, or treatment',
  'They are not employees, partners, joint venturers, or agents of Kinisi Athletics LLC',
  'one hundred U.S. dollars ($100)',
  'laws of the State of Wyoming'
].forEach(function (line) {
  assert.ok(terms.indexOf(line) !== -1, line);
});

assert.strictEqual(terms.indexOf('Draft for review'), -1);
assert.ok(privacy.indexOf('supabase/functions') === -1);

console.log('LEGAL PAGES OK');
