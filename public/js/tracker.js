// Sends camera frames to the MediaPipe worker and smooths the 21 points per hand it returns.

/** One Euro filter: steady when a point is still, no lag when it moves fast. */
class OneEuro {
  constructor() { this.x = null; this.dx = 0; }
  next(x, dt) {
    if (this.x === null || dt > 0.25) { this.x = x; this.dx = 0; return x; }
    const a = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    this.dx += a(1.5) * ((x - this.x) / dt - this.dx);
    this.x += a(2.5 + 0.03 * Math.abs(this.dx)) * (x - this.x);
    return this.x;
  }
}

export class Tracker {
  static async create() {
    const tr = new Tracker();
    tr.filters = [];
    tr.busy = false;
    tr.worker = new Worker(new URL('./tracker-worker.js', import.meta.url), { type: 'module' });
    await tr.#reply();
    return tr;
  }

  #reply() {
    return new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data);
      this.worker.onerror = (e) => reject(new Error(e.message || 'the tracking worker did not load'));
    });
  }

  /** Hands as arrays of 21 {x, y} in stage pixels, or null if the last frame is still being worked on. */
  async detect(video, t, { width, height, mirror }) {
    if (this.busy) return null;
    this.busy = true;
    try {
      const frame = await createImageBitmap(video, { resizeWidth: 640, resizeHeight: Math.round(640 * height / width) });
      const reply = this.#reply();
      this.worker.postMessage({ frame, t }, [frame]);
      const { hands, ms } = await reply;
      return { ms, hands: this.#smooth(hands, t, { width, height, mirror }) };
    } finally { this.busy = false; }
  }

  #smooth(hands, t, { width, height, mirror }) {
    const raw = hands.map((pts) => pts.map((p) => ({ x: (mirror ? 1 - p.x : p.x) * width, y: p.y * height })));

    this.filters = this.filters.filter((f) => t - f.t < 250);
    const free = new Set(this.filters);
    return raw.map((pts) => {
      let best = null, bestD = 0.2 * width;
      for (const f of free) {
        const d = Math.hypot(f.palm.x - pts[9].x, f.palm.y - pts[9].y);
        if (d < bestD) { best = f; bestD = d; }
      }
      if (best) free.delete(best);
      else this.filters.push(best = { t, axes: pts.map(() => [new OneEuro(), new OneEuro()]) });
      const dt = Math.max(0.001, (t - best.t) / 1000);
      best.t = t; best.palm = pts[9];
      return pts.map((p, i) => ({ x: best.axes[i][0].next(p.x, dt), y: best.axes[i][1].next(p.y, dt) }));
    });
  }
}
