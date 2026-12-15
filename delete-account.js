/* Delete-account copy and the Free Client grace banner. No network.
   Browser: window.WBDeleteAccount. Node: require. */
(function (root) {
  'use strict';
  var DAY = 24 * 60 * 60 * 1000;
  var PERMANENT = 'Your profile, workouts, history, tracking data, 1:1 messages, and Hub posts/replies are permanently erased and cannot be recovered. Use Download my data in Account settings first if you want a copy.';
  var BILLING = 'Your paid subscription cancels immediately with no partial refund.';
  var BETA = 'and you will lose your locked Beta-for-life rate if you sign up again later.';
  var CLIENTS = 'Client connections will end. Your Free Clients will be notified and given 7 days to connect with a new trainer or choose a paid plan (they keep their workouts during this grace period).';
  var GRACE_TITLE = 'Your trainer has left Coach Trainer App';

  function clean(s) {
    return String(s == null ? '' : s);
  }
  function paidStripe(input) {
    return !!(input && input.paidStripe === true);
  }
  function isTrainer(input) {
    if (!input) return false;
    if (input.trainer === true) return true;
    var membership = clean(input.membership);
    return membership === 'trainer' || membership === 'master_trainer';
  }
  function deleteNotes(input) {
    input = input || {};
    var notes = [{ id: 'permanent', text: PERMANENT }];
    if (paidStripe(input)) {
      var billing = 'Your paid subscription cancels immediately with no partial refund';
      if (input.betaLocked === true) billing += ', ' + BETA;
      else billing += '.';
      notes.push({ id: 'billing', text: billing });
    }
    if (isTrainer(input)) notes.push({ id: 'clients', text: CLIENTS });
    return notes;
  }
  var CONFIRM_WORD = 'DELETE';
  var PASSWORD_HINT = 'Enter your password';
  var CONFIRM_HINT = 'Type DELETE to confirm';
  // Spaces and letter case are accepted here. The request still sends DELETE.
  function confirmReady(confirmText) {
    return clean(confirmText).trim().toUpperCase() === CONFIRM_WORD;
  }
  function passwordReady(password) {
    return clean(password).length > 0;
  }
  function submitHint(password, confirmText) {
    if (!passwordReady(password)) return PASSWORD_HINT;
    if (!confirmReady(confirmText)) return CONFIRM_HINT;
    return '';
  }
  function canSubmit(password, confirmText) {
    return !submitHint(password, confirmText);
  }
  function isSubmitHint(text) {
    return text === PASSWORD_HINT || text === CONFIRM_HINT;
  }
  function graceSpan(until, now) {
    var end = Date.parse(until);
    var at = now == null ? Date.now() : now;
    if (!isFinite(end) || end <= at) return '';
    var ms = end - at;
    if (ms < DAY) return 'less than 24 hours';
    var days = Math.floor(ms / DAY);
    if (days <= 1) return '1 day';
    return days + ' days';
  }
  function graceCopy(until, now) {
    var span = graceSpan(until, now);
    if (!span) return null;
    return {
      title: GRACE_TITLE,
      body: 'You have ' + span + ' left to connect with a new trainer or switch to a paid plan. Your saved workouts and calendar history remain available during this grace period.'
    };
  }
  function linkedTrainer(conn) {
    if (!conn) return false;
    return !!(conn.trainerId || conn.trainer_id);
  }
  function graceVisible(profile, conn, now) {
    if (!profile || profile.membership !== 'free_client') return false;
    if (linkedTrainer(conn)) return false;
    return !!graceCopy(profile.trainer_left_grace_until || profile.trainerLeftGraceUntil, now);
  }

  var api = {
    PERMANENT: PERMANENT,
    BILLING: BILLING,
    BETA: BETA,
    CLIENTS: CLIENTS,
    GRACE_TITLE: GRACE_TITLE,
    deleteNotes: deleteNotes,
    CONFIRM_WORD: CONFIRM_WORD,
    PASSWORD_HINT: PASSWORD_HINT,
    CONFIRM_HINT: CONFIRM_HINT,
    canSubmit: canSubmit,
    submitHint: submitHint,
    isSubmitHint: isSubmitHint,
    graceSpan: graceSpan,
    graceCopy: graceCopy,
    graceVisible: graceVisible
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBDeleteAccount = api;
})(typeof window !== 'undefined' ? window : this);
