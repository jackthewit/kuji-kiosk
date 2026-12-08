// 쿠지 종이 뜯기 장면(three.js).
// 1) 위쪽 띠의 왼쪽 손잡이를 잡고 오른쪽으로 쭉 → 띠가 돌돌 말리며 뜯긴다
// 2) 띠가 떨어지면 종이를 아래로 쓸어 펼친다 → 안쪽에 상이 보인다
// 3) celebrate(): 빛·폭죽·꽃가루
import * as THREE from '../vendor/three.module.min.js';
import { sfx } from './sound.js';

const W = 3.6, H = 2.3, HS = 0.46, TAB = 0.46, L = W + TAB;
const LEFT = -W / 2 - TAB;                // 띠 왼쪽 끝(손잡이 끝)
const STRIP_Y = H / 2 - HS / 2;
const R0 = 0.2, BETA = 0.045;             // 말리는 둥근 정도
const SMAX = R0 * Math.sqrt(1 + BETA * BETA) / BETA;
const FONT = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeBack = (k) => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

export function webglOk() {
  try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl'))); } catch { return false; }
}

// ── 그림(캔버스) ──
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function fitText(g, text, maxW, size, weight = 900) {
  let s = size; g.font = `${weight} ${s}px ${FONT}`;
  while (g.measureText(text).width > maxW && s > 12) { s -= 2; g.font = `${weight} ${s}px ${FONT}`; }
  return s;
}
function wrapLines(g, text, maxW) {
  const words = String(text).split(/(\s+)/); const lines = []; let cur = '';
  for (const w of words) {
    const t = cur + w;
    if (g.measureText(t).width > maxW && cur.trim()) { lines.push(cur.trim()); cur = w.trimStart(); } else cur = t;
  }
  if (cur.trim()) lines.push(cur.trim());
  // 띄어쓰기 없이 긴 말은 글자 단위로 자른다
  const out = [];
  for (const ln of lines) {
    if (g.measureText(ln).width <= maxW) { out.push(ln); continue; }
    let c = ''; for (const ch of ln) { if (g.measureText(c + ch).width > maxW) { out.push(c); c = ch; } else c += ch; } if (c) out.push(c);
  }
  return out;
}
function dots(g, w, h, color, step = 28, r = 3) {
  g.fillStyle = color;
  for (let y = 0; y < h + step; y += step) for (let x = (y / step) % 2 ? step / 2 : 0; x < w + step; x += step) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
}

function coverTex(info) {
  return tex(1024, 654, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#ffab2e'); gr.addColorStop(0.55, '#ff7a12'); gr.addColorStop(1, '#ff5a00');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    dots(g, w, h, 'rgba(255,255,255,0.10)', 30, 3.2);
    // 띠가 붙어 있던 자리
    const sh = Math.round(h * HS / H);
    g.fillStyle = 'rgba(255,240,215,0.55)'; g.fillRect(0, 0, w, sh);
    g.fillStyle = 'rgba(160,60,0,0.45)'; for (let x = 6; x < w; x += 18) { g.beginPath(); g.arc(x, sh, 3.2, 0, Math.PI * 2); g.fill(); }
    // 테두리
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 6; rr(g, 22, sh + 18, w - 44, h - sh - 40, 26); g.stroke();
    const cx = w / 2, cy = sh + (h - sh) / 2 - 8;
    if (info.logo) {   // 행사 로고: 흰 판 위에
      const lg = info.logo, bw = w * 0.5, bh = (h - sh) * 0.5, k = Math.min(bw / lg.width, bh / lg.height);
      const iw = lg.width * k, ih = lg.height * k, top = cy - ih / 2 - 46;
      g.fillStyle = '#fff'; rr(g, cx - iw / 2 - 34, top, iw + 68, ih + 112, 22); g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 6; rr(g, cx - iw / 2 - 20, top + 14, iw + 40, ih + 84, 14); g.stroke();
      g.drawImage(lg, cx - iw / 2, top + 28, iw, ih);
      g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
      fitText(g, info.cover || 'LUCKY KUJI', iw, 30, 900); g.fillText(info.cover || 'LUCKY KUJI', cx, top + 28 + ih + 34);
      g.fillStyle = '#fff'; fitText(g, info.eventName || '', w - 120, 32, 800); g.fillText(info.eventName || '', cx, h - 42);
    } else {
    // 가운데 마름모 휘장
    g.save(); g.translate(cx, cy); g.rotate(Math.PI / 4);
    g.fillStyle = '#fff'; rr(g, -118, -118, 236, 236, 26); g.fill();
    g.strokeStyle = '#ff7a12'; g.lineWidth = 8; rr(g, -100, -100, 200, 200, 18); g.stroke();
    g.restore();
    g.fillStyle = '#ff6a00'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, info.cover || 'LUCKY KUJI', 210, 40, 900); g.fillText(info.cover || 'LUCKY KUJI', cx, cy - 26);
    g.fillStyle = '#2a1600'; fitText(g, '?', 200, 92, 900); g.fillText('?', cx, cy + 34);
    // 행사 이름
    g.fillStyle = '#fff'; fitText(g, info.eventName || '', w - 120, 44, 800);
    g.fillText(info.eventName || '', cx, h - 64);
    }
    // 번호·바코드
    g.textAlign = 'left'; g.font = `800 30px ${FONT}`; g.fillStyle = 'rgba(255,255,255,0.9)';
    if (info.slot) g.fillText(`No.${String(info.slot).padStart(3, '0')}`, 52, sh + 58);
    g.fillStyle = 'rgba(40,20,0,0.55)';
    let bx = w - 220; for (let i = 0; i < 34; i++) { const bw = [2, 3, 5][(i * 7 + (info.slot || 1)) % 3]; g.fillRect(bx, sh + 40, bw, 38); bx += bw + 3; }
    // 별
    g.fillStyle = 'rgba(255,255,255,0.85)';
    [[130, 330, 16], [880, 300, 20], [190, 480, 11], [835, 470, 13]].forEach(([x, y, r]) => star(g, x, y, r));
  });
}
function star(g, x, y, r) {
  g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? r * 0.42 : r; g.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad); } g.closePath(); g.fill();
}

