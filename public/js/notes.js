// 24 notes, low to high, from one five-note scale: C D Eb G Ab.
const SCALE = [['C', 0], ['D', 2], ['E♭', 3], ['G', 7], ['A♭', 8]];
const COLORS = { C: '#ff9ecb', D: '#9dffb8', 'E♭': '#8fe6ff', G: '#ffe88a', 'A♭': '#c3a6ff' };

export const NOTES = Array.from({ length: 24 }, (_, i) => {
  const [pitch, semi] = SCALE[i % 5];
  const octave = 2 + Math.floor(i / 5);
  const midi = 12 * (octave + 1) + semi;
  return { name: pitch + octave, color: COLORS[pitch], freq: 440 * 2 ** ((midi - 69) / 12) };
});

// String length as a fraction of picture width. Measured from the reference
// video: 0.49 -> G3, 0.45 -> A♭3, 0.32 -> A♭4, 0.165 -> C6.
const SHORTEST = 0.085, LONGEST = 0.706;

/** Note index for a length. `current` adds stickiness so it doesn't flicker between two notes. */
export function noteForLength(fraction, current = null) {
  const x = Math.max(0, Math.min(23, 23 * (LONGEST - fraction) / (LONGEST - SHORTEST)));
  if (current !== null && Math.abs(x - current) < 0.65) return current;
  return Math.round(x);
}
