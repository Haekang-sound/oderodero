// 소리 파일 없이 그때그때 합성한다.
import { BEATS } from './emotes.js';

const MUTE_KEY = 'oderodero-muted';
const SCALE = [0, 2, 4, 7, 9, 12, 14]; // 멀리 있는 돌일수록 한 음씩 올라간다.

let ctx = null;
let out = null;
let muted = false;
try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch { /* 저장소를 못 쓰면 켠 채로 시작한다. */ }

function tone(ac, dest, { type = 'sine', freq, at, length, volume }) {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  const points = [].concat(freq);
  osc.frequency.setValueAtTime(points[0], at);
  points.slice(1).forEach((f, i) => osc.frequency.exponentialRampToValueAtTime(f, at + (length * (i + 1)) / (points.length - 1)));
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.008, length / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(dest);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

function click(ac, dest, { at, freq, length, volume }) {
  const size = Math.ceil(ac.sampleRate * length);
  const buffer = ac.createBuffer(1, size, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3;
  const source = ac.createBufferSource();
  const filter = ac.createBiquadFilter();
  const gain = ac.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(dest);
  source.start(at);
}

/** 돌을 판에 탁 놓는 소리 */
export function placeSound(ac, dest, at) {
  click(ac, dest, { at, freq: 1900, length: 0.03, volume: 1.1 });
  tone(ac, dest, { freq: [340, 130], at, length: 0.09, volume: 0.7 });
}

/** 뒤집힌 돌이 떨어지는 소리. step은 놓은 자리에서의 거리. */
export function flipSound(ac, dest, at, step) {
  const freq = 440 * 2 ** (SCALE[Math.min(step, SCALE.length) - 1] / 12);
  click(ac, dest, { at, freq: 2600, length: 0.02, volume: 0.7 });
  tone(ac, dest, { type: 'triangle', freq: [freq * 1.06, freq], at, length: 0.11, volume: 0.4 });
}

// emotes.js와 같은 순서
const EMOTE_SOUNDS = [
  (ac, d, t) => BEATS.melong.forEach((beat, i) => { // 메 롱 메 롱
    if (i % 2) tone(ac, d, { type: 'triangle', freq: [520, 700, 390], at: t + beat, length: 0.22, volume: 0.5 });
    else tone(ac, d, { type: 'triangle', freq: [700, 780], at: t + beat, length: 0.13, volume: 0.42 });
  }),
  (ac, d, t) => BEATS.laugh.forEach((beat, i) => { // 깔깔깔
    const f = [780, 720, 800, 690][i % 4] * (i < 6 ? 1 : 0.9);
    tone(ac, d, { type: 'square', freq: [f, f * 0.7], at: t + beat, length: 0.1, volume: 0.15 });
  }),
  (ac, d, t) => BEATS.cry.forEach((beat) => { // 엉엉
    tone(ac, d, { type: 'triangle', freq: [460, 640, 600, 330], at: t + beat, length: 0.42, volume: 0.42 });
  }),
  (ac, d, t) => { // 하암… 드르렁, 뽁!
    tone(ac, d, { type: 'triangle', freq: [380, 620, 540, 200], at: t + 0.1, length: 0.85, volume: 0.4 });
    tone(ac, d, { type: 'sawtooth', freq: [85, 120, 80], at: t + 1.08, length: 0.5, volume: 0.16 });
    tone(ac, d, { freq: [500, 1500], at: t + BEATS.pop, length: 0.07, volume: 0.6 });
  },
  (ac, d, t) => { // 부글부글, 칙 칙 칙
    tone(ac, d, { type: 'sawtooth', freq: [80, 110, 240], at: t + 0.05, length: 0.9, volume: 0.2 });
    for (const beat of BEATS.steam) {
      click(ac, d, { at: t + beat, freq: 3600, length: 0.34, volume: 1.1 });
      tone(ac, d, { type: 'square', freq: [1150, 1320], at: t + beat, length: 0.16, volume: 0.07 });
    }
  },
  (ac, d, t) => tone(ac, d, { type: 'triangle', freq: [300, 560, 380], at: t + 0.3, length: 0.5, volume: 0.45 }), // 흐응~
  (ac, d, t) => [0, 1, 2, 3, 4, 5].forEach((i) => // 똑 딱 똑 딱
    tone(ac, d, { freq: i % 2 ? [620, 560] : [920, 840], at: t + 0.1 + i * 0.35, length: 0.08, volume: 0.5 })),
  (ac, d, t) => [784, 659, 523, 784, 659, 523].forEach((f, i) => // 빠이빠이
    tone(ac, d, { type: 'triangle', freq: f, at: t + 0.1 + i * 0.16 + (i > 2 ? 0.3 : 0), length: 0.24, volume: 0.4 })),
];
export function emoteSound(ac, dest, at, id) {
  EMOTE_SOUNDS[id]?.(ac, dest, at);
}

/** 폰은 화면을 만진 순간에만 소리를 켤 수 있다. */
function unlock() {
  if (muted) return;
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContext) return;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createDynamicsCompressor();
    const master = ctx.createGain();
    master.gain.value = 0.6;
    out.connect(master).connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

function play(sound, delay = 0, arg) {
  if (!muted && ctx?.state === 'running') sound(ctx, out, ctx.currentTime + delay, arg);
}

export const sound = {
  init() {
    for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });
  },
  place: (delay) => play(placeSound, delay),
  flip: (delay, step) => play(flipSound, delay, step),
  emote: (id) => play(emoteSound, 0, id),
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* 이번만 적용된다. */ }
    unlock();
  },
};
