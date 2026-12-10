// 체험 모드: 서버(schema.sql)와 같은 규칙을 이 브라우저의 localStorage 안에서 돌린다.
// 한쪽을 고치면 다른 쪽도 고칠 것. test/sql.mjs가 둘을 견준다.
import { DEFAULT_CFG, DEFAULT_PRIZES } from './defaults.js';

// 오프라인 모드면 내려받은 실제 행사(kj:off), 아니면 체험용(kj:demo)
let KEY = (() => { try { return ['off', 'auto'].includes(localStorage.getItem('kj:mode')) && !/[?&]demo=1/.test(globalThis.location?.search || '') ? 'kj:off' : 'kj:demo'; } catch { return 'kj:demo'; } })();
const DEMO_PW = 'demo';
export const useLocalKey = (k) => { KEY = k; };   // store.js가 자동 모드일 때 'kj:off'로
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(16).slice(2) + Date.now().toString(16));
const sha = async (s) => {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s || ''));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};
const clone = (o) => JSON.parse(JSON.stringify(o));
let rnd = Math.random;
export const _setRandom = (f) => { rnd = f; };   // 시험용

async function load() {
  let db = null;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { db = null; }
  if (!db) {
    db = { meta: { pw_hash: await sha(DEMO_PW), fails: 0, lock_until: 0, cur: null }, events: [], prizes: [], draws: [], surveys: [] };
    seed(db, 'abai', '아바이패션조합 이벤트');
    save(db);
  }
  return db;
}
function save(db) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { throw new Error('브라우저 저장 공간이 부족합니다(체험 모드). 사진을 줄여 주세요.'); }
}
function seed(db, id, name) {
  const now = Date.now();
  db.events.push({ id, name, sub: '', open: true, cfg: clone(DEFAULT_CFG), rev: 1, created_at: now, del_at: null });
  DEFAULT_PRIZES.forEach((p, i) => db.prizes.push({ id: uid(), ev: id, grade: p.grade, name: p.name, qty: p.qty, ord: i + 1,
    tier: p.tier === 'top' ? 'top' : 'n', last: !!p.last, img: null, iv: 0, del: false, created_at: now + i }));
  db.meta.cur = db.meta.cur || id;
}

const evOf = (db, p) => {
  const id = String(p || '').trim().toLowerCase() || db.meta.cur;
  return db.events.find((e) => e.id === id && !e.del_at) || null;
};
const used = (db, pid) => db.draws.filter((d) => d.prize === pid && !d.void).length;
const prizesOf = (db, ev) => db.prizes.filter((p) => p.ev === ev && !p.del).sort((a, b) => a.ord - b.ord || a.created_at - b.created_at || (a.id < b.id ? -1 : 1));
const bump = (db, ev) => { const e = db.events.find((x) => x.id === ev); if (e) e.rev += 1; };

function state(db, e, admin = false) {
  const cfg = clone(e.cfg || {});
  if (!admin) { const pin = cfg.pin; delete cfg.pin; cfg.hasPin = !!(pin && String(pin) !== ''); }
  return {
    ev: e.id, name: e.name, sub: e.sub, open: e.open, rev: e.rev, del: !!e.del_at, cfg,
    prizes: prizesOf(db, e.id).map((p) => ({ id: p.id, grade: p.grade, name: p.name, qty: p.qty, ord: p.ord, tier: p.tier, last: p.last, iv: p.iv, img: p.img != null, used: used(db, p.id) })),
    opened: db.draws.filter((d) => d.ev === e.id && !d.void && d.kind === 'n').sort((a, b) => a.no - b.no).map((d) => [d.slot, d.grade]),
    now: Date.now(),
  };
}
function events(db) {
  return [...db.events].sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)).map((e) => ({
    id: e.id, name: e.name, sub: e.sub, open: e.open, at: e.created_at, del: e.del_at || null, cur: e.id === db.meta.cur,
    qty: db.prizes.filter((p) => p.ev === e.id && !p.del && !p.last).reduce((s, p) => s + p.qty, 0),
    used: db.draws.filter((d) => d.ev === e.id && !d.void && d.kind === 'n').length,
  }));
}
const freeSlots = (db, ev, total) => {
  const taken = new Set(db.draws.filter((d) => d.ev === ev && !d.void && d.kind === 'n').map((d) => d.slot));
  const out = []; for (let s = 1; s <= total; s++) if (!taken.has(s)) out.push(s);
  return out;
};

