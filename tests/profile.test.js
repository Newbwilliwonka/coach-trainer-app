// Profile name, location, and bio rules. No browser and no database.
const assert = require('assert');
const P = require('../profile.js');

assert.strictEqual(P.PROMPT, 'To protect your email account from spammers, please enter a name in your profile before proceeding.');
assert.strictEqual(P.EMPTY, 'Fill in the highlighted fields.');
assert.strictEqual(P.REQUIRED_FIELDS, 'Please fill in all required fields.');
assert.strictEqual(P.BIO_MAX, 150);

assert.strictEqual(P.needsName({ profileReady: true, display_name: '' }), true);
assert.strictEqual(P.needsName({ profileReady: true, display_name: '   ' }), true);
assert.strictEqual(P.needsName({ profileReady: true, display_name: 'J' }), false);
assert.strictEqual(P.needsName({ membership: 'trainer', display_name: '' }), false);

assert.strictEqual(P.pinRequired({ membership: 'trainer', listed: true, service_type: 'in_person' }), true);
assert.strictEqual(P.pinRequired({ membership: 'master_trainer', listed: true, service_type: 'both' }), true);
assert.strictEqual(P.pinRequired({ membership: 'trainer', listed: true, service_type: 'online' }), false);
assert.strictEqual(P.pinRequired({ membership: 'trainer', listed: false, service_type: 'in_person' }), false);
assert.strictEqual(P.pinRequired({ membership: 'trainer', listed: true, service_type: '' }), false);
assert.strictEqual(P.pinRequired({ membership: 'free_client', listed: true, service_type: 'in_person' }), false);
assert.strictEqual(P.pinRequired({ membership: 'enthusiast', listed: true, service_type: 'both' }), false);
assert.strictEqual(P.PLACE_EMPTY, 'Pick a pin on the map');
assert.strictEqual(P.PIN_NEED, undefined);
assert.strictEqual(P.locationRequired, undefined);

const nick = P.validate({ display_name: '  J!  ', membership: 'enthusiast' });
assert.strictEqual(nick.ok, true);
assert.strictEqual(nick.fields.display_name, 'J!');
assert.strictEqual(Object.prototype.hasOwnProperty.call(nick.fields, 'city'), false);
assert.strictEqual(Object.prototype.hasOwnProperty.call(nick.fields, 'state'), false);

const blank = P.validate({ display_name: '   ', membership: 'free_client' });
assert.strictEqual(blank.ok, false);
assert.strictEqual(blank.empty.name, true);
assert.strictEqual(blank.message, P.EMPTY);

const trainer = P.validate({ display_name: 'Ace', membership: 'trainer' });
assert.strictEqual(trainer.ok, true);
assert.strictEqual(trainer.empty.city, undefined);
assert.strictEqual(trainer.empty.state, undefined);
assert.strictEqual(Object.prototype.hasOwnProperty.call(trainer.fields, 'city'), false);
assert.strictEqual(trainer.fields.online_only, false);
assert.strictEqual(trainer.empty.name, undefined);

const online = P.validate({ display_name: 'Ace', membership: 'master_trainer', service_type: 'online' });
assert.strictEqual(online.ok, true);
assert.strictEqual(online.fields.online_only, true);
assert.strictEqual(online.fields.listed, false);
assert.strictEqual(online.fields.service_type, 'online');
assert.strictEqual(Object.prototype.hasOwnProperty.call(online.fields, 'city'), false);
const legacyOnline = P.validate({ display_name: 'Ace', membership: 'master_trainer', online_only: true });
assert.strictEqual(legacyOnline.ok, true);
assert.strictEqual(legacyOnline.fields.online_only, false);
assert.strictEqual(legacyOnline.fields.service_type, null);
assert.strictEqual(P.chosenService({ online_only: true }), 'online');
assert.strictEqual(P.chosenService({ online_only: true, service_type: 'both' }), 'both');
assert.strictEqual(P.chosenService({ service_type: 'in_person' }), 'in_person');

