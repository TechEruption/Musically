import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTES, noteForLength } from '../public/js/notes.js';
import { karplusStrong } from '../public/js/synth.js';
import { Instrument } from '../public/js/instrument.js';

test('string lengths give the notes seen in the reference video', () => {
  assert.equal(NOTES.length, 24);
  for (const [len, name] of [[0.49, 'G3'], [0.45, 'A♭3'], [0.324, 'A♭4'], [0.165, 'C6']])
    assert.equal(NOTES[noteForLength(len)].name, name);
});

/** Pitch by autocorrelation around the expected period, refined with a parabola. */
function pitch(x, sr, near) {
  const from = Math.floor(sr * 0.1), n = 12000, c = (lag) => {
    let s = 0; for (let i = from; i < from + n; i++) s += x[i] * x[i + lag]; return s;
  };
  const p = sr / near, k = Math.max(1, Math.round(300 / p));   // measure over many periods
  let best = 0, top = -Infinity;
  for (let l = Math.floor(k * p - p / 3); l <= k * p + p / 3; l++) { const v = c(l); if (v > top) { top = v; best = l; } }
  const a = c(best - 1), b = c(best + 1);
  return sr * k / (best + (a - b) / (2 * (a - 2 * top + b)));
}

test('every note is in tune, at soft and hard plucks, and never blows up', () => {
  let seed = 1;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const sr of [44100, 48000]) for (const { freq, name } of NOTES) for (const strength of [0.1, 1]) {
    const x = karplusStrong(freq, sr, strength, 0.3, rnd);
    assert.ok(x.every((v) => Math.abs(v) <= 1.5), `${name} amplitude`);
    const cents = 1200 * Math.log2(pitch(x, sr, freq) / freq);
    assert.ok(Math.abs(cents) < 6, `${name} at ${sr}/${strength}: ${cents.toFixed(1)} cents off`);
  }
});

test('harder plucks are brighter', () => {
  const bright = (s) => { const x = karplusStrong(220, 48000, s); let d = 0, e = 0; for (let i = 1; i < 9000; i++) { d += (x[i] - x[i - 1]) ** 2; e += x[i] ** 2; } return d / e; };
  assert.ok(bright(1) > 2 * bright(0.1));
});

// a fake hand: palm at (x, y+150), thumb and index meeting at (x, y) when pinched
function hand(x, y, open = false) {
  const pts = Array.from({ length: 21 }, () => ({ x, y: y + 160 }));
  pts[0] = { x, y: y + 260 }; pts[9] = { x, y: y + 150 };
  pts[8] = { x, y }; pts[4] = { x: x + (open ? 80 : 5), y: y + (open ? 30 : 0) };
  return pts;
}
function rig() {
  const log = [], inst = new Instrument(1280, (e) => log.push(e));
  let t = 1000;
  return { log, inst, step: (...hands) => inst.update(hands, t += 33), types: () => log.map((e) => e.type) };
}
function pullOne(r) {
  for (let i = 0; i < 4; i++) r.step(hand(300, 300), hand(700, 300));
  r.step(hand(300, 300, true), hand(700, 300, true));
}

test('pinch with both hands pulls a string, letting go leaves it there silently', () => {
  const r = rig();
  pullOne(r);
  assert.equal(r.inst.strings.length, 1);
  assert.ok(r.inst.strings[0].settled);
  assert.ok(Math.abs(r.inst.strings[0].length - 400) < 2);
  r.step(hand(250, 340, true), hand(750, 340, true));
  assert.ok(!r.types().includes('pluck'));
});

test('one pinching hand does not make a string', () => {
  const r = rig();
  for (let i = 0; i < 6; i++) r.step(hand(300, 300), hand(700, 300, true));
  assert.equal(r.inst.strings.length, 0);
});

test('a fast fingertip plays the string, a slow one or a miss does not', () => {
  const r = rig();
  pullOne(r);
  for (let i = 0; i < 12; i++) r.step();                 // both hands leave
  const plucks = () => r.log.filter((e) => e.type === 'pluck');
  for (const y of [200, 230, 330]) r.step(hand(500, y, true));
  assert.equal(plucks().length, 1);
  assert.ok(Math.abs(plucks()[0].position - 0.5) < 0.2);
  for (let i = 0; i < 12; i++) r.step();
  for (let y = 290; y < 312; y += 2) r.step(hand(500, y, true));  // 60 px/s
  for (let i = 0; i < 12; i++) r.step();
  for (const y of [200, 230, 330]) r.step(hand(1000, y, true));   // beside it
  assert.equal(plucks().length, 1);
});

test('faster flicks are stronger', () => {
  const play = (jump) => { const r = rig(); pullOne(r); for (let i = 0; i < 12; i++) r.step(); r.step(hand(500, 290, true)); r.step(hand(500, 290 + jump, true)); return r.log.find((e) => e.type === 'pluck').strength; };
  assert.ok(play(90) > play(30));
});

test('one hand can keep holding and bend the note while the other plays', () => {
  const r = rig();
  for (let i = 0; i < 4; i++) r.step(hand(300, 300), hand(700, 300));
  r.step(hand(300, 300, true), hand(700, 300));
  const s = r.inst.strings[0], before = s.note;
  for (let x = 700; x >= 500; x -= 40) r.step(hand(300, 420, true), hand(x, 300));
  assert.ok(s.note > before && !s.settled);
  assert.equal(r.inst.strings.length, 1);
});

test('a brief tracking dropout does not drop a held string', () => {
  const r = rig();
  for (let i = 0; i < 4; i++) r.step(hand(300, 300), hand(700, 300));
  r.step(); r.step();
  r.step(hand(300, 300), hand(700, 300));
  assert.ok(r.inst.strings[0].held.a && r.inst.strings[0].held.b);
});

test('an end can be picked up again, and squeezing a string shut removes it', () => {
  const r = rig();
  pullOne(r);
  for (let i = 0; i < 12; i++) r.step();
  for (let i = 0; i < 4; i++) r.step(hand(700, 300));
  assert.ok(r.inst.strings[0].held.b);
  for (let x = 700; x >= 310; x -= 30) r.step(hand(x, 300));
  r.step(hand(310, 300, true));
  assert.equal(r.inst.strings.length, 0);
});

test('on a slow computer one missed frame does not drop a held string', () => {
  const inst = new Instrument(1280);
  let t = 1000;
  const step = (...h) => inst.update(h, t += 150);
  for (let i = 0; i < 12; i++) step(hand(300, 300), hand(700, 300));
  step();
  step(hand(300, 300), hand(700, 300));
  assert.equal(inst.strings.length, 1);
  assert.ok(inst.strings[0].held.a && inst.strings[0].held.b);
});
