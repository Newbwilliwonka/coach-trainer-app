/* Coach Trainer App workout player. Exposes window.WBPlayer { mount, unmount, requestEnd, mediaHtml }.
   Timing: elapsed = acc + (now - t0) from performance.now(), rendered with requestAnimationFrame (no drift). */
(function () {
  'use strict';
  var M = window.WB, S = null;
  var STANDOFF = window.WBClock ? WBClock.STANDOFF : 5;
  function now() { return performance.now() + (window.__wbClockOffset || 0); } // offset hook for tests only
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function exOf(i) { var st = S.queue[i]; return S.w.items.filter(function (x) { return x.id === st.exerciseId; })[0]; }
  function cfg(i) { return exOf(i).modeConfig || {}; }
  function elapsed() { return S.acc + (S.running ? now() - S.t0 : 0); }

  // ---------- feedback (audio and wake lock live in clock.js) ----------
  function ensureAudio() { WBClock.ensureAudio(); }
  function toneSchedule(workSec, n, finishLast) { return WBClock.toneSchedule(workSec, n, finishLast); }
  // Timer mode: back-to-back run of this exercise's consecutive sets (work -> rest -> work ...).
  function timerSchedule(workSec, restSec, n, finishLast) { return WBClock.timerSchedule(workSec, restSec, n, finishLast); }
  // Finish chime: last work of a standalone exercise, or the last work of a whole superset.
  // A superset whose last exercise is rep-based gets no finish chime.
  function runFinishes(lastIdx) {
    var q = S.queue[lastIdx];
    if (!q) return false;
    if (!q.groupId) return true;
    var next = S.queue[lastIdx + 1];
    if (next && next.groupId === q.groupId) return false;
    var mode = exOf(lastIdx).mode;
    return mode === 'timer' || mode === 'intervals' || mode === 'cardio';
  }
  function buzz(pattern) {
    if (navigator.vibrate) try { navigator.vibrate(pattern || [180, 90, 180]); } catch (e) {}
  }
  function runMs() { // ms since Start of the current interval run (pauses excluded)
    if (!S.run || S.phase === 'standoff') return elapsed();
    if (S.run.timer) return STANDOFF * 1000 + (S.queue[S.idx].set - S.run.firstSet) * (S.run.w + S.run.r) * 1000 + (S.phase === 'rest' ? S.run.w * 1000 : 0) + elapsed();
    return STANDOFF * 1000 + (S.queue[S.idx].set - S.run.firstSet) * S.run.w * 1000 + elapsed();
  }
  function stopTones() { (S.nodes || []).forEach(function (o) { try { o.stop(); } catch (e) {} }); S.nodes = []; }
  function scheduleTones() { // remaining schedule for tests / pause; playback itself follows the visible second
    stopTones(); if (!S.run) return;
    var r = runMs(); S.pending = [];
    S.run.sched.forEach(function (x) {
      var dt = x.t * 1000 - r; if (dt < -20) return;
      S.pending.push({ t: x.t, kind: x.kind });
    });
  }
  function visibleSecond() {
    var d = phaseDur();
    if (d == null) return null;
    return Math.ceil(Math.max(0, d - elapsed()) / 1000);
  }
  // Tones share the display clock. A beep fires on the frame the visible second changes,
  // not from a pre-scheduled audio time that can drift away from the number on screen.
  function fireTone(kind) {
    if (!S.toneLog) S.toneLog = [];
    WBClock.fireTone(kind, { phase: S.phase, nodes: S.nodes, toneLog: S.toneLog, vis: visibleSecond(), at: Math.round(runMs()) });
    if (kind === 'tick' || !S) return;
    var ex = exOf(S.idx);
    // The end of an interval bundle keeps its existing longer vibration. Every other
    // double beep and the finish chime use the shorter pattern already used for rest and Cardio.
    if (ex && ex.mode === 'intervals' && S.phase === 'work') {
      var nx = S.idx + 1;
      var bundleEnd = !(nx < S.queue.length && S.queue[nx].exerciseId === ex.id);
      if (bundleEnd) { buzz([300, 100, 300]); return; }
    }
    buzz([180, 90, 180]);
  }
  function playDueTones() {
    if (!S || !S.run || !S.run.sched) return;
    if (S.noBeep) { S.toneMark = runMs(); return; } // skip/pause must not sound boundaries the clock jumped over
    var r = runMs(), prev = S.toneMark == null ? -1 : S.toneMark, due = [];
    S.run.sched.forEach(function (x) {
      var ms = x.t * 1000;
      if (ms > prev && ms <= r) due.push(x);
    });
    S.toneMark = r;
    if (!due.length) return;
    // A clock jump (early rest, or a test fast-forward) can cross several seconds at once.
    // Sound only the latest boundary so the beep matches the second now on screen.
    fireTone(due[due.length - 1].kind);
  }
  function armRun(run) {
    S.toneMark = -1; S.toneLog = []; S.run = run; scheduleTones();
  }
  function lockScreen() { WBClock.lockScreen(); }
  function onVis() { if (S && document.visibilityState === 'visible') lockScreen(); }

  // ---------- results (one per queue step, prefilled from targets, editable) ----------
  function res(i) {
    if (S.results[i]) return S.results[i];
    var st = S.queue[i], ex = exOf(i), c = ex.modeConfig;
    var r = { step: i, exerciseId: ex.id, name: ex.name, set: st.set, of: st.of, mode: ex.mode, unit: ex.weight.unit,
      weight: ex.weight.unit === 'bodyweight' ? null : ex.weight.value, logged: false };
    if (ex.mode === 'reps') { if (c.repsType === 'number') r.reps = c.count; else if (c.repsType === 'range') r.reps = c.max; else r.holdSec = 0; }
    if (ex.mode === 'intervals' || ex.mode === 'timer') { r.workSec = c.workSec; if (c.repsType === 'number') r.reps = c.count; else if (c.repsType === 'range') r.reps = c.max; }
    if (ex.mode === 'stopwatch') { r.durationMs = 0; r.laps = []; }
    if (ex.mode === 'cardio' && window.WBCardio) {
      var live = WBCardio.liveState(c);
      r.segments = [];
      r.pace = live.pace; r.paceUnit = live.paceUnit; r.paceOn = live.paceOn;
      r.level = live.level; r.levelKind = live.levelKind; r.levelOn = live.levelOn;
      r.rpe = live.rpe; r.rpeOn = live.rpeOn;
    }
    return (S.results[i] = r);
  }
  function target(ex) {
    var c = ex.modeConfig;
    if (ex.mode === 'reps') return (c.repsType === 'number' ? c.count + ' reps' : c.repsType === 'range' ? c.min + '–' + c.max + ' reps' : 'Static hold') + (c.restSec ? ' · ' + M.fmtTime(c.restSec) + ' rest' : '');
    if (ex.mode === 'intervals') return M.fmtTime(c.workSec) + ' interval' + (c.repsType ? ' · ' + M.repsText(c) : '');
    if (ex.mode === 'timer') return M.fmtTime(c.workSec) + ' work · ' + M.fmtTime(c.restSec) + ' rest' + (c.repsType ? ' · ' + M.repsText(c) : '');
    if (ex.mode === 'cardio') return M.fmtTime(c.timeSec) + ' cardio';
    return c.lapsEnabled ? c.lapCount + (c.lapCount === 1 ? ' lap' : ' laps') : 'Stopwatch';
  }
  // Superset round: consecutive queue items with the same groupId and set number.
  function isFinalInRound(i) {
    var q = S.queue[i]; if (!q.groupId) return true;
    var n = S.queue[i + 1]; return !n || n.groupId !== q.groupId || n.set !== q.set;
  }
  function effectiveRest(i) {
    if (exOf(i).mode === 'intervals') return 0; // stored restSec is ignored; Interval never rests
    return isFinalInRound(i) ? (cfg(i).restSec > 0 ? cfg(i).restSec : 0) : 0;
  }
  function roundMembers(i) {
    var q = S.queue[i]; if (!q.groupId) return [i];
    var out = []; for (var j = 0; j < S.queue.length; j++) if (S.queue[j].groupId === q.groupId && S.queue[j].set === q.set) out.push(j);
    return out;
  }
  // Reps bubble replaces the old "Set N" chip. Static means a hold with no rep target.
  function repsBubble(ex) {
    var c = ex.modeConfig || {};
    if (c.repsType === 'number') return c.count + (c.count === 1 ? ' Rep' : ' Reps');
    if (c.repsType === 'range') return c.min + '-' + c.max + ' Reps';
    return 'Static';
  }
  function statusChip(ex) {
    if (ex.mode === 'cardio') return 'Cardio';
    if (ex.mode === 'stopwatch') {
      if (S.phase === 'complete') return 'Attempt complete';
      var c = ex.modeConfig || {};
      if (c.lapsEnabled) return c.lapCount + (c.lapCount === 1 ? ' Lap' : ' Laps');
      return 'Stopwatch'; // laps off: no lap total, so the chip stays on the mode instead of Ready/Work
    }
    if (S.phase === 'standoff') return 'Get ready';
    if (S.phase === 'rest') return 'Rest';
    if (S.phase === 'complete') return 'Set complete';
    if ((S.phase === 'ready' || S.phase === 'work') && (ex.modeConfig || {}).repsType === 'static') return 'Static';
    if (S.phase === 'work' && ex.mode !== 'reps') return ex.mode === 'intervals' ? 'Interval' : 'Work';
    if (S.phase === 'ready') return ex.mode === 'intervals' ? 'Interval' : 'Ready';
    return repsBubble(ex);
  }

  // ---------- state machine ----------
  // phase: ready | work | rest | complete ; countdown phases have a duration, count-up phases don't
  function phaseDur() {
    var ex = exOf(S.idx), c = ex.modeConfig;
    if (S.phase === 'standoff') return STANDOFF * 1000;
    if (S.phase === 'rest') return effectiveRest(S.idx) * 1000;
    if (S.phase === 'work' && ex.mode === 'cardio') return (c.timeSec || 0) * 1000;
    if (S.phase === 'work' && (ex.mode === 'intervals' || ex.mode === 'timer')) return c.workSec * 1000;
    return null;
  }
  function cardioElapsedMs() {
    var ex = exOf(S.idx);
    if (!ex || ex.mode !== 'cardio') return 0;
    var cap = (ex.modeConfig.timeSec || 0) * 1000;
    var el = elapsed();
    if (cap > 0 && el > cap) el = cap;
    return Math.max(0, el);
  }
  function sealCardio(andLog) {
    if (!S || S.idx == null || !window.WBCardio) return;
    var ex = exOf(S.idx);
    if (!ex || ex.mode !== 'cardio') return;
    flushCardioDraft(false);
    var r = res(S.idx);
    WBCardio.seal(r, cardioElapsedMs());
    if (andLog && WBCardio.totalMs(r) >= 1) log(S.idx);
  }
  function cardioUnstarted(r) {
    return !!(r && r.mode === 'cardio' && r.clockBase == null && !(r.segments && r.segments.length));
  }
  function logRound(i) { // final rest / interrupt logs remaining members
    roundMembers(i).forEach(function (mi) {
      if (cardioUnstarted(res(mi))) return; // never tapped: leave it unlogged
      log(mi);
    });
  }
  function logResting() { if (S.phase === 'rest') logRound(S.idx); } // rest end/interrupt/End-during-rest
  function logOnLeave() {
    // Non-final SS: log this member as the next in the round initiates. Non-SS / final-no-rest unchanged.
    if (S.queue[S.idx].groupId && !isFinalInRound(S.idx)) log(S.idx);
    else logRound(S.idx);
  }
  function logStartedInRound() {
    // End mid-round before rest: log started (have results) unlogged members of this SS round.
    // A cardio step that was never tapped has a result but no clock and no segments. Leave it unlogged.
    var q = S.queue[S.idx]; if (!q || !q.groupId) return;
    roundMembers(S.idx).forEach(function (mi) {
      var r = S.results[mi];
      if (!r || r.logged || cardioUnstarted(r)) return;
      log(mi);
    });
  }
  // Interval and Timer countdown work. Ready and standoff are not work.
  function inIntervalWork() {
    if (!S || S.idx == null || S.phase !== 'work') return false;
    var ex = exOf(S.idx);
    return !!(ex && (ex.mode === 'intervals' || ex.mode === 'timer'));
  }
  function pausedIntervalWork() { return inIntervalWork() && !S.running; }
  function elapsedWorkSec() { return Math.max(0, Math.round(elapsed() / 1000)); }
  // Interval and Timer. Seconds already performed are kept when leaving mid-work. Ready, standoff, and 0s stay unlogged.
  // Planned reps are not touched. Preview runs (track === false) still record nothing.
  function logPartialInterval() {
    if (!inIntervalWork() || S.track === false) return;
    var r = S.results[S.idx];
    if (!r || r.logged) return;
    var sec = elapsedWorkSec();
    if (!(sec > 0)) return;
    r.workSec = sec;
    log(S.idx);
  }
  // Carousel leave before any seconds: same as a 0-second skip, so a later round save does not keep the plan.
  function noteEmptyLeave() {
    var ex = exOf(S.idx);
    if (!ex || (ex.mode !== 'intervals' && ex.mode !== 'timer')) return;
    if (S.phase === 'work' && elapsedWorkSec() > 0) return;
    if (S.phase !== 'ready' && S.phase !== 'standoff' && S.phase !== 'work') return;
    var r = S.results[S.idx];
    if (r && !r.logged) r.skippedEmpty = true;
  }
  function enterStep(i) {
    if (S.phase === 'rest') commitSharedRestCardio();
    var prev = S.idx;
    if (S.idx != null && i !== S.idx) { noteEmptyLeave(); logPartialInterval(); sealCardio(true); }
    logResting(); S.prompt = false;
    armSlide(prev, i);
    S.idx = i; S.running = false; S.acc = 0; S.rep = 1; if (S.run) { stopTones(); S.run = null; }
    var ex = exOf(i);
    // Cardio waits here too. Timer and intervals already open on ready and
    // start on the tap. The cardio clock and its segment log start on that tap.
    S.phase = ex.mode === 'reps' && ex.modeConfig.repsType !== 'static' ? 'work' : 'ready';
    res(i);
    if (ex.mode === 'cardio' && S.results[i]) delete S.results[i].adjustAt;
    render();
    releaseRestCardioLock();
  }
  function startTimer(phase) {
    S.phase = phase; S.acc = 0; S.t0 = now(); S.running = true;
    if (phase === 'rest') S.restCue = null;
    if (phase === 'work' && S.results[S.idx]) delete S.results[S.idx].skippedEmpty; // any path into work can be logged
    lockScreen();
  }
  function log(i) { if (S.track === false) return; var r = res(i); if (r.logged || r.skippedEmpty) return; r.logged = true; r.at = Date.now(); }
  function startRest() {
    if (effectiveRest(S.idx) > 0) { log(S.idx); startTimer('rest'); render(); } // logged when rest starts
    else {
      logOnLeave(); // no rest: log as the set completes, including a non-final superset tap-through
      advance();
    }
  }
  function advance() {
    if (S.phase === 'rest') commitSharedRestCardio();
    if (S.idx < S.queue.length - 1) enterStep(S.idx + 1); else endPrompt();
  }
  function endPrompt() { // last set (incl. rest) complete -> ask; Keep editing leaves logs editable
    if (S.phase === 'rest') commitSharedRestCardio();
    logResting(); S.running = false; if (S.run) { S.nodes = []; S.run = null; } S.phase = 'complete'; S.prompt = true; render();
    releaseRestCardioLock();
  }
  function togglePause() {
    if (S && exOf(S.idx).mode === 'cardio') flushCardioDraft(false);
    if (!(S.phase === 'work' || S.phase === 'rest' || S.phase === 'standoff') || (S.phase === 'work' && exOf(S.idx).mode === 'reps' && cfg(S.idx).repsType !== 'static')) return;
    if (S.running) { S.acc += now() - S.t0; S.running = false; stopTones(); }
    else { S.t0 = now(); S.running = true; S.toneMark = runMs(); scheduleTones(); }
    render();
  }
  function primary() {
    ensureAudio();
    var ex = exOf(S.idx), c = ex.modeConfig, r = res(S.idx);
    if (S.phase === 'rest') return skipRest(); // tap skips the rest that is left; logging stays with phaseEnd
    if (S.phase === 'complete') return advance();
    if (ex.mode === 'reps') {
      if (c.repsType === 'static' && S.phase === 'ready') { startTimer('work'); return render(); }
      if (c.repsType === 'static') { r.holdSec = Math.round(elapsed() / 1000); S.running = false; }
      return startRest(); // reps: logged when rest starts, or immediately when there is no rest
    }
    if (S.phase === 'ready') {
      if (ex.mode === 'intervals') { // 5s standoff, then the run continues through this exercise's consecutive intervals
        var n = 1; while (S.idx + n < S.queue.length && S.queue[S.idx + n].exerciseId === ex.id) n++;
        startTimer('standoff');
        armRun({ firstSet: S.queue[S.idx].set, w: c.workSec, n: n, sched: toneSchedule(c.workSec, n, runFinishes(S.idx + n - 1)) });
        return render();
      }
      if (ex.mode === 'timer') { // back-to-back through consecutive same-exercise sets; rest only when effectiveRest says so
        var tn = 1; while (S.idx + tn < S.queue.length && S.queue[S.idx + tn].exerciseId === ex.id) tn++;
        // tn>1 only happens outside rotated supersets (ungrouped); those sets all take c.restSec.
        var rs = tn === 1 ? effectiveRest(S.idx) : (c.restSec > 0 ? c.restSec : 0), lst = S.queue[S.idx + tn - 1];
        startTimer('standoff');
        armRun({ timer: true, firstSet: S.queue[S.idx].set, w: c.workSec, r: rs, n: tn, sched: timerSchedule(c.workSec, rs, tn, runFinishes(S.idx + tn - 1)) });
        return render();
      }
      if (ex.mode === 'stopwatch') { r.laps = []; r.durationMs = 0; delete r.eventResults; } // redo starts unmarked
      // First tap only. Pause and resume keep the baseline already stored on the result.
      if (ex.mode === 'cardio' && window.WBCardio) { flushCardioDraft(false); WBCardio.noteClock(r); }
      startTimer('work'); return render();
    }
    if (ex.mode === 'stopwatch' && S.phase === 'work') {
      if (!S.running) { togglePause(); return; }
      var tot = elapsed();
      if (c.lapsEnabled) {
        var prev = r.laps.length ? r.laps[r.laps.length - 1].totalMs : 0;
        r.laps.push({ lapMs: tot - prev, totalMs: tot });
        if (r.laps.length < c.lapCount) return render();
      }
      S.acc = tot; S.running = false; r.durationMs = tot; log(S.idx); S.phase = 'complete'; return render();
    }
    togglePause(); // intervals, timers, and standoff: pause/resume. Rest is handled above.
  }
  // Paused Interval or Timer work: keep the seconds already done and move on as if that set ended.
  // Rest stays on the run; the next interval of this exercise does too. Leaving the run stops the tones.
  function skipPausedWork() {
    var ex = exOf(S.idx);
    var sec = elapsedWorkSec();
    if (sec > 0 && S.track !== false) res(S.idx).workSec = sec;
    if (!(sec > 0)) { // nothing performed: do not log the planned time on the way out, or later with the round
      stopTones();
      if (S.run) { S.nodes = []; S.run = null; }
      if (S.results[S.idx]) S.results[S.idx].skippedEmpty = true;
      advance();
      return;
    }
    if (S.run && S.run.r > 0 && ex.mode !== 'intervals') {
      log(S.idx);
      startTimer('rest');
      scheduleTones();
      // Last work of the exercise or superset keeps the finish chime even when skipped.
      var lastOfRun = S.queue[S.idx].set === S.run.firstSet + S.run.n - 1;
      fireTone(lastOfRun && runFinishes(S.idx) ? 'done' : 'rest');
      S.toneMark = runMs();
      S.beeps = (S.beeps || 0) + 1;
      return render();
    }
    var tx = S.idx + 1;
    if (S.run && tx < S.queue.length && S.queue[tx].exerciseId === ex.id) {
      var skipFrom = S.idx;
      log(S.idx); armSlide(skipFrom, tx); S.idx = tx; res(tx); startTimer('work'); scheduleTones(); return render();
    }
    stopTones();
    if (S.run) { S.nodes = []; S.run = null; }
    logOnLeave();
    advance();
  }
  function phaseEnd(over) {
    var ex = exOf(S.idx), c = ex.modeConfig, r = res(S.idx);
    if (ex.mode === 'cardio') {
      // tick clears running before this runs, so elapsed() would drop the
      // slice since the last pause. The open segment still owns that time.
      var capMs = (c.timeSec || 0) * 1000;
      if (!S.running && S.acc < capMs) S.acc = capMs;
      sealCardio(true);
      fireTone(runFinishes(S.idx) ? 'done' : 'go');
      S.beeps = (S.beeps || 0) + 1;
      return advance();
    }
    if (S.phase === 'standoff') { startTimer('work'); S.t0 = now() - over; return render(); }
    if (ex.mode === 'intervals' && S.run) {
      var nx = S.idx + 1;
      if (nx < S.queue.length && S.queue[nx].exerciseId === ex.id) { // auto-continue same exercise
        var fromIv = S.idx;
        log(S.idx); armSlide(fromIv, nx); S.idx = nx; res(nx); startTimer('work'); S.t0 = now() - over; return render();
      }
      S.nodes = []; S.run = null; S.beeps = (S.beeps || 0) + 1;
      logOnLeave();
      return advance();
    }
    if (ex.mode === 'timer' && S.run) { // back to back; final rest still logs via logResting/logRound
      if (!S.noBeep) S.beeps = (S.beeps || 0) + 1;
      if (S.phase === 'work' && S.run.r > 0) { log(S.idx); startTimer('rest'); S.t0 = now() - over; return render(); }
      var tx = S.idx + 1;
      if (tx < S.queue.length && S.queue[tx].exerciseId === ex.id) { var fromTm = S.idx; log(S.idx); armSlide(fromTm, tx); S.idx = tx; res(tx); startTimer('work'); S.t0 = now() - over; return render(); }
      S.nodes = []; S.run = null;
      logOnLeave();
      return advance();
    }
    if (S.phase === 'rest') { commitSharedRestCardio(); logRound(S.idx); return advance(); } // end cue already played in tick, unless this is a skip
    fireTone('go');
    if (ex.mode === 'intervals') {
      logOnLeave();
      return advance();
    }
    if (ex.mode === 'timer') {
      if (effectiveRest(S.idx) > 0) { log(S.idx); startTimer('rest'); S.acc = over; return render(); }
      logOnLeave();
      return advance();
    }
  }
  function select(i) { if (!S || i === S.idx) return; enterStep(i); }
  // Rest end in seconds from Start, for a timer run. Matches the schedule built by timerSchedule.
  function timerRestEndSec() {
    var set = S.queue[S.idx].set;
    return STANDOFF + (set - S.run.firstSet) * (S.run.w + S.run.r) + S.run.w + S.run.r;
  }
  function restEndCovered() {
    if (!(S.run && S.run.timer && S.run.sched)) return false;
    var end = timerRestEndSec();
    return S.run.sched.some(function (x) { return Math.abs(x.t - end) < 0.05 && (x.kind === 'go' || x.kind === 'done' || x.kind === 'rest'); });
  }
  // Last 3 seconds of a rest that is not already on a tone schedule (reps, static hold).
  function cueRestTicks() {
    if (!S || S.phase !== 'rest' || !S.running || S.noBeep) return;
    if (S.run && S.run.sched) return;
    var sec = visibleSecond();
    if (sec == null) return;
    if (S.restCue == null) { S.restCue = sec; return; }
    if (sec === S.restCue) return;
    var prev = S.restCue;
    S.restCue = sec;
    if (sec <= 0) return;
    var dur = phaseDur() / 1000, cue = 0, s;
    for (s = prev - 1; s >= sec; s--) if (s >= 1 && s <= 3 && s < dur) cue = s;
    if (cue) fireTone('tick');
  }
  // Double beep at zero. Timer runs that already schedule go/done keep that tone instead.
  function cueRestEnd() {
    if (!S || S.phase !== 'rest' || S.noBeep || restEndCovered()) return;
    fireTone('go');
    S.beeps = (S.beeps || 0) + 1;
  }
  function skipRest() {
    if (!S || S.phase !== 'rest') return;
    stopTones();
    S.noBeep = true; // no countdown or end tone after a skip
    S.noFlash = true;
    S.running = false;
    phaseEnd(0);
    if (S) S.noBeep = false;
  }

  function finish() {
    if (S.phase === 'rest') commitSharedRestCardio();
    if (S.track === false) { // preview: leave without a session, a history row, or a share push
      S.running = false; cancelAnimationFrame(S.raf); stopTones();
      WBClock.unlockScreen();
      S.saved = false; S.done = null;
      S.onExit();
      releaseRestCardioLock();
      return;
    }
    if (S.phase === 'rest') logResting();
    else { logPartialInterval(); sealCardio(true); logStartedInRound(); }
    S.running = false; cancelAnimationFrame(S.raf);
    var logged = Object.keys(S.results).map(function (k) { return S.results[k]; }).filter(function (r) { return r.logged; }).sort(function (a, b) { return a.step - b.step; });
    var sess = { id: M.uid('ses'), workoutId: S.w.id, workoutName: S.w.name, startedAt: S.startedAt, endedAt: Date.now(), results: logged, ownWork: !S.w.sourceTrainerId };
    if (S.programId) sess.programId = S.programId;
    S.remoteSaved = null;
    if (M.SAVE_SESSIONS && logged.length) { S.data.sessions.push(sess); S.persist(); }
    S.saved = false;
    S.done = sess; WBClock.unlockScreen();
    renderSummary();
    releaseRestCardioLock();
    if (logged.length) rememberRemote(sess);
  }
  function saveNoteText() {
    if (!S || !S.done || !S.done.results.length) return 'Nothing was logged.';
    if (window.WBTracking && WBTracking.note) return WBTracking.note(S.done, S.remoteSaved);
    if (S.remoteSaved === true) return 'Session saved.';
    if (S.remoteSaved === false) return 'Session not saved.';
    return '';
  }
  function paintSaveNote() {
    if (!S || !S.root) return;
    var el = S.root.querySelector('[data-save-note]');
    if (el) el.textContent = saveNoteText();
  }
  function rememberRemote(sess) {
    var id = sess.id;
    function fail() {
      if (!S || !S.done || S.done.id !== id) return;
      S.remoteSaved = false;
      S.saved = false;
      paintSaveNote();
    }
    if (!window.WBTracking || !WBTracking.save) return fail();
    var pending;
    try {
      pending = WBTracking.save({
        track: true,
        id: sess.id,
        workout: S.w,
        queue: S.queue,
        results: S.results,
        startedAt: sess.startedAt,
        endedAt: sess.endedAt,
        programId: sess.programId || null,
        ownWork: sess.ownWork
      });
    } catch (e) { return fail(); }
    if (!pending || !pending.then) return fail();
    pending.then(function (res) {
      if (!S || !S.done || S.done.id !== id) return;
      S.remoteSaved = !!(res && res.ok);
      S.saved = S.remoteSaved;
      paintSaveNote();
    }, fail);
  }
  function resultLine(r) {
    var p = [];
    if (r.reps != null) p.push(r.reps + ' reps');
    if (r.holdSec != null) p.push(M.fmtTime(r.holdSec) + ' hold');
    if (r.rounds != null) p.push(r.rounds + ' rounds');
    if (r.workSec != null) p.push(M.fmtTime(r.workSec) + ' work');
    if (r.mode === 'stopwatch') p.push(M.formatStopwatch(r.durationMs) + (r.laps.length ? ' · ' + r.laps.length + ' laps' : ''));
    if (r.mode === 'cardio') {
      var sec = window.WBCardio ? WBCardio.totalMs(r) / 1000 : 0;
      var nSeg = (r.segments || []).length;
      p.push(M.fmtTime(sec) + ' · ' + nSeg + (nSeg === 1 ? ' segment' : ' segments'));
    }
    p.push(r.unit === 'bodyweight' ? 'BW' : r.weight != null ? r.weight + ' ' + r.unit : '');
    return p.filter(Boolean).join(' · ');
  }
  function loggedLine() {
    var sets = { n: 0, of: 0 }, atts = { n: 0, of: 0 };
    S.queue.forEach(function (q, i) {
      var ex = S.w.items.filter(function (x) { return x.id === q.exerciseId; })[0];
      var bucket = ex && ex.mode === 'stopwatch' ? atts : sets;
      bucket.of++;
      if (S.results[i] && S.results[i].logged) bucket.n++;
    });
    function part(bucket, one, many) {
      return bucket.n + ' of ' + bucket.of + ' ' + (bucket.of === 1 ? one : many) + ' logged';
    }
    var parts = [];
    if (sets.of) parts.push(part(sets, 'set', 'sets'));
    if (atts.of) parts.push(part(atts, 'attempt', 'attempts'));
    return parts.join(' · ');
  }
  function renderSummary() {
    var s = S.done, mins = Math.round((s.endedAt - s.startedAt) / 1000);
    var h = '<div class="pl-done"><div class="pl-check">✓</div><h2>Workout complete</h2><p class="mute">' + esc(s.workoutName) + ' · ' + M.fmtTime(mins) + ' total · ' +
      loggedLine() + '</p><div class="card pl-sum">';
    if (!s.results.length) h += '<p class="mute">Nothing was logged.</p>';
    else h += '<p class="mute" data-save-note></p>';
    s.results.forEach(function (r) {
      h += '<div class="pl-row"><div class="grow"><b>' + esc(r.name) + '</b> <span class="mute">' + (r.mode === 'stopwatch' ? 'attempt ' : r.mode === 'cardio' ? 'cardio ' : 'set ') + (r.mode === 'cardio' ? (r.of > 1 ? r.set + '/' + r.of : '') : r.set + '/' + r.of) + '</span><div class="mute">' + esc(resultLine(r)) + '</div>' +
        (r.laps && r.laps.length ? '<div class="pl-laps sm">' + r.laps.map(function (l, k) { return '<span>L' + (k + 1) + ' ' + M.formatStopwatch(l.lapMs) + '</span>'; }).join('') + '</div>' : '') +
        eventSummaryHtml(r) + '</div></div>';
    });
    h += '</div>';
    if (S.reschedule) h += '<div id="unscheduled-slot"></div>';
    h += '<button class="pri" style="width:100%" data-p="exit">Done</button></div>';
    S.root.innerHTML = h;
    paintSaveNote();
    paintReschedule(s);
  }
  function rescheduleNoteHtml(canMessage) {
    var h = '<div class="card" id="unscheduled-note" role="status">';
    h += '<p>This workout was not on your calendar. Message your trainer if you want it rescheduled.</p>';
    if (canMessage) h += '<button type="button" class="pri" id="unscheduled-message" data-p="note-message">Message your trainer</button>';
    h += '<button type="button" id="unscheduled-dismiss" data-p="note-dismiss">Not now</button></div>';
    return h;
  }
  function paintReschedule(sess) {
    var spec = S && S.reschedule;
    if (!spec || !sess || !window.WBPrograms || !WBPrograms.shouldSuggestReschedule) return;
    var token = sess.id;
    function decide(role) {
      if (!S || !S.done || S.done.id !== token) return;
      var entries = [];
      try { entries = typeof spec.entries === 'function' ? spec.entries() : (spec.entries || []); } catch (e) { entries = []; }
      if (!WBPrograms.shouldSuggestReschedule(role, sess, entries)) return;
      var auth = window.WBAuth;
      if (!auth || !auth.myConnection) return;
      Promise.resolve().then(function () { return auth.myConnection(); }).then(function (conn) {
        if (!S || !S.done || S.done.id !== token) return;
        var trainerId = conn && (conn.trainerId || conn.trainer_id);
        if (!trainerId) return;
        var slot = document.getElementById('unscheduled-slot');
        if (!slot) return;
        var canMessage = !!(window.WBMessages && typeof auth.sendMessage === 'function');
        slot.innerHTML = rescheduleNoteHtml(canMessage);
        S.noteTrainer = String(trainerId);
      }, function () {});
    }
    var role = 'none';
    try { role = typeof spec.role === 'function' ? spec.role() : (spec.role || 'none'); } catch (e2) { role = 'none'; }
    if (role && role !== 'none') { decide(role); return; }
    if (!window.WBAuth || !WBAuth.profile) return;
    Promise.resolve().then(function () { return WBAuth.profile(); }).then(function (profile) {
      decide(window.WBPrograms.roleOf(profile));
    }, function () {});
  }

  // ---------- rendering ----------
  function stepBox(f, label, val, step, si, inputLabel) {
    var di = si != null ? ' data-si="' + si + '"' : '';
    var al = inputLabel ? ' aria-label="' + esc(inputLabel) + '"' : '';
    return '<div class="pl-step"><button data-st="' + f + '" data-d="-' + step + '"' + di + ' aria-label="Decrease ' + label + '">−</button>' +
      '<input type="number" inputmode="decimal" min="0" data-f="' + f + '"' + di + al + ' value="' + (val == null ? '' : val) + '"><button data-st="' + f + '" data-d="' + step + '"' + di + ' aria-label="Increase ' + label + '">+</button></div>';
  }
  function stepper(f, label, val, step, si) {
    return '<div class="pl-f"><span>' + label + '</span>' + stepBox(f, label, val, step, si) + '</div>';
  }
  // Stopwatch only: the weight value sits in the old title slot. A loaded weight opens the same stepper.
  function weightReadout(r) {
    if (r.unit === 'bodyweight') return 'Bodyweight';
    return r.weight != null ? r.weight + ' ' + r.unit : r.unit;
  }
  function stopwatchWeight(r, mi) {
    var text = weightReadout(r), label = 'Weight, ' + text;
    if (r.unit !== 'bodyweight' && S.weightEdit === mi) {
      return '<div class="pl-f pl-sw-weight-edit">' + stepBox('weight', 'Weight (' + r.unit + ')', r.weight, r.unit === 'kg' ? 2.5 : 5, mi, 'Weight') + '</div>';
    }
    if (r.unit === 'bodyweight') return '<span class="pl-bw pl-sw-weight" aria-label="' + esc(label) + '">' + esc(text) + '</span>';
    return '<button type="button" class="pl-bw pl-sw-weight" data-wedit="1" data-si="' + mi + '" aria-label="' + esc(label) + '">' + esc(text) + '</button>';
  }
  function primaryLabel(ex) {
    var c = ex.modeConfig;
    if (S.phase === 'rest') return 'Skip rest';
    if (S.phase === 'complete') return S.idx < S.queue.length - 1 ? 'Next exercise' : 'Finish workout';
    if (ex.mode === 'reps') return c.repsType === 'static' && S.phase === 'ready' ? 'Start hold' : 'Rest';
    if (S.phase === 'ready') return 'Start';
    if (ex.mode === 'stopwatch') return !S.running ? 'Resume' : c.lapsEnabled ? 'Lap ' + (res(S.idx).laps.length + 1) + ' / ' + c.lapCount : 'Finish';
    return S.running ? 'Pause' : 'Resume';
  }
  function playerMedia(ex) {
    var m = M.cleanMedia(ex && ex.media);
    if (m && m.kind === 'library') {
      var url = M.exerciseGifUrl(m.libraryId, m.view, (window.WBAuth && WBAuth.gifBase) || '');
      if (url) return '<img class="ex-gif" alt="" data-gif="1" src="' + esc(url) + '">';
      return '<span class="media-note">Demo isn\u2019t connected yet</span>';
    }
    if (m && m.kind === 'custom') {
      if (m.dataUrl) return '<img class="ex-gif" alt="" src="' + esc(m.dataUrl) + '">';
      if (m.imagePath) {
        return '<span data-exercise-path="' + esc(m.imagePath) + '"' + (m.imageKey ? ' data-local-img="' + esc(m.imageKey) + '"' : '') + '></span>';
      }
      if (m.imageKey && String(m.imageKey).indexOf('data:image') === 0) return '<img class="ex-gif" alt="" src="' + esc(m.imageKey) + '">';
      if (m.imageKey) {
        var cached = window.WBMedia && WBMedia.peek(m.imageKey);
        if (cached) return '<img class="ex-gif" alt="" src="' + esc(cached) + '">';
        return '<span class="media-note" data-local-img="' + esc(m.imageKey) + '">No image on this device</span>';
      }
    }
    return '<svg viewBox="0 0 24 24" width="34" height="34"><path fill="currentColor" d="M8 5v14l11-7z"/></svg><span>Exercise media coming soon</span>';
  }
  // Carousel tile picture only. The main screen still uses playerMedia (the GIF).
  function carouselMedia(ex) {
    var m = M.cleanMedia(ex && ex.media);
    if (m && m.kind === 'library') {
      var url = M.exerciseStillUrl(m.libraryId, (window.WBAuth && WBAuth.gifBase) || '');
      if (url) return '<img class="pl-still" alt="" data-still="1" src="' + esc(url) + '">';
      return '';
    }
    if (m && m.kind === 'custom') {
      if (m.dataUrl) return '<img class="pl-still" alt="" src="' + esc(m.dataUrl) + '">';
      if (m.imagePath) {
        return '<span data-exercise-path="' + esc(m.imagePath) + '"' + (m.imageKey ? ' data-local-img="' + esc(m.imageKey) + '"' : '') + '></span>';
      }
      if (m.imageKey && String(m.imageKey).indexOf('data:image') === 0) return '<img class="pl-still" alt="" src="' + esc(m.imageKey) + '">';
      if (m.imageKey) {
        var cached = window.WBMedia && WBMedia.peek(m.imageKey);
        if (cached) return '<img class="pl-still" alt="" src="' + esc(cached) + '">';
        return '<span data-local-img="' + esc(m.imageKey) + '"></span>';
      }
    }
    return '';
  }
  function bindStillErrors(root) {
    Array.prototype.forEach.call(root.querySelectorAll('.pl-ci img[data-still]'), function (img) {
      function fail() { if (img.isConnected) img.remove(); }
      img.addEventListener('error', fail);
      if (img.complete && img.naturalWidth === 0) fail();
    });
  }
  // Prescription on a round row: "8 × 135 lb", or "12 reps" when the load is bodyweight.
  function rxText(ex) {
    var c = ex.modeConfig || {};
    var reps = '';
    if (c.repsType === 'number') reps = String(c.count);
    else if (c.repsType === 'range') reps = c.min + '\u2013' + c.max;
    var w = ex.weight || {};
    var weighted = w.unit !== 'bodyweight' && w.value != null;
    var weightBit = weighted ? w.value + ' ' + w.unit : '';
    function repsBit() {
      if (!reps) return '';
      if (c.repsType === 'number' && Number(c.count) === 1) return '1 rep';
      return reps + ' reps';
    }
    if (ex.mode === 'stopwatch') {
      if (c.lapsEnabled) return c.lapCount + (c.lapCount === 1 ? ' lap' : ' laps');
      return weightBit;
    }
    if (ex.mode === 'cardio') {
      var cardioBits = [];
      if (c.timeSec) cardioBits.push(M.fmtTime(c.timeSec));
      if (weightBit) cardioBits.push(weightBit);
      return cardioBits.join(' \u00b7 ');
    }
    if (c.repsType === 'static') {
      if ((ex.mode === 'timer' || ex.mode === 'intervals') && c.workSec) {
        if (weightBit) return M.fmtTime(c.workSec) + ' \u00b7 Hold \u00d7 ' + weightBit;
        return M.fmtTime(c.workSec) + ' hold';
      }
      return weightBit ? 'Hold \u00d7 ' + weightBit : 'Static hold';
    }
    if (ex.mode === 'reps') {
      if (reps && weightBit) return reps + ' \u00d7 ' + weightBit;
      return reps ? repsBit() : weightBit;
    }
    var bits = [];
    if (c.workSec) bits.push(M.fmtTime(c.workSec));
    if (reps && weightBit) bits.push(reps + ' \u00d7 ' + weightBit);
    else if (reps) bits.push(repsBit());
    else if (weightBit) bits.push(weightBit);
    return bits.join(' \u00b7 ');
  }
  // One step forward slides the vertical Next list. Any other jump settles immediately.
  // upnextSlide is only for the render that first paints the outgoing row.
  // upnextToken keeps the in-flight settle from touching a later render.
  function armSlide(prev, next) {
    if (S.upnextTimer) { clearTimeout(S.upnextTimer); S.upnextTimer = null; }
    S.upnextToken = null;
    if (prev != null && next === prev + 1) S.upnextSlide = { n: (S.upnextGen = (S.upnextGen || 0) + 1) };
    else S.upnextSlide = null;
  }
  // Info line under the title. "Current" while working, "Completed" only in a real rest.
  // Weight and reps stay in the steppers. Rest, when entered, sits on the right with no joiner.
  function metaHtml(i) {
    var ex = exOf(i), c = ex.modeConfig || {};
    if (ex.mode === 'cardio') {
      var cr = res(i);
      var liveMs = window.WBCardio ? WBCardio.activeMs(cr, cardioElapsedMs()) : 0;
      var liveTime = M.fmtTime(Math.floor(liveMs / 1000));
      var segN = (cr.segments || []).length + 1;
      return '<div class="pl-meta"><span>Current</span><span>Total time ' + esc(M.fmtTime(c.timeSec || 0)) + '</span><span id="cd-seg">Segment ' + segN + ' · ' + liveTime + '</span></div>';
    }
    if (ex.mode === 'stopwatch') return '';
    var showRest = ex.mode !== 'intervals' && isFinalInRound(i) && c.restSec > 0;
    var bits = [(S.phase === 'rest' && showRest) ? 'Completed' : 'Current'];
    if (c.repsType === 'static') bits.push('Static');
    if (ex.mode === 'intervals') {
      if (c.workSec) bits.push(M.fmtTime(c.workSec) + ' Interval');
    } else if (ex.mode === 'timer') {
      if (c.workSec != null) bits.push(M.fmtTime(c.workSec) + ' work');
    }
    var html = '<span>' + esc(bits.join(' \u00b7 ')) + '</span>';
    if (showRest) html += '<span class="pl-meta-rest">' + esc(M.fmtTime(c.restSec) + ' rest') + '</span>';
    return '<div class="pl-meta">' + html + '</div>';
  }
  function lastSetHtml() {
    return '<div class="pl-last"><span class="pl-last-tag">Last set</span> Finish workout after this set</div>';
  }
  function upnextRow(mi, showNext) {
    var e2 = exOf(mi), s2 = S.queue[mi], inSs = !!s2.groupId;
    var tag = showNext ? '<span class="pl-next' + (inSs ? '' : ' is-blue') + '">Next</span>' : '';
    return '<div class="pl-round-row' + (inSs ? ' in-ss' : '') + '"><span class="pl-of">' + s2.set + '/' + s2.of + '</span><span class="pl-round-name">' + esc(e2.name) + '</span>' + tag + '<span class="pl-rx">' + esc(rxText(e2)) + '</span></div>';
  }
  // Next 3 queue items. While sliding, the outgoing row stays on top with the Next tag.
  function agendaHtml(i) {
    var last = i >= S.queue.length - 1;
    var sliding = !!S.upnextSlide;
    var cardio = exOf(i).mode === 'cardio';
    if (last && !sliding) return cardio ? '' : '<div class="pl-agenda">' + lastSetHtml() + '</div>';
    var from = sliding ? i : i + 1;
    var end = Math.min(S.queue.length, from + (sliding ? 4 : 3));
    if (from >= end) return last && !cardio ? '<div class="pl-agenda">' + lastSetHtml() + '</div>' : '';
    var rows = '';
    for (var k = from; k < end; k++) rows += upnextRow(k, k === from);
    return '<div class="pl-agenda"><div class="pl-upnext"><div class="pl-upnext-track' + (sliding ? ' is-sliding' : '') + '">' + rows + '</div></div></div>';
  }
  function armUpnext() {
    if (!S || !S.upnextSlide) return;
    var track = S.root.querySelector('.pl-upnext-track.is-sliding');
    if (!track) { S.upnextSlide = null; return; }
    var token = S.upnextSlide;
    S.upnextToken = token;
    S.upnextSlide = null; // one paint per advance; a redraw must not replay this row
    if (S.upnextTimer) { clearTimeout(S.upnextTimer); S.upnextTimer = null; }
    track.style.transition = 'none';
    track.style.transform = 'translateY(0)';
    void track.offsetWidth;
    track.style.transition = 'transform .5s ease';
    track.style.transform = 'translateY(-44px)';
    function finish(ev) {
      if (!S || S.upnextToken !== token) return;
      if (ev && ev.target && ev.target !== track) return;
      if (ev && ev.propertyName && ev.propertyName !== 'transform') return;
      if (!track.isConnected) {
        S.upnextToken = null;
        if (S.upnextTimer) { clearTimeout(S.upnextTimer); S.upnextTimer = null; }
        return;
      }
      S.upnextToken = null;
      if (S.upnextTimer) { clearTimeout(S.upnextTimer); S.upnextTimer = null; }
      var box = S.root.querySelector('.pl-upnext-track');
      if (!box) return;
      var outgoing = box.querySelector('.pl-round-row');
      if (outgoing) outgoing.remove();
      box.style.transition = 'none';
      box.style.transform = 'none';
      box.classList.remove('is-sliding');
      var rows = box.querySelectorAll('.pl-round-row');
      if (!rows.length) {
        var frame = box.parentNode;
        var agenda = frame && frame.parentNode;
        if (frame) frame.remove();
        if (agenda && S.idx >= S.queue.length - 1 && exOf(S.idx).mode !== 'cardio' && !agenda.querySelector('.pl-last')) agenda.insertAdjacentHTML('beforeend', lastSetHtml());
        if (agenda && !agenda.children.length && agenda.parentNode) agenda.remove();
        return;
      }
      Array.prototype.forEach.call(box.querySelectorAll('.pl-next'), function (n) { n.remove(); });
      var row = rows[0];
      var tag = document.createElement('span');
      tag.className = 'pl-next' + (row.classList.contains('in-ss') ? '' : ' is-blue');
      tag.textContent = 'Next';
      var rx = row.querySelector('.pl-rx');
      if (rx) row.insertBefore(tag, rx); else row.appendChild(tag);
    }
    track.addEventListener('transitionend', finish);
    S.upnextTimer = setTimeout(function () { finish(); }, 520);
  }
  function previewTag() {
    if (S.track !== false) return '';
    return '<span class="tag" id="pv-not-tracked"><svg class="pl-eye" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>Preview, not tracked</span>';
  }
  function cardioStep(field, label, value, delta, deci, si) {
    var at = ' data-si="' + si + '"';
    return '<div class="pl-f"><span>' + esc(label) + '</span><div class="pl-step">' +
      '<button type="button" data-cd="' + field + '" data-d="-' + delta + '"' + at + ' aria-label="Decrease ' + esc(label) + '">−</button>' +
      '<input class="' + (deci ? 'cd-deci' : 'cd-int') + '" data-cd-in="' + field + '"' + at + ' inputmode="' + (deci ? 'decimal' : 'numeric') + '" aria-label="' + esc(label) + '" value="' + esc(value) + '" autocomplete="off" autocorrect="off" spellcheck="false">' +
      '<button type="button" data-cd="' + field + '" data-d="' + delta + '"' + at + ' aria-label="Increase ' + esc(label) + '">+</button></div></div>';
  }
  function cardioFieldsHtml(r, si) {
    var C = window.WBCardio, h = '';
    if (!C || !r) return h;
    if (r.paceOn) h += cardioStep('pace', 'Pace (' + (r.paceUnit === 'kph' ? 'kph' : 'mph') + ')', cardioShown(r, 'pace', C.formatPace(r.pace)), 0.5, true, si);
    if (r.rpeOn) h += cardioStep('rpe', 'RPE (1–10)', cardioShown(r, 'rpe', C.formatRpe(r.rpe)), 1, false, si);
    if (r.levelOn) h += cardioStep('level', C.kindLabel(r.levelKind), cardioShown(r, 'level', C.formatLevel(r.level)), 1, true, si);
    h += '<div class="cd-note">Live changes in the tracker<br>are listed as segments.</div>';
    return h;
  }
  function cardioSi(el) {
    if (el && el.getAttribute && el.getAttribute('data-si') != null && el.getAttribute('data-si') !== '') return +el.getAttribute('data-si');
    return S.idx;
  }
  // Shared-rest edits land on a Cardio that already finished. The live step is the other member.
  function sealedCardioEdit(si) {
    if (!S || si == null || si === S.idx || S.phase !== 'rest') return false;
    var ex = exOf(si);
    return !!(ex && ex.mode === 'cardio');
  }
  var cardioCommit = false;
  function cardioShown(r, field, formatted) {
    if (r.cardioDraft && r.cardioDraft[field] != null) return String(r.cardioDraft[field]);
    return formatted;
  }
  // Keystrokes stay a draft. The caret is not disturbed and no prefix is applied.
  function writeCardioInput(el) {
    if (!S || !el || !el.isConnected) return;
    var field = el.getAttribute('data-cd-in');
    if (!field) return;
    var r = res(cardioSi(el));
    if (!r.cardioDraft) r.cardioDraft = {};
    r.cardioDraft[field] = el.value;
  }
  function flushCardioDraft(andRender, si) {
    if (cardioCommit || !S || !window.WBCardio) return false;
    if (si == null) si = S.idx;
    var ex = exOf(si);
    if (!ex || ex.mode !== 'cardio') return false;
    var r = res(si);
    var active = document.activeElement;
    var activeField = '';
    if (active && active.getAttribute && S.root && S.root.contains(active) && cardioSi(active) === si) activeField = active.getAttribute('data-cd-in') || '';
    if (activeField) {
      if (!r.cardioDraft) r.cardioDraft = {};
      r.cardioDraft[activeField] = active.value;
    }
    var changed = false;
    var sealed = sealedCardioEdit(si);
    if (r.cardioDraft) {
      ['pace', 'level', 'rpe'].forEach(function (field) {
        if (r.cardioDraft[field] == null) return;
        var parsed = field === 'rpe' ? WBCardio.rpeValue(r.cardioDraft[field]) : WBCardio.tenth(r.cardioDraft[field]);
        if (!parsed.ok || parsed.value == null) return;
        var patch = {};
        patch[field] = parsed.value;
        cardioCommit = true;
        if (sealed ? WBCardio.reviseLast(r, patch) : WBCardio.applyLive(r, cardioElapsedMs(), patch, now())) changed = true;
        cardioCommit = false;
      });
      delete r.cardioDraft;
    }
    if (!sealed && r.adjustHold) WBCardio.endField(r, now());
    if (changed && andRender) render();
    return changed;
  }
  function commitCardioInput(el, andRender) {
    if (!S || !el || !window.WBCardio || !el.isConnected) return;
    var field = el.getAttribute('data-cd-in');
    if (!field) return;
    var si = cardioSi(el);
    var r = res(si);
    if (!r.cardioDraft) r.cardioDraft = {};
    r.cardioDraft[field] = el.value;
    var changed = flushCardioDraft(false, si);
    if (andRender === false) return;
    function show() {
      if (!el.isConnected) return;
      el.value = field === 'pace' ? WBCardio.formatPace(r.pace) : field === 'level' ? WBCardio.formatLevel(r.level) : WBCardio.formatRpe(r.rpe);
    }
    if (changed) render();
    else show();
  }
  // Rest is about to close. Save a focused or drafted Cardio field with the blur path
  // while the boxes are still on screen. One pass; a later blur of the same fields is ignored.
  function commitSharedRestCardio() {
    if (!S || S.phase !== 'rest' || !S.root || S.restCardioLock) return;
    S.restCardioLock = true;
    var pending = [];
    Array.prototype.forEach.call(S.root.querySelectorAll('[data-cd-in]'), function (el) {
      var field = el.getAttribute('data-cd-in');
      var si = cardioSi(el);
      var drafted = S.results[si] && S.results[si].cardioDraft && field && S.results[si].cardioDraft[field] != null;
      if (document.activeElement === el || drafted) pending.push(el);
    });
    pending.forEach(function (el) { commitCardioInput(el, false); });
  }
  function releaseRestCardioLock() {
    if (S) S.restCardioLock = false;
  }
  function adjustCardio(field, delta, si) {
    if (!S || !window.WBCardio) return;
    if (si == null) si = S.idx;
    var input = S.root.querySelector('[data-cd-in="' + field + '"][data-si="' + si + '"]');
    if (!input) input = S.root.querySelector('[data-cd-in="' + field + '"]');
    if (input) commitCardioInput(input);
    if (!S) return;
    var r = res(si);
    var patch = {};
    if (field === 'pace') patch.pace = WBCardio.stepPace(r.pace, delta);
    else if (field === 'level') patch.level = WBCardio.stepLevel(r.level, delta);
    else patch.rpe = WBCardio.stepRpe(r.rpe, delta);
    if (sealedCardioEdit(si)) WBCardio.reviseLast(r, patch);
    else WBCardio.applyLive(r, cardioElapsedMs(), patch, now());
    render();
  }
  function renderCardio() {
    var i = S.idx, st = S.queue[i], ex = exOf(i), r = res(i), C = window.WBCardio;
    var ms = C ? C.activeMs(r, cardioElapsedMs()) : 0;
    var liveTime = M.fmtTime(Math.floor(ms / 1000));
    var n = (r.segments || []).length + 1;
    var h = '<div class="pl cd"><div class="pl-stage">' + carouselHtml(i) + '<div class="pl-main">';
    h += '<div class="pl-screen" data-p="primary" role="button" aria-label="' + esc(primaryLabel(ex)) + '">';
    h += '<div class="pl-hint" id="cd-tap">' + (hint(ex) ? '<span class="pl-hint-t">' + esc(hint(ex)) + '</span>' : '') + '</div>';
    h += '<div class="pl-media" aria-hidden="true">' + playerMedia(ex) + '</div>';
    h += '<div class="pl-top"><span class="pl-chip">Cardio</span>' + (st.groupId ? '<span class="pl-chip ss">Superset</span>' : '') + '</div>' + previewTag();
    h += '<div class="pl-ro" id="ro">' + readout() + '</div>';
    h += '<div class="pl-bar"><i id="pg"></i></div></div>';
    h += '<div class="pl-info"><div class="pl-name">' + esc(ex.name) + '</div>' + metaHtml(i) + '</div>';
    h += '</div></div>';
    var cdStatus = r.logged ? '<span class="pl-ok">✓ Logged</span>' : (S.track === false ? '<span class="pl-untracked">Not tracked</span>' : '<span class="mute">Tracking</span>');
    var round = st.of > 1 ? ' · ' + st.set + '/' + st.of : '';
    h += '<div class="cd-controls pl-track"><div class="pl-th"><span><b>' + esc(ex.name) + '</b>' + round + '</span>' + cdStatus + '</div><div class="pl-fields">';
    h += cardioFieldsHtml(r, i);
    h += '</div></div>';
    h += agendaHtml(i);
    h += '<div class="cd-sofar"><div class="cd-kicker">Segments so far</div><div id="cd-list">';
    (r.segments || []).forEach(function (seg, si) {
      h += '<div class="cd-row"><span class="cd-n">' + (si + 1) + '</span><span class="cd-time">' + M.fmtTime(Math.floor((seg.ms || 0) / 1000)) + '</span><span class="cd-detail">' + esc(C.detail(seg)) + '</span></div>';
    });
    h += '<div class="cd-row is-now"><span class="cd-n">' + n + '</span><span class="cd-time"><b id="cd-now">' + liveTime + '</b> · <b class="cd-now-word">now</b></span><span class="cd-detail">' + esc(C.detail({
      pace: r.paceOn ? r.pace : null, paceUnit: r.paceUnit,
      level: r.levelOn ? r.level : null, levelKind: r.levelKind,
      rpe: r.rpeOn ? r.rpe : null
    })) + '</span></div>';
    h += '</div></div>';
    h += '<button class="pl-endw" data-p="end">End workout</button></div>';
    if (S.prompt) h += '<div class="pl-modal"><div class="card"><h3>Workout complete</h3><p class="mute">' + (S.track === false ? 'This preview is not tracked. Nothing will be saved.' : 'End the workout now, or keep editing your logged sets.') + '</p><button class="pri" data-p="endnow">End workout</button><button data-p="keep">Keep editing</button></div></div>';
    S.root.innerHTML = h;
    if (window.WBMedia) WBMedia.bind(S.root);
    bindStillErrors(S.root);
    var car = S.root.querySelector('.pl-car'), cu = car && car.querySelector('.cur');
    if (cu) car.scrollLeft += cu.getBoundingClientRect().left - car.getBoundingClientRect().left - 12;
    armUpnext();
    tick(true);
  }
  function carouselHtml(i) {
    var mixedSw = S.w.items.some(function (it) { return it.mode === 'stopwatch'; }) && S.w.items.some(function (it) { return it.mode !== 'stopwatch'; });
    var carHead = mixedSw ? 'Steps' : (S.w.items.some(function (it) { return it.mode === 'stopwatch'; }) ? 'Attempts' : 'Sets');
    var carHtml = '<div class="pl-car" aria-label="All ' + carHead.toLowerCase() + '">';
    for (var j = 0; j < S.queue.length; j++) {
      var q = S.queue[j], e2 = exOf(j), lg = S.results[j] && S.results[j].logged;
      var linked = j > 0 && q.groupId && S.queue[j - 1].groupId === q.groupId && S.queue[j - 1].set === q.set;
      if (linked) carHtml += '<div class="pl-chain" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" d="M9 17H7A5 5 0 0 1 7 7h2"/><path fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" d="M15 7h2a5 5 0 1 1 0 10h-2"/><path fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" d="M8 12h8"/></svg></div>';
      var sub = e2.mode === 'stopwatch' ? 'Attempt ' + q.set + '/' + q.of : (e2.mode === 'cardio' ? 'Cardio ' + q.set + '/' + q.of : (e2.mode === 'intervals' ? 'Interval ' + q.set + '/' + q.of : 'Set ' + q.set + '/' + q.of));
      var upcoming = j === i + 1;
      carHtml += '<button class="pl-ci' + (j === i ? ' cur' : '') + (lg ? ' done' : '') + '" data-sel="' + j + '" aria-label="' + esc(e2.name) + '"' + (j === i ? ' aria-current="true"' : '') + '>' +
        '<span class="pl-set">' + esc(sub) + '</span><span class="pl-stillbox">' +
        (lg ? '<i class="pl-ck">✓</i>' : '') + (upcoming ? '<span class="pl-tile-next">Next</span>' : '') + '<span class="pl-tile-name">' + esc(e2.name) + '</span><span class="pl-frame">' + carouselMedia(e2) + '</span></span></button>';
    }
    carHtml += '</div>';
    return carHtml;
  }
  function render() {
    var i = S.idx, st = S.queue[i], ex = exOf(i), c = ex.modeConfig, r = res(i);
    if (ex.mode === 'cardio') return renderCardio();
    var chip = statusChip(ex);
    var repsTag = ex.mode === 'reps' && c.repsType !== 'static' && chip === repsBubble(ex);
    var showRO = S.phase === 'rest' || !(ex.mode === 'reps' && c.repsType !== 'static');
    var h = '<div class="pl">';
    // stage: visual screen + side carousel. Stopwatch taps live on .pl-go.
    // The stopwatch window is the clock only. Photos and demos stay on the carousel tile.
    var mems = roundMembers(i), sw = ex.mode === 'stopwatch', resting = S.phase === 'rest';
    if (S.weightEdit != null) {
      var editShown = (resting && st.groupId && mems.length > 1) ? mems : [i];
      if (editShown.indexOf(S.weightEdit) < 0) S.weightEdit = null;
    }
    var interval = ex.mode === 'intervals';
    var timedWork = S.phase === 'work' && (ex.mode === 'timer' || ex.mode === 'intervals'); // countdown only; stopwatch and holds still count up
    var choose = !sw && pausedIntervalWork(); // Skip and Resume are the controls; the window is not a second Resume button
    var carHtml = carouselHtml(i);
    h += '<div class="pl-stage">' + carHtml + '<div class="pl-main"><div class="pl-screen ' + (resting ? 'is-rest' : '') + (timedWork ? ' is-work' : '') + (sw ? ' is-static' : '') + (choose ? ' is-choose' : '') + (interval ? ' is-interval' : '') + '"' + (sw || choose ? '' : ' data-p="primary" role="button" aria-label="' + esc(primaryLabel(ex)) + '"') + '>' + (sw ? '' : '<div class="pl-hint">' + (hint(ex) ? '<span class="pl-hint-t">' + esc(hint(ex)) + '</span>' : '') + '</div>') +
      (resting || sw ? '' : '<div class="pl-media" aria-hidden="true">' + playerMedia(ex) + '</div>') +
      (resting ? '<div class="pl-rest-veil" id="rest-veil" aria-hidden="true"></div>' : '') +
      '<div class="pl-top">' + (repsTag ? '' : '<span class="pl-chip">' + esc(chip) + '</span>') + (st.groupId ? '<span class="pl-chip ss">Superset</span>' : '') + '</div>' + previewTag() +
      (showRO ? '<div class="pl-ro" id="ro">' + readout() + '</div>' : '');
    if (!sw && pausedIntervalWork()) h += pausedWorkControls();
    h += '<div class="pl-bar"><i id="pg"></i></div></div>'; // end screen
    if (!sw) h += '<div class="pl-info"><div class="pl-name">' + esc(ex.name) + '</div>' + metaHtml(i) + '</div>';
    h += '</div></div>'; // end pl-main + stage
    if (sw) h += '<button class="pl-go" data-p="primary">' + esc(primaryLabel(ex)) + '</button>';
    // tracking bar — during a shared superset rest, stack every round member's fields
    function trackBlock(mi) {
      var exT = exOf(mi), stT = S.queue[mi], rT = res(mi), out = '';
      if (exT.mode === 'cardio') {
        var roundBit = stT.of > 1 ? ' · ' + stT.set + '/' + stT.of : '';
        var unstarted = cardioUnstarted(rT);
        var cdStatus = rT.logged ? '<span class="pl-ok">✓ Logged</span>' : ((S.track === false || unstarted) ? '<span class="pl-untracked">Not tracked</span>' : '<span class="mute">Tracking</span>');
        out += '<div class="pl-th"><span><b>' + esc(exT.name) + '</b>' + roundBit + '</span>' + cdStatus + '</div>';
        out += '<div class="pl-fields">' + cardioFieldsHtml(rT, mi) + '</div>';
        return out;
      }
      var phrase = exT.mode === 'stopwatch' ? 'Attempt' : (stT.set + '/' + stT.of);
      var status = rT.logged ? '<span class="pl-ok">✓ Logged</span>' : (S.track === false ? '<span class="pl-untracked">Not tracked</span>' : '<span class="mute">Tracking</span>');
      out += '<div class="pl-th"><span><b>' + esc(exT.name) + '</b> · ' + phrase + '</span>' + status + '</div>';
      out += '<div class="pl-fields">';
      if (rT.reps !== undefined) out += stepper('reps', 'Reps', rT.reps, 1, mi);
      if (rT.holdSec !== undefined) out += stepper('holdSec', 'Hold (s)', rT.holdSec, 5, mi);
      if (rT.rounds !== undefined) out += stepper('rounds', 'Rounds', rT.rounds, 1, mi);
      if (rT.workSec !== undefined) out += stepper('workSec', exT.mode === 'intervals' ? 'Interval (s)' : 'Work (s)', rT.workSec, 5, mi);
      if (exT.mode === 'stopwatch') out += stopwatchWeight(rT, mi);
      else if (rT.unit !== 'bodyweight') out += stepper('weight', 'Weight (' + rT.unit + ')', rT.weight, rT.unit === 'kg' ? 2.5 : 5, mi);
      else out += '<div class="pl-f"><span>Weight</span><div class="pl-bw">Bodyweight</div></div>';
      out += '</div>';
      if (rT.laps && rT.laps.length) out += '<div class="pl-laps">' + rT.laps.map(function (l, k) { return '<span><b>Lap ' + (k + 1) + '</b> ' + M.formatStopwatch(l.lapMs) + ' <i>' + M.formatStopwatch(l.totalMs) + '</i></span>'; }).join('') + '</div>';
      out += eventRowsHtml(exT, rT, mi);
      return out;
    }
    h += '<div class="pl-track">';
    if (S.phase === 'rest' && st.groupId && mems.length > 1) mems.forEach(function (mi) { h += '<div class="pl-track-g' + (exOf(mi).mode === 'cardio' ? ' cd' : '') + '">' + trackBlock(mi) + '</div>'; });
    else h += trackBlock(i);
    h += '</div>';
    h += agendaHtml(i);
    if (resting && st.groupId && mems.length > 1) h += restSegmentsHtml(mems);
    // Workout list: name and notes only. Tapping a row does not change the exercise.
    h += '<div class="pl-list"><div class="pl-car-h">Workout</div>';
    S.w.items.forEach(function (it) {
      var note = String(it.notes || ''), canNote = note.trim().length > 0, noteOpen = !!(canNote && S.notesOpen && S.notesOpen[it.id]);
      h += '<div class="pl-li"><div class="pl-li-top"><b>' + esc(it.name) + '</b>' +
        '<button type="button" class="pl-notes-btn" data-notes="' + esc(it.id) + '"' + (canNote ? '' : ' disabled title="No notes" aria-label="No notes"') +
        ' aria-expanded="' + (noteOpen ? 'true' : 'false') + '">Notes</button></div>' +
        (noteOpen ? '<div class="pl-notes">' + esc(note) + '</div>' : '') + '</div>';
    });
    h += '</div><button class="pl-endw" data-p="end">End workout</button></div>';
    if (S.prompt) h += '<div class="pl-modal"><div class="card"><h3>Workout complete</h3><p class="mute">' + (S.track === false ? 'This preview is not tracked. Nothing will be saved.' : 'End the workout now, or keep editing your logged sets.') + '</p><button class="pri" data-p="endnow">End workout</button><button data-p="keep">Keep editing</button></div></div>';
    S.root.innerHTML = h;
    if (window.WBMedia) WBMedia.bind(S.root);
    bindStillErrors(S.root);
    var car = S.root.querySelector('.pl-car'), cu = car.querySelector('.cur');
    if (cu) car.scrollLeft += cu.getBoundingClientRect().left - car.getBoundingClientRect().left - 12; // keep current in view
    armUpnext();
    tick(true);
  }
  function restSegmentsHtml(mems) {
    var C = window.WBCardio;
    if (!C) return '';
    var cardios = [];
    mems.forEach(function (mi) {
      if (exOf(mi).mode !== 'cardio') return;
      if (!(res(mi).segments && res(mi).segments.length)) return;
      cardios.push(mi);
    });
    var named = cardios.length > 1, html = '';
    cardios.forEach(function (mi) {
      var exT = exOf(mi), rT = res(mi);
      html += '<div class="cd-sofar"><div class="cd-kicker">' + esc(named ? 'Segments so far · ' + exT.name : 'Segments so far') + '</div>';
      (rT.segments || []).forEach(function (seg, n) {
        html += '<div class="cd-row"><span class="cd-n">' + (n + 1) + '</span><span class="cd-time">' + M.fmtTime(Math.floor((seg.ms || 0) / 1000)) + '</span><span class="cd-detail">' + esc(C.detail(seg)) + '</span></div>';
      });
      html += '</div>';
    });
    return html;
  }
  function eventSummaryHtml(r) {
    var ex = S.w.items.filter(function (x) { return x.id === r.exerciseId; })[0];
    var laps = r.laps ? r.laps.length : 0;
    var evs = (ex && ex.modeConfig && ex.modeConfig.events || []).filter(function (ev) { return ev.lap <= laps; });
    if (!evs.length) return '';
    return '<div class="pl-events sm">' + evs.map(function (ev) {
      var mark = r.eventResults && r.eventResults[ev.lap];
      var pf = mark === 'pass' ? 'Pass' : mark === 'fail' ? 'Fail' : '';
      return '<div class="pl-ev"><span>Lap ' + ev.lap + ' \u201c' + esc(ev.name) + '\u201d' + (pf ? ' ' + pf : '') + '</span></div>';
    }).join('') + '</div>';
  }
  function eventRowsHtml(ex, r, si) {
    var laps = r.laps ? r.laps.length : 0;
    var evs = (ex.modeConfig && ex.modeConfig.events || []).filter(function (ev) { return ev.lap <= laps; });
    if (!evs.length) return '';
    return '<div class="pl-events">' + evs.map(function (ev) {
      var mark = r.eventResults && r.eventResults[ev.lap];
      function btn(kind, label) {
        return '<button type="button" data-pf="' + kind + '" data-lap="' + ev.lap + '" data-si="' + si + '"' + (mark === kind ? ' class="on"' : '') + '>' + label + '</button>';
      }
      return '<div class="pl-ev"><span>Lap ' + ev.lap + ' \u201c' + esc(ev.name) + '\u201d</span><div class="pl-pf">' + btn('pass', 'Pass') + btn('fail', 'Fail') + '</div></div>';
    }).join('') + '</div>';
  }
  function svgIcon(path) {
    return '<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path fill="currentColor" d="' + path + '"/></svg>';
  }
  // Inside the media window, in the same overlay band as the hint. Stopwatch keeps .pl-go.
  function pausedWorkControls() {
    return '<div class="pl-paused"><button type="button" class="pl-resume" data-p="resume" aria-label="Resume">' + svgIcon('M8 5v14l11-7z') + '</button>' +
      '<button type="button" class="pl-skip" data-p="skipset" aria-label="Skip">' + svgIcon('M5 5v14l9-7-9-7zm11 0h3v14h-3z') + '</button></div>';
  }
  function hint(ex) {
    if (ex.mode === 'cardio') {
      if (S.phase === 'ready') return 'Tap to start';
      return S.running ? 'Tap to pause' : 'Tap to resume';
    }
    if (pausedIntervalWork()) return '';
    var l = primaryLabel(ex);
    if (S.phase === 'rest') return 'Tap to Skip';
    if (res(S.idx).logged && (S.phase === 'ready' || (S.phase === 'work' && !S.running && ex.mode === 'reps'))) return 'Logged · tap to redo';
    if (S.idx >= S.queue.length - 1 && ex.mode === 'reps' && !(ex.modeConfig && ex.modeConfig.repsType === 'static' && S.phase === 'ready') && (S.phase === 'work' || S.phase === 'ready') && !S.running)
      return 'Tap to finish';
    if (ex.mode === 'reps' && S.queue[S.idx].groupId && !isFinalInRound(S.idx) && (S.phase === 'work' || S.phase === 'ready') && !S.running)
      return 'Tap for next'; // no rest on non-final SS member
    return S.running ? '' : 'Tap to ' + l.charAt(0).toLowerCase() + l.slice(1);
  }
  function flash(icon) {
    var sc = S.root.querySelector('.pl-screen'); if (!sc) return;
    var f = document.createElement('div'); f.className = 'pl-flash'; f.textContent = icon; sc.appendChild(f);
    setTimeout(function () { f.remove(); }, 700);
  }
  function readout() {
    var d = phaseDur(), el = elapsed(), ex = exOf(S.idx);
    if (ex.mode === 'stopwatch') return M.formatStopwatch(el); // hundredths stay on the stopwatch only
    if (d == null && S.phase === 'ready' && ex.mode === 'cardio') return M.fmtTime(ex.modeConfig.timeSec || 0);
    if (d == null && S.phase === 'ready' && (ex.mode === 'intervals' || ex.mode === 'timer')) return M.fmtTime(ex.modeConfig.workSec);
    // Count-up holds and finished screens use the countdown shape. Logging still uses the elapsed milliseconds.
    if (d == null) return M.fmtTime(Math.floor(Math.max(0, el) / 1000));
    return M.fmtTime(Math.ceil(Math.max(0, d - el) / 1000));
  }
  function tick(once) {
    if (!S || S.done) return;
    var d = phaseDur();
    if (S.running && d != null && elapsed() >= d) {
      playDueTones(); // go / done on the same frame the next timer appears
      cueRestEnd(); // double beep at zero when the schedule does not already play one
      var over = elapsed() - d; S.running = false; phaseEnd(over);
    } else {
      var ro = document.getElementById('ro'), pg = document.getElementById('pg'), veil = document.getElementById('rest-veil');
      if (ro) ro.textContent = readout();
      if (pg) pg.style.width = (d ? Math.min(100, elapsed() / d * 100) : 0) + '%';
      var cdNow = document.getElementById('cd-now'), cdSeg = document.getElementById('cd-seg');
      if ((cdNow || cdSeg) && window.WBCardio && exOf(S.idx).mode === 'cardio') {
        var liveMs = WBCardio.activeMs(res(S.idx), cardioElapsedMs());
        var liveText = M.fmtTime(Math.floor(liveMs / 1000));
        var liveN = (res(S.idx).segments || []).length + 1;
        if (cdNow) cdNow.textContent = liveText;
        if (cdSeg) cdSeg.textContent = 'Segment ' + liveN + ' · ' + liveText;
      }
      // Same clock as the rest countdown: full cover at the start, gone at zero, frozen while paused.
      if (veil) veil.style.width = (d ? Math.max(0, 1 - Math.min(1, elapsed() / d)) * 100 : 0) + '%';
      playDueTones(); // countdown ticks share this frame's visible second
      cueRestTicks();
    }
    if (!once && S && !S.done) S.raf = requestAnimationFrame(function () { tick(); });
  }

  // ---------- events ----------
  function onClick(e) {
    var closeWeight = false;
    if (S && S.weightEdit != null) {
      var edit = S.root.querySelector('.pl-sw-weight-edit');
      if (!edit || !edit.contains(e.target)) { S.weightEdit = null; closeWeight = true; }
    }
    if (closeWeight) setTimeout(function () {
      if (!S || S.weightEdit != null || !S.root) return;
      if (S.root.querySelector('.pl-sw-weight-edit')) render();
    }, 0);
    var b = e.target.closest('button,[data-p]'); if (!b || b.disabled) return;
    if (b.dataset.cd) { adjustCardio(b.dataset.cd, Number(b.dataset.d), b.dataset.si != null && b.dataset.si !== '' ? +b.dataset.si : S.idx); return; }
    if (b.dataset.pf) { // stopwatch event pass/fail — does not touch the clock or lap times
      var si = b.dataset.si != null ? +b.dataset.si : S.idx, rr = res(si);
      rr.eventResults = rr.eventResults || {};
      rr.eventResults[+b.dataset.lap] = b.dataset.pf;
      var box = b.parentNode;
      Array.prototype.forEach.call(box.querySelectorAll('button'), function (btn) { btn.classList.toggle('on', btn === b); });
      return;
    }
    if (b.dataset.notes != null) { // workout-list notes only — does not move the workout
      var nk = b.dataset.notes;
      S.notesOpen = S.notesOpen || {};
      S.notesOpen[nk] = !S.notesOpen[nk];
      return render();
    }
    if (b.dataset.sel) return select(+b.dataset.sel);
    if (b.dataset.wedit != null) {
      var wsi = b.dataset.si != null ? +b.dataset.si : S.idx;
      if (res(wsi).unit === 'bodyweight') return;
      S.weightEdit = wsi;
      render();
      var winp = S.root.querySelector('.pl-sw-weight-edit [data-f="weight"]');
      if (winp) { winp.focus(); try { winp.select(); } catch (err) {} }
      return;
    }
    if (b.dataset.st) { var f = b.dataset.st, si = b.dataset.si != null ? +b.dataset.si : S.idx, r = res(si); r[f] = Math.max(0, Math.round(((+r[f] || 0) + +b.dataset.d) * 10) / 10); var inp = S.root.querySelector('[data-f="' + f + '"]' + (b.dataset.si != null ? '[data-si="' + si + '"]' : '')); if (inp) inp.value = r[f]; return; }
    var a = b.dataset.p;
      if (a === 'primary') {
      var was = S.running;
      primary();
      if (S) {
        var done = S.flashDone; S.flashDone = false;
        var quiet = S.noFlash; S.noFlash = false;
        if (!S.done && !quiet) flash(done ? '✓' : S.running && !was ? '▶' : !S.running && was ? '❚❚' : '✓');
      }
    }
    else if (a === 'resume') {
      ensureAudio();
      var wasRun = S.running;
      togglePause();
      if (S && !S.done) flash(!wasRun && S.running ? '▶' : '❚❚');
    }
    else if (a === 'skipset') {
      ensureAudio();
      skipPausedWork();
      if (S && !S.done) flash('✓');
    }
    else if (a === 'end') api.requestEnd();
    else if (a === 'endnow') finish();
    else if (a === 'keep') { S.prompt = false; render(); }
    else if (a === 'note-dismiss') {
      var note = document.getElementById('unscheduled-note');
      if (note && note.parentNode) note.parentNode.removeChild(note);
    }
    else if (a === 'note-message') {
      var trainer = S && S.noteTrainer;
      var goNote = S && S.reschedule && S.reschedule.go;
      if (trainer && typeof goNote === 'function') goNote('#/messages/' + encodeURIComponent(trainer));
    }
    else if (a === 'exit') S.onExit();
  }
  function onInput(e) {
    if (e.target.getAttribute && e.target.getAttribute('data-cd-in')) { writeCardioInput(e.target); return; }
    var f = e.target.dataset.f; if (!f) return; var si = e.target.dataset.si != null ? +e.target.dataset.si : S.idx, v = M.num(e.target.value); res(si)[f] = v === null || isNaN(v) ? null : Math.max(0, v);
  }
  function onCardioFocusIn(ev) {
    var t = ev.target;
    if (!t || !t.getAttribute || !t.getAttribute('data-cd-in') || !S || !window.WBCardio) return;
    var si = cardioSi(t);
    if (sealedCardioEdit(si) || si !== S.idx) return;
    var ex = exOf(si);
    if (!ex || ex.mode !== 'cardio') return;
    WBCardio.beginField(res(si), cardioElapsedMs(), now());
  }
  function onCardioFocusOut(ev) {
    if (S && S.restCardioLock) return;
    var t = ev.target;
    if (!t || !t.hasAttribute || !t.hasAttribute('data-cd-in')) return;
    commitCardioInput(t);
  }
  function bindCardioFocus(root, removeOnly) {
    if (!root) return;
    root.removeEventListener('focusin', onCardioFocusIn);
    root.removeEventListener('focusout', onCardioFocusOut);
    if (removeOnly) return;
    root.addEventListener('focusin', onCardioFocusIn);
    root.addEventListener('focusout', onCardioFocusOut);
  }

  var boundRoot = null;
  function releaseRoot(root) {
    if (!root) return;
    root.onclick = null;
    root.oninput = null;
    root.onchange = null;
    root.onkeydown = null;
    root.onmousedown = null;
    bindCardioFocus(root, true);
  }

  var api = {
    mount: function (root, w, data, persist, onExit, opts) {
      var play = M.withoutStopwatch ? M.withoutStopwatch(w) : w;
      boundRoot = root;
      if (!play || !play.items || !play.items.length) {
        S = null;
        window.__wbPlayer = null;
        document.body.classList.add('playing');
        root.innerHTML = '<div class="empty" id="play-empty">Nothing to run in this workout.</div><div class="dock"><div class="inner"><button type="button" class="pri" data-p="exit">Back</button></div></div>';
        root.onclick = function (e) {
          if (e.target.closest('[data-p=exit]') && onExit) onExit();
        };
        return;
      }
      S = { root: root, w: play, data: data, persist: persist, onExit: onExit, queue: M.buildPlayQueue(play), results: {}, startedAt: Date.now(), acc: 0, running: false, nodes: [], track: !(opts && opts.track === false), programId: opts && opts.programId || null, reschedule: opts && opts.reschedule || null };
      document.body.classList.add('playing');
      root.onclick = onClick; root.oninput = onInput; root.onchange = onInput;
      // Chrome does not call the onfocusin / onfocusout properties. Listeners do.
      bindCardioFocus(root);
      root.onkeydown = function (ev) {
        var t = ev.target;
        if (!t || !t.hasAttribute || !t.hasAttribute('data-cd-in') || ev.key !== 'Enter') return;
        ev.preventDefault();
        t.blur();
      };
      root.onmousedown = function (ev) {
        var step = ev.target && ev.target.closest && ev.target.closest('[data-cd]');
        if (step) ev.preventDefault();
      };
      document.addEventListener('visibilitychange', onVis);
      enterStep(0); tick();
      window.__wbPlayer = S; // for tests / debugging
    },
    toneSchedule: toneSchedule,
    step: function () { if (S) tick(true); },
    redraw: function () { if (S) render(); },
    selectStep: function (i) { if (S && i >= 0 && i < S.queue.length) select(i); },
    unmount: function () {
      var root = (S && S.root) || boundRoot;
      if (!S && !boundRoot) return;
      if (S) {
        stopTones();
        cancelAnimationFrame(S.raf);
        if (S.upnextTimer) clearTimeout(S.upnextTimer);
        S.running = false;
        S.done = null;
        document.removeEventListener('visibilitychange', onVis);
        WBClock.unlockScreen();
      }
      releaseRoot(root);
      boundRoot = null;
      S = null;
      window.__wbPlayer = null;
    },
    requestEnd: function () {
      if (!S) return; if (S.done) return S.onExit();
      if (S.track === false) {
        if (confirm('Leave this workout? Nothing is tracked.')) {
          if (S.phase === 'rest') commitSharedRestCardio();
          S.onExit();
          releaseRestCardioLock();
        }
        return;
      }
      if (confirm('End workout? Logged sets will be saved.')) finish();
    },
    mediaHtml: playerMedia
  };
  window.WBPlayer = api;
})();
