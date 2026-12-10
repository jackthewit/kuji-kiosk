import { CONFIG } from './config.js';
import { localRpc, useLocalKey } from './local.js';

// 이 컴퓨터에서 미리 보기(localhost)로 열면 늘 체험 모드다 — 시험·연습이 실제 기록을 건드리지 않게.
// 이 컴퓨터에서 실서버를 보려면 localStorage 'kj:live' 를 '1' 로 둔다. 배포 주소에서 ?demo=1 을 붙이면 체험 모드.
const HERE = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const Q = new URLSearchParams(location.search);
let forced = false, mode = null;
try { forced = localStorage.getItem('kj:live') === '1'; mode = localStorage.getItem('kj:mode'); } catch { /* 저장이 막힌 브라우저 */ }
const DEMO = Q.get('demo') === '1';
const HAS_SERVER = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
// 자동 모드(kj:mode=auto): 인터넷이 되면 서버로 뽑고, 끊기면 이 기기 안의 사본(kj:off)으로 뽑는다.
//   이 기기에서 한 번이라도 오프라인으로 뽑으면(kj:dirty) 그날은 계속 이 기기 사본으로 간다 — 서버로 돌아가면 그 뽑기가 빠진 채(리셋처럼) 보이니까.
//   인터넷이 될 때는 1분마다, 그리고 뽑을 때마다 서버 내용으로 사본을 새로 맞춘다(관리자 비밀번호 kj:pw 가 이 기기에 저장됨).
// 오프라인 모드(kj:mode=off, 예전 방식): 늘 이 기기 사본으로만.
// 배포된 키오스크 화면은 버튼을 누르지 않아도 늘 자동 모드(공개 자료로 사본을 맞춘다).
// 관리자 화면은 이 기기에 사본이 있을 때만(= 이 기기가 키오스크로 쓰인 적이 있을 때).
let hasCopy0 = false;
try { hasCopy0 = !!localStorage.getItem('kj:off'); } catch { /* */ }
const IS_KIOSK = !/admin\.html$/.test(location.pathname);
export const AUTO = HAS_SERVER && !DEMO && mode !== 'off' && (mode === 'auto' || ((!HERE || forced) && (IS_KIOSK || hasCopy0)));
export const OFFLINE = (mode === 'off' || AUTO) && !DEMO;     // 이 기기에 사본이 있는 모드
if (OFFLINE) useLocalKey('kj:off');
export const LIVE = !OFFLINE && HAS_SERVER && (!HERE || forced) && !DEMO;
let dirty = false, down = false;
try { dirty = localStorage.getItem('kj:dirty') === '1'; } catch { /* */ }
// 지금 이 기기 사본으로 돌고 있는지
const hasCopy = () => { try { return !!localStorage.getItem('kj:off'); } catch { return false; } };
// 자동 모드에서도 사본이 아직 없으면(처음 켠 기기) 서버로만
export const isLocal = () => !LIVE && !(AUTO && (!hasCopy() || (!dirty && !down)));
export const autoInfo = () => ({ auto: AUTO, dirty, down, local: isLocal() });
const listeners = new Set();
export const onModeChange = (f) => listeners.add(f);
const changed = () => listeners.forEach((f) => { try { f(autoInfo()); } catch { /* */ } });
function setDown(v) { if (down !== v) { down = v; changed(); } }
function markDirty() { if (!dirty) { dirty = true; try { localStorage.setItem('kj:dirty', '1'); } catch { /* */ } changed(); } }

// 주소의 행사 코드(…?e=코드). 없으면 관리자가 정한 「기본 행사」.
export const EV = (Q.get('e') || '').trim().toLowerCase();

