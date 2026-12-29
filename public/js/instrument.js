// The rules of the instrument. No camera, drawing or audio in here: it takes hand
// points (stage pixels) and times (ms), and reports what happened through `on`.
import { NOTES, noteForLength } from './notes.js';

const THUMB = 4, INDEX = 8, TIPS = [4, 8, 12, 16, 20];
const PINCH_ON = 0.25, PINCH_OFF = 0.4;   // thumb-index gap divided by hand size
const PINCH_HOLD_MS = 45;                 // a pinch must last this long to pull a string
const LOST_MS = 220;                      // keep a hand this long after tracking drops it (longer if frames are slow)
const MIN_FLICK = 220;                    // px/s; slower than this just rests on the string
const REPLUCK_MS = 100;
const MAX_STRINGS = 12;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

export class Instrument {
  constructor(width, on = () => {}) {
    this.width = width;
    this.on = on;
    this.strings = [];
    this.hands = [];
    this.nextId = 1;
    this.pointer = null;
    this.lastT = 0;
    this.step = 33;                        // typical time between tracked frames
  }

  // ---- hands ----

  update(detected, t) {
    if (this.lastT) this.step += 0.2 * (Math.min(300, t - this.lastT) - this.step);
    this.lastT = t;
    const lostAfter = Math.max(LOST_MS, 2.5 * this.step);
    const seen = this.#track(detected, t);
    for (const s of this.strings) { s.pa = s.a; s.pb = s.b; }
    for (const h of seen) this.#readPinch(h, t);
    for (const h of this.hands) if (h.lastSeen !== t && t - h.lastSeen > lostAfter) this.#lose(h, t);
    this.hands = this.hands.filter((h) => !h.gone);

    this.#grab(t);
    for (const s of this.strings) this.#followHolders(s);
    for (const h of seen) if (h.prev && !h.holding && t > h.muteUntil) {
      const dt = t - h.prevT;
      for (const i of TIPS) this.#sweep(h.prev[i], h.pts[i], dt, t);
    }
  }

