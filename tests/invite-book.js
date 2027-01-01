// In-memory invite book for Node and browser tests. Not loaded by the app.
(function (root) {
  'use strict';

  function invites() {
    if (root && root.WBInvites) return root.WBInvites;
    if (typeof require === 'function') return require('../invites.js');
    throw new Error('WBInvites is missing');
  }

  function createBook(seed) {
    var Inv = invites();
    seed = seed || {};
    var state = {
      users: seed.users || {},
      me: seed.me || null,
      signedIn: !!seed.signedIn,
      invites: seed.invites ? seed.invites.slice() : [],
      links: seed.links ? seed.links.slice() : [],
      now: seed.now || null
    };
    function clock() { return state.now == null ? Date.now() : (typeof state.now === 'function' ? state.now() : state.now); }
    function me() { return state.users[state.me] || null; }
    function reject(message) { return Promise.reject(new Error(message)); }
    function ownedInvites() {
      var id = state.me;
      return state.invites.filter(function (inv) { return inv.trainer_id === id; });
    }
    function ownedLinks() {
      var id = state.me;
      return state.links.filter(function (l) { return l.trainer_id === id; });
    }
    function isOpen(invite, now) { return Inv.inviteState(invite, now) === 'open'; }
    function activeLinks(links) {
      return (links || []).filter(function (l) { return l && !l.ended_at; });
    }
    function uniqueCode() {
      var code, guard = 0;
      do { code = Inv.generateCode(); guard++; } while (state.invites.some(function (inv) { return inv.code === code; }) && guard < 50);
      return code;
    }
    function session() {
      if (!state.signedIn) return Promise.resolve(null);
      var u = me();
      if (!u) return Promise.resolve(null);
      return Promise.resolve({ user: { id: u.id, email: u.email } });
    }
    function profile() {
      if (!state.signedIn) return Promise.resolve(null);
      var u = me();
      if (!u) return Promise.resolve(null);
      return Promise.resolve({ id: u.id, email: u.email, membership: u.membership, intended_plan: u.intended_plan || null });
    }
    function signIn() {
      state.signedIn = true;
      return session();
    }
    function signUp() {
      state.signedIn = true;
      return session().then(function (s) { return { session: s, needsConfirmation: false }; });
    }
    function signOut() { state.signedIn = false; return Promise.resolve(); }
    function saveIntended(planId) {
      var u = me();
      if (!u) return reject('Sign in first.');
      if (planId !== 'enthusiast' && planId !== 'trainer' && planId !== 'master_trainer') return reject('A trainer invite is required for Free Client.');
      u.intended_plan = planId;
      return profile();
    }
    function roster() {
      var u = me();
      var role = Inv.trainerRole(u);
      if (!role) return Promise.resolve({ role: null });
      var now = clock();
      var clients = activeLinks(ownedLinks()).map(function (l) {
        var person = state.users[l.client_id] || {};
        var shown = person.display_name || '';
        if (!shown || shown.indexOf('@') !== -1) shown = '';
        return { id: l.client_id, name: shown, avatarPath: person.avatar_path || '', membership: person.membership || '', plan: l.plan || Inv.clientLabel(person) };
      });
      var openInvites = ownedInvites().filter(function (inv) { return isOpen(inv, now); }).map(function (inv) {
        return { code: inv.code, expiresAt: inv.expires_at };
      });
      var cap = Inv.capFor(u);
      return Promise.resolve({
        role: role,
        cap: cap,
        clientCount: clients.length,
        canCreate: Inv.slotsUsed(ownedInvites(), ownedLinks(), now) < cap,
        clients: clients,
        invites: openInvites
      });
    }
    function createInvite() {
      var u = me();
      var now = clock();
      var decision = Inv.canCreate(u, ownedInvites(), ownedLinks(), now);
      if (!decision.ok) return reject(decision.message);
      var invite = {
        id: 'inv_' + (state.invites.length + 1),
        trainer_id: u.id,
        code: uniqueCode(),
        created_at: now,
        expires_at: now + Inv.TTL_MS,
        used_at: null,
        used_by: null,
        canceled_at: null
      };
      state.invites.push(invite);
      return Promise.resolve({ code: invite.code, expiresAt: invite.expires_at, link: Inv.inviteLink(invite.code) });
    }
    function cancelInvite(code) {
      var norm = Inv.normalizeCode(code);
      var inv = state.invites.filter(function (item) { return item.code === norm && item.trainer_id === state.me; })[0];
      if (!inv || inv.used_at || inv.canceled_at) return reject(Inv.MSG.cancel);
      inv.canceled_at = clock();
      return Promise.resolve({ code: inv.code });
    }
    function myConnection() {
      var link = activeLinks(state.links).filter(function (l) { return l.client_id === state.me; })[0];
      if (!link) return Promise.resolve(null);
      var trainer = state.users[link.trainer_id] || {};
      var shown = trainer.display_name || '';
      if (!shown || shown.indexOf('@') !== -1) shown = '';
      return Promise.resolve({ trainerId: link.trainer_id, trainerName: shown, avatarPath: trainer.avatar_path || '' });
    }
    function redeemInvite(code, share) {
      var norm = Inv.normalizeCode(code);
      var u = me();
      if (!u) return reject('Sign in first.');
      var inv = state.invites.filter(function (item) { return item.code === norm; })[0];
      if (inv && !Inv.codeIsWellFormed(norm)) inv = null;
      var existing = activeLinks(state.links).filter(function (l) { return l.client_id === u.id; })[0] || null;
      var trainer = inv ? state.users[inv.trainer_id] : null;
      var trainerLinks = inv ? state.links.filter(function (l) { return l.trainer_id === inv.trainer_id; }) : [];
      var decision = Inv.redeemDecision(u, inv && Inv.codeIsWellFormed(norm) ? inv : null, trainer, trainerLinks, existing, clock());
      if (!decision.ok) return reject(decision.message);
      u.membership = decision.membership;
      if (decision.enthusiast) u.share_with_trainer = typeof share === 'boolean' ? share : true;
      inv.used_at = clock();
      inv.used_by = u.id;
      state.links.push({
        id: 'link_' + (state.links.length + 1),
        trainer_id: inv.trainer_id,
        client_id: u.id,
        created_at: clock(),
        ended_at: null,
        plan: decision.plan
      });
      return Promise.resolve({ message: decision.message, trainerId: inv.trainer_id, membership: u.membership });
    }
    function endConnection(clientId) {
      var now = clock();
      var link = null;
      if (clientId && clientId !== 'self') {
        link = activeLinks(state.links).filter(function (l) { return l.trainer_id === state.me && l.client_id === clientId; })[0];
      } else {
        link = activeLinks(state.links).filter(function (l) { return l.client_id === state.me; })[0];
      }
      if (!link) return reject(Inv.MSG.noLink);
      link.ended_at = now;
      return Promise.resolve({ trainerId: link.trainer_id, message: Inv.MSG.ended });
    }
    return {
      state: state,
      setNow: function (n) { state.now = n; },
      setMe: function (id, signed) { state.me = id; if (signed != null) state.signedIn = !!signed; },
      api: function () {
        return {
          session: session, profile: profile, signIn: signIn, signUp: signUp, signOut: signOut, saveIntended: saveIntended,
          roster: roster, createInvite: createInvite, cancelInvite: cancelInvite, redeemInvite: redeemInvite,
          endConnection: endConnection, myConnection: myConnection
        };
      }
    };
  }

  var api = { createBook: createBook };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBInviteBook = api;
})(typeof window !== 'undefined' ? window : this);
