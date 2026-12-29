import { Instrument } from './instrument.js';
import { Scene } from './scene.js';
import { Panel } from './panel.js';
import { Synth } from './synth.js';

const WIDTH = 1280;                       // stage units; height follows the camera's shape
const $ = (id) => document.getElementById(id);
const stage = $('stage'), video = $('video'), message = $('message');
const params = new URLSearchParams(location.search);
const clip = params.get('src');           // ?src=clip.mp4 plays a file from public/ instead of the camera
const mirror = !clip || params.has('mirror');

const scene = new Scene($('overlay'));
const panel = new Panel($('panel'));
let synth, tracker, height = 720, running = false;

const instrument = new Instrument(WIDTH, (e) => {
  switch (e.type) {
    case 'hand': panel.add('new hand, 21 points', 'follow it', '#9dffb8'); break;
    case 'lost': panel.add('hand left the picture', 'let it go'); break;
    case 'pinch': panel.add(`fingers touch, gap ${e.gap.toFixed(2)}`, 'pinch', '#8fe6ff'); break;
    case 'pull': panel.add('both hands pinch', 'pull a string', '#8fe6ff'); break;
    case 'letgo': panel.add(`let go, ${Math.round(e.string.length)} px`, `string ${e.number} is ${e.note.name}`, '#8fe6ff'); break;
    case 'removed': panel.add('too short', 'string removed'); break;
    case 'silence': synth?.stop(e.id); break;
    case 'pluck':
      synth?.pluck({ id: e.string.id, freq: e.note.freq, strength: e.strength, position: e.position, pan: e.point.x / WIDTH * 2 - 1 });
      scene.burst(e);
      panel.add(`flick ${Math.round(e.speed)} px/s`, `play ${e.note.name}`, e.note.color);
  }
  $('clear').disabled = $('undo').disabled = !instrument.strings.length;
});

// ---- layout: the stage keeps the camera's shape and fits the window ----

function layout() {
  const ratio = WIDTH / height;
  const w = Math.min(innerWidth, innerHeight * ratio);
  stage.style.width = `${w}px`;
  stage.style.height = `${w / ratio}px`;
  stage.style.setProperty('--u', `${w / WIDTH}px`);
  scene.resize(WIDTH, height);
}
addEventListener('resize', layout);

// ---- loops: tracking takes each camera frame it can keep up with, drawing once per screen frame ----

let slowFor = 0, frames = 0, spent = 0, fps = 0, ms = 0, statT = 0, tipT = 0;

async function track() {
  const t = performance.now();            // when the frame arrived, so flick speeds stay right
  try {
    const found = await tracker.detect(video, t, { width: WIDTH, height, mirror });
    if (!found) return;
    spent += found.ms; frames++;
    instrument.update(found.hands, t);
  } catch (e) { console.error('tracking failed on a frame', e); return; }
  const h = instrument.hands[0];
  if (h && t - tipT > 700) {
    tipT = t;
    panel.add(`index tip ${(h.pts[8].x / WIDTH).toFixed(3)}, ${(h.pts[8].y / height).toFixed(3)}`, `gap ${h.gap.toFixed(2)}`);
  }
}

function watchFrames() {
  if (video.requestVideoFrameCallback) {
    const next = () => { track(); video.requestVideoFrameCallback(next); };
    video.requestVideoFrameCallback(next);
  } else {
    let last = -1;
    const next = () => { if (video.currentTime !== last) { last = video.currentTime; track(); } requestAnimationFrame(next); };
    next();
  }
}

let drawT = performance.now();
function draw(now) {
  const t = performance.now();
  scene.draw(instrument, t, Math.min(0.05, (t - drawT) / 1000));
  drawT = t;
  if (t - statT > 500) {
    fps = Math.round(frames * 1000 / (t - statT)); ms = Math.round(spent / (frames || 1));
    frames = spent = 0; statT = t;
    if (tracker && slowFor >= 0) {
      slowFor = ms > 60 ? slowFor + 1 : 0;
      if (slowFor === 8) { slowFor = -1; panel.add('tracking is slow', 'plug in laptop', '#ffb0a6'); }
    }
    panel.status({ fps, ms, hands: instrument.hands.length, strings: instrument.strings.length });
  }
  requestAnimationFrame(draw);
}

// ---- starting ----

function begin() {
  document.body.classList.add('playing');
  layout();
  if (!running) { running = true; statT = performance.now(); requestAnimationFrame(draw); }
}

function startAudio() {
  synth ??= new Synth();
  return synth.resume();
}

const CAMERA_ERRORS = {
  NotAllowedError: 'Camera access is blocked. Allow the camera for this page in your browser, then try again.',
  NotFoundError: 'No camera found. Plug one in and try again, or play with the mouse.',
  NotReadableError: 'Another app is using the camera. Close it, then try again.',
};

async function startCamera() {
  const button = $('camera');
  button.disabled = true;
  message.textContent = '';
  startAudio();
  try {
    if (clip) { video.src = clip; video.loop = true; }
    else {
      button.textContent = 'Waiting for camera…';
      video.srcObject = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' },
      });
    }
    button.textContent = 'Loading hand tracking…';
    await video.play();
    const { Tracker } = await import('./tracker.js');
    tracker ??= await Tracker.create();
    height = Math.round(WIDTH * video.videoHeight / video.videoWidth);
    video.classList.toggle('mirror', mirror);
    begin();
    watchFrames();
  } catch (e) {
    console.error(e);
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    message.textContent = CAMERA_ERRORS[e.name] || `Could not start hand tracking: ${e.message}`;
  }
  button.disabled = false;
  button.textContent = 'Start camera';
}

$('camera').onclick = startCamera;
$('mouse').onclick = () => { startAudio(); begin(); };
$('undo').onclick = () => instrument.undo();
$('clear').onclick = () => instrument.clear();
addEventListener('keydown', (e) => {
  if (!running || e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'z') instrument.undo();
  else if (key === 'c') instrument.clear();
  else if (key === 'h') document.body.classList.toggle('bare');
});

// ---- mouse / touch ----

const at = (e) => {
  const r = stage.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * WIDTH, y: (e.clientY - r.top) / r.height * height };
};
const overlay = $('overlay');
overlay.onpointerdown = (e) => { if (e.isPrimary && e.button === 0) { overlay.setPointerCapture(e.pointerId); instrument.pointerDown(at(e), performance.now()); } };
overlay.onpointermove = (e) => { if (e.isPrimary) instrument.pointerMove(at(e), performance.now()); };
overlay.onpointerup = overlay.onpointercancel = (e) => { if (e.isPrimary) instrument.pointerUp(); };

layout();
if (location.hostname === 'localhost') window.airStrings = { instrument, scene, get synth() { return synth; }, get tracker() { return tracker; } };
