/* Download my data. Client-side CSV + JSON packed in a STORE zip. No network of its own.
   Browser: window.WBDownload. Node: require. */
(function (root) {
  'use strict';

  var TITLE = 'Download my data';
  var INTRO = 'We\'ll build a .zip on this device with CSV spreadsheets and a full JSON backup of your account and training data.';
  var FREE_NOTE = 'Trainer-sent workout templates aren\'t included — only your own completed history.';
  var DOWNLOAD_LABEL = 'Download .zip';
  var CANCEL_LABEL = 'Cancel';
  var LOAD_ERROR = 'Could not load your data for download.';
  var APP_NAME = 'Coach Trainer App';
  var TIER_NAME = {
    free_client: 'Free Client',
    enthusiast: 'Enthusiast',
    trainer: 'Trainer',
    master_trainer: 'Master Trainer'
  };
  var SERVICE_LABEL = { in_person: 'In person', online: 'Online', both: 'In Person and Online' };
  var EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  var LB_PER_KG = 0.45359237;

  function clean(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function stripEmail(value) {
    return clean(String(value == null ? '' : value).replace(EMAIL, ' ')).replace(/\s{2,}/g, ' ');
  }
  function asNumber(value) {
    if (typeof value === 'number' && isFinite(value)) return value;
    if (typeof value === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value.trim())) return Number(value);
    return null;
  }
  function round2(n) {
    return Math.round(n * 100) / 100;
  }
  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }
  function tierOf(profileOrTier) {
    var id = '';
    if (profileOrTier && typeof profileOrTier === 'object') id = profileOrTier.membership || profileOrTier.tier || '';
    else id = profileOrTier || '';
    id = String(id);
    return TIER_NAME[id] ? id : 'free_client';
  }
  function allowsWorkouts(tier) {
    return tier === 'enthusiast' || tier === 'trainer' || tier === 'master_trainer';
  }
  function allowsCircuits(tier) {
    return tier === 'master_trainer';
  }
  function included(profileOrTier) {
    var tier = tierOf(profileOrTier);
    var items = ['Profile & biometrics'];
    if (tier === 'free_client') items.push('Workout history (completed sets, reps, weights, and times)');
    else items.push('Workout history');
    items.push('Calendar schedule');
    if (allowsWorkouts(tier)) items.push('Your workouts');
    if (allowsCircuits(tier)) items.push('Group circuits');
    return items;
  }
  function sheetModel(profile) {
    var tier = tierOf(profile);
    return {
      tier: tier,
      title: TITLE,
      intro: INTRO,
      items: included(tier),
      note: tier === 'free_client' ? FREE_NOTE : ''
    };
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function sheetHtml(profile) {
    var model = sheetModel(profile);
    var h = '<div class="pv-sheet" id="download-data-sheet">';
    h += '<div class="pv-sheet-card" role="dialog" aria-modal="true" aria-labelledby="download-data-title">';
    h += (root.WBSheetDrag && root.WBSheetDrag.grabHtml) ? root.WBSheetDrag.grabHtml() : '<div class="pv-grab" data-sheet-grab="1" role="button" aria-label="Close"></div>';
    h += '<h3 id="download-data-title">' + esc(model.title) + '</h3>';
    h += '<div class="download-info" id="download-info">';
    h += '<p id="download-intro">' + esc(model.intro) + '</p>';
    h += '<ul id="download-includes">';
    model.items.forEach(function (item) { h += '<li>' + esc(item) + '</li>'; });
    h += '</ul></div>';
    if (model.note) h += '<p class="download-note" id="download-free-note">' + esc(model.note) + '</p>';
    h += '<button type="button" class="pri" id="download-data-go">' + esc(DOWNLOAD_LABEL) + '</button>';
    h += '<button type="button" id="download-data-cancel">' + esc(CANCEL_LABEL) + '</button>';
    h += '</div></div>';
    return h;
  }

  // RFC 4180. Numbers stay numeric, including negatives. Strings that a
  // spreadsheet would treat as a formula get a leading apostrophe.
  function csvCell(value) {
    if (value == null) return '';
    if (typeof value === 'number') {
      if (!isFinite(value)) return '';
      return String(value);
    }
    var s = String(value);
    if (!s) return '';
    var first = s.charAt(0);
    if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') s = "'" + s;
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCsv(headers, rows) {
    var lines = [headers.map(csvCell).join(',')];
    (rows || []).forEach(function (row) {
      lines.push(headers.map(function (key) { return csvCell(row ? row[key] : ''); }).join(','));
    });
    return lines.join('\r\n') + '\r\n';
  }

  function crc32(bytes) {
    var table = crc32.table;
    if (!table) {
      table = crc32.table = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = (table[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8)) >>> 0;
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(value) {
    var text = String(value == null ? '' : value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
    var bin = unescape(encodeURIComponent(text));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xFF;
    return out;
  }
  function concat(parts) {
    var n = 0;
    var i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n);
    var offset = 0;
    for (i = 0; i < parts.length; i++) {
      out.set(parts[i], offset);
      offset += parts[i].length;
    }
    return out;
  }
  function dosStamp(date) {
    var d = date instanceof Date ? date : new Date(date || Date.now());
    if (!isFinite(d.getTime())) d = new Date();
    var year = d.getUTCFullYear();
    if (year < 1980) year = 1980;
    if (year > 2107) year = 2107;
    return {
      time: ((d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2)) & 0xFFFF,
      date: (((year - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()) & 0xFFFF
    };
  }
  function zipStore(files, date) {
    var stamp = dosStamp(date);
    var locals = [];
    var centrals = [];
    var offset = 0;
    (files || []).forEach(function (file) {
      var name = utf8(file.name);
      var data = file.bytes instanceof Uint8Array ? file.bytes : utf8(file.text || '');
      var crc = crc32(data);
      var local = new Uint8Array(30 + name.length + data.length);
      var view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true);
      view.setUint16(8, 0, true);
      view.setUint16(10, stamp.time, true);
      view.setUint16(12, stamp.date, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, data.length, true);
      view.setUint32(22, data.length, true);
      view.setUint16(26, name.length, true);
      view.setUint16(28, 0, true);
      local.set(name, 30);
      local.set(data, 30 + name.length);
      locals.push(local);
      var central = new Uint8Array(46 + name.length);
      var cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, stamp.time, true);
      cv.setUint16(14, stamp.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(name, 46);
      centrals.push(central);
      offset += local.length;
    });
    var centralSize = 0;
    centrals.forEach(function (part) { centralSize += part.length; });
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);
    return concat(locals.concat(centrals, [eocd]));
  }

  function exportDay(now) {
    if (typeof now === 'string' && /^\d{4}-\d{2}-\d{2}/.test(now)) return now.slice(0, 10);
    var d = now instanceof Date ? now : new Date(now || Date.now());
    if (!isFinite(d.getTime())) d = new Date();
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function exportInstant(now, day) {
    if (now instanceof Date && isFinite(now.getTime())) return now.toISOString();
    if (typeof now === 'string' && Date.parse(now)) return new Date(now).toISOString();
    return day + 'T00:00:00.000Z';
  }
  function isoDay(value) {
    if (value == null || value === '') return '';
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    var t = typeof value === 'number' ? value : Date.parse(value);
    if (!isFinite(t)) return '';
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function ageOn(birthday, day) {
    var b = String(birthday || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    var age = Number(day.slice(0, 4)) - Number(b.slice(0, 4));
    if (Number(day.slice(5, 7)) * 100 + Number(day.slice(8, 10)) < Number(b.slice(5, 7)) * 100 + Number(b.slice(8, 10))) age -= 1;
    if (age < 0 || age > 120) return null;
    return age;
  }
  function heightText(cm) {
    var n = asNumber(cm);
    if (n == null || n <= 0) return '';
    var inches = Math.round(n / 2.54);
    var ft = Math.floor(inches / 12);
    var inch = inches % 12;
    var text = '';
    if (ft) text += ft + ' ft';
    if (inch) text += (text ? ' ' : '') + inch + ' in';
    return text;
  }
  function sexLabel(value) {
    if (value === 'male') return 'Male';
    if (value === 'female') return 'Female';
    return '';
  }
  function goalsText(list) {
    if (!Array.isArray(list)) return stripEmail(list);
    return list.map(stripEmail).filter(Boolean).join('; ');
  }
  function clock(value) {
    var s = clean(value);
    var match = s.match(/^(\d{1,2}):(\d{2})/);
    if (!match) return '';
    var h = Number(match[1]);
    var m = Number(match[2]);
    if (h > 23 || m > 59) return '';
    return pad(h) + ':' + pad(m);
  }
  function serviceOf(profile) {
    var service = profile && (profile.service_type || profile.serviceType) || '';
    if (!service && profile && profile.online_only) service = 'online';
    return SERVICE_LABEL[service] || '';
  }
  function publicPlace(profile, places, tier) {
    if (tier !== 'trainer' && tier !== 'master_trainer') return { service: '', city: '', state: '' };
    var pin = null;
    (Array.isArray(places) ? places : []).some(function (row) {
      if (!row) return false;
      pin = row;
      return !!(row.city || row.public_city || row.region || row.state || row.public_state);
    });
    var city = pin && (pin.city || pin.public_city) || (profile && profile.city) || '';
    var state = pin && (pin.region || pin.state || pin.public_state) || (profile && profile.state) || '';
    return { service: serviceOf(profile), city: stripEmail(city), state: stripEmail(state) };
  }
  function bioEntries(value) {
    if (!value) return [];
    return Array.isArray(value) ? value.filter(Boolean) : [value];
  }
  function numField(row, a, b) {
    if (!row) return null;
    if (row[a] != null && row[a] !== '') return asNumber(row[a]);
    if (b && row[b] != null && row[b] !== '') return asNumber(row[b]);
    return null;
  }
  function textField(row, a, b) {
    if (!row) return '';
    var value = row[a] != null && row[a] !== '' ? row[a] : (b ? row[b] : '');
    return stripEmail(value);
  }

  var PROFILE_HEADERS = [
    'display_name', 'plan', 'tier', 'bio', 'birthday', 'age', 'sex', 'height_cm', 'height',
    'weight_kg', 'weight_lb', 'goals', 'goals_other', 'service', 'public_city', 'public_state',
    'biometrics_saved_at', 'resting_hr', 'resting_position', 'recovery_hr', 'recovery_method', 'recovery_other',
    'hrv', 'hrv_unit', 'hrv_lfhf', 'vo2', 'vo2_unit', 'vo2_note', 'body_fat', 'body_fat_method',
    'lean_mass', 'lean_unit', 'goal_mass', 'goal_unit', 'goal_direction', 'goal_kind',
    'goal_body_fat', 'goal_lean_mass',
    'waist', 'hip', 'girth_unit', 'systolic', 'diastolic', 'snapshot_weight', 'snapshot_weight_unit'
  ];
  function profileRows(input, tier, day) {
    var profile = input.profile || {};
    var info = input.clientInfo || {};
    var place = publicPlace(profile, input.places, tier);
    var birthday = clean(info.birthday || profile.birthday || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) birthday = '';
    var height = asNumber(info.height_cm != null ? info.height_cm : info.heightCm);
    var weight = asNumber(info.weight_kg != null ? info.weight_kg : info.weightKg);
    var base = {
      display_name: stripEmail(profile.display_name || profile.displayName || ''),
      plan: TIER_NAME[tier],
      tier: tier,
      bio: stripEmail(profile.bio),
      birthday: birthday,
      age: ageOn(birthday, day),
      sex: sexLabel(info.sex),
      height_cm: height,
      height: heightText(height),
      weight_kg: weight,
      weight_lb: weight == null ? null : Math.round(weight / LB_PER_KG),
      goals: goalsText(info.goals),
      goals_other: stripEmail(info.goals_other != null ? info.goals_other : info.goalsOther),
      service: place.service,
      public_city: place.city,
      public_state: place.state
    };
    var entries = bioEntries(input.biometrics);
    if (!entries.length) {
      return [Object.assign({}, base, {
        biometrics_saved_at: '', resting_hr: null, resting_position: '', recovery_hr: null, recovery_method: '',
        recovery_other: '', hrv: null, hrv_unit: '', hrv_lfhf: null, vo2: null, vo2_unit: '', vo2_note: '',
        body_fat: null, body_fat_method: '', lean_mass: null, lean_unit: '', goal_mass: null, goal_unit: '',
        goal_direction: '', goal_kind: '', goal_body_fat: null, goal_lean_mass: null, waist: null, hip: null, girth_unit: '', systolic: null,
        diastolic: null, snapshot_weight: null, snapshot_weight_unit: ''
      })];
    }
    return entries.map(function (row) {
      return Object.assign({}, base, {
        biometrics_saved_at: clean(row.saved_at || row.savedAt || ''),
        resting_hr: numField(row, 'resting_hr', 'restingHr'),
        resting_position: textField(row, 'resting_position', 'restingPosition'),
        recovery_hr: numField(row, 'recovery_hr', 'recoveryHr'),
        recovery_method: textField(row, 'recovery_method', 'recoveryMethod'),
        recovery_other: textField(row, 'recovery_other', 'recoveryOther'),
        hrv: numField(row, 'hrv'),
        hrv_unit: textField(row, 'hrv_unit', 'hrvUnit'),
        hrv_lfhf: numField(row, 'hrv_lfhf', 'hrvLfhf'),
        vo2: numField(row, 'vo2'),
        vo2_unit: textField(row, 'vo2_unit', 'vo2Unit'),
        vo2_note: textField(row, 'vo2_note', 'vo2Note'),
        body_fat: numField(row, 'body_fat', 'bodyFat'),
        body_fat_method: textField(row, 'body_fat_method', 'bodyFatMethod'),
        lean_mass: numField(row, 'lean_mass', 'leanMass'),
        lean_unit: textField(row, 'lean_unit', 'leanUnit'),
        goal_mass: numField(row, 'goal_mass', 'goalMass'),
        goal_unit: textField(row, 'goal_unit', 'goalUnit'),
        goal_direction: textField(row, 'goal_direction', 'goalDirection'),
        goal_kind: textField(row, 'goal_kind', 'goalKind'),
        goal_body_fat: numField(row, 'goal_body_fat', 'goalBodyFat'),
        goal_lean_mass: numField(row, 'goal_lean_mass', 'goalLeanMass'),
        waist: numField(row, 'waist'),
        hip: numField(row, 'hip'),
        girth_unit: textField(row, 'girth_unit', 'girthUnit'),
        systolic: numField(row, 'systolic'),
        diastolic: numField(row, 'diastolic'),
        snapshot_weight: numField(row, 'snapshot_weight', 'snapshotWeight'),
        snapshot_weight_unit: textField(row, 'snapshot_weight_unit', 'snapshotWeightUnit')
      });
    });
  }

  function formatLaps(laps) {
    if (!Array.isArray(laps) || !laps.length) return '';
    var parts = [];
    laps.forEach(function (lap, i) {
      if (!lap) return;
      var n = lap.n || (i + 1);
      var lapSec = lap.lapSec != null ? asNumber(lap.lapSec) : (lap.lapMs != null ? round2(Number(lap.lapMs) / 1000) : null);
      var totalSec = lap.totalSec != null ? asNumber(lap.totalSec) : (lap.totalMs != null ? round2(Number(lap.totalMs) / 1000) : null);
      if (lapSec == null && totalSec == null) return;
      var text = String(n) + ':';
      if (lapSec != null) text += ' ' + lapSec + 's';
      if (totalSec != null) text += ' (total ' + totalSec + 's)';
      parts.push(text);
    });
    return parts.join('; ');
  }
  function formatEvents(events, marks) {
    var parts = [];
    if (Array.isArray(events) && events.length) {
      events.forEach(function (ev) {
        if (!ev) return;
        var result = ev.result === 'pass' || ev.result === 'fail' ? ev.result : '';
        var name = stripEmail(ev.name || '');
        if (!name && !result) return;
        var text = ev.lap != null ? 'lap ' + ev.lap : 'lap';
        if (name) text += ' ' + name;
        if (result) text += ': ' + result;
        parts.push(text);
      });
      if (parts.length) return parts.join('; ');
    }
    if (marks && typeof marks === 'object') {
      Object.keys(marks).forEach(function (lap) {
        var result = marks[lap];
        if (result !== 'pass' && result !== 'fail') return;
        parts.push('lap ' + lap + ': ' + result);
      });
    }
    return parts.join('; ');
  }
  function weightOf(row) {
    var unit = row.display_unit || row.displayUnit || row.unit || '';
    var body = row.actual_bodyweight === true || row.actualBodyweight === true || row.planned_bodyweight === true || unit === 'bodyweight';
    if (body) return { weight: null, unit: 'bodyweight' };
    if (row.weight != null && row.actual_weight_kg == null && row.planned_weight_kg == null && row.actualWeight == null) {
      return { weight: asNumber(row.weight), unit: unit };
    }
    var kg = numField(row, 'actual_weight_kg', 'actualWeight');
    if (kg == null) kg = numField(row, 'planned_weight_kg', 'plannedWeight');
    if (kg == null) return { weight: asNumber(row.weight), unit: unit };
    if (unit === 'lb') return { weight: round2(kg / LB_PER_KG), unit: 'lb' };
    return { weight: round2(kg), unit: unit || 'kg' };
  }
  function sameId(a, b) {
    return !!a && !!b && String(a) === String(b);
  }
  function owned(row, userId) {
    if (!userId) return true;
    var owner = row && (row.client_id || row.clientId || row.owner_id || row.ownerId || row.user_id || row.userId || '');
    if (!owner) return true;
    return String(owner) === String(userId);
  }
  var HISTORY_HEADERS = [
    'date', 'workout_name', 'exercise_name', 'mode', 'set_number', 'reps', 'weight', 'weight_unit',
    'work_sec', 'rest_sec', 'hold_sec', 'rounds', 'total_sec', 'lap_times', 'events', 'station_time_sec'
  ];
  function historyFromRemote(sessions, sets, userId) {
    var byId = {};
    (sessions || []).forEach(function (session) {
      if (!session || !owned(session, userId)) return;
      var id = session.id || session.local_id || session.localId;
      if (!id) return;
      byId[id] = session;
    });
    var rows = [];
    (sets || []).forEach(function (set) {
      if (!set || set.removed === true || !owned(set, userId)) return;
      var session = byId[set.session_id || set.sessionId] || null;
      if (!session) return;
      var weight = weightOf(set);
      var circuit = session.origin === 'circuit';
      var reps = numField(set, 'actual_reps', 'actualReps');
      if (reps == null) reps = numField(set, 'planned_reps', 'plannedReps');
      if (reps == null && set.planned_reps_min != null && set.planned_reps_max != null) {
        reps = asNumber(set.planned_reps_min) + '-' + asNumber(set.planned_reps_max);
      }
      rows.push({
        date: isoDay(session.local_date || session.localDate || session.ended_at || session.endedAt),
        workout_name: stripEmail(session.workout_name || session.workoutName || 'Workout'),
        exercise_name: stripEmail(set.exercise_name || set.exerciseName || ''),
        mode: set.mode || '',
        set_number: asNumber(set.set_number != null ? set.set_number : set.setNumber),
        reps: reps,
        weight: weight.weight,
        weight_unit: weight.unit,
        work_sec: numField(set, 'actual_work_sec', 'actualWorkSec') != null ? numField(set, 'actual_work_sec', 'actualWorkSec') : numField(set, 'planned_work_sec', 'plannedWorkSec'),
        rest_sec: numField(set, 'actual_rest_sec', 'actualRestSec') != null ? numField(set, 'actual_rest_sec', 'actualRestSec') : numField(set, 'planned_rest_sec', 'plannedRestSec'),
        hold_sec: numField(set, 'actual_hold_sec', 'actualHoldSec') != null ? numField(set, 'actual_hold_sec', 'actualHoldSec') : numField(set, 'planned_hold_sec', 'plannedHoldSec'),
        rounds: numField(set, 'actual_rounds', 'actualRounds') != null ? numField(set, 'actual_rounds', 'actualRounds') : numField(set, 'planned_rounds', 'plannedRounds'),
        total_sec: numField(set, 'actual_total_sec', 'actualTotalSec'),
        lap_times: formatLaps(set.actual_laps || set.actualLaps),
        events: formatEvents(set.actual_events || set.actualEvents),
        station_time_sec: circuit ? numField(set, 'actual_work_sec', 'actualWorkSec') : null
      });
    });
    return rows;
  }
  function historyFromLocal(sessions, userId) {
    var rows = [];
    (sessions || []).forEach(function (session) {
      if (!session || !owned(session, userId)) return;
      var results = Array.isArray(session.results) ? session.results : [];
      var logged = results.some(function (row) { return row && row.logged !== false; });
      if (!logged) return;
      results.forEach(function (row) {
        if (!row || row.logged === false) return;
        var weight = weightOf(row);
        rows.push({
          date: isoDay(session.local_date || session.localDate || session.endedAt || session.ended_at || session.startedAt),
          workout_name: stripEmail(session.workoutName || session.workout_name || 'Workout'),
          exercise_name: stripEmail(row.name || row.exercise_name || ''),
          mode: row.mode || '',
          set_number: asNumber(row.set),
          reps: row.reps == null || row.reps === '' ? null : (asNumber(row.reps) != null ? asNumber(row.reps) : stripEmail(row.reps)),
          weight: weight.weight,
          weight_unit: weight.unit,
          work_sec: asNumber(row.workSec != null ? row.workSec : row.work_sec),
          rest_sec: asNumber(row.restSec != null ? row.restSec : row.rest_sec),
          hold_sec: asNumber(row.holdSec != null ? row.holdSec : row.hold_sec),
          rounds: asNumber(row.rounds),
          total_sec: row.durationMs != null ? round2(Number(row.durationMs) / 1000) : asNumber(row.totalSec),
          lap_times: formatLaps(row.laps),
          events: formatEvents(row.events, row.eventResults),
          station_time_sec: session.origin === 'circuit' ? asNumber(row.workSec != null ? row.workSec : row.stationSec) : null
        });
      });
    });
    return rows;
  }
  function sortHistory(rows) {
    return rows.slice().sort(function (a, b) {
      if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
      if (a.workout_name !== b.workout_name) return String(a.workout_name).localeCompare(String(b.workout_name));
      return (a.set_number || 0) - (b.set_number || 0);
    });
  }

  var CALENDAR_HEADERS = ['date', 'workout_name', 'start_time', 'end_time', 'presence', 'status'];
  function sessionBrief(row, userId) {
    if (!row || !owned(row, userId)) return null;
    var status = row.status || '';
    if (!status) {
      var results = row.results;
      if (Array.isArray(results) && results.some(function (item) { return item && item.logged !== false; })) status = 'completed';
    }
    if (status !== 'completed' && status !== 'ended_early') return null;
    var date = isoDay(row.local_date || row.localDate || row.ended_at || row.endedAt || row.started_at || row.startedAt);
    if (!date) return null;
    return {
      date: date,
      workoutId: String(row.workout_id || row.workoutId || ''),
      programId: String(row.program_id || row.programId || ''),
      name: stripEmail(row.workout_name || row.workoutName || 'Workout'),
      id: String(row.id || row.local_id || row.localId || '')
    };
  }
  function entryBrief(row, userId) {
    if (!row || !owned(row, userId)) return null;
    var date = String(row.day || row.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    return {
      date: date,
      name: stripEmail(row.workout_name || row.workoutName || 'Workout') || 'Workout',
      workoutId: String(row.workout_local_id || row.workoutId || ''),
      id: String(row.local_id || row.localId || row.id || ''),
      start: clock(row.starts_at != null ? row.starts_at : row.start),
      end: clock(row.ends_at != null ? row.ends_at : row.end),
      presence: row.presence === 'trainer' ? 'Trainer present' : 'Solo'
    };
  }
  function sessionMatches(entry, session) {
    if (!entry || !session || entry.date !== session.date) return false;
    if (sameId(session.programId, entry.id)) return true;
    if (sameId(session.workoutId, entry.workoutId)) return true;
    return false;
  }
  function calendarRows(entries, briefs) {
    briefs = briefs || [];
    var used = {};
    var rows = [];
    (entries || []).forEach(function (entry) {
      var done = false;
      briefs.forEach(function (session, index) {
        if (done || !sessionMatches(entry, session)) return;
        done = true;
        used[index] = true;
      });
      rows.push({
        date: entry.date,
        workout_name: entry.name,
        start_time: entry.start,
        end_time: entry.end,
        presence: entry.presence,
        status: done ? 'Completed' : 'Scheduled'
      });
    });
    briefs.forEach(function (session, index) {
      if (used[index]) return;
      rows.push({
        date: session.date,
        workout_name: session.name,
        start_time: '',
        end_time: '',
        presence: '',
        status: 'Unscheduled'
      });
    });
    rows.sort(function (a, b) {
      if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
      if (a.start_time !== b.start_time) return String(a.start_time).localeCompare(String(b.start_time));
      return String(a.workout_name).localeCompare(String(b.workout_name));
    });
    return rows;
  }

  function repsOf(config) {
    var c = config || {};
    if (c.repsType === 'number') return asNumber(c.count);
    if (c.repsType === 'range' && c.min != null && c.max != null) return asNumber(c.min) + '-' + asNumber(c.max);
    if (c.repsType === 'static') return 'static';
    return null;
  }
  function exerciseOf(ex) {
    ex = ex || {};
    var c = ex.modeConfig || {};
    var weight = ex.weight || {};
    var unit = weight.unit || '';
    return {
      name: stripEmail(ex.name),
      mode: ex.mode || '',
      sets: asNumber(ex.sets),
      reps: repsOf(c),
      weight: unit === 'bodyweight' ? null : asNumber(weight.value),
      weight_unit: unit,
      work_sec: asNumber(c.workSec),
      rest_sec: asNumber(c.restSec),
      notes: stripEmail(ex.notes),
      groupId: ex.groupId ? String(ex.groupId) : ''
    };
  }
  function notDeleted(row) {
    return row && row.deleted !== true && row.deleted !== 'true' && !row.deleted_at;
  }
  function otherPersonsWorkout(row) {
    return !!(row && (row.remoteOwnerId || row.remote_owner_id));
  }
  function workoutRecord(row, source) {
    if (!notDeleted(row) || otherPersonsWorkout(row)) return null;
    var items = Array.isArray(row.items) ? row.items : [];
    return {
      name: stripEmail(row.name || 'Workout') || 'Workout',
      source: source,
      exercises: items.map(exerciseOf)
    };
  }
  var WORKOUT_HEADERS = ['workout_name', 'source', 'exercise_name', 'mode', 'sets', 'reps', 'weight', 'weight_unit', 'work_sec', 'rest_sec', 'notes'];
  function workoutCsv(records) {
    var rows = [];
    (records || []).forEach(function (workout) {
      var exercises = workout.exercises && workout.exercises.length ? workout.exercises : [exerciseOf({})];
      exercises.forEach(function (ex) {
        rows.push({
          workout_name: workout.name,
          source: workout.source,
          exercise_name: ex.name,
          mode: ex.mode,
          sets: ex.sets,
          reps: ex.reps,
          weight: ex.weight,
          weight_unit: ex.weight_unit,
          work_sec: ex.work_sec,
          rest_sec: ex.rest_sec,
          notes: ex.notes
        });
      });
    });
    return rows;
  }

  function stationExercise(station) {
    if (!station) return '';
    if (station.exercise && station.exercise.name) return stripEmail(station.exercise.name);
    if (Array.isArray(station.exercises)) {
      return station.exercises.map(function (ex) { return stripEmail(ex && ex.name); }).filter(Boolean).join('; ');
    }
    return stripEmail(station.name || '');
  }
  function circuitRecord(row) {
    if (!row) return null;
    var data = row.data && typeof row.data === 'object' ? row.data : row;
    var stations = Array.isArray(data.stations) ? data.stations : [];
    var order = Array.isArray(data.order) ? data.order.map(String) : [];
    var byId = {};
    stations.forEach(function (station) {
      if (station && station.id) byId[String(station.id)] = station;
    });
    var ordered = [];
    order.forEach(function (id) {
      if (byId[id]) ordered.push(byId[id]);
    });
    if (!ordered.length) ordered = stations.slice();
    var clock = data.clock || row.clock || {};
    return {
      name: stripEmail(row.name || data.name || 'Group circuit') || 'Group circuit',
      workSec: asNumber(clock.workSec != null ? clock.workSec : row.workSec),
      moveSec: asNumber(clock.moveSec != null ? clock.moveSec : row.moveSec),
      rounds: asNumber(clock.rounds != null ? clock.rounds : row.rounds),
      stations: ordered.map(function (station, index) {
        return {
          name: stripEmail(station.name || stationExercise(station) || 'Station') || 'Station',
          exercise: stationExercise(station),
          order: index + 1
        };
      })
    };
  }
  var CIRCUIT_HEADERS = ['circuit_name', 'station', 'exercise', 'station_order', 'work_sec', 'move_sec', 'rounds'];
  function circuitCsv(records) {
    var rows = [];
    (records || []).forEach(function (circuit) {
      var stations = circuit.stations && circuit.stations.length ? circuit.stations : [{ name: '', exercise: '', order: null }];
      stations.forEach(function (station) {
        rows.push({
          circuit_name: circuit.name,
          station: station.name,
          exercise: station.exercise,
          station_order: station.order,
          work_sec: circuit.workSec,
          move_sec: circuit.moveSec,
          rounds: circuit.rounds
        });
      });
    });
    return rows;
  }

  function withBom(text) {
    var body = utf8(text);
    var out = new Uint8Array(body.length + 3);
    out[0] = 0xEF;
    out[1] = 0xBB;
    out[2] = 0xBF;
    out.set(body, 3);
    return out;
  }
  function buildExport(input) {
    input = input || {};
    var tier = tierOf(input.tier || input.profile || 'free_client');
    var day = exportDay(input.now || input.exportedAt);
    var when = exportInstant(input.now || input.exportedAt, day);
    var userId = input.userId || (input.profile && (input.profile.id || input.profile.user_id)) || '';
    var profiles = profileRows(input, tier, day);
    var remoteSessions = Array.isArray(input.sessions) ? input.sessions : [];
    var history = remoteSessions.length
      ? historyFromRemote(remoteSessions, input.sets || [], userId)
      : historyFromLocal(input.localSessions || [], userId);
    history = sortHistory(history);
    var scheduleSource = mergeSchedule(input.schedule, input.localPrograms, userId, input.programDrops);
    var sessionSource = remoteSessions.length ? remoteSessions : (input.localSessions || []);
    var entries = [];
    (scheduleSource || []).forEach(function (row) {
      var entry = entryBrief(row, userId);
      if (entry) entries.push(entry);
    });
    var briefs = [];
    (sessionSource || []).forEach(function (row) {
      var brief = sessionBrief(row, userId);
      if (brief) briefs.push(brief);
    });
    var calendar = calendarRows(entries, briefs);
    var workouts = [];
    if (allowsWorkouts(tier)) {
      (input.workouts || []).forEach(function (row) {
        var record = workoutRecord(row, 'own');
        if (record) workouts.push(record);
      });
      if (tier === 'enthusiast') {
        (input.copies || []).forEach(function (row) {
          var copy = workoutRecord(row, 'copy');
          if (copy) workouts.push(copy);
        });
      }
    }
    var circuits = [];
    if (allowsCircuits(tier)) {
      (input.circuits || []).forEach(function (row) {
        var circuit = circuitRecord(row);
        if (circuit) circuits.push(circuit);
      });
    }
    var identity = profiles[0] || {};
    var data = {
      app: APP_NAME,
      exportDate: day,
      exportedAt: when,
      tier: tier,
      plan: TIER_NAME[tier],
      userId: userId ? String(userId) : '',
      profile: {
        displayName: identity.display_name || '',
        plan: identity.plan || TIER_NAME[tier],
        tier: tier,
        bio: identity.bio || '',
        birthday: identity.birthday || '',
        age: identity.age,
        sex: identity.sex || '',
        heightCm: identity.height_cm,
        height: identity.height || '',
        weightKg: identity.weight_kg,
        weightLb: identity.weight_lb,
        goals: identity.goals || '',
        goalsOther: identity.goals_other || '',
        service: identity.service || '',
        publicCity: identity.public_city || '',
        publicState: identity.public_state || ''
      },
      biometrics: bioEntries(input.biometrics).map(function (row, index) {
        var flat = profiles[index] || {};
        return {
          savedAt: flat.biometrics_saved_at || '',
          restingHr: flat.resting_hr,
          restingPosition: flat.resting_position || '',
          recoveryHr: flat.recovery_hr,
          recoveryMethod: flat.recovery_method || '',
          recoveryOther: flat.recovery_other || '',
          hrv: flat.hrv,
          hrvUnit: flat.hrv_unit || '',
          hrvLfhf: flat.hrv_lfhf,
          vo2: flat.vo2,
          vo2Unit: flat.vo2_unit || '',
          vo2Note: flat.vo2_note || '',
          bodyFat: flat.body_fat,
          bodyFatMethod: flat.body_fat_method || '',
          leanMass: flat.lean_mass,
          leanUnit: flat.lean_unit || '',
          goalMass: flat.goal_mass,
          goalUnit: flat.goal_unit || '',
          goalDirection: flat.goal_direction || '',
          goalKind: flat.goal_kind || '',
          goalBodyFat: flat.goal_body_fat,
          goalLeanMass: flat.goal_lean_mass,
          waist: flat.waist,
          hip: flat.hip,
          girthUnit: flat.girth_unit || '',
          systolic: flat.systolic,
          diastolic: flat.diastolic,
          snapshotWeight: flat.snapshot_weight,
          snapshotWeightUnit: flat.snapshot_weight_unit || ''
        };
      }),
      workoutHistory: history,
      calendar: calendar
    };
    if (allowsWorkouts(tier)) data.workouts = workouts;
    if (allowsCircuits(tier)) data.groupCircuits = circuits;
    var files = [
      { name: 'profile-and-biometrics.csv', text: toCsv(PROFILE_HEADERS, profiles) },
      { name: 'workout-history.csv', text: toCsv(HISTORY_HEADERS, history) },
      { name: 'calendar-schedule.csv', text: toCsv(CALENDAR_HEADERS, calendar) }
    ];
    if (allowsWorkouts(tier)) files.push({ name: 'workouts.csv', text: toCsv(WORKOUT_HEADERS, workoutCsv(workouts)) });
    if (allowsCircuits(tier)) files.push({ name: 'group-circuits.csv', text: toCsv(CIRCUIT_HEADERS, circuitCsv(circuits)) });
    var json = JSON.stringify(data, null, 2) + '\n';
    files.push({ name: 'coach-trainer-app-backup.json', text: json });
    var packed = files.map(function (file) {
      var csv = file.name.slice(-4) === '.csv';
      return { name: file.name, bytes: csv ? withBom(file.text) : utf8(file.text) };
    });
    return {
      filename: 'coach-trainer-app-data-' + day + '.zip',
      exportDate: day,
      tier: tier,
      files: files,
      data: data,
      zip: zipStore(packed, when)
    };
  }

  function programsApi() {
    if (root && root.WBPrograms && root.WBPrograms.merge && root.WBPrograms.forOwner) return root.WBPrograms;
    if (typeof require === 'function') {
      try { return require('./programs.js'); } catch (e) { return null; }
    }
    return null;
  }
  function ownPrograms(list, userId) {
    var out = [];
    (list || []).forEach(function (row, index) {
      if (!row) return;
      var owner = row.ownerId || row.owner_id || '';
      if (owner && userId && String(owner) !== String(userId)) return;
      var copy = Object.assign({}, row);
      if (!copy.ownerId && userId) copy.ownerId = String(userId);
      if (!copy.id) copy.id = copy.local_id || copy.localId || ('local-' + index + '-' + (copy.date || copy.day || ''));
      out.push(copy);
    });
    return out;
  }
  function placeholderName(name) {
    var text = stripEmail(name);
    return !text || text === 'Workout';
  }
  // Remote program_entries from mySchedule omit workout_name and the clock.
  // Keep a real name and start/end from the device row when the server copy has neither.
  function fillScheduleGaps(rows, local) {
    var byId = {};
    (local || []).forEach(function (row) {
      var id = String((row && (row.id || row.local_id || row.localId)) || '');
      if (id) byId[id] = row;
    });
    return (rows || []).map(function (row) {
      if (!row) return row;
      var id = String(row.id || row.local_id || row.localId || '');
      var src = byId[id];
      if (!src) return row;
      var next = Object.assign({}, row);
      var localName = src.workoutName || src.workout_name;
      var remoteName = next.workoutName || next.workout_name;
      if (placeholderName(remoteName) && localName && !placeholderName(localName)) {
        next.workoutName = stripEmail(localName);
        next.workout_name = next.workoutName;
      }
      if (!next.start && !next.starts_at && (src.start || src.starts_at)) next.start = src.start || src.starts_at;
      if (!next.end && !next.ends_at && (src.end || src.ends_at)) next.end = src.end || src.ends_at;
      return next;
    });
  }
  function mergeSchedule(remote, local, userId, dropped) {
    var ownLocal = ownPrograms(local, userId);
    var ownRemote = [];
    (remote || []).forEach(function (row) {
      if (row && owned(row, userId)) ownRemote.push(row);
    });
    var programs = programsApi();
    var merged;
    if (programs) {
      merged = programs.forOwner(programs.merge(ownLocal, ownRemote, userId, { dropped: dropped || {} }), userId);
    } else {
      merged = ownRemote.length ? ownRemote : ownLocal;
    }
    return fillScheduleGaps(merged, ownLocal);
  }
  function isMissing(err) {
    if (err && err.missing === true) return true;
    var msg = String((err && (err.message || err.details || err.hint || err.code)) || err || '');
    return /schema cache|does not exist|PGRST202|PGRST204|PGRST205|42P01|42883|could not find the function|not available yet|(?:isn't|aren't) available right now|not on the server yet|until the .+ SQL is applied|stay on this device/i.test(msg);
  }
  function soft(auth, name, fallback, args) {
    if (!auth || typeof auth[name] !== 'function') return Promise.resolve({ ok: true, value: fallback, missing: true });
    var pending;
    try { pending = auth[name].apply(auth, args || []); }
    catch (err) { return Promise.resolve(isMissing(err) ? { ok: true, value: fallback, missing: true } : { ok: false, error: err }); }
    return Promise.resolve(pending).then(function (value) {
      if (value && value.error === true && !value.unavailable) return { ok: false, error: new Error(LOAD_ERROR) };
      return { ok: true, value: value == null ? fallback : value, missing: !!(value && value.unavailable) };
    }, function (err) {
      if (isMissing(err)) return { ok: true, value: fallback, missing: true };
      return { ok: false, error: err };
    });
  }
  function readSchedule(auth, userId) {
    function thin() {
      return soft(auth, 'mySchedule', { unavailable: true, entries: [] });
    }
    // programEntries pages with the same keyset helper as programEntriesFor.
    // One unpaged select would stop at 1000 rows and the merge would drop the rest.
    if (!auth || typeof auth.programEntries !== 'function') return thin();
    return soft(auth, 'programEntries', [], [userId]).then(function (result) {
      if (!result || result.ok === false) return result;
      if (result.missing) return thin();
      return { ok: true, value: result.value };
    });
  }
  function arrayOf(value, key) {
    if (Array.isArray(value)) return value;
    if (value && Array.isArray(value[key])) return value[key];
    return [];
  }
  function localBag(env) {
    return Promise.resolve().then(function () {
      return env && typeof env.local === 'function' ? env.local() : null;
    }).then(function (value) {
      value = value || {};
      return {
        workouts: Array.isArray(value.workouts) ? value.workouts : [],
        sessions: Array.isArray(value.sessions) ? value.sessions : [],
        programs: Array.isArray(value.programs) ? value.programs : [],
        programDrops: value.programDrops && typeof value.programDrops === 'object' ? value.programDrops : {}
      };
    }, function () {
      return { workouts: [], sessions: [], programs: [], programDrops: {} };
    });
  }
  function collect(env) {
    env = env || {};
    var auth = env.auth;
    if (!auth || typeof auth.session !== 'function' || typeof auth.profile !== 'function') {
      return Promise.reject(new Error('Sign in to download your data.'));
    }
    return Promise.all([
      Promise.resolve().then(function () { return auth.session(); }),
      Promise.resolve().then(function () { return auth.profile(); }),
      localBag(env)
    ]).then(function (head) {
      var session = head[0];
      var profile = head[1];
      var local = head[2];
      var user = session && session.user;
      if (!user || !user.id || !profile) throw new Error('Sign in to download your data.');
      var tier = tierOf(profile);
      var jobs = [
        soft(auth, 'clientInfo', null),
        soft(auth, 'biometrics', null),
        soft(auth, 'myHistory', { unavailable: true, sessions: [], sets: [] }),
        readSchedule(auth, user.id)
      ];
      var names = ['info', 'bio', 'history', 'schedule'];
      if (tier === 'trainer' || tier === 'master_trainer') {
        jobs.push(soft(auth, 'myServiceLocations', []));
        names.push('places');
      }
      if (allowsWorkouts(tier)) {
        jobs.push(soft(auth, 'accountPull', []));
        names.push('workouts');
      }
      if (tier === 'enthusiast') {
        jobs.push(soft(auth, 'workoutCopies', []));
        names.push('copies');
      }
      if (allowsCircuits(tier)) {
        jobs.push(soft(auth, 'circuits', []));
        names.push('circuits');
      }
      return Promise.all(jobs).then(function (vals) {
        var bag = {};
        var i;
        for (i = 0; i < names.length; i++) {
          if (vals[i] && vals[i].ok === false) throw new Error(LOAD_ERROR);
          bag[names[i]] = vals[i] ? vals[i].value : null;
        }
        var remoteSessions = arrayOf(bag.history, 'sessions');
        var remoteSets = arrayOf(bag.history, 'sets');
        var remoteSchedule = arrayOf(bag.schedule, 'entries');
        var remoteWorkouts = arrayOf(bag.workouts, 'workouts');
        var remoteCopies = arrayOf(bag.copies, 'copies');
        var remoteCircuits = arrayOf(bag.circuits, 'circuits');
        var ownLocal = [];
        var copyLocal = [];
        if (allowsWorkouts(tier) && !remoteWorkouts.length) {
          local.workouts.forEach(function (row) {
            if (!row || otherPersonsWorkout(row)) return;
            if (row.sourceTrainerId || row.source_trainer_id) copyLocal.push(row);
            else ownLocal.push(row);
          });
        } else if (tier === 'enthusiast' && !remoteCopies.length) {
          local.workouts.forEach(function (row) {
            if (row && (row.sourceTrainerId || row.source_trainer_id) && !otherPersonsWorkout(row)) copyLocal.push(row);
          });
        }
        return buildExport({
          now: env.now || new Date(),
          userId: user.id,
          tier: tier,
          profile: profile,
          clientInfo: bag.info,
          biometrics: bag.bio,
          places: bag.places || [],
          sessions: remoteSessions,
          sets: remoteSets,
          localSessions: remoteSessions.length ? [] : local.sessions,
          schedule: remoteSchedule,
          localPrograms: local.programs,
          programDrops: local.programDrops || {},
          workouts: allowsWorkouts(tier) ? (remoteWorkouts.length ? remoteWorkouts : ownLocal) : [],
          copies: tier === 'enthusiast' ? (remoteCopies.length ? remoteCopies : copyLocal) : [],
          circuits: allowsCircuits(tier) ? remoteCircuits : []
        });
      });
    }, function (err) {
      if (err && err.message === 'Sign in to download your data.') throw err;
      if (err && err.message === LOAD_ERROR) throw err;
      throw new Error(LOAD_ERROR);
    });
  }
  function saveZip(bundle) {
    if (!bundle || !bundle.zip) throw new Error(LOAD_ERROR);
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return bundle;
    var blob = new Blob([bundle.zip], { type: 'application/zip' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = bundle.filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 2500);
    return bundle;
  }

  var api = {
    TITLE: TITLE,
    INTRO: INTRO,
    FREE_NOTE: FREE_NOTE,
    DOWNLOAD_LABEL: DOWNLOAD_LABEL,
    CANCEL_LABEL: CANCEL_LABEL,
    LOAD_ERROR: LOAD_ERROR,
    tierOf: tierOf,
    included: included,
    allowsWorkouts: allowsWorkouts,
    allowsCircuits: allowsCircuits,
    sheetModel: sheetModel,
    sheetHtml: sheetHtml,
    csvCell: csvCell,
    toCsv: toCsv,
    crc32: crc32,
    zipStore: zipStore,
    buildExport: buildExport,
    collect: collect,
    saveZip: saveZip
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBDownload = api;
})(typeof window !== 'undefined' ? window : this);
