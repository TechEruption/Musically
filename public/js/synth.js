// Karplus-Strong plucked string (1983): a burst of noise circulating in a delay
// line one period long, losing a little brightness on every trip round.

/** strength 0..1 sets brightness; position 0..1 is where along the string it was plucked. */
export function karplusStrong(freq, sampleRate, strength = 0.7, position = 0.3, random = Math.random) {
  const w = 2 * Math.PI * freq / sampleRate;
  const t60 = Math.max(0.9, Math.min(4.5, 4.5 * (130 / freq) ** 0.45));
  const damp = 0.5 - 0.28 * strength;                 // loop low-pass: 0.5 dull .. 0.22 bright
  const rho = 10 ** (-3 / (freq * t60));

  // Loop delay must equal one period: whole samples + low-pass delay + all-pass remainder.
  const lpDelay = Math.atan2(damp * Math.sin(w), 1 - damp + damp * Math.cos(w)) / w;
  const want = sampleRate / freq - lpDelay;
  let N = Math.floor(want - 0.2);
  const frac = want - N;
  const ap = Math.sin((1 - frac) * w / 2) / Math.sin((1 + frac) * w / 2);

  // Excitation: noise, softened for gentle plucks, combed by pluck position, no DC.
  const burst = new Float32Array(N);
  const soft = 0.12 + 0.88 * strength;
  let lp = 0;
  for (let i = 0; i < N; i++) burst[i] = lp += soft * (random() * 2 - 1 - lp);
  const gap = Math.max(1, Math.round(N * Math.min(position, 1 - position)));
  const line = new Float32Array(N);
  let mean = 0;
  for (let i = 0; i < N; i++) mean += line[i] = burst[i] - burst[(i - gap + N) % N];
  mean /= N;
  let peak = 1e-6;
  for (let i = 0; i < N; i++) { line[i] -= mean; peak = Math.max(peak, Math.abs(line[i])); }
  for (let i = 0; i < N; i++) line[i] /= peak;

  const out = new Float32Array(Math.ceil(sampleRate * Math.min(4, t60 * 0.9)));
  let prev = 0, apIn = 0, apOut = 0;
  for (let n = 0, i = 0; n < out.length; n++) {
    const x = line[i];
    out[n] = x;
    const low = rho * ((1 - damp) * x + damp * prev);
    prev = x;
    apOut = ap * (low - apOut) + apIn;
    apIn = low;
    line[i] = apOut;
    if (++i === N) i = 0;
  }
  const fade = Math.min(out.length, Math.floor(sampleRate * 0.15));
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

export class Synth {
  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const { ctx } = this;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    this.analyser = ctx.createAnalyser();
    this.master.connect(limiter).connect(this.analyser).connect(ctx.destination);

    this.bus = ctx.createGain();
    this.bus.connect(this.master);
    const room = ctx.createConvolver();
    room.buffer = this.#room(2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.bus.connect(room).connect(wet).connect(this.master);
    this.voices = new Map();
  }

  resume() { return this.ctx.resume(); }

  #room(seconds) {
    const { ctx } = this, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += (0.6 - 0.5 * t) * (Math.random() * 2 - 1 - lp);
        d[i] = lp * (1 - t) ** 3;
      }
    }
    return buf;
  }

  pluck({ id, freq, strength, position, pan }) {
    const { ctx } = this, now = ctx.currentTime;
    this.stop(id);                                     // one string can only ring one note
    const data = karplusStrong(freq, ctx.sampleRate, strength, position);
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.12 + 0.6 * strength ** 1.4;
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-0.7, Math.min(0.7, pan));
    src.connect(gain).connect(panner).connect(this.bus);
    src.start(now);
    const voice = { src, gain };
    this.voices.set(id, voice);
    src.onended = () => {
      panner.disconnect();
      if (this.voices.get(id) === voice) this.voices.delete(id);
    };
  }

  stop(id) {
    const v = this.voices.get(id);
    if (!v) return;
    const now = this.ctx.currentTime;
    v.gain.gain.setTargetAtTime(0, now, 0.008);
    v.src.stop(now + 0.06);
    this.voices.delete(id);
  }
}