const listed = P.validate({
  display_name: 'Ace', membership: 'trainer', online_only: true, listed: true, service_type: 'both'
});
assert.strictEqual(listed.ok, true);
assert.strictEqual(listed.fields.listed, true);
assert.strictEqual(listed.fields.service_type, 'both');
assert.strictEqual(listed.fields.online_only, false);
const listedBlank = P.validate({
  display_name: 'Ace', membership: 'master_trainer', online_only: true, listed: true
});
assert.strictEqual(listedBlank.ok, false);
assert.strictEqual(listedBlank.message, P.SERVICE_CHOICE);
assert.strictEqual(listedBlank.empty.service, true);
assert.strictEqual(listedBlank.empty.city, undefined);
const clientListed = P.validate({
  display_name: 'Ada', membership: 'free_client', listed: true, service_type: 'online'
});
assert.strictEqual(clientListed.ok, true);
assert.strictEqual(clientListed.fields.listed, false);
assert.strictEqual(clientListed.fields.service_type, null);
assert.strictEqual(P.canListInSearch({ membership: 'trainer' }), true);
assert.strictEqual(P.canListInSearch({ membership: 'enthusiast', intended_plan: 'trainer' }), false);
assert.strictEqual(P.canFindTrainers({ membership: 'free_client' }), true);
assert.strictEqual(P.canFindTrainers({ membership: 'enthusiast' }), true);
assert.strictEqual(P.canFindTrainers({ membership: 'trainer' }), false);
assert.strictEqual(P.canFindTrainers({ membership: 'none', intended_plan: 'enthusiast' }), true);
assert.strictEqual(P.serviceLabel('in_person'), 'In person');
assert.strictEqual(P.serviceLabel('online'), 'Online');
assert.strictEqual(P.serviceLabel('both'), 'In Person and Online');
assert.strictEqual(P.serviceLabel('<script>'), '');

const place = P.validate({ display_name: 'Ace', membership: 'trainer', city: ' Austin ', state: 'TX' });
assert.strictEqual(place.ok, true);
assert.strictEqual(Object.prototype.hasOwnProperty.call(place.fields, 'city'), false);
assert.strictEqual(Object.prototype.hasOwnProperty.call(place.fields, 'state'), false);

const partial = P.validate({ display_name: 'Ace', membership: 'trainer', city: 'Austin' });
assert.strictEqual(partial.ok, true);
assert.strictEqual(partial.empty.city, undefined);
assert.strictEqual(partial.empty.state, undefined);
assert.strictEqual(Object.prototype.hasOwnProperty.call(partial.fields, 'state'), false);

assert.strictEqual(P.label({ name: 'Ada', email: 'ada@example.com' }), 'Ada');
assert.strictEqual(P.label({ email: 'ada@example.com' }), '');
assert.strictEqual(P.label({ email: 'ada@example.com', plan: 'Free Client' }), 'Client');
assert.strictEqual(P.label({ name: 'ada@example.com', plan: 'Free Client' }), 'Client');
assert.strictEqual(P.label({ email: 'fan@example.com', plan: 'Enthusiast' }), 'Enthusiast');
assert.strictEqual(P.label({ name: 'fan', email: 'fan@example.com', plan: 'Enthusiast' }), 'fan');
assert.strictEqual(P.label({ trainerName: 'Sam', trainerEmail: 's@example.com' }), 'Sam');
assert.strictEqual(P.label({ trainerEmail: 's@example.com', plan: 'Trainer' }), 'Trainer');
assert.strictEqual(P.label({ plan: 'Master Trainer' }), 'Master Trainer');
assert.strictEqual(P.label({ membership: 'master_trainer' }), 'Master Trainer');
assert.strictEqual(P.label({ name: 'Kim', plan: 'Master Trainer' }), 'Kim');
assert.strictEqual(P.label({ membership: 'free_client', intended_plan: 'master_trainer' }), 'Client');
assert.strictEqual(P.label({ membership: 'trainer', intended_plan: 'master_trainer' }), 'Trainer');
assert.strictEqual(P.label({ membership: 'master_trainer', intended_plan: 'enthusiast' }), 'Master Trainer');
assert.strictEqual(P.label({ intended_plan: 'master_trainer' }), 'Master Trainer');
assert.strictEqual(P.fromTrainer({ name: 'Friday', sourceTrainerName: 'Sam', sourceTrainerEmail: 's@example.com' }), 'Sam');
assert.strictEqual(P.fromTrainer({ name: 'Friday', sourceTrainerEmail: 's@example.com' }), '');
assert.strictEqual(P.fromTrainer({ sourceTrainerName: 'coach@example.com', sourceTrainerEmail: 'coach@example.com' }), '');
assert.strictEqual(P.isEmailAddress('ada@example.com'), true);
assert.strictEqual(P.isEmailAddress('Ada'), false);
assert.strictEqual(P.safeName('ada'), 'ada');
assert.strictEqual(P.safeName('ada@example.com'), '');

