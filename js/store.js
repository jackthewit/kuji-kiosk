import { CONFIG } from './config.js';
import { localRpc } from './local.js';

// 이 컴퓨터에서 미리 보기(localhost)로 열면 늘 체험 모드다 — 시험·연습이 실제 기록을 건드리지 않게.
// 이 컴퓨터에서 실서버를 보려면 localStorage 'kj:live' 를 '1' 로 둔다. 배포 주소에서 ?demo=1 을 붙이면 체험 모드.
const HERE = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const Q = new URLSearchParams(location.search);
let forced = false, off = false;
try { forced = localStorage.getItem('kj:live') === '1'; off = localStorage.getItem('kj:mode') === 'off'; } catch { /* 저장이 막힌 브라우저 */ }
// 오프라인 모드: 관리자 「행사 관리」에서 이 기기로 행사를 내려받은 뒤. 자료는 이 기기 안(kj:off)에서만 돈다.
export const OFFLINE = off && Q.get('demo') !== '1';
export const LIVE = !OFFLINE && !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY) && (!HERE || forced) && Q.get('demo') !== '1';

// 주소의 행사 코드(…?e=코드). 없으면 관리자가 정한 「기본 행사」.
export const EV = (Q.get('e') || '').trim().toLowerCase();

// 서버 함수 부르기. 현장 인터넷이 잠깐 끊겨도 한 번 더 시도한다(retry=false면 한 번만 — 뽑기처럼 두 번 하면 안 되는 일).
export async function rpc(fn, args, { tries = 2, timeout = 9000 } = {}) {
  if (!LIVE) return localRpc(fn, args);
  for (let i = 0; ; i++) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeout);
      const r = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: `Bearer ${CONFIG.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args || {}),
        signal: ctl.signal,
      });
      clearTimeout(timer);
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message || `서버 응답 ${r.status}`);
      return j;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 700));
    }
  }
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