  /** Match detections to known hands by position: left/right labels swap too often to trust. */
  #track(detected, t) {
    const palm = (pts) => pts[9];
    const fresh = [];
    for (const pts of detected)
      if (!fresh.some((o) => dist(palm(o), palm(pts)) < 0.03 * this.width)) fresh.push(pts);
    const pairs = [];
    for (const h of this.hands) for (const pts of fresh) {
      const d = dist(palm(h.pts), palm(pts));
      if (d < 0.35 * this.width) pairs.push({ h, pts, d });
    }
    pairs.sort((p, q) => p.d - q.d);
    const usedH = new Set(), usedP = new Set(), seen = [];
    for (const { h, pts } of pairs) {
      if (usedH.has(h) || usedP.has(pts)) continue;
      usedH.add(h); usedP.add(pts);
      h.prev = h.pts; h.prevT = h.lastSeen;
      h.pts = pts; h.lastSeen = t;
      seen.push(h);
    }
    for (const pts of fresh) if (!usedP.has(pts)) {
      const h = { pts, prev: null, prevT: t, lastSeen: t, pinched: false, pinchT: 0, gap: 1, holding: null, muteUntil: 0 };
      this.hands.push(h);
      seen.push(h);
      this.on({ type: 'hand', points: pts.length });
    }
    return seen;
  }

  #readPinch(h, t) {
    const p = h.pts;
    const size = Math.max(dist(p[0], p[9]), dist(p[5], p[17]) * 1.3, 1);
    h.gap = dist(p[THUMB], p[INDEX]) / size;
    if (!h.pinched && h.gap < PINCH_ON) {
      h.pinched = true; h.pinchT = t; h.used = false;
      this.on({ type: 'pinch', gap: h.gap });
    } else if (h.pinched && h.gap > PINCH_OFF) {
      h.pinched = false;
      this.#release(h, t);
    }
    if (h.pinched) h.at = mix(p[THUMB], p[INDEX], 0.5);
  }

  #grab(t) {
    const ready = this.hands.filter((h) => h.pinched && !h.holding && !h.used && t - h.pinchT >= PINCH_HOLD_MS);
    // Pinching right on the free end of a string picks that end up again.
    for (const h of ready) {
      const hit = this.#endNear(h.at, 0.028 * this.width);
      if (!hit) continue;
      this.#hold(h, hit.s, hit.end);
    }
    const free = ready.filter((h) => !h.holding);
    if (free.length < 2) return;
    const [l, r] = free.sort((a, b) => a.at.x - b.at.x);
    const s = this.#add(l.at, r.at, t);
    this.#hold(l, s, 'a');
    this.#hold(r, s, 'b');
    this.on({ type: 'pull', string: s });
  }

  #hold(h, s, end) { h.holding = { s, end }; h.used = true; s.held[end] = h; s.settled = false; }

  #followHolders(s) {
    for (const end of ['a', 'b']) if (s.held[end]?.at) s[end] = s.held[end].at;
    this.#tune(s);
  }

  #release(h, t) {
    h.muteUntil = t + 220;                 // opening the fingers must not pluck the string
    if (!h.holding) return;
    const { s, end } = h.holding;
    h.holding = null;
    s.held[end] = null;
    this.#settle(s);
  }

  #lose(h, t) {
    h.gone = true;
    this.#release(h, t);
    this.on({ type: 'lost' });
  }

  // ---- strings ----

  #add(a, b, t) {
    const s = { id: this.nextId++, a, b, pa: a, pb: b, held: { a: null, b: null }, note: null,
      settled: false, born: t, pluckT: -1e9, amp: 0, at: 0.5, side: 1 };
    this.strings.push(s);
    this.#tune(s);
    if (this.strings.length > MAX_STRINGS) this.remove(this.strings[0]);
    return s;
  }

  #tune(s) {
    s.length = dist(s.a, s.b);
    s.note = noteForLength(s.length / this.width, s.note);
  }

  #settle(s) {
    if (s.held.a || s.held.b || s.settled) return;
    this.#tune(s);
    if (s.length < 0.045 * this.width) {
      this.remove(s);
      this.on({ type: 'removed', string: s });
      return;
    }
    s.settled = true;
    this.on({ type: 'letgo', string: s, number: this.strings.indexOf(s) + 1, note: NOTES[s.note] });
  }

  remove(s) {
    this.strings = this.strings.filter((x) => x !== s);
    for (const h of this.hands) if (h.holding?.s === s) h.holding = null;
    if (this.pointer?.hold?.s === s) this.pointer.hold = null;
    this.on({ type: 'silence', id: s.id });
  }

  undo() { if (this.strings.length) this.remove(this.strings.at(-1)); }
  clear() { while (this.strings.length) this.remove(this.strings[0]); }

  #endNear(p, radius) {
    let best = null;
    for (const s of this.strings) for (const end of ['a', 'b']) {
      const d = dist(p, s[end]);
      if (!s.held[end] && d < radius && (!best || d < best.d)) best = { s, end, d };
    }
    return best;
  }

  /** Did a point moving p0 -> p1 cross any string? Handles strings that are moving too. */
  #sweep(p0, p1, dt, t) {
    if (dt <= 0) return;
    const speed = dist(p0, p1) / dt * 1000;
    if (speed < MIN_FLICK) return;
    for (const s of this.strings) {
      if (t - s.pluckT < REPLUCK_MS) continue;
      const side = (a, b, p) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (dist(a, b) || 1);
      const d0 = side(s.pa, s.pb, p0), d1 = side(s.a, s.b, p1);
      if (d0 === 0 || d0 * d1 > 0) continue;
      const k = d0 / (d0 - d1);
      const p = mix(p0, p1, k), a = mix(s.pa, s.a, k), b = mix(s.pb, s.b, k);
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const u = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len2 || 1);
      if (u < 0.01 || u > 0.99) continue;
      const strength = Math.max(0.08, Math.min(1, ((speed - MIN_FLICK) / 2800) ** 0.7));
      s.pluckT = t; s.amp = strength; s.at = Math.max(0.08, Math.min(0.92, u)); s.side = Math.sign(d1 - d0) || 1;
      this.on({ type: 'pluck', string: s, note: NOTES[s.note], speed, strength, position: s.at, point: p,
        dir: { x: (p1.x - p0.x) / dt, y: (p1.y - p0.y) / dt } });
    }
  }

  // ---- mouse / touch: drag to pull a string, move across one to pluck ----

  pointerDown(p, t) {
    const near = this.#endNear(p, 0.02 * this.width);
    const s = near ? near.s : this.#add(p, p, t);
    s.settled = false;
    this.pointer = { p, t, hold: { s, end: near ? near.end : 'b' } };
  }

  pointerMove(p, t) {
    const last = this.pointer;
    if (last?.hold) {
      const { s, end } = last.hold;
      s[end] = p;
      this.#tune(s);
      last.p = p; last.t = t;
    } else {
      if (last && t - last.t < 120) {
        for (const s of this.strings) { s.pa = s.a; s.pb = s.b; }
        this.#sweep(last.p, p, t - last.t, t);
      }
      this.pointer = { p, t, hold: null };
    }
  }

  pointerUp() {
    const hold = this.pointer?.hold;
    this.pointer = null;
    if (hold) this.#settle(hold.s);
  }
}
