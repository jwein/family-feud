// Sounds are synthesised with the Web Audio API, except the answer ding and
// the wrong-answer buzzer, which play recorded clips from audio/ at Josh's
// request.
//
// Browsers refuse to play audio until the user has interacted with the page,
// which is why the board shows a "Tap to enable sound" overlay that calls
// unlock(). Until then (and while muted) every play call is a silent no-op.

const MUTE_KEY = 'friendsFeud.muted';

let context = null;
let output = null;
let muted = false;

try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  // Storage can be unavailable in private modes; sound simply starts unmuted.
}

export function unlock() {
  const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContextClass) return false;
  if (!context) {
    context = new AudioContextClass();
    // The loud sounds stack several voices. A limiter keeps them punchy
    // without the speaker-crackle of digital clipping.
    output = context.createDynamicsCompressor();
    output.threshold.value = -10;
    output.ratio.value = 12;
    output.attack.value = 0.002;
    output.release.value = 0.1;
    output.connect(context.destination);
    loadClips();
  }
  // iPad Safari suspends the context again after the tab is backgrounded.
  if (context.state === 'suspended') context.resume().catch(() => {});
  return true;
}

// Recorded clips for the two sounds the room hears most. Decoding them into
// buffers up front lets them fire instantly and overlap, which an <audio>
// element cannot do reliably on iPad. The synthesised versions remain as the
// fallback while a clip is still loading or if it fails to load.
const CLIP_FILES = {
  ding: '../audio/good-answer.mp3',
  buzzer: '../audio/wrong-answer.mp3',
};
const clips = {};

function loadClips() {
  Object.entries(CLIP_FILES).forEach(async ([name, path]) => {
    try {
      const response = await fetch(new URL(path, import.meta.url));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      clips[name] = await context.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn(`Sound clip "${name}" unavailable; using the synthesised version.`, error);
    }
  });
}

/** Plays a recorded clip if it is ready. Returns false so callers can fall back. */
function playClip(name) {
  if (!context || muted) return true;
  if (!clips[name]) return false;
  if (context.state === 'suspended') context.resume().catch(() => {});
  const source = context.createBufferSource();
  source.buffer = clips[name];
  source.connect(context.destination);
  source.start();
  return true;
}

export const isUnlocked = () => context !== null;
export const isMuted = () => muted;

export function setMuted(value) {
  muted = Boolean(value);
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Not persisting the preference is harmless.
  }
}

/**
 * Plays one enveloped oscillator note. `at` is seconds from now, so a sound is
 * described as a small list of notes scheduled up front.
 */
function note({ frequency, at = 0, duration = 0.2, type = 'sine', volume = 0.25, glideTo = null, attack = 0.012, sustain = false }) {
  const start = context.currentTime + at;
  const oscillator = context.createOscillator();
  const gain = context.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (glideTo) oscillator.frequency.exponentialRampToValueAtTime(glideTo, start + duration);

  // A fast attack and exponential decay avoids the click of a hard edge.
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + attack);
  // Sustained notes hold full volume and cut off abruptly, like a buzzer
  // being held down; the default rings out like a struck bell.
  if (sustain) gain.gain.setValueAtTime(volume, start + duration - 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  oscillator.connect(gain).connect(output);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

function play(notes) {
  if (!context || muted) return;
  if (context.state === 'suspended') context.resume().catch(() => {});
  notes.forEach(note);
}

// Two detuned harsh waves read as a game-show "wrong" buzzer.
const buzz = (duration, volume = 0.16) => [
  { frequency: 112, duration, type: 'sawtooth', volume },
  { frequency: 119, duration, type: 'square', volume: volume * 0.6 },
  { frequency: 56, duration, type: 'sawtooth', volume },
];

/**
 * Loud, hard-struck bell for a revealed answer. The short square-wave strike
 * gives the bite; the sine and triangle partials give the ring.
 */
export function ding() {
  if (playClip('ding')) return;
  const attack = 0.003;
  play([
    { frequency: 3136, duration: 0.06, type: 'square', volume: 0.3, attack },
    { frequency: 1568, duration: 1.2, type: 'triangle', volume: 0.6, attack },
    { frequency: 1568, duration: 1.4, volume: 0.5, attack },
    { frequency: 3136, duration: 0.9, volume: 0.3, attack },
    { frequency: 4704, duration: 0.5, volume: 0.16, attack },
    { frequency: 6272, duration: 0.3, volume: 0.08, attack },
  ]);
}

/** Softer blip for a Fast Money answer appearing before its points. */
export function blip() {
  play([{ frequency: 880, duration: 0.18, type: 'triangle', volume: 0.2 }]);
}

/**
 * Harsh, full-volume "X" buzzer. Clashing semitones over a low octave make it
 * grate, and it holds flat then cuts dead instead of fading.
 */
export function buzzer() {
  if (playClip('buzzer')) return;
  const shared = { duration: 0.9, attack: 0.004, sustain: true };
  play([
    { frequency: 98, type: 'sawtooth', volume: 0.5, ...shared },
    { frequency: 104, type: 'square', volume: 0.35, ...shared },
    { frequency: 49, type: 'sawtooth', volume: 0.5, ...shared },
    { frequency: 196, type: 'square', volume: 0.25, ...shared },
    { frequency: 208, type: 'sawtooth', volume: 0.22, ...shared },
  ]);
}

/** Rising arpeggio when a bank is awarded. */
export function fanfare() {
  const steps = [523.25, 659.25, 783.99, 1046.5];
  play([
    ...steps.map((frequency, index) => ({ frequency, at: index * 0.11, duration: 0.3, type: 'triangle', volume: 0.24 })),
    { frequency: 1046.5, at: 0.5, duration: 0.8, type: 'triangle', volume: 0.24 },
    { frequency: 1318.5, at: 0.5, duration: 0.8, volume: 0.14 },
    { frequency: 1568, at: 0.5, duration: 0.8, volume: 0.1 },
  ]);
}

export function tick() {
  play([{ frequency: 1000, duration: 0.07, type: 'square', volume: 0.1 }]);
}

/** Longer, falling buzzer so it cannot be mistaken for a strike. */
export function timeUp() {
  play([
    ...buzz(1.3, 0.18),
    { frequency: 220, duration: 1.3, type: 'square', volume: 0.08, glideTo: 90 },
  ]);
}

/** Longer celebration for reaching the Fast Money target. */
export function win() {
  const run = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5, 1568];
  play([
    ...run.map((frequency, index) => ({ frequency, at: index * 0.12, duration: 0.28, type: 'triangle', volume: 0.24 })),
    ...[1046.5, 1318.5, 1568, 2093].map((frequency) => ({ frequency, at: 1.0, duration: 1.6, type: 'triangle', volume: 0.15 })),
  ]);
}
