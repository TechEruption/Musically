// Everything drawn over the camera picture, on one 2D canvas.
import { NOTES } from './notes.js';

const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const STEPS = 48, MODES = 6;

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.sparks = [];
    this.width = 1280; this.height = 720;
  }

  resize(width, height) {
    this.width = width; this.height = height;
    const css = this.canvas.clientWidth || width;
    this.scale = Math.min(2, Math.max(0.5, css * (devicePixelRatio || 1) / width));
    this.canvas.width = Math.round(width * this.scale);
    this.canvas.height = Math.round(height * this.scale);
  }

  burst({ point, dir, strength, string }) {
    const n = Math.round(14 + 36 * strength);
    const ux = (string.b.x - string.a.x) / (string.length || 1), uy = (string.b.y - string.a.y) / (string.length || 1);
    for (let i = 0; i < n; i++) {
      const along = (Math.random() - 0.5) * 90, kick = Math.random() * 130;
      const d = Math.hypot(dir.x, dir.y) || 1, a = Math.random() * 6.283;
      this.sparks.push({
        x: point.x + ux * along, y: point.y + uy * along,
        vx: dir.x / d * kick + Math.cos(a) * 70, vy: dir.y / d * kick + Math.sin(a) * 70 - 30,
        life: 1, fade: 0.8 + Math.random() * 1.2, size: 0.8 + Math.random() * 1.4,
      });
    }
    if (this.sparks.length > 700) this.sparks.splice(0, this.sparks.length - 700);
  }

  draw(inst, t, dt) {
    const g = this.g;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    for (const h of inst.hands) this.#hand(h.pts);
    g.globalCompositeOperation = 'lighter';
    for (const s of inst.strings) this.#string(s, t);
    this.#sparks(dt);
    g.globalCompositeOperation = 'source-over';
    for (const s of inst.strings) this.#label(s, t, inst.pointer?.hold?.s === s);
    g.globalAlpha = 1;
  }

  #hand(pts) {
    const g = this.g;
    g.strokeStyle = '#ff2a1f'; g.lineWidth = 2.6; g.lineCap = 'round';
    g.beginPath();
    for (const [a, b] of BONES) { g.moveTo(pts[a].x, pts[a].y); g.lineTo(pts[b].x, pts[b].y); }
    g.stroke();
    g.fillStyle = '#7dff3a';
    g.beginPath();
    for (const p of pts) { g.moveTo(p.x + 4.6, p.y); g.arc(p.x, p.y, 4.6, 0, 6.283); }
    g.fill();
  }

  /** Shape of a string plucked at s.at: a sum of its first few modes, higher ones dying sooner. */
  #trace(s, time, gain) {
    const g = this.g, dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = s.length || 1;
    const nx = -dy / L, ny = dx / L, size = gain * s.side * Math.min(34, L * 0.09);
    const m = [];
    for (let n = 1; n <= MODES; n++)
      m.push(1.6 * Math.sin(n * Math.PI * s.at) / n ** 1.5 * Math.exp(-time * (0.9 + 0.5 * n)) * Math.cos(time * 46 * n * (1 + 0.004 * n * n)));
    g.beginPath();
    for (let i = 0; i <= STEPS; i++) {
      const u = i / STEPS;
      let y = 0;
      if (size) for (let n = 0; n < MODES; n++) y += m[n] * Math.sin((n + 1) * Math.PI * u);
      g.lineTo(s.a.x + dx * u + nx * y * size, s.a.y + dy * u + ny * y * size);
    }
  }

  #string(s, t) {
    const g = this.g, color = NOTES[s.note].color;
    const time = (t - s.pluckT) / 1000, ringing = time < 5;
    const energy = ringing ? s.amp * Math.exp(-time * 1.1) : 0;
    const gain = ringing ? 0.35 + 0.65 * s.amp : 0;
    g.lineCap = 'round'; g.lineJoin = 'round';

    if (energy > 0.03) {
      g.strokeStyle = '#fff'; g.lineWidth = 0.8;
      for (let i = 1; i <= 4; i++) {
        g.globalAlpha = 0.5 * Math.min(1, energy * 1.6);
        this.#trace(s, Math.max(0, time - i * 0.021), gain * (1 + i * 0.16));
        g.stroke();
      }
    }
    this.#trace(s, Math.max(0, time), gain);
    g.strokeStyle = color;
    for (const [w, a] of [[22, 0.05], [12, 0.12], [6, 0.3]]) {
      g.lineWidth = w * (1 + 0.7 * energy); g.globalAlpha = Math.min(1, a * (1 + 1.6 * energy)); g.stroke();
    }
    g.strokeStyle = '#fff'; g.lineWidth = 2.2 + 1.6 * energy; g.globalAlpha = 0.95; g.stroke();

    // little crossbars at the ends
    const L = s.length || 1, nx = -(s.b.y - s.a.y) / L * 8, ny = (s.b.x - s.a.x) / L * 8;
    g.lineWidth = 2; g.beginPath();
    for (const p of [s.a, s.b]) { g.moveTo(p.x - nx, p.y - ny); g.lineTo(p.x + nx, p.y + ny); }
    g.stroke();
  }

  #label(s, t, dragging) {
    const g = this.g;
    const alpha = s.held.a || s.held.b || dragging ? 1 : Math.max(0, 1 - (t - s.pluckT) / 900);
    if (alpha <= 0) return;
    g.globalAlpha = alpha;
    g.font = '700 19px ui-monospace, Consolas, monospace';
    g.textAlign = 'center';
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineJoin = 'round';
    const x = (s.a.x + s.b.x) / 2, y = (s.a.y + s.b.y) / 2 - 18;
    g.strokeText(NOTES[s.note].name, x, y);
    g.fillStyle = '#fff'; g.fillText(NOTES[s.note].name, x, y);
  }

  #sparks(dt) {
    const g = this.g;
    g.strokeStyle = '#fff'; g.lineCap = 'round';
    this.sparks = this.sparks.filter((p) => (p.life -= dt * p.fade) > 0);
    for (const p of this.sparks) {
      p.vy += 260 * dt; p.vx *= 1 - 1.2 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      g.globalAlpha = p.life; g.lineWidth = p.size;
      g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); g.stroke();
    }
  }
}