function stripTex() {
  const w = 2048, h = Math.round(2048 * HS / L);
  return tex(w, h, (g) => {
    const tabW = Math.round(w * TAB / L);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#ff8a00'); gr.addColorStop(1, '#e85d00');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // 빗금
    g.strokeStyle = 'rgba(255,255,255,0.13)'; g.lineWidth = 14;
    for (let x = -h; x < w + h; x += 46) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.stroke(); }
    // 손잡이
    g.fillStyle = '#fff'; rr(g, 6, 8, tabW - 4, h - 16, 18); g.fill();
    g.fillStyle = '#ff6a00'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${Math.round(h * 0.3)}px ${FONT}`; g.fillText('OPEN', tabW / 2 + 2, h * 0.36);
    g.beginPath(); const ay = h * 0.68; g.moveTo(tabW / 2 - 40, ay - 16); g.lineTo(tabW / 2 + 26, ay - 16); g.lineTo(tabW / 2 + 26, ay - 32); g.lineTo(tabW / 2 + 58, ay); g.lineTo(tabW / 2 + 26, ay + 32); g.lineTo(tabW / 2 + 26, ay + 16); g.lineTo(tabW / 2 - 40, ay + 16); g.closePath(); g.fill();
    // 안내 글씨
    g.fillStyle = '#fff'; g.font = `800 ${Math.round(h * 0.34)}px ${FONT}`;
    g.textAlign = 'left';
    const msg = '◀ 손잡이를 잡고 오른쪽으로 쭉 뜯어 주세요 ▶▶▶';
    fitText(g, msg, w - tabW - 120, Math.round(h * 0.36), 800);
    g.fillText(msg, tabW + 50, h * 0.5);
    // 아래 가장자리 타공(구멍) — 찢긴 자리처럼
    g.globalCompositeOperation = 'destination-out';
    for (let x = tabW + 9; x < w; x += 18) { g.beginPath(); g.arc(x, h + 1, 6, 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = 'source-over';
  });
}

function innerTex(info) {
  return tex(1024, 654, (g, w, h) => {
    const abai = info.theme !== 'neon';
    if (abai) {   // 흰 종이 · 검정 테두리 · 망점
      g.fillStyle = '#111'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; rr(g, 22, 22, w - 44, h - 44, 22); g.fill();
      dots(g, w, h, 'rgba(0,0,0,0.13)', 22, 3.4);
      g.fillStyle = '#fff'; rr(g, 58, 58, w - 116, h - 116, 18); g.fill();
    } else {   // 홀로그램 테두리
      const gr = g.createLinearGradient(0, 0, w, h);
      ['#ffd1f0', '#c7b8ff', '#9fe7ff', '#b6ffd8', '#fff3a8', '#ffc4e8'].forEach((c, i, a) => gr.addColorStop(i / (a.length - 1), c));
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fffdf8'; rr(g, 28, 28, w - 56, h - 56, 26); g.fill();
      dots(g, w, h, 'rgba(255,170,60,0.10)', 34, 3);
      g.fillStyle = '#fffdf8'; rr(g, 60, 60, w - 120, h - 120, 20); g.fill();
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = abai ? '#111' : '#ff6a00'; g.font = `900 40px ${FONT}`; g.fillText('🎉 축하합니다! 🎉', w / 2, 102);
    // 가운데는 메달, 경품 이름은 nameTex(다 펼친 뒤에 나타남) — 펼치는 동안 미리 보이지 않게
  });
}

// 경품 이름만 그린 투명 그림(안쪽 종이와 같은 크기·자리)
function nameTex(info) {
  return tex(1024, 654, (g, w, h) => {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#1b1530';
    let s = fitText(g, info.name || '', w - 170, 58, 900);
    g.font = `900 ${s}px ${FONT}`;
    let lines = wrapLines(g, info.name || '', w - 170);
    if (lines.length > 2) { s = 42; g.font = `900 ${s}px ${FONT}`; lines = wrapLines(g, info.name || '', w - 170).slice(0, 3); }
    const lh = s * 1.18, y0 = h - 70 - (lines.length - 1) * lh - 6;
    lines.forEach((ln, i) => g.fillText(ln, w / 2, y0 + i * lh));
  });
}

function medalTex(label, big) {
  return tex(512, 512, (g, w) => {
    const c = w / 2;
    const gold = g.createLinearGradient(0, 0, w, w); gold.addColorStop(0, '#fff1b0'); gold.addColorStop(0.35, '#f2c14e'); gold.addColorStop(0.7, '#b8860b'); gold.addColorStop(1, '#ffe08a');
    g.fillStyle = gold; g.beginPath(); g.arc(c, c, 250, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#16121f'; g.beginPath(); g.arc(c, c, 214, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(242,193,78,0.6)'; g.lineWidth = 4; g.beginPath(); g.arc(c, c, 196, 0, Math.PI * 2); g.stroke();
    g.fillStyle = big ? '#ffe08a' : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const m = /^([A-Za-z0-9]{1,2})$/.exec(label);
    if (m) {
      g.font = `900 230px ${FONT}`; g.fillText(m[1].toUpperCase(), c, c - 24);
      g.font = `900 70px ${FONT}`; g.fillText('상', c, c + 140);
    } else {
      const t = label === 'LAST' ? 'LAST ONE' : label;
      const parts = t.length > 6 && t.includes(' ') ? t.split(' ') : [t];
      parts.forEach((p, i) => { fitText(g, p, 330, 120, 900); g.fillText(p, c, c + (i - (parts.length - 1) / 2) * 112); });
    }
  });
}

function flapInnerTex(info, img) {
  return tex(1024, 654, (g, w, h) => {
    const abai = info.theme !== 'neon';
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, abai ? '#1a1a1a' : '#2b1d58'); gr.addColorStop(1, abai ? '#0c0c0c' : '#170f33');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    dots(g, w, h, abai ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)', abai ? 22 : 30, 3);
    g.strokeStyle = abai ? 'rgba(255,255,255,0.9)' : 'rgba(255,214,120,0.8)'; g.lineWidth = 5; rr(g, 24, 24, w - 48, h - 48, 24); g.stroke();
    if (img) {
      const bw = w - 140, bh = h - 120, k = Math.min(bw / img.width, bh / img.height);
      const iw = img.width * k, ih = img.height * k;
      g.fillStyle = '#fff'; rr(g, (w - iw) / 2 - 14, (h - ih) / 2 - 14, iw + 28, ih + 28, 20); g.fill();
      g.drawImage(img, (w - iw) / 2, (h - ih) / 2, iw, ih);
    } else {
      // 선물 상자
      const cx = w / 2, cy = h / 2 + 10;
      g.fillStyle = '#ff5fa2'; rr(g, cx - 150, cy - 70, 300, 200, 18); g.fill();
      g.fillStyle = '#ff83ba'; rr(g, cx - 170, cy - 120, 340, 70, 14); g.fill();
      g.fillStyle = '#ffd34d'; g.fillRect(cx - 24, cy - 120, 48, 320);
      g.beginPath(); g.ellipse(cx - 62, cy - 140, 62, 34, -0.5, 0, Math.PI * 2); g.ellipse(cx + 62, cy - 140, 62, 34, 0.5, 0, Math.PI * 2); g.fill();
    }
  });
}

function glowTex(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,220,140,0.5)') {
  return tex(256, 256, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, inner); r.addColorStop(0.35, mid); r.addColorStop(1, 'rgba(255,200,100,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, w);
  });
}
function raysTex() {
  return tex(1024, 1024, (g, w) => {
    const c = w / 2; g.translate(c, c);
    for (let i = 0; i < 24; i++) {
      g.rotate(Math.PI * 2 / 24);
      const gr = g.createLinearGradient(0, 0, c, 0); gr.addColorStop(0, 'rgba(255,230,150,0.9)'); gr.addColorStop(1, 'rgba(255,200,80,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(c, -c * 0.09); g.lineTo(c, c * 0.09); g.closePath(); g.fill();
    }
  });
}

// ── 장면 ──
export class TearScene {
  constructor(host, hooks = {}) {
    this.host = host; this.hooks = hooks;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    host.appendChild(r.domElement);
    r.domElement.style.touchAction = 'none';
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    this.camera.position.set(0, 0, 10);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(-2.5, 3, 6); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xc9b6ff, 0.6); rim.position.set(3, -2, 4); this.scene.add(rim);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.fx = new THREE.Group(); this.scene.add(this.fx);
    this.tweens = new Set();
    this.parts = [];
    this.stage = 'idle';
    this.ray = new THREE.Raycaster();
    this.glowT = glowTex(); this.sparkT = glowTex('rgba(255,255,255,1)', 'rgba(255,255,255,0.35)');
    this._onResize = () => this.resize();
    this.ro = new ResizeObserver(this._onResize); this.ro.observe(host);
    this.resize();
    const el = r.domElement;
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => el.addEventListener(t, (e) => this.up(e)));
    el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.hooks.onLost?.(); });
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), a = this.camera.aspect;
    const zFor = (nw, nh) => Math.max(nw / (2 * t * a), nh / (2 * t));
    this.zClosed = zFor(L * 1.1, H * 2.05);
    this.zOpen = zFor(W * 1.18, H * 2.3);
    if (this.stage === 'idle' || this.stage === 'tear' || this.stage === 'enter') this.camera.position.z = this.zClosed;
    this.vw = w; this.vh = h;
  }

  tween(dur, fn, ease = easeOut) {
    return new Promise((res) => this.tweens.add({ t0: performance.now(), dur: dur * 1000, fn, ease, res }));
  }

  clearTicket() {
    for (const o of this.parts) {
      o.parent?.remove(o);
      o.traverse?.((m) => { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } });
    }
    this.parts = [];
    this.root.position.set(0, 0, 0); this.root.scale.setScalar(1); this.root.rotation.set(0, 0, 0);
    this.camera.position.z = this.zClosed; this.focused = false; this.flapSound = false; this.card = null; this.drag = null;
    this.tweens.clear();
  }
  clearFx() {
    for (const o of [...this.fx.children]) { this.fx.remove(o); o.geometry?.dispose(); if (o.material) { o.material.dispose(); } }
    this.bursts = []; this.confetti = null; this.rays = null; this.glow = null;
  }
  reset() { this.clearTicket(); this.clearFx(); this.stage = 'idle'; sfx.tearStop(); this.hooks.onStage?.('idle'); }

  // info: { grade, name, tier, img(Image|null), slot, cover, eventName, gradeText }
  async play(info) {
    this.reset();
    this.info = info;
    const mat = (map, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0, ...extra });

    // 안쪽(상)
    const base = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat(innerTex(info)));
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.02, H + 0.02), new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 1 }));
    back.rotation.y = Math.PI; back.position.z = -0.004;
    const medal = new THREE.Mesh(new THREE.CircleGeometry(0.62, 64), new THREE.MeshStandardMaterial({ map: medalTex(info.grade, info.tier === 'top'), roughness: 0.4, metalness: 0.15, transparent: true }));
    medal.position.set(0, 0.16, 0.006); medal.scale.setScalar(0.001);
    this.medal = medal;
    const nameP = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: nameTex(info), transparent: true, opacity: 0, depthWrite: false }));
    nameP.position.z = 0.005; nameP.visible = false;
    this.nameP = nameP;
    // 덮개(접힌 종이) — 아래 가장자리를 축으로 펼쳐진다
    const pivot = new THREE.Group(); pivot.position.set(0, -H / 2, 0.014);
    const fg = new THREE.PlaneGeometry(W, H, 1, 24), bg = new THREE.PlaneGeometry(W, H, 1, 24);
    const front = new THREE.Mesh(fg, mat(coverTex(info))); front.position.y = H / 2;
    const inner = new THREE.Mesh(bg, mat(flapInnerTex(info, info.img))); inner.position.y = H / 2; inner.rotation.x = Math.PI;
    pivot.add(front, inner);
    this.flap = { pivot, fg, bg, f0: fg.attributes.position.array.slice(), b0: bg.attributes.position.array.slice(), angle: 0 };
    // 뜯는 띠
    const sg = new THREE.PlaneGeometry(L, HS, 170, 1);
    const sm = new THREE.MeshStandardMaterial({ map: stripTex(), roughness: 0.75, side: THREE.DoubleSide, transparent: true, alphaTest: 0.4 });
    const strip = new THREE.Mesh(sg, sm);
    strip.position.set(-TAB / 2, STRIP_Y, 0.03);
    this.strip = { mesh: strip, geo: sg, x0: Float32Array.from({ length: sg.attributes.position.count }, (_, i) => sg.attributes.position.getX(i) + L / 2), s: 0, target: 0, crack: 0.1 };
    // 그림자처럼 받쳐 주는 판
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.5, H * 1.5), new THREE.MeshBasicMaterial({ map: glowTex('rgba(0,0,0,0.55)', 'rgba(0,0,0,0.25)'), transparent: true, depthWrite: false }));
    shadow.position.set(0.1, -0.15, -0.3);
    const card = new THREE.Group(); card.add(shadow, back, base, nameP, medal, pivot, strip);
    this.card = card;
    this.root.add(card); this.parts.push(card);
    this.applyStrip(0); this.applyFlap(0);

    // 들어오는 움직임
    this.stage = 'enter'; this.hooks.onStage?.('enter');
    card.scale.setScalar(0.2); card.rotation.set(0.6, -0.5, -0.5); card.position.set(0, -1.2, 0);
    sfx.whoosh();
    await this.tween(0.75, (k) => { card.scale.setScalar(0.2 + 0.8 * k); card.rotation.set(0.6 * (1 - k), -0.5 * (1 - k), -0.5 * (1 - k)); card.position.y = -1.2 * (1 - k); }, easeBack);
    card.scale.setScalar(1); card.rotation.set(0, 0, 0); card.position.set(0, 0, 0);
    this.stage = 'tear'; this.hooks.onStage?.('tear');
    this.idleSince = performance.now();
    return new Promise((res) => { this._revealed = res; });
  }

  // ── 띠 모양: 뜯긴 길이 s 만큼 왼쪽부터 돌돌 말린다 ──
  applyStrip(s) {
    const { geo, x0 } = this.strip, pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = x0[i];
      let x = u, z = 0, y = pos.getY(i);
      if (u < s) {
        const d = Math.min(s - u, SMAX * 0.985);
        const phi = -Math.log(1 - d / SMAX) / BETA, r = R0 * Math.exp(-BETA * phi);
        x = s - r * Math.sin(phi); z = R0 - r * Math.cos(phi);
      }
      pos.setX(i, x - L / 2); pos.setZ(i, z);
      void y;
    }
    pos.needsUpdate = true; geo.computeVertexNormals();
  }

  // ── 덮개 각도(0=닫힘, π=다 펼침). 위쪽이 조금 휘어 종이 느낌 ──
  applyFlap(a) {
    const f = this.flap; f.angle = a;
    f.pivot.rotation.x = -a;
    const bend = 0.32 * Math.sin(a);
    const pf = f.fg.attributes.position, pb = f.bg.attributes.position;
    for (let i = 0; i < pf.count; i++) {
      const v = (f.f0[i * 3 + 1] + H / 2) / H;
      pf.setZ(i, bend * v * v);
      const vb = (-f.b0[i * 3 + 1] + H / 2) / H;   // 뒤판은 위아래가 뒤집혀 있다
      pb.setZ(i, -bend * vb * vb);
    }
    pf.needsUpdate = true; pb.needsUpdate = true; f.fg.computeVertexNormals(); f.bg.computeVertexNormals();
    const k = easeInOut(a / Math.PI);
    if (!this.focused) {
      this.root.position.y = (H / 2) * k;
      this.camera.position.z = this.zClosed + (this.zOpen - this.zClosed) * k;
    }
  }

  // 화면 좌표 → 카드 위 좌표(z=0 평면)
  toCard(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p)) return null;
    return this.root.worldToLocal(p);
  }
  // 카드 위 좌표 → 화면 좌표(안내 손가락 자리)
  toScreen(x, y, z = 0) {
    const v = new THREE.Vector3(x, y, z); this.root.localToWorld(v); v.project(this.camera);
    return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh };
  }
  hintPath() {
    if (this.stage === 'tear') { const a = this.toScreen(LEFT + TAB * 0.5 + this.strip.s, STRIP_Y), b = this.toScreen(W / 2, STRIP_Y); return { x: a.x, y: a.y, dx: b.x - a.x, dy: 0 }; }
    if (this.stage === 'open') { const a = this.toScreen(0, H / 2 - 0.15), b = this.toScreen(0, -H / 2 - 0.4); return { x: a.x, y: a.y, dx: 0, dy: b.y - a.y }; }
    return null;
  }

  down(e) {
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), a0: this.flap?.angle || 0 };
    this.idleSince = performance.now();
    if (this.stage === 'tear') { sfx.tearStart(); this.move(e); }
  }
  move(e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.idleSince = performance.now();
    if (this.stage === 'tear') {
      const p = this.toCard(e); if (!p) return;
      const dx = this.drag.lx == null ? 0 : Math.max(0, p.x - this.drag.lx); this.drag.lx = p.x;
      this.strip.target = clamp(Math.max(this.strip.target + dx, p.x - LEFT - TAB * 0.35), 0, L);
    } else if (this.stage === 'open') {
      const top = this.toScreen(0, H / 2), bot = this.toScreen(0, -H / 2);
      const hpx = Math.max(60, bot.y - top.y);
      const a = clamp(this.drag.a0 + ((e.clientY - this.drag.y) / (hpx * 1.15)) * Math.PI, 0, Math.PI);
      if (a > 0.02 && !this.flapSound) { this.flapSound = true; sfx.flap(); }
      this.applyFlap(a);
    }
  }
  up(e) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const d = this.drag; this.drag = null;
    if (this.stage === 'tear') { sfx.tearSpeed(0); if (this.strip.target > L * 0.8) this.strip.target = L; }
    if (this.stage === 'open') {
      const tap = Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10 && performance.now() - d.t < 400;
      if (tap || this.flap.angle > Math.PI * 0.3) this.openAll();
      else { const a0 = this.flap.angle; this.tween(0.3, (k) => this.applyFlap(a0 * (1 - k))); this.flapSound = false; }
    }
  }

  async rip() {
    this.stage = 'rip'; this.hooks.onStage?.('rip');
    sfx.tearStop(); sfx.rip(); setTimeout(() => sfx.whoosh(), 120);
    const m = this.strip.mesh; m.material.alphaTest = 0; m.material.transparent = true;
    const p0 = m.position.clone();
    await this.tween(0.75, (k) => {
      m.position.set(p0.x + 2.6 * k, p0.y + 1.9 * k - 0.4 * k * k, p0.z + 1.2 * k);
      m.rotation.set(0.9 * k, 0.7 * k, -1.4 * k); m.material.opacity = 1 - k * k;
    }, (k) => k);
    m.visible = false;
    this.stage = 'open'; this.hooks.onStage?.('open');
    this.idleSince = performance.now();
  }

  async openAll() {
    if (this.stage !== 'open') return;
    this.stage = 'opening'; this.hooks.onStage?.('opening');
    if (!this.flapSound) sfx.flap();
    const a0 = this.flap.angle;
    await this.tween(0.55 * (1 - a0 / Math.PI) + 0.15, (k) => this.applyFlap(a0 + (Math.PI - a0) * k), easeOut);
    this.applyFlap(Math.PI);
    this.stage = 'reveal'; this.hooks.onStage?.('reveal');
    // 메달이 톡 튀어나오며 한 바퀴
    const m = this.medal;
    sfx.pick();
    await this.tween(0.85, (k) => { m.scale.setScalar(Math.max(0.001, easeBack(k) * 1.0)); m.rotation.y = (1 - easeOut(k)) * Math.PI * 2; m.position.z = 0.006 + Math.sin(k * Math.PI) * 0.4; });
    m.rotation.y = 0; m.scale.setScalar(1); m.position.z = 0.006;
    const n = this.nameP;
    if (n) { n.visible = true; await this.tween(0.35, (k) => { n.material.opacity = k; n.position.y = -0.08 * (1 - k); }); n.material.opacity = 1; n.position.y = 0; }
    this.stage = 'done';
    this._revealed?.();
  }

  // 결과 글이 아래쪽에 뜨도록 카드를 위로 올리고 알맞게 줄인다(frac: 카드가 쓸 화면 윗부분 비율)
  focusTop(frac = 0.55) {
    this.focused = true;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const z = this.camera.position.z, vh = 2 * z * t, vw = vh * this.camera.aspect;
    const s = Math.min(1, (frac * vh * 0.9) / (2 * H), (vw * 0.9) / W);
    const yc = vh / 2 - (frac * vh) / 2;
    const y0 = this.root.position.y, s0 = this.root.scale.x, y1 = yc + (H / 2) * s;
    return this.tween(0.7, (k) => { this.root.position.y = y0 + (y1 - y0) * k; this.root.scale.setScalar(s0 + (s - s0) * k); }, easeInOut);
  }

  // ── 축하: 빛·폭죽·꽃가루 ──
  celebrate(big = false) {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    glow.position.set(0, 0, -1); glow.scale.setScalar(0.1); this.fx.add(glow); this.glow = glow;
    const gmax = this.info?.theme === 'neon' ? 0.55 : 0.3; this.glowMax = gmax;
    this.tween(0.6, (k) => { glow.scale.setScalar(2 + 5 * k); glow.material.opacity = gmax * k; });
    if (big) {
      const rays = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ map: raysTex(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      rays.position.z = -2; this.fx.add(rays); this.rays = rays;
      this.tween(1, (k) => { rays.material.opacity = 0.75 * k; rays.scale.setScalar(0.4 + 0.6 * k); });
    }
    sfx.fanfare(big);
    setTimeout(() => sfx.sparkle(), big ? 1500 : 350);
    this.bursts = [];
    const n = big ? 16 : 7, span = big ? 4.5 : 2.4;
    for (let i = 0; i < n; i++) setTimeout(() => this.firework(big), (big ? 300 : 120) + (i / n) * span * 1000 + Math.random() * 200);
    if (big) for (let i = 0; i < 6; i++) setTimeout(() => this.firework(true), 5200 + i * 900);
    this.makeConfetti(big ? 460 : 260);
  }

  firework(big) {
    if (this.stage === 'idle') return;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const zf = -1.5, dist = this.camera.position.z - zf, vh = 2 * dist * t, vw = vh * this.camera.aspect;
    const cx = (Math.random() - 0.5) * vw * 0.8, cy = (Math.random() * 0.6 - 0.05) * vh * 0.5 + vh * 0.08;
    const N = big ? 220 : 160;
    const pal = [[1, 0.35, 0.55], [1, 0.82, 0.25], [0.45, 0.8, 1], [0.7, 0.5, 1], [0.4, 1, 0.65], [1, 1, 1]];
    const c1 = pal[Math.floor(Math.random() * pal.length)], c2 = pal[Math.floor(Math.random() * pal.length)];
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), vel = new Float32Array(N * 3);
    const sp = (big ? 4.2 : 3.3) * (0.8 + Math.random() * 0.4);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, rr2 = Math.sqrt(1 - u * u), m = sp * (0.85 + Math.random() * 0.3);
      vel[i * 3] = rr2 * Math.cos(th) * m; vel[i * 3 + 1] = rr2 * Math.sin(th) * m; vel[i * 3 + 2] = u * m * 0.4;
      pos[i * 3] = cx; pos[i * 3 + 1] = cy; pos[i * 3 + 2] = zf;
      const c = i % 3 ? c1 : c2; col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({ size: big ? 0.34 : 0.28, map: this.sparkT, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(g, m); this.fx.add(pts);
    this.bursts.push({ pts, vel, life: 0, max: 1.7 + Math.random() * 0.5 });
    sfx.pop(); sfx.crackle(big ? 16 : 9);
  }

  makeConfetti(n) {
    const geo = new THREE.PlaneGeometry(0.12, 0.07);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const vh = 2 * (this.camera.position.z - 1) * t, vw = vh * this.camera.aspect;
    const pal = ['#ff4d8d', '#ffd23f', '#3ec1ff', '#8f6bff', '#41e08f', '#ffffff', '#ff8a2a'];
    const c = new THREE.Color();
    const items = [];
    for (let i = 0; i < n; i++) {
      c.set(pal[i % pal.length]); mesh.setColorAt(i, c);
      const fromSide = i % 2 ? -1 : 1;
      items.push({
        p: new THREE.Vector3(fromSide * vw * 0.5, -vh * 0.15 + Math.random() * vh * 0.2, 1 + Math.random()),
        v: new THREE.Vector3(-fromSide * (2 + Math.random() * 4.5), 5 + Math.random() * 6, (Math.random() - 0.5) * 1.5),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 6),
        delay: Math.random() * 0.25,
      });
    }
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    this.fx.add(mesh);
    this.confetti = { mesh, items, vh };
  }

  updateFx(dt) {
    const tmp = new THREE.Object3D();
    if (this.confetti) {
      const { mesh, items, vh } = this.confetti;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.delay > 0) { it.delay -= dt; tmp.position.set(0, -999, 0); tmp.updateMatrix(); mesh.setMatrixAt(i, tmp.matrix); continue; }
        it.v.y -= 7.5 * dt; it.v.multiplyScalar(1 - 1.6 * dt);
        if (it.v.y < -1.6) it.v.y = -1.6 + Math.sin(performance.now() / 300 + i) * 0.3;
        it.v.x += Math.sin(performance.now() / 500 + i * 1.7) * dt * 0.8;
        it.p.addScaledVector(it.v, dt);
        it.r.x += it.w.x * dt; it.r.y += it.w.y * dt; it.r.z += it.w.z * dt;
        tmp.position.copy(it.p); tmp.rotation.copy(it.r); tmp.updateMatrix(); mesh.setMatrixAt(i, tmp.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (items.every((it) => it.p.y < -vh)) { this.fx.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); this.confetti = null; }
    }
    if (this.bursts) {
      for (const b of [...this.bursts]) {
        b.life += dt; const pos = b.pts.geometry.attributes.position, v = b.vel;
        for (let i = 0; i < pos.count; i++) {
          v[i * 3 + 1] -= 1.6 * dt; v[i * 3] *= 1 - 1.4 * dt; v[i * 3 + 1] *= 1 - 1.4 * dt; v[i * 3 + 2] *= 1 - 1.4 * dt;
          pos.array[i * 3] += v[i * 3] * dt; pos.array[i * 3 + 1] += v[i * 3 + 1] * dt; pos.array[i * 3 + 2] += v[i * 3 + 2] * dt;
        }
        pos.needsUpdate = true;
        const k = b.life / b.max;
        b.pts.material.opacity = k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3) * (0.6 + Math.random() * 0.4);
        if (k >= 1) { this.fx.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); this.bursts.splice(this.bursts.indexOf(b), 1); }
      }
    }
    if (this.rays) this.rays.rotation.z += dt * 0.25;
    if (this.glow) this.glow.material.opacity = (this.glowMax || 0.45) * (0.85 + Math.sin(performance.now() / 400) * 0.15);
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    for (const t of [...this.tweens]) {
      const k = clamp((now - t.t0) / t.dur, 0, 1);
      t.fn(t.ease(k));
      if (k >= 1) { this.tweens.delete(t); t.res(); }
    }
    if (this.stage === 'tear') {
      const st = this.strip;
      let speed = 0;
      if (st.target > st.s) { const step = Math.min(st.target - st.s, 5.5 * dt); st.s += step; speed = step / dt; }
      if (this.drag) sfx.tearSpeed(clamp(speed / 3.2, 0, 1));
      while (st.s > st.crack) { if (speed > 0) sfx.tearCrack(); st.crack += 0.13; }
      this.applyStrip(st.s);
      this.hooks.onProgress?.(st.s / L);
      if (st.s >= L - 0.001) this.rip();
    }
    // 가만히 있을 때 카드가 살짝 숨 쉬듯
    if (this.card && (this.stage === 'tear' || this.stage === 'open')) {
      const tt = now / 1000; const tilt = this.stage === 'tear' ? 1 : 0.5; this.card.rotation.x = -0.22 * tilt + Math.sin(tt * 0.9) * 0.03; this.card.rotation.y = 0.16 * tilt + Math.sin(tt * 0.7) * 0.04;
    } else if (this.card && this.stage === 'done') {
      const tt = now / 1000; this.card.rotation.y = Math.sin(tt * 0.8) * 0.06; this.card.rotation.x *= 0.95;
    }
    this.updateFx(dt);
    if (this.hooks.onFrame) this.hooks.onFrame();
    if (!this.lost) this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.reset();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
