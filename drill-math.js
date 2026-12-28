/* Speed-drill geometry. No DOM and no network.
   Browser: window.WBDrillMath. Node: require('./drill-math.js').
   Cone positions are yards on a 182 by 97 meter grid. x runs along the length.
   y runs along the width and increases upward: a left turn is counterclockwise.
   The inner field is 180 by 95 meters, centered, and cones stay inside it. */
(function (root) {
  'use strict';

  var METERS_PER_YARD = 0.9144;
  // Usable field is 180 by 95 meters, with a 1 meter border outside it,
  // so the outer grid is 182 by 97 meters.
  var GRID_LENGTH_YD = 182 / METERS_PER_YARD;
  var GRID_WIDTH_YD = 97 / METERS_PER_YARD;
  var LIMIT_LENGTH_YD = 180 / METERS_PER_YARD;
  var LIMIT_WIDTH_YD = 95 / METERS_PER_YARD;
  var INSET_LENGTH_YD = 1 / METERS_PER_YARD;
  var INSET_WIDTH_YD = 1 / METERS_PER_YARD;
  var FEET_PER_YARD = 3;
  var EDGE = 0.000001;

  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }
  function toYards(value, unit) {
    if (!finite(value)) return null;
    if (unit === 'yd') return value;
    if (unit === 'ft') return value / FEET_PER_YARD;
    if (unit === 'm') return value / METERS_PER_YARD;
    return null;
  }
  function fromYards(yards, unit) {
    if (!finite(yards)) return null;
    if (unit === 'yd') return yards;
    if (unit === 'ft') return yards * FEET_PER_YARD;
    if (unit === 'm') return yards * METERS_PER_YARD;
    return null;
  }
  // Feet and meters use the exact international definitions (1 ft = 0.3048 m),
  // not a yard round-trip, so 1 foot stays 0.3048 meters.
  function convert(value, fromUnit, toUnit) {
    if (!finite(value)) return null;
    if (fromUnit === toUnit && (fromUnit === 'yd' || fromUnit === 'ft' || fromUnit === 'm')) return value;
    if (fromUnit === 'yd' && toUnit === 'ft') return value * FEET_PER_YARD;
    if (fromUnit === 'ft' && toUnit === 'yd') return value / FEET_PER_YARD;
    if (fromUnit === 'yd' && toUnit === 'm') return value * METERS_PER_YARD;
    if (fromUnit === 'm' && toUnit === 'yd') return value / METERS_PER_YARD;
    if (fromUnit === 'ft' && toUnit === 'm') return value * 0.3048;
    if (fromUnit === 'm' && toUnit === 'ft') return value / 0.3048;
    return null;
  }
  function grid(unit) {
    return {
      length: fromYards(GRID_LENGTH_YD, unit),
      width: fromYards(GRID_WIDTH_YD, unit)
    };
  }
  function coneLimit(unit) {
    return {
      length: fromYards(LIMIT_LENGTH_YD, unit),
      width: fromYards(LIMIT_WIDTH_YD, unit),
      insetLength: fromYards(INSET_LENGTH_YD, unit),
      insetWidth: fromYards(INSET_WIDTH_YD, unit)
    };
  }
  function bounds() {
    return {
      minX: INSET_LENGTH_YD,
      maxX: GRID_LENGTH_YD - INSET_LENGTH_YD,
      minY: INSET_WIDTH_YD,
      maxY: GRID_WIDTH_YD - INSET_WIDTH_YD
    };
  }
  function inside(x, y) {
    if (!finite(x) || !finite(y)) return false;
    var box = bounds();
    return x >= box.minX - EDGE && x <= box.maxX + EDGE &&
      y >= box.minY - EDGE && y <= box.maxY + EDGE;
  }
  function yardsBetween(a, b) {
    if (!a || !b || !finite(a.x) || !finite(a.y) || !finite(b.x) || !finite(b.y)) return null;
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function distance(a, b, unit) {
    return fromYards(yardsBetween(a, b), unit);
  }
  function snapDegrees(value) {
    var shown = Math.round(value * 1000) / 1000;
    if (Math.abs(shown - Math.round(shown)) < 0.0005) return Math.round(shown);
    return shown;
  }
  // Turn made at b while traveling a to b to c.
  // 0 is straight, 90 is an L, 180 is a turnaround. side is null at 0 and 180.
  function turn(a, b, c) {
    if (!a || !b || !c) return { degrees: null, side: null };
    var ix = b.x - a.x;
    var iy = b.y - a.y;
    var ox = c.x - b.x;
    var oy = c.y - b.y;
    if (!finite(ix) || !finite(iy) || !finite(ox) || !finite(oy)) return { degrees: null, side: null };
    if (ix === 0 && iy === 0) return { degrees: null, side: null };
    if (ox === 0 && oy === 0) return { degrees: null, side: null };
    var cross = ix * oy - iy * ox;
    var dot = ix * ox + iy * oy;
    var rad = Math.atan2(cross, dot);
    var degrees = snapDegrees(Math.abs(rad) * 180 / Math.PI);
    if (degrees < 0) degrees = 0;
    if (degrees > 180) degrees = 180;
    var side = null;
    if (degrees > 0 && degrees < 180) side = rad > 0 ? 'left' : 'right';
    return { degrees: degrees, side: side };
  }
  // One result per corner. A cone that appears again is just another corner.
  function turnsAlong(points) {
    var out = [];
    var list = points || [];
    for (var i = 1; i < list.length - 1; i++) out.push(turn(list[i - 1], list[i], list[i + 1]));
    return out;
  }
  // Fit the 182 by 97 meter grid inside a drawing box. pxPerYard is uniform.
  function scale(lengthPx, widthPx) {
    if (!finite(lengthPx) || !finite(widthPx) || lengthPx <= 0 || widthPx <= 0) return null;
    var pxPerYard = Math.min(lengthPx / GRID_LENGTH_YD, widthPx / GRID_WIDTH_YD);
    return {
      pxPerYard: pxPerYard,
      lengthPx: GRID_LENGTH_YD * pxPerYard,
      widthPx: GRID_WIDTH_YD * pxPerYard
    };
  }
  function toPixels(x, y, pxPerYard) {
    if (!finite(x) || !finite(y) || !finite(pxPerYard) || pxPerYard <= 0) return null;
    return { x: x * pxPerYard, y: y * pxPerYard };
  }
  function trim(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function oppositeSide(side) {
    return side === 'right' ? 'left' : 'right';
  }
  function normalizeStart(side) {
    return side === 'right' ? 'right' : 'left';
  }
  // One side per corner, including a full turnaround.
  // startSide is the side of cone 1 the runner starts on, relative to the
  // first step. Left is counterclockwise. The runner goes around every cone.
  // A straight corner has no side. A partial turn uses the geometric side,
  // which is the way that corner bends. A turnaround has no geometric side,
  // so it uses the current hand. The hand starts as startSide and flips
  // after every turnaround, because reversing swaps left and right. A
  // shuttle therefore cannot come out mirrored.
  function turnSides(points, startSide) {
    var turns = turnsAlong(points);
    var hand = normalizeStart(startSide);
    var out = [];
    var i;
    for (i = 0; i < turns.length; i++) {
      var item = turns[i] || {};
      if (item.degrees == null || item.degrees === 0) {
        out.push({ degrees: item.degrees === 0 ? 0 : null, side: null });
        continue;
      }
      if (item.degrees === 180) {
        out.push({ degrees: 180, side: hand });
        hand = oppositeSide(hand);
        continue;
      }
      out.push({ degrees: item.degrees, side: item.side || hand });
    }
    return out;
  }
  // The first stored turnaround remembers the hand. Each earlier turnaround
  // flipped it once. Drills saved before start was stored can be reopened.
  function startFromSegments(segments) {
    var prior = 0;
    var list = segments || [];
    var i;
    for (i = 0; i < list.length; i++) {
      var seg = list[i];
      if (!seg || Number(seg.angle) !== 180) continue;
      if (seg.side !== 'left' && seg.side !== 'right') {
        prior++;
        continue;
      }
      var side = seg.side;
      while (prior > 0) {
        side = oppositeSide(side);
        prior--;
      }
      return side;
    }
    return 'left';
  }
  // Keep the original when the name changed. Otherwise append " (edited)",
  // shortening the front so the result still fits in 80 characters.
  function editedName(original, typed) {
    var name = trim(typed);
    var base = trim(original);
    if (name !== base) return name;
    var suffix = ' (edited)';
    var next = name + suffix;
    if (next.length > 80) next = name.slice(0, 80 - suffix.length).replace(/\s+$/, '') + suffix;
    return trim(next);
  }
  function round6(value) {
    return Math.round(value * 1000000) / 1000000;
  }
  // Reflect every cone across the line through origin in direction dir, then
  // slide the whole figure by one shift so it sits inside the inner field.
  // Distances and the mirrored turn angles stay the same.
  function mirrorCones(cones, origin, dir) {
    var list = cones || [];
    if (!origin || !dir) return list.map(function (cone) { return { n: cone.n, x: cone.x, y: cone.y }; });
    var len = Math.hypot(dir.x, dir.y) || 1;
    var ux = dir.x / len;
    var uy = dir.y / len;
    var mirrored = list.map(function (cone) {
      var vx = cone.x - origin.x;
      var vy = cone.y - origin.y;
      var along = vx * ux + vy * uy;
      return {
        n: cone.n,
        x: origin.x + 2 * along * ux - vx,
        y: origin.y + 2 * along * uy - vy
      };
    });
    var box = bounds();
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    mirrored.forEach(function (cone) {
      if (cone.x < minX) minX = cone.x;
      if (cone.x > maxX) maxX = cone.x;
      if (cone.y < minY) minY = cone.y;
      if (cone.y > maxY) maxY = cone.y;
    });
    // The inner field is 180 by 95 meters, so a mirrored drill fits by
    // sliding. Move it in x and in y, and never scale it.
    var dx = 0;
    var dy = 0;
    if (minX < box.minX) dx = box.minX - minX;
    else if (maxX > box.maxX) dx = box.maxX - maxX;
    if (minY < box.minY) dy = box.minY - minY;
    else if (maxY > box.maxY) dy = box.maxY - maxY;
    return mirrored.map(function (cone) {
      return { n: cone.n, x: round6(cone.x + dx), y: round6(cone.y + dy) };
    });
  }
  function clampCone(x, y) {
    var box = bounds();
    var cx = Math.min(box.maxX, Math.max(box.minX, x));
    var cy = Math.min(box.maxY, Math.max(box.minY, y));
    return { x: round6(cx), y: round6(cy) };
  }
  function coneByNumber(cones, n) {
    var i;
    var list = cones || [];
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].n === n) return list[i];
    }
    return null;
  }
  // Angles and sides for the path currently on the grid. Null when a corner
  // has no direction (two cones in the same spot).
  function annotateSegments(cones, segments, startSide) {
    var list = segments || [];
    if (!list.length) return [];
    var pts = [];
    var first = coneByNumber(cones, list[0].from);
    if (!first) return null;
    pts.push(first);
    var i;
    for (i = 0; i < list.length; i++) {
      var next = coneByNumber(cones, list[i].to);
      if (!next) return null;
      pts.push(next);
    }
    var sides = turnSides(pts, startSide);
    var out = [];
    for (i = 0; i < list.length; i++) {
      var seg = list[i];
      var turn = i === 0 ? { degrees: 0, side: null } : sides[i - 1];
      if (!turn || turn.degrees == null) return null;
      var saved = {
        from: seg.from,
        to: seg.to,
        distance: seg.distance,
        distanceUnit: seg.distanceUnit,
        angle: turn.degrees,
        side: turn.side,
        event: seg.event || ''
      };
      if (seg.move === 'sprint' || seg.move === 'shuffle' || seg.move === 'backpedal') saved.move = seg.move;
      if (seg.turn === 'auto' || seg.turn === 'left' || seg.turn === 'right' || seg.turn === 'back') saved.turn = seg.turn;
      copyEventFields(seg, saved);
      out.push(saved);
    }
    return out;
  }
  // Rebuild cone spots from the typed distances and the turn sides.
  // The first step runs along +x. Later steps turn by the stored angle.
  // A cone that is visited again keeps the spot it was given the first time.
  // The figure is then centered on the inner field. scaled is true when the
  // true distances do not fit in that field.
  function layoutDrill(cones, segments, startSide) {
    var start = normalizeStart(startSide);
    var source = Array.isArray(cones) ? cones : [];
    if (!segments || !segments.length) {
      var kept = [];
      source.forEach(function (cone) {
        if (!cone || !finite(cone.x) || !finite(cone.y)) return;
        var spot = clampCone(cone.x, cone.y);
        kept.push({ n: cone.n, x: spot.x, y: spot.y });
      });
      kept.sort(function (a, b) { return a.n - b.n; });
      return { cones: kept, segments: [], start: start, scaled: false };
    }
    var annotated = annotateSegments(source, segments, start);
    if (!annotated) return null;
    var pos = {};
    var heading = 0;
    var mismatch = false;
    pos[annotated[0].from] = { x: 0, y: 0 };
    var s;
    for (s = 0; s < annotated.length; s++) {
      var seg = annotated[s];
      var deg = seg.angle;
      if (deg > 0 && seg.side === 'left') heading += deg * Math.PI / 180;
      else if (deg > 0 && seg.side === 'right') heading -= deg * Math.PI / 180;
      var yards = toYards(seg.distance, seg.distanceUnit);
      var from = pos[seg.from];
      if (!from || yards == null) return null;
      if (!Object.prototype.hasOwnProperty.call(pos, seg.to)) {
        pos[seg.to] = {
          x: from.x + yards * Math.cos(heading),
          y: from.y + yards * Math.sin(heading)
        };
      } else {
        var dx = pos[seg.to].x - from.x;
        var dy = pos[seg.to].y - from.y;
        var gap = Math.sqrt(dx * dx + dy * dy);
        // A revisit stays on the cone already placed. The typed length has
        // to match that gap, or the saved distance would disagree with it.
        if (Math.abs(gap - yards) > 0.05) mismatch = true;
        if (dx !== 0 || dy !== 0) heading = Math.atan2(dy, dx);
      }
    }
    var keys = Object.keys(pos);
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    keys.forEach(function (key) {
      minX = Math.min(minX, pos[key].x);
      maxX = Math.max(maxX, pos[key].x);
      minY = Math.min(minY, pos[key].y);
      maxY = Math.max(maxY, pos[key].y);
    });
    var bw = maxX - minX;
    var bh = maxY - minY;
    var box = bounds();
    var availW = box.maxX - box.minX;
    var availH = box.maxY - box.minY;
    var fit = 1;
    if (bw > availW + EDGE || bh > availH + EDGE) {
      var sx = bw > EDGE ? availW / bw : 1;
      var sy = bh > EDGE ? availH / bh : 1;
      fit = Math.min(sx, sy);
      if (fit < 1) fit *= 0.999;
    }
    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var destX = (box.minX + box.maxX) / 2;
    var destY = (box.minY + box.maxY) / 2;
    var placed = keys.map(function (key) {
      var spot = clampCone(destX + (pos[key].x - cx) * fit, destY + (pos[key].y - cy) * fit);
      return { n: Number(key), x: spot.x, y: spot.y };
    });
    placed.sort(function (a, b) { return a.n - b.n; });
    // Angles are taken from the cones after they move, so a saved row matches
    // the picture instead of the rough drawing from before Save.
    var matched = annotateSegments(placed, annotated, start) || annotated;
    return { cones: placed, segments: matched, start: start, scaled: fit < 1, mismatch: mismatch };
  }

  // Fit keeps the direction the drill was drawn in. Typed distances set the
  // lap length; a blank distance keeps the length the lap was drawn at.
  // The figure is then centered on the inner field. scaled is true when the
  // true distances do not fit in that field, and the drawn cones come back
  // unchanged instead of being shrunk.
  function fitDrill(cones, segments, startSide) {
    var start = normalizeStart(startSide);
    var source = Array.isArray(cones) ? cones : [];
    if (!source.length) {
      return { cones: [], segments: [], start: start, scaled: false, mismatch: false };
    }
    if (source.length === 1 || !segments || !segments.length) {
      var kept = [];
      source.forEach(function (cone) {
        if (!cone || !finite(cone.x) || !finite(cone.y)) return;
        kept.push({ n: cone.n, x: cone.x, y: cone.y });
      });
      var box0 = bounds();
      var destX0 = (box0.minX + box0.maxX) / 2;
      var destY0 = (box0.minY + box0.maxY) / 2;
      var minX0 = Infinity;
      var maxX0 = -Infinity;
      var minY0 = Infinity;
      var maxY0 = -Infinity;
      kept.forEach(function (cone) {
        minX0 = Math.min(minX0, cone.x);
        maxX0 = Math.max(maxX0, cone.x);
        minY0 = Math.min(minY0, cone.y);
        maxY0 = Math.max(maxY0, cone.y);
      });
      var cx0 = (minX0 + maxX0) / 2;
      var cy0 = (minY0 + maxY0) / 2;
      var placed0 = kept.map(function (cone) {
        var spot = clampCone(destX0 + (cone.x - cx0), destY0 + (cone.y - cy0));
        return { n: cone.n, x: spot.x, y: spot.y };
      });
      placed0.sort(function (a, b) { return a.n - b.n; });
      return { cones: placed0, segments: [], start: start, scaled: false, mismatch: false };
    }
    var firstFrom = coneByNumber(source, segments[0].from);
    var firstTo = coneByNumber(source, segments[0].to);
    if (!firstFrom || !firstTo) return null;
    if (firstFrom.x === firstTo.x && firstFrom.y === firstTo.y) return null;
    var heading = Math.atan2(firstTo.y - firstFrom.y, firstTo.x - firstFrom.x);
    var annotated = annotateSegments(source, segments, start);
    if (!annotated) return null;
    var pos = {};
    var mismatch = false;
    pos[annotated[0].from] = { x: 0, y: 0 };
    var s;
    for (s = 0; s < annotated.length; s++) {
      var seg = annotated[s];
      // The first lap already points the way it was drawn. Later laps turn
      // from that heading by the angle stored for the corner.
      if (s !== 0) {
        var deg = seg.angle;
        if (deg > 0 && seg.side === 'left') heading += deg * Math.PI / 180;
        else if (deg > 0 && seg.side === 'right') heading -= deg * Math.PI / 180;
      }
      var yards;
      if (seg.distance != null && seg.distance > 0) {
        yards = toYards(seg.distance, seg.distanceUnit);
      } else if (seg.distance == null) {
        yards = yardsBetween(coneByNumber(source, seg.from), coneByNumber(source, seg.to));
      } else {
        return null;
      }
      var from = pos[seg.from];
      if (!from || yards == null) return null;
      if (!Object.prototype.hasOwnProperty.call(pos, seg.to)) {
        pos[seg.to] = {
          x: from.x + yards * Math.cos(heading),
          y: from.y + yards * Math.sin(heading)
        };
      } else {
        var dx = pos[seg.to].x - from.x;
        var dy = pos[seg.to].y - from.y;
        var gap = Math.sqrt(dx * dx + dy * dy);
        // A revisit stays on the cone already placed. Only a typed return
        // length has to match that gap. A blank return keeps the drawn cones.
        if (seg.distance != null && Math.abs(gap - yards) > 0.05) mismatch = true;
        if (dx !== 0 || dy !== 0) heading = Math.atan2(dy, dx);
      }
    }
    var keys = Object.keys(pos);
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    keys.forEach(function (key) {
      minX = Math.min(minX, pos[key].x);
      maxX = Math.max(maxX, pos[key].x);
      minY = Math.min(minY, pos[key].y);
      maxY = Math.max(maxY, pos[key].y);
    });
    var bw = maxX - minX;
    var bh = maxY - minY;
    var box = bounds();
    var availW = box.maxX - box.minX;
    var availH = box.maxY - box.minY;
    if (bw > availW + EDGE || bh > availH + EDGE) {
      return { cones: source, segments: annotated, start: start, scaled: true, mismatch: mismatch };
    }
    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var destX = (box.minX + box.maxX) / 2;
    var destY = (box.minY + box.maxY) / 2;
    var placed = keys.map(function (key) {
      var spot = clampCone(destX + (pos[key].x - cx), destY + (pos[key].y - cy));
      return { n: Number(key), x: spot.x, y: spot.y };
    });
    placed.sort(function (a, b) { return a.n - b.n; });
    var matched = annotateSegments(placed, annotated, start) || annotated;
    return { cones: placed, segments: matched, start: start, scaled: false, mismatch: mismatch };
  }

  // Turn every cone 90 degrees about the center of the cone box.
  // World y increases upward, and the canvas draws larger y higher on the
  // screen, so a counter-clockwise turn here is counter-clockwise on screen.
  // direction 'left' turns counter-clockwise; 'right' turns clockwise.
  // Start side is relative to the cone 1 to cone 2 direction, so turning
  // every cone together carries the start side around with the drill.
  function rotateCones(cones, direction) {
    var source = Array.isArray(cones) ? cones : [];
    var kept = [];
    source.forEach(function (cone) {
      if (!cone || !finite(cone.x) || !finite(cone.y)) return;
      kept.push(cone);
    });
    if (!kept.length) return [];
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    kept.forEach(function (cone) {
      minX = Math.min(minX, cone.x);
      maxX = Math.max(maxX, cone.x);
      minY = Math.min(minY, cone.y);
      maxY = Math.max(maxY, cone.y);
    });
    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var clockwise = direction === 'right';
    return kept.map(function (cone) {
      var dx = cone.x - cx;
      var dy = cone.y - cy;
      if (clockwise) return { n: cone.n, x: cx + dy, y: cy - dx };
      return { n: cone.n, x: cx - dy, y: cy + dx };
    });
  }

  // The drawn cone used to be 18px wide and 20px tall (tip 12 above the
  // anchor, base 8 below, half-width 9). It is now 62.5% of that, 37.5%
  // smaller: 11.25 by 12.5. The tip is the point a route may touch.
  var CONE_TIP = 7;
  var CONE_BASE = 5;
  var CONE_HALF = 5.5;
  // Blue disk inside the old 2px white stroke. That stroke was centered on a
  // radius of 6, so the blue inside the ring is 5. Flag gaps use this edge.
  var DOT_R = 5;
  var FLAG_POLE = 20;
  // Screen y grows downward. A dot above a cone's base is behind that cone.
  function coneCoversDot(coneBaseY, dotGroundY) {
    return dotGroundY < coneBaseY;
  }
  function coneShape() {
    return {
      tip: CONE_TIP,
      base: CONE_BASE,
      half: CONE_HALF,
      width: CONE_HALF * 2,
      height: CONE_TIP + CONE_BASE,
      oldWidth: 18,
      oldHeight: 20
    };
  }
  // Every map icon (cone, flag, hurdle, blocking mark) uses this height, in
  // screen pixels, so zoom does not change their size relative to each other.
  // The player dot does not.
  function iconSize() {
    return coneShape().height;
  }
  function markShape() {
    var height = iconSize();
    return {
      pole: height,
      pennant: 6,
      pennantDrop: 4,
      finishPole: height,
      finishCell: 2
    };
  }
  function rightPerp(d) { return { x: -d.y, y: d.x }; }
  function leftPerp(d) { return { x: d.y, y: -d.x }; }
  // Runner stands on this side of cone 1. Right puts the cone on the
  // runner's left, so the first around-turn is left.
  function startPerp(dir, side) {
    return side === 'left' ? leftPerp(dir) : rightPerp(dir);
  }
  // Screen y grows downward. Positive cross is the runner's right, the same
  // side startPerp uses for a 'right' start (below an eastbound leg).
  function sideOfRun(dirx, diry, dx, dy) {
    var cross = dirx * dy - diry * dx;
    if (!cross) return '';
    return cross > 0 ? 'right' : 'left';
  }
  // A -> B -> C. Same cone coming back is a there-and-back. A different
  // cone is a weave. A straight line is neither.
  function routeCorner(a, b, c) {
    if (!a || !b || !c) return 'straight';
    if (a.n != null && c.n != null && a.n === c.n) return 'back';
    var bend = turn(a, b, c);
    if (!bend || !(bend.degrees > 0)) return 'straight';
    return 'around';
  }
  function unitVec(x, y) {
    var l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  }
  function pathSide(dir, side) {
    if (side === 'right') return { x: dir.y, y: -dir.x };
    return { x: -dir.y, y: dir.x };
  }
  function lowerHalf(anchor) {
    var midY = anchor.y - CONE_TIP + (CONE_TIP + CONE_BASE) / 2;
    var midH = CONE_HALF * 0.5;
    var baseY = anchor.y + CONE_BASE;
    return [
      { x: anchor.x - midH, y: midY },
      { x: anchor.x + midH, y: midY },
      { x: anchor.x + CONE_HALF, y: baseY },
      { x: anchor.x - CONE_HALF, y: baseY }
    ];
  }
  function coneTriangle(anchor) {
    return [
      { x: anchor.x, y: anchor.y - CONE_TIP },
      { x: anchor.x - CONE_HALF, y: anchor.y + CONE_BASE },
      { x: anchor.x + CONE_HALF, y: anchor.y + CONE_BASE }
    ];
  }
  function orient(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  }
  function onSegment(a, b, p) {
    return p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 &&
      p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
  }
  function segmentsCross(a, b, c, d) {
    function sgn(v) { return v > 1e-6 ? 1 : (v < -1e-6 ? -1 : 0); }
    var o1 = sgn(orient(a, b, c));
    var o2 = sgn(orient(a, b, d));
    var o3 = sgn(orient(c, d, a));
    var o4 = sgn(orient(c, d, b));
    if (o1 === 0 && onSegment(a, b, c)) return true;
    if (o2 === 0 && onSegment(a, b, d)) return true;
    if (o3 === 0 && onSegment(c, d, a)) return true;
    if (o4 === 0 && onSegment(c, d, b)) return true;
    return o1 !== o2 && o1 !== 0 && o2 !== 0 && o3 !== o4 && o3 !== 0 && o4 !== 0;
  }
  function pointInPoly(p, poly) {
    var i;
    var j = poly.length - 1;
    var inside = false;
    for (i = 0; i < poly.length; j = i++) {
      var a = poly[i];
      var b = poly[j];
      if (Math.abs(orient(a, b, p)) <= 1e-6 && onSegment(a, b, p)) return true;
      var hit = ((a.y > p.y) !== (b.y > p.y)) &&
        (p.x < (b.x - a.x) * (p.y - a.y) / ((b.y - a.y) || 1e-12) + a.x);
      if (hit) inside = !inside;
    }
    return inside;
  }
  function segmentHitsPoly(a, b, poly) {
    if (!a || !b || !poly) return false;
    if (pointInPoly(a, poly) || pointInPoly(b, poly)) return true;
    var i;
    for (i = 0; i < poly.length; i++) {
      if (segmentsCross(a, b, poly[i], poly[(i + 1) % poly.length])) return true;
    }
    return false;
  }
  function polysHit(a, b) {
    var i;
    var j;
    for (i = 0; i < a.length; i++) if (pointInPoly(a[i], b)) return true;
    for (i = 0; i < b.length; i++) if (pointInPoly(b[i], a)) return true;
    for (i = 0; i < a.length; i++) {
      for (j = 0; j < b.length; j++) {
        if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
      }
    }
    return false;
  }
  function segmentHitsLowerHalf(a, b, anchor) {
    return segmentHitsPoly(a, b, lowerHalf(anchor));
  }
  // A point on the way from `from` to `to` that stays off every cone base.
  // It sits between the two ends, on the shorter side-step, so the runner
  // does not back up and does not run past the finish.
  function joinWaypoint(from, to, cones) {
    var list = cones || [];
    function hit(a, b) {
      var c;
      for (c = 0; c < list.length; c++) {
        if (segmentHitsLowerHalf(a, b, list[c])) return true;
      }
      return false;
    }
    if (!from || !to || !hit(from, to)) return null;
    var vx = to.x - from.x;
    var vy = to.y - from.y;
    var len2 = vx * vx + vy * vy || 1;
    var cone = null;
    var c;
    for (c = 0; c < list.length; c++) {
      if (segmentHitsLowerHalf(from, to, list[c])) { cone = list[c]; break; }
    }
    if (!cone) return null;
    var best = null;
    var bestLen = Infinity;
    var radii = [8, 12, 18, 28];
    var a;
    var s;
    for (a = 0; a < radii.length; a++) {
      var reach = radii[a];
      for (s = 0; s < 24; s++) {
        var ang = Math.PI * 2 * s / 24;
        var hop = { x: cone.x + Math.cos(ang) * reach, y: cone.y + Math.sin(ang) * reach };
        var t = ((hop.x - from.x) * vx + (hop.y - from.y) * vy) / len2;
        if (t < 0 || t > 1) continue;
        if (hit(from, hop) || hit(hop, to)) continue;
        var len = Math.hypot(hop.x - from.x, hop.y - from.y) + Math.hypot(to.x - hop.x, to.y - hop.y);
        if (len < bestLen) {
          best = hop;
          bestLen = len;
        }
      }
    }
    return best;
  }
  function loopCenter(anchor, radius) {
    var tipY = anchor.y - CONE_TIP;
    var lowerTop = anchor.y - CONE_TIP + (CONE_TIP + CONE_BASE) / 2;
    var maxBottom = lowerTop - 1.5;
    var cy = maxBottom - radius;
    if (cy > tipY) cy = tipY;
    return { x: anchor.x, y: cy };
  }
  function externalTangent(c1, r1, c2, r2, hint) {
    var dx = c2.x - c1.x;
    var dy = c2.y - c1.y;
    var dist = Math.hypot(dx, dy) || 1;
    var ang = Math.atan2(dy, dx);
    var hx = hint ? hint.x : 0;
    var hy = hint ? hint.y : 1;
    var cosB = (r1 - r2) / dist;
    if (cosB > 1 || cosB < -1) {
      var n0 = unitVec(hx, hy);
      return {
        a: { x: c1.x + n0.x * r1, y: c1.y + n0.y * r1 },
        b: { x: c2.x + n0.x * r2, y: c2.y + n0.y * r2 }
      };
    }
    var beta = Math.acos(cosB);
    var nA = { x: Math.cos(ang + beta), y: Math.sin(ang + beta) };
    var nB = { x: Math.cos(ang - beta), y: Math.sin(ang - beta) };
    var n = (nA.x * hx + nA.y * hy) >= (nB.x * hx + nB.y * hy) ? nA : nB;
    return {
      a: { x: c1.x + n.x * r1, y: c1.y + n.y * r1 },
      b: { x: c2.x + n.x * r2, y: c2.y + n.y * r2 }
    };
  }
  function hairpinAt(anchor, dir, sideName) {
    var tip = { x: anchor.x, y: anchor.y - CONE_TIP };
    var side = pathSide(dir, sideName === 'right' ? 'right' : 'left');
    var radius = 3;
    var along = 7;
    var mouth = { x: tip.x + dir.x * along, y: tip.y + dir.y * along };
    var limit = anchor.y - CONE_TIP + (CONE_TIP + CONE_BASE) / 2 - 1.5 - radius;
    if (mouth.y > limit) mouth = { x: tip.x, y: Math.min(tip.y - along, limit) };
    function lift(p) {
      return { x: p.x, y: p.y > limit ? limit : p.y };
    }
    return {
      mouth: mouth,
      inn: lift({ x: mouth.x + side.x * radius, y: mouth.y + side.y * radius }),
      out: lift({ x: mouth.x - side.x * radius, y: mouth.y - side.y * radius }),
      radius: radius
    };
  }
  function sampleArc(cx, cy, radius, a0, a1) {
    var d = a1 - a0;
    while (d <= -Math.PI) d += Math.PI * 2;
    while (d > Math.PI) d -= Math.PI * 2;
    var steps = Math.max(6, Math.ceil(Math.abs(d) / (Math.PI / 10)));
    var pts = [];
    var s;
    for (s = 0; s <= steps; s++) {
      var a = a0 + d * (s / steps);
      pts.push({ x: cx + Math.cos(a) * radius, y: cy + Math.sin(a) * radius });
    }
    return pts;
  }
  function dodgePoints(pts, anchors) {
    var list = pts.slice();
    var guard = 0;
    while (guard++ < 16) {
      var hit = null;
      var i;
      var k;
      for (i = 0; i < list.length - 1 && !hit; i++) {
        for (k = 0; k < anchors.length; k++) {
          if (segmentHitsLowerHalf(list[i], list[i + 1], anchors[k])) {
            hit = { i: i, anchor: anchors[k] };
            break;
          }
        }
      }
      if (!hit) break;
      var anchor = hit.anchor;
      var a = list[hit.i];
      var b = list[hit.i + 1];
      var side = (a.x + b.x) * 0.5 >= anchor.x ? 1 : -1;
      if (Math.abs(b.x - a.x) < 6 && Math.abs(b.y - a.y) > Math.abs(b.x - a.x)) side = a.x <= anchor.x ? -1 : 1;
      list.splice(hit.i + 1, 0, {
        x: anchor.x + side * (CONE_HALF + 6),
        y: anchor.y - CONE_TIP - 4
      });
    }
    return list;
  }
  function toSegments(pts, arrow) {
    var out = [];
    var i;
    var best = -1;
    var bestLen = 0;
    for (i = 0; i < pts.length - 1; i++) {
      var len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (len > bestLen) {
        bestLen = len;
        best = i;
      }
      out.push({ a: pts[i], b: pts[i + 1], arrow: false });
    }
    if (arrow && best >= 0 && bestLen >= 28) out[best].arrow = true;
    return out;
  }
  // Screen points, y growing downward. cornerSides[i] is the athletic side
  // at that cone, from the yard-space turn. Returns stroked pieces.
  function routeLines(points, startSide, cornerSides) {
    var list = points || [];
    var start = startSide === 'right' ? 'right' : 'left';
    var empty = { segments: [], finish: null, dir0: { x: 1, y: 0 } };
    if (list.length < 2) return empty;
    var n = list.length;
    var dirs = [];
    var i;
    for (i = 0; i < n - 1; i++) {
      dirs.push(unitVec(list[i + 1].x - list[i].x, list[i + 1].y - list[i].y));
    }
    var derived = null;
    if (!cornerSides) derived = turnSides(list, start);
    function sideAt(index) {
      var given = cornerSides && cornerSides[index];
      if (given === 'right' || given === 'left') return given;
      if (derived && derived[index - 1] && derived[index - 1].side === 'right') return 'right';
      if (derived && derived[index - 1] && derived[index - 1].side === 'left') return 'left';
      return start;
    }
    var seen = {};
    var corners = [];
    for (i = 0; i < n; i++) corners.push(null);
    for (i = 1; i < n - 1; i++) {
      var style = routeCorner(list[i - 1], list[i], list[i + 1]);
      var side = sideAt(i);
      if (style === 'back') {
        corners[i] = { kind: 'back', R: 0, side: side };
      } else if (style === 'straight') {
        corners[i] = { kind: 'straight', R: 0, side: null };
      } else {
        var deg = (turn(list[i - 1], list[i], list[i + 1]) || {}).degrees || 0;
        if (deg === 180) {
          corners[i] = { kind: 'plant', R: 8, side: side };
        } else {
          var pass = seen[list[i].n] || 0;
          seen[list[i].n] = pass + 1;
          corners[i] = { kind: 'wrap', R: pass ? 14 : 8, pass: pass, side: side };
        }
      }
    }
    function hintFor(seg) {
      if (seg === 0) return pathSide(dirs[0], start);
      var leftBehind = corners[seg];
      if (leftBehind && leftBehind.kind === 'plant') {
        var approach = pathSide(dirs[seg - 1], leftBehind.side);
        return { x: -approach.x, y: -approach.y };
      }
      if (leftBehind && leftBehind.side) return pathSide(dirs[seg], leftBehind.side);
      return pathSide(dirs[seg], start);
    }
    function centerFor(index, radius, kind) {
      if (!radius || kind === 'back' || kind === 'straight') {
        return { x: list[index].x, y: list[index].y - CONE_TIP };
      }
      return loopCenter(list[index], radius);
    }
    var legs = [];
    for (i = 0; i < n - 1; i++) {
      var leave = corners[i];
      var arrive = i < n - 1 ? corners[i + 1] : null;
      var rDep = leave ? leave.R : 0;
      var rArr = arrive ? arrive.R : 0;
      if (i === 0) rDep = rArr || 8;
      if (i === n - 2) rArr = rDep || 8;
      var cDep = centerFor(i, rDep, leave ? leave.kind : '');
      var cArr = centerFor(i + 1, rArr, arrive ? arrive.kind : '');
      var tan = externalTangent(cDep, rDep, cArr, rArr, hintFor(i));
      if (leave && leave.kind === 'back') {
        tan.a = hairpinAt(list[i], dirs[i - 1], leave.side).out;
      }
      if (arrive && arrive.kind === 'back') {
        tan.b = hairpinAt(list[i + 1], dirs[i], arrive.side).inn;
      }
      legs.push(tan);
    }
    var anchors = list;
    var segments = [];
    for (i = 0; i < legs.length; i++) {
      var cleared = dodgePoints([legs[i].a, legs[i].b], anchors);
      segments = segments.concat(toSegments(cleared, true));
    }
    for (i = 1; i < n - 1; i++) {
      var corner = corners[i];
      if (!corner || corner.kind === 'straight' || corner.kind === 'back' || !corner.R) continue;
      var incoming = legs[i - 1].b;
      var outgoing = legs[i].a;
      var center = centerFor(i, corner.R, corner.kind);
      var a0 = Math.atan2(incoming.y - center.y, incoming.x - center.x);
      var a1 = Math.atan2(outgoing.y - center.y, outgoing.x - center.x);
      var arcPts = sampleArc(center.x, center.y, corner.R, a0, a1);
      // Keep the bend behind the tip. If the short arc dips, take the other way
      // only when that way stays above the cone's lower half.
      var dipped = false;
      var s;
      for (s = 0; s < arcPts.length - 1; s++) {
        if (segmentHitsLowerHalf(arcPts[s], arcPts[s + 1], list[i])) dipped = true;
      }
      if (dipped) {
        var alt = sampleArc(center.x, center.y, corner.R, a1, a0);
        var altDips = false;
        for (s = 0; s < alt.length - 1; s++) {
          if (segmentHitsLowerHalf(alt[s], alt[s + 1], list[i])) altDips = true;
        }
        if (!altDips) arcPts = alt;
      }
      var safeArc = dodgePoints(arcPts, anchors);
      segments = segments.concat(toSegments(safeArc, false));
    }
    for (i = 1; i < n - 1; i++) {
      if (!corners[i] || corners[i].kind !== 'back') continue;
      var pin = hairpinAt(list[i], dirs[i - 1], corners[i].side);
      var pinPts = dodgePoints([pin.inn, pin.mouth, pin.out], anchors);
      segments = segments.concat(toSegments(pinPts, false));
    }
    var finish = legs[legs.length - 1].b;
    var dL = dirs[dirs.length - 1];
    var across = { x: -dL.y, y: dL.x };
    var arm = 6;
    var dashA = { x: finish.x - across.x * arm, y: finish.y - across.y * arm };
    var dashB = { x: finish.x + across.x * arm, y: finish.y + across.y * arm };
    while (arm > 1) {
      var badDash = false;
      for (i = 0; i < anchors.length; i++) {
        if (segmentHitsLowerHalf(dashA, dashB, anchors[i])) badDash = true;
      }
      if (!badDash) break;
      arm -= 1;
      dashA = { x: finish.x - across.x * arm, y: finish.y - across.y * arm };
      dashB = { x: finish.x + across.x * arm, y: finish.y + across.y * arm };
    }
    var dashBad = false;
    for (i = 0; i < anchors.length; i++) {
      if (segmentHitsLowerHalf(dashA, dashB, anchors[i])) dashBad = true;
    }
    if (!dashBad) segments.push({ a: dashA, b: dashB, arrow: false, finish: true });
    return { segments: segments, finish: finish, dir0: dirs[0] };
  }
  // (x, y) is the pole base. ax, ay point away from the dot. The pole is
  // 1.25 grid squares that way; the cloth is the outer square, so a
  // quarter-square stem sits between the base and the cloth.
  function flagAxes(flag) {
    var ax = isFinite(flag.ax) ? flag.ax : 0;
    var ay = isFinite(flag.ay) ? flag.ay : -1;
    var len = Math.hypot(ax, ay) || 1;
    ax /= len;
    ay /= len;
    var fly = flag.pennant < 0 || flag.side < 0 ? -1 : 1;
    return { ax: ax, ay: ay, px: -ay * fly, py: ax * fly };
  }
  function flagPolys(flag) {
    var sq = iconSize();
    var axis = flagAxes(flag);
    var stem = sq * 0.25;
    var cloth = sq;
    var thick = sq * 0.06;
    var half = thick * 0.5;
    var tipX = flag.x + axis.ax * sq * 1.25;
    var tipY = flag.y + axis.ay * sq * 1.25;
    var ox = flag.x + axis.ax * stem;
    var oy = flag.y + axis.ay * stem;
    function corner(along, across) {
      return {
        x: ox + axis.ax * along + axis.px * across,
        y: oy + axis.ay * along + axis.py * across
      };
    }
    return [
      [
        { x: flag.x - axis.px * half, y: flag.y - axis.py * half },
        { x: flag.x + axis.px * half, y: flag.y + axis.py * half },
        { x: tipX + axis.px * half, y: tipY + axis.py * half },
        { x: tipX - axis.px * half, y: tipY - axis.py * half }
      ],
      [corner(0, 0), corner(cloth, 0), corner(cloth, cloth), corner(0, cloth)]
    ];
  }
  function flagHitsCone(flag, anchor) {
    if (!flag || !anchor) return false;
    var parts = flagPolys(flag);
    var tri = coneTriangle(anchor);
    return polysHit(parts[0], tri) || polysHit(parts[1], tri);
  }
  function startFlagAt(cone, next, side, squareSize) {
    var plan = runnerPlan([cone, next || { n: 0, x: cone.x + 40, y: cone.y }], side === 'left' ? 'left' : 'right', null, squareSize);
    return plan.startFlag;
  }
  function turnBetween(a, b, c) {
    var incoming = unitVec(b.x - a.x, b.y - a.y);
    var outgoing = unitVec(c.x - b.x, c.y - b.y);
    var cross = incoming.x * outgoing.y - incoming.y * outgoing.x;
    var dot = incoming.x * outgoing.x + incoming.y * outgoing.y;
    var degrees = snapDegrees(Math.abs(Math.atan2(cross, dot)) * 180 / Math.PI);
    if (degrees > 180) degrees = 180;
    var natural = degrees >= 150 ? 'back' : (cross < 0 ? 'left' : 'right');
    return { degrees: degrees, natural: natural };
  }
  function sameSpot(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y) < 8;
  }
  function distPointToSeg(p, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len2 = dx * dx + dy * dy;
    if (len2 < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
    var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
  }
  function flagBox(flag) {
    var parts = flagPolys(flag);
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    var p;
    var i;
    for (p = 0; p < parts.length; p++) {
      for (i = 0; i < parts[p].length; i++) {
        var pt = parts[p][i];
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
    }
    return { left: minX, right: maxX, top: minY, bottom: maxY };
  }
  // Touch target for a drawn flag. The box is the pole and cloth, then a
  // small margin, and at least a 44px target. flagBox is the geometry the
  // map draws, so the target cannot drift from the picture.
  function flagHitBox(flag) {
    var box = flagBox(flag);
    var pad = 8;
    var left = box.left - pad;
    var right = box.right + pad;
    var top = box.top - pad;
    var bottom = box.bottom + pad;
    var width = right - left;
    var height = bottom - top;
    if (width < 44) {
      var growX = (44 - width) / 2;
      left -= growX;
      right += growX;
    }
    if (height < 44) {
      var growY = (44 - height) / 2;
      top -= growY;
      bottom += growY;
    }
    return { left: left, right: right, top: top, bottom: bottom };
  }
  function flagContains(flag, x, y) {
    if (!flag || !isFinite(x) || !isFinite(y)) return false;
    var box = flagHitBox(flag);
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }
  function flagDistance(flag, x, y) {
    var box = flagBox(flag);
    var dx = x < box.left ? box.left - x : (x > box.right ? x - box.right : 0);
    var dy = y < box.top ? box.top - y : (y > box.bottom ? y - box.bottom : 0);
    return Math.hypot(dx, dy);
  }
  // Which way a cone's number sits. Cone 1 is behind the first lap. Every
  // other cone, including the final cone, is on the incoming side of the
  // first lap that reaches it. The vector points from the cone toward the number.
  function labelDirs(points) {
    var dirs = {};
    var list = points || [];
    if (list.length < 2) return dirs;
    var opening = unitVec(list[1].x - list[0].x, list[1].y - list[0].y);
    dirs[list[0].n] = { x: -opening.x, y: -opening.y };
    var i;
    for (i = 1; i < list.length; i++) {
      var cone = list[i];
      if (dirs[cone.n]) continue;
      var incoming = unitVec(cone.x - list[i - 1].x, cone.y - list[i - 1].y);
      dirs[cone.n] = { x: -incoming.x, y: -incoming.y };
    }
    return dirs;
  }
  // The number is centered on that line, the same 3px past the cone edge.
  function coneLabelAt(anchor, dir, textWidth) {
    var toward = dir && isFinite(dir.x) && isFinite(dir.y) ? unitVec(dir.x, dir.y) : { x: 1, y: 0 };
    var textW = textWidth > 0 ? textWidth : 8;
    var textH = 14;
    var back = textW / 2 * Math.abs(toward.x) + textH / 2 * Math.abs(toward.y);
    var reach = coneSupport(toward) + 3 + back;
    return {
      x: anchor.x + toward.x * reach,
      y: anchor.y + toward.y * reach,
      align: 'center'
    };
  }
  // How far the cone triangle reaches from its anchor along a unit direction.
  function coneSupport(dir) {
    var verts = [
      { x: 0, y: -CONE_TIP },
      { x: -CONE_HALF, y: CONE_BASE },
      { x: CONE_HALF, y: CONE_BASE }
    ];
    var best = 0;
    var i;
    for (i = 0; i < verts.length; i++) {
      var d = verts[i].x * dir.x + verts[i].y * dir.y;
      if (d > best) best = d;
    }
    return best;
  }
  // Screen points, y growing downward. 'right' means the runner stands on
  // the right of cone 1, so the cone is on the runner's left.
  function runnerPlan(points, startSide, choices, squareSize) {
    var list = points || [];
    var side = startSide === 'left' ? 'left' : 'right';
    var empty = { lane: [], turns: [], start: null, finish: null, arrow: null, startFlag: null, finishFlag: null };
    if (list.length < 2) return empty;
    var dirs = [];
    var i;
    for (i = 0; i < list.length - 1; i++) dirs.push(unitVec(list[i + 1].x - list[i].x, list[i + 1].y - list[i].y));
    var turns = [];
    for (i = 1; i < list.length - 1; i++) {
      var info = turnBetween(list[i - 1], list[i], list[i + 1]);
      var pick = choices && choices[i];
      var kind = info.natural;
      // A turn the coach picked in the Turn sheet is drawn as picked.
      if (pick === 'left' || pick === 'right' || pick === 'back') kind = pick;
      turns[i] = { kind: kind, degrees: info.degrees, natural: info.natural };
    }
    var square = finite(squareSize) && squareSize > 0 ? squareSize : 24;
    var laneVec = startPerp(dirs[0], side);
    var lane = { x: laneVec.x * 15, y: laneVec.y * 15 };
    var pts = [];
    var legs = [];
    function push(p) {
      var prev = pts[pts.length - 1];
      if (prev && Math.hypot(prev.x - p.x, prev.y - p.y) < 0.4) return;
      var spot = { x: p.x, y: p.y };
      pts.push(spot);
      if (legs.length) legs[legs.length - 1].push(spot);
    }
    // Placement: docs/speed-skills-map-rules.md
    // The route still begins one square straight back. The resting dot is also
    // one square to the start side (right start = runner's right = first turn
    // left; an eastward lap then sits one square down). Diagonal from cone 1.
    var routeStart = {
      x: list[0].x - dirs[0].x * square,
      y: list[0].y - dirs[0].y * square
    };
    var sideVec = startPerp(dirs[0], side);
    var start = {
      x: routeStart.x + sideVec.x * square,
      y: routeStart.y + sideVec.y * square
    };
    var lastCone = list[list.length - 1];
    var finDir = dirs[dirs.length - 1];
    var routeFinish = {
      x: lastCone.x + finDir.x * square,
      y: lastCone.y + finDir.y * square
    };
    var finish = routeFinish;
    var lead0 = Math.max(14, coneSupport(dirs[0]) + 8);
    function inBase(p, cone) {
      return segmentHitsLowerHalf(p, p, cone);
    }
    function pushClear(p, cone) {
      var prev = pts[pts.length - 1];
      if (prev && cone && segmentHitsLowerHalf(prev, p, cone)) {
        var tip = { x: cone.x, y: cone.y - CONE_TIP - 1 };
        if (!inBase(prev, cone) && !segmentHitsLowerHalf(prev, tip, cone)) push(tip);
        if (!segmentHitsLowerHalf(pts[pts.length - 1], p, cone)) push(p);
        return;
      }
      push(p);
    }
    if (inBase(routeStart, list[0])) push({ x: list[0].x, y: list[0].y - CONE_TIP - 1 });
    else push(routeStart);
    for (i = 0; i < dirs.length; i++) {
      legs.push(pts.length ? [pts[pts.length - 1]] : []);
      var dir = dirs[i];
      if (i === 0) {
        var gate0 = square > lead0 + 0.5 ? lead0 : square;
        var gate = {
          x: list[0].x - dirs[0].x * gate0,
          y: list[0].y - dirs[0].y * gate0
        };
        if (square > lead0 + 0.5) pushClear(gate, list[0]);
        pushClear({ x: gate.x + lane.x, y: gate.y + lane.y }, list[0]);
        pushClear({ x: list[0].x + lane.x, y: list[0].y + lane.y }, list[0]);
      }
      var cone = list[i + 1];
      var at = { x: cone.x + lane.x, y: cone.y + lane.y };
      var turn = turns[i + 1];
      var nextDir = dirs[i + 1];
      var reversalDot = nextDir ? dir.x * nextDir.x + dir.y * nextDir.y : 1;
      var around180 = !!(turn && (turn.kind === 'left' || turn.kind === 'right') && reversalDot < -0.999);
      var radius = 15;
      var entryUnit = null;
      var exitUnit = null;
      var entryLane = null;
      var endLane = null;
      var onEntry = true;
      if (around180) {
        entryUnit = turn.kind === 'left' ? rightPerp(dir) : leftPerp(dir);
        exitUnit = turn.kind === 'left' ? rightPerp(nextDir) : leftPerp(nextDir);
        entryLane = { x: entryUnit.x * radius, y: entryUnit.y * radius };
        endLane = { x: exitUnit.x * radius, y: exitUnit.y * radius };
        var laneLen = Math.hypot(lane.x, lane.y) || 1;
        onEntry = (lane.x * entryUnit.x + lane.y * entryUnit.y) > 0.5 * laneLen;
      }
      // A 180° Around turn that must change sides crosses diagonally on the
      // way up, so do not first run beside the cone on the old side.
      if (!(around180 && !onEntry)) push(at);
      if (!turn) {
        var leadN = Math.max(14, coneSupport(dir) + 8);
        var past = Math.min(leadN, square);
        pushClear({ x: at.x + dir.x * past, y: at.y + dir.y * past }, cone);
        pushClear({ x: cone.x + dir.x * past, y: cone.y + dir.y * past }, cone);
        if (square > leadN + 0.5) pushClear(routeFinish, cone);
        // Finish side: start on the right of a left first turn (and the reverse).
        // A left turn leaves the runner on the right of the new heading, a right
        // turn leaves them on the left, and a 180 flips that hand.
        var hand = side;
        var k;
        for (k = 1; k < list.length - 1; k++) {
          var corner = turns[k];
          if (!corner) continue;
          if (corner.kind === 'back') hand = hand === 'left' ? 'right' : 'left';
          else if (corner.kind === 'left') hand = 'right';
          else if (corner.kind === 'right') hand = 'left';
        }
        var finishSide = startPerp(finDir, hand);
        finish = {
          x: routeFinish.x + finishSide.x * square,
          y: routeFinish.y + finishSide.y * square
        };
        break;
      }
      if (turn.kind === 'back') {
        push({ x: at.x + dir.x * 10, y: at.y + dir.y * 10 });
        continue;
      }
      if (around180) {
        // 180° around the cone, on the coach's chosen side.
        // Left keeps the cone on the runner's left: enter on rightPerp(dir),
        // pass the far side (+dir), exit on rightPerp(nextDir).
        // Right keeps the cone on the runner's right: enter on leftPerp(dir),
        // pass the far side, exit on leftPerp(nextDir).
        if (!onEntry) {
          // Cross diagonally from the previous point on the way up to the
          // entry side, then loop around the far side. Do not step backward.
          var entryAt = { x: cone.x + entryLane.x, y: cone.y + entryLane.y };
          var fromPt = pts[pts.length - 1];
          var prevCone = list[i];
          function hitsEither(a, b) {
            if (!a || !b) return false;
            return (prevCone && segmentHitsLowerHalf(a, b, prevCone)) || segmentHitsLowerHalf(a, b, cone);
          }
          function pathClear(path) {
            var n;
            for (n = 1; n < path.length; n++) if (hitsEither(path[n - 1], path[n])) return false;
            return true;
          }
          var chosen = null;
          if (fromPt && pathClear([fromPt, entryAt])) {
            chosen = [entryAt];
          } else if (fromPt && prevCone) {
            var legLen = Math.hypot(cone.x - prevCone.x, cone.y - prevCone.y);
            var best = null;
            var trial;
            for (trial = 1; trial <= 8; trial++) {
              var along = legLen * trial / 9;
              var sideA = {
                x: prevCone.x + dir.x * along + lane.x,
                y: prevCone.y + dir.y * along + lane.y
              };
              var sideB = {
                x: prevCone.x + dir.x * along + entryLane.x,
                y: prevCone.y + dir.y * along + entryLane.y
              };
              var path = [fromPt, sideA, sideB, entryAt];
              if (pathClear(path)) { best = [sideA, sideB, entryAt]; break; }
            }
            chosen = best;
          }
          if (!chosen) {
            // Short leg: neither the diagonal nor a crossing between the cones
            // clears both bases. Go forward past the turn cone on the incoming
            // side, cross beyond its tip, and come back to the entry side.
            var past = radius + 8;
            chosen = [
              { x: cone.x + lane.x, y: cone.y + lane.y },
              { x: cone.x + dir.x * past + lane.x, y: cone.y + dir.y * past + lane.y },
              { x: cone.x + dir.x * past + entryLane.x, y: cone.y + dir.y * past + entryLane.y },
              entryAt
            ];
          }
          var ci;
          for (ci = 0; ci < chosen.length; ci++) push(chosen[ci]);
        }
        var fromAngR = Math.atan2(entryLane.y, entryLane.x);
        var toAngR = Math.atan2(endLane.y, endLane.x);
        function normSweep(a) {
          while (a > Math.PI) a -= Math.PI * 2;
          while (a <= -Math.PI) a += Math.PI * 2;
          return a;
        }
        // Screen y grows downward, so a left turn decreases atan2 and a
        // right turn increases it. Both pass through the far side (+dir).
        var total = normSweep(toAngR - fromAngR);
        if (turn.kind === 'left' && total > 0) total -= Math.PI * 2;
        if (turn.kind === 'right' && total < 0) total += Math.PI * 2;
        var stepsR = Math.max(6, Math.ceil(Math.abs(total) / (Math.PI / 8)));
        var sr;
        for (sr = 1; sr <= stepsR; sr++) {
          var angR = fromAngR + total * (sr / stepsR);
          push({ x: cone.x + Math.cos(angR) * radius, y: cone.y + Math.sin(angR) * radius });
        }
        lane = endLane;
        continue;
      }
      var nextUnit = turn.kind === 'left' ? rightPerp(nextDir) : leftPerp(nextDir);
      var nextLane = { x: nextUnit.x * 15, y: nextUnit.y * 15 };
      var fromAng = Math.atan2(lane.y, lane.x);
      var toAng = Math.atan2(nextLane.y, nextLane.x);
      var sweep = toAng - fromAng;
      while (sweep > Math.PI) sweep -= Math.PI * 2;
      while (sweep < -Math.PI) sweep += Math.PI * 2;
      var steps = Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 8)));
      var s;
      for (s = 1; s <= steps; s++) {
        var ang = fromAng + sweep * (s / steps);
        push({ x: cone.x + Math.cos(ang) * 15, y: cone.y + Math.sin(ang) * 15 });
      }
      lane = nextLane;
    }
    // Playback starts on the resting start dot and ends on the resting finish
    // dot. If the straight join would cross a cone base, step away from that
    // cone first so the run stays off the base.
    function samePoint(a, b) {
      return a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.4;
    }
    // A waypoint on the way from `from` to `to`, never past `to`. Stepping
    // away from `to` would run the dot beyond the finish and then back.
    function hopOff(from, to) {
      return joinWaypoint(from, to, list);
    }
    if (legs.length && legs[0].length) {
      if (!samePoint(legs[0][0], start)) {
        var hopIn = hopOff(start, legs[0][0]);
        if (hopIn) {
          legs[0].unshift(hopIn);
          pts.unshift(hopIn);
        }
        legs[0].unshift({ x: start.x, y: start.y });
        pts.unshift({ x: start.x, y: start.y });
      }
      var tail = legs[legs.length - 1];
      if (tail.length && !samePoint(tail[tail.length - 1], finish)) {
        var hopOut = hopOff(tail[tail.length - 1], finish);
        if (hopOut) {
          tail.push(hopOut);
          pts.push(hopOut);
        }
        tail.push({ x: finish.x, y: finish.y });
        pts.push({ x: finish.x, y: finish.y });
      }
    }
    // Pole base is half a grid square past the dot's border, on the run line.
    // The pole stands upright. The cloth hangs to the side, away from the
    // dot when the two sides differ, and away from cone 1 when they do not,
    // so cone 1's number is not covered. The dot may still overlap the flag;
    // that overlap is left as drawn.
    function lineFlag(center, dir, sign, kind) {
      var alongX = dir.x * sign;
      var alongY = dir.y * sign;
      var reach = DOT_R + square * 0.5;
      var x = center.x + alongX * reach;
      var y = center.y + alongY * reach;
      var ax = 0;
      var ay = -1;
      var cloth = iconSize();
      function clothCenter(fly, target) {
        var px = -ay * fly;
        var py = ax * fly;
        return {
          x: x + ax * cloth * 0.75 + px * cloth * 0.5,
          y: y + ay * cloth * 0.75 + py * cloth * 0.5,
          tx: target.x,
          ty: target.y
        };
      }
      function apart(fly, target) {
        var c = clothCenter(fly, target);
        return Math.hypot(c.x - c.tx, c.y - c.ty);
      }
      var rightOfDot = apart(1, center);
      var leftOfDot = apart(-1, center);
      var fly;
      if (Math.abs(rightOfDot - leftOfDot) > 0.5) {
        fly = rightOfDot > leftOfDot ? 1 : -1;
      } else {
        var cone1 = list[0];
        fly = apart(1, cone1) >= apart(-1, cone1) ? 1 : -1;
      }
      return {
        x: x,
        y: y,
        ax: ax,
        ay: ay,
        px: alongX,
        py: alongY,
        pennant: fly,
        side: fly,
        kind: kind,
        square: cloth
      };
    }
    var startFoot = lineFlag(start, dirs[0], -1, 'start');
    var finishFoot = lineFlag(finish, finDir, 1, 'finish');
    var finishPerp = finDir;
    var arrowFrom = { x: start.x + dirs[0].x * 8, y: start.y + dirs[0].y * 8 };
    return {
      lane: pts,
      legs: legs,
      turns: turns,
      start: start,
      finish: finish,
      square: square,
      startFlag: startFoot,
      finishDir: finDir,
      finishPerp: finishPerp,
      finishFlag: finishFoot,
      arrow: { a: arrowFrom, b: { x: arrowFrom.x + dirs[0].x * 22, y: arrowFrom.y + dirs[0].y * 22 } }
    };
  }


  var SNAP_STEP_DEG = 7.5;

  function coneByNumberSafe(cones, n) {
    var list = cones || [];
    var i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].n === n) return list[i];
    return null;
  }

  function pathNumbers(segments) {
    var list = segments || [];
    if (!list.length) return [];
    var nums = [list[0].from];
    var i;
    for (i = 0; i < list.length; i++) nums.push(list[i].to);
    return nums;
  }

  function headingRad(from, to) {
    return Math.atan2(to.y - from.y, to.x - from.x);
  }

  function snapSignedDegrees(deg) {
    var sign = deg < 0 ? -1 : 1;
    return sign * Math.round(Math.abs(deg) / SNAP_STEP_DEG) * SNAP_STEP_DEG;
  }

  function normDeg(deg) {
    var d = deg;
    while (d > 180) d -= 360;
    while (d <= -180) d += 360;
    return d;
  }

  // Longest distance from anchor along (ux, uy) that stays inside the field,
  // capped at wanted. Keeps the ray direction, so a snapped angle is not skewed.
  function reachInside(anchor, ux, uy, wanted) {
    var box = bounds();
    var tMax = wanted;
    if (!(tMax > 0) || !finite(tMax)) return 0;
    if (ux > 1e-12) tMax = Math.min(tMax, (box.maxX - anchor.x) / ux);
    else if (ux < -1e-12) tMax = Math.min(tMax, (box.minX - anchor.x) / ux);
    else if (anchor.x < box.minX - EDGE || anchor.x > box.maxX + EDGE) return 0;
    if (uy > 1e-12) tMax = Math.min(tMax, (box.maxY - anchor.y) / uy);
    else if (uy < -1e-12) tMax = Math.min(tMax, (box.minY - anchor.y) / uy);
    else if (anchor.y < box.minY - EDGE || anchor.y > box.maxY + EDGE) return 0;
    if (!finite(tMax) || tMax < 0) return 0;
    return tMax;
  }

  function clampSpot(x, y) {
    var box = bounds();
    var cx = Math.min(box.maxX, Math.max(box.minX, x));
    var cy = Math.min(box.maxY, Math.max(box.minY, y));
    return { x: round6(cx), y: round6(cy) };
  }

  // Place `point` on the ray from `anchor` whose heading is the nearest 7.5°
  // step away from `referenceDeg` (degrees). Keeps the distance from anchor
  // to point, shortened along that ray if the field edge is in the way.
  function snapAround(anchor, point, referenceDeg) {
    if (!anchor || !point || !finite(anchor.x) || !finite(anchor.y) || !finite(point.x) || !finite(point.y)) {
      return point && finite(point.x) && finite(point.y) ? clampSpot(point.x, point.y) : null;
    }
    var dx = point.x - anchor.x;
    var dy = point.y - anchor.y;
    var dist = Math.hypot(dx, dy);
    if (!(dist > 1e-9)) return clampSpot(point.x, point.y);
    var heading = Math.atan2(dy, dx) * 180 / Math.PI;
    var rel = normDeg(heading - referenceDeg);
    var snapped = referenceDeg + snapSignedDegrees(rel);
    var rad = snapped * Math.PI / 180;
    var ux = Math.cos(rad);
    var uy = Math.sin(rad);
    var reach = reachInside(anchor, ux, uy, dist);
    return { x: round6(anchor.x + ux * reach), y: round6(anchor.y + uy * reach) };
  }

  function incomingReferenceDeg(cones, nums, anchorIndex) {
    // Heading of the segment that arrives at nums[anchorIndex], or the field
    // +x axis when that cone is the start of the path.
    if (anchorIndex <= 0) return 0;
    var prev = coneByNumberSafe(cones, nums[anchorIndex - 1]);
    var anchor = coneByNumberSafe(cones, nums[anchorIndex]);
    if (!prev || !anchor) return 0;
    if (prev.x === anchor.x && prev.y === anchor.y) return 0;
    return headingRad(prev, anchor) * 180 / Math.PI;
  }

  // Snap a cone being dropped (movingN omitted) or dragged (movingN set)
  // onto the nearest 7.5° turn. Cone 2, and the first segment, snap to the
  // field axis. Later cones snap the turn at the cone the segment leaves.
  function snapConeSpot(cones, segments, point, movingN) {
    var list = cones || [];
    var segs = segments || [];
    if (!point || !finite(point.x) || !finite(point.y)) return point;
    if (movingN == null) {
      if (!list.length) return clampSpot(point.x, point.y);
      var fromN = segs.length ? segs[segs.length - 1].to : list[0].n;
      var anchor = coneByNumberSafe(list, fromN);
      if (!anchor) return clampSpot(point.x, point.y);
      var nums = pathNumbers(segs);
      var anchorIndex = 0;
      if (nums.length) {
        var k;
        for (k = nums.length - 1; k >= 0; k--) {
          if (nums[k] === fromN) { anchorIndex = k; break; }
        }
      }
      var ref = nums.length ? incomingReferenceDeg(list, nums, anchorIndex) : 0;
      return snapAround(anchor, point, ref);
    }
    var path = pathNumbers(segs);
    if (!path.length) {
      if (list.length >= 2 && list[0].n !== movingN) {
        var other = list[0];
        return snapAround(other, point, 0);
      }
      if (list.length >= 2 && list[0].n === movingN) {
        var second = null;
        var j;
        for (j = 0; j < list.length; j++) if (list[j].n !== movingN) { second = list[j]; break; }
        if (second) return snapAround(second, point, 0);
      }
      return clampSpot(point.x, point.y);
    }
    var endIndex = path.length - 1;
    if (path[endIndex] === movingN && endIndex >= 1) {
      var prevEnd = coneByNumberSafe(list, path[endIndex - 1]);
      if (!prevEnd) return clampSpot(point.x, point.y);
      return snapAround(prevEnd, point, incomingReferenceDeg(list, path, endIndex - 1));
    }
    if (path[0] === movingN && path.length >= 2) {
      var next = coneByNumberSafe(list, path[1]);
      if (!next) return clampSpot(point.x, point.y);
      // Keep the first segment on a 7.5° field-axis heading by moving the
      // start cone along the ray from the next cone.
      return snapAround(next, point, 0);
    }
    var mid = -1;
    var m;
    for (m = 1; m < path.length - 1; m++) {
      if (path[m] === movingN) { mid = m; break; }
    }
    if (mid > 0) {
      var before = coneByNumberSafe(list, path[mid - 1]);
      if (!before) return clampSpot(point.x, point.y);
      return snapAround(before, point, incomingReferenceDeg(list, path, mid - 1));
    }
    return clampSpot(point.x, point.y);
  }

  var FLAG_RADIUS = 2;

  function roundFlag(value) {
    if (!finite(value)) return 0;
    var n = Math.round(value * 1e6) / 1e6;
    return n === 0 ? 0 : n;
  }
  // Clamp a manual flag offset to radius 2, round to 6 decimals, and
  // normalize -0 to 0. Zero offsets stay { dx: 0, dy: 0 } here; callers
  // omit them from saved data.
  function clampFlagOffset(dx, dy) {
    var x = finite(dx) ? dx : 0;
    var y = finite(dy) ? dy : 0;
    var r = Math.hypot(x, y);
    if (r > FLAG_RADIUS && r > 0) {
      x = x * FLAG_RADIUS / r;
      y = y * FLAG_RADIUS / r;
    }
    x = roundFlag(x);
    y = roundFlag(y);
    r = Math.hypot(x, y);
    if (r > FLAG_RADIUS && r > 0) {
      x = roundFlag(x * FLAG_RADIUS / r);
      y = roundFlag(y * FLAG_RADIUS / r);
    }
    return { dx: x, dy: y };
  }
  function cloneFlagOffset(off) {
    if (!off || typeof off !== 'object') return null;
    var packed = clampFlagOffset(off.dx, off.dy);
    if (packed.dx === 0 && packed.dy === 0) return null;
    return { dx: packed.dx, dy: packed.dy };
  }
  function rotateFlagOffset(off, direction) {
    var src = cloneFlagOffset(off);
    if (!src) return null;
    // World y increases upward. Left is counter-clockwise, right is clockwise.
    if (direction === 'right') return cloneFlagOffset({ dx: src.dy, dy: -src.dx });
    return cloneFlagOffset({ dx: -src.dy, dy: src.dx });
  }
  // Reflect left/right across a leg axis. Blind dx = -dx is wrong once the
  // drill has been rotated, because the leg is no longer horizontal.
  function reflectFlagOffset(off, dir) {
    var src = cloneFlagOffset(off);
    if (!src) return null;
    if (!dir || !finite(dir.x) || !finite(dir.y)) return { dx: src.dx, dy: src.dy };
    var len = Math.hypot(dir.x, dir.y);
    if (!(len > 0)) return { dx: src.dx, dy: src.dy };
    var ux = dir.x / len;
    var uy = dir.y / len;
    var along = src.dx * ux + src.dy * uy;
    var acrossX = src.dx - along * ux;
    var acrossY = src.dy - along * uy;
    return cloneFlagOffset({ dx: along * ux - acrossX, dy: along * uy - acrossY });
  }
  function cloneFlagMark(flag) {
    if (!flag) return null;
    return {
      x: flag.x,
      y: flag.y,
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
  function shiftFlagMark(flag, off, squarePx, yDown) {
    var out = cloneFlagMark(flag);
    if (!out) return null;
    var packed = cloneFlagOffset(off);
    if (!packed) return out;
    var px = finite(squarePx) && squarePx > 0 ? squarePx : 1;
    out.x += packed.dx * px;
    out.y += (yDown ? -packed.dy : packed.dy) * px;
    return out;
  }
  // Apply saved start/finish offsets on a runner plan. Setup and Play/Run
  // both use this so a moved flag stays on the same relative spot.
  function applyFlagOffsets(plan, startOff, finishOff, squarePx, yDown) {
    if (!plan) return plan;
    var next = {};
    var key;
    for (key in plan) {
      if (Object.prototype.hasOwnProperty.call(plan, key)) next[key] = plan[key];
    }
    next.startFlagAnchor = cloneFlagMark(plan.startFlag);
    next.finishFlagAnchor = cloneFlagMark(plan.finishFlag);
    next.startFlag = shiftFlagMark(plan.startFlag, startOff, squarePx, yDown);
    next.finishFlag = shiftFlagMark(plan.finishFlag, finishOff, squarePx, yDown);
    return next;
  }
  function flagOffsetFromPoint(anchor, point, squarePx, yDown) {
    if (!anchor || !point || !finite(point.x) || !finite(point.y)) return { dx: 0, dy: 0 };
    var px = finite(squarePx) && squarePx > 0 ? squarePx : 1;
    var dx = (point.x - anchor.x) / px;
    var dy = (yDown ? (anchor.y - point.y) : (point.y - anchor.y)) / px;
    return clampFlagOffset(dx, dy);
  }
  function flagUnitYards(unit) {
    return unit === 'metric' ? (1 / METERS_PER_YARD) : 1;
  }

  var api = {
    GRID_LENGTH_YD: GRID_LENGTH_YD,
    GRID_WIDTH_YD: GRID_WIDTH_YD,
    LIMIT_LENGTH_YD: LIMIT_LENGTH_YD,
    LIMIT_WIDTH_YD: LIMIT_WIDTH_YD,
    INSET_LENGTH_YD: INSET_LENGTH_YD,
    INSET_WIDTH_YD: INSET_WIDTH_YD,
    METERS_PER_YARD: METERS_PER_YARD,
    FEET_PER_YARD: FEET_PER_YARD,
    convert: convert,
    toYards: toYards,
    fromYards: fromYards,
    grid: grid,
    coneLimit: coneLimit,
    bounds: bounds,
    inside: inside,
    yardsBetween: yardsBetween,
    distance: distance,
    turn: turn,
    turnsAlong: turnsAlong,
    scale: scale,
    toPixels: toPixels,
    turnSides: turnSides,
    sideOfRun: sideOfRun,
    startFromSegments: startFromSegments,
    editedName: editedName,
    annotateSegments: annotateSegments,
    mirrorCones: mirrorCones,
    layoutDrill: layoutDrill,
    fitDrill: fitDrill,
    rotateCones: rotateCones,
    coneShape: coneShape,
    iconSize: iconSize,
    coneCoversDot: coneCoversDot,
    markShape: markShape,
    DOT_R: DOT_R,
    routeCorner: routeCorner,
    routeLines: routeLines,
    segmentHitsLowerHalf: segmentHitsLowerHalf,
    joinWaypoint: joinWaypoint,
    startFlagAt: startFlagAt,
    flagHitsCone: flagHitsCone,
    flagBox: flagBox,
    flagHitBox: flagHitBox,
    flagContains: flagContains,
    flagDistance: flagDistance,
    coneLabelAt: coneLabelAt,
    labelDirs: labelDirs,
    runnerPlan: runnerPlan,
    turnBetween: turnBetween,
    snapConeSpot: snapConeSpot,
    paceWord: paceWord,
    coneNumbers: coneNumbers,
    nextConeChoice: nextConeChoice,
    defaultLapTo: defaultLapTo,
    setLapDestination: setLapDestination,
    appendLap: appendLap,
    deleteLap: deleteLap,
    pruneUnusedCones: pruneUnusedCones,
    cloneSeg: cloneSeg,
    eventIconOk: eventIconOk,
    normalizeEventSpots: normalizeEventSpots,
    placeEventSpot: placeEventSpot,
    dragEventSpot: dragEventSpot,
    eventLegFitsHurdle: eventLegFitsHurdle,
    fitEventSpots: fitEventSpots,
    pointOnConeSpan: pointOnConeSpan,
    coneSpanFromPoint: coneSpanFromPoint,
    coneSpanFraction: coneSpanFraction,
    copyEventFields: copyEventFields,
    hurdleView: hurdleView,
    snapHurdleHeading: snapHurdleHeading,
    ladderView: ladderView,
    snapLadderHeading: snapLadderHeading,
    headingFromDelta: headingFromDelta,
    legLength: legLength,
    pointOnLeg: pointOnLeg,
    projectOnLeg: projectOnLeg,
    clampEventT: clampEventT,
    HURDLE_H: 12.04,
    FLAG_RADIUS: FLAG_RADIUS,
    clampFlagOffset: clampFlagOffset,
    cloneFlagOffset: cloneFlagOffset,
    rotateFlagOffset: rotateFlagOffset,
    reflectFlagOffset: reflectFlagOffset,
    cloneFlagMark: cloneFlagMark,
    applyFlagOffsets: applyFlagOffsets,
    flagOffsetFromPoint: flagOffsetFromPoint,
    flagUnitYards: flagUnitYards
  };

  function paceWord(value) {
    return value === 'leg' ? 'leg' : 'lap';
  }
  function coneNumbers(cones) {
    var out = [];
    (cones || []).forEach(function (cone) {
      if (!cone || !finite(cone.n) || out.indexOf(cone.n) !== -1) return;
      out.push(cone.n);
    });
    out.sort(function (a, b) { return a - b; });
    return out;
  }
  function nextConeChoice(cones, start, preferred) {
    var nums = coneNumbers(cones);
    var i;
    if (preferred && preferred !== start) {
      for (i = 0; i < nums.length; i++) if (nums[i] === preferred) return preferred;
    }
    for (i = 0; i < nums.length; i++) if (nums[i] !== start) return nums[i];
    return 0;
  }
  function defaultLapTo(segments, cones) {
    var list = segments || [];
    if (!list.length) return 0;
    var start = list[list.length - 1].to;
    if (start !== 1 && coneNumbers(cones).indexOf(1) !== -1) return 1;
    var prev = list[list.length - 1].from;
    if (prev && prev !== start) return prev;
    return nextConeChoice(cones, start, 0);
  }
  function eventIconOk(value) {
    return value === 'hurdle' || value === 'agility_ladder' || value === 'agility_ladder_elevated';
  }

  function roundEventT(t) {
    return Math.round(t * 1e6) / 1e6;
  }
  function ceilEventT(t) {
    return Math.ceil(t * 1e6 - 1e-9) / 1e6;
  }
  function floorEventT(t) {
    return Math.floor(t * 1e6 + 1e-9) / 1e6;
  }
  // 2 m after the start cone and 2 m before the end cone. 1 m between hurdles.
  function eventEndBufferYards() {
    return toYards(2, 'm');
  }
  function eventSpacingYards() {
    return toYards(1, 'm');
  }
  // Hurdles only go on legs whose real cone-to-cone distance is at least 5 m.
  function eventMinLegYards() {
    return toYards(5, 'm');
  }
  function eventLegFitsHurdle(legYards) {
    return finite(legYards) && legYards >= eventMinLegYards() - 1e-9;
  }
  function eventEndBounds(legYards) {
    if (!eventLegFitsHurdle(legYards)) return null;
    var endT = eventEndBufferYards() / legYards;
    var lo = Math.max(0.001, endT);
    var hi = Math.min(0.999, 1 - endT);
    lo = ceilEventT(lo);
    hi = floorEventT(hi);
    if (lo > hi) return null;
    return { lo: lo, hi: hi, gapT: eventSpacingYards() / legYards };
  }
  function clampRoundedEventT(t, lo, hi) {
    var n = Number(t);
    if (!finite(n)) n = (lo + hi) / 2;
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    n = roundEventT(n);
    if (n < lo) n = ceilEventT(lo);
    if (n > hi) n = floorEventT(hi);
    return n;
  }
  // Place a new hurdle. Returns the next spot list, or null when the tap is rejected.
  function placeEventSpot(list, t, legYards) {
    var bounds = eventEndBounds(legYards);
    var spots = normalizeEventSpots(list);
    if (!bounds) return null;
    var next = clampRoundedEventT(t, bounds.lo, bounds.hi);
    var i;
    for (i = 0; i < spots.length; i++) {
      if (Math.abs(spots[i] - next) + 1e-9 < bounds.gapT) return null;
    }
    if (spots.length >= 20) return spots;
    spots.push(next);
    return spots;
  }
  // Drag one hurdle, staying 2 m from both ends and 1 m from its neighbors.
  // A neighbor saved at the same spot counts on one side only (by list order),
  // so older drills with overlapping or too-close hurdles can still be dragged apart.
  function dragEventSpot(list, index, t, legYards) {
    var spots = Array.isArray(list) ? list.map(function (item) { return Number(item); }) : [];
    if (index < 0 || index >= spots.length) return spots;
    var bounds = eventEndBounds(legYards);
    if (!bounds) return spots;
    var current = spots[index];
    var prev = null;
    var next = null;
    var i;
    for (i = 0; i < spots.length; i++) {
      if (i === index || !finite(spots[i])) continue;
      var before = spots[i] < current - 1e-12 || (Math.abs(spots[i] - current) <= 1e-12 && i < index);
      if (before) {
        if (prev == null || spots[i] > prev) prev = spots[i];
      } else if (next == null || spots[i] < next) next = spots[i];
    }
    var lo = bounds.lo;
    var hi = bounds.hi;
    if (prev != null) lo = Math.max(lo, ceilEventT(prev + bounds.gapT));
    if (next != null) hi = Math.min(hi, floorEventT(next - bounds.gapT));
    if (lo > hi + 1e-12) {
      // Boxed in by hurdles that are already too close: still let this hurdle
      // move, but check every other hurdle. A neighbor that was at least 1 m
      // away must stay at least 1 m away, and a neighbor that was already
      // closer than 1 m must not get any closer.
      var want = clampRoundedEventT(t, bounds.lo, bounds.hi);
      var ok = true;
      for (i = 0; i < spots.length; i++) {
        if (i === index || !finite(spots[i])) continue;
        var was = Math.abs(spots[i] - current);
        var now = Math.abs(spots[i] - want);
        if (was + 1e-9 >= bounds.gapT) {
          if (now + 1e-9 < bounds.gapT) ok = false;
        } else if (now + 1e-9 < was) ok = false;
      }
      if (ok) spots[index] = want;
      return spots;
    }
    spots[index] = clampRoundedEventT(t, lo, hi);
    return spots;
  }

  // Remove hurdles that no longer fit after a leg is shortened.
  // Under 5 m: every hurdle on the leg goes. Otherwise keep hurdles, in running
  // order, that sit between 2 m past the start cone and 2 m before the end cone
  // and at least 1 m after the last kept hurdle.
  function fitEventSpots(list, legYards) {
    var spots = normalizeEventSpots(list);
    if (!spots.length) return { spots: spots, removed: 0 };
    var bounds = eventEndBounds(legYards);
    if (!bounds) return { spots: [], removed: spots.length };
    var order = spots.map(function (t, i) { return { t: t, i: i }; });
    order.sort(function (a, b) { return a.t - b.t || a.i - b.i; });
    var keep = [];
    var last = null;
    var removed = 0;
    order.forEach(function (item) {
      var ok = item.t >= bounds.lo - 1e-9 && item.t <= bounds.hi + 1e-9;
      if (ok && last != null && item.t - last + 1e-9 < bounds.gapT) ok = false;
      if (ok) {
        keep[item.i] = true;
        last = item.t;
      } else removed++;
    });
    return {
      spots: spots.filter(function (_, i) { return keep[i]; }),
      removed: removed
    };
  }

  // Where a point sits along the straight line from cone A to cone B, as a
  // fraction of the cone-to-cone distance (0 at A, 1 at B). Uses the same
  // coordinates for the cones and the point, so zoom and units do not matter.
  function coneSpanFraction(coneA, coneB, p) {
    if (!coneA || !coneB || !p) return null;
    var dx = coneB.x - coneA.x;
    var dy = coneB.y - coneA.y;
    var len2 = dx * dx + dy * dy;
    if (!(len2 > 0)) return null;
    return ((p.x - coneA.x) * dx + (p.y - coneA.y) * dy) / len2;
  }
  // Point on the runner's leg path that is level with fraction t of the
  // cone-to-cone span. Walks the path in running order and takes the first
  // crossing, which is the stretch between the two cones, never the start or
  // finish extension or the arc around a turn.
  function pointOnConeSpan(leg, coneA, coneB, t) {
    var list = leg || [];
    if (list.length < 2) return null;
    var want = Number(t);
    if (!finite(want)) want = 0.5;
    var best = null;
    var i;
    for (i = 1; i < list.length; i++) {
      var p0 = list[i - 1];
      var p1 = list[i];
      if (!p0 || !p1) continue;
      var f0 = coneSpanFraction(coneA, coneB, p0);
      var f1 = coneSpanFraction(coneA, coneB, p1);
      if (f0 == null || f1 == null) return pointOnLeg(list, want);
      var d0 = Math.abs(f0 - want);
      var d1 = Math.abs(f1 - want);
      if (!best || d0 < best.d) best = { d: d0, x: p0.x, y: p0.y, heading: headingFromDelta(p1.x - p0.x, p1.y - p0.y) };
      if (d1 < best.d) best = { d: d1, x: p1.x, y: p1.y, heading: headingFromDelta(p1.x - p0.x, p1.y - p0.y) };
      if (want < Math.min(f0, f1) - 1e-9 || want > Math.max(f0, f1) + 1e-9) continue;
      var denom = f1 - f0;
      var u = Math.abs(denom) < 1e-12 ? 0 : (want - f0) / denom;
      if (u < 0) u = 0;
      if (u > 1) u = 1;
      return {
        x: p0.x + (p1.x - p0.x) * u,
        y: p0.y + (p1.y - p0.y) * u,
        heading: headingFromDelta(p1.x - p0.x, p1.y - p0.y),
        t: want
      };
    }
    if (!best) return null;
    return { x: best.x, y: best.y, heading: best.heading, t: want };
  }
  // Fraction of the cone-to-cone span level with the point on the leg path
  // closest to (x, y). dist is the distance from (x, y) to that path point.
  // drawnDist is the distance from (x, y) to where a hurdle with that fraction
  // is drawn, which is the first crossing of the runner line. On a later
  // stretch that loops back, such as the arc of an around turn, the two differ,
  // so a tap there is not treated as a tap on the stretch between the cones.
  function coneSpanFromPoint(leg, coneA, coneB, x, y) {
    var hit = projectOnLeg(leg, x, y);
    if (!hit) return null;
    var f = coneSpanFraction(coneA, coneB, hit);
    if (f == null) f = hit.t;
    var drawn = pointOnConeSpan(leg, coneA, coneB, f);
    var drawnDist = drawn ? Math.hypot(x - drawn.x, y - drawn.y) : hit.dist;
    // True when the closest path point is on a later stretch, not where the
    // hurdle would be drawn. Pixel offsets of the runner line are fixed, so a
    // small tolerance separates the same stretch from a stretch that loops back.
    var offStretch = !!(drawn && Math.hypot(hit.x - drawn.x, hit.y - drawn.y) > 4);
    return { t: f, dist: hit.dist, drawnDist: drawnDist, offStretch: offStretch, x: hit.x, y: hit.y };
  }

  function normalizeEventSpots(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    var i;
    for (i = 0; i < list.length && out.length < 20; i++) {
      var t = Number(list[i]);
      if (!finite(t)) continue;
      if (t < 0.001) t = 0.001;
      if (t > 0.999) t = 0.999;
      // private.drill_num() accepts at most 6 decimal places.
      t = Math.round(t * 1e6) / 1e6;
      out.push(t);
    }
    return out;
  }
  // Copy optional event icon and spots. Omit both keys when the icon is
  // cleared so a save still passes public.drills_guard().
  function copyEventFields(seg, saved) {
    if (!saved) return saved;
    var icon = seg && seg.eventIcon;
    var spots = normalizeEventSpots(seg && seg.eventSpots);
    delete saved.eventIcon;
    delete saved.eventSpots;
    if (!eventIconOk(icon)) return saved;
    saved.eventIcon = icon;
    // Ladders sit at the center of the leg, so they never keep hurdle spots.
    if (icon === 'hurdle' && spots.length) saved.eventSpots = spots;
    return saved;
  }
  function cloneSeg(seg) {
    var copy = {};
    Object.keys(seg || {}).forEach(function (key) { copy[key] = seg[key]; });
    if (Array.isArray(copy.eventSpots)) copy.eventSpots = copy.eventSpots.slice();
    copyEventFields(copy, copy);
    return copy;
  }

  var HURDLE_W = 14.4;
  var HURDLE_OV_A = 2.0;
  var HURDLE_OV_B = 1.6;
  var HURDLE_H = 12.04;
  var HURDLE_FA = 3.5;
  var HURDLE_FB = 3.1;
  var HURDLE_K = 0.48;
  var HURDLE_KY = 0.52;

  function hurdleGround(s, f, deg) {
    var t = deg * Math.PI / 180;
    return [-s * Math.sin(t) - f * Math.cos(t),
             s * Math.cos(t) - f * Math.sin(t)];
  }
  function hurdleProject(s, f, z, deg) {
    var t = deg * Math.PI / 180;
    var g = hurdleGround(s, f, deg);
    return {
      sx: g[0] - HURDLE_K * s * Math.cos(t),
      sy: g[1] * HURDLE_KY - z,
      gy: g[1]
    };
  }
  function snapHurdleHeading(deg) {
    var n = Number(deg);
    if (!finite(n)) n = 0;
    var wrapped = ((n % 360) + 360) % 360;
    return (Math.round(wrapped / 22.5) % 16) * 22.5;
  }
  // Screen y grows downward. 0° is running right, 90° is running down.
  function headingFromDelta(dx, dy) {
    if (!finite(dx) || !finite(dy) || (dx === 0 && dy === 0)) return 0;
    var deg = Math.atan2(dy, dx) * 180 / Math.PI;
    if (deg < 0) deg += 360;
    return deg;
  }
  // 16 upright views. deg is the snapped heading (i * 22.5).
  // Posts stay vertical. Feet point toward the approach side.
  function hurdleView(deg) {
    var heading = snapHurdleHeading(deg);
    var a = -HURDLE_W / 2;
    var b = HURDLE_W / 2;
    var seg = {
      bar: [hurdleProject(a - HURDLE_OV_A, 0, HURDLE_H, heading), hurdleProject(b + HURDLE_OV_B, 0, HURDLE_H, heading), 2.2],
      postA: [hurdleProject(a, 0, HURDLE_H, heading), hurdleProject(a, 0, 0, heading), 1.8],
      footA: [hurdleProject(a, 0, 0, heading), hurdleProject(a, HURDLE_FA, 0, heading), 1.8],
      postB: [hurdleProject(b, 0, HURDLE_H, heading), hurdleProject(b, 0, 0, heading), 1.8],
      footB: [hurdleProject(b, 0, 0, heading), hurdleProject(b, HURDLE_FB, 0, heading), 1.8]
    };
    var gyA = seg.postA[1].gy;
    var gyB = seg.postB[1].gy;
    var far = gyA < gyB ? 'A' : 'B';
    var near = far === 'A' ? 'B' : 'A';
    var order = ['post' + far, 'foot' + far, 'post' + near, 'foot' + near, 'bar'];
    return order.map(function (name) { return seg[name]; });
  }

  // Approved agility-ladder views. Geometry matches the 32×32 icon at 0°
  // (rails x 3..24) and the 22.5° direction set. 180°–337.5° reuse 0°–157.5°.
  var LADDER_LEN = 21.0;
  var LADDER_A_SHEAR = 5.0;
  var LADDER_B_ACROSS = 5.0;
  var LADDER_RUNGS = 4;
  var LADDER_SW_RAIL = 2.0;
  var LADDER_SW_RUNG = 1.8;
  var LADDER_FILL = '#cbd5e1';

  function snapLadderHeading(deg) {
    var n = Number(deg);
    if (!finite(n)) n = 0;
    var wrapped = ((n % 360) + 360) % 360;
    var snapped = (Math.round(wrapped / 22.5) % 16) * 22.5;
    return snapped % 180;
  }
  function ladderPoint(x, y) {
    return { x: x, y: y };
  }
  // Ground-position corners and rungs, centered on the origin.
  // Screen y grows downward, matching headingFromDelta.
  function ladderView(deg) {
    var heading = snapLadderHeading(deg);
    var t = heading * Math.PI / 180;
    var rx = Math.cos(t);
    var ry = Math.sin(t);
    var nx = Math.sin(t);
    var ny = -Math.cos(t);
    var dx = LADDER_A_SHEAR * rx + LADDER_B_ACROSS * nx;
    var dy = LADDER_A_SHEAR * ry + LADDER_B_ACROSS * ny;
    var c0 = ladderPoint(-LADDER_LEN / 2 * rx - dx / 2, -LADDER_LEN / 2 * ry - dy / 2);
    var c1 = ladderPoint(LADDER_LEN / 2 * rx - dx / 2, LADDER_LEN / 2 * ry - dy / 2);
    var c2 = ladderPoint(LADDER_LEN / 2 * rx + dx / 2, LADDER_LEN / 2 * ry + dy / 2);
    var c3 = ladderPoint(-LADDER_LEN / 2 * rx + dx / 2, -LADDER_LEN / 2 * ry + dy / 2);
    var rungs = [];
    var i;
    for (i = 0; i < LADDER_RUNGS; i++) {
      var u = i / (LADDER_RUNGS - 1);
      rungs.push([
        ladderPoint(c0.x + (c1.x - c0.x) * u, c0.y + (c1.y - c0.y) * u),
        ladderPoint(c3.x + (c2.x - c3.x) * u, c3.y + (c2.y - c3.y) * u)
      ]);
    }
    return {
      heading: heading,
      c0: c0,
      c1: c1,
      c2: c2,
      c3: c3,
      corners: [c0, c1, c2, c3],
      rungs: rungs,
      railWidth: LADDER_SW_RAIL,
      rungWidth: LADDER_SW_RUNG,
      fill: LADDER_FILL
    };
  }
  function legLength(pts) {
    var list = pts || [];
    var len = 0;
    var i;
    for (i = 1; i < list.length; i++) {
      if (!list[i] || !list[i - 1]) continue;
      len += Math.hypot(list[i].x - list[i - 1].x, list[i].y - list[i - 1].y);
    }
    return len;
  }
  function clampEventT(t, pathLen, marginPx) {
    var n = Number(t);
    if (!finite(n)) n = 0.5;
    var lo = 0.001;
    var hi = 0.999;
    var margin = finite(marginPx) && marginPx > 0 ? marginPx : 0;
    if (finite(pathLen) && pathLen > 0 && margin > 0) {
      var frac = margin / pathLen;
      if (frac > lo) lo = frac;
      if (1 - frac < hi) hi = 1 - frac;
    }
    if (lo > 0.45) lo = 0.45;
    if (hi < 0.55) hi = 0.55;
    if (lo < 0.001) lo = 0.001;
    if (hi > 0.999) hi = 0.999;
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    // private.drill_num() accepts at most 6 decimal places.
    return Math.round(n * 1e6) / 1e6;
  }
  function pointOnLeg(pts, t) {
    var list = pts || [];
    if (list.length < 2) return null;
    var total = legLength(list);
    if (!(total > 0)) {
      return { x: list[0].x, y: list[0].y, heading: 0, t: 0, dist: 0 };
    }
    var want = Math.max(0, Math.min(1, Number(t) || 0));
    var need = want * total;
    var i;
    for (i = 1; i < list.length; i++) {
      var ax = list[i - 1].x;
      var ay = list[i - 1].y;
      var bx = list[i].x;
      var by = list[i].y;
      var step = Math.hypot(bx - ax, by - ay);
      if (need <= step || i === list.length - 1) {
        var u = step ? Math.max(0, Math.min(1, need / step)) : 0;
        return {
          x: ax + (bx - ax) * u,
          y: ay + (by - ay) * u,
          heading: headingFromDelta(bx - ax, by - ay),
          t: want,
          dist: 0
        };
      }
      need -= step;
    }
    var last = list[list.length - 1];
    var prev = list[list.length - 2];
    return {
      x: last.x,
      y: last.y,
      heading: headingFromDelta(last.x - prev.x, last.y - prev.y),
      t: 1,
      dist: 0
    };
  }
  function projectOnLeg(pts, x, y) {
    var list = pts || [];
    if (list.length < 2 || !finite(x) || !finite(y)) return null;
    var total = legLength(list);
    var best = null;
    var walked = 0;
    var i;
    for (i = 1; i < list.length; i++) {
      var ax = list[i - 1].x;
      var ay = list[i - 1].y;
      var bx = list[i].x;
      var by = list[i].y;
      var dx = bx - ax;
      var dy = by - ay;
      var step = Math.hypot(dx, dy);
      var u = 0;
      if (step > 0) {
        u = ((x - ax) * dx + (y - ay) * dy) / (step * step);
        if (u < 0) u = 0;
        if (u > 1) u = 1;
      }
      var px = ax + dx * u;
      var py = ay + dy * u;
      var dist = Math.hypot(x - px, y - py);
      if (!best || dist < best.dist) {
        best = {
          x: px,
          y: py,
          heading: headingFromDelta(dx, dy),
          t: total > 0 ? (walked + step * u) / total : 0,
          dist: dist
        };
      }
      walked += step;
    }
    return best;
  }
  function repairRoute(segments, cones, startIndex, preferred) {
    var list = (segments || []).map(cloneSeg);
    var i = Math.max(0, startIndex || 0);
    for (; i < list.length; i++) {
      if (i > 0) list[i].from = list[i - 1].to;
      if (list[i].from === list[i].to) {
        var left = list[i].to;
        var pick = nextConeChoice(cones, list[i].from, preferred);
        if (!pick) {
          list.splice(i, 1);
          i -= 1;
          continue;
        }
        list[i].to = pick;
        preferred = left;
      }
    }
    return list.filter(function (seg) { return seg && seg.from && seg.to && seg.from !== seg.to; });
  }
  function setLapDestination(segments, cones, index, to) {
    var list = (segments || []).map(cloneSeg);
    var seg = list[index];
    var dest = Number(to);
    if (!seg || !dest || dest === seg.from) return list;
    if (coneNumbers(cones).indexOf(dest) === -1) return list;
    var left = seg.to;
    seg.to = dest;
    return repairRoute(list, cones, index + 1, left);
  }
  function appendLap(segments, cones, extra) {
    var list = (segments || []).map(cloneSeg);
    if (!list.length) return list;
    var from = list[list.length - 1].to;
    var to = defaultLapTo(list, cones);
    if (!from || !to || from === to) return list;
    var row = extra ? cloneSeg(extra) : {};
    row.from = from;
    row.to = to;
    list.push(row);
    return list;
  }
  function pruneUnusedCones(cones, segments) {
    var list = segments || [];
    if (!list.length) return { cones: [], segments: [] };
    var used = {};
    var order = [];
    function see(n) {
      if (!n || used[n]) return;
      used[n] = true;
      order.push(n);
    }
    see(list[0].from);
    list.forEach(function (seg) { see(seg.to); });
    var map = {};
    var nextCones = [];
    order.forEach(function (n, i) {
      var cone = coneByNumber(cones, n);
      if (!cone) return;
      map[n] = nextCones.length + 1;
      nextCones.push({ n: nextCones.length + 1, x: cone.x, y: cone.y });
    });
    var nextSegs = [];
    list.forEach(function (seg) {
      if (!map[seg.from] || !map[seg.to] || map[seg.from] === map[seg.to]) return;
      var copy = cloneSeg(seg);
      copy.from = map[seg.from];
      copy.to = map[seg.to];
      nextSegs.push(copy);
    });
    if (!nextSegs.length) return { cones: [], segments: [] };
    return { cones: nextCones, segments: nextSegs };
  }
  function deleteLap(cones, segments, index) {
    var list = (segments || []).map(cloneSeg);
    if (index < 0 || index >= list.length) return { cones: (cones || []).slice(), segments: list };
    list.splice(index, 1);
    if (!list.length) return { cones: [], segments: [] };
    list = repairRoute(list, cones, index, 0);
    return pruneUnusedCones(cones, list);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBDrillMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
