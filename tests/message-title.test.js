// A slow avatar lookup must not paint the previous person into the
// header after the reader opened another thread. No network.
const assert = require('assert');

global.WBMembership = require('../membership.js');
global.WBProfile = require('../profile.js');

const known = {};
const urls = {};
let releaseAlice = null;

function person(id, name, path) {
  return {
    person: { id: id, name: name, display_name: name, plan: 'Trainer', avatarPath: path },
    messages: []
  };
}

global.WBAuth = {
  avatarUrl: function (path) {
    if (path === 'alice/avatar.jpg' && !known[path]) {
      return new Promise(function (resolve) {
        releaseAlice = function () {
          known[path] = true;
          urls[path] = 'https://cdn.example/alice.jpg';
          resolve(urls[path]);
        };
      });
    }
    known[path] = true;
    urls[path] = path ? ('https://cdn.example/' + path) : '';
    return Promise.resolve(urls[path] || '');
  },
  avatarUrlSync: function (path) { return urls[path] || ''; },
  avatarKnown: function (path) { return !!known[path]; },
  messages: function (id) {
    if (id === 'alice') return Promise.resolve(person('alice', 'Alice Coach', 'alice/avatar.jpg'));
    return Promise.resolve(person('bob', 'Bob Trainer', 'bob/avatar.jpg'));
  },
  markRead: function () { return Promise.resolve({ ok: true }); }
};

const app = { innerHTML: '', onclick: null };
const title = {
  innerHTML: '',
  textContent: '',
  classList: {
    toggle: function () {},
    remove: function () {}
  }
};
const box = { value: '', oninput: null, onkeydown: null };
const thread = {
  attrs: {},
  innerHTML: '',
  lastElementChild: null,
  setAttribute: function (key, value) { this.attrs[key] = value; },
  getAttribute: function (key) { return this.attrs[key]; }
};

global.location = { hash: '#/messages/alice' };
global.document = {
  hidden: false,
  getElementById: function (id) {
    if (id === 'msg-text' && app.innerHTML.indexOf('id="msg-text"') !== -1) return box;
    if (id === 'thread' && app.innerHTML.indexOf('id="thread"') !== -1) return thread;
    return null;
  },
  addEventListener: function () {},
  removeEventListener: function () {}
};

const M = require('../messages.js');

function tick() {
  return new Promise(function (resolve) { setTimeout(resolve, 30); });
}

(async function () {
  const ctx = {
    app: app,
    titleEl: title,
    backBtn: { hidden: true },
    toast: function () {},
    onBadges: function () {}
  };
  M.mount(ctx);
  await tick();
  assert.strictEqual(title.textContent, 'Alice Coach');
  assert.ok(title.innerHTML.indexOf('alice.jpg') === -1, 'the photo is not in the header yet');

  global.location.hash = '#/messages/bob';
  M.mount(ctx);
  await tick();
  await tick();
  assert.ok(title.innerHTML.indexOf('https://cdn.example/bob/avatar.jpg') !== -1, 'the open thread paints its own photo');
  assert.ok(releaseAlice, 'the previous lookup is still open');
  releaseAlice();
  await tick();
  assert.ok(title.innerHTML.indexOf('https://cdn.example/bob/avatar.jpg') !== -1);
  assert.ok(title.innerHTML.indexOf('alice.jpg') === -1, 'the previous person is not painted into the header');
  assert.ok(title.innerHTML.indexOf('Alice Coach') === -1);

  M.stop();
  console.log('message-title ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
