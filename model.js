/* Coach Trainer App data model (pure logic, no DOM). Works in browser (window.WB) and Node (require).
   Workouts, finished sessions, and programs cache in localStorage under wb.data.v1. */
(function (root) {
  'use strict';
  var SCHEMA_VERSION = 4;
  var SAVE_SESSIONS = true; // store finished workout sessions in data.sessions
  var STORAGE_KEY = 'wb.data.v1';
  var MODES = ['reps', 'intervals', 'timer', 'cardio'];
  var REPS_TYPES = ['number', 'range', 'static'];   // timer + intervals
  var REPS_MODE_TYPES = ['number', 'range'];          // reps mode (no static since v3)
  var UNITS = ['lb', 'kg', 'bodyweight'];

  function uid(p) { return (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v) { if (v === '' || v === null || v === undefined) return null; var n = Number(v); return isFinite(n) ? n : NaN; }

  // ---- time helpers (seconds <-> mm:ss) ----
  function fmtTime(sec) { sec = Math.max(0, Math.round(sec || 0)); var m = Math.floor(sec / 60), s = sec % 60; return m + ':' + (s < 10 ? '0' : '') + s; }
  // Stopwatch display MM:SS.hh (00:00.00 .. 99:59.99) from elapsed ms, e.g. performance.now() - start.
  function formatStopwatch(ms) {
    var cs = Math.floor(Math.min(Math.max(0, ms || 0), 5999990) / 10); // hundredths, capped at 99:59.99
    var m = Math.floor(cs / 6000), sec = Math.floor(cs / 100) % 60, h = cs % 100;
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return p2(m) + ':' + p2(sec) + '.' + p2(h);
  }
  // Speed Skills hundredths. Drop anything below a hundredth. Never round up.
  // Integer hundredths avoid showing an exact tenth one hundredth too low.
  function speedHundredths(ms) {
    var n = Number(ms);
    if (!isFinite(n)) return 0;
    n = Math.max(0, Math.floor(n));
    return Math.floor(n / 10);
  }
  function formatSpeedClock(ms) {
    var cs = speedHundredths(ms == null || ms === '' ? 0 : ms);
    var m = Math.floor(cs / 6000), sec = Math.floor(cs / 100) % 60, h = cs % 100;
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    return m + ':' + p2(sec) + '.' + p2(h);
  }
  function formatSpeedSplit(ms) {
    var cs = speedHundredths(ms);
    var sec = Math.floor(cs / 100), h = cs % 100;
    return sec + '.' + (h < 10 ? '0' : '') + h;
  }
  function toSec(min, sec) { var m = num(min) || 0, s = num(sec) || 0; return m * 60 + s; }

  // Default config for each mode. Every exercise stores ONLY its active mode's config in `modeConfig`.
  function defaultModeConfig(mode) {
    switch (mode) {
      case 'reps': return { repsType: 'number', count: 10, min: 8, max: 12, restSec: 0 };
      case 'intervals': return { workSec: 30, repsType: null, count: null, min: null, max: null }; // # of intervals = sets; no rest by design
      case 'timer': return { workSec: 45, restSec: 15, repsType: null, count: null, min: null, max: null }; // reps optional (null = none)
      case 'stopwatch': return { lapsEnabled: true, lapCount: 1 };          // counts up; laps recorded in sessions
      case 'cardio': return { timeSec: 20 * 60, pace: null, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null };
      default: throw new Error('Unknown mode ' + mode);
    }
  }

  function newExercise(over) {
    var ex = {
      id: uid('ex'), name: '', sets: 3,
      weight: { unit: 'lb', value: null },
      mode: 'reps', modeConfig: defaultModeConfig('reps'),
      notes: '',
      groupId: null,   // superset link: 2 or more exercises sharing a groupId (kept contiguous)
      media: null      // library: { kind:'library', libraryId, view:'180'|'360' }; custom image: { kind:'custom', imageKey, imagePath }
    };
    return Object.assign(ex, over || {});
  }
  function newWorkout(name) {
    var t = Date.now();
    return { id: uid('wo'), name: name || 'New workout', items: [], createdAt: t, updatedAt: t };
  }
  function emptyData() {
    // `sessions` reserved for the Start Workout player (history, stopwatch laps, etc.)
    return { version: SCHEMA_VERSION, workouts: [], sessions: [], programs: [] };
  }

  // ---- validation: returns array of error strings (empty = valid) ----
  function validateExercise(ex) {
    var e = [];
    if (!ex.name || !String(ex.name).trim()) e.push('Name is required.');
    var c = ex.modeConfig || {};
    // Stopwatch is no longer offered. Saved exercises keep their mode so nothing is deleted.
    if (MODES.indexOf(ex.mode) < 0 && ex.mode !== 'stopwatch') e.push('Invalid mode.');
    if (ex.mode === 'cardio') {
      if (!(c.timeSec > 0)) e.push('Time must be more than 0:00.');
      else if (c.timeSec > 99 * 60 + 59) e.push('Time cannot be more than 99:59.');
      if (c.pace != null && !(typeof c.pace === 'number' && isFinite(c.pace) && c.pace >= 0 && c.pace <= 99.9 && Math.abs(c.pace * 10 - Math.round(c.pace * 10)) < 1e-6)) e.push('Pace must be a number from 0 to 99.9, in tenths.');
      if (c.pace != null && c.paceUnit !== 'mph' && c.paceUnit !== 'kph') e.push('Pace unit must be mph or kph.');
      if (c.level != null && !(typeof c.level === 'number' && isFinite(c.level) && c.level >= 0 && c.level <= 99.9 && Math.abs(c.level * 10 - Math.round(c.level * 10)) < 1e-6)) e.push('Level must be a number from 0 to 99.9, in tenths.');
      if (c.level != null && c.levelKind !== 'level' && c.levelKind !== 'incline' && c.levelKind !== 'resistance') e.push('Level type must be level, incline, or resistance.');
      if (c.rpe != null && !(Number.isInteger(c.rpe) && c.rpe >= 1 && c.rpe <= 10)) e.push('RPE must be a whole number from 1 to 10.');
      return e;
    }
    if (!Number.isInteger(ex.sets) || ex.sets < 1) e.push((ex.mode === 'stopwatch' ? 'Attempts' : 'Sets') + ' must be a whole number of 1 or more.');
    else if (ex.mode !== 'stopwatch' && ex.sets > 99) e.push((ex.mode === 'intervals' ? 'Intervals' : 'Sets') + ' cannot be more than 99.');
    if (UNITS.indexOf(ex.weight && ex.weight.unit) < 0) e.push('Invalid weight unit.');
    else if (ex.weight.unit !== 'bodyweight') {
      var w = ex.weight.value;
      if (w !== null && (typeof w !== 'number' || isNaN(w) || w < 0)) e.push('Weight cannot be negative.');
      else if (w !== null && (w > 999.9 || Math.abs(w * 10 - Math.round(w * 10)) > 1e-6)) e.push('Weight must be a whole number or one decimal from 0 to 999.9.');
    }
    if (ex.mode === 'reps' || ex.mode === 'intervals' || ex.mode === 'timer') {
      if (ex.mode === 'reps' ? REPS_MODE_TYPES.indexOf(c.repsType) < 0 : (c.repsType != null && REPS_TYPES.indexOf(c.repsType) < 0)) e.push('Invalid reps type.');
      if (c.repsType === 'number' && !(Number.isInteger(c.count) && c.count >= 1)) e.push('Reps must be a whole number of 1 or more.');
      else if (c.repsType === 'number' && c.count > 99) e.push('Reps cannot be more than 99.');
      if (c.repsType === 'range') {
        if (!(Number.isInteger(c.min) && c.min >= 1) || !(Number.isInteger(c.max) && c.max >= 1)) e.push('Range min and max must be whole numbers of 1 or more.');
        else if (c.min > 99 || c.max > 99) e.push('Range min and max cannot be more than 99.');
        else if (c.min > c.max) e.push('Range min must be less than or equal to max.');
      }
      if (c.restSec != null && !(c.restSec >= 0)) e.push('Rest time cannot be negative.');
    }
    if (ex.mode === 'intervals') {
      if (!(c.workSec > 0)) e.push('Interval time must be more than 0:00.');
    }
    if (ex.mode === 'timer') {
      if (!(c.workSec > 0)) e.push('Work time must be more than 0:00.');
      if (!(c.restSec >= 0)) e.push('Rest time cannot be negative.');
    }
    if (ex.mode === 'stopwatch' && c.lapsEnabled !== false && !(Number.isInteger(c.lapCount) && c.lapCount >= 1)) e.push('Lap quantity must be a whole number of 1 or more.');
    return e;
  }

  // Strip fields that don't belong to the active mode / unit, so stored data stays clean.
  function normalizeExercise(ex) {
    var out = newExercise({ id: ex.id || uid('ex') });
    out.name = String(ex.name || '').trim();
    out.mode = ex.mode;
    var c = ex.modeConfig || {}, d = {};
    if (ex.mode === 'cardio') {
      out.sets = 1;
      out.weight = { unit: 'bodyweight', value: null };
      d.timeSec = Math.max(0, Math.round(Number(c.timeSec) || 0));
      d.paceUnit = c.paceUnit === 'kph' ? 'kph' : 'mph';
      d.levelKind = c.levelKind === 'level' || c.levelKind === 'resistance' ? c.levelKind : 'incline';
      if (c.pace != null && c.pace !== '' && isFinite(Number(c.pace))) d.pace = Math.round(Number(c.pace) * 10) / 10;
      else d.pace = null;
      if (c.level != null && c.level !== '' && isFinite(Number(c.level))) d.level = Math.round(Number(c.level) * 10) / 10;
      else d.level = null;
      if (c.rpe != null && c.rpe !== '' && isFinite(Number(c.rpe))) d.rpe = Math.round(Number(c.rpe));
      else d.rpe = null;
      out.modeConfig = d;
      out.notes = String(ex.notes || '');
      out.groupId = ex.groupId || null;
      out.media = cleanMedia(ex.media);
      return out;
    }
    out.sets = ex.sets;
    out.weight = { unit: ex.weight.unit, value: ex.weight.unit === 'bodyweight' ? null : ex.weight.value };
    if (ex.mode === 'reps' || ex.mode === 'intervals' || ex.mode === 'timer') {
      d.repsType = c.repsType || null;
      if (c.repsType === 'number') d.count = c.count;
      if (c.repsType === 'range') { d.min = c.min; d.max = c.max; }
    }
    if (ex.mode === 'reps') d.restSec = c.restSec || 0;
    else if (ex.mode === 'intervals') d.workSec = c.workSec;
    else if (ex.mode === 'timer') { d.workSec = c.workSec; d.restSec = c.restSec; }
    else if (ex.mode === 'stopwatch') {
      d.lapsEnabled = c.lapsEnabled !== false;
      if (d.lapsEnabled) {
        d.lapCount = c.lapCount;
        var evs = cleanLapEvents(c.events, c.lapCount);
        if (evs.length) d.events = evs; // omitted when none so older saves stay identical
      }
    }
    out.modeConfig = d;
    out.notes = String(ex.notes || '');
    out.groupId = ex.groupId || null;
    out.media = cleanMedia(ex.media);
    return out;
  }

  function isLocalImageKey(key) {
    return /^[A-Za-z0-9_-]{1,80}$/.test(String(key || ''));
  }
  function isExerciseImagePath(path) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(webp|jpg|jpeg|png|gif)$/i.test(String(path || ''));
  }
  function isDataImageUrl(value) {
    return /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(String(value || ''));
  }
  function imageIdFromPath(path) {
    path = String(path || '');
    var slash = path.lastIndexOf('/');
    var file = slash >= 0 ? path.slice(slash + 1) : path;
    var dot = file.lastIndexOf('.');
    return dot > 0 ? file.slice(0, dot) : file;
  }

  // Library ids, local image keys, private storage paths, and legacy data URLs.
  function cleanMedia(media) {
    if (!media || typeof media !== 'object') return null;
    if (media.kind === 'library') {
      var id = String(media.libraryId || '').trim();
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return null;
      return { kind: 'library', libraryId: id, view: media.view === '360' ? '360' : '180' };
    }
    if (media.kind === 'custom') {
      var key = String(media.imageKey || '').trim();
      var path = String(media.imagePath || '').trim();
      var dataUrl = String(media.dataUrl || '').trim();
      if (isDataImageUrl(key)) {
        if (!dataUrl) dataUrl = key;
        key = '';
      }
      if (isExerciseImagePath(key) && !path) {
        path = key;
        key = '';
      }
      if (path && !isExerciseImagePath(path)) path = '';
      if (key && !isLocalImageKey(key)) key = '';
      if (dataUrl && !isDataImageUrl(dataUrl)) dataUrl = '';
      if (!key && path) key = imageIdFromPath(path);
      if (!key && !path && !dataUrl) return null;
      var out = { kind: 'custom' };
      if (key) out.imageKey = key;
      if (path) out.imagePath = path;
      if (dataUrl) out.dataUrl = dataUrl;
      return out;
    }
    return null;
  }

  // base is the Bunny folder that contains 180/ and 360/. An empty base returns no URL.
  function exerciseGifUrl(libraryId, view, base) {
    var root = String(base == null ? '' : base).trim().replace(/\/+$/, '');
    var id = String(libraryId || '').trim();
    if (!root || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) return '';
    return root + '/' + (view === '360' ? '360' : '180') + '/' + id + '.gif';
  }

  // Static frame for a library exercise. Same id check as exerciseGifUrl.
  // base is the folder that contains still2/. An empty base returns no URL.
  function exerciseStillUrl(libraryId, base) {
    var root = String(base == null ? '' : base).trim().replace(/\/+$/, '');
    var id = String(libraryId || '').trim();
    if (!root || !/^[A-Za-z0-9_-]{1,32}$/.test(id)) return '';
    return root + '/still2/' + id + '.jpg';
  }

  // Human-readable summary line for list views.
  function summarize(ex) {
    var c = ex.modeConfig || {};
    if (ex.mode === 'cardio') {
      var bits = [fmtTime(c.timeSec)];
      if (c.pace != null && c.pace !== '') bits.push((Math.round(Number(c.pace) * 10) / 10).toFixed(1) + ' ' + (c.paceUnit === 'kph' ? 'kph' : 'mph'));
      if (c.level != null && c.level !== '') {
        var kind = c.levelKind === 'level' ? 'Level' : c.levelKind === 'resistance' ? 'Resistance' : 'Incline';
        var lv = Math.round(Number(c.level) * 10) / 10;
        bits.push(kind + ' ' + (Math.abs(lv - Math.round(lv)) < 0.001 ? String(Math.round(lv)) : lv.toFixed(1)));
      }
      if (c.rpe != null && c.rpe !== '') bits.push('RPE ' + Math.round(Number(c.rpe)));
      return bits.join(' · ');
    }
    var iv = ex.mode === 'intervals', p = [];
    p.push(ex.mode === 'stopwatch' ? ex.sets + (ex.sets === 1 ? ' attempt' : ' attempts') : ex.sets + (iv ? (ex.sets === 1 ? ' interval' : ' intervals') : (ex.sets === 1 ? ' set' : ' sets')));
    if (ex.mode !== 'stopwatch' && c.repsType) p.push(repsText(c));
    if (ex.mode === 'reps' && c.restSec > 0) p.push(fmtTime(c.restSec) + ' rest');
    if (iv) p.push(fmtTime(c.workSec) + ' interval');
    if (ex.mode === 'timer') p.push(fmtTime(c.workSec) + ' work / ' + fmtTime(c.restSec) + ' rest');
    if (ex.mode === 'stopwatch') p.push('stopwatch' + (c.lapsEnabled ? ' · ' + c.lapCount + (c.lapCount === 1 ? ' lap' : ' laps') : ''));
    if (ex.weight.unit === 'bodyweight') p.push('bodyweight');
    else if (ex.weight.value !== null && ex.weight.value !== undefined) p.push(ex.weight.value + ' ' + ex.weight.unit);
    return p.join(' · ');
  }

  function repsText(c) { return !c.repsType ? '' : c.repsType === 'number' ? c.count + ' reps' : c.repsType === 'range' ? c.min + '–' + c.max + ' reps' : 'static hold'; }

  // Stopwatch lap events: {lap, name} for laps the builder marked. Empty names are allowed.
  // Laps outside 1..lapCount, duplicates, and non-integers are dropped. Order is lap number.
  function cleanLapEvents(events, lapCount) {
    if (!Array.isArray(events) || !(lapCount >= 1)) return [];
    var seen = {}, out = [];
    events.forEach(function (ev) {
      if (!ev) return;
      var lap = Number(ev.lap);
      if (!Number.isInteger(lap) || lap < 1 || lap > lapCount || seen[lap]) return;
      seen[lap] = 1;
      out.push({ lap: lap, name: String(ev.name == null ? '' : ev.name).trim() });
    });
    out.sort(function (a, b) { return a.lap - b.lap; });
    return out;
  }

  // ---- workout operations (mutate workout in place, return it) ----
  // Display and play copy. The stored workout is not changed and stopwatch rows are not deleted.
  function withoutStopwatch(w) {
    if (!w) return w;
    var items = [];
    (w.items || []).forEach(function (it) {
      if (it && it.mode !== 'stopwatch') items.push(it);
    });
    var counts = {};
    items.forEach(function (it) { if (it.groupId) counts[it.groupId] = (counts[it.groupId] || 0) + 1; });
    items = items.map(function (it) {
      if (!it.groupId || counts[it.groupId] >= 2) return it;
      var copy = {};
      Object.keys(it).forEach(function (k) { copy[k] = it[k]; });
      copy.groupId = null;
      return copy;
    });
    var out = {};
    Object.keys(w).forEach(function (k) { out[k] = w[k]; });
    out.items = items;
    return out;
  }

  function touch(w) { w.updatedAt = Date.now(); return w; }
  function findIdx(w, id) { for (var i = 0; i < w.items.length; i++) if (w.items[i].id === id) return i; return -1; }

  // Groups as contiguous runs: returns [{groupId|null, items:[...]}]
  function blocks(w) {
    var out = [];
    w.items.forEach(function (it) {
      var last = out[out.length - 1];
      if (it.groupId && last && last.groupId === it.groupId) last.items.push(it);
      else out.push({ groupId: it.groupId || null, items: [it] });
    });
    return out;
  }
  // Clear groupIds that have fewer than 2 members; make groups contiguous.
  function cleanGroups(w) {
    var counts = {};
    w.items.forEach(function (it) { if (it.groupId) counts[it.groupId] = (counts[it.groupId] || 0) + 1; });
    w.items.forEach(function (it) { if (it.groupId && counts[it.groupId] < 2) it.groupId = null; });
    // gather group members to first occurrence
    var seen = {}, res = [];
    w.items.forEach(function (it) {
      if (!it.groupId) { res.push(it); return; }
      if (seen[it.groupId]) return;
      seen[it.groupId] = true;
      w.items.forEach(function (o) { if (o.groupId === it.groupId) res.push(o); });
    });
    w.items = res;
    return w;
  }

  function upsertExercise(w, ex) {
    var n = normalizeExercise(ex), i = findIdx(w, n.id);
    if (i >= 0) w.items[i] = n; else w.items.push(n);
    return touch(w);
  }
  function deleteExercise(w, id) { w.items = w.items.filter(function (it) { return it.id !== id; }); cleanGroups(w); return touch(w); }

  function hiddenStopwatch(it) { return !!(it && it.mode === 'stopwatch'); }
  function stopwatchBlock(block) { return !!(block && block.items.length && block.items.every(hiddenStopwatch)); }
  // Move an exercise up/down. Inside a superset it swaps within the group.
  // A standalone exercise or a whole group jumps over neighbouring blocks.
  // Hidden stopwatch rows stay in the list, but they are not a slot the move lands on.
  function moveExercise(w, id, dir) {
    var i = findIdx(w, id); if (i < 0) return w;
    var it = w.items[i];
    if (hiddenStopwatch(it)) return w;
    if (it.groupId) {
      var j = i + dir;
      while (w.items[j] && w.items[j].groupId === it.groupId && hiddenStopwatch(w.items[j])) j += dir;
      if (w.items[j] && w.items[j].groupId === it.groupId) {
        w.items[i] = w.items[j]; w.items[j] = it; return touch(w);
      }
    }
    var bl = blocks(w), bi = -1;
    bl.forEach(function (b, k) { if (b.items.indexOf(it) >= 0) bi = k; });
    var bj = bi + dir;
    while (bj >= 0 && bj < bl.length && stopwatchBlock(bl[bj])) bj += dir;
    if (bi < 0 || bj < 0 || bj >= bl.length) return w;
    var tmp = bl[bi]; bl[bi] = bl[bj]; bl[bj] = tmp;
    w.items = [].concat.apply([], bl.map(function (b) { return b.items; }));
    return touch(w);
  }
  function moveGroup(w, groupId, dir) {
    var bl = blocks(w), bi = -1;
    bl.forEach(function (b, k) { if (b.groupId === groupId) bi = k; });
    var bj = bi + dir;
    while (bj >= 0 && bj < bl.length && stopwatchBlock(bl[bj])) bj += dir;
    if (bi < 0 || bj < 0 || bj >= bl.length) return w;
    var tmp = bl[bi]; bl[bi] = bl[bj]; bl[bj] = tmp;
    w.items = [].concat.apply([], bl.map(function (b) { return b.items; }));
    return touch(w);
  }

  // Resulting member count if ids (and any groups they belong to) were linked together.
  function supersetLinkSize(w, ids) {
    if (!ids || !ids.length) return 0;
    var hit = {}, seen = {};
    w.items.forEach(function (it) {
      if (hiddenStopwatch(it)) return;
      if (ids.indexOf(it.id) >= 0 && it.groupId) hit[it.groupId] = 1;
    });
    w.items.forEach(function (it) {
      if (hiddenStopwatch(it)) return;
      if (ids.indexOf(it.id) >= 0 || (it.groupId && hit[it.groupId])) seen[it.id] = 1;
    });
    return Object.keys(seen).length;
  }
  // Link 2 or more exercises into one superset. Selected items already in groups are merged.
  // A hidden stopwatch stays in the workout and is not a superset partner.
  function linkSuperset(w, ids) {
    if (!ids || ids.length < 2) throw new Error('Select at least 2 exercises to make a superset.');
    var gid = uid('grp');
    var groupsHit = {};
    w.items.forEach(function (it) {
      if (hiddenStopwatch(it)) return;
      if (ids.indexOf(it.id) >= 0 && it.groupId) groupsHit[it.groupId] = 1;
    });
    w.items.forEach(function (it) {
      if (hiddenStopwatch(it)) return;
      if (ids.indexOf(it.id) >= 0 || groupsHit[it.groupId]) it.groupId = gid;
    });
    cleanGroups(w);
    return touch(w);
  }
  function unlinkGroup(w, groupId) { w.items.forEach(function (it) { if (it.groupId === groupId) it.groupId = null; }); return touch(w); }
  function unlinkExercise(w, id) { var i = findIdx(w, id); if (i >= 0) w.items[i].groupId = null; cleanGroups(w); return touch(w); }

  // For the future player: flatten a workout into an ordered list of steps.
  // Supersets rotate one set at a time: A1 B1 C1 … A2 B2 C2 … (exercises with fewer sets drop out).
  function buildPlayQueue(w) {
    var steps = [];
    blocks(w).forEach(function (b) {
      var items = b.items.filter(function (x) { return !hiddenStopwatch(x); });
      if (!items.length) return;
      var groupId = items.length > 1 ? b.groupId : null;
      var maxSets = Math.max.apply(null, items.map(function (x) { return x.sets; }));
      // Cardio has no sets of its own. Inside a group it runs once per round.
      // A group of only Cardio is one round. A Cardio on its own stays 1/1.
      if (groupId && items.every(function (x) { return x.mode === 'cardio'; })) maxSets = 1;
      for (var s = 1; s <= maxSets; s++) items.forEach(function (x) {
        var inRound = groupId && x.mode === 'cardio';
        if (inRound || s <= x.sets) steps.push({ exerciseId: x.id, set: s, of: inRound ? maxSets : x.sets, groupId: groupId });
      });
    });
    return steps;
  }

  // ---- persistence ----
  function load(storage) {
    try {
      var raw = storage.getItem(STORAGE_KEY);
      if (!raw) return emptyData();
      var d = JSON.parse(raw);
      if (!d || !Array.isArray(d.workouts)) return emptyData();
      d.sessions = Array.isArray(d.sessions) ? d.sessions : [];
      d.programs = Array.isArray(d.programs) ? d.programs : [];
      return migrate(d);
    } catch (e) { return emptyData(); }
  }
  // Upgrade older saved data in place. v1 -> v2: reps.restSec (0), stopwatch.lapCount (1).
  function migrate(d) {
    var v = d.version || 1;
    if (v < 2) d.workouts.forEach(function (w) {
      (w.items || []).forEach(function (it) {
        var c = it.modeConfig = it.modeConfig || {};
        if (it.mode === 'reps' && typeof c.restSec !== 'number') c.restSec = 0;
        if (it.mode === 'stopwatch' && c.lapsEnabled !== false && !(c.lapCount >= 1)) c.lapCount = 1;
      });
    });
    // v2 -> v3: intervals.repetitions merged into sets (# of intervals = sets × repetitions); reps 'static' -> 'number';
    //           timer/intervals gain reps options (default 'static' = time only, same as before).
    if (v < 3) d.workouts.forEach(function (w) {
      (w.items || []).forEach(function (it) {
        var c = it.modeConfig = it.modeConfig || {};
        if (it.mode === 'intervals') { it.sets = (it.sets || 1) * (c.repetitions || 1); delete c.repetitions; }
        if (it.mode === 'reps' && c.repsType === 'static') { c.repsType = 'number'; c.count = c.count >= 1 ? c.count : 10; }
        if ((it.mode === 'intervals' || it.mode === 'timer') && REPS_TYPES.indexOf(c.repsType) < 0) c.repsType = 'static';
      });
    });
    // v3 -> v4: reps optional for timer/intervals; the v3 default 'static' becomes none (null).
    if (v < 4) d.workouts.forEach(function (w) {
      (w.items || []).forEach(function (it) {
        var c = it.modeConfig || {};
        if ((it.mode === 'intervals' || it.mode === 'timer') && (c.repsType === 'static' || !c.repsType)) { c.repsType = null; delete c.count; delete c.min; delete c.max; }
      });
    });
    d.version = SCHEMA_VERSION;
    return d;
  }
  function save(storage, data) { storage.setItem(STORAGE_KEY, JSON.stringify(data)); }

  // Saved library exercises the user named themselves. A query of 2+ letters
  // matches anywhere in that name. One row per animation, newest use first.
  function savedLibraryMatches(workouts, query) {
    var q = String(query == null ? '' : query).trim().toLowerCase();
    if (q.length < 2) return [];
    var best = {}, seq = 0;
    (workouts || []).forEach(function (w) {
      if (!w || !w.id || w.sourceTrainerId || w.remoteOwnerId) return;
      var at = Number(w.updatedAt);
      if (!isFinite(at)) at = 0;
      (w.items || []).forEach(function (it) {
        seq += 1;
        var media = cleanMedia(it && it.media);
        if (!media || media.kind !== 'library') return;
        var name = String(it && it.name || '').trim();
        if (!name || name.toLowerCase().indexOf(q) < 0) return;
        var prev = best[media.libraryId];
        if (!prev || at > prev.at || (at === prev.at && seq >= prev.seq)) {
          best[media.libraryId] = { libraryId: media.libraryId, name: name, at: at, seq: seq };
        }
      });
    });
    var out = [];
    Object.keys(best).forEach(function (id) { out.push(best[id]); });
    out.sort(function (a, b) { return (b.at - a.at) || (b.seq - a.seq); });
    return out.map(function (row) { return { libraryId: row.libraryId, name: row.name }; });
  }

  // Same equipment / target / body-part check the library search uses.
  function libraryRowMatches(row, filters) {
    if (!row) return false;
    filters = filters || {};
    function want(value) { return String(value == null ? '' : value).trim(); }
    var equipment = want(filters.equipment), target = want(filters.target), body = want(filters.bodyPart);
    if (equipment && String(row.equipment || '') !== equipment) return false;
    if (target && String(row.target || '') !== target) return false;
    if (body && String(row.body_part || '') !== body) return false;
    return true;
  }

  var api = {
    SCHEMA_VERSION: SCHEMA_VERSION, STORAGE_KEY: STORAGE_KEY, MODES: MODES, REPS_TYPES: REPS_TYPES, UNITS: UNITS,
    SAVE_SESSIONS: SAVE_SESSIONS, REPS_MODE_TYPES: REPS_MODE_TYPES, repsText: repsText, uid: uid, clone: clone, formatStopwatch: formatStopwatch, speedHundredths: speedHundredths, formatSpeedClock: formatSpeedClock, formatSpeedSplit: formatSpeedSplit, migrate: migrate, num: num, fmtTime: fmtTime, toSec: toSec,
    defaultModeConfig: defaultModeConfig, newExercise: newExercise, newWorkout: newWorkout, emptyData: emptyData,
    validateExercise: validateExercise, normalizeExercise: normalizeExercise, cleanMedia: cleanMedia, isLocalImageKey: isLocalImageKey, isExerciseImagePath: isExerciseImagePath, isDataImageUrl: isDataImageUrl, imageIdFromPath: imageIdFromPath, exerciseGifUrl: exerciseGifUrl, exerciseStillUrl: exerciseStillUrl, summarize: summarize,
    blocks: blocks, cleanGroups: cleanGroups, upsertExercise: upsertExercise, deleteExercise: deleteExercise,
    moveExercise: moveExercise, moveGroup: moveGroup, supersetLinkSize: supersetLinkSize, linkSuperset: linkSuperset, unlinkGroup: unlinkGroup,
    unlinkExercise: unlinkExercise, buildPlayQueue: buildPlayQueue, withoutStopwatch: withoutStopwatch,
    load: load, save: save, savedLibraryMatches: savedLibraryMatches, libraryRowMatches: libraryRowMatches
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WB = api;
})(this);