// 서버 함수 부르기. 현장 인터넷이 잠깐 끊겨도 한 번 더 시도한다(retry=false면 한 번만 — 뽑기처럼 두 번 하면 안 되는 일).
class NetError extends Error { constructor(m, sent) { super(m); this.sent = sent; } }   // sent: 서버에 들어갔을 수도 있음
// 시험용: 이 컴퓨터(localhost)에서만 kj:srv 로 가짜 서버 주소를 줄 수 있다.
let SRV = CONFIG.SUPABASE_URL;
try { if (HERE && localStorage.getItem('kj:srv')) SRV = localStorage.getItem('kj:srv'); } catch { /* */ }
async function serverRpc(fn, args, { tries = 2, timeout = 9000 } = {}) {
  for (let i = 0; ; i++) {
    try {
      if (AUTO && navigator.onLine === false) throw new NetError('인터넷이 꺼져 있어요', false);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeout);
      let r;
      try {
        r = await fetch(`${SRV}/rest/v1/rpc/${fn}`, {
          method: 'POST',
          headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
          signal: ctl.signal,
        });
      } catch (e) { throw e.name === 'AbortError' ? new NetError('서버 응답이 늦어요', true) : new NetError('인터넷에 닿지 못했어요', false); }
      finally { clearTimeout(timer); }
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message || `서버 응답 ${r.status}`);
      // 관리자 비밀번호가 맞으면 그 sha256만 기억 — 인터넷이 끊겼을 때 이 기기에서 관리자 화면에 들어가려고
      if (fn === 'kj_admin' && j?.ok && args?.p_pw) sha256(args.p_pw).then((h) => { try { localStorage.setItem('kj:pwhash', h); } catch { /* */ } });
      return j;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 700));
    }
  }
}

export async function rpc(fn, args, opts = {}) {
  if (AUTO) {
    if (isLocal()) {
      if (fn === 'kj_draw' || fn === 'kj_survey') markDirty();   // 쓰기 전에 표시(사본 새로 맞추기가 덮어쓰지 않게)
      return localRpc(fn, args);
    }
    try {
      const r = await serverRpc(fn, args, opts);
      if (fn === 'kj_draw' && r?.ok) refreshLocal().catch(() => {});
      return r;
    } catch (e) {
      if (!(e instanceof NetError)) throw e;
      setDown(true);
      if (!hasCopy()) throw e;
      // 읽기·만족도는 바로 이 기기 사본으로. 뽑기는 응답이 늦었을 때만(서버에 들어갔을 수도 있어서) 다시 누르게 한다.
      if (fn === 'kj_draw' && e.sent) throw e;
      return rpc(fn, args, opts);
    }
  }
  if (!LIVE) return localRpc(fn, args);
  return serverRpc(fn, args, opts);
}

