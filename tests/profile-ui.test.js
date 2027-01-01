// Account profile window at phone width. No live database.
// node tests/profile-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const ART = '/opt/cursor/artifacts';

(async () => {
  fs.mkdirSync(ART, { recursive: true });
  fs.writeFileSync('/tmp/tiny-avatar.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const b = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', function (e) { errs.push(String(e)); });
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument(function () {
    var profile = {
      id: 'allow-test',
      email: 'kinisiathletics@gmail.com',
      membership: 'enthusiast',
      intended_plan: 'enthusiast',
      profileReady: true,
      display_name: null,
      city: null,
      state: null,
      online_only: false,
      bio: null,
      avatar_path: null,
      avatarUrl: ''
    };
    window.__profile = profile;
    window.__signedOut = false;
    window.__photo = null;
    var session = { user: { id: '11111111-1111-4111-8111-111111111111', email: 'kinisiathletics@gmail.com' } };
    var current;
    function patch(api) {
      if (api) api.TURNSTILE_SITE_KEY = '';
      if (!api || api.__profileStub) return api;
      api.__profileStub = true;
      api.session = function () {
        try { if (sessionStorage.getItem('wb.testSignedOut') === '1') return Promise.resolve(null); } catch (e) {}
        return Promise.resolve(session);
      };
      api.freshSession = function () { return api.session(); };
      api.profile = function () { return Promise.resolve(window.__profile); };
      api.roster = function () { return Promise.resolve({ role: null, clients: [] }); };
      api.myConnection = function () { return Promise.resolve(null); };
      api.workoutCopies = function () { return Promise.resolve([]); };
      api.shareSetting = function () { return Promise.resolve({ on: false, enthusiast: true }); };
      api.accountPull = function () { return Promise.resolve([]); };
      api.accountImport = function () { return Promise.resolve({ localId: 'skip', revisedAt: 1 }); };
      api.signOut = function () {
        window.__signedOut = true;
        try { sessionStorage.setItem('wb.testSignedOut', '1'); } catch (e) {}
        session = null;
        return Promise.resolve();
      };
      api.saveProfile = function (fields) {
        window.__profile.display_name = fields.display_name;
        // City and state are no longer typed on the profile. Leave older values.
        if (fields.city) window.__profile.city = fields.city;
        if (fields.state) window.__profile.state = fields.state;
        window.__profile.online_only = fields.online_only;
        window.__profile.bio = fields.bio;
        if (Object.prototype.hasOwnProperty.call(fields, 'listed')) window.__profile.listed = fields.listed;
        if (Object.prototype.hasOwnProperty.call(fields, 'service_type')) window.__profile.service_type = fields.service_type;
        if (fields.avatar_path) {
          window.__profile.avatar_path = fields.avatar_path;
          window.__profile.avatarUrl = 'https://example.test/avatar.jpg';
        }
        window.__saved = Object.assign({}, window.__profile);
        return Promise.resolve(Object.assign({}, window.__profile));
      };
      api.uploadAvatar = function (blob) {
        window.__photo = { type: blob.type, size: blob.size };
        return Promise.resolve('allow-test/avatar.jpg');
      };
      api.avatarUrl = function (path) { return Promise.resolve(path ? 'https://example.test/avatar.jpg' : ''); };
      api.myClientLocation = function () { return Promise.resolve(window.__clientPin || null); };
      api.saveClientLocation = function (pin) {
        window.__clientPin = Object.assign({ id: 'client-pin' }, pin);
        return Promise.resolve(window.__clientPin);
      };
      api.removeClientLocation = function () {
        window.__clientPin = null;
        return Promise.resolve({ removed: true });
      };
      return api;
    }
    Object.defineProperty(window, 'WBAuth', {
      configurable: true, enumerable: true,
      get: function () { return current; },
      set: function (v) { current = patch(v); }
    });
  });

  await p.goto(URL + '#/signin', { waitUntil: 'networkidle0' });
  await p.waitForSelector('#acct-email');
  const signIn = await p.evaluate(function () {
    return {
      title: document.querySelector('h2') && document.querySelector('h2').textContent,
      code: !!document.getElementById('invite-code'),
      prompt: !!document.getElementById('profile-prompt'),
      name: !!document.getElementById('profile-name')
    };
  });
  assert.strictEqual(signIn.title, 'Sign in');
  assert.strictEqual(signIn.code, false);
  assert.strictEqual(signIn.prompt, false);
  assert.strictEqual(signIn.name, false);

  await p.evaluate(function () { location.hash = '#/workouts'; });
  await p.waitForFunction(function () {
    var sheet = document.getElementById('profile-sheet');
    return location.hash === '#/account'
      && sheet
      && sheet.getAttribute('data-required') === '1'
      && document.getElementById('title').textContent === 'Profile'
      && !document.getElementById('profile-prompt')
      && !document.getElementById('account-name-note')
      && !document.getElementById('profile-cancel')
      && document.getElementById('back').hidden
      && document.getElementById('pin-place');
  });
  const gate = await p.evaluate(function () {
    var link = document.getElementById('account-signout');
    var title = document.getElementById('title').getBoundingClientRect();
    var sign = link.getBoundingClientRect();
    var mark = document.querySelector('label[for="profile-name"] .req-mark');
    var nav = document.getElementById('nav-links');
    var me = document.getElementById('account-me');
    var feedback = document.getElementById('feedback-open');
    return {
      title: document.getElementById('title').textContent,
      signText: link.textContent,
      signHidden: link.hidden,
      sameLine: Math.abs((title.top + title.height / 2) - (sign.top + sign.height / 2)) < 14,
      signRight: sign.left > title.left,
      backHidden: document.getElementById('back').hidden,
      titleRole: document.getElementById('title').getAttribute('role'),
      mark: mark.textContent,
      markSize: getComputedStyle(mark).fontSize,
      navHidden: nav.hidden,
      navDisabled: nav.getAttribute('aria-disabled'),
      navPointer: getComputedStyle(nav).pointerEvents,
      meDisabled: me.getAttribute('aria-disabled'),
      mePointer: getComputedStyle(me).pointerEvents,
      feedbackHidden: feedback.hidden,
      feedbackAbove: Number(getComputedStyle(feedback).zIndex) > Number(getComputedStyle(document.getElementById('profile-sheet')).zIndex),
      nameEmpty: document.getElementById('profile-name').classList.contains('is-empty'),
      prompt: !!document.getElementById('profile-prompt'),
      note: !!document.getElementById('account-name-note'),
      warning: document.body.innerText.indexOf('To protect your email account from spammers')
    };
  });
  assert.strictEqual(gate.title, 'Profile');
  assert.strictEqual(gate.signText, 'Sign out');
  assert.strictEqual(gate.signHidden, false);
  assert.strictEqual(gate.sameLine, true);
  assert.strictEqual(gate.signRight, true);
  assert.strictEqual(gate.backHidden, true);
  assert.strictEqual(gate.titleRole, null);
  await p.click('#title');
  assert.ok(await p.$('#profile-sheet[data-required="1"]'));
  assert.strictEqual(await p.evaluate(function () { return location.hash; }), '#/account');
  assert.strictEqual(gate.mark, 'Required');
  assert.strictEqual(gate.markSize, '11px');
  assert.strictEqual(gate.navHidden, false);
  assert.strictEqual(gate.navDisabled, 'true');
  assert.strictEqual(gate.navPointer, 'none');
  assert.strictEqual(gate.meDisabled, 'true');
  assert.strictEqual(gate.mePointer, 'none');
  assert.strictEqual(gate.feedbackHidden, false);
  assert.strictEqual(gate.feedbackAbove, true);
  assert.strictEqual(gate.nameEmpty, true);
  assert.strictEqual(gate.prompt, false);
  assert.strictEqual(gate.note, false);
  assert.strictEqual(gate.warning, -1);
  const signHit = await p.evaluate(function () {
    var link = document.getElementById('account-signout');
    var box = link.getBoundingClientRect();
    var x = Math.round(box.left + box.width / 2);
    var y = Math.round(box.top + box.height / 2);
    var el = document.elementFromPoint(x, y);
    return { id: el && el.id };
  });
  assert.strictEqual(signHit.id, 'account-signout');
  await p.screenshot({ path: ART + '/account-unlinked-name.png' });
  await p.evaluate(function () { location.hash = '#/messages'; });
  await p.waitForFunction(function () {
    var sheet = document.getElementById('profile-sheet');
    return location.hash === '#/account' && sheet && sheet.getAttribute('data-required') === '1';
  });
  await p.keyboard.press('Escape');
  assert.ok(await p.$('#profile-sheet[data-required="1"]'));
  await p.waitForSelector('#pin-title');
  const clientPlace = await p.evaluate(function () {
    var bio = document.getElementById('profile-bio');
    var pin = document.getElementById('profile-pin');
    var place = document.getElementById('pin-place');
    var sheet = document.getElementById('profile-sheet');
    return {
      placeholder: bio.placeholder,
      max: bio.maxLength,
      count: document.getElementById('profile-count').textContent,
      title: document.getElementById('pin-title').textContent,
      place: place.value,
      placeHolder: place.placeholder,
      readOnly: place.readOnly,
      tab: place.tabIndex,
      kind: pin.getAttribute('data-pin-kind'),
      hidden: pin.hidden,
      service: !!document.getElementById('profile-service'),
      listing: !!document.getElementById('profile-listing'),
      hint: !!document.getElementById('pin-near-hint'),
      pinSave: !!document.getElementById('pin-save'),
      note: document.getElementById('pin-privacy').textContent,
      noteBeforeTitle: !!(document.getElementById('pin-privacy').compareDocumentPosition(document.getElementById('pin-title')) & Node.DOCUMENT_POSITION_FOLLOWING),
      publicLine: !!document.getElementById('pin-public'),
      save: document.getElementById('profile-save').textContent,
      remove: document.getElementById('pin-remove').textContent,
      html: sheet.innerHTML
    };
  });
  assert.strictEqual(clientPlace.placeholder, 'Tell people a little about yourself: your goals, what you enjoy, or what you\'re training for.');
  assert.strictEqual(clientPlace.max, 150);
  assert.strictEqual(clientPlace.count, '0/150');
  assert.strictEqual(clientPlace.title, 'Location');
  assert.strictEqual(clientPlace.place, '');
  assert.strictEqual(clientPlace.placeHolder, 'Pick a pin on the map');
  assert.strictEqual(clientPlace.readOnly, true);
  assert.strictEqual(clientPlace.tab, -1);
  assert.strictEqual(clientPlace.kind, 'client');
  assert.strictEqual(clientPlace.hidden, false);
  assert.strictEqual(clientPlace.service, false);
  assert.strictEqual(clientPlace.listing, false);
  assert.strictEqual(clientPlace.hint, false);
  assert.strictEqual(clientPlace.pinSave, false);
  assert.strictEqual(clientPlace.note, 'Your exact pin is private. It is only used to find trainers near you in the Trainer Hub search.');
  assert.strictEqual(clientPlace.noteBeforeTitle, true);
  assert.strictEqual(clientPlace.publicLine, false);
  assert.strictEqual(clientPlace.save, 'Save');
  assert.strictEqual(clientPlace.remove, 'Remove pin');
  assert.ok(clientPlace.html.indexOf('Public location') === -1);
  assert.ok(clientPlace.html.indexOf('Service location') === -1);
  assert.ok(clientPlace.html.indexOf('Show me in trainer search') === -1);
  assert.ok(clientPlace.html.indexOf('@') === -1);
  assert.strictEqual(await p.$eval('#profile-sheet', function (el) { return el.getAttribute('data-required'); }), '1');
  assert.strictEqual(await p.$('#profile-cancel'), null);
  await p.click('#profile-save');
  await p.waitForSelector('#profile-error');
  const blocked = await p.evaluate(function () {
    var errEl = document.getElementById('profile-error');
    if (errEl && errEl.scrollIntoView) errEl.scrollIntoView({ block: 'nearest' });
    var err = errEl.getBoundingClientRect();
    return {
      text: document.getElementById('profile-error').textContent,
      name: document.getElementById('profile-name').classList.contains('is-empty'),
      city: !!document.getElementById('profile-city'),
      shown: !document.getElementById('profile-error').hidden,
      errorTop: err.top,
      viewH: window.innerHeight
    };
  });
  assert.strictEqual(blocked.text, 'Please fill in all required fields.');
  assert.strictEqual(blocked.name, true);
  assert.strictEqual(blocked.city, false);
  assert.strictEqual(blocked.shown, true);
  assert.ok(blocked.errorTop < blocked.viewH, 'validation note is off screen');
  await p.screenshot({ path: ART + '/profile-required.png' });

  await p.type('#profile-name', 'J');
  await p.click('#profile-save');
  await p.waitForFunction(function () { return !document.getElementById('profile-sheet') && document.getElementById('title').textContent === 'Account' && document.getElementById('account-label').textContent === 'J'; });
  await p.evaluate(function () { location.hash = '#/workouts?named=1'; });
  await p.waitForFunction(function () { return document.getElementById('title').textContent === 'Workouts' && !document.getElementById('profile-sheet'); });
  const savedNick = await p.evaluate(function () { return window.__saved.display_name; });
  assert.strictEqual(savedNick, 'J');

  await p.evaluate(function () { location.hash = '#/account'; });
  await p.waitForSelector('#account-label');
  await p.waitForSelector('#profile-edit');
  const account = await p.evaluate(function () {
    var card = document.getElementById('account-card');
    var link = document.getElementById('account-signout');
    var edit = document.getElementById('profile-edit');
    var plan = card.querySelector('.profile-tier');
    var face = document.getElementById('profile-open');
    var style = getComputedStyle(link);
    var editStyle = getComputedStyle(edit);
    var title = document.getElementById('title').getBoundingClientRect();
    var sign = link.getBoundingClientRect();
    var planBox = plan.getBoundingClientRect();
    var editBox = edit.getBoundingClientRect();
    var faceBox = face.getBoundingClientRect();
    return {
      label: document.getElementById('account-label').textContent,
      cardText: card.innerText,
      signOutButtons: card.querySelectorAll('button').length,
      buttonIds: Array.prototype.map.call(card.querySelectorAll('button'), function (b) { return b.id; }),
      old: !!document.querySelector('[data-auth=out]'),
      signHidden: link.hidden,
      signTag: link.tagName,
      editTag: edit.tagName,
      editType: edit.getAttribute('type'),
      editText: edit.textContent,
      planText: plan.textContent,
      planShown: plan.innerText,
      editColor: editStyle.color,
      editDecoration: editStyle.textDecorationLine,
      editBg: editStyle.backgroundColor,
      editSameLine: Math.abs((faceBox.top + faceBox.height / 2) - (editBox.top + editBox.height / 2)) < 8,
      editAfterPlan: editBox.left > planBox.left
    };
  });
  assert.strictEqual(account.label, 'J');
  assert.ok(account.cardText.indexOf('kinisiathletics@gmail.com') === -1);
  assert.ok(account.cardText.indexOf('Sign out') === -1);
  assert.strictEqual(account.signOutButtons, 2);
  assert.deepStrictEqual(account.buttonIds, ['profile-open', 'profile-edit']);
  assert.strictEqual(account.old, false);
  assert.strictEqual(account.signHidden, true);
  assert.strictEqual(account.signTag, 'A');
  assert.strictEqual(account.editTag, 'BUTTON');
  assert.strictEqual(account.editType, 'button');
  assert.strictEqual(account.editText, 'Edit profile');
  assert.strictEqual(account.planText, 'Enthusiast');
  assert.strictEqual(account.planShown, 'ENTHUSIAST');
  assert.strictEqual(account.editColor, 'rgb(17, 24, 39)');
  assert.strictEqual(account.editDecoration, 'none');
  assert.ok(account.editBg === 'rgba(0, 0, 0, 0)' || account.editBg === 'transparent');
  assert.strictEqual(account.editSameLine, true);
  assert.strictEqual(account.editAfterPlan, true);
  assert.ok(account.cardText.indexOf('·') === -1);
  await p.screenshot({ path: ART + '/account-after.png' });
  await p.screenshot({ path: ART + '/account-edit-profile.png' });

  await p.click('#profile-edit');
  await p.waitForSelector('#profile-name');
  const fromEdit = await p.evaluate(function () {
    var title = document.getElementById('title');
    return {
      name: document.getElementById('profile-name').value,
      save: !!document.getElementById('profile-save'),
      cancel: !!document.getElementById('profile-cancel'),
      required: document.getElementById('profile-sheet').getAttribute('data-required'),
      backHidden: document.getElementById('back').hidden,
      title: title.textContent,
      role: title.getAttribute('role'),
      tab: title.getAttribute('tabindex'),
      signHidden: document.getElementById('account-signout').hidden
    };
  });
  assert.strictEqual(fromEdit.name, 'J');
  assert.strictEqual(fromEdit.save, true);
  assert.strictEqual(fromEdit.cancel, false);
  assert.notStrictEqual(fromEdit.required, '1');
  assert.strictEqual(fromEdit.backHidden, false);
  assert.strictEqual(fromEdit.title, 'Profile');
  assert.strictEqual(fromEdit.role, 'button');
  assert.strictEqual(fromEdit.tab, '0');
  assert.strictEqual(fromEdit.signHidden, false);
  await p.evaluate(function () { document.getElementById('profile-sheet').classList.add('is-saving'); });
  await p.click('#back');
  assert.ok(await p.$('#profile-sheet.is-saving'));
  await p.click('#title');
  assert.ok(await p.$('#profile-sheet.is-saving'));
  await p.evaluate(function () { document.getElementById('profile-sheet').classList.remove('is-saving'); });
  await p.click('#title');
  await p.waitForFunction(function () {
    return !document.getElementById('profile-sheet')
      && document.getElementById('title').textContent === 'Account'
      && document.getElementById('back').hidden
      && !document.getElementById('title').getAttribute('role');
  });

  await p.focus('#profile-edit');
  await p.keyboard.press('Enter');
  await p.waitForSelector('#profile-sheet');
  assert.strictEqual(await p.$eval('#profile-name', function (el) { return el.value; }), 'J');
  await p.keyboard.press('Escape');
  await p.waitForFunction(function () { return !document.getElementById('profile-sheet'); });

  await p.click('#profile-open');
  await p.waitForSelector('#profile-bio');
  await p.type('#profile-bio', 'Kettlebells and city parks');
  const counter = await p.$eval('#profile-count', function (el) { return el.textContent; });
  assert.strictEqual(counter, '26/150');
  assert.strictEqual(await p.$('#profile-prompt'), null);
  await p.screenshot({ path: ART + '/profile-open.png' });
  await p.click('#back');
  await p.waitForFunction(function () {
    return !document.getElementById('profile-sheet')
      && document.getElementById('title').textContent === 'Account'
      && document.getElementById('back').hidden;
  });

  await p.evaluate(function () {
    window.__profile.membership = 'trainer';
    window.__profile.intended_plan = 'trainer';
    window.__profile.display_name = 'Coach';
  });
  await p.click('#profile-open');
  await p.waitForSelector('#profile-name');
  await p.click('#profile-name');
  await p.evaluate(function () { document.getElementById('profile-name').select(); });
  await p.keyboard.press('Backspace');
  await p.click('#profile-save');
  await p.waitForSelector('#profile-error');
  const trainerBlock = await p.evaluate(function () {
    return {
      text: document.getElementById('profile-error').textContent,
      name: document.getElementById('profile-name').classList.contains('is-empty'),
      city: !!document.getElementById('profile-city'),
      state: !!document.getElementById('profile-state'),
      online: !!document.getElementById('profile-online'),
      serviceHidden: document.getElementById('profile-service-block').hidden,
      placeHidden: document.getElementById('profile-pin').hidden,
      placeholder: document.getElementById('profile-bio').placeholder,
      kind: document.getElementById('profile-pin').getAttribute('data-pin-kind'),
      clientNote: document.getElementById('profile-sheet').innerHTML.indexOf('find trainers near you')
    };
  });
  assert.strictEqual(trainerBlock.text, 'Please fill in all required fields.');
  assert.strictEqual(trainerBlock.placeholder, 'Specialties, service areas, certifications');
  assert.strictEqual(trainerBlock.kind, 'service');
  assert.strictEqual(trainerBlock.clientNote, -1);
  assert.strictEqual(trainerBlock.name, true);
  assert.strictEqual(trainerBlock.city, false);
  assert.strictEqual(trainerBlock.state, false);
  assert.strictEqual(trainerBlock.online, false);
  assert.strictEqual(trainerBlock.serviceHidden, true);
  assert.strictEqual(trainerBlock.placeHidden, true);
  await p.screenshot({ path: ART + '/profile-validation.png' });

  await p.type('#profile-name', 'Ace');
  await p.click('#profile-save');
  await p.waitForFunction(function () { return !document.getElementById('profile-sheet') && document.getElementById('account-label').textContent === 'Ace'; });
  const named = await p.evaluate(function () { return window.__saved; });
  assert.strictEqual(named.display_name, 'Ace');
  assert.strictEqual(named.online_only, false);
  assert.strictEqual(named.city, null);

  await p.click('#profile-open');
  await p.waitForSelector('#profile-listed');
  await p.click('#profile-listed');
  await p.select('#profile-service', 'online');
  await p.click('#profile-save');
  await p.waitForFunction(function () { return !document.getElementById('profile-sheet') && document.getElementById('account-label').textContent === 'Ace'; });
  const onlineSaved = await p.evaluate(function () { return window.__saved; });
  assert.strictEqual(onlineSaved.display_name, 'Ace');
  assert.strictEqual(onlineSaved.online_only, true);
  assert.strictEqual(onlineSaved.service_type, 'online');
  assert.strictEqual(onlineSaved.city, null);

  const resized = await p.evaluate(async function () {
    var canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 400;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(0, 0, 800, 400);
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
    var file = new File([blob], 'wide.png', { type: 'image/png' });
    var out = await WBProfile.preparePhoto(file);
    var bmp = await createImageBitmap(out);
    return { type: out.type, w: bmp.width, h: bmp.height, size: out.size, source: blob.size };
  });
  assert.strictEqual(resized.type, 'image/jpeg');
  assert.strictEqual(resized.w, 256);
  assert.strictEqual(resized.h, 128);
  assert.ok(resized.size < resized.source);

  await p.click('#profile-open');
  await p.waitForSelector('#profile-file');
  const input = await p.$('#profile-file');
  await input.uploadFile('/tmp/tiny-avatar.png');
  await p.waitForSelector('#profile-photo img');
  await p.click('#profile-save');
  await p.waitForFunction(function () {
    var img = document.querySelector('#profile-open img');
    return img && img.getAttribute('src') === 'https://example.test/avatar.jpg';
  });
  const photo = await p.evaluate(function () { return window.__photo; });
  assert.strictEqual(photo.type, 'image/jpeg');
  assert.ok(photo.size < 200000);

  await p.evaluate(function () {
    window.__profile.membership = 'trainer';
    window.__profile.intended_plan = 'trainer';
    window.__profile.display_name = '';
    window.__profile.profileReady = true;
    location.hash = '#/?trainer-name';
  });
  await p.waitForSelector('#profile-sheet[data-required="1"] label[for="profile-name"] .req-mark');
  assert.strictEqual(await p.$('#profile-prompt'), null);
  assert.strictEqual(await p.$('#account-name-note'), null);
  assert.strictEqual(await p.$eval('label[for="profile-name"] .req-mark', function (el) { return el.textContent; }), 'Required');
  await p.click('#profile-sheet');
  assert.ok(await p.$('#profile-sheet[data-required="1"]'));
  await p.keyboard.press('Escape');
  assert.ok(await p.$('#profile-sheet[data-required="1"]'));

  await p.click('#account-signout');
  await p.waitForFunction(function () {
    var landing = document.getElementById('landing');
    return (sessionStorage.getItem('wb.testSignedOut') === '1') && location.hash === '#/signin' && document.querySelector('h2') && document.querySelector('h2').textContent === 'Sign in';
  });
  assert.deepStrictEqual(errs, []);
  await b.close();
  console.log('profile ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
