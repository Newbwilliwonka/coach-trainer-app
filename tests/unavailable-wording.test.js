// Approved unavailable wording and the checks that still treat it as unavailable.
// No network. node tests/unavailable-wording.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Sends = require('../sends.js');
const Sharing = require('../sharing.js');
const Library = require('../library.js');

const root = path.join(__dirname, '..');
function src(name) { return fs.readFileSync(path.join(root, name), 'utf8'); }

const approved = {
  'Find a trainer': "Find a trainer isn't available right now. Try again later.",
  'Verification': "Verification isn't available right now. Try again later.",
  'Trainer Hub': "Trainer Hub isn't available right now. Try again later.",
  'Group circuits': "Group circuits aren't available right now. Try again later.",
  'Service location': "Service location isn't available right now. Try again later.",
  'Messages': "Messages aren't available right now. Try again later.",
  'Location': "Location isn't available right now. Try again later.",
  'Feedback': "Feedback isn't available right now. Try again later.",
  'Sharing workouts': "Sharing workouts isn't available right now. Try again later.",
  'Sending workouts': "Sending workouts isn't available right now. Try again later.",
  'Requests': "Requests aren't available right now. Try again later.",
  'Profile details': "Profile details aren't available right now. Try again later.",
  'Invites': "Invites aren't available right now. Try again later.",
  'Client info': "Client info isn't available right now. Try again later.",
  'Photos': "Photos aren't available right now. Try again later.",
  'Near me': "Near me isn't available right now. Try again later.",
  'Custom exercise images': "Custom exercise images aren't available right now. Try again later.",
  'Membership details': "Membership details aren't available right now. Try again later.",
  'Beta pricing': "Beta pricing isn't available right now. Try again later."
};

const spots = [
  ['auth.js', "Custom exercise images aren't available right now. Try again later."],
  ['auth.js', "Client info isn't available right now. Try again later."],
  ['auth.js', "Group circuits aren't available right now. Try again later."],
  ['auth.js', "Sending workouts isn't available right now. Try again later."],
  ['auth.js', "Location isn't available right now. Try again later."],
  ['auth.js', "Service location isn't available right now. Try again later."],
  ['auth.js', "Find a trainer isn't available right now. Try again later."],
  ['auth.js', "Feedback isn't available right now. Try again later."],
  ['auth.js', "Messages aren't available right now. Try again later."],
  ['auth.js', "Trainer Hub isn't available right now. Try again later."],
  ['auth.js', "Verification isn't available right now. Try again later."],
  ['auth.js', "Sharing workouts isn't available right now. Try again later."],
  ['hub.js', "Trainer Hub isn't available right now. Try again later."],
  ['hub.js', "Find a trainer isn't available right now. Try again later."],
  ['hub.js', "Near me isn't available right now. Try again later."],
  ['hub.js', "Requests aren't available right now. Try again later."],
  ['places.js', "Location isn't available right now. Try again later."],
  ['places.js', "Service location isn't available right now. Try again later."],
  ['feedback.js', "Feedback isn't available right now. Try again later."],
  ['feedback.js', "Messages aren't available right now. Try again later."],
  ['circuits.js', "Group circuits aren't available right now. Try again later."],
  ['session.js', "Group circuits aren't available right now. Try again later."],
  ['sharing.js', "Sharing workouts isn't available right now. Try again later."],
  ['sends.js', "Sending workouts isn't available right now. Try again later."],
  ['invites.js', "Invites aren't available right now. Try again later."],
  ['messages.js', "Messages aren't available right now. Try again later."],
  ['profile.js', "Profile details aren't available right now. Try again later."],
  ['app.js', "Verification isn't available right now. Try again later."],
  ['app.js', "Profile details aren't available right now. Try again later."],
  ['app.js', "Photos aren't available right now. Try again later."],
  ['app.js', "Membership details aren't available right now. Try again later."],
  ['app.js', "Invites aren't available right now. Try again later."],
  ['app.js', "Beta pricing isn't available right now. Try again later."],
  ['app.js', "Trainer Hub isn't available right now. Try again later."]
];