const sheet = P.sheetHtml({ required: true, display_name: '', bio: 'hi' });
assert.ok(sheet.indexOf(P.PROMPT) === -1);
assert.ok(sheet.indexOf('id="profile-prompt"') === -1);
assert.ok(sheet.indexOf('>Required</span>') > 0);
assert.ok(sheet.indexOf('id="profile-cancel"') === -1);
assert.ok(sheet.indexOf('1/150') === -1);
assert.ok(sheet.indexOf('>hi</textarea>') > 0);
assert.ok(sheet.indexOf('2/150') > 0);
const edit = P.sheetHtml({ required: false, display_name: 'Sam' });
assert.ok(edit.indexOf(P.PROMPT) === -1);
assert.ok(edit.indexOf('id="profile-prompt"') === -1);
assert.ok(edit.indexOf('>Required</span>') > 0);
assert.ok(edit.indexOf('id="name-required" hidden') > 0);
assert.ok(sheet.indexOf('id="name-required" hidden') === -1);
assert.ok(edit.indexOf('id="profile-cancel"') === -1);
assert.ok(edit.indexOf('Show me in trainer search') === -1);
const coachSheet = P.sheetHtml({
  required: false,
  display_name: 'Coach Kim',
  canList: true,
  listed: false,
  service_type: '<script>',
  online_only: true
});
assert.ok(coachSheet.indexOf('Show me in trainer search') > 0);
assert.ok(coachSheet.indexOf('aria-checked="false"') > 0);
assert.ok(coachSheet.indexOf('class="switch on"') === -1);
assert.ok(coachSheet.indexOf('<script>') === -1);
assert.ok(coachSheet.indexOf('>In person<') > 0);
assert.ok(coachSheet.indexOf('>Online<') > 0);
assert.ok(coachSheet.indexOf('>In Person and Online<') > 0);
assert.ok(coachSheet.indexOf('>Both<') === -1);
assert.ok(coachSheet.indexOf('id="profile-city"') === -1);
assert.ok(coachSheet.indexOf('id="profile-state"') === -1);
assert.ok(coachSheet.indexOf('id="profile-online"') === -1);
assert.ok(coachSheet.indexOf('Online only') === -1);
assert.ok(coachSheet.indexOf('id="profile-service-block" hidden') > 0);
assert.ok(coachSheet.indexOf('id="profile-pin" class="pin-block" hidden') > 0);
assert.ok(coachSheet.indexOf('value="online" selected') > 0);
const coachOn = P.sheetHtml({ canList: true, listed: true, service_type: 'online', display_name: 'Coach Kim' });
assert.ok(coachOn.indexOf('aria-checked="true"') > 0);
assert.ok(coachOn.indexOf('value="online" selected') > 0);
assert.ok(coachOn.indexOf('id="profile-service-block" hidden') === -1);
assert.ok(coachOn.indexOf('id="profile-pin" class="pin-block" hidden') > 0);
assert.ok(edit.indexOf('id="profile-pin"') === -1);
assert.ok(coachSheet.indexOf(P.PIN_NOTE) > 0);
assert.ok(coachSheet.indexOf('id="pin-privacy"') < coachSheet.indexOf('id="pin-title"'));
assert.ok(coachSheet.indexOf('id="pin-public"') === -1);
assert.ok(coachSheet.indexOf('id="pin-title"') < coachSheet.indexOf('id="pin-place"'));
assert.ok(coachSheet.indexOf('id="pin-place"') < coachSheet.indexOf('id="pin-query"'));
assert.ok(coachSheet.indexOf('id="pin-required" hidden') > 0);
assert.ok(coachSheet.indexOf(P.PIN_HINT) > 0);
assert.ok(coachSheet.indexOf('id="pin-need"') === -1);
assert.ok(coachSheet.indexOf('Save a location pin before saving your profile.') === -1);
assert.ok(coachSheet.indexOf('placeholder="Pick a pin on the map"') > 0);
assert.ok(coachSheet.indexOf('id="pin-map"') > 0);
assert.ok(coachSheet.indexOf('class="face-spin"') > 0);
assert.ok(coachSheet.indexOf('src="img/spinner-face.png"') > 0);
assert.ok(coachSheet.indexOf('aria-label="Loading location"') > 0);
assert.ok(coachSheet.indexOf('pin-spin') === -1);
assert.ok(coachSheet.indexOf('id="pin-query"') > 0);
assert.ok(coachSheet.indexOf('id="pin-city"') === -1);
assert.ok(coachSheet.indexOf('id="pin-state"') === -1);
assert.ok(coachSheet.indexOf('OpenStreetMap') > 0);
const inPerson = P.sheetHtml({ canList: true, listed: true, service_type: 'in_person', display_name: 'Coach Kim' });
assert.ok(inPerson.indexOf('id="profile-pin" class="pin-block" hidden') === -1);
assert.ok(inPerson.indexOf('value="in_person" selected') > 0);
assert.ok(inPerson.indexOf('id="pin-privacy"') < inPerson.indexOf('id="pin-title"'));
assert.ok(inPerson.indexOf('id="pin-title"') < inPerson.indexOf('id="pin-place"'));
assert.ok(inPerson.indexOf(P.PIN_NOTE) > 0);
assert.ok(inPerson.indexOf('id="pin-required" hidden') === -1);
assert.ok(inPerson.indexOf('id="name-required" hidden') > 0);
assert.ok(inPerson.indexOf('id="pin-map-title">Service map</span>') > 0);
assert.ok(inPerson.indexOf('id="pin-map-toggle" aria-expanded="true"') > 0);
assert.ok(inPerson.indexOf('<span class="chev" aria-hidden="true"></span>') > 0);
assert.ok(inPerson.indexOf('▸') === -1);
assert.ok(inPerson.indexOf('▾') === -1);
assert.ok(inPerson.indexOf('id="pin-map-body" hidden') === -1);
assert.ok(inPerson.indexOf('id="pin-place"') < inPerson.indexOf('id="pin-frame"'));
assert.ok(inPerson.indexOf('id="pin-frame"') < inPerson.indexOf('id="pin-query"'));
assert.ok(inPerson.indexOf('id="pin-query"') < inPerson.indexOf('id="pin-map"'));
assert.ok(inPerson.indexOf('id="pin-map"') < inPerson.indexOf('id="pin-remove"'));
assert.ok(inPerson.indexOf('id="pin-remove"') < inPerson.indexOf('</section>'));
assert.ok(inPerson.indexOf('</section>') < inPerson.indexOf('id="profile-save"'));
assert.ok(inPerson.indexOf('id="pin-near-hint" hidden') > 0);
assert.ok(inPerson.indexOf('id="pin-save"') === -1);
assert.ok(inPerson.indexOf('>Save pin<') === -1);
assert.ok(inPerson.indexOf('>Remove pin<') > 0);
const legacySheet = P.sheetHtml({ canList: true, listed: true, online_only: true, display_name: 'Pat' });
assert.ok(legacySheet.indexOf('value="online" selected') > 0);
assert.ok(legacySheet.indexOf('id="profile-pin" class="pin-block" hidden') > 0);
const pinned = P.sheetHtml({
  canList: true,
  display_name: 'Coach',
  service_type: 'both',
  listed: true,
  pin: { city: '<script>', region: 'Texas', latitude: 30.2672, longitude: -97.74 }
});
assert.ok(pinned.indexOf('<script>') === -1);
assert.ok(pinned.indexOf('value="&lt;script&gt;, Texas"') > 0);
assert.ok(pinned.indexOf('Public location') === -1);
assert.ok(pinned.indexOf('30.2672') === -1);
assert.ok(pinned.indexOf('id="pin-remove" hidden') === -1);
assert.ok(pinned.indexOf('id="pin-required" hidden') > 0);
assert.ok(pinned.indexOf('id="pin-map-body" hidden') > 0);
assert.ok(pinned.indexOf('aria-expanded="false"') > 0);
assert.ok(pinned.indexOf('<span class="chev" aria-hidden="true"></span>') > 0);
assert.ok(pinned.indexOf('▸') === -1);
assert.ok(pinned.indexOf('id="pin-map-title">Service map</span>') > 0);

