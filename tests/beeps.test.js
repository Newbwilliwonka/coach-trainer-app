// Triangle tone shape and which sound each timer situation schedules.
// node tests/beeps.test.js
const assert = require('assert');
const Clock = require('../clock.js');
const C = require('../circuit-model.js');

function kinds(sched) {
  return sched.map(function (x) { return x.t + x.kind[0]; }).join(' ');
}

(function toneShape() {
  const calls = [];
  function Gain() {
    this.gain = {
      setValueAtTime: function (v, t) { calls.push(['set', v, t]); },
      linearRampToValueAtTime: function (v, t) { calls.push(['lin', v, t]); }
    };
    this.connect = function () {};
  }
  function Osc() {
    this.frequency = { value: 0 };
    this.type = 'sine';
    this.connect = function () {};
    this.start = function (t) { calls.push(['start', this.type, this.frequency.value, t]); };
    this.stop = function (t) { calls.push(['stop', t]); };
  }
  global.AudioContext = function () {
    this.state = 'running';
    this.currentTime = 10;
    this.destination = {};
    this.createOscillator = function () { return new Osc(); };
    this.createGain = function () { return new Gain(); };
    this.resume = function () {};
  };
  // clock.js captured the browser branch only when window exists. Node uses module.exports
  // and the same functions close over a null audio context until ensureAudio runs.
  const api = require('../clock.js');
  api.ensureAudio();
  calls.length = 0;
  api.fireTone('tick', {});
  const tickStarts = calls.filter(function (c) { return c[0] === 'start'; });
  assert.strictEqual(tickStarts.length, 1);
  assert.strictEqual(tickStarts[0][1], 'triangle');
  assert.strictEqual(tickStarts[0][2], 660);
  assert.ok(calls.some(function (c) { return c[0] === 'lin' && c[1] === 0.8; }));
  assert.ok(calls.some(function (c) { return c[0] === 'lin' && c[1] === 0; }));
  assert.ok(!calls.some(function (c) { return c[0] === 'lin' && c[1] === 1; }));

  calls.length = 0;
  api.fireTone('go', {});
  const go = calls.filter(function (c) { return c[0] === 'start'; });
  assert.deepStrictEqual(go.map(function (c) { return c[2]; }), [880, 880]);
  assert.ok(Math.abs((go[1][3] - go[0][3]) - 0.25) < 1e-9);
  assert.ok(go.every(function (c) { return c[1] === 'triangle'; }));

  calls.length = 0;
  api.fireTone('rest', {});
  const rest = calls.filter(function (c) { return c[0] === 'start'; });
  assert.deepStrictEqual(rest.map(function (c) { return c[2]; }), [784, 523]);
  assert.ok(Math.abs((rest[1][3] - rest[0][3]) - 0.25) < 1e-9);

  calls.length = 0;
  api.fireTone('done', {});
  const done = calls.filter(function (c) { return c[0] === 'start'; });
  const stops = calls.filter(function (c) { return c[0] === 'stop'; });
  assert.deepStrictEqual(done.map(function (c) { return c[2]; }), [523, 784, 1046]);
  assert.ok(Math.abs((done[1][3] - done[0][3]) - 0.25) < 1e-9);
  assert.ok(Math.abs((done[2][3] - done[1][3]) - 0.25) < 1e-9);
  assert.ok(Math.abs((stops[2][1] - done[2][3]) - 0.35) < 1e-9);
  assert.ok(Math.abs((stops[0][1] - done[0][3]) - 0.15) < 1e-9);
})();

assert.strictEqual(kinds(Clock.toneSchedule(20, 2)), '0t 1t 2t 3t 4t 5g 22t 23t 24t 25g 42t 43t 44t 45d');
assert.strictEqual(kinds(Clock.toneSchedule(10, 1, false)), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15g');
assert.strictEqual(kinds(Clock.timerSchedule(10, 5, 1, true)), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15d 17t 18t 19t 20g');
assert.strictEqual(kinds(Clock.timerSchedule(10, 5, 2, true)), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15r 17t 18t 19t 20g 27t 28t 29t 30d 32t 33t 34t 35g');
assert.strictEqual(kinds(Clock.timerSchedule(8, 0, 2, true)), '0t 1t 2t 3t 4t 5g 10t 11t 12t 13g 18t 19t 20t 21d');
assert.strictEqual(kinds(Clock.timerSchedule(10, 0, 1, false)), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15g');
assert.strictEqual(kinds(Clock.timerSchedule(10, 5, 1, false)), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15r 17t 18t 19t 20g');
assert.strictEqual(kinds(Clock.timerSchedule(3, 3, 1, true)), '0t 1t 2t 3t 4t 5g 6t 7t 8d 9t 10t 11g');
assert.strictEqual(kinds(Clock.toneSchedule(3, 1)), '0t 1t 2t 3t 4t 5g 6t 7t 8d');

const circuit = C.withoutFinalMove(Clock.timerSchedule(10, 5, 2, true), 10, 5, 2);
assert.strictEqual(kinds(circuit), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15r 17t 18t 19t 20g 27t 28t 29t 30d');
const noMove = C.withoutFinalMove(Clock.timerSchedule(10, 0, 2, true), 10, 0, 2);
assert.strictEqual(kinds(noMove), '0t 1t 2t 3t 4t 5g 12t 13t 14t 15g 22t 23t 24t 25d');
const zero = C.withoutFinalMove(Clock.timerSchedule(0, 5, 2, true), 0, 5, 2);
assert.strictEqual(kinds(zero), '0t 1t 2t 3t 4t 5g 7t 8t 9t 10d');

console.log('BEEPS OK');
