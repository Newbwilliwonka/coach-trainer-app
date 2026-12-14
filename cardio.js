/* Cardio exercise config, live segments, and the history/dashboard read of them.
   Browser: window.WBCardio. Node: require.
   Segment logs are packed into the lap and event JSON columns workout sets already store.
   The set is saved as mode "timer" so the current tracking save accepts it.
   A "wb.cardio" event name marks the row so history and the dashboard can tell it apart. */
(function (root) {
  'use strict';
  var MARK = 'wb.cardio ';
  var PLAN_LAP = 1000;
  var MAX_SEGMENTS = 98;
  var PACE_LABELS = ['Under 4.0', '4.0 – 5.9', '6.0 – 7.9', '8.0 and up'];
  var LEVEL_LABELS = ['0 – 1', '2 – 3', '4 – 5', '6 and up'];
  var RPE_LABELS = ['1 – 3 · easy', '4 – 6 · moderate', '7 – 8 · hard', '9 – 10 · max'];

  function num(v) {
    if (v == null || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function round1(n) {
    return Math.round(Number(n) * 10) / 10;
  }
  function clampTenth(n) {
    var r = round1(n);
    if (!isFinite(r) || r < 0) return 0;
    if (r > 99.9) return 99.9;
    return r;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(sec) {
    sec = Math.max(0, Math.round(num(sec) || 0));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }
  function looseClock(sec) {
    sec = Math.max(0, Math.floor(num(sec) || 0));
    return Math.floor(sec / 60) + ':' + pad2(sec % 60);
  }
  function minutesOf(sec) {
    return Math.max(0, Math.round((num(sec) || 0) / 60));
  }
  function paceUnit(unit) { return unit === 'kph' ? 'kph' : 'mph'; }
  function levelKind(kind) {
    return kind === 'level' || kind === 'resistance' ? kind : 'incline';
  }
  function kindLabel(kind) {
    kind = levelKind(kind);
    if (kind === 'level') return 'Level';
    if (kind === 'resistance') return 'Resistance';
    return 'Incline';
  }
  function formatPace(value) {
    var n = num(value);
    if (n == null) return '';
    return clampTenth(n).toFixed(1);
  }
  function formatLevel(value) {
    var n = num(value);
    if (n == null) return '';
    var r = clampTenth(n);
    if (Math.abs(r - Math.round(r)) < 0.001) return String(Math.round(r));
    return r.toFixed(1);
  }
  function formatRpe(value) {
    var n = num(value);
    if (n == null) return '';
    return String(Math.round(n));
  }
  function tenth(raw) {
    var s = String(raw == null ? '' : raw).replace(/^\s+|\s+$/g, '');
    if (!s) return { ok: true, value: null };
    if (!/^\d{1,2}(\.\d)?$/.test(s)) return { ok: false, value: null };
    var n = clampTenth(s);
    if (Number(s) > 99.9) return { ok: false, value: null };
    return { ok: true, value: n };
  }
  function rpeValue(raw) {
    var s = String(raw == null ? '' : raw).replace(/^\s+|\s+$/g, '');
    if (!s) return { ok: true, value: null };
    if (!/^\d{1,2}$/.test(s)) return { ok: false, value: null };
    var n = Number(s);
    if (n < 1 || n > 10) return { ok: false, value: null };
    return { ok: true, value: n };
  }
  function stepPace(value, delta) {
    var base = num(value);
    return clampTenth((base == null ? 0 : base) + Number(delta || 0));
  }
  function stepLevel(value, delta) {
    var base = num(value);
    return clampTenth((base == null ? 0 : base) + Number(delta || 0));
  }
  function stepRpe(value, delta) {
    var base = num(value);
    var next = Math.round((base == null ? 1 : base) + Number(delta || 0));
    if (next < 1) return 1;
    if (next > 10) return 10;
    return next;
  }
  function samePace(a, b) {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    return formatPace(a) === formatPace(b);
  }
  function sameLevel(a, b) {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    return formatLevel(a) === formatLevel(b);
  }

  function liveState(config) {
    config = config || {};
    var pace = num(config.pace);
    var level = num(config.level);
    var rpe = num(config.rpe);
    return {
      segments: [],
      paceOn: pace != null,
      levelOn: level != null,
      rpeOn: rpe != null,
      pace: pace == null ? null : clampTenth(pace),
      paceUnit: paceUnit(config.paceUnit),
      level: level == null ? null : clampTenth(level),
      levelKind: levelKind(config.levelKind),
      rpe: rpe == null ? null : Math.max(1, Math.min(10, Math.round(rpe)))
    };
  }
  function snap(state, ms) {
    return {
      ms: Math.max(0, ms),
      pace: state.paceOn ? state.pace : null,
      paceUnit: paceUnit(state.paceUnit),
      level: state.levelOn ? state.level : null,
      levelKind: levelKind(state.levelKind),
      rpe: state.rpeOn ? state.rpe : null
    };
  }
  function usedMs(state) {
    var used = 0;
    (state && state.segments || []).forEach(function (seg) { used += num(seg && seg.ms) || 0; });
    return used;
  }
  function activeMs(state, elapsedMs) {
    // clockBase is the sealed time already on the result when this countdown
    // started. Re-entering a step resets elapsed to 0; without the base, that
    // new time is smaller than the old segments and nothing new is recorded.
    var base = state && num(state.clockBase);
    if (base == null) base = 0;
    return Math.max(0, (num(elapsedMs) || 0) - (usedMs(state) - base));
  }
  function noteClock(state) {
    if (!state) return state;
    state.clockBase = usedMs(state);
    delete state.adjustAt;
    delete state.adjustHold;
    delete state.adjustFrom;
    delete state.adjustOpened;
    return state;
  }
  function windowOpen(state, now) {
    if (state.adjustHold) return true;
    return state.adjustAt != null && (now - state.adjustAt) <= 1500;
  }
  // Focusing a field marks where a new segment would start and holds the window
  // open for the whole edit. The running segment stays put until a value changes,
  // so focusing a field and leaving it unchanged does not split the workout.
  function beginField(state, elapsedMs, nowMs) {
    if (!state) return state;
    var now = nowMs == null ? wallNow() : Number(nowMs);
    if (!windowOpen(state, now)) {
      state.adjustFrom = elapsedMs;
      delete state.adjustOpened;
    }
    state.adjustHold = true;
    return state;
  }
  // Leaving a field starts the 1.5s gap. A focus or tap inside that gap joins.
  function endField(state, nowMs) {
    if (!state) return state;
    state.adjustHold = false;
    state.adjustAt = nowMs == null ? wallNow() : Number(nowMs);
    return state;
  }
  // Player clock, including the test offset. The 1.5s adjust window uses this,
  // not the workout elapsed time, so a pause does not freeze the window.
  function wallNow() {
    var off = 0;
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.__wbClockOffset) off += g.__wbClockOffset;
    var base = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return base + off;
  }
  // The first changing tap closes the running segment and opens a 1.5s window.
  // Further changes inside that window only update the live values and renew it.
  // adjustAt is not part of a segment and is removed when the step is sealed.
  function applyLive(state, elapsedMs, patch, nowMs) {
    patch = patch || {};
    var next = {
      pace: Object.prototype.hasOwnProperty.call(patch, 'pace') ? patch.pace : state.pace,
      level: Object.prototype.hasOwnProperty.call(patch, 'level') ? patch.level : state.level,
      rpe: Object.prototype.hasOwnProperty.call(patch, 'rpe') ? patch.rpe : state.rpe
    };
    var changed = false;
    if (state.paceOn && !samePace(state.pace, next.pace)) changed = true;
    if (state.levelOn && !sameLevel(state.level, next.level)) changed = true;
    if (state.rpeOn && state.rpe !== next.rpe) changed = true;
    if (!changed) return false;
    var now = nowMs == null ? wallNow() : Number(nowMs);
    var within = windowOpen(state, now);
    if (!within) {
      delete state.adjustFrom;
      delete state.adjustOpened;
    }
    // A typed group starts at the first field focus. A tap with no open group
    // starts at the tap. Later changes in the same window only update values.
    if (!(within && state.adjustOpened)) {
      var boundary = within && state.adjustFrom != null ? state.adjustFrom : elapsedMs;
      var ms = activeMs(state, boundary);
      if (ms >= 1) state.segments.push(snap(state, ms));
      state.adjustOpened = true;
    }
    if (state.paceOn) state.pace = next.pace;
    if (state.levelOn) state.level = next.level;
    if (state.rpeOn) state.rpe = next.rpe;
    if (!state.adjustHold) state.adjustAt = now;
    return true;
  }
  function seal(state, elapsedMs) {
    var ms = activeMs(state, elapsedMs);
    if (ms >= 1) state.segments.push(snap(state, ms));
    if (state) {
      delete state.adjustAt;
      delete state.adjustHold;
      delete state.adjustFrom;
      delete state.adjustOpened;
      delete state.cardioDraft;
    }
    return state;
  }
  // A finished Cardio, edited during the shared rest. Live values and the last
  // sealed segment's settings change. No new segment, no new times, no tally window.
  function reviseLast(state, patch) {
    if (!state) return false;
    patch = patch || {};
    var next = {
      pace: Object.prototype.hasOwnProperty.call(patch, 'pace') ? patch.pace : state.pace,
      level: Object.prototype.hasOwnProperty.call(patch, 'level') ? patch.level : state.level,
      rpe: Object.prototype.hasOwnProperty.call(patch, 'rpe') ? patch.rpe : state.rpe
    };
    var changed = false;
    if (state.paceOn && !samePace(state.pace, next.pace)) changed = true;
    if (state.levelOn && !sameLevel(state.level, next.level)) changed = true;
    if (state.rpeOn && state.rpe !== next.rpe) changed = true;
    if (!changed) return false;
    if (state.paceOn) state.pace = next.pace;
    if (state.levelOn) state.level = next.level;
    if (state.rpeOn) state.rpe = next.rpe;
    var segs = state.segments || [];
    if (segs.length) {
      var last = segs[segs.length - 1];
      if (state.paceOn) last.pace = state.pace;
      if (state.levelOn) last.level = state.level;
      if (state.rpeOn) last.rpe = state.rpe;
    }
    return true;
  }
  function totalMs(state) {
    return usedMs(state);
  }

  function paceText(seg) {
    if (!seg || seg.pace == null) return '';
    return formatPace(seg.pace) + ' ' + paceUnit(seg.paceUnit);
  }
  function levelText(seg) {
    if (!seg || seg.level == null) return '';
    return kindLabel(seg.levelKind) + ' ' + formatLevel(seg.level);
  }
  function rpeText(seg) {
    if (!seg || seg.rpe == null) return '';
    return 'RPE ' + formatRpe(seg.rpe);
  }
  function detail(seg) {
    return [paceText(seg), levelText(seg), rpeText(seg)].filter(Boolean).join(' · ');
  }
  function paceKey(seg) { return seg && seg.pace != null ? formatPace(seg.pace) + '|' + paceUnit(seg.paceUnit) : ''; }
  function levelKey(seg) { return seg && seg.level != null ? levelKind(seg.levelKind) + '|' + formatLevel(seg.level) : ''; }
  function rpeKey(seg) { return seg && seg.rpe != null ? formatRpe(seg.rpe) : ''; }

  function segName(seg) {
    var parts = ['wb.cardio seg'];
    if (seg.pace != null) parts.push('p=' + formatPace(seg.pace), 'u=' + paceUnit(seg.paceUnit));
    if (seg.level != null) parts.push('k=' + levelKind(seg.levelKind), 'l=' + formatLevel(seg.level));
    if (seg.rpe != null) parts.push('r=' + formatRpe(seg.rpe));
    return parts.join(' ');
  }
  function planName(config) {
    config = config || {};
    var parts = ['wb.cardio plan', 't=' + Math.max(0, Math.round(num(config.timeSec) || 0))];
    if (num(config.pace) != null) parts.push('p=' + formatPace(config.pace), 'u=' + paceUnit(config.paceUnit));
    if (num(config.level) != null) parts.push('k=' + levelKind(config.levelKind), 'l=' + formatLevel(config.level));
    if (num(config.rpe) != null) parts.push('r=' + formatRpe(config.rpe));
    return parts.join(' ');
  }
  function parseName(name) {
    var text = String(name || '');
    if (text.indexOf(MARK) !== 0) return null;
    var rest = text.slice(MARK.length);
    var kind = rest.indexOf('plan') === 0 ? 'plan' : rest.indexOf('seg') === 0 ? 'seg' : '';
    if (!kind) return null;
    var body = rest.slice(kind.length).replace(/^\s+/, '');
    var out = { kind: kind };
    if (!body) return out;
    body.split(/\s+/).forEach(function (part) {
      var i = part.indexOf('=');
      if (i < 1) return;
      out[part.slice(0, i)] = part.slice(i + 1);
    });
    return out;
  }
  function fieldsFrom(parsed) {
    if (!parsed) return { pace: null, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null };
    var pace = parsed.p == null || parsed.p === '' ? null : clampTenth(parsed.p);
    var level = parsed.l == null || parsed.l === '' ? null : clampTenth(parsed.l);
    var rpe = parsed.r == null || parsed.r === '' ? null : Math.round(Number(parsed.r));
    if (pace != null && !isFinite(pace)) pace = null;
    if (level != null && !isFinite(level)) level = null;
    if (rpe != null && (!isFinite(rpe) || rpe < 1 || rpe > 10)) rpe = null;
    return {
      pace: pace,
      paceUnit: paceUnit(parsed.u),
      level: level,
      levelKind: levelKind(parsed.k),
      rpe: rpe
    };
  }
  function foldSegments(segments) {
    var list = (segments || []).slice();
    if (list.length <= MAX_SEGMENTS) return list;
    var head = list.slice(0, MAX_SEGMENTS - 1);
    var tail = list.slice(MAX_SEGMENTS - 1);
    var last = snap({
      paceOn: tail[tail.length - 1].pace != null,
      levelOn: tail[tail.length - 1].level != null,
      rpeOn: tail[tail.length - 1].rpe != null,
      pace: tail[tail.length - 1].pace,
      paceUnit: tail[tail.length - 1].paceUnit,
      level: tail[tail.length - 1].level,
      levelKind: tail[tail.length - 1].levelKind,
      rpe: tail[tail.length - 1].rpe
    }, 0);
    var ms = 0;
    tail.forEach(function (seg) { ms += num(seg.ms) || ((num(seg.sec) || 0) * 1000); });
    last.ms = ms;
    head.push(last);
    return head;
  }
  function segmentSec(seg) {
    if (!seg) return 0;
    if (seg.ms != null && isFinite(Number(seg.ms))) return Math.max(0, Number(seg.ms) / 1000);
    return Math.max(0, num(seg.sec) || 0);
  }
  function pack(config, segments) {
    var folded = foldSegments(segments || []);
    var laps = [];
    var events = [];
    var total = 0;
    folded.forEach(function (seg, i) {
      var sec = Math.round(segmentSec(seg) * 1000) / 1000;
      total = Math.round((total + sec) * 1000) / 1000;
      laps.push({ n: i + 1, lapSec: sec, totalSec: total });
      events.push({ lap: i + 1, name: segName(seg), result: 'pass' });
    });
    events.push({ lap: PLAN_LAP, name: planName(config), result: 'pass' });
    return {
      plannedSec: Math.max(0, Math.round(num(config && config.timeSec) || 0)),
      totalSec: total,
      laps: laps,
      events: events
    };
  }
  function eventList(set) {
    if (!set) return [];
    var actual = set.actualEvents || set.actual_events;
    var planned = set.plannedEvents || set.planned_events;
    var out = [];
    if (Array.isArray(actual)) out = out.concat(actual);
    if (Array.isArray(planned)) out = out.concat(planned);
    return out;
  }
  function lapList(set) {
    var raw = set && (set.actualLaps || set.actual_laps);
    return Array.isArray(raw) ? raw : [];
  }
  function lapSeconds(lap) {
    if (!lap) return null;
    var n = lap.lapSec != null ? lap.lapSec : lap.lap_sec;
    n = num(n);
    return n == null ? null : n;
  }
  function attach(set) {
    if (!set) return set;
    if (set.mode === 'cardio' && set.cardio && Array.isArray(set.cardio.segments)) return set;
    var plan = null;
    var segs = [];
    eventList(set).forEach(function (ev) {
      var parsed = parseName(ev && (ev.name || ev.label));
      if (!parsed) return;
      if (parsed.kind === 'plan') plan = parsed;
      else segs.push({ lap: Number(ev.lap) || segs.length + 1, parsed: parsed });
    });
    if (!plan && !segs.length) return set;
    segs.sort(function (a, b) { return a.lap - b.lap; });
    var laps = lapList(set);
    var segments = segs.map(function (row, i) {
      var fields = fieldsFrom(row.parsed);
      var sec = lapSeconds(laps[i]);
      if (sec == null) sec = 0;
      fields.sec = sec;
      fields.ms = Math.round(sec * 1000);
      return fields;
    });
    var planned = fieldsFrom(plan || {});
    var plannedSec = plan && plan.t != null ? Math.round(Number(plan.t)) : num(set.plannedWorkSec != null ? set.plannedWorkSec : set.planned_work_sec);
    set.mode = 'cardio';
    set.cardio = {
      plannedSec: plannedSec == null ? 0 : plannedSec,
      pace: planned.pace,
      paceUnit: planned.paceUnit,
      level: planned.level,
      levelKind: planned.levelKind,
      rpe: planned.rpe,
      segments: segments
    };
    return set;
  }

  function prescription(cardio) {
    cardio = cardio || {};
    var bits = [];
    if (cardio.pace != null) bits.push(formatPace(cardio.pace) + ' ' + paceUnit(cardio.paceUnit));
    if (cardio.level != null) bits.push(kindLabel(cardio.levelKind) + ' ' + formatLevel(cardio.level));
    if (cardio.rpe != null) bits.push('RPE ' + formatRpe(cardio.rpe));
    return bits.join(' · ');
  }
  function historyModel(cardio) {
    cardio = cardio || { segments: [] };
    var segments = cardio.segments || [];
    var rows = [];
    var total = 0;
    var groups = { pace: {}, level: {}, rpe: {} };
    var order = { pace: [], level: [], rpe: [] };
    function add(bucket, key, label, sec) {
      if (!key) return;
      if (!groups[bucket][key]) {
        groups[bucket][key] = { label: label, sec: 0 };
        order[bucket].push(key);
      }
      groups[bucket][key].sec += sec;
    }
    segments.forEach(function (seg, i) {
      var sec = segmentSec(seg);
      total += sec;
      var prev = i ? segments[i - 1] : null;
      rows.push({
        n: i + 1,
        time: clock(sec),
        total: clock(total),
        pace: paceText(seg),
        level: levelText(seg),
        rpe: rpeText(seg),
        paceChanged: !!(prev && paceKey(prev) !== paceKey(seg) && paceText(seg)),
        levelChanged: !!(prev && levelKey(prev) !== levelKey(seg) && levelText(seg)),
        rpeChanged: !!(prev && rpeKey(prev) !== rpeKey(seg) && rpeText(seg))
      });
      add('pace', paceKey(seg), paceText(seg), sec);
      add('level', levelKey(seg), levelText(seg).replace(/^[A-Za-z]+ /, ''), sec);
      add('rpe', rpeKey(seg), rpeText(seg).replace(/^RPE /, ''), sec);
    });
    function line(bucket, sep) {
      return order[bucket].map(function (key) {
        var row = groups[bucket][key];
        return row.label + sep + clock(row.sec);
      }).join(' · ');
    }
    var levelTitle = kindLabel((segments[0] && segments[0].level != null ? segments[0].levelKind : cardio.levelKind));
    var showLevel = segments.some(function (seg) { return seg.level != null; }) || cardio.level != null;
    var columns = ['Pace', showLevel ? levelTitle : '', 'RPE'].filter(Boolean).join(' · ');
    return {
      total: clock(total),
      plannedTime: clock(cardio.plannedSec || 0),
      planned: prescription(cardio),
      count: rows.length,
      levelTitle: levelTitle,
      columns: columns,
      rows: rows,
      settings: [
        { label: 'Pace', text: line('pace', ' ') },
        { label: levelTitle, text: line('level', ' · ') },
        { label: 'RPE', text: line('rpe', ' · ') }
      ].filter(function (row) { return row.text; })
    };
  }

  function paceBucket(pace) {
    var n = Number(pace);
    if (n < 4) return 0;
    if (n < 6) return 1;
    if (n < 8) return 2;
    return 3;
  }
  function levelBucket(level) {
    var n = Number(level);
    if (n < 2) return 0;
    if (n < 4) return 1;
    if (n < 6) return 2;
    return 3;
  }
  function rpeBucket(rpe) {
    var n = Number(rpe);
    if (n <= 3) return 0;
    if (n <= 6) return 1;
    if (n <= 8) return 2;
    return 3;
  }
  function withPercents(rows) {
    var total = 0;
    rows.forEach(function (row) { total += row.seconds; });
    var used = rows.filter(function (row) { return row.seconds > 0; });
    var pcts = used.map(function (row) {
      return total > 0 ? Math.round(row.seconds / total * 100) : 0;
    });
    var sum = 0;
    pcts.forEach(function (pct) { sum += pct; });
    if (used.length && sum !== 100) {
      var best = 0;
      used.forEach(function (row, i) { if (row.seconds > used[best].seconds) best = i; });
      pcts[best] += 100 - sum;
    }
    return used.map(function (row, i) {
      return { label: row.label, seconds: row.seconds, minutes: minutesOf(row.seconds), pct: pcts[i] };
    });
  }
  function blankBuckets(labels) {
    return labels.map(function (label) { return { label: label, seconds: 0 }; });
  }
  function mondayOf(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  function weekKey(date) {
    var day = mondayOf(date);
    return day.getFullYear() + '-' + day.getMonth() + '-' + day.getDate();
  }
  function dayOf(set) {
    var text = String(set && (set.localDate || set.local_date) || '');
    if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
    return new Date(Number(text.slice(0, 4)), Number(text.slice(5, 7)) - 1, Number(text.slice(8, 10)));
  }
  function levelHeading(kind) {
    if (kind === 'level') return 'Time by level';
    if (kind === 'resistance') return 'Time by resistance';
    return 'Time by incline (or level / resistance)';
  }
  function dashboardBlock(sets, now) {
    now = now instanceof Date ? now : new Date(now || Date.now());
    if (!isFinite(now.getTime())) now = new Date();
    var start = mondayOf(now);
    var weeks = [];
    var byKey = {};
    var i;
    for (i = 7; i >= 0; i--) {
      var day = new Date(start.getFullYear(), start.getMonth(), start.getDate() - i * 7);
      var key = day.getFullYear() + '-' + day.getMonth() + '-' + day.getDate();
      var week = { n: 8 - i, key: key, seconds: 0, minutes: 0 };
      weeks.push(week);
      byKey[key] = week;
    }
    var pace = { mph: blankBuckets(PACE_LABELS), kph: blankBuckets(PACE_LABELS) };
    var levels = {
      incline: blankBuckets(LEVEL_LABELS),
      level: blankBuckets(LEVEL_LABELS),
      resistance: blankBuckets(LEVEL_LABELS)
    };
    var rpe = blankBuckets(RPE_LABELS);
    var sessions = {};
    var total = 0;
    (sets || []).forEach(function (set) {
      if (!set || set.status === 'skipped') return;
      attach(set);
      if (set.mode !== 'cardio' || !set.cardio) return;
      var when = dayOf(set);
      if (!when) return;
      var week = byKey[weekKey(when)];
      if (!week) return;
      var sec = 0;
      (set.cardio.segments || []).forEach(function (seg) {
        var piece = segmentSec(seg);
        if (!(piece > 0)) return;
        sec += piece;
        if (seg.pace != null) {
          var unit = paceUnit(seg.paceUnit);
          pace[unit][paceBucket(seg.pace)].seconds += piece;
        }
        if (seg.level != null) {
          levels[levelKind(seg.levelKind)][levelBucket(seg.level)].seconds += piece;
        }
        if (seg.rpe != null) rpe[rpeBucket(seg.rpe)].seconds += piece;
      });
      if (!(sec > 0)) return;
      week.seconds += sec;
      total += sec;
      sessions[String(set.sessionId || set.session_id || '')] = 1;
    });
    weeks.forEach(function (week) { week.minutes = minutesOf(week.seconds); });
    var sessionCount = Object.keys(sessions).filter(Boolean).length;
    if (!sessionCount || !(total > 0)) return null;
    var paceOut = [];
    ['mph', 'kph'].forEach(function (unit) {
      var rows = withPercents(pace[unit]);
      if (!rows.length) return;
      paceOut.push({ unit: unit, title: 'Time by pace (' + unit + ')', rows: rows });
    });
    var levelOut = [];
    ['incline', 'level', 'resistance'].forEach(function (kind) {
      var rows = withPercents(levels[kind]);
      if (!rows.length) return;
      levelOut.push({ kind: kind, title: levelHeading(kind), rows: rows });
    });
    return {
      sessions: sessionCount,
      seconds: total,
      minutes: minutesOf(total),
      weeks: weeks.map(function (week) { return { n: week.n, minutes: week.minutes, seconds: week.seconds }; }),
      pace: paceOut,
      levels: levelOut,
      rpe: { title: 'Time by RPE', rows: withPercents(rpe) }
    };
  }

  var api = {
    MARK: MARK,
    tenth: tenth,
    rpeValue: rpeValue,
    formatPace: formatPace,
    formatLevel: formatLevel,
    formatRpe: formatRpe,
    paceUnit: paceUnit,
    levelKind: levelKind,
    kindLabel: kindLabel,
    clock: clock,
    looseClock: looseClock,
    stepPace: stepPace,
    stepLevel: stepLevel,
    stepRpe: stepRpe,
    liveState: liveState,
    activeMs: activeMs,
    noteClock: noteClock,
    beginField: beginField,
    endField: endField,
    applyLive: applyLive,
    seal: seal,
    reviseLast: reviseLast,
    totalMs: totalMs,
    detail: detail,
    paceText: paceText,
    levelText: levelText,
    rpeText: rpeText,
    pack: pack,
    attach: attach,
    prescription: prescription,
    historyModel: historyModel,
    dashboardBlock: dashboardBlock,
    paceBucket: paceBucket,
    levelBucket: levelBucket,
    rpeBucket: rpeBucket
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBCardio = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
