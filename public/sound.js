// Tiny WebAudio sound effects + haptics. No audio files needed.
let ctx = null;
let muted = localStorage.getItem('wl-muted') === '1';

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, start, dur, type = 'sine', vol = 0.12) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const SOUNDS = {
  key: () => tone(520, 0, 0.05, 'triangle', 0.06),
  move: () => {
    tone(440, 0, 0.09, 'triangle');
    tone(660, 0.07, 0.12, 'triangle');
  },
  error: () => tone(160, 0, 0.18, 'sawtooth', 0.07),
  hint: () => {
    tone(880, 0, 0.1);
    tone(1320, 0.09, 0.14);
  },
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.22, 'triangle', 0.14)),
  lose: () => [330, 262, 196].forEach((f, i) => tone(f, i * 0.16, 0.26, 'sawtooth', 0.07)),
  tick: () => tone(1000, 0, 0.04, 'square', 0.04),
};
const BUZZ = { move: 12, error: [40, 30, 40], hint: 20, win: [30, 40, 30, 40, 80], lose: [120] };

export function sfx(name) {
  if (muted) return;
  try {
    SOUNDS[name]?.();
    if (BUZZ[name] && navigator.vibrate) navigator.vibrate(BUZZ[name]);
  } catch {
    /* sound is optional */
  }
}

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('wl-muted', muted ? '1' : '0');
  return muted;
}