function sourceForm(line) {
  return line.replace(/'/g, "\\'");
}
spots.forEach(function (row) {
  assert.ok(src(row[0]).indexOf(sourceForm(row[1])) !== -1, row[0] + ' missing ' + row[1]);
});

Object.keys(approved).forEach(function (feature) {
  var line = approved[feature];
  assert.ok(line.indexOf("'") !== -1, feature + ' uses a straight apostrophe');
  assert.ok(!/[’‘]/.test(line), feature + ' has no curly apostrophe');
});

const appFiles = ['auth.js', 'hub.js', 'places.js', 'feedback.js', 'circuits.js', 'session.js', 'sharing.js', 'sends.js', 'invites.js', 'messages.js', 'profile.js', 'app.js'];
appFiles.forEach(function (name) {
  assert.ok(src(name).indexOf('SQL editor') === -1, name + ' still has a SQL editor sentence');
});

assert.strictEqual(src('auth.js').split(sourceForm("Client info isn't available right now. Try again later.")).length - 1, 2);
assert.strictEqual(src('hub.js').split(sourceForm("Find a trainer isn't available right now. Try again later.")).length - 1, 4);
assert.strictEqual(src('hub.js').split(sourceForm("Requests aren't available right now. Try again later.")).length - 1, 2);
assert.strictEqual(src('places.js').split(sourceForm("Location isn't available right now. Try again later.")).length - 1, 2);
assert.strictEqual(src('places.js').split(sourceForm("Service location isn't available right now. Try again later.")).length - 1, 2);
assert.strictEqual(src('feedback.js').split(sourceForm("Feedback isn't available right now. Try again later.")).length - 1, 2);
assert.strictEqual(src('circuits.js').split(sourceForm("Group circuits aren't available right now. Try again later.")).length - 1, 3);
assert.strictEqual(src('app.js').split(sourceForm("Verification isn't available right now. Try again later.")).length - 1, 3);
assert.strictEqual(src('app.js').split(sourceForm("Trainer Hub isn't available right now. Try again later.")).length - 1, 2);

const newHub = "Trainer Hub isn't available right now. Try again later.";
const newFind = "Find a trainer isn't available right now. Try again later.";
const newMessages = "Messages aren't available right now. Try again later.";
const newSend = "Sending workouts isn't available right now. Try again later.";
const newShare = "Sharing workouts isn't available right now. Try again later.";
const newFeedback = "Feedback isn't available right now. Try again later.";
const newVerify = "Verification isn't available right now. Try again later.";
const newLocation = "Location isn't available right now. Try again later.";
const newBeta = "Beta pricing isn't available right now. Try again later.";

assert.ok(src('hub.js').indexOf("/not available yet|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('places.js').indexOf("/not available yet|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('feedback.js').indexOf("/not ready yet|not available yet|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('app.js').indexOf("/not available yet|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('sends.js').indexOf("/not available yet|not ready|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('messages.js').indexOf("/not available yet|not ready|(?:isn't|aren't) available right now/i") !== -1);
assert.ok(src('sharing.js').indexOf("(?:isn't|aren't) available right now") !== -1);
assert.ok(src('app.js').indexOf("/not available|(?:isn't|aren't) available right now|schema cache|could not find|PGRST/i") !== -1);

assert.strictEqual(Sends.isUnavailable(new Error('Sending workouts is not available yet.')), true);
assert.strictEqual(Sends.isUnavailable(new Error(newSend)), true);
assert.strictEqual(Sends.isUnavailable(new Error('Failed to fetch')), false);

assert.strictEqual(Sharing.isUnavailable(new Error('Sharing workouts is not available yet.')), true);
assert.strictEqual(Sharing.isUnavailable(new Error(newShare)), true);
assert.strictEqual(Sharing.isUnavailable(new Error('Could not find the function public.share_setting')), true);
assert.strictEqual(Sharing.isUnavailable(new Error('Failed to fetch')), false);

assert.strictEqual(Sharing.UNAVAILABLE, newShare);

const hubCheck = /not available yet|(?:isn't|aren't) available right now/i;
assert.strictEqual(hubCheck.test('Trainer Hub is not available yet. Apply the hub SQL in the Supabase SQL editor.'), true);
assert.strictEqual(hubCheck.test(newHub), true);
assert.strictEqual(hubCheck.test(newFind), true);
assert.strictEqual(hubCheck.test('Could not load Trainer Hub.'), false);

const placeCheck = /not available yet|(?:isn't|aren't) available right now/i;
assert.strictEqual(placeCheck.test('Location is not available yet. Apply the client pin SQL in the Supabase SQL editor.'), true);
assert.strictEqual(placeCheck.test(newLocation), true);
assert.strictEqual(placeCheck.test('Could not load that pin.'), false);

const feedbackCheck = /not ready yet|not available yet|(?:isn't|aren't) available right now/i;
assert.strictEqual(feedbackCheck.test('Feedback is not ready yet. Apply the feedback SQL in the Supabase SQL editor.'), true);
assert.strictEqual(feedbackCheck.test(newFeedback), true);
assert.strictEqual(feedbackCheck.test('Could not load feedback.'), false);

const verifyCheck = /not available yet|(?:isn't|aren't) available right now/i;
assert.strictEqual(verifyCheck.test('Verification is not available yet. Apply the verification SQL in the Supabase SQL editor.'), true);
assert.strictEqual(verifyCheck.test(newVerify), true);

const messageCheck = /not available yet|not ready|(?:isn't|aren't) available right now/i;
assert.strictEqual(messageCheck.test('Messages are not available yet. Apply the messages SQL in the Supabase SQL editor.'), true);
assert.strictEqual(messageCheck.test(newMessages), true);
assert.strictEqual(messageCheck.test('Could not use messages'), false);

const betaCheck = /not available|(?:isn't|aren't) available right now|schema cache|could not find|PGRST/i;
assert.strictEqual(betaCheck.test('Beta pricing is not available yet.'), true);
assert.strictEqual(betaCheck.test(newBeta), true);
assert.strictEqual(betaCheck.test('Could not load Beta pricing.'), false);

assert.ok(src('download-data.js').indexOf("(?:isn't|aren't) available right now") !== -1);
assert.ok(src('library.js').indexOf("(?:isn't|aren't) available right now") !== -1);
assert.ok(src('app.js').indexOf("account workout SQL|not available yet|(?:isn't|aren't) available right now") !== -1);
assert.strictEqual(Library.syncFailure(new Error(newSend)), 'missing');
assert.strictEqual(Library.syncFailure(new Error('Sending workouts is not available yet.')), 'missing');
assert.strictEqual(Library.syncFailure(new Error('Failed to fetch')), 'offline');

console.log('unavailable wording ok');