function assertBefore(html, parts) {
  var at = 0;
  parts.forEach(function (part) {
    var next = html.indexOf(part, at);
    assert.ok(next >= at, part);
    at = next + part.length;
  });
}
assertBefore(sheet, [
  'id="profile-title"',
  'id="profile-photo"',
  'id="profile-file"',
  'id="profile-name"',
  'id="profile-bio"',
  'id="profile-count"',
  'id="profile-error"',
  'id="profile-save"'
]);
assert.ok(sheet.indexOf('id="verify-slot"') === -1);
assert.ok(sheet.indexOf('id="profile-listing"') === -1);
assertBefore(inPerson, [
  'id="profile-title"',
  'id="profile-photo"',
  'id="profile-file"',
  'for="profile-name"',
  'id="profile-name"',
  'for="profile-bio"',
  'id="profile-bio"',
  'id="profile-count"',
  'id="profile-listing"',
  'id="profile-listed"',
  'id="profile-service-block"',
  'for="profile-service"',
  'id="profile-service"',
  'id="pin-privacy"',
  'id="pin-title"',
  'id="pin-required"',
  'id="pin-place"',
  'id="pin-near-hint"',
  'id="pin-query"',
  'id="pin-map"',
  'OpenStreetMap',
  'id="pin-remove"',
  'id="profile-error"',
  'id="profile-save"'
]);
const masterSheet = P.sheetHtml({
  master: true,
  canList: true,
  listed: true,
  service_type: 'in_person',
  display_name: 'Coach Kim',
  bio: 'Strength'
});
assertBefore(masterSheet, [
  'id="profile-name"',
  'id="verify-slot"',
  'id="profile-bio"',
  'id="profile-count"',
  'id="profile-listed"',
  'id="profile-service"',
  'id="profile-pin"'
]);
assert.ok(masterSheet.indexOf('id="verify-loading"') > 0);
assert.ok(masterSheet.indexOf('Get verified') === -1);

