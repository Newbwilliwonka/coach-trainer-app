/* Shared audio and timing. Player and the group-circuit session both use this.
   No DOM. Browser: window.WBClock. Node: require('./clock.js'). */
(function (root) {
  'use strict';

  var audio = null;
  var wake = null;
  var STANDOFF = 5;
  var PEAK = 0.8;
  var TONE = 0.15;
  var GAP = 0.25;

  function ensureAudio() {
    try {
      var Ctx = root.AudioContext || root.webkitAudioContext;
      if (!Ctx) return;
      audio = audio || new Ctx();
      if (audio.state === 'suspended') audio.resume();
    } catch (e) {}
  }
  // Double 880 Hz start beep. Vibration stays with the caller that already had it.
  function beep(sink) {
    fireTone('go', sink);
  }
  // Times in seconds from the moment Start is pressed.
  // tick = countdown, go = start of work, rest = work into rest, done = finish chime.
  function toneSchedule(workSec, n, finishLast) {
    if (finishLast == null) finishLast = true;
    var t = [], k, e, j;
    for (k = 0; k < STANDOFF; k++) t.push({ t: k, kind: 'tick' });
    t.push({ t: STANDOFF, kind: 'go' });
    for (k = 1; k <= n; k++) {
      e = STANDOFF + k * workSec;
      for (j = 3; j >= 1; j--) if (j < workSec) t.push({ t: e - j, kind: 'tick' });
      t.push({ t: e, kind: k < n ? 'go' : (finishLast ? 'done' : 'go') });
    }
    return t;
  }
  // Timer mode: back-to-back run (work -> rest -> work ...). Rest only when restSec > 0.
  // finishLast: the last work of this run is the finish of the exercise, or of the whole superset.
  function timerSchedule(workSec, restSec, n, finishLast) {
    if (finishLast == null) finishLast = true;
    var t = toneSchedule(workSec, 1); t.length = STANDOFF + 1; // standoff ticks + go
    var cur = STANDOFF, k, q, j, ph, e, last, lastWork;
    for (k = 1; k <= n; k++) {
      ph = restSec > 0 ? [workSec, restSec] : [workSec];
      for (q = 0; q < ph.length; q++) {
        e = cur + ph[q];
        last = k === n && q === ph.length - 1;
        lastWork = k === n && q === 0;
        for (j = 3; j >= 1; j--) if (j < ph[q]) t.push({ t: e - j, kind: 'tick' });
        if (q === 0 && restSec > 0) t.push({ t: e, kind: lastWork && finishLast ? 'done' : 'rest' });
        else if (q === 0 && !last) t.push({ t: e, kind: 'go' });
        else if (q === 0) t.push({ t: e, kind: finishLast ? 'done' : 'go' });
        else t.push({ t: e, kind: 'go' });
        cur = e;
      }
    }
    return t;
  }
  function tone(at, f, dur, nodes) {
    if (!audio) return;
    var o = audio.createOscillator(), g = audio.createGain();
    var hold = Math.max(0.01, dur - 0.04);
    o.type = 'triangle';
    o.frequency.value = f; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(PEAK, at + 0.01);
    g.gain.setValueAtTime(PEAK, at + hold);
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.start(at); o.stop(at + dur);
    if (nodes) nodes.push(o);
  }
  // sink: { toneLog, nodes, phase, vis, at }. The log is written before any oscillator starts.
  function fireTone(kind, sink) {
    if (sink && sink.toneLog) sink.toneLog.push({ kind: kind, vis: sink.vis, phase: sink.phase, at: sink.at });
    if (!audio) return;
    try {
      var t = audio.currentTime;
      var nodes = sink && sink.nodes;
      if (kind === 'tick') tone(t, 660, TONE, nodes);
      else if (kind === 'go') { tone(t, 880, TONE, nodes); tone(t + GAP, 880, TONE, nodes); }
      else if (kind === 'rest') { tone(t, 784, TONE, nodes); tone(t + GAP, 523, TONE, nodes); }
      else { tone(t, 523, TONE, nodes); tone(t + GAP, 784, TONE, nodes); tone(t + GAP * 2, 1046, 0.35, nodes); }
    } catch (e) {}
  }
  function lockScreen() {
    var nav = root.navigator;
    if (nav && nav.wakeLock && !wake) {
      nav.wakeLock.request('screen').then(function (l) {
        wake = l;
        l.addEventListener('release', function () { wake = null; });
      }).catch(function () {});
    }
  }
  function unlockScreen() {
    if (wake) wake.release().catch(function () {});
  }

  var api = {
    STANDOFF: STANDOFF,
    PEAK: PEAK,
    ensureAudio: ensureAudio,
    beep: beep,
    tone: tone,
    fireTone: fireTone,
    lockScreen: lockScreen,
    unlockScreen: unlockScreen,
    toneSchedule: toneSchedule,
    timerSchedule: timerSchedule
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBClock = api;
})(typeof window !== 'undefined' ? window : globalThis);
