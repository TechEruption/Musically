// Runs MediaPipe off the main thread, so a slow detection never freezes drawing or sound.
import { HandLandmarker } from '../vendor/vision_bundle.mjs';

const vendor = (p) => new URL(`../vendor/${p}`, import.meta.url).href;
const files = {
  wasmLoaderPath: vendor('wasm/vision_wasm_module_internal.js'),
  wasmBinaryPath: vendor('wasm/vision_wasm_module_internal.wasm'),
};

const create = (delegate) => HandLandmarker.createFromOptions(files, {
  baseOptions: { modelAssetPath: vendor('hand_landmarker.task'), delegate },
  runningMode: 'VIDEO', numHands: 2,
  minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
});

let model, lastT = 0;

async function start() {
  try { model = await create('GPU'); }
  catch (e) { console.warn('GPU tracking unavailable, using CPU', e); model = await create('CPU'); }
  model.detectForVideo(new OffscreenCanvas(640, 360).getContext('2d').canvas, ++lastT);   // warm up
}

start().then(() => postMessage({ ready: true }), (e) => postMessage({ error: e.message }));

onmessage = ({ data: { frame, t } }) => {
  const began = performance.now();
  try {
    lastT = Math.max(t, lastT + 1);                    // timestamps must always increase
    const { landmarks } = model.detectForVideo(frame, lastT);
    postMessage({ hands: landmarks.map((h) => h.map(({ x, y }) => ({ x, y }))), ms: performance.now() - began });
  } catch (e) { postMessage({ error: e.message }); }
  finally { frame.close(); }
};