assert.strictEqual(P.CLIENT_BIO, 'Tell people a little about yourself: your goals, what you enjoy, or what you\'re training for.');
assert.strictEqual(P.CLIENT_PIN_NOTE, 'Your exact pin is private. It is only used to find trainers near you in the Trainer Hub search.');
assert.strictEqual(P.TRAINER_BIO, 'Specialties, service areas, certifications');
const clientBio = P.CLIENT_BIO.replace(/'/g, '&#39;');
const clientSheet = P.sheetHtml({
  membership: 'free_client',
  display_name: 'Casey Nguyen',
  bio: 'hi'
});
assert.ok(clientSheet.indexOf('placeholder="' + clientBio + '"') > 0);
assert.ok(clientSheet.indexOf('Specialties, service areas, certifications') === -1);
assert.ok(clientSheet.indexOf('maxlength="150"') > 0);
assert.ok(clientSheet.indexOf('2/150') > 0);
assert.ok(clientSheet.indexOf(P.CLIENT_PIN_NOTE) > 0);
assert.ok(clientSheet.indexOf(P.PIN_NOTE) === -1);
assert.ok(clientSheet.indexOf('id="pin-privacy"') < clientSheet.indexOf('id="pin-title"'));
assert.ok(clientSheet.indexOf('id="pin-title"') < clientSheet.indexOf('id="pin-place"'));
assert.ok(clientSheet.indexOf('id="pin-place"') > 0);
assert.ok(clientSheet.indexOf('readonly') > 0);
assert.ok(clientSheet.indexOf('placeholder="Pick a pin on the map"') > 0);
assert.ok(clientSheet.indexOf(P.PIN_HINT) === -1);
assert.ok(clientSheet.indexOf('>Location</p>') > 0);
assert.ok(clientSheet.indexOf('Service location') === -1);
assert.ok(clientSheet.indexOf('Public location') === -1);
assert.ok(clientSheet.indexOf('Show me in trainer search') === -1);
assert.ok(clientSheet.indexOf('id="profile-service"') === -1);
assert.ok(clientSheet.indexOf('id="profile-listing"') === -1);
assert.ok(clientSheet.indexOf('data-pin-kind="client"') > 0);
assert.ok(clientSheet.indexOf('aria-label="Location map"') > 0);
assert.ok(clientSheet.indexOf('id="pin-map-title">Location map</span>') > 0);
assert.ok(clientSheet.indexOf('id="pin-required"') === -1);
assert.ok(clientSheet.indexOf('id="name-required" hidden') > 0);
assert.ok(clientSheet.indexOf('aria-expanded="true"') > 0);
assert.ok(clientSheet.indexOf('id="pin-place"') < clientSheet.indexOf('id="pin-frame"'));
assert.ok(clientSheet.indexOf('id="pin-frame"') < clientSheet.indexOf('id="pin-query"'));
assert.ok(clientSheet.indexOf('id="pin-query"') > 0);
assert.ok(clientSheet.indexOf('id="pin-map"') > 0);
assert.ok(clientSheet.indexOf('class="face-spin"') > 0);
assert.ok(clientSheet.indexOf('src="img/spinner-face.png"') > 0);
assert.ok(clientSheet.indexOf('pin-spin') === -1);
assert.ok(clientSheet.indexOf('>Save pin<') === -1);
assert.ok(clientSheet.indexOf('id="pin-save"') === -1);
assert.ok(clientSheet.indexOf(P.REQUIRED_FIELDS) > 0);
assert.ok(clientSheet.indexOf('>Remove pin<') > 0);
assert.ok(clientSheet.indexOf('id="pin-remove" hidden') > 0);
assert.ok(clientSheet.indexOf('No pin yet') === -1);
assert.ok(clientSheet.indexOf('id="pin-public"') === -1);
assert.ok(clientSheet.indexOf('@') === -1);
assertBefore(clientSheet, [
  'id="profile-title"',
  'id="profile-name"',
  'id="profile-bio"',
  'id="profile-count"',
  'id="pin-privacy"',
  'id="pin-title"',
  'for="pin-place"',
  'id="pin-place"',
  'id="pin-query"',
  'id="pin-go"',
  'id="pin-map"',
  'id="pin-remove"',
  'id="profile-error"',
  'id="profile-save"'
]);
const enthusiastSheet = P.sheetHtml({
  membership: 'enthusiast',
  display_name: 'Fan',
  pin: { city: '<script>', region: 'Texas' }
});
assert.ok(enthusiastSheet.indexOf(clientBio) > 0);
assert.ok(enthusiastSheet.indexOf('value="&lt;script&gt;, Texas"') > 0);
assert.ok(enthusiastSheet.indexOf('Public location') === -1);
assert.ok(enthusiastSheet.indexOf('<script>') === -1);
assert.ok(enthusiastSheet.indexOf('id="pin-remove" hidden') === -1);
assert.ok(enthusiastSheet.indexOf('id="pin-map-title">Location map</span>') > 0);
assert.ok(enthusiastSheet.indexOf('id="pin-map-body" hidden') > 0);
assert.ok(enthusiastSheet.indexOf('id="pin-required"') === -1);
const intendedClient = P.sheetHtml({ membership: 'none', intended_plan: 'free_client', display_name: 'Pat' });
assert.ok(intendedClient.indexOf('id="pin-place"') > 0);
assert.ok(intendedClient.indexOf(P.CLIENT_PIN_NOTE) > 0);
assert.ok(intendedClient.indexOf('id="pin-privacy"') < intendedClient.indexOf('id="pin-title"'));
assert.ok(intendedClient.indexOf(clientBio) > 0);
const intendedFan = P.sheetHtml({ membership: 'none', intended_plan: 'enthusiast', display_name: 'Pat' });
assert.ok(intendedFan.indexOf('id="pin-place"') > 0);
assert.ok(intendedFan.indexOf(P.CLIENT_PIN_NOTE) > 0);
const trainerKept = P.sheetHtml({
  membership: 'trainer',
  canList: true,
  listed: true,
  service_type: 'in_person',
  display_name: 'Coach Kim'
});
assert.ok(trainerKept.indexOf('placeholder="Specialties, service areas, certifications"') > 0);
assert.ok(trainerKept.indexOf(clientBio) === -1);
assert.ok(trainerKept.indexOf(P.PIN_NOTE) > 0);
assert.ok(trainerKept.indexOf('id="pin-privacy"') < trainerKept.indexOf('id="pin-title"'));
assert.ok(trainerKept.indexOf('id="pin-required" hidden') === -1);
assert.ok(trainerKept.indexOf(P.CLIENT_PIN_NOTE) === -1);
assert.ok(trainerKept.indexOf('data-pin-kind="service"') > 0);
assert.ok(trainerKept.indexOf('>Service location ') > 0);
assert.ok(trainerKept.indexOf('>Required</span>') > 0);
assert.ok(trainerKept.indexOf('aria-label="Service location map"') > 0);
const masterKept = P.sheetHtml({ membership: 'master_trainer', canList: true, display_name: 'Coach Kim' });
assert.ok(masterKept.indexOf('placeholder="Specialties, service areas, certifications"') > 0);
assert.ok(masterKept.indexOf(P.PIN_NOTE) > 0);
assert.ok(masterKept.indexOf(P.CLIENT_PIN_NOTE) === -1);
assert.ok(masterKept.indexOf('id="pin-place"') > 0);
assert.ok(masterKept.indexOf('id="pin-map-title">Service map</span>') > 0);
assert.ok(coachOn.indexOf('id="pin-map-body" hidden') > 0);
assert.ok(coachSheet.indexOf('aria-expanded="false"') > 0);

assert.strictEqual(P.mapFrameOpen({ client: true }), true);
assert.strictEqual(P.mapFrameOpen({ client: true, pin: { city: 'Austin', region: 'Texas' } }), false);
assert.strictEqual(P.mapFrameOpen({ listed: false, service: 'in_person' }), false);
assert.strictEqual(P.mapFrameOpen({ listed: true, service: 'online' }), false);
assert.strictEqual(P.mapFrameOpen({ listed: true, online_only: true }), false);
assert.strictEqual(P.mapFrameOpen({ listed: true, service: 'in_person' }), true);
assert.strictEqual(P.mapFrameOpen({ listed: true, service: 'both' }), true);
assert.strictEqual(P.mapFrameOpen({ listed: true, service: '' }), true);
assert.strictEqual(P.mapFrameOpen({ listed: true, service: 'in_person', pin: { city: 'Austin', state: 'Texas' } }), false);

console.log('profile rules ok');
