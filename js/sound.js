// 소리는 파일 없이 브라우저가 직접 만든다(인터넷이 느려도 바로 난다).
// 아이패드는 첫 손가락 터치 뒤에야 소리를 낼 수 있어서, 첫 터치 때 unlock()을 부른다.
let ac = null, master = null, noiseBuf = null, on = true, vol = 0.8;
let tearSrc = null, tearGain = null, tearFilt = null;

export function setSound(enabled, volume) { on = enabled !== false; vol = volume ?? vol; if (master) master.gain.value = on ? vol : 0; }

export function unlock() {
  try {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = on ? vol : 0;
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
      master.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
  } catch { /* 소리 없이도 돌아간다 */ }
}
const ok = () => ac && master && on;
const T = () => ac.currentTime;

function tone(freq, t0, dur, { type = 'sine', gain = 0.3, attack = 0.005, to = null, dest = master } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(t0, dur, { gain = 0.3, type = 'bandpass', freq = 2000, q = 1, to = null, attack = 0.003 } = {}) {
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
  if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
}

export const sfx = {
  tap() { if (!ok()) return; tone(880, T(), 0.08, { type: 'triangle', gain: 0.18 }); },
  tick(i = 0) { if (!ok()) return; tone(1400 + (i % 2) * 300, T(), 0.05, { type: 'square', gain: 0.06 }); },
  check() { if (!ok()) return; const t = T(); tone(660, t, 0.12, { type: 'triangle', gain: 0.2 }); tone(990, t + 0.08, 0.2, { type: 'triangle', gain: 0.2 }); },
  pick() { if (!ok()) return; const t = T(); tone(520, t, 0.35, { type: 'sine', gain: 0.25, to: 1560 }); noise(t, 0.4, { gain: 0.08, freq: 3000, to: 8000 }); },
  whoosh() { if (!ok()) return; noise(T(), 0.5, { gain: 0.25, type: 'bandpass', freq: 600, to: 3500, q: 0.7, attack: 0.05 }); },

  // 종이 찢는 소리: 계속 흐르는 잡음의 크기를 손 빠르기에 맞춘다 + 구멍(타공) 지날 때마다 딱딱
  tearStart() {
    if (!ok() || tearSrc) return;
    tearSrc = ac.createBufferSource(); tearSrc.buffer = noiseBuf; tearSrc.loop = true;
    tearFilt = ac.createBiquadFilter(); tearFilt.type = 'bandpass'; tearFilt.frequency.value = 2600; tearFilt.Q.value = 0.9;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    tearGain = ac.createGain(); tearGain.gain.value = 0;
    tearSrc.connect(hp); hp.connect(tearFilt); tearFilt.connect(tearGain); tearGain.connect(master); tearSrc.start();
  },
  tearSpeed(v) {   // v: 0~1
    if (!tearGain) return;
    const t = T();
    tearGain.gain.setTargetAtTime(Math.min(0.55, v * 0.7) * (0.75 + Math.random() * 0.5), t, 0.02);
    tearFilt.frequency.setTargetAtTime(1800 + v * 2600 + Math.random() * 600, t, 0.03);
  },
  tearCrack() { if (!ok()) return; noise(T(), 0.03 + Math.random() * 0.03, { gain: 0.12 + Math.random() * 0.12, type: 'highpass', freq: 2500 + Math.random() * 2000, q: 0.5, attack: 0.001 }); },
  tearStop() {
    if (!tearSrc) return;
    const s = tearSrc, g = tearGain; tearSrc = null; tearGain = null;
    try { g.gain.setTargetAtTime(0, T(), 0.03); s.stop(T() + 0.2); } catch { /* */ }
  },
  rip() { if (!ok()) return; const t = T(); noise(t, 0.22, { gain: 0.5, type: 'bandpass', freq: 3200, to: 1200, q: 0.8, attack: 0.004 }); noise(t + 0.03, 0.12, { gain: 0.3, type: 'highpass', freq: 4000 }); },
  flap() { if (!ok()) return; noise(T(), 0.28, { gain: 0.3, type: 'lowpass', freq: 1800, to: 500, q: 0.5, attack: 0.02 }); },

  drumroll(dur = 1.1) {
    if (!ok()) return; const t = T();
    for (let i = 0, n = Math.floor(dur * 26); i < n; i++) noise(t + i / 26, 0.07, { gain: 0.05 + (i / n) * 0.22, type: 'bandpass', freq: 220, q: 1.2 });
  },
  pop() { if (!ok()) return; const t = T(); noise(t, 0.35, { gain: 0.55, type: 'lowpass', freq: 1400, to: 120, q: 0.6, attack: 0.002 }); tone(120, t, 0.25, { gain: 0.35, to: 40 }); },
  crackle(n = 14) {
    if (!ok()) return; const t = T();
    for (let i = 0; i < n; i++) noise(t + 0.25 + Math.random() * 0.9, 0.025, { gain: 0.05 + Math.random() * 0.12, type: 'highpass', freq: 5000 + Math.random() * 3000 });
  },
  sparkle() { if (!ok()) return; const t = T(); [2093, 2637, 3136, 4186].forEach((f, i) => tone(f, t + i * 0.06, 0.4, { type: 'sine', gain: 0.07 })); },

  // 짜잔! 큰 상(top)이면 더 길고 화려하게
  fanfare(big = false) {
    if (!ok()) return; const t = T();
    const chord = (fs, t0, d, g = 0.1) => fs.forEach((f) => { tone(f, t0, d, { type: 'sawtooth', gain: g * 0.45 }); tone(f * 2, t0, d * 0.8, { type: 'triangle', gain: g * 0.5 }); });
    if (!big) {
      [[523, 0], [659, 0.1], [784, 0.2]].forEach(([f, dt]) => tone(f, t + dt, 0.18, { type: 'square', gain: 0.12 }));
      chord([523, 659, 784, 1047], t + 0.32, 1.1, 0.12);
      noise(t + 0.32, 0.5, { gain: 0.15, type: 'highpass', freq: 6000 });
    } else {
      [[392, 0], [392, 0.12], [392, 0.24], [523, 0.38]].forEach(([f, dt]) => tone(f, t + dt, dt < 0.3 ? 0.1 : 0.3, { type: 'square', gain: 0.13 }));
      chord([523, 659, 784], t + 0.7, 0.35, 0.12);
      chord([587, 740, 880], t + 1.05, 0.35, 0.12);
      chord([659, 831, 988, 1319], t + 1.4, 1.8, 0.14);
      noise(t + 1.4, 1.2, { gain: 0.2, type: 'highpass', freq: 7000 });
      [2093, 2349, 2637, 3136, 3520, 4186].forEach((f, i) => tone(f, t + 1.5 + i * 0.07, 0.5, { gain: 0.05 }));
    }
  },
  lastOne() { if (!ok()) return; const t = T(); [784, 988, 1175, 1568].forEach((f, i) => tone(f, t + i * 0.09, 0.5, { type: 'triangle', gain: 0.15 })); },
};