const fns = {
  async kj_pub({ p_ev, p_rev }) {
    const db = await load(); const e = evOf(db, p_ev);
    if (!e) return { ok: false, err: 'noev', events: db.events.filter((x) => !x.del_at).sort((a, b) => a.created_at - b.created_at).map((x) => ({ id: x.id, name: x.name })) };
    if (p_rev != null && Number(p_rev) === e.rev) return { ok: true, same: true, rev: e.rev };
    return { ok: true, state: state(db, e) };
  },
  async kj_img({ p_id }) {
    const db = await load(); const p = db.prizes.find((x) => x.id === p_id && !x.del); return p ? p.img : null;
  },
  async kj_survey({ p_ev, p_answers }) {
    const db = await load(); const e = evOf(db, p_ev);
    if (!e) return { ok: false, err: 'noev' };
    if (!p_answers || typeof p_answers !== 'object' || Array.isArray(p_answers) || JSON.stringify(p_answers).length > 4000) return { ok: false, err: 'bad' };
    const id = uid(); db.surveys.push({ id, ev: e.id, answers: p_answers, at: Date.now(), draw: null }); save(db);
    return { ok: true, id };
  },
  async kj_draw({ p_ev, p_slot, p_pin, p_sv }) {
    const db = await load(); const m = evOf(db, p_ev);
    if (!m) return { ok: false, err: 'noev' };
    if (!m.open) return { ok: false, err: 'closed' };
    const pin = String(m.cfg?.pin ?? '');
    if (pin !== '' && String(p_pin ?? '') !== pin) return { ok: false, err: 'pin' };
    const list = prizesOf(db, m.id).filter((p) => !p.last);
    const total = list.reduce((s, p) => s + p.qty, 0);
    const lefts = list.map((p) => Math.max(p.qty - used(db, p.id), 0));
    const left = lefts.reduce((s, x) => s + x, 0);
    if (left <= 0) return { ok: false, err: 'soldout' };
    const r = Math.floor(rnd() * left);
    let acc = 0, pick = null;
    for (let i = 0; i < list.length; i++) { acc += lefts[i]; if (r < acc) { pick = list[i]; break; } }
    const free = freeSlots(db, m.id, total);
    const slot = p_slot != null && free.includes(Number(p_slot)) ? Number(p_slot) : free.length ? free[Math.floor(rnd() * free.length)] : null;
    const no = db.draws.filter((d) => d.ev === m.id).reduce((s, d) => Math.max(s, d.no), 0) + 1;
    const d = { id: uid(), ev: m.id, no, kind: 'n', slot, prize: pick.id, grade: pick.grade, pname: pick.name, at: Date.now(), void: false, void_at: null, vbatch: null, got: false, got_at: null, sv: p_sv || null };
    db.draws.push(d);
    if (p_sv) { const s = db.surveys.find((x) => x.id === p_sv && x.ev === m.id && !x.draw); if (s) s.draw = d.id; }
    let l = null, lp = null;
    if (left === 1) {
      lp = prizesOf(db, m.id).find((p) => p.last) || null;
      if (lp && lp.qty > used(db, lp.id)) {
        l = { id: uid(), ev: m.id, no: no + 1, kind: 'last', slot: null, prize: lp.id, grade: lp.grade, pname: lp.name, at: Date.now(), void: false, void_at: null, vbatch: null, got: false, got_at: null, sv: p_sv || null };
        db.draws.push(l);
      }
    }
    bump(db, m.id); save(db);
    return {
      ok: true, left: left - 1,
      draw: { id: d.id, no: d.no, slot: d.slot, grade: d.grade, name: d.pname, prize: d.prize, tier: pick.tier, iv: pick.iv, img: pick.img != null },
      last: l ? { id: l.id, grade: l.grade, name: l.pname, prize: l.prize, iv: lp.iv, img: lp.img != null } : null,
    };
  },
  async kj_admin({ p_pw, p_action, p }) {
    p = p || {};
    const db = await load(); const g = db.meta; const now = Date.now();
    if (g.lock_until && g.lock_until > now) return { ok: false, err: 'lock' };
    if (g.pw_hash !== (await sha(p_pw || ''))) {
      g.fails += 1; if (g.fails >= 8) { g.fails = 0; g.lock_until = now + 120000; } else g.lock_until = 0;
      save(db); return { ok: false, err: 'pw' };
    }
    if (g.fails > 0) { g.fails = 0; save(db); }
    if (p_action === 'login' || p_action === 'events') return { ok: true, events: events(db) };
    if (p_action === 'setpw') {
      if (g.pw_hash !== (await sha(p.cur || ''))) return { ok: false, err: '현재 비밀번호가 맞지 않습니다.' };
      if (String(p.pw || '').length < 4) return { ok: false, err: '4자 이상으로 정해 주세요.' };
      g.pw_hash = await sha(p.pw); save(db); return { ok: true };
    }
    if (p_action === 'ev_add' || p_action === 'ev_copy') {
      let id = String(p.id || '').trim().toLowerCase();
      if (!id) id = 'k' + Math.random().toString(16).slice(2, 8);
      if (!/^[a-z0-9][a-z0-9-]{1,23}$/.test(id)) return { ok: false, err: '행사 코드는 영어 소문자·숫자·- 로 2~24자입니다.' };
      if (db.events.some((e) => e.id === id)) return { ok: false, err: '이미 있는 행사 코드입니다.' };
      const name = String(p.name || '').trim();
      if (!name) return { ok: false, err: '행사 이름을 적어 주세요.' };
      if (p_action === 'ev_add') {
        db.events.push({ id, name, sub: p.sub || '', open: true, cfg: clone(p.cfg || {}), rev: 1, created_at: now, del_at: null });
        (p.prizes || []).forEach((x, i) => db.prizes.push({ id: uid(), ev: id, grade: x.grade || '?', name: x.name || '', qty: Math.max(parseInt(x.qty ?? 1, 10) || 0, 0), ord: i + 1,
          tier: x.tier === 'top' ? 'top' : 'n', last: !!x.last, img: null, iv: 0, del: false, created_at: now + i }));
      } else {
        const m = db.events.find((e) => e.id === p.from);
        if (!m) return { ok: false, err: '복사할 행사가 없습니다.' };
        db.events.push({ id, name, sub: m.sub, open: true, cfg: clone(m.cfg), rev: 1, created_at: now, del_at: null });
        prizesOf(db, m.id).forEach((x, i) => db.prizes.push({ ...clone(x), id: uid(), ev: id, created_at: now + i }));
      }
      if (!db.events.some((e) => e.id === g.cur && !e.del_at)) g.cur = id;
      save(db); return { ok: true, id, events: events(db) };
    }
    const m = db.events.find((e) => e.id === p.ev);
    if (!m) return { ok: false, err: '행사를 찾을 수 없습니다.' };
    const ev = m.id;
    const done = (o = { ok: true }) => { bump(db, ev); save(db); return o; };

    if (p_action === 'detail') {
      return {
        ok: true, state: state(db, m, true),
        draws: db.draws.filter((d) => d.ev === ev).sort((a, b) => b.no - a.no).map((d) => ({ id: d.id, no: d.no, kind: d.kind, slot: d.slot, prize: d.prize, grade: d.grade, name: d.pname, at: d.at, void: d.void, got: d.got, sv: d.sv })),
        trash: db.prizes.filter((x) => x.ev === ev && x.del).sort((a, b) => a.created_at - b.created_at).map((x) => ({ id: x.id, grade: x.grade, name: x.name, qty: x.qty })),
        surveys: db.surveys.filter((s) => s.ev === ev).length,
      };
    }
    if (p_action === 'surveys') return { ok: true, list: db.surveys.filter((s) => s.ev === ev).sort((a, b) => a.at - b.at).map((s) => ({ id: s.id, at: s.at, a: s.answers, draw: s.draw })) };
    if (p_action === 'ev_save') {
      if ('name' in p && !String(p.name || '').trim()) return { ok: false, err: '행사 이름을 적어 주세요.' };
      if ('cfg' in p && JSON.stringify(p.cfg).length > 30000) return { ok: false, err: '설정이 너무 깁니다.' };
      if ('name' in p) m.name = String(p.name).trim();
      if ('sub' in p) m.sub = p.sub || '';
      if ('open' in p) m.open = !!p.open;
      if ('cfg' in p) m.cfg = clone(p.cfg);
      return done();
    }
    if (p_action === 'ev_del') {
      if (!m.del_at) m.del_at = now;
      if (g.cur === ev) g.cur = db.events.filter((e) => !e.del_at).sort((a, b) => a.created_at - b.created_at)[0]?.id || null;
      bump(db, ev); save(db); return { ok: true, events: events(db) };
    }
    if (p_action === 'ev_restore') { m.del_at = null; g.cur = g.cur || ev; bump(db, ev); save(db); return { ok: true, events: events(db) }; }
    if (p_action === 'ev_cur') {
      if (m.del_at) return { ok: false, err: '지운 행사는 기본 행사로 정할 수 없습니다.' };
      g.cur = ev; save(db); return { ok: true, events: events(db) };
    }
    if (p_action === 'prize_save') {
      const qty = Math.max(parseInt(p.qty ?? 1, 10) || 0, 0);
      let z;
      if (!p.id) {
        const ord = db.prizes.filter((x) => x.ev === ev).reduce((s, x) => Math.max(s, x.ord), 0) + 1;
        z = { id: uid(), ev, grade: String(p.grade || '').trim() || '?', name: p.name || '', qty, ord, tier: p.tier === 'top' ? 'top' : 'n', last: !!p.last, img: null, iv: 0, del: false, created_at: now };
        db.prizes.push(z);
      } else {
        z = db.prizes.find((x) => x.id === p.id && x.ev === ev);
        if (!z) return { ok: false, err: '경품을 찾을 수 없습니다.' };
        if ('qty' in p && qty < used(db, z.id)) return { ok: false, err: `이미 ${used(db, z.id)}개가 뽑혀서 그보다 적게 줄일 수 없습니다.` };
        if ('grade' in p) z.grade = String(p.grade || '').trim() || z.grade;
        if ('name' in p) z.name = p.name || '';
        if ('qty' in p) z.qty = qty;
        if ('tier' in p) z.tier = p.tier === 'top' ? 'top' : 'n';
        if ('last' in p) z.last = !!p.last;
      }
      if ('img' in p) {
        if (String(p.img || '').length > 1500000) return { ok: false, err: '사진이 너무 큽니다.' };
        z.img = p.img || null; z.iv += 1;
      }
      return done({ ok: true, id: z.id });
    }
    if (p_action === 'prize_order') {
      (p.ids || []).forEach((id, i) => { const z = db.prizes.find((x) => x.id === id && x.ev === ev); if (z) z.ord = i + 1; });
      return done();
    }
    if (p_action === 'prize_del') {
      if (used(db, p.id) > 0) return { ok: false, err: '이미 뽑힌 경품이라 지울 수 없습니다. 수량을 줄여 주세요.' };
      const z = db.prizes.find((x) => x.id === p.id && x.ev === ev); if (z) z.del = true;
      return done();
    }
    if (p_action === 'prize_restore') { const z = db.prizes.find((x) => x.id === p.id && x.ev === ev); if (z) z.del = false; return done(); }
    if (p_action === 'draw_got') {
      const d = db.draws.find((x) => x.id === p.id && x.ev === ev); if (d) { d.got = p.v == null ? true : !!p.v; d.got_at = now; }
      save(db); return { ok: true };
    }
    if (p_action === 'draw_void') {
      const d = db.draws.find((x) => x.id === p.id && x.ev === ev);
      if (!d) return { ok: false, err: '기록을 찾을 수 없습니다.' };
      if (p.v == null || p.v) { d.void = true; d.void_at = now; d.vbatch = null; }
      else if (d.void) {
        const pz = db.prizes.find((x) => x.id === d.prize);
        if (pz && used(db, pz.id) >= pz.qty) return { ok: false, err: '그 경품이 이미 다 나가서 되살릴 수 없습니다.' };
        let slot = d.slot;
        if (d.kind === 'n' && db.draws.some((x) => x.ev === ev && !x.void && x.kind === 'n' && x.slot === d.slot)) {
          const total = prizesOf(db, ev).filter((x) => !x.last).reduce((s, x) => s + x.qty, 0);
          slot = freeSlots(db, ev, total)[0] ?? null;
        }
        Object.assign(d, { void: false, void_at: null, vbatch: null, slot });
      }
      return done();
    }
    if (p_action === 'reset') {
      const b = uid(); let n = 0;
      db.draws.forEach((d) => { if (d.ev === ev && !d.void) { d.void = true; d.void_at = now; d.vbatch = b; n++; } });
      return done({ ok: true, n });
    }
    if (p_action === 'reset_undo') {
      if (db.draws.some((d) => d.ev === ev && !d.void)) return { ok: false, err: '초기화한 뒤 새로 뽑은 기록이 있어 되돌릴 수 없습니다.' };
      const last = db.draws.filter((d) => d.ev === ev && d.vbatch).sort((a, b) => b.void_at - a.void_at)[0];
      if (!last) return { ok: false, err: '되돌릴 초기화가 없습니다.' };
      let n = 0; const vb = last.vbatch;
      db.draws.forEach((d) => { if (d.ev === ev && d.vbatch === vb) { Object.assign(d, { void: false, void_at: null, vbatch: null }); n++; } });
      return done({ ok: true, n });
    }
    return { ok: false, err: '모르는 요청입니다: ' + p_action };
  },
};

export async function localRpc(fn, args) {
  const f = fns[fn];
  if (!f) throw new Error('없는 함수: ' + fn);
  await new Promise((r) => setTimeout(r, 60));   // 서버처럼 아주 조금 늦게
  return f(args || {});
}
