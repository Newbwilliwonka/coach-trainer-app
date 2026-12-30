/* Speed Skills drill setup. Phone upright: name, units, a 182 by 97 meter grid,
   numbered cones, and one row per path including a revisit.
   Browser: window.WBDrills. Loaded only on the setup route. */
(function (root) {
  'use strict';

  var G = null;
  var ctx = null;
  var draft = null;
  // Cone starts unselected so one thumb can pan the grid. Tapping Cone turns editing on.
  var coneMode = false;
  // '' | 'start' | 'finish'. Mutually exclusive with Cone and hurdle placement.
  var flagAdjust = '';
  var originalName = '';
  var editingId = '';
  var preferCones = false;
  var busy = false;
  var life = 0;
  var cam = null;
  var observer = null;
  var pointers = {};
  var active = null;
  var pinch = null;
  var pinched = false;
  var dragging = 0;
  var layoutTries = 0;
  var startMark = null;
  var lastRoute = [];
  var runPlan = null;
  var playing = false;
  var holdDot = '';
  var playRaf = 0;
  var playWait = 0;
  var dotLap = -1;
  var dotU = 0;
  var stepLap = -1;
  var sheetLap = -1;
  var sheetNote = '';
  var destOpen = -1;
  var renaming = false;
  var renameBase = '';
  var placeLap = -1;
  var eventSheetLap = -1;
  var hurdleDrag = null;
  var hurdleNote = '';
  // Id of the drill whose save removed hurdles, set only after that save succeeds.
  var hurdleNoteAfterSave = '';
  var hurdleNoteFromSave = false;
  var CONE = '#ea580c';
  var PATH = '#2563eb';
  var INK = '#111827';

  function math() {
    G = root.WBDrillMath || G;
    return G;
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function trim(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }
  function spin(label) {
    return root.WBSpinner ? WBSpinner.html({ label: label || 'Saving' }) : '';
  }
  function coneByN(n) {
    var i;
    var list = draft && draft.cones || [];
    for (i = 0; i < list.length; i++) if (list[i].n === n) return list[i];
    return null;
  }
  function nextNumber() {
    var n = 0;
    (draft.cones || []).forEach(function (cone) { if (cone.n > n) n = cone.n; });
    return n + 1;
  }
  function pathEnd() {
    if (!draft || !draft.segments.length) {
      return draft && draft.cones.length ? draft.cones[0].n : 0;
    }
    return draft.segments[draft.segments.length - 1].to;
  }
  function pathPoints() {
    if (!draft || !draft.segments.length) return [];
    var first = coneByN(draft.segments[0].from);
    if (!first) return null;
    var pts = [first];
    var i;
    for (i = 0; i < draft.segments.length; i++) {
      var next = coneByN(draft.segments[i].to);
      if (!next) return null;
      pts.push(next);
    }
    return pts;
  }
  function currentTurns() {
    var empty = (draft.segments || []).map(function () { return { degrees: 0, side: null }; });
    var pts = pathPoints();
    if (!pts || pts.length < 3) return empty;
    var sides = math().turnSides(pts, draft.start);
    return draft.segments.map(function (seg, i) {
      if (i === 0) return { degrees: 0, side: null };
      return sides[i - 1] || { degrees: null, side: null };
    });
  }
  function degreeLabel(degrees) {
    if (degrees == null) return '';
    var shown = Math.round(degrees * 10) / 10;
    if (shown === 0) shown = 0;
    if (Math.abs(shown - Math.round(shown)) < 0.0005) shown = Math.round(shown);
    return shown + '°';
  }
  function angleText(index, turn) {
    if (index === 0 || !turn || turn.degrees == null) return '–';
    return degreeLabel(turn.degrees);
  }
  function defaultUnit() {
    return draft && draft.unit === 'metric' ? 'm' : 'yd';
  }
  function parseDistance(text) {
    var raw = trim(text);
    // A trailing point ("3.") is the same distance as "3" once typing is done.
    if (!/^(0|[1-9][0-9]{0,6})(\.[0-9]{0,6})?$/.test(raw)) return null;
    var n = Number(raw);
    if (!(n > 0) || n > 10000) return null;
    return n;
  }
  function formatNum(n) {
    if (!finite(n)) return '';
    var rounded = Math.round(n * 10) / 10;
    // A tiny positive distance must not show 0, because 0 is not a valid distance.
    if (n > 0 && !(rounded > 0)) return '0.1';
    return String(rounded);
  }
  function formatAutoDistance(n) {
    if (!finite(n) || !(n > 0)) return '';
    var rounded = Math.round(n * 10) / 10;
    // A tiny positive leg must not show 0, because 0 is not a valid distance.
    if (!(rounded > 0)) return '0.1';
    return String(rounded);
  }
  function clearAutoDistance(seg) {
    if (!seg) return;
    delete seg.autoExact;
    delete seg.autoShown;
  }
  function rememberAutoDistance(seg, exact, shown) {
    if (!seg) return;
    if (!(exact > 0) || !finite(exact) || !shown) {
      clearAutoDistance(seg);
      return;
    }
    seg.autoExact = exact;
    seg.autoShown = shown;
  }
  function autoDistanceStillShown(seg) {
    return !!(seg && seg.autoExact > 0 && finite(seg.autoExact) && seg.autoShown != null && trim(seg.distanceText) === seg.autoShown);
  }
  // Fit and Save use the real measured length while the box still shows the
  // auto-filled rounding. A later manual edit uses the typed number instead.
  function distanceForCheck(seg) {
    if (autoDistanceStillShown(seg)) return seg.autoExact;
    return parseDistance(seg.distanceText);
  }
  function coneByNIn(cones, n) {
    var i;
    for (i = 0; i < (cones || []).length; i++) {
      if (cones[i] && cones[i].n === n) return cones[i];
    }
    return null;
  }
  // A saved auto-filled leg stores the real measured length. When that saved
  // length still matches the cones, show the clean 1-decimal box again.
  function restoreAutoDistances(cones, segments) {
    (segments || []).forEach(function (seg) {
      if (!seg) return;
      var saved = Number(seg.distanceText);
      if (!finite(saved) || !(saved > 0)) return;
      var a = coneByNIn(cones, seg.from);
      var b = coneByNIn(cones, seg.to);
      if (!a || !b) return;
      var unit = seg.distanceUnit === 'ft' ? 'ft' : (seg.distanceUnit === 'm' ? 'm' : 'yd');
      var measured = math().distance(a, b, unit);
      if (measured == null || !finite(measured) || !(measured > 0)) return;
      if (Math.abs(measured - saved) > 0.001) return;
      var shown = formatAutoDistance(measured);
      if (!shown) return;
      seg.distanceText = shown;
      rememberAutoDistance(seg, measured, shown);
    });
  }
  function gridCaption() {
    var unit = draft && draft.unit === 'metric' ? 'm' : 'yd';
    var box = math().coneLimit(unit);
    function one(n) { return String(Math.round(n * 10) / 10); }
    return one(box.length) + ' × ' + one(box.width) + ' ' + unit;
  }
  function clampToField(x, y) {
    var box = math().bounds();
    var cx = Math.min(box.maxX, Math.max(box.minX, x));
    var cy = Math.min(box.maxY, Math.max(box.minY, y));
    return { x: Math.round(cx * 1000000) / 1000000, y: Math.round(cy * 1000000) / 1000000 };
  }
  function blank() {
    return { name: '', unit: 'imperial', start: 'right', word: 'lap', cones: [], segments: [], startFlag: null, finishFlag: null, error: '' };
  }
  function paceWord(value) {
    return math() && math().paceWord ? math().paceWord(value) : (value === 'leg' ? 'leg' : 'lap');
  }
  function wordLabel(kind) {
    var word = paceWord(draft && draft.word);
    if (kind === 'header') return word === 'leg' ? 'LEG' : 'LAP';
    if (kind === 'add') return word === 'leg' ? '+ leg' : '+ lap';
    if (kind === 'title') return word === 'leg' ? 'Leg' : 'Lap';
    return word;
  }
  function fromRow(row) {
    var data = row && row.data || {};
    var unit = row && row.unit === 'metric' ? 'metric' : 'imperial';
    var raw = Array.isArray(data.cones) ? data.cones : [];
    var cones = raw.map(function (cone, i) {
      var n = cone && finite(cone.n) ? cone.n : i + 1;
      var x = cone && finite(cone.x) ? cone.x : 24 + i * 14;
      var y = cone && finite(cone.y) ? cone.y : 27.5;
      var spot = clampToField(x, y);
      return { n: n, x: spot.x, y: spot.y };
    });
    var segments = (Array.isArray(data.segments) ? data.segments : []).map(function (seg) {
      var unitName = seg && (seg.distanceUnit === 'ft' || seg.distanceUnit === 'm' || seg.distanceUnit === 'yd')
        ? seg.distanceUnit
        : (unit === 'metric' ? 'm' : 'yd');
      // Yard mode always shows yards. An older drill saved in feet is shown as the same distance in yards.
      var savedFeet = unit !== 'metric' && unitName === 'ft';
      if (savedFeet) unitName = 'yd';
      var distanceText = seg && seg.distance != null ? String(seg.distance) : '';
      if (savedFeet && seg.distance != null && finite(Number(seg.distance))) {
        distanceText = formatNum(math().convert(Number(seg.distance), 'ft', 'yd'));
      }
      var move = seg && (seg.move === 'shuffle' || seg.move === 'backpedal') ? seg.move : 'sprint';
      var turnChoice = seg && (seg.turn === 'left' || seg.turn === 'right' || seg.turn === 'back') ? seg.turn : 'auto';
      var rowSeg = {
        from: seg.from,
        to: seg.to,
        distanceText: distanceText,
        distanceUnit: unitName,
        event: seg && seg.event ? String(seg.event) : '',
        move: move,
        turnChoice: turnChoice,
        bad: false
      };
      if (math() && math().copyEventFields) math().copyEventFields(seg, rowSeg);
      return rowSeg;
    });
    restoreAutoDistances(cones, segments);
    var start = data.start === 'left' || data.start === 'right'
      ? data.start
      : math().startFromSegments(data.segments);
    return {
      name: row && row.name ? String(row.name) : '',
      unit: unit,
      start: start,
      word: paceWord(data.word),
      cones: cones,
      segments: segments,
      startFlag: math() && math().cloneFlagOffset ? math().cloneFlagOffset(data.startFlag) : null,
      finishFlag: math() && math().cloneFlagOffset ? math().cloneFlagOffset(data.finishFlag) : null,
      error: ''
    };
  }

  function canvasEl() { return document.getElementById('drill-canvas'); }
  function yardToScreen(x, y) {
    return {
      x: cam.originX + x * cam.pxPerYard,
      y: cam.originY + (math().GRID_WIDTH_YD - y) * cam.pxPerYard
    };
  }
  function screenToYard(sx, sy) {
    return {
      x: (sx - cam.originX) / cam.pxPerYard,
      y: math().GRID_WIDTH_YD - (sy - cam.originY) / cam.pxPerYard
    };
  }
  function fieldPx() {
    var canvas = canvasEl();
    var w = canvas ? canvas.clientWidth : 0;
    var h = canvas ? canvas.clientHeight : 0;
    var fit = math().scale(Math.max(1, w), Math.max(1, h));
    return fit ? fit.pxPerYard : 2;
  }
  function centerDraftOnField() {
    if (!draft || !draft.cones.length || !math() || !math().bounds) return;
    var box = math().bounds();
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    draft.cones.forEach(function (cone) {
      minX = Math.min(minX, cone.x);
      maxX = Math.max(maxX, cone.x);
      minY = Math.min(minY, cone.y);
      maxY = Math.max(maxY, cone.y);
    });
    var dx = (box.minX + box.maxX) / 2 - (minX + maxX) / 2;
    var dy = (box.minY + box.maxY) / 2 - (minY + maxY) / 2;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return;
    draft.cones.forEach(function (cone) {
      var x = cone.x + dx;
      var y = cone.y + dy;
      if (x < box.minX) x = box.minX;
      if (x > box.maxX) x = box.maxX;
      if (y < box.minY) y = box.minY;
      if (y > box.maxY) y = box.maxY;
      cone.x = x;
      cone.y = y;
    });
  }
  function fitField() {
    var canvas = canvasEl();
    if (!canvas || !cam) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    var fit = math().scale(Math.max(1, w), Math.max(1, h));
    if (!fit) return;
    cam.pxPerYard = fit.pxPerYard;
    // Grid sits on the top and left edges of the panel. Extra space stays at the bottom or right.
    cam.originX = 0;
    cam.originY = 0;
  }
  function fitCones() {
    if (!draft || !draft.cones.length) return fitField();
    var canvas = canvasEl();
    if (!canvas || !cam) return;
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    draft.cones.forEach(function (cone) {
      minX = Math.min(minX, cone.x);
      maxX = Math.max(maxX, cone.x);
      minY = Math.min(minY, cone.y);
      maxY = Math.max(maxY, cone.y);
    });
    var span = Math.max(maxX - minX, maxY - minY, 8);
    var pad = Math.max(4, span * 0.28);
    var x0 = minX - pad;
    var x1 = maxX + pad;
    var y0 = minY - pad;
    var y1 = maxY + pad;
    // Keep the frame on the field so Fit does not open blank off-field corners.
    var fieldW = math().GRID_LENGTH_YD;
    var fieldH = math().GRID_WIDTH_YD;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > fieldW) x1 = fieldW;
    if (y1 > fieldH) y1 = fieldH;
    if (x1 - x0 < 1) { x0 = minX; x1 = maxX; }
    if (y1 - y0 < 1) { y0 = minY; y1 = maxY; }
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    function apply(ax, ay, bx, by) {
      var worldW = Math.max(bx - ax, 1);
      var worldH = Math.max(by - ay, 1);
      var margin = screenMode() === 'preview' ? 16 : 40;
      var px = Math.min((w - margin * 2) / worldW, (h - margin * 2) / worldH);
      if (!isFinite(px) || px <= 0) return false;
      cam.pxPerYard = px;
      var cx = (ax + bx) / 2;
      var cy = (ay + by) / 2;
      cam.originX = w / 2 - cx * px;
      cam.originY = h / 2 - (math().GRID_WIDTH_YD - cy) * px;
      return px;
    }
    if (!apply(x0, y0, x1, y1)) return fitField();
    // The cone pad sets the closest zoom. Later passes only enlarge the
    // frame, so the grid square (1 yard above 4 px/yard, otherwise 5) cannot
    // get finer and the dot placement stays put.
    var floorPx = cam.pxPerYard;
    function enlarge(nx0, ny0, nx1, ny1) {
      if (nx0 > x0) nx0 = x0;
      if (ny0 > y0) ny0 = y0;
      if (nx1 < x1) nx1 = x1;
      if (ny1 < y1) ny1 = y1;
      if (viewOnly()) {
        if (nx0 < 0) nx0 = 0;
        if (ny0 < 0) ny0 = 0;
        if (nx1 > math().GRID_LENGTH_YD) nx1 = math().GRID_LENGTH_YD;
        if (ny1 > math().GRID_WIDTH_YD) ny1 = math().GRID_WIDTH_YD;
      }
      var prev = cam.pxPerYard;
      var px = apply(nx0, ny0, nx1, ny1);
      if (!px) return false;
      // Zooming out across 4 px/yard would switch a 1-yard square to 5.
      if (floorPx >= 4 && px < 4) {
        apply(x0, y0, x1, y1);
        return false;
      }
      if (px > prev + 0.001) {
        apply(x0, y0, x1, y1);
        return false;
      }
      x0 = nx0;
      y0 = ny0;
      x1 = nx1;
      y1 = ny1;
      return true;
    }
    // Pull dots, full flags, cone bodies, and numbers into the frame. Only
    // grow, and only by the overflow, same as the cone-pad fit.
    function pullContent() {
      var plan = buildPlan(true);
      if (!plan) return false;
      var slop = 8 / cam.pxPerYard;
      var nx0 = x0;
      var ny0 = y0;
      var nx1 = x1;
      var ny1 = y1;
      var grew = false;
      function pull(sx, sy) {
        var yrd = screenToYard(sx, sy);
        if (yrd.x - slop < nx0) { nx0 = yrd.x - slop; grew = true; }
        if (yrd.x + slop > nx1) { nx1 = yrd.x + slop; grew = true; }
        if (yrd.y - slop < ny0) { ny0 = yrd.y - slop; grew = true; }
        if (yrd.y + slop > ny1) { ny1 = yrd.y + slop; grew = true; }
      }
      function pullRect(rect) {
        if (!rect) return;
        pull(rect.left, rect.top);
        pull(rect.right, rect.bottom);
        pull(rect.left, rect.bottom);
        pull(rect.right, rect.top);
      }
      function pullDot(p) {
        if (!p) return;
        pull(p.x - 8, p.y - 8);
        pull(p.x + 8, p.y + 8);
        pull(p.x - 8, p.y + 8);
        pull(p.x + 8, p.y - 8);
      }
      function pullFlag(flag) {
        if (!flag) return;
        // The pole base stays in frame. The cloth is only a grid square, so
        // it must not pull the field border into the middle of the map.
        pull(flag.x, flag.y);
      }
      draft.cones.forEach(function (cone) { pullRect(coneScreenRect(cone)); });
      pullDot(plan.start);
      pullDot(plan.finish);
      pullFlag(plan.startFlag);
      pullFlag(plan.finishFlag);
      if (!grew) return false;
      return enlarge(nx0, ny0, nx1, ny1);
    }
    pullContent();
    // If a cone, number, dot, or flag would touch the canvas edge or sit
    // under the reduced-motion stepper, the scale bar, or the size label, pad that side.
    // Padding zooms out. It never zooms in.
    var pass;
    for (pass = 0; pass < 6; pass++) {
      var blocks = contentScreenRects();
      var limit = overlayLimits(w, h, cam.pxPerYard);
      var nx0 = x0;
      var ny0 = y0;
      var nx1 = x1;
      var ny1 = y1;
      var grew = false;
      function pad(side, pixels) {
        if (pixels <= 0.5) return;
        var yards = (pixels + 4) / cam.pxPerYard * 2;
        if (side === 'west') nx0 -= yards;
        else if (side === 'east') nx1 += yards;
        else if (side === 'south') ny0 -= yards;
        else if (side === 'north') ny1 += yards;
        grew = true;
      }
      blocks.forEach(function (rect) {
        limit.blocks.forEach(function (block) {
          var overlaps = rect.right > block.x0 && rect.left < block.x1 &&
            rect.bottom > block.y0 && rect.top < block.y1;
          if (!overlaps) return;
          if (block.east) pad('east', rect.right - block.x0);
          if (block.west) pad('west', block.x1 - rect.left);
          if (block.north) pad('north', block.y1 - rect.top);
          if (block.south) pad('south', rect.bottom - block.y0);
        });
      });
      if (!grew || !enlarge(nx0, ny0, nx1, ny1)) break;
    }
  }
  function numberWidth(n) {
    var canvas = canvasEl();
    var ctx2 = canvas && canvas.getContext('2d');
    if (ctx2) {
      ctx2.font = '700 13px system-ui, sans-serif';
      var measured = ctx2.measureText(String(n)).width;
      if (measured > 0) return measured;
    }
    return Math.max(1, String(n).length) * 8;
  }
  function labelForCone(cone, anchor) {
    var pts = pathPoints();
    var screen = [];
    if (pts && pts.length > 1) {
      var i;
      for (i = 0; i < pts.length; i++) {
        var s = yardToScreen(pts[i].x, pts[i].y);
        screen.push({ n: pts[i].n, x: s.x, y: s.y });
      }
    }
    var dir = math().labelDirs(screen)[cone.n] || { x: 1, y: 0 };
    return math().coneLabelAt(anchor, dir, numberWidth(cone.n));
  }
  function coneScreenRect(cone) {
    var p = yardToScreen(cone.x, cone.y);
    var shape = math().coneShape();
    var label = labelForCone(cone, p);
    var textW = numberWidth(cone.n);
    var textH = 14;
    return {
      left: Math.min(p.x - shape.half, label.x - textW / 2),
      right: Math.max(p.x + shape.half, label.x + textW / 2),
      top: Math.min(p.y - shape.tip, label.y - textH / 2),
      bottom: Math.max(p.y + shape.base, label.y + textH / 2)
    };
  }
  function contentScreenRects() {
    var rects = [];
    draft.cones.forEach(function (cone) { rects.push(coneScreenRect(cone)); });
    var plan = buildPlan(true);
    if (!plan) return rects;
    function addDot(p) {
      if (!p) return;
      rects.push({ left: p.x - 8, right: p.x + 8, top: p.y - 8, bottom: p.y + 8 });
    }
    addDot(plan.start);
    addDot(plan.finish);
    function addFlag(flag) {
      if (!flag) return;
      var box = math().flagBox(flag);
      rects.push({ left: box.left, right: box.right, top: box.top, bottom: box.bottom });
    }
    addFlag(plan.startFlag);
    addFlag(plan.finishFlag);
    return rects;
  }
  // Screen limits. Corner controls push the safe box in on that corner's sides.
  function overlayLimits(w, h, px) {
    var edge = 8;
    var blocks = [];
    if (screenMode() !== 'preview') {
      blocks.push({ x0: w - 8 - 76 - 4, y0: 0, x1: w, y1: 8 + 44 + 4, east: true, north: true });
    }
    // Play/Stop now lives in the Fit bar. Only the reduced-motion lap stepper
    // still sits in the bottom-left of the grid.
    if (reducedMotion()) {
      blocks.push({ x0: 0, y0: h - 8 - 44 - 4, x1: 8 + 132 + 4, y1: h, west: true, south: true });
    }
    blocks.push({ x0: w - 100, y0: h - 28, x1: w, y1: h, east: true, south: true });
    var bar = scaleBarBox(w, px);
    if (bar) blocks.push({ x0: 0, y0: 0, x1: bar.right, y1: bar.bottom, west: true, north: true });
    return { left: edge, top: edge, right: w - edge, bottom: h - edge, blocks: blocks };
  }
  function secondCone() {
    if (!draft) return null;
    if (draft.segments.length) return coneByN(draft.segments[0].to);
    return draft.cones.length > 1 ? draft.cones[1] : null;
  }
  function startScreen() {
    if (startMark) return startMark;
    return placeFlag();
  }
  function sideFromPoint(sx, sy) {
    if (!draft || !draft.cones.length) return draft ? draft.start : 'left';
    var c1 = draft.cones[0];
    var c2 = secondCone();
    var base = yardToScreen(c1.x, c1.y);
    var dirx = 1;
    var diry = 0;
    if (c2) {
      var next = yardToScreen(c2.x, c2.y);
      dirx = next.x - base.x;
      diry = next.y - base.y;
    }
    var picked = math().sideOfRun(dirx, diry, sx - base.x, sy - base.y);
    if (!picked) return draft.start;
    return picked;
  }
  function hitCone(sx, sy) {
    var best = null;
    var bestD = 22;
    (draft.cones || []).forEach(function (cone) {
      var p = yardToScreen(cone.x, cone.y);
      var d = Math.max(Math.abs(p.x - sx), Math.abs(p.y - sy));
      if (d <= bestD) {
        best = cone;
        bestD = d;
      }
    });
    return best;
  }

  function drawGrid(ctx2, w, h) {
    ctx2.clearRect(0, 0, w, h);
    ctx2.fillStyle = '#f8fafc';
    ctx2.fillRect(0, 0, w, h);
    var origin = yardToScreen(0, math().GRID_WIDTH_YD);
    var far = yardToScreen(math().GRID_LENGTH_YD, 0);
    var left = Math.min(origin.x, far.x);
    var top = Math.min(origin.y, far.y);
    var gw = Math.abs(far.x - origin.x);
    var gh = Math.abs(far.y - origin.y);
    ctx2.save();
    ctx2.beginPath();
    ctx2.rect(left, top, gw, gh);
    ctx2.clip();
    var fine = cam.pxPerYard >= 4;
    var x;
    var y;
    function vline(at, style, width) {
      var p = yardToScreen(at, 0);
      var q = yardToScreen(at, math().GRID_WIDTH_YD);
      ctx2.beginPath();
      ctx2.strokeStyle = style;
      ctx2.lineWidth = width;
      ctx2.moveTo(p.x + 0.5, p.y);
      ctx2.lineTo(q.x + 0.5, q.y);
      ctx2.stroke();
    }
    function hline(at, style, width) {
      var p2 = yardToScreen(0, at);
      var q2 = yardToScreen(math().GRID_LENGTH_YD, at);
      ctx2.beginPath();
      ctx2.strokeStyle = style;
      ctx2.lineWidth = width;
      ctx2.moveTo(p2.x, p2.y + 0.5);
      ctx2.lineTo(q2.x, q2.y + 0.5);
      ctx2.stroke();
    }
    if (fine) {
      for (x = 0; x <= math().GRID_LENGTH_YD; x += 1) vline(x, '#e7eef5', 1);
      for (y = 0; y <= math().GRID_WIDTH_YD; y += 1) hline(y, '#e7eef5', 1);
    }
    for (x = 0; x <= math().GRID_LENGTH_YD; x += 5) vline(x, '#d5dee8', 1);
    for (y = 0; y <= math().GRID_WIDTH_YD; y += 5) hline(y, '#d5dee8', 1);
    ctx2.restore();
    ctx2.strokeStyle = '#334155';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(left + 0.5, top + 0.5, Math.max(0, gw - 1), Math.max(0, gh - 1));
  }
  function drawArrow(ctx2, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.hypot(dx, dy);
    if (len < 28) return;
    var ux = dx / len;
    var uy = dy / len;
    var x = a.x + dx * 0.78;
    var y = a.y + dy * 0.78;
    ctx2.beginPath();
    ctx2.fillStyle = PATH;
    ctx2.moveTo(x + ux * 7, y + uy * 7);
    ctx2.lineTo(x - ux * 5 + uy * 4.5, y - uy * 5 - ux * 4.5);
    ctx2.lineTo(x - ux * 5 - uy * 4.5, y - uy * 5 + ux * 4.5);
    ctx2.closePath();
    ctx2.fill();
  }
  function drawMapFlag(ctx2, flag, checker) {
    var sq = math().iconSize();
    var ax = isFinite(flag.ax) ? flag.ax : 0;
    var ay = isFinite(flag.ay) ? flag.ay : -1;
    var len = Math.hypot(ax, ay) || 1;
    ax /= len;
    ay /= len;
    var fly = flag.side < 0 || flag.pennant < 0 ? -1 : 1;
    var px = -ay * fly;
    var py = ax * fly;
    ctx2.save();
    ctx2.translate(flag.x, flag.y);
    ctx2.transform(ax, ay, px, py, 0, 0);
    ctx2.strokeStyle = '#111827';
    ctx2.lineWidth = sq * 0.06;
    ctx2.lineCap = 'butt';
    ctx2.beginPath();
    ctx2.moveTo(0, 0);
    ctx2.lineTo(sq * 1.25, 0);
    ctx2.stroke();
    var stem = sq * 0.25;
    if (!checker) {
      ctx2.fillStyle = '#15803d';
      ctx2.fillRect(stem, 0, sq, sq);
    } else {
      var cell = sq / 4;
      var r;
      var c;
      for (r = 0; r < 4; r++) {
        for (c = 0; c < 4; c++) {
          ctx2.fillStyle = (r + c) % 2 ? '#ffffff' : '#111827';
          ctx2.fillRect(stem + c * cell, r * cell, cell, cell);
        }
      }
    }
    ctx2.strokeRect(stem, 0, sq, sq);
    ctx2.restore();
  }
  // The 5-yard bar is always drawn at its true length. The label sits beside
  // it with a fixed gap, so a short bar never runs into the words or into Fit.
  function scaleBarBox(w, pxPerYard) {
    if (!(pxPerYard > 0) || !(w > 0)) return null;
    var length = pxPerYard * (draft && draft.unit === 'metric' ? (5 / 0.9144) : 5);
    if (!(length > 0)) return null;
    var label = draft && draft.unit === 'metric' ? '5 m' : '5 yd';
    var canvas = canvasEl();
    var ctx2 = canvas && canvas.getContext('2d');
    var labelW = 28;
    if (ctx2) {
      ctx2.save();
      ctx2.font = '600 12px system-ui, sans-serif';
      var measured = ctx2.measureText(label).width;
      ctx2.restore();
      if (measured > 0) labelW = measured;
    }
    var x = 10;
    var gap = 10;
    var labelX = x + length + gap;
    var fitLeft = w - 8 - 76 - 8;
    if (labelX + labelW > fitLeft) return null;
    return {
      length: length,
      label: label,
      x: x,
      labelX: labelX,
      labelW: labelW,
      right: Math.ceil(labelX + labelW + 6),
      bottom: 28
    };
  }
  function drawFieldChrome(ctx2, w, h) {
    var bar = scaleBarBox(w, cam.pxPerYard);
    ctx2.save();
    ctx2.fillStyle = '#1f2937';
    ctx2.strokeStyle = '#1f2937';
    ctx2.lineWidth = 1.5;
    ctx2.lineCap = 'butt';
    ctx2.font = '600 12px system-ui, sans-serif';
    if (bar) {
      var x1 = bar.x + bar.length;
      ctx2.beginPath();
      ctx2.moveTo(bar.x, 16);
      ctx2.lineTo(x1, 16);
      ctx2.moveTo(bar.x, 12);
      ctx2.lineTo(bar.x, 20);
      ctx2.moveTo(x1, 12);
      ctx2.lineTo(x1, 20);
      ctx2.stroke();
      ctx2.textAlign = 'left';
      ctx2.textBaseline = 'middle';
      ctx2.fillText(bar.label, bar.labelX, 16);
    }
    ctx2.textAlign = 'right';
    ctx2.textBaseline = 'bottom';
    ctx2.fillText(gridCaption(), w - 8, h - 6);
    ctx2.restore();
  }
  function drawCone(ctx2, cone, floatIt, bodyOnly) {
    var shape = math().coneShape();
    var p = yardToScreen(cone.x, cone.y);
    var y = floatIt ? p.y - 28 : p.y;
    if (floatIt) {
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx2.fillStyle = CONE;
      ctx2.fill();
    }
    ctx2.beginPath();
    ctx2.moveTo(p.x, y - shape.tip);
    ctx2.lineTo(p.x - shape.half, y + shape.base);
    ctx2.lineTo(p.x + shape.half, y + shape.base);
    ctx2.closePath();
    ctx2.fillStyle = CONE;
    ctx2.fill();
    if (bodyOnly) return;
    var label = labelForCone(cone, { x: p.x, y: y });
    ctx2.fillStyle = INK;
    ctx2.font = '700 13px system-ui, sans-serif';
    ctx2.textAlign = 'center';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(String(cone.n), label.x, label.y);
  }
  function draw() {
    var canvas = canvasEl();
    if (!canvas || !draft || !cam) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var ctx2 = canvas.getContext('2d');
    var bw = Math.round(w * dpr);
    var bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGrid(ctx2, w, h);
    startMark = null;
    lastRoute = [];
    runPlan = buildPlan(true);
    var plan = runPlan;
    drawFlagRadius(ctx2, plan);
    if (plan && plan.lane) {
      var i;
      for (i = 1; i < plan.lane.length; i++) lastRoute.push({ a: plan.lane[i - 1], b: plan.lane[i] });
    }
    var dot = plan ? dotPoint(plan) : null;
    function coneGroundY(cone) {
      var at = yardToScreen(cone.x, cone.y);
      return cone.n === dragging ? at.y - 28 : at.y;
    }
    function coneCovers(cone) {
      return !!(dot && math().coneCoversDot(coneGroundY(cone), dot.y));
    }
    (draft.cones || []).forEach(function (cone) {
      if (!coneCovers(cone)) drawCone(ctx2, cone, cone.n === dragging, true);
    });
    (draft.cones || []).forEach(function (cone) {
      drawConeNumber(ctx2, cone, cone.n === dragging);
    });
    if (plan && plan.startFlag) startMark = plan.startFlag;
    else if (draft.cones.length) startMark = placeFlag();
    if (plan && plan.arrow && !playing && holdDot !== 'finish') drawStartArrow(ctx2, plan.arrow.a, plan.arrow.b);
    if (startMark) drawMapFlag(ctx2, startMark, false);
    if (plan && plan.finishFlag) drawMapFlag(ctx2, plan.finishFlag, true);
    if (flagAdjust === 'start' && startMark) drawFlagSelect(ctx2, startMark);
    if (flagAdjust === 'finish' && plan && plan.finishFlag) drawFlagSelect(ctx2, plan.finishFlag);
    drawLadders(ctx2, plan);
    drawHurdles(ctx2, plan);
    if (dot) drawDot(ctx2, dot);
    (draft.cones || []).forEach(function (cone) {
      if (coneCovers(cone)) drawCone(ctx2, cone, cone.n === dragging, true);
    });
    drawFieldChrome(ctx2, w, h);
  }
  function drawConeNumber(ctx2, cone, floatIt) {
    var p = yardToScreen(cone.x, cone.y);
    var y = floatIt ? p.y - 28 : p.y;
    var label = labelForCone(cone, { x: p.x, y: y });
    ctx2.fillStyle = INK;
    ctx2.font = '700 13px system-ui, sans-serif';
    ctx2.textAlign = 'center';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(String(cone.n), label.x, label.y);
  }
  function buildPlan(useCam) {
    var pts = pathPoints();
    if (!pts || pts.length < 2 || !math()) return null;
    var screen = pts.map(function (p) {
      if (useCam && cam) {
        var s = yardToScreen(p.x, p.y);
        return { n: p.n, x: s.x, y: s.y };
      }
      return { n: p.n, x: p.x, y: -p.y };
    });
    var choices = [];
    draft.segments.forEach(function (seg, i) { choices[i + 1] = seg.turnChoice || 'auto'; });
    var plan = math().runnerPlan(screen, draft.start, choices, gridSquarePx());
    return applyDraftFlagOffsets(plan, useCam);
  }
  function gridSquarePx() {
    if (!cam || !(cam.pxPerYard > 0)) return 24;
    var yards = cam.pxPerYard >= 4 ? 1 : 5;
    if (draft && draft.unit === 'metric') yards = yards / math().METERS_PER_YARD;
    return yards * cam.pxPerYard;
  }
  // Manual offsets are stored in 1-yard or 1-meter squares so they survive zoom.
  function flagUnitPx(useCam) {
    var yards = math().flagUnitYards(draft && draft.unit);
    if (useCam && cam && cam.pxPerYard > 0) return yards * cam.pxPerYard;
    return yards;
  }
  function applyDraftFlagOffsets(plan, useCam) {
    if (!plan || !math().applyFlagOffsets) return plan;
    return math().applyFlagOffsets(plan, draft && draft.startFlag, draft && draft.finishFlag, flagUnitPx(useCam), true);
  }
  function placeFlag() {
    if (!draft || !draft.cones.length || !cam) return null;
    var base = yardToScreen(draft.cones[0].x, draft.cones[0].y);
    var c2 = secondCone();
    var next = c2 ? yardToScreen(c2.x, c2.y) : null;
    var flag = math().startFlagAt(base, next, draft.start, gridSquarePx());
    if (!flag) return null;
    var packed = math().cloneFlagOffset(draft.startFlag);
    if (!packed) return flag;
    var px = flagUnitPx(true);
    return {
      x: flag.x + packed.dx * px,
      y: flag.y - packed.dy * px,
      ax: flag.ax,
      ay: flag.ay,
      px: flag.px,
      py: flag.py,
      pennant: flag.pennant,
      side: flag.side,
      kind: flag.kind,
      square: flag.square
    };
  }
  // Default (un-offset) spot a flag is measured from. With cones but no lap yet
  // there is no plan, so the Start flag falls back to the spot placeFlag() draws.
  function flagAnchorFor(kind, plan) {
    if (plan) {
      var fromPlan = kind === 'finish' ? plan.finishFlagAnchor : plan.startFlagAnchor;
      if (fromPlan) return fromPlan;
    }
    if (kind !== 'start' || !draft || !draft.cones.length || !cam || !math()) return null;
    var base = yardToScreen(draft.cones[0].x, draft.cones[0].y);
    var c2 = secondCone();
    var next = c2 ? yardToScreen(c2.x, c2.y) : null;
    return math().startFlagAt(base, next, draft.start, gridSquarePx()) || null;
  }
  function drawFlagRadius(ctx2, plan) {
    if (!flagAdjust) return;
    var anchor = flagAnchorFor(flagAdjust, plan);
    if (!anchor) return;
    var radius = 2 * flagUnitPx(true);
    ctx2.save();
    ctx2.beginPath();
    ctx2.arc(anchor.x, anchor.y, radius, 0, Math.PI * 2);
    ctx2.fillStyle = 'rgba(37,99,235,0.09)';
    ctx2.fill();
    ctx2.setLineDash([4, 3]);
    ctx2.strokeStyle = '#2563eb';
    ctx2.lineWidth = 1.5;
    ctx2.stroke();
    ctx2.restore();
  }
  function drawFlagSelect(ctx2, flag) {
    if (!flag) return;
    var box = math().flagBox(flag);
    var cx = (box.left + box.right) / 2;
    var cy = (box.top + box.bottom) / 2;
    var radius = Math.max(box.right - box.left, box.bottom - box.top) / 2 + 4;
    ctx2.save();
    ctx2.beginPath();
    ctx2.arc(cx, cy, radius + 2, 0, Math.PI * 2);
    ctx2.strokeStyle = '#93c5fd';
    ctx2.lineWidth = 4;
    ctx2.stroke();
    ctx2.beginPath();
    ctx2.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx2.strokeStyle = '#2563eb';
    ctx2.lineWidth = 2;
    ctx2.stroke();
    ctx2.restore();
  }
  function drawStartArrow(ctx2, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.hypot(dx, dy) || 1;
    var ux = dx / len;
    var uy = dy / len;
    ctx2.save();
    ctx2.strokeStyle = 'rgba(37,99,235,.8)';
    ctx2.fillStyle = 'rgba(37,99,235,.8)';
    ctx2.lineWidth = 1.5;
    ctx2.lineCap = 'round';
    ctx2.beginPath();
    ctx2.moveTo(a.x, a.y);
    ctx2.lineTo(b.x - ux * 5, b.y - uy * 5);
    ctx2.stroke();
    ctx2.beginPath();
    ctx2.moveTo(b.x, b.y);
    ctx2.lineTo(b.x - ux * 6 + uy * 3.2, b.y - uy * 6 - ux * 3.2);
    ctx2.lineTo(b.x - ux * 6 - uy * 3.2, b.y - uy * 6 + ux * 3.2);
    ctx2.closePath();
    ctx2.fill();
    ctx2.restore();
  }
  function drawDot(ctx2, p) {
    if (!p) return;
    ctx2.save();
    ctx2.beginPath();
    ctx2.arc(p.x, p.y, math().DOT_R, 0, Math.PI * 2);
    ctx2.fillStyle = '#2563eb';
    ctx2.fill();
    ctx2.restore();
  }
  // The leg's cones in the same coordinates the runner plan was built in.
  function showHurdleNote() {
    var el = document.getElementById('drill-hurdle-note');
    if (!el) return;
    el.textContent = hurdleNote;
    el.hidden = !hurdleNote;
  }
  function clearHurdleNote() {
    if (!hurdleNote) return;
    hurdleNote = '';
    showHurdleNote();
  }
  // After a leg is shortened, drop the placed hurdles that no longer fit the
  // 5 m leg minimum, the 2 m cone buffers, or the 1 m gap, and say so in red.
  // The row's Event icon and Event text stay, so hurdles can be placed again.
  function pruneHurdlesThatNoLongerFit() {
    if (!draft || !math() || !math().fitEventSpots) return 0;
    var removed = 0;
    (draft.segments || []).forEach(function (seg) {
      if (!seg || seg.eventIcon !== 'hurdle' || !Array.isArray(seg.eventSpots) || !seg.eventSpots.length) return;
      var yards = math().yardsBetween(coneByN(seg.from), coneByN(seg.to));
      var result = math().fitEventSpots(seg.eventSpots, yards == null ? 0 : yards);
      if (!result || !result.removed) return;
      removed += result.removed;
      if (result.spots.length) seg.eventSpots = result.spots;
      else delete seg.eventSpots;
    });
    if (removed) {
      hurdleNote = removed === 1
        ? 'Removed 1 hurdle that no longer fits the spacing.'
        : 'Removed ' + removed + ' hurdles that no longer fit the spacing.';
      showHurdleNote();
    }
    return removed;
  }
  // Save rebuilds the cones from the typed distances, which can shorten a leg
  // without Fit. Drop saved hurdles that no longer fit those saved leg lengths,
  // keep the draft in step, and show the red note.
  function pruneSavedHurdles(laid) {
    if (!laid || !Array.isArray(laid.segments)) return;
    var removed = 0;
    laid.segments.forEach(function (seg, i) {
      if (!seg || seg.eventIcon !== 'hurdle' || !Array.isArray(seg.eventSpots) || !seg.eventSpots.length) return;
      var from = null;
      var to = null;
      (laid.cones || []).forEach(function (cone) {
        if (cone && cone.n === seg.from) from = cone;
        if (cone && cone.n === seg.to) to = cone;
      });
      var yards = math().yardsBetween(from, to);
      var result = math().fitEventSpots(seg.eventSpots, yards == null ? 0 : yards);
      if (!result || !result.removed) return;
      removed += result.removed;
      var draftSeg = draft && draft.segments ? draft.segments[i] : null;
      if (result.spots.length) {
        seg.eventSpots = result.spots;
        if (draftSeg) draftSeg.eventSpots = result.spots.slice();
      } else {
        delete seg.eventSpots;
        if (draftSeg) delete draftSeg.eventSpots;
      }
    });
    if (removed) {
      hurdleNote = removed === 1
        ? 'Removed 1 hurdle that no longer fits the spacing.'
        : 'Removed ' + removed + ' hurdles that no longer fit the spacing.';
      hurdleNoteFromSave = true;
      showHurdleNote();
    }
  }
  function legConeScreens() {
    var pts = pathPoints();
    if (!pts) return [];
    return pts.map(function (p) {
      if (cam) {
        var s = yardToScreen(p.x, p.y);
        return { n: p.n, x: s.x, y: s.y };
      }
      return { n: p.n, x: p.x, y: -p.y };
    });
  }
  function placedHurdles(plan) {
    var out = [];
    if (!plan || !plan.legs || !draft) return out;
    var cones = legConeScreens();
    (draft.segments || []).forEach(function (seg, i) {
      if (!seg || seg.eventIcon !== 'hurdle' || !Array.isArray(seg.eventSpots)) return;
      var leg = plan.legs[i];
      if (!leg || leg.length < 2) return;
      // Draw each hurdle at its exact saved spot: t is the fraction of the
      // straight cone-to-cone span, placed level with that spot on the runner line.
      seg.eventSpots.forEach(function (raw, spotIndex) {
        var t = math().normalizeEventSpots([raw])[0];
        if (t == null) return;
        var at = cones[i] && cones[i + 1]
          ? math().pointOnConeSpan(leg, cones[i], cones[i + 1], t)
          : math().pointOnLeg(leg, t);
        if (!at) return;
        out.push({
          lap: i,
          spot: spotIndex,
          t: t,
          x: at.x,
          y: at.y,
          heading: math().snapHurdleHeading(at.heading)
        });
      });
    });
    return out;
  }
  var uprightSpan = 0;
  function hurdleUprightSpan() {
    if (uprightSpan > 0) return uprightSpan;
    var view = math().hurdleView(0);
    var minY = Infinity;
    var maxY = -Infinity;
    view.forEach(function (part) {
      minY = Math.min(minY, part[0].sy, part[1].sy);
      maxY = Math.max(maxY, part[0].sy, part[1].sy);
    });
    uprightSpan = maxY - minY > 0 ? maxY - minY : (math().HURDLE_H || 12.04);
    return uprightSpan;
  }
  function drawHurdleAt(ctx2, x, y, heading) {
    var view = math().hurdleView(heading);
    // One scale for all 16 headings, set by the 0° upright view's overall height,
    // so the hurdle stands as tall as a cone (Desi's approved v2 mockup) and the
    // side views (90°/270°) stay in proportion instead of being stretched.
    var scale = math().iconSize() / hurdleUprightSpan();
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.scale(scale, scale);
    ctx2.strokeStyle = INK;
    ctx2.lineCap = 'round';
    ctx2.lineJoin = 'round';
    view.forEach(function (part) {
      ctx2.lineWidth = part[2] * 1.15;
      ctx2.beginPath();
      ctx2.moveTo(part[0].sx, part[0].sy);
      ctx2.lineTo(part[1].sx, part[1].sy);
      ctx2.stroke();
    });
    ctx2.restore();
  }
  function drawHurdles(ctx2, plan) {
    placedHurdles(plan).forEach(function (item) {
      drawHurdleAt(ctx2, item.x, item.y, item.heading);
    });
  }
  function isLadderIcon(icon) {
    return icon === 'agility_ladder' || icon === 'agility_ladder_elevated';
  }
  function placedLadders(plan) {
    var out = [];
    if (!plan || !plan.legs || !draft) return out;
    var cones = legConeScreens();
    (draft.segments || []).forEach(function (seg, i) {
      if (!seg || !isLadderIcon(seg.eventIcon)) return;
      var leg = plan.legs[i];
      if (!leg || leg.length < 2) return;
      // Center the ladder halfway along the same runner-line path used for hurdles.
      var at = cones[i] && cones[i + 1]
        ? math().pointOnConeSpan(leg, cones[i], cones[i + 1], 0.5)
        : math().pointOnLeg(leg, 0.5);
      if (!at) return;
      out.push({
        lap: i,
        x: at.x,
        y: at.y,
        heading: math().snapLadderHeading(at.heading),
        elevated: seg.eventIcon === 'agility_ladder_elevated'
      });
    });
    return out;
  }
  function drawLadderAt(ctx2, x, y, heading, elevated) {
    var view = math().ladderView(heading);
    // views.py units are the approved 32×32 icon. Scale 2× with cone/hurdle
    // size so the ladder matches the approved v2 mockup (~56×14 px at 0°).
    var scale = math().iconSize() / 6;
    ctx2.save();
    ctx2.translate(x, y);
    ctx2.scale(scale, scale);
    if (elevated) {
      ctx2.fillStyle = view.fill || '#cbd5e1';
      ctx2.beginPath();
      ctx2.moveTo(view.c0.x, view.c0.y);
      ctx2.lineTo(view.c1.x, view.c1.y);
      ctx2.lineTo(view.c2.x, view.c2.y);
      ctx2.lineTo(view.c3.x, view.c3.y);
      ctx2.closePath();
      ctx2.fill();
    }
    ctx2.strokeStyle = INK;
    ctx2.lineCap = 'round';
    ctx2.lineJoin = 'round';
    ctx2.lineWidth = view.railWidth;
    ctx2.beginPath();
    ctx2.moveTo(view.c0.x, view.c0.y);
    ctx2.lineTo(view.c1.x, view.c1.y);
    ctx2.moveTo(view.c3.x, view.c3.y);
    ctx2.lineTo(view.c2.x, view.c2.y);
    ctx2.stroke();
    ctx2.lineWidth = view.rungWidth;
    view.rungs.forEach(function (rung) {
      ctx2.beginPath();
      ctx2.moveTo(rung[0].x, rung[0].y);
      ctx2.lineTo(rung[1].x, rung[1].y);
      ctx2.stroke();
    });
    ctx2.restore();
  }
  function drawLadders(ctx2, plan) {
    placedLadders(plan).forEach(function (item) {
      drawLadderAt(ctx2, item.x, item.y, item.heading, item.elevated);
    });
  }
  function hitHurdle(x, y) {
    var plan = runPlan || buildPlan(true);
    var list = placedHurdles(plan);
    var best = null;
    var reach = Math.max(14, math().iconSize());
    list.forEach(function (item) {
      var d = Math.hypot(item.x - x, item.y - y);
      if (d <= reach && (!best || d < best.d)) best = { item: item, d: d };
    });
    return best ? best.item : null;
  }
  function nearPathPx() {
    return Math.max(22, math().iconSize() * 1.6);
  }
  function setPlaceLap(next) {
    placeLap = next;
  }
  function refreshEventIconBoxes() {
    if (!draft) return;
    Array.prototype.forEach.call(document.querySelectorAll('[data-event-icon]'), function (btn) {
      var index = Number(btn.getAttribute('data-event-icon'));
      var seg = draft.segments[index];
      if (!seg) return;
      var on = placeLap === index && seg.eventIcon === 'hurdle';
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.innerHTML = eventBoxInner(seg, on);
    });
  }
  function stopPlacement() {
    if (placeLap < 0) return false;
    placeLap = -1;
    refreshEventIconBoxes();
    return true;
  }
  // Real cone-to-cone field distance in yards, from the two cones' field
  // positions. Independent of zoom, grid square size, and Yard or Meter mode.
  function legYardsForHurdles(lap) {
    var seg = draft && draft.segments[lap];
    if (!seg) return 0;
    var yards = math().yardsBetween(coneByN(seg.from), coneByN(seg.to));
    return yards == null ? 0 : yards;
  }
  function addEventSpot(lap, x, y) {
    var seg = draft && draft.segments[lap];
    var plan = runPlan || buildPlan(true);
    if (!seg || seg.eventIcon !== 'hurdle' || !plan || !plan.legs || !plan.legs[lap]) return false;
    var cones = legConeScreens();
    var hit = cones[lap] && cones[lap + 1]
      ? math().coneSpanFromPoint(plan.legs[lap], cones[lap], cones[lap + 1], x, y)
      : math().projectOnLeg(plan.legs[lap], x, y);
    if (!hit || hit.dist > nearPathPx()) return false;
    // A tap on a later stretch that loops back (around-turn arc) is off-limits.
    if (hit.offStretch) return true;
    var spots = math().normalizeEventSpots(seg.eventSpots);
    if (spots.length >= 20) return true;
    var next = math().placeEventSpot(spots, hit.t, legYardsForHurdles(lap));
    // A spacing rejection is still a tap on the runner line, so placement stays on.
    if (!next) return true;
    seg.eventSpots = next;
    return true;
  }
  function moveEventSpot(lap, spotIndex, x, y) {
    var seg = draft && draft.segments[lap];
    var plan = runPlan || buildPlan(true);
    if (!seg || !Array.isArray(seg.eventSpots) || !plan || !plan.legs || !plan.legs[lap]) return;
    var cones = legConeScreens();
    var hit = cones[lap] && cones[lap + 1]
      ? math().coneSpanFromPoint(plan.legs[lap], cones[lap], cones[lap + 1], x, y)
      : math().projectOnLeg(plan.legs[lap], x, y);
    if (!hit) return;
    // Dragging over a later stretch that loops back does not move the hurdle.
    if (hit.offStretch) return;
    seg.eventSpots = math().dragEventSpot(seg.eventSpots, spotIndex, hit.t, legYardsForHurdles(lap));
  }
  function plusIcon() {
    return '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M12 5.5v13M5.5 12h13" fill="none" stroke="#9ca3af" stroke-width="1.6" stroke-linecap="round"/></svg>';
  }
  function tweakedHurdleIcon(size, color) {
    var stroke = color || '#111827';
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false">' +
      '<line x1="3" y1="7.2" x2="21" y2="5" stroke="' + stroke + '" stroke-width="2.2" stroke-linecap="round"/>' +
      '<line x1="5" y1="6.96" x2="5" y2="19" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="1.5" y1="19" x2="5" y2="19" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="19.4" y1="5.2" x2="19.4" y2="16.6" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="16.3" y1="16.6" x2="19.4" y2="16.6" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>';
  }
  function ladderIcon(size, elevated) {
    var fill = elevated
      ? '<polygon points="3.00,18.50 24.00,18.50 29.00,13.50 8.00,13.50" fill="#cbd5e1"/>'
      : '';
    return '<svg viewBox="0 0 32 32" width="' + size + '" height="' + size + '" aria-hidden="true" focusable="false">' +
      fill +
      '<line x1="3.00" y1="18.50" x2="24.00" y2="18.50" stroke="#111827" stroke-width="2.0" stroke-linecap="round"/>' +
      '<line x1="8.00" y1="13.50" x2="29.00" y2="13.50" stroke="#111827" stroke-width="2.0" stroke-linecap="round"/>' +
      '<line x1="3.00" y1="18.50" x2="8.00" y2="13.50" stroke="#111827" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="10.00" y1="18.50" x2="15.00" y2="13.50" stroke="#111827" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="17.00" y1="18.50" x2="22.00" y2="13.50" stroke="#111827" stroke-width="1.8" stroke-linecap="round"/>' +
      '<line x1="24.00" y1="18.50" x2="29.00" y2="13.50" stroke="#111827" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>';
  }
  function eventBoxInner(seg, on) {
    if (seg.eventIcon === 'hurdle') return tweakedHurdleIcon(24, on ? '#1e3a8a' : '#111827');
    if (seg.eventIcon === 'agility_ladder') return ladderIcon(37, false);
    if (seg.eventIcon === 'agility_ladder_elevated') return ladderIcon(37, true);
    return plusIcon();
  }
  function eventIconHtml(seg, index) {
    var on = placeLap === index && seg.eventIcon === 'hurdle';
    return '<button type="button" class="drill-event-icon' + (on ? ' is-on' : '') + '" data-event-icon="' + index + '" aria-label="Event icon from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + eventBoxInner(seg, on) + '</button>';
  }
  function eventSheetHtml() {
    return '<div class="drill-sheet" id="drill-sheet" role="dialog" aria-label="Event icon">' +
      '<div class="drill-sheet-card drill-event-sheet">' +
      '<p class="drill-event-sheet-title">Event icon</p>' +
      '<div class="drill-event-tiles">' +
      '<button type="button" class="drill-event-tile" data-event-pick="clear">' +
      '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="10" fill="none" stroke="#374151" stroke-width="3.4"/><line x1="8.93" y1="8.93" x2="23.07" y2="23.07" stroke="#374151" stroke-width="3.4" stroke-linecap="round"/></svg>' +
      '<span>Clear</span></button>' +
      '<button type="button" class="drill-event-tile" data-event-pick="hurdle">' +
      tweakedHurdleIcon(30, '#111827') +
      '<span>Hurdle</span></button>' +
      '<button type="button" class="drill-event-tile" data-event-pick="agility_ladder">' +
      ladderIcon(48, false) +
      '<span>Agility ladder</span></button>' +
      '<button type="button" class="drill-event-tile" data-event-pick="agility_ladder_elevated">' +
      ladderIcon(48, true) +
      '<span>Agility ladder (elevated)</span></button>' +
      '</div>' +
      '<button type="button" class="pri" id="drill-event-done">Done</button></div></div>';
  }
  function applyEventPick(lap, pick) {
    var seg = draft && draft.segments[lap];
    if (!seg) return;
    syncFromDom();
    flagAdjust = '';
    if (pick === 'hurdle') {
      if (seg.eventIcon !== 'hurdle') delete seg.eventSpots;
      seg.eventIcon = 'hurdle';
      if (!Array.isArray(seg.eventSpots)) delete seg.eventSpots;
      else seg.eventSpots = math().normalizeEventSpots(seg.eventSpots);
      if (!seg.eventSpots || !seg.eventSpots.length) delete seg.eventSpots;
      seg.event = 'Hurdle';
      placeLap = lap;
    } else if (pick === 'agility_ladder' || pick === 'agility_ladder_elevated') {
      seg.eventIcon = pick;
      delete seg.eventSpots;
      seg.event = pick === 'agility_ladder' ? 'Agility ladder' : 'Agility ladder (elevated)';
      placeLap = -1;
    } else {
      delete seg.eventIcon;
      delete seg.eventSpots;
      seg.event = '';
      placeLap = -1;
    }
    eventSheetLap = -1;
  }
  function packParsedSeg(seg) {
    var row = {
      from: seg.from,
      to: seg.to,
      distance: distanceForCheck(seg),
      distanceUnit: draft.unit === 'metric' ? 'm' : (seg.distanceUnit === 'ft' ? 'ft' : 'yd'),
      event: trim(seg.event),
      move: seg.move === 'shuffle' || seg.move === 'backpedal' ? seg.move : 'sprint',
      turn: seg.turnChoice === 'left' || seg.turnChoice === 'right' || seg.turnChoice === 'back' ? seg.turnChoice : 'auto'
    };
    if (row.distance == null) row.distance = 0;
    math().copyEventFields(seg, row);
    return row;
  }
  function dotPoint(plan) {
    if (holdDot === 'finish' && plan.finish) return plan.finish;
    if (holdDot === 'start' && plan.start) return plan.start;
    var legs = plan.legs || [];
    if (!legs.length) return plan.start;
    var index = playing ? dotLap : (reducedMotion() ? Math.max(stepLap, -1) : -1);
    if (index < 0) return plan.start;
    var leg = legs[Math.min(index, legs.length - 1)] || [];
    if (!playing || dotU >= 1) return leg[leg.length - 1] || plan.finish;
    var u = dotU;
    var eased = -(Math.cos(Math.PI * Math.max(0, Math.min(1, u))) - 1) / 2;
    var travel = 0;
    var i;
    for (i = 1; i < leg.length; i++) travel += Math.hypot(leg[i].x - leg[i - 1].x, leg[i].y - leg[i - 1].y);
    var need = travel * eased;
    for (i = 1; i < leg.length; i++) {
      var step = Math.hypot(leg[i].x - leg[i - 1].x, leg[i].y - leg[i - 1].y);
      if (need <= step || i === leg.length - 1) {
        var t = step ? Math.max(0, Math.min(1, need / step)) : 0;
        return { x: leg[i - 1].x + (leg[i].x - leg[i - 1].x) * t, y: leg[i - 1].y + (leg[i].y - leg[i - 1].y) * t };
      }
      need -= step;
    }
    return plan.finish;
  }
  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function lapMs(seg) {
    var n = parseDistance(seg.distanceText);
    var yards = n == null ? 10 : (seg.distanceUnit === 'ft' ? n / 3 : (draft.unit === 'metric' ? n / 0.9144 : n));
    var speed = seg.move === 'shuffle' ? 9 : (seg.move === 'backpedal' ? 8 : 12);
    var ms = (yards / speed) * 1000;
    if (ms < 500) ms = 500;
    if (ms > 1600) ms = 1600;
    return ms;
  }
  function stopPlay() {
    playing = false;
    if (playWait) clearTimeout(playWait);
    playWait = 0;
    if (playRaf) cancelAnimationFrame(playRaf);
    playRaf = 0;
    dotLap = -1;
    dotU = 0;
  }
  function startPlay(manual) {
    if (!draft || !draft.segments.length || (reducedMotion() && !manual)) return;
    holdDot = '';
    stopPlay();
    playing = true;
    var laps = draft.segments.map(lapMs);
    var t0 = Date.now();
    function frame() {
      if (!playing || !draft) return;
      var elapsed = Date.now() - t0;
      var acc = 0;
      var i;
      var done = true;
      for (i = 0; i < laps.length; i++) {
        if (elapsed < acc + laps[i]) {
          dotLap = i;
          dotU = (elapsed - acc) / laps[i];
          done = false;
          break;
        }
        acc += laps[i];
        if (i < laps.length - 1 && elapsed < acc + 160) {
          dotLap = i;
          dotU = 1;
          done = false;
          break;
        }
        if (i < laps.length - 1) acc += 160;
      }
      if (done) {
        playing = false;
        dotLap = -1;
        draw();
        syncReplay();
        return;
      }
      draw();
      syncReplay();
      playRaf = requestAnimationFrame(frame);
    }
    playRaf = requestAnimationFrame(frame);
    syncReplay();
  }
  function schedulePlay(delay) {
    clearTimeout(playWait);
    if (reducedMotion() || !draft || draft.segments.length < 1) return;
    playWait = setTimeout(startPlay, delay == null ? 700 : delay);
  }
  function syncReplay() {
    var btn = document.getElementById('drill-replay');
    var step = document.getElementById('drill-stepper');
    if (btn) {
      btn.hidden = false;
      btn.setAttribute('aria-label', playing ? 'Stop' : 'Replay');
      btn.innerHTML = playing ? stopIcon() : playIcon();
    }
    if (step) step.hidden = !reducedMotion() || !draft || !draft.segments.length;
    var count = document.getElementById('drill-step-count');
    if (count && draft) {
      clampStepLap();
      var shown = stepLap < 0 ? 0 : stepLap + 1;
      count.textContent = shown + '/' + draft.segments.length;
    }
  }
  function paintAngles() {
    var shown = buildPlan(!!cam);
    var turns = shown && shown.turns ? shown.turns : [];
    var nodes = document.querySelectorAll('#drill-setup button.drill-turn');
    Array.prototype.forEach.call(nodes, function (el) {
      var index = Number(el.getAttribute('data-turn'));
      if (!isFinite(index)) return;
      var label = turnLabel(turns[index + 1]);
      el.innerHTML = turnIcon(label.kind, label.degrees) + '<span>' + label.text + '</span>';
      el.setAttribute('aria-label', 'Turn ' + label.text);
    });
  }

  function toolIcon(kind) {
    if (kind === 'cone') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 4.5 19.5 19H4.5z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7 20.5V4.2M7 4.8h8.2L12.8 8.4 15.2 12H7"/></svg>';
  }
  function squareFlagIcon(checker) {
    if (!checker) {
      return '<svg viewBox="0 0 15 15" width="15" height="15" aria-hidden="true"><rect x="0.5" y="0.5" width="14" height="14" fill="#15803d" stroke="#111827" stroke-width="1"/></svg>';
    }
    var h = '<svg viewBox="0 0 15 15" width="15" height="15" aria-hidden="true">';
    var r;
    var c;
    for (r = 0; r < 4; r++) {
      for (c = 0; c < 4; c++) {
        h += '<rect x="' + (0.5 + c * 3.5) + '" y="' + (0.5 + r * 3.5) + '" width="3.5" height="3.5" fill="' + ((r + c) % 2 ? '#ffffff' : '#111827') + '"/>';
      }
    }
    h += '<rect x="0.5" y="0.5" width="14" height="14" fill="none" stroke="#111827" stroke-width="1"/></svg>';
    return h;
  }
  function flipIcon() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="22" height="22" aria-hidden="true">' +
      '<path d="M 134.44 44.88 A 65 65 0 0 0 36.93 115.72" fill="none" stroke="#111827" stroke-width="11" stroke-linecap="round"/>' +
      '<path d="M 65.56 155.12 A 65 65 0 0 0 163.07 84.28" fill="none" stroke="#111827" stroke-width="11" stroke-linecap="round"/>' +
      '<path d="M 8.70 99.20 L 37.93 125.39 L 58.81 92.16" fill="none" stroke="#111827" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M 191.27 97.61 L 161.15 72.46 L 141.44 106.40" fill="none" stroke="#111827" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
  }
  function fitIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 4.5H5.2V8.2M15 4.5h3.8V8.2M18.8 15.8V19.5H15M9 19.5H5.2v-3.7"/></svg>';
  }
  function unitSwitch() {
    return '<span class="drill-meters">' + (draft.unit === 'metric' ? 'Meters' : 'Yards') + '</span>';
  }
  function destPicker(i, seg) {
    var nums = math().coneNumbers(draft.cones).filter(function (n) { return n !== seg.from; });
    var h = '<button type="button" class="drill-dest" data-dest-open="' + i + '" aria-haspopup="listbox" aria-expanded="' + (destOpen === i ? 'true' : 'false') + '" aria-label="Destination cone for ' + wordLabel('title').toLowerCase() + ' from cone ' + esc(seg.from) + '">' +
      '<span>' + esc(seg.to) + '</span><span class="drill-dest-chev" aria-hidden="true"><svg viewBox="0 0 12 8" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M1.4 1.7 6 6.3 10.6 1.7"/></svg></span></button>';
    if (destOpen === i) {
      h += '<div class="drill-dest-list" role="listbox" aria-label="Existing cones">';
      nums.forEach(function (n) {
        h += '<button type="button" role="option" data-dest-pick="' + i + '" data-to="' + n + '"' + (n === seg.to ? ' aria-selected="true"' : ' aria-selected="false"') + '>' + n + '</button>';
      });
      h += '</div>';
    }
    return h;
  }
  function rotateIcon(direction) {
    var svg = '<svg viewBox="0 0 24 24" aria-hidden="true"' + (direction === 'left' ? ' style="transform:scaleX(-1)"' : '') + '><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M5.2 16.2A7.6 7.6 0 1 1 19.6 13.2"/><path fill="currentColor" d="M15.9 12.6 19.6 18.4 23.3 12.6z"/></svg>';
    return svg;
  }
  function playIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l11-6.5z"/></svg>';
  }
  function stopIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/></svg>';
  }
  function moveIcon(kind) {
    if (kind === 'shuffle') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4"/></svg>';
    if (kind === 'backpedal') return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 5v14M8 15l4 4 4-4"/></svg>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 19V5M8 9l4-4 4 4"/></svg>';
  }
  function turnIcon(kind, degrees) {
    if ((kind === 'left' || kind === 'right') && degrees >= 179.5) {
      // 180° around the cone: a U-turn arrow that loops to the chosen side.
      var u = '<svg viewBox="0 0 24 24" aria-hidden="true"' + (kind === 'right' ? ' style="transform:scaleX(-1)"' : '') + '><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M16 20V10a4.5 4.5 0 0 0-9 0v6"/><path fill="currentColor" d="M7 20.5 3.8 15.5h6.4z"/></svg>';
      return u;
    }
    if (kind === 'back') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9 16V7M9 7 6.5 9.5M9 7l2.5 2.5M15 8v9M15 17l-2.5-2.5M15 17l2.5-2.5"/></svg>';
    }
    if (degrees === 0 || (typeof degrees === 'number' && Math.abs(degrees) < 0.0005)) {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 19V5M8 9l4-4 4 4"/></svg>';
    }
    var deg = Math.max(1, Math.min(179, degrees || 90));
    var sign = kind === 'right' ? 1 : -1;
    var rad = deg * Math.PI / 180;
    var x2 = 12 + Math.sin(rad) * sign * 8;
    var y2 = 12 - Math.cos(rad) * 8;
    var ux = Math.sin(rad) * sign;
    var uy = -Math.cos(rad);
    var ax = x2 - ux * 4.2;
    var ay = y2 - uy * 4.2;
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 20 V12 L' + x2.toFixed(1) + ' ' + y2.toFixed(1) + '"/><path fill="currentColor" d="M' + x2.toFixed(1) + ' ' + y2.toFixed(1) + ' L' + (ax + uy * 2.4).toFixed(1) + ' ' + (ay - ux * 2.4).toFixed(1) + ' L' + (ax - uy * 2.4).toFixed(1) + ' ' + (ay + ux * 2.4).toFixed(1) + ' Z"/></svg>';
  }
  function finishChip() {
    return '<span class="drill-finish" aria-label="Finish"><svg viewBox="0 0 24 24" aria-hidden="true"><path stroke="#111827" stroke-width="1.6" d="M7 20V4"/><path fill="#111827" d="M7 4h8v2H9v2h6v2H7z"/><path fill="#fff" d="M9 4h2v2H9zM13 6h2v2h-2z"/></svg><span>Finish</span></span>';
  }
  function turnLabel(turn) {
    if (!turn) return { kind: 'left', degrees: 0, text: '0°' };
    return { kind: turn.kind, degrees: turn.degrees, text: degreeLabel(turn.degrees) };
  }
  function sheetHtml(index, shown) {
    var seg = draft.segments[index];
    if (!seg) return '';
    var turn = shown && shown.turns ? shown.turns[index + 1] : null;
    var natural = turn ? turn.natural : 'left';
    var degrees = turn ? turn.degrees : 0;
    var move = seg.move === 'shuffle' || seg.move === 'backpedal' ? seg.move : 'sprint';
    var chosen = seg.turnChoice && seg.turnChoice !== 'auto' ? seg.turnChoice : natural;
    function choice(kind, label) {
      var on = chosen === kind;
      return '<button type="button" data-set-turn="' + kind + '"' + (on ? ' class="on"' : '') + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + label + '</button>';
    }
    function moveBtn(kind, label) {
      return '<button type="button" data-set-move="' + kind + '"' + (move === kind ? ' class="on"' : '') + '>' + label + '</button>';
    }
    return '<div class="drill-sheet" id="drill-sheet" role="dialog" aria-label="' + wordLabel('title') + ' ' + esc(seg.from) + ' to ' + esc(seg.to) + '">' +
      '<div class="drill-sheet-card">' +
      '<div class="drill-sheet-grp"><p class="drill-sheet-label">Move</p>' +
      '<div class="seg sq drill-sheet-seg">' + moveBtn('sprint', 'Sprint') + moveBtn('shuffle', 'Shuffle') + moveBtn('backpedal', 'Backpedal') + '</div></div>' +
      '<div class="drill-sheet-grp"><p class="drill-sheet-label">Turn at cone ' + esc(seg.to) + '</p>' +
      '<div class="seg sq drill-sheet-seg">' + choice('left', 'Around left') + choice('right', 'Around right') + choice('back', 'Pass and back') + '</div></div>' +
      '<div class="drill-sheet-grp"><p class="drill-sheet-label" id="drill-deg-label">Degrees</p>' +
      '<div class="drill-deg-row">' +
      '<button type="button" class="drill-deg-step" id="drill-deg-minus" aria-label="Decrease degrees by 7.5">−</button>' +
      '<input class="drill-deg-in" id="drill-deg-input" inputmode="decimal" autocomplete="off" aria-labelledby="drill-deg-label" value="' + esc(degreeLabel(degrees)) + '">' +
      '<button type="button" class="drill-deg-step" id="drill-deg-plus" aria-label="Increase degrees by 7.5">+</button>' +
      '</div>' +
      '<p class="drill-deg-help">0°–180° · −/+ steps 7.5°</p>' +
      '<p class="drill-sheet-note" id="drill-sheet-note"' + (sheetNote ? '' : ' hidden') + '>' + esc(sheetNote) + '</p></div>' +
      '<button type="button" class="pri" id="drill-turn-done">Done</button></div></div>';
  }

  // ----- Header rename (the drill name lives in the black top bar) -----
  function headerName() {
    if (ctx && ctx.titleName) return String(ctx.titleName);
    var name = draft ? trim(draft.name) : '';
    if (name) return name;
    return editingId ? 'Drill' : 'New drill';
  }
  function screenMode() {
    return (ctx && ctx.mode) || 'setup';
  }
  function viewOnly() {
    var mode = screenMode();
    return mode === 'view' || mode === 'preview';
  }
  function paintTitle() {
    if (!ctx || !ctx.titleEl || !draft || renaming) return;
    var el = ctx.titleEl;
    if (viewOnly()) {
      el.textContent = headerName();
      return;
    }
    el.innerHTML = '<button type="button" id="drill-name-btn" class="bar-name drill-bar-name" aria-label="Rename drill">' +
      '<span class="drill-bar-name-text">' + esc(headerName()) + '</span>' +
      '<span class="name-pen" aria-hidden="true">✎</span></button>';
    var btn = document.getElementById('drill-name-btn');
    if (btn) btn.onclick = function () { startRename(); };
  }
  function startRename() {
    if (!ctx || !ctx.titleEl || !draft || busy || renaming) return;
    renaming = true;
    renameBase = draft.name || '';
    ctx.titleEl.innerHTML = '<input id="drill-name-input" class="bar-name-input" aria-label="Drill name" maxlength="80" autocomplete="off" value="' + esc(draft.name || '') + '">';
    var input = document.getElementById('drill-name-input');
    if (!input) { renaming = false; return; }
    var done = false;
    var renameDraft = draft;
    var renameLife = life;
    function finish(saveIt) {
      if (done) return;
      done = true;
      // Leaving setup while the header rename is focused blurs the input after
      // stop() cleared the draft, or after the next drill already opened.
      if (!draft || draft !== renameDraft || life !== renameLife || !input.isConnected) {
        if (life === renameLife) renaming = false;
        return;
      }
      if (saveIt) draft.name = String(input.value == null ? '' : input.value).slice(0, 80);
      else draft.name = renameBase;
      renaming = false;
      paintTitle();
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', function () { finish(true); });
    input.focus();
    try { input.select(); } catch (err) {}
  }

  // ----- Degrees edits rotate the outgoing leg and later cones -----
  function pathNums() {
    if (!draft || !draft.segments.length) return [];
    var nums = [draft.segments[0].from];
    draft.segments.forEach(function (seg) { nums.push(seg.to); });
    return nums;
  }
  function signedTurnAt(index) {
    // Signed turn at the cone where segment index ends. Positive is left.
    var nums = pathNums();
    var a = coneByN(nums[index]);
    var b = coneByN(nums[index + 1]);
    var c = coneByN(nums[index + 2]);
    if (!a || !b || !c) return null;
    var ix = b.x - a.x, iy = b.y - a.y, ox = c.x - b.x, oy = c.y - b.y;
    if ((ix === 0 && iy === 0) || (ox === 0 && oy === 0)) return null;
    return Math.atan2(ix * oy - iy * ox, ix * ox + iy * oy) * 180 / Math.PI;
  }
  function sheetDegrees(index) {
    var shown = buildPlan(!!cam);
    var turn = shown && shown.turns ? shown.turns[index + 1] : null;
    return turn && turn.degrees != null ? turn.degrees : 0;
  }
  function rotationSide(index) {
    var seg = draft.segments[index];
    if (seg && (seg.turnChoice === 'left' || seg.turnChoice === 'right')) return seg.turnChoice;
    var shown = buildPlan(!!cam);
    var turn = shown && shown.turns ? shown.turns[index + 1] : null;
    if (turn && turn.kind === 'left') return 'left';
    if (turn && turn.kind === 'right') return 'right';
    var sides = currentTurns();
    var side = sides[index + 1] && sides[index + 1].side;
    if (side === 'left' || side === 'right') return side;
    return 'left';
  }
  function round6(v) { return Math.round(v * 1000000) / 1000000; }
  // Returns '' on success, otherwise a short notice. Cones are left alone on failure.
  function setTurnDegrees(index, target) {
    var nums = pathNums();
    if (index < 0 || index + 2 >= nums.length) return 'That turn cannot be changed.';
    var signed = signedTurnAt(index);
    if (signed == null) return 'That turn cannot be changed.';
    var pivot = coneByN(nums[index + 1]);
    var mag = Math.abs(signed);
    var segSide = draft.segments[index];
    var side;
    if (mag > 0.0005 && mag < 179.9995) side = signed > 0 ? 'left' : 'right';
    else if (segSide && (segSide.lastTurnSide === 'left' || segSide.lastTurnSide === 'right') &&
        !(segSide.turnChoice === 'left' || segSide.turnChoice === 'right')) side = segSide.lastTurnSide;
    else side = rotationSide(index);
    // Remember the last left/right side so leaving 180° (or 0°) reopens on it.
    if (segSide && (side === 'left' || side === 'right') && (mag > 0.0005 && mag < 179.9995)) segSide.lastTurnSide = side;
    var currentSigned = signed;
    if (mag > 179.9995) currentSigned = side === 'right' ? -180 : 180;
    if (mag < 0.0005) currentSigned = 0;
    var desired = side === 'right' ? -target : target;
    var delta = (desired - currentSigned) * Math.PI / 180;
    if (Math.abs(delta) < 1e-12) return '';
    var prefix = {};
    var k;
    for (k = 0; k <= index + 1; k++) prefix[nums[k]] = true;
    var moving = {};
    for (k = index + 2; k < nums.length; k++) moving[nums[k]] = true;
    var n;
    for (n in moving) {
      if (prefix[n] && Number(n) !== pivot.n) return 'That angle would move a cone the drill already passed.';
    }
    var cos = Math.cos(delta), sin = Math.sin(delta);
    var next = draft.cones.map(function (cone) {
      if (!moving[cone.n] || cone.n === pivot.n) return { n: cone.n, x: cone.x, y: cone.y };
      var dx = cone.x - pivot.x, dy = cone.y - pivot.y;
      return { n: cone.n, x: pivot.x + dx * cos - dy * sin, y: pivot.y + dx * sin + dy * cos };
    });
    var box = math().bounds();
    var eps = 0.000001;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    next.forEach(function (c) {
      minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
      minY = Math.min(minY, c.y); maxY = Math.max(maxY, c.y);
    });
    var out = minX < box.minX - eps || maxX > box.maxX + eps || minY < box.minY - eps || maxY > box.maxY + eps;
    if (out) {
      if (maxX - minX > box.maxX - box.minX + eps || maxY - minY > box.maxY - box.minY + eps) {
        return 'That angle does not fit on the field.';
      }
      var sx = 0, sy = 0;
      if (minX < box.minX) sx = box.minX - minX;
      else if (maxX > box.maxX) sx = box.maxX - maxX;
      if (minY < box.minY) sy = box.minY - minY;
      else if (maxY > box.maxY) sy = box.maxY - maxY;
      next.forEach(function (c) { c.x += sx; c.y += sy; });
    }
    next.forEach(function (c) {
      var cone = coneByN(c.n);
      cone.x = round6(c.x);
      cone.y = round6(c.y);
    });
    var seg = draft.segments[index];
    if (seg && (side === 'left' || side === 'right')) seg.lastTurnSide = side;
    if (seg && seg.turnChoice && seg.turnChoice !== 'auto') {
      var after = buildPlan(!!cam);
      var t = after && after.turns ? after.turns[index + 1] : null;
      // Around left / Around right stay valid when the turn is 180°.
      var keepAround = t && t.natural === 'back' && (seg.turnChoice === 'left' || seg.turnChoice === 'right');
      if (!keepAround && (!t || t.natural !== seg.turnChoice)) seg.turnChoice = 'auto';
    }
    return '';
  }
  function parseDegrees(text) {
    var raw = trim(String(text == null ? '' : text).replace(/°/g, '').replace(',', '.'));
    if (!/^(\d+\.?\d*|\.\d+)$/.test(raw)) return null;
    var n = Number(raw);
    if (!isFinite(n)) return null;
    return n;
  }
  function showSheetNote(message) {
    sheetNote = message || '';
    var note = document.getElementById('drill-sheet-note');
    if (note) {
      note.textContent = sheetNote;
      note.hidden = !sheetNote;
    }
  }
  function refreshSheetDegrees() {
    var input = document.getElementById('drill-deg-input');
    if (input && sheetLap >= 0) input.value = degreeLabel(sheetDegrees(sheetLap));
  }
  function applyDegrees(target) {
    if (sheetLap < 0 || !draft) return;
    if (target == null) {
      showSheetNote('Enter degrees from 0 to 180.');
      refreshSheetDegrees();
      return;
    }
    target = Math.max(0, Math.min(180, target));
    target = Math.round(target * 1000) / 1000;
    syncFromDom();
    var problem = setTurnDegrees(sheetLap, target);
    if (problem) {
      showSheetNote(problem);
      refreshSheetDegrees();
      return;
    }
    showSheetNote('');
    pruneHurdlesThatNoLongerFit();
    // Keep every cone in view after the outgoing leg swings.
    if (draft.cones.length) fitCones();
    draw();
    paintAngles();
    refreshSheetDegrees();
    var shown = buildPlan(!!cam);
    var turn = shown && shown.turns ? shown.turns[sheetLap + 1] : null;
    var seg = draft.segments[sheetLap];
    var natural = turn ? turn.natural : 'left';
    var chosen = seg && seg.turnChoice && seg.turnChoice !== 'auto' ? seg.turnChoice : natural;
    Array.prototype.forEach.call(document.querySelectorAll('#drill-sheet [data-set-turn]'), function (btn) {
      var on = btn.getAttribute('data-set-turn') === chosen;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function commitTypedDegrees() {
    var input = document.getElementById('drill-deg-input');
    if (!input || sheetLap < 0) return;
    var value = parseDegrees(input.value);
    if (value == null) {
      if (trim(String(input.value).replace(/°/g, '')) === '') {
        refreshSheetDegrees();
        return;
      }
      showSheetNote('Enter degrees from 0 to 180.');
      refreshSheetDegrees();
      return;
    }
    applyDegrees(value);
  }
  function stepDegrees(dir) {
    if (sheetLap < 0) return;
    var current = sheetDegrees(sheetLap);
    var next = dir < 0 ? current - 7.5 : current + 7.5;
    next = Math.round(next * 1000) / 1000;
    if (next < 0) next = 0;
    if (next > 180) next = 180;
    if (Math.abs(next - current) < 0.0005) return;
    applyDegrees(next);
  }


  // Tapping a turn option only changes the runner's route around the cone.
  // It never moves cones or changes the cone angle.
  function applyTurnChoice(index, pick) {
    var seg = draft.segments[index];
    if (!seg) return;
    seg.turnChoice = pick;
    if (pick === 'left' || pick === 'right') seg.lastTurnSide = pick;
    sheetNote = '';
    paint();
    schedulePlay(700);
  }
  var degCommittedOnEnter = false;
  // Tapping a distance box selects its number so typing replaces it.
  // The mouseup that ends that same tap would otherwise drop the caret
  // into the number and clear the selection, so skip that one mouseup.
  var distSelectOnMouseUp = null;
  var distPointerFocus = null;
  function onDistPointerDown(e) {
    var t = e.target;
    // Only the tap that first focuses the box should keep the whole number selected.
    distPointerFocus = (t && t.dataset && t.dataset.dist != null && document.activeElement !== t) ? t : null;
  }
  function onDistMouseUp(e) {
    var armed = distSelectOnMouseUp;
    distSelectOnMouseUp = null;
    var t = e.target;
    if (!armed || t !== armed) return;
    e.preventDefault();
    try { t.select(); } catch (err) {}
  }
  function onFocusIn(e) {
    var t = e.target;
    if (t && t.dataset && t.dataset.dist != null) {
      try { t.select(); } catch (err) {}
      distSelectOnMouseUp = distPointerFocus === t ? t : null;
      distPointerFocus = null;
      return;
    }
    if (!t || t.id !== 'drill-deg-input') return;
    degCommittedOnEnter = false;
    t.value = String(t.value || '').replace(/°/g, '');
    try { t.select(); } catch (err) {}
  }
  function onFocusOut(e) {
    var t = e.target;
    if (!t || t.id !== 'drill-deg-input' || busy) return;
    if (degCommittedOnEnter) {
      degCommittedOnEnter = false;
      return;
    }
    commitTypedDegrees();
  }
  function onKeyDown(e) {
    var t = e.target;
    if (!t || t.id !== 'drill-deg-input') return;
    if (e.key === 'Enter') {
      e.preventDefault();
      commitTypedDegrees();
      degCommittedOnEnter = true;
      t.blur();
      degCommittedOnEnter = false;
    }
  }

  function fillSegDistance(seg) {
    if (!seg) return;
    var a = coneByN(seg.from);
    var b = coneByN(seg.to);
    if (!a || !b) return;
    var unit = draft.unit === 'metric' ? 'm' : (seg.distanceUnit === 'ft' ? 'ft' : 'yd');
    var n = math().distance(a, b, unit);
    if (n == null) return;
    // Auto-filled cone distances show at most 1 decimal, with no trailing .0.
    // The real measured length is kept so Fit and Save do not use the rounding.
    seg.distanceText = formatAutoDistance(n);
    seg.distanceUnit = unit;
    rememberAutoDistance(seg, n, seg.distanceText);
    seg.bad = false;
  }
  // After a cone is placed or dragged, write the measured length into every
  // distance box for a leg that touches that cone. The boxes stay editable.
  function fillConeDistances(coneN) {
    if (!draft || !coneN) return;
    (draft.segments || []).forEach(function (seg) {
      if (!seg) return;
      if (seg.from !== coneN && seg.to !== coneN) return;
      fillSegDistance(seg);
    });
  }
  function paintDistanceBoxes() {
    if (!draft) return;
    (draft.segments || []).forEach(function (seg, i) {
      var el = document.getElementById('drill-dist-' + i);
      if (!el || !seg) return;
      el.value = seg.distanceText || '';
      if (seg.distanceText) el.classList.remove('is-empty');
    });
  }
  function applyConeDistanceFill(coneN) {
    fillConeDistances(coneN);
    paintDistanceBoxes();
  }
  function coneSpotKey(cones, n) {
    var i;
    for (i = 0; i < (cones || []).length; i++) {
      if (cones[i] && cones[i].n === n) return String(cones[i].x) + ',' + String(cones[i].y);
    }
    return '';
  }
  function snapshotRoute() {
    var cones = draft.cones || [];
    return (draft.segments || []).map(function (seg, i) {
      seg._routeFrom = i;
      return {
        from: coneSpotKey(cones, seg.from),
        to: coneSpotKey(cones, seg.to),
        distanceText: seg.distanceText,
        distanceUnit: seg.distanceUnit,
        autoExact: seg.autoExact,
        autoShown: seg.autoShown,
        turnChoice: seg.turnChoice || 'auto',
        lastTurnSide: seg.lastTurnSide || null,
        bad: !!seg.bad
      };
    });
  }
  function clampStepLap() {
    var last = draft && draft.segments ? draft.segments.length - 1 : -1;
    if (stepLap > last) stepLap = last;
    if (stepLap < -1) stepLap = -1;
  }
  // Keep a typed distance and turn choice when that lap still runs between the same
  // physical cones. Cone numbers can change after Delete renumbers the cones, so
  // compare cone positions, and follow each lap by the tag saved before the edit.
  function keepRouteEdits(before) {
    var cones = draft.cones || [];
    var segs = draft.segments || [];
    segs.forEach(function (seg, i) {
      var src = seg._routeFrom;
      delete seg._routeFrom;
      var prev = (typeof src === 'number' && before[src]) ? before[src] : null;
      var from = coneSpotKey(cones, seg.from);
      var to = coneSpotKey(cones, seg.to);
      var ownSame = !!(prev && from && to && prev.from === from && prev.to === to);
      if (ownSame) {
        seg.distanceText = prev.distanceText;
        seg.distanceUnit = prev.distanceUnit;
        seg.bad = prev.bad;
        if (prev.autoExact > 0 && prev.autoShown != null) rememberAutoDistance(seg, prev.autoExact, prev.autoShown);
        else clearAutoDistance(seg);
      } else {
        fillSegDistance(seg);
      }
      var next = segs[i + 1];
      var nextTo = next ? coneSpotKey(cones, next.to) : '';
      var oldNext = prev ? before[src + 1] : null;
      var nextSame;
      if (!prev) nextSame = false;
      else if (!oldNext && !next) nextSame = true;
      else if (!oldNext || !next) nextSame = false;
      else nextSame = oldNext.to === nextTo;
      if (!ownSame || !nextSame) {
        seg.turnChoice = 'auto';
        seg.lastTurnSide = null;
      } else {
        seg.turnChoice = prev.turnChoice || 'auto';
        seg.lastTurnSide = prev.lastTurnSide || null;
      }
    });
  }
  // A Start flag moved before the first lap is measured from the no-lap preview
  // spot. When the first lap appears, keep the flag on the spot the coach chose
  // by re-measuring that spot from the new lap's Start flag anchor.
  function chosenNoLapStartFlag() {
    if (!draft || draft.segments.length || !math().cloneFlagOffset(draft.startFlag) || !cam) return null;
    var flag = placeFlag();
    return flag ? { x: flag.x, y: flag.y } : null;
  }
  function keepChosenStartFlag(chosen) {
    if (!chosen || !draft || !draft.segments.length) return;
    var anchor = flagAnchorFor('start', buildPlan(true));
    if (!anchor) return;
    draft.startFlag = math().cloneFlagOffset(math().flagOffsetFromPoint(anchor, chosen, flagUnitPx(true), true));
  }
  function applyRoute(nextSegs, nextCones, before) {
    if (!before) before = snapshotRoute();
    var chosenStart = chosenNoLapStartFlag();
    if (nextCones) draft.cones = nextCones;
    draft.segments = nextSegs || [];
    keepChosenStartFlag(chosenStart);
    keepRouteEdits(before);
    clampStepLap();
    destOpen = -1;
    sheetLap = -1;
    eventSheetLap = -1;
    placeLap = -1;
    draft.error = '';
  }

  function html() {
    var h = '';
    if (viewOnly()) {
      if (screenMode() !== 'preview') {
        h += '<div class="drill-fit-row">';
        h += '<div class="drill-fit-bar" id="drill-fit-bar" role="group" aria-label="Replay, Fit, rotate and flip">';
        h += '<button type="button" id="drill-replay" aria-label="Replay">' + playIcon() + '</button>';
        h += '<button type="button" id="drill-fit-apply">' + fitIcon() + 'Fit</button>';
        h += '<button type="button" id="drill-rotate-left" aria-label="Rotate left 90 degrees">' + rotateIcon('left') + '</button>';
        h += '<button type="button" id="drill-rotate-right" aria-label="Rotate right 90 degrees">' + rotateIcon('right') + '</button>';
        h += '<button type="button" id="drill-flip" aria-label="Flip start side">' + flipIcon() + '</button>';
        h += '</div></div>';
      }
      h += '<div class="drill-canvas-wrap">';
      h += '<canvas id="drill-canvas" aria-label="Drill grid"></canvas>';
      h += '<div id="drill-stepper" class="drill-stepper"' + (reducedMotion() ? '' : ' hidden') + '>';
      h += '<button type="button" id="drill-step-prev" aria-label="Previous ' + wordLabel() + '">‹</button>';
      h += '<span id="drill-step-count">0/0</span>';
      h += '<button type="button" id="drill-step-next" aria-label="Next ' + wordLabel() + '">›</button></div></div>';
      return h;
    }
    h += '<div class="drill-top-row">';
    h += '<div class="drill-top-col">';
    h += '<label id="drill-units-label">Units</label>';
    h += '<div class="seg sq drill-top-seg" role="group" aria-labelledby="drill-units-label">';
    h += '<button type="button" data-unit="imperial"' + (draft.unit === 'imperial' ? ' class="on"' : '') + '>Yard</button>';
    h += '<button type="button" data-unit="metric"' + (draft.unit === 'metric' ? ' class="on"' : '') + '>Meter</button></div></div>';
    h += '<div class="drill-top-col">';
    h += '<label id="drill-word-label">Lap / Leg</label>';
    h += '<div class="seg sq drill-top-seg" role="group" aria-labelledby="drill-word-label">';
    h += '<button type="button" data-word="lap"' + (paceWord(draft.word) === 'lap' ? ' class="on"' : '') + '>Lap</button>';
    h += '<button type="button" data-word="leg"' + (paceWord(draft.word) === 'leg' ? ' class="on"' : '') + '>Leg</button></div></div>';
    h += '</div>';
    h += '<div class="drill-fit-row">';
    h += '<div class="drill-fit-bar" id="drill-fit-bar" role="group" aria-label="Replay, Fit, rotate and flip">';
    h += '<button type="button" id="drill-replay" aria-label="Replay">' + playIcon() + '</button>';
    h += '<button type="button" id="drill-fit-apply">' + fitIcon() + 'Fit</button>';
    h += '<button type="button" id="drill-rotate-left" aria-label="Rotate left 90 degrees">' + rotateIcon('left') + '</button>';
    h += '<button type="button" id="drill-rotate-right" aria-label="Rotate right 90 degrees">' + rotateIcon('right') + '</button>';
    h += '<button type="button" id="drill-flip" aria-label="Flip start side">' + flipIcon() + '</button>';
    h += '</div></div>';
    h += '<div class="drill-canvas-wrap">';
    h += '<canvas id="drill-canvas" aria-label="Drill grid"></canvas>';
    h += '<div id="drill-stepper" class="drill-stepper"' + (reducedMotion() ? '' : ' hidden') + '>';
    h += '<button type="button" id="drill-step-prev" aria-label="Previous ' + wordLabel() + '">‹</button>';
    h += '<span id="drill-step-count">0/0</span>';
    h += '<button type="button" id="drill-step-next" aria-label="Next ' + wordLabel() + '">›</button></div></div>';
    h += '<div class="seg sq drill-tools" role="group" aria-label="Tools">';
    h += '<button type="button" id="drill-tool-cone"' + (coneMode ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + toolIcon('cone') + '<span>Cone</span></button>';
    h += '<button type="button" id="drill-flag-start"' + (flagAdjust === 'start' ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + squareFlagIcon(false) + '<span>Start flag</span></button>';
    h += '<button type="button" id="drill-flag-finish"' + (flagAdjust === 'finish' ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + squareFlagIcon(true) + '<span>Finish flag</span></button>';
    h += '</div>';
    if (flagAdjust === 'start' || flagAdjust === 'finish') {
      h += '<div class="drill-flag-hint" id="drill-flag-hint">';
      h += '<span>' + (flagAdjust === 'finish' ? 'Drag Finish flag within the 2-square circle.' : 'Drag Start flag within the 2-square circle.') + '</span>';
      h += '<button type="button" id="drill-flag-reset">Reset</button></div>';
    }
    h += '<p class="errs" id="drill-hurdle-note" role="status"' + (hurdleNote ? '' : ' hidden') + '>' + esc(hurdleNote) + '</p>';
    var shown = buildPlan(!!cam);
    if (draft.segments.length) {
      h += '<div class="drill-laps">';
      h += '<div class="drill-lap-head"><span>' + wordLabel('header') + '</span><span></span><span></span><span>Distance</span><span></span><span>Turn</span></div>';
      draft.segments.forEach(function (seg, i) {
        var distCls = 'deci drill-dist is-metric' + (seg.bad ? ' is-empty' : '');
        var last = i === draft.segments.length - 1;
        var turn = shown && shown.turns ? shown.turns[i + 1] : null;
        var label = turnLabel(turn);
        var move = seg.move === 'shuffle' || seg.move === 'backpedal' ? seg.move : 'sprint';
        h += '<div class="drill-lap-group">';
        h += '<div class="drill-lap">';
        h += '<span class="drill-leg"><span class="drill-lap-name"><span>' + esc(seg.from) + '</span><span class="drill-lap-arrow" aria-hidden="true"><svg viewBox="0 0 12 10" focusable="false"><path fill="currentColor" d="M0.4 4.1h6.1V1.15L11.7 5 6.5 8.85V5.9H0.4z"/></svg><span class="drill-lap-arrow-txt"> →</span></span></span>' + destPicker(i, seg) + '</span>';
        h += '<button type="button" class="drill-move" data-move="' + i + '" aria-label="' + (move === 'shuffle' ? 'Shuffle' : (move === 'backpedal' ? 'Backpedal' : 'Sprint')) + '">' + moveIcon(move) + '</button>';
        h += '<span class="drill-lap-dist"><input class="' + distCls + '" id="drill-dist-' + i + '" data-dist="' + i + '" inputmode="decimal" maxlength="8" autocomplete="off" aria-label="Distance from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.distanceText) + '">';
        h += unitSwitch() + '</span>';
        if (last) h += finishChip();
        else h += '<button type="button" class="drill-turn" id="drill-angle-' + i + '" data-turn="' + i + '" aria-label="Turn ' + esc(label.text) + '">' + turnIcon(label.kind, label.degrees) + '<span>' + esc(label.text) + '</span></button>';
        h += '</div>';
        h += '<div class="drill-event-row">';
        h += eventIconHtml(seg, i);
        h += '<input class="drill-event" id="drill-event-' + i + '" data-event="' + i + '" maxlength="80" autocomplete="off" placeholder="Event (optional)" aria-label="Event from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.event) + '">';
        h += '<button type="button" class="drill-del" data-del-lap="' + i + '">Delete</button>';
        h += '</div></div>';
      });
      h += '<button type="button" id="drill-add-lap">' + wordLabel('add') + '</button>';
      h += '</div>';
    }
    if (sheetLap >= 0) h += sheetHtml(sheetLap, shown);
    else if (eventSheetLap >= 0) h += eventSheetHtml();
    h += '<p class="errs" id="drill-error"' + (draft.error ? '' : ' hidden') + '>' + esc(draft.error || '') + '</p>';
    h += '<div class="drill-savebar">';
    if (editingId) h += '<button type="button" id="drill-save-new">Save as new</button>';
    h += '<button type="button" class="pri" id="drill-save">Save</button></div>';
    if (busy) h += '<div class="drill-wait" id="drill-wait">' + spin('Saving') + '</div>';
    return h;
  }
  function syncFromDom() {
    if (!draft) return;
    var name = document.getElementById('drill-name-input');
    if (name) draft.name = name.value;
    var i;
    for (i = 0; i < draft.segments.length; i++) {
      var dist = document.getElementById('drill-dist-' + i);
      var ev = document.getElementById('drill-event-' + i);
      if (dist) draft.segments[i].distanceText = dist.value;
      if (ev) draft.segments[i].event = ev.value;
    }
  }
  function paint() {
    var rootEl = document.getElementById('drill-setup');
    if (!rootEl || !draft) return;
    rootEl.classList.toggle('is-busy', !!busy);
    rootEl.setAttribute('aria-busy', busy ? 'true' : 'false');
    rootEl.innerHTML = html();
    layoutTries = 0;
    requestAnimationFrame(layoutCam);
  }
  function layoutCam() {
    if (!draft) return;
    var canvas = canvasEl();
    if (!canvas || !canvas.clientWidth) {
      if (layoutTries++ < 8) requestAnimationFrame(layoutCam);
      return;
    }
    layoutTries = 0;
    if (observer) observer.disconnect();
    observer = new root.ResizeObserver(function () {
      if (screenMode() === 'preview' && draft && draft.cones.length) fitCones();
      draw();
    });
    observer.observe(canvas);
    if (!cam) {
      cam = { pxPerYard: 1, originX: 0, originY: 0 };
      if (preferCones && draft.cones.length) fitCones();
      else fitField();
    }
    if (!canvas.__bound) {
      canvas.__bound = true;
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerCancel);
      canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    }
    draw();
    syncReplay();
  }
  function localPoint(e) {
    var rect = canvasEl().getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, cx: e.clientX, cy: e.clientY };
  }
  function onPointerDown(e) {
    if (busy || !cam || !draft) return;
    if (e.cancelable) e.preventDefault();
    // A new primary contact means the previous pinch has ended, even if a
    // touchend never arrived.
    if (e.isPrimary && !pointers[e.pointerId] && Object.keys(pointers).length) {
      pointers = {};
      pinched = false;
      pinch = null;
      active = null;
      dragging = 0;
    }
    try { canvasEl().setPointerCapture(e.pointerId); } catch (err) {}
    var p = localPoint(e);
    pointers[e.pointerId] = p;
    if (Object.keys(pointers).length >= 2) {
      // A second finger ends a cone drag, so fill distances and check hurdles.
      if (!pinched && active && active.kind === 'cone' && active.moved) {
        applyConeDistanceFill(active.coneN);
        pruneHurdlesThatNoLongerFit();
      }
      pinched = true;
      active = null;
      dragging = 0;
      pinch = null;
      applyPinch();
      return;
    }
    var mark = startScreen();
    var finishMark = runPlan && runPlan.finishFlag;
    var kind = 'empty';
    var coneN = 0;
    var hit = hitCone(p.x, p.y);
    var flags = [];
    if (mark) flags.push({ flag: mark, kind: 'start' });
    if (finishMark) flags.push({ flag: finishMark, kind: 'finish' });
    var flagPick = null;
    var flagObj = null;
    var flagD = 99;
    flags.forEach(function (item) {
      if (!math().flagContains(item.flag, p.x, p.y)) return;
      var d = math().flagDistance(item.flag, p.x, p.y);
      if (!flagPick || d < flagD) {
        flagPick = item.kind;
        flagObj = item.flag;
        flagD = d;
      }
    });
    var coneD = 99;
    if (hit) {
      var cp = yardToScreen(hit.x, hit.y);
      coneD = Math.hypot(cp.x - p.x, cp.y - p.y);
    }
    if (hit && flagD > coneD) {
      kind = 'cone';
      coneN = hit.n;
    } else if (flagPick) {
      kind = flagPick;
    } else if (hit) {
      kind = 'cone';
      coneN = hit.n;
    }
    if (viewOnly()) {
      // Look-only View and Ready preview: a drag pans and never moves the drill.
      active = {
        id: e.pointerId, x: p.x, y: p.y, kind: 'pan', moved: false, coneN: 0,
        originX: cam.originX, originY: cam.originY
      };
      return;
    }
    if (flagAdjust === 'start' || flagAdjust === 'finish') {
      // Flag adjust: one thumb moves the selected flag instead of panning.
      active = { id: e.pointerId, x: p.x, y: p.y, kind: 'flag-adjust', moved: false, coneN: 0 };
      return;
    }
    var hurdle = hitHurdle(p.x, p.y);
    // In Cone mode, if the finger is on a cone or the start/finish flag and
    // also on a nearby hurdle, the closer one wins. A tie goes to the cone
    // or flag, so a hurdle cannot steal that drag. A finger on the hurdle
    // itself still moves the hurdle, even inside a flag's larger tap area.
    // With Cone mode off, cones and flags are not dragged, so the hurdle wins.
    var coneOrFlag = kind === 'cone' || kind === 'start' || kind === 'finish';
    var hurdleWins = !!hurdle;
    if (hurdle && coneMode && coneOrFlag) {
      var hurdleD = Math.hypot(hurdle.x - p.x, hurdle.y - p.y);
      var otherD = kind === 'cone' ? coneD : flagD;
      // flagDistance is 0 anywhere inside the drawn flag, so compare against
      // the center of that drawn box. A finger on the hurdle can then win.
      if (kind !== 'cone' && flagObj) {
        var flagBox = math().flagBox(flagObj);
        var flagCx = (flagBox.left + flagBox.right) / 2;
        var flagCy = (flagBox.top + flagBox.bottom) / 2;
        otherD = Math.hypot(flagCx - p.x, flagCy - p.y);
      }
      hurdleWins = hurdleD < otherD;
    }
    if (hurdleWins) {
      active = {
        id: e.pointerId, x: p.x, y: p.y, kind: 'hurdle', moved: false, coneN: 0,
        lap: hurdle.lap, spot: hurdle.spot
      };
      hurdleDrag = { lap: hurdle.lap, spot: hurdle.spot };
      return;
    }
    if (!coneMode) {
      // Cone off: one finger pans the view, even if it starts on a cone or flag.
      active = {
        id: e.pointerId, x: p.x, y: p.y, kind: 'pan', moved: false, coneN: 0,
        originX: cam.originX, originY: cam.originY
      };
      return;
    }
    active = { id: e.pointerId, x: p.x, y: p.y, kind: kind, moved: false, coneN: coneN };
  }
  function moveSelectedFlag(sx, sy) {
    if (!draft || (flagAdjust !== 'start' && flagAdjust !== 'finish')) return;
    var plan = runPlan || buildPlan(true);
    var anchor = flagAnchorFor(flagAdjust, plan);
    if (!anchor) return;
    var next = math().flagOffsetFromPoint(anchor, { x: sx, y: sy }, flagUnitPx(true), true);
    var packed = math().cloneFlagOffset(next);
    if (flagAdjust === 'finish') draft.finishFlag = packed;
    else draft.startFlag = packed;
    draw();
  }
  function applyPinch() {
    var ids = Object.keys(pointers);
    if (ids.length < 2 || !cam) return;
    var a = pointers[ids[0]];
    var b = pointers[ids[1]];
    var dist = Math.max(1, Math.hypot(b.cx - a.cx, b.cy - a.cy));
    var rect = canvasEl().getBoundingClientRect();
    var sx = (a.cx + b.cx) / 2 - rect.left;
    var sy = (a.cy + b.cy) / 2 - rect.top;
    if (!pinch) {
      pinch = { dist: dist, px: cam.pxPerYard, yard: screenToYard(sx, sy) };
      return;
    }
    var next = Math.max(fieldPx() * 0.8, Math.min(48, pinch.px * (dist / pinch.dist)));
    cam.pxPerYard = next;
    cam.originX = sx - pinch.yard.x * next;
    cam.originY = sy - (math().GRID_WIDTH_YD - pinch.yard.y) * next;
    draw();
  }
  function moveCone(n, sx, sy) {
    var cone = coneByN(n);
    if (!cone) return;
    var yard = screenToYard(sx, sy);
    var spot = math().snapConeSpot(draft.cones, draft.segments, yard, n);
    if (!spot || !finite(spot.x) || !finite(spot.y)) spot = clampToField(yard.x, yard.y);
    cone.x = spot.x;
    cone.y = spot.y;
    dragging = n;
    rememberTurnSides();
    draw();
    paintAngles();
  }
  // After cones move by hand, remember each turn's clear left/right side.
  // A turn dragged into 0° or 180° keeps the side the drag came from.
  function rememberTurnSides() {
    if (!draft) return;
    var nums = pathNums();
    var i;
    for (i = 0; i + 2 < nums.length; i++) {
      var signed = signedTurnAt(i);
      if (signed == null) continue;
      var mag = Math.abs(signed);
      var seg = draft.segments[i];
      if (!seg) continue;
      if (mag > 0.0005 && mag < 179.9995) {
        var side = signed > 0 ? 'left' : 'right';
        seg.lastTurnSide = side;
        // A dragged side replaces an explicit Around left / Around right,
        // so a later Degrees edit follows the drag instead of the old pick.
        if (seg.turnChoice === 'left' || seg.turnChoice === 'right') seg.turnChoice = side;
      } else if ((seg.lastTurnSide === 'left' || seg.lastTurnSide === 'right') &&
          (seg.turnChoice === 'left' || seg.turnChoice === 'right')) {
        // Dragged into 0° or 180°: keep the side the drag came from.
        seg.turnChoice = seg.lastTurnSide;
      }
    }
  }
  function onPointerMove(e) {
    if (!pointers[e.pointerId] || busy) return;
    if (e.cancelable) e.preventDefault();
    pointers[e.pointerId] = localPoint(e);
    if (Object.keys(pointers).length >= 2) {
      // A second finger ends a cone drag, so fill distances and check hurdles.
      if (!pinched && active && active.kind === 'cone' && active.moved) {
        applyConeDistanceFill(active.coneN);
        pruneHurdlesThatNoLongerFit();
      }
      pinched = true;
      active = null;
      dragging = 0;
      applyPinch();
      return;
    }
    if (!active || String(active.id) !== String(e.pointerId)) return;
    var p = pointers[e.pointerId];
    if (Math.hypot(p.x - active.x, p.y - active.y) >= 8) active.moved = true;
    if (!active.moved) return;
    if (viewOnly() && active.kind !== 'pan') return;
    if (active.kind === 'pan') {
      cam.originX = active.originX + (p.x - active.x);
      cam.originY = active.originY + (p.y - active.y);
      draw();
    } else if (active.kind === 'flag-adjust') {
      moveSelectedFlag(p.x, p.y);
    } else if (active.kind === 'hurdle') {
      moveEventSpot(active.lap, active.spot, p.x, p.y);
      draw();
    } else if (active.kind === 'cone') moveCone(active.coneN, p.x, p.y);
    else if (active.kind === 'start' || active.kind === 'finish') {
      draft.start = sideFromPoint(p.x, p.y);
      draw();
      paintAngles();
    }
  }
  function placeCone(yard) {
    if (draft.cones.length >= 40) {
      draft.error = 'Too many cones.';
      paint();
      return;
    }
    if (draft.segments.length >= 80) {
      draft.error = 'Too many segments.';
      paint();
      return;
    }
    var spot = math().snapConeSpot(draft.cones, draft.segments, yard);
    if (!spot || !finite(spot.x) || !finite(spot.y)) spot = clampToField(yard.x, yard.y);
    var n = nextNumber();
    var from = 0;
    if (draft.segments.length) from = draft.segments[draft.segments.length - 1].to;
    else if (draft.cones.length) from = draft.cones[0].n;
    var chosenStart = chosenNoLapStartFlag();
    draft.cones.push({ n: n, x: spot.x, y: spot.y });
    if (from && from !== n) {
      var nextSeg = { from: from, to: n, distanceText: '', distanceUnit: defaultUnit(), event: '', bad: false };
      draft.segments.push(nextSeg);
      fillSegDistance(nextSeg);
      keepChosenStartFlag(chosenStart);
    }
    draft.error = '';
    paint();
    schedulePlay(700);
  }
  function onPointerCancel(e) {
    if (active && String(active.id) === String(e.pointerId) && active.kind === 'cone' && active.moved) {
      applyConeDistanceFill(active.coneN);
      pruneHurdlesThatNoLongerFit();
    }
    delete pointers[e.pointerId];
    if (active && String(active.id) === String(e.pointerId)) active = null;
    dragging = 0;
    pinch = null;
    if (!Object.keys(pointers).length) pinched = false;
    draw();
  }
  function onPointerUp(e) {
    var p = pointers[e.pointerId];
    delete pointers[e.pointerId];
    if (pinched) {
      active = null;
      dragging = 0;
      pinch = null;
      if (!Object.keys(pointers).length) pinched = false;
      draw();
      return;
    }
    if (!active || String(active.id) !== String(e.pointerId)) return;
    var act = active;
    active = null;
    dragging = 0;
    if (!draft) return;
    if (act.kind === 'hurdle') {
      hurdleDrag = null;
      draw();
      return;
    }
    var at = p || { x: act.x, y: act.y };
    if (act.kind === 'flag-adjust') {
      if (act.moved) {
        draw();
        return;
      }
      var selected = flagAdjust === 'finish'
        ? (runPlan && runPlan.finishFlag)
        : (startMark || (runPlan && runPlan.startFlag));
      if (!(selected && math().flagContains(selected, at.x, at.y))) {
        flagAdjust = '';
        paint();
        return;
      }
      draw();
      return;
    }
    if (placeLap >= 0 && !act.moved) {
      var placed = addEventSpot(placeLap, at.x, at.y);
      if (!placed) {
        placeLap = -1;
        paint();
        return;
      }
      draw();
      return;
    }
    if (act.kind === 'pan') {
      if (act.moved && placeLap >= 0) {
        placeLap = -1;
        paint();
        return;
      }
      draw();
      return;
    }
    if (act.moved) {
      if (act.kind === 'cone') {
        applyConeDistanceFill(act.coneN);
        pruneHurdlesThatNoLongerFit();
      }
      if (placeLap >= 0) {
        placeLap = -1;
        paint();
        return;
      }
      draw();
      schedulePlay(700);
      return;
    }
    if (placeLap >= 0) {
      placeLap = -1;
      paint();
      return;
    }
    if (act.kind === 'start' || act.kind === 'finish') {
      draft.start = draft.start === 'left' ? 'right' : 'left';
      draw();
      paintAngles();
      return;
    }
    if (act.kind === 'cone') {
      // Tapping an existing cone no longer adds a return lap. Drag still moves it.
      draw();
      return;
    }
    placeCone(screenToYard(at.x, at.y));
  }

  function setWord(next) {
    if ((next !== 'lap' && next !== 'leg') || !draft || paceWord(draft.word) === next || busy) return;
    syncFromDom();
    draft.word = next;
    destOpen = -1;
    paint();
  }
  function addLap() {
    if (!draft || !draft.segments.length || busy) return;
    if (draft.segments.length >= 80) {
      draft.error = 'Too many segments.';
      paint();
      return;
    }
    syncFromDom();
    var beforeAdd = snapshotRoute();
    var next = math().appendLap(draft.segments, draft.cones, {
      distanceText: '',
      distanceUnit: defaultUnit(),
      event: '',
      move: 'sprint',
      turnChoice: 'auto',
      bad: false
    });
    if (next.length === draft.segments.length) {
      draft.segments.forEach(function (seg) { delete seg._routeFrom; });
      return;
    }
    applyRoute(next, null, beforeAdd);
    pruneHurdlesThatNoLongerFit();
    paint();
    schedulePlay(700);
  }
  function pickDestination(index, to) {
    if (!draft || busy) return;
    syncFromDom();
    var beforeDest = snapshotRoute();
    var next = math().setLapDestination(draft.segments, draft.cones, index, to);
    applyRoute(next, null, beforeDest);
    pruneHurdlesThatNoLongerFit();
    paint();
    schedulePlay(700);
  }
  function removeLap(index) {
    if (!draft || busy) return;
    syncFromDom();
    var beforeDel = snapshotRoute();
    var next = math().deleteLap(draft.cones, draft.segments, index);
    applyRoute(next.segments, next.cones, beforeDel);
    pruneHurdlesThatNoLongerFit();
    paint();
    schedulePlay(700);
  }
  function setUnit(next) {
    if ((next !== 'imperial' && next !== 'metric') || !draft || draft.unit === next || busy) return;
    syncFromDom();
    var prevUnit = draft.unit === 'metric' ? 'metric' : 'imperial';
    draft.segments.forEach(function (seg) {
      var target = next === 'metric' ? 'm' : 'yd';
      var stillAuto = autoDistanceStillShown(seg);
      var n = stillAuto ? seg.autoExact : parseDistance(seg.distanceText);
      if (n != null && seg.distanceUnit !== target) {
        var converted = math().convert(n, seg.distanceUnit, target);
        if (converted != null) {
          if (stillAuto) {
            seg.distanceText = formatAutoDistance(converted);
            rememberAutoDistance(seg, converted, seg.distanceText);
          } else {
            seg.distanceText = formatNum(converted);
            clearAutoDistance(seg);
          }
        }
      } else if (!stillAuto) {
        clearAutoDistance(seg);
      }
      seg.distanceUnit = target;
    });
    // Flag offsets are counted in 1-yard or 1-meter squares, so switching units
    // rescales them to keep each flag the same real distance from its spot.
    var scale = math().flagUnitYards(prevUnit) / math().flagUnitYards(next);
    if (draft.startFlag) {
      draft.startFlag = math().cloneFlagOffset({ dx: draft.startFlag.dx * scale, dy: draft.startFlag.dy * scale });
    }
    if (draft.finishFlag) {
      draft.finishFlag = math().cloneFlagOffset({ dx: draft.finishFlag.dx * scale, dy: draft.finishFlag.dy * scale });
    }
    draft.unit = next;
    paint();
  }
  function onClick(e) {
    if (busy || !draft) return;
    if (viewOnly()) {
      var viewBtn = e.target.closest('button');
      if (!viewBtn) return;
      if (viewBtn.id === 'drill-replay') {
        if (playing) { stopPlay(); draw(); syncReplay(); }
        else startPlay(true);
        return;
      }
      if (viewBtn.id === 'drill-fit-apply') {
        centerDraftOnField();
        if (draft.cones.length) fitCones();
        else fitField();
        draw();
        return;
      }
      if (viewBtn.id === 'drill-rotate-left' || viewBtn.id === 'drill-rotate-right' || viewBtn.id === 'drill-flip') {
        // View transforms stay in memory and are never saved.
      } else if (viewBtn.id === 'drill-step-prev' || viewBtn.id === 'drill-step-next') {
        // Reduced-motion lap stepper stays available on View.
      } else {
        return;
      }
    }
    if (e.target && e.target.id === 'drill-sheet') {
      sheetLap = -1;
      eventSheetLap = -1;
      sheetNote = '';
      paint();
      return;
    }
    var t = e.target.closest('button');
    if (!t) {
      // A tap on the grid already placed its hurdle on pointerup. The click that
      // follows must not switch placement off, so a second hurdle can be placed.
      // Tapping far from the active lap's runner line turns placement off in pointerup.
      var onCanvas = !!(e.target && e.target.closest && e.target.closest('.drill-canvas-wrap'));
      var turnedOff = onCanvas ? false : stopPlacement();
      if (destOpen >= 0 && !(e.target.closest && e.target.closest('.drill-dest-list'))) {
        destOpen = -1;
        paint();
        return;
      }
      if (!onCanvas && flagAdjust) {
        flagAdjust = '';
        paint();
        return;
      }
      // Do not rebuild the page here: replacing the inputs drops the cursor
      // from the Distance or Event box the coach just tapped.
      if (turnedOff) {
        refreshEventIconBoxes();
        draw();
      }
      return;
    }
    if (t.dataset.eventIcon != null) {
      syncFromDom();
      flagAdjust = '';
      var iconLap = Number(t.dataset.eventIcon);
      if (placeLap === iconLap) {
        placeLap = -1;
        paint();
        return;
      }
      eventSheetLap = iconLap;
      sheetLap = -1;
      destOpen = -1;
      paint();
      return;
    }
    if (t.dataset.eventPick) {
      applyEventPick(eventSheetLap, t.dataset.eventPick);
      paint();
      return;
    }
    if (t.id === 'drill-event-done') {
      eventSheetLap = -1;
      paint();
      return;
    }
    if (t.id === 'drill-flag-start' || t.id === 'drill-flag-finish') {
      syncFromDom();
      var nextFlag = t.id === 'drill-flag-finish' ? 'finish' : 'start';
      flagAdjust = flagAdjust === nextFlag ? '' : nextFlag;
      coneMode = false;
      placeLap = -1;
      eventSheetLap = -1;
      active = null;
      dragging = 0;
      paint();
      return;
    }
    if (t.id === 'drill-flag-reset') {
      syncFromDom();
      if (flagAdjust === 'finish') draft.finishFlag = null;
      else if (flagAdjust === 'start') draft.startFlag = null;
      draw();
      return;
    }
    var hideFlagHint = !!flagAdjust;
    if (flagAdjust && t.id !== 'drill-flag-reset') {
      flagAdjust = '';
    }
    if (placeLap >= 0) {
      placeLap = -1;
      refreshEventIconBoxes();
    }
    if (t.id === 'drill-fit-apply' || t.id === 'drill-rotate-left' || t.id === 'drill-rotate-right') {
      var turn = t.id === 'drill-rotate-left' ? 'left' : (t.id === 'drill-rotate-right' ? 'right' : '');
      syncFromDom();
      if (!draft.cones.length) {
        fitField();
        if (hideFlagHint) paint();
        else draw();
        return;
      }
      var parsedFit = [];
      var invalidFit = false;
      draft.segments.forEach(function (seg) {
        var text = trim(seg.distanceText);
        var distance = null;
        if (text !== '') {
          distance = distanceForCheck(seg);
          if (distance == null) invalidFit = true;
        }
        var row = packParsedSeg(seg);
        row.distance = distance;
        parsedFit.push(row);
      });
      if (invalidFit) return fail('Enter a valid distance.');
      var fitSource = turn ? math().rotateCones(draft.cones, turn) : draft.cones;
      var laid = math().fitDrill(fitSource, parsedFit, draft.start);
      if (!laid) return fail('Move the cones apart.');
      if (laid.mismatch) return fail('That return does not match the cones.');
      if (laid.scaled) return fail('That drill does not fit on the field.');
      if (turn) {
        draft.startFlag = math().rotateFlagOffset(draft.startFlag, turn);
        draft.finishFlag = math().rotateFlagOffset(draft.finishFlag, turn);
      }
      draft.cones.forEach(function (cone) {
        var spot = null;
        var i;
        for (i = 0; i < laid.cones.length; i++) {
          if (laid.cones[i] && laid.cones[i].n === cone.n) spot = laid.cones[i];
        }
        if (!spot) return;
        cone.x = spot.x;
        cone.y = spot.y;
      });
      draft.error = '';
      draft.segments.forEach(function (seg) { seg.bad = false; });
      if (playing) {
        stopPlay();
        syncReplay();
      }
      var errEl = document.getElementById('drill-error');
      if (errEl) {
        errEl.textContent = '';
        errEl.hidden = true;
      }
      Array.prototype.forEach.call(document.querySelectorAll('.drill-dist.is-empty'), function (el) {
        el.classList.remove('is-empty');
      });
      fitCones();
      pruneHurdlesThatNoLongerFit();
      if (hideFlagHint) paint();
      else {
        draw();
        paintAngles();
      }
      return;
    }
    if (t.id === 'drill-save') return save(false);
    if (t.id === 'drill-save-new') return save(true);
    if (t.id === 'drill-tool-cone') {
      syncFromDom();
      var leavingFlag = hideFlagHint || !!flagAdjust;
      flagAdjust = '';
      coneMode = !coneMode;
      // Turning Cone off ends a cone or flag drag so it cannot keep editing.
      active = null;
      dragging = 0;
      if (leavingFlag) {
        paint();
        return;
      }
      var coneBtn = document.getElementById('drill-tool-cone');
      if (coneBtn) {
        coneBtn.classList.toggle('on', coneMode);
        coneBtn.setAttribute('aria-pressed', coneMode ? 'true' : 'false');
      }
      return;
    }
    if (t.id === 'drill-flip') {
      syncFromDom();
      var c1 = draft.cones[0];
      var next = draft.segments.length ? coneByN(draft.segments[0].to) : secondCone();
      var startDir = c1 && next ? { x: next.x - c1.x, y: next.y - c1.y } : null;
      if (!startDir || !(Math.hypot(startDir.x, startDir.y) > 0)) startDir = { x: 1, y: 0 };
      if (c1 && next && (c1.x !== next.x || c1.y !== next.y)) {
        var moved = math().mirrorCones(draft.cones, c1, { x: next.x - c1.x, y: next.y - c1.y });
        draft.cones.forEach(function (cone) {
          var spot = null;
          var i;
          for (i = 0; i < moved.length; i++) if (moved[i].n === cone.n) spot = moved[i];
          if (!spot) return;
          cone.x = spot.x;
          cone.y = spot.y;
        });
      }
      draft.startFlag = math().reflectFlagOffset(draft.startFlag, startDir);
      draft.finishFlag = math().reflectFlagOffset(draft.finishFlag, startDir);
      draft.start = draft.start === 'left' ? 'right' : 'left';
      draft.segments.forEach(function (seg) {
        if (seg.turnChoice === 'left') seg.turnChoice = 'right';
        else if (seg.turnChoice === 'right') seg.turnChoice = 'left';
        if (seg.lastTurnSide === 'left') seg.lastTurnSide = 'right';
        else if (seg.lastTurnSide === 'right') seg.lastTurnSide = 'left';
      });
      sheetLap = -1;
      pruneHurdlesThatNoLongerFit();
      paint();
      schedulePlay(700);
      return;
    }
    if (t.id === 'drill-replay') {
      if (playing) { stopPlay(); draw(); syncReplay(); }
      else startPlay(true);
      if (hideFlagHint) paint();
      return;
    }
    if (t.id === 'drill-step-prev' || t.id === 'drill-step-next') {
      if (playing) stopPlay();
      var count = draft.segments.length;
      clampStepLap();
      if (t.id === 'drill-step-next') stepLap = Math.min(count - 1, stepLap + 1);
      else stepLap = Math.max(-1, stepLap - 1);
      clampStepLap();
      if (hideFlagHint) paint();
      else {
        draw();
        syncReplay();
      }
      return;
    }
    if (t.id === 'drill-turn-done' || t.id === 'drill-sheet') {
      sheetLap = -1;
      eventSheetLap = -1;
      sheetNote = '';
      paint();
      return;
    }
    if (t.id === 'drill-deg-minus' || t.id === 'drill-deg-plus') {
      stepDegrees(t.id === 'drill-deg-minus' ? -1 : 1);
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.turn != null || t.dataset.move != null) {
      syncFromDom();
      sheetLap = Number(t.dataset.turn != null ? t.dataset.turn : t.dataset.move);
      sheetNote = '';
      paint();
      return;
    }
    if (t.dataset.setTurn) {
      var segT = draft.segments[sheetLap];
      var pick = t.dataset.setTurn;
      if (segT && (pick === 'left' || pick === 'right' || pick === 'back')) {
        syncFromDom();
        applyTurnChoice(sheetLap, pick);
      }
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.setMove) {
      var segM = draft.segments[sheetLap];
      if (segM) {
        segM.move = t.dataset.setMove;
        paint();
      }
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.unit) {
      setUnit(t.dataset.unit);
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.word) {
      setWord(t.dataset.word);
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.id === 'drill-add-lap') {
      addLap();
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.delLap != null) {
      removeLap(Number(t.dataset.delLap));
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    if (t.dataset.destOpen != null) {
      syncFromDom();
      var openAt = Number(t.dataset.destOpen);
      destOpen = destOpen === openAt ? -1 : openAt;
      paint();
      return;
    }
    if (t.dataset.destPick != null) {
      pickDestination(Number(t.dataset.destPick), Number(t.dataset.to));
      repaintClearedFlagHint(hideFlagHint);
      return;
    }
    // Any other button (or none matched) still has to clear the flag hint it turned off.
    repaintClearedFlagHint(hideFlagHint);
  }
  // A tap that ended flag adjustment cleared flagAdjust, but a no-op button
  // (such as the already selected Yard or Lap) returns without repainting.
  // Repaint then so the hint strip, pressed flag button, and dashed circle clear.
  function repaintClearedFlagHint(hideFlagHint) {
    if (hideFlagHint && !flagAdjust && document.getElementById('drill-flag-hint')) paint();
  }
  function shownDistance(raw, previous) {
    var text = String(raw == null ? '' : raw);
    var prev = String(previous == null ? '' : previous);
    if (text === prev && !/^\d{0,3}(\.\d+)?$/.test(text)) return text;
    // Distance boxes allow at most 1 decimal place.
    // Extra decimals are dropped, so a pasted 10.25 becomes 10.2.
    // Stripping the point would glue 10.25 into 1025.
    if (text.indexOf('.') !== -1) {
      var bits = text.split('.');
      var whole = bits[0].replace(/\D/g, '').slice(0, 3).replace(/^0+(?=\d)/, '');
      var frac = bits.slice(1).join('').replace(/\D/g, '').slice(0, 1);
      // Keep a trailing point while the coach is still typing "3." on the way to "3.5".
      if (!whole) whole = '0';
      return whole + '.' + frac;
    }
    var digits = text.replace(/\D/g, '').slice(0, 3);
    return digits.replace(/^0+(?=\d)/, '');
  }
  function onBeforeInput(e) {
    var t = e.target;
    if (!t || !t.dataset || t.dataset.dist == null) return;
    if (!e.inputType || e.inputType.indexOf('delete') === 0) return;
    if (e.inputType !== 'insertText') return;
    var data = e.data == null ? '' : String(e.data);
    if (data !== '.' && /\D/.test(data)) {
      e.preventDefault();
      return;
    }
    var start = t.selectionStart == null ? String(t.value).length : t.selectionStart;
    var end = t.selectionEnd == null ? String(t.value).length : t.selectionEnd;
    var next = String(t.value).slice(0, start) + data + String(t.value).slice(end);
    if ((next.match(/\./g) || []).length > 1) {
      e.preventDefault();
      return;
    }
    var bits = next.split('.');
    var whole = (bits[0] || '').replace(/\D/g, '');
    var frac = bits.length > 1 ? bits.slice(1).join('').replace(/\D/g, '') : '';
    if (whole.length > 3 || frac.length > 1) e.preventDefault();
  }
  function onInput(e) {
    if (busy || !draft) return;
    var t = e.target;
    if (t.dataset && t.dataset.dist != null) {
      var i = Number(t.dataset.dist);
      var seg = draft.segments[i];
      if (seg) {
        var next = shownDistance(t.value, seg.distanceText);
        if (next !== t.value) t.value = next;
        seg.distanceText = t.value;
        if (!autoDistanceStillShown(seg)) clearAutoDistance(seg);
      }
      t.classList.remove('is-empty');
    }
    if (t.dataset && t.dataset.event != null) draft.segments[Number(t.dataset.event)].event = t.value;
  }
  function fail(message) {
    draft.error = message;
    paint();
  }
  function save(asNew) {
    if (busy || !draft) return;
    syncFromDom();
    var name = asNew ? math().editedName(originalName, draft.name) : trim(draft.name);
    if (!name || name.indexOf('@') >= 0) {
      fail('Name this drill.');
      startRename();
      return;
    }
    if (name.length > 80) return fail('That name is too long.');
    if (draft.cones.length < 2 || !draft.segments.length) return fail('Place at least two cones.');
    var parsed = [];
    var missing = false;
    draft.segments.forEach(function (seg) {
      var distance = distanceForCheck(seg);
      var eventName = trim(seg.event);
      seg.bad = distance == null;
      if (distance == null) missing = true;
      seg.badEvent = eventName.length > 80 || eventName.indexOf('@') >= 0;
      math().copyEventFields(seg, seg);
      parsed.push(packParsedSeg(seg));
    });
    if (missing) return fail('Enter the distance.');
    var badEvent = draft.segments.some(function (seg) { return seg.badEvent; });
    if (badEvent) return fail('That event name could not be saved.');
    var laid = math().fitDrill(draft.cones, parsed, draft.start);
    if (!laid) return fail('Move the cones apart.');
    if (laid.mismatch) return fail('That return does not match the cones.');
    if (laid.scaled) return fail('That drill does not fit on the field.');
    // Fit already centers the figure on the usable field. Keep that same
    // centering on save so a drill drawn near a corner is not stored there.
    if (laid.cones && laid.cones.length) {
      draft.cones.forEach(function (cone) {
        var spot = null;
        var i;
        for (i = 0; i < laid.cones.length; i++) {
          if (laid.cones[i] && laid.cones[i].n === cone.n) spot = laid.cones[i];
        }
        if (!spot) return;
        cone.x = spot.x;
        cone.y = spot.y;
      });
    }
    hurdleNoteFromSave = false;
    pruneSavedHurdles(laid);
    var payload = {
      name: name,
      unit: draft.unit,
      data: { cones: laid.cones, segments: laid.segments, start: laid.start, word: paceWord(draft.word) }
    };
    var savedStart = math().cloneFlagOffset(draft.startFlag);
    var savedFinish = math().cloneFlagOffset(draft.finishFlag);
    if (savedStart) payload.data.startFlag = savedStart;
    if (savedFinish) payload.data.finishFlag = savedFinish;
    if (!asNew && editingId) payload.id = editingId;
    var token = life;
    busy = true;
    draft.error = '';
    paint();
    var job;
    try {
      job = ctx.saveDrill ? ctx.saveDrill(payload) : Promise.reject(new Error('Saved drills are not available yet.'));
    } catch (err) {
      job = Promise.reject(err);
    }
    Promise.resolve(job).then(function (row) {
      // A save that finishes after setup was left must not touch the note state
      // of whatever setup is open now. Leaving already cleared the old note.
      if (token !== life) return;
      // Keep the removal note only for the reopen of this saved drill.
      hurdleNoteAfterSave = hurdleNoteFromSave && row && row.id ? String(row.id) : '';
      hurdleNoteFromSave = false;
      busy = false;
      if (ctx.toast) ctx.toast('Saved');
      if (ctx.onSaved) ctx.onSaved(row);
    }, function (err) {
      if (token !== life) return;
      hurdleNoteFromSave = false;
      hurdleNoteAfterSave = '';
      busy = false;
      fail((err && err.message) || 'That drill could not be saved.');
    });
  }

  function cleanup() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    pointers = {};
    active = null;
    pinch = null;
    pinched = false;
    dragging = 0;
    cam = null;
    busy = false;
    startMark = null;
    stopPlay();
    clearTimeout(playWait);
    sheetLap = -1;
    sheetNote = '';
    destOpen = -1;
    stepLap = -1;
    renaming = false;
    placeLap = -1;
    eventSheetLap = -1;
    hurdleDrag = null;
    flagAdjust = '';
  }
  function begin(row, token) {
    if (token !== life || !math()) return;
    cleanup();
    draft = row ? fromRow(row) : blank();
    if (viewOnly()) centerDraftOnField();
    coneMode = false;
    flagAdjust = '';
    originalName = row && row.name ? trim(row.name) : '';
    editingId = row && row.id ? String(row.id) : '';
    preferCones = !!(row && draft.cones.length);
    renaming = false;
    sheetNote = '';
    paintTitle();
    document.body.classList.add('field-page');
    ctx.app.innerHTML = '<div id="drill-setup" class="ex-form" data-drill-mode="' + esc(screenMode()) + '" data-drill-id="' + esc(editingId) + '"></div>';
    var rootEl = document.getElementById('drill-setup');
    // The red hurdle-removed note clears on the next user action.
    rootEl.addEventListener('pointerdown', function () {
      // A second finger starting a pinch is part of the same gesture.
      if (Object.keys(pointers).length >= 2) return;
      clearHurdleNote();
    });
    rootEl.addEventListener('keydown', clearHurdleNote);
    rootEl.addEventListener('input', clearHurdleNote);
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('beforeinput', onBeforeInput);
    rootEl.addEventListener('input', onInput);
    rootEl.addEventListener('focusin', onFocusIn);
    rootEl.addEventListener('pointerdown', onDistPointerDown);
    rootEl.addEventListener('mouseup', onDistMouseUp);
    rootEl.addEventListener('focusout', onFocusOut);
    rootEl.addEventListener('keydown', onKeyDown);
    paint();
    schedulePlay(400);
    // Existing setup can finish after the route already synced chrome,
    // including a direct open or reload while the drill list is still loading.
    if (ctx && typeof ctx.onRendered === 'function') ctx.onRendered();
  }
  function mount(opts) {
    ctx = opts || {};
    var token = ++life;
    cleanup();
    // Saving reopens setup, so keep the removal note only when this is that saved drill.
    var mountId = ctx && ctx.id ? String(ctx.id) : '';
    if (!(hurdleNoteAfterSave && mountId && hurdleNoteAfterSave === mountId)) hurdleNote = '';
    hurdleNoteAfterSave = '';
    hurdleNoteFromSave = false;
    draft = null;
    if (!math()) {
      ctx.titleEl.textContent = 'Drill';
      ctx.app.innerHTML = '<p class="errs" id="drill-setup">Drill setup is not available yet.</p>';
      return;
    }
    if (ctx.id && !ctx.row) {
      if (ctx.titleEl) ctx.titleEl.textContent = 'Drill';
      ctx.app.innerHTML = '<div id="drill-setup" data-drill-mode="' + esc(screenMode()) + '" data-drill-id="' + esc(ctx.id) + '"><div class="drill-wait">' + spin('Loading') + '</div></div>';
      var pending;
      try { pending = ctx.loadDrill ? ctx.loadDrill(ctx.id) : Promise.resolve(null); }
      catch (err) { pending = Promise.reject(err); }
      Promise.resolve(pending).then(function (row) {
        if (token !== life) return;
        if (!row) {
          ctx.app.innerHTML = '<p class="mute" id="drill-setup" data-drill-mode="' + esc(screenMode()) + '">That drill was not found.</p>';
          return;
        }
        begin(row, token);
      }, function () {
        if (token !== life) return;
        ctx.app.innerHTML = '<p class="errs" id="drill-setup">Could not load drills.</p>';
      });
      return;
    }
    begin(ctx.row || null, token);
  }
  function stop() {
    life++;
    cleanup();
    // Leaving setup drops a removal note unless the saved drill is about to reopen.
    hurdleNoteFromSave = false;
    if (!hurdleNoteAfterSave) hurdleNote = '';
    draft = null;
    ctx = null;
  }
  function snapshot() {
    if (!draft) return null;
    var turns = currentTurns();
    return {
      name: draft.name,
      unit: draft.unit,
      start: draft.start,
      word: paceWord(draft.word),
      editing: editingId,
      cones: draft.cones.map(function (cone) { return { n: cone.n, x: cone.x, y: cone.y }; }),
      segments: draft.segments.map(function (seg, i) {
        var turn = turns[i] || {};
        var row = {
          from: seg.from,
          to: seg.to,
          distanceText: seg.distanceText,
          distanceUnit: seg.distanceUnit,
          event: seg.event,
          move: seg.move === 'shuffle' || seg.move === 'backpedal' ? seg.move : 'sprint',
          degrees: turn.degrees,
          side: turn.side,
          turnChoice: seg.turnChoice || 'auto',
          lastTurnSide: seg.lastTurnSide || null
        };
        math().copyEventFields(seg, row);
        return row;
      }),
      zoom: cam ? cam.pxPerYard : 0,
      flagAdjust: flagAdjust,
      startFlagOffset: math().cloneFlagOffset(draft.startFlag),
      finishFlagOffset: math().cloneFlagOffset(draft.finishFlag),
      startFlagAnchor: (function () {
        var a = flagAnchorFor('start', runPlan);
        return a ? { x: a.x, y: a.y } : null;
      })(),
      finishFlagAnchor: runPlan && runPlan.finishFlagAnchor ? {
        x: runPlan.finishFlagAnchor.x,
        y: runPlan.finishFlagAnchor.y
      } : null,
      startFlag: startMark ? {
        x: startMark.x,
        y: startMark.y,
        ax: startMark.ax,
        ay: startMark.ay,
        pennant: startMark.pennant,
        side: startMark.side,
        square: startMark.square,
        kind: startMark.kind
      } : null,
      finishFlag: runPlan && runPlan.finishFlag ? {
        x: runPlan.finishFlag.x,
        y: runPlan.finishFlag.y,
        ax: runPlan.finishFlag.ax,
        ay: runPlan.finishFlag.ay,
        pennant: runPlan.finishFlag.pennant,
        side: runPlan.finishFlag.side,
        square: runPlan.finishFlag.square,
        kind: runPlan.finishFlag.kind
      } : null,
      anchors: (draft.cones || []).map(function (cone) {
        var at = cam ? yardToScreen(cone.x, cone.y) : { x: 0, y: 0 };
        return { n: cone.n, x: at.x, y: at.y };
      }),
      dot: runPlan ? dotPoint(runPlan) : null,
      route: (lastRoute || []).map(function (seg) {
        return { a: { x: seg.a.x, y: seg.a.y }, b: { x: seg.b.x, y: seg.b.y } };
      })
    };
  }
  function yardToClient(x, y) {
    var canvas = canvasEl();
    if (!canvas || !cam) return null;
    var rect = canvas.getBoundingClientRect();
    var p = yardToScreen(x, y);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  var api = {
    mount: mount,
    stop: stop,
    snapshot: snapshot,
    yardToClient: yardToClient,
    showDot: function (which) {
      clearTimeout(playWait);
      stopPlay();
      holdDot = which === 'finish' ? 'finish' : 'start';
      draw();
    }
  };
  if (root) root.WBDrills = api;
})(typeof window !== 'undefined' ? window : globalThis);