// ── 자동 모드: 서버 내용으로 이 기기 사본 맞추기 ──
const sha256 = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t || '')))].map((x) => x.toString(16).padStart(2, '0')).join('');
// 경품 사진을 작게(최대 max px, JPEG) — 아이패드 저장 공간(약 5MB)에 맞추려고
export function squeeze(dataUrl, max = 480, q = 0.82) {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height)), w = Math.round(im.width * k), h = Math.round(im.height * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
      res(c.toDataURL('image/jpeg', q));
    };
    im.onerror = () => res(null);
    im.src = dataUrl;
  });
}
const readOff = () => { try { return JSON.parse(localStorage.getItem('kj:off') || 'null'); } catch { return null; } };
// 서버에서 행사 하나를 통째로 받아 이 기기 사본(db)으로 만든다. 사진은 iv가 같으면 전 사본 것을 쓴다.
export async function buildLocal(pw, ev, progress = () => {}) {
  const d = await serverRpc('kj_admin', { p_pw: pw, p_action: 'detail', p: { ev } }, { tries: 2, timeout: 15000 });
  if (!d?.ok) throw new Error(d?.err === 'pw' ? '비밀번호가 맞지 않습니다.' : (d?.err || '서버 자료를 받지 못했어요.'));
  const st = d.state, now = Date.now(), old = readOff(), prizes = [];
  for (const [i, p] of st.prizes.entries()) {
    const prev = old?.prizes?.find((x) => x.id === p.id);
    let img = null;
    if (p.img) {
      if (prev && prev.iv === p.iv && prev.img) img = prev.img;
      else { progress(i + 1, st.prizes.length); const raw = await serverRpc('kj_img', { p_id: p.id }, { timeout: 20000 }); img = raw ? await squeeze(raw) : null; }
    }
    prizes.push({ id: p.id, ev, grade: p.grade, name: p.name, qty: p.qty, ord: p.ord, tier: p.tier, last: p.last, img, iv: p.iv, del: false, created_at: now + i });
  }
  const draws = (d.draws || []).map((x) => ({ id: x.id, ev, no: x.no, kind: x.kind, slot: x.slot, prize: x.prize, grade: x.grade, pname: x.name,
    at: x.at, void: !!x.void, void_at: x.void ? now : null, vbatch: null, got: !!x.got, got_at: x.got ? now : null, sv: x.sv || null }));
  return { meta: { pw_hash: await sha256(pw), fails: 0, lock_until: 0, cur: ev },
    events: [{ id: ev, name: st.name, sub: st.sub, open: st.open, cfg: st.cfg, rev: st.rev || 1, created_at: now, del_at: null }],
    prizes, draws, surveys: old?.surveys || [] };
}
// 비밀번호 없이 공개 자료(kj_pub·kj_img)만으로 사본 만들기. 뽑기 기록은 칸·등급·개수만 맞춘다.
export async function buildPublic(ev, progress = () => {}) {
  const r = await serverRpc('kj_pub', { p_ev: ev || null, p_rev: 0 }, { tries: 1, timeout: 9000 });
  if (!r?.ok || !r.state) throw new Error(r?.err || '서버 자료를 받지 못했어요.');
  const st = r.state, id = st.ev, now = Date.now(), old = readOff(), prizes = [];
  for (const [i, p] of st.prizes.entries()) {
    const prev = old?.prizes?.find((x) => x.id === p.id);
    let img = null;
    if (p.img) {
      if (prev && prev.iv === p.iv && prev.img) img = prev.img;
      else { progress(i + 1, st.prizes.length); const raw = await serverRpc('kj_img', { p_id: p.id }, { timeout: 20000 }); img = raw ? await squeeze(raw) : null; }
    }
    prizes.push({ id: p.id, ev: id, grade: p.grade, name: p.name, qty: p.qty, ord: p.ord, tier: p.tier, last: p.last, img, iv: p.iv, del: false, created_at: now + i });
  }
  const draws = []; let no = 0;
  const mk = (kind, slot, pz, grade) => draws.push({ id: `pub-${++no}`, ev: id, no, kind, slot, prize: pz?.id || null, grade, pname: pz?.name || grade,
    at: now, void: false, void_at: null, vbatch: null, got: false, got_at: null, sv: null });
  for (const [slot, grade] of st.opened || []) mk('n', slot, st.prizes.find((p) => p.grade === grade && !p.last), grade);
  for (const p of st.prizes.filter((x) => x.last)) for (let k = 0; k < p.used; k++) mk('last', null, p, p.grade);
  let pwh = '';
  try { pwh = localStorage.getItem('kj:pwhash') || ''; } catch { /* */ }
  const cfg = { ...(st.cfg || {}) }; delete cfg.hasPin;
  return { meta: { pw_hash: pwh || old?.meta?.pw_hash || 'none', fails: 0, lock_until: 0, cur: id },
    events: [{ id, name: st.name, sub: st.sub, open: st.open, cfg, rev: st.rev || 1, created_at: now, del_at: null }],
    prizes, draws, surveys: old?.surveys || [] };
}
let refreshing = null;
export function refreshLocal() {
  if (!AUTO || dirty) return Promise.resolve(false);
  if (refreshing) return refreshing;
  refreshing = (async () => {
    let pw = '', ev = '';
    try { pw = localStorage.getItem('kj:pw') || ''; ev = localStorage.getItem('kj:auto-ev') || ''; } catch { /* */ }
    if (!pw && EV) ev = EV;
    const db = pw && ev ? await buildLocal(pw, ev) : await buildPublic(ev);
    try { localStorage.setItem('kj:auto-ev', db.events[0].id); } catch { /* */ }
    if (dirty) return false;                    // 받는 사이에 이 기기에서 뽑았으면 덮어쓰지 않는다
    localStorage.setItem('kj:off', JSON.stringify(db));
    setDown(false);
    return true;
  })().catch((e) => { if (e instanceof NetError) setDown(true); return false; }).finally(() => { refreshing = null; });
  return refreshing;
}
if (AUTO) {
  // 인터넷이 되는 동안 1분마다 사본을 맞추고, 끊겼다가 돌아오면(아직 이 기기에서 안 뽑았다면) 다시 서버로.
  setTimeout(() => refreshLocal(), 3000);
  setInterval(() => { if (!dirty) refreshLocal(); }, 60000);
  setInterval(() => { if (down && !dirty) refreshLocal(); }, 20000);
  addEventListener('online', () => { if (!dirty) refreshLocal(); });
  addEventListener('offline', () => setDown(true));
}

// 경품 사진: 한 번 받은 것은 기억해 둔다(iv가 바뀌면 다시 받음)
const imgCache = new Map();
export async function prizeImg(id, iv) {
  const k = `${id}:${iv}`;
  if (imgCache.has(k)) return imgCache.get(k);
  const p = rpc('kj_img', { p_id: id }).then((s) => s || null).catch(() => { imgCache.delete(k); return null; });
  imgCache.set(k, p);
  return p;
}
