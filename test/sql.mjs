// 서버용 schema.sql을 내장형 Postgres(PGlite)에 넣어 돌리고, 체험 모드(js/local.js)와 같은 결과가 나오는지 견준다.
// 준비: 아무 폴더에서 npm pack @electric-sql/pglite@0.2.17 후 풀기
//   PGLITE=<그 폴더>/package/dist/index.js node test/sql.mjs
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
import { pathToFileURL } from 'url';

const { PGlite } = await import(pathToFileURL(process.env.PGLITE).href);

const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const { localRpc } = await import('../js/local.js');

const sql = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const db = new PGlite();
await db.exec('create role anon; create role authenticated;');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
await db.exec(sql.replace('__PW_HASH__', sha('demo')));
await db.exec(sql.replace('__PW_HASH__', sha('other')));   // 두 번 돌려도 괜찮은지(비밀번호는 그대로여야)

const SIG = { kj_pub: ['p_ev', 'p_rev'], kj_img: ['p_id'], kj_survey: ['p_ev', 'p_answers'], kj_draw: ['p_ev', 'p_slot', 'p_pin', 'p_sv'], kj_admin: ['p_pw', 'p_action', 'p'] };
const CAST = { p: 'jsonb', p_answers: 'jsonb', p_rev: 'bigint', p_slot: 'int', p_sv: 'uuid', p_id: 'uuid' };
async function sqlRpc(fn, args = {}) {
  const names = SIG[fn];
  const vals = names.map((n) => (args[n] === undefined ? null : CAST[n] === 'jsonb' ? JSON.stringify(args[n]) : args[n]));
  const r = await db.query(`select ${fn}(${names.map((n, i) => `$${i + 1}::${CAST[n] || 'text'}`).join(', ')}) as r`, vals);
  return r.rows[0].r;
}

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  ✗', msg); } };

async function scenario(rpc, tag) {
  const A = (action, p) => rpc('kj_admin', { p_pw: 'demo', p_action: action, p });
  const out = [];
  const t = (label, v) => out.push([label, v]);

  t('틀린 비밀번호', (await rpc('kj_admin', { p_pw: 'x', p_action: 'login', p: {} })).err);
  t('로그인', (await A('login', {})).ok);
  const add = await A('ev_add', { id: 'test1', name: '시험 행사', cfg: { pin: '' }, prizes: [
    { grade: 'A', name: '큰 상', qty: 1, tier: 'top' }, { grade: 'B', name: '작은 상', qty: 2 }, { grade: 'LAST', name: '라스트', qty: 1, last: true }] });
  t('행사 만들기', add.ok);
  t('같은 코드', (await A('ev_add', { id: 'test1', name: 'x' })).ok);
  t('잘못된 코드', (await A('ev_add', { id: 'A B', name: 'x' })).ok);
  let pub = await rpc('kj_pub', { p_ev: 'test1', p_rev: 0 });
  t('공개 상태 경품 수', pub.state.prizes.length);
  t('PIN 숨김', 'pin' in pub.state.cfg);
  t('같은 판', (await rpc('kj_pub', { p_ev: 'test1', p_rev: pub.state.rev })).same);
  t('없는 행사', (await rpc('kj_pub', { p_ev: 'nope' })).err);

  const sv = await rpc('kj_survey', { p_ev: 'test1', p_answers: { q1: 5, memo: '좋아요' } });
  t('만족도', sv.ok);
  t('만족도 잘못', (await rpc('kj_survey', { p_ev: 'test1', p_answers: [1, 2] })).err);

  const d1 = await rpc('kj_draw', { p_ev: 'test1', p_slot: 2, p_sv: sv.id });
  t('첫 뽑기', d1.ok); t('고른 칸', d1.draw.slot); t('남은 수', d1.left); t('라스트 없음', d1.last);
  const d2 = await rpc('kj_draw', { p_ev: 'test1', p_slot: 2 });
  t('같은 칸은 다른 칸으로', d2.draw.slot !== 2 && d2.draw.slot >= 1 && d2.draw.slot <= 3);
  await A('ev_save', { ev: 'test1', cfg: { pin: '1234' } });
  t('PIN 틀림', (await rpc('kj_draw', { p_ev: 'test1', p_pin: '0000' })).err);
  await A('ev_save', { ev: 'test1', open: false });
  t('멈춤', (await rpc('kj_draw', { p_ev: 'test1', p_pin: '1234' })).err);
  await A('ev_save', { ev: 'test1', open: true });
  const d3 = await rpc('kj_draw', { p_ev: 'test1', p_pin: '1234' });
  t('마지막 장', d3.ok); t('라스트원상', d3.last && d3.last.grade); t('남은 0', d3.left);
  t('다 나감', (await rpc('kj_draw', { p_ev: 'test1', p_pin: '1234' })).err);
  const grades = [d1.draw.grade, d2.draw.grade, d3.draw.grade].sort().join('');
  t('나간 상', grades);
  const slots = new Set([d1.draw.slot, d2.draw.slot, d3.draw.slot]);
  t('칸 겹침 없음', slots.size);

  let det = await A('detail', { ev: 'test1' });
  t('기록 수', det.draws.length);
  t('만족도 연결', det.draws.find((d) => d.no === 1).sv === sv.id);
  t('만족도 수', det.surveys);
  const sl = await A('surveys', { ev: 'test1' });
  t('만족도 연결(응답 쪽)', sl.list[0].draw === d1.draw.id);

  const pa = det.state.prizes.find((p) => p.grade === 'A');
  t('수량 줄이기 막힘', (await A('prize_save', { ev: 'test1', id: pa.id, qty: 0 })).ok);
  t('뽑힌 경품 지우기 막힘', (await A('prize_del', { ev: 'test1', id: pa.id })).ok);
  t('사진 넣기', (await A('prize_save', { ev: 'test1', id: pa.id, img: 'data:image/png;base64,AAAA' })).ok);
  t('사진 읽기', await rpc('kj_img', { p_id: pa.id }));
  const nz = await A('prize_save', { ev: 'test1', grade: 'C', name: '새 상', qty: 2 });
  t('경품 더하기', nz.ok);
  t('새 경품 지우기', (await A('prize_del', { ev: 'test1', id: nz.id })).ok);
  det = await A('detail', { ev: 'test1' });
  t('휴지통', det.trash.length);
  t('되살리기', (await A('prize_restore', { ev: 'test1', id: nz.id })).ok);
  const d4 = await rpc('kj_draw', { p_ev: 'test1', p_pin: '1234' });
  t('새 경품 뽑힘', d4.ok && d4.draw.grade);
  t('라스트 또 안 줌', d4.last);

  t('취소', (await A('draw_void', { ev: 'test1', id: d4.draw.id, v: true })).ok);
  pub = await rpc('kj_pub', { p_ev: 'test1' });
  t('취소 뒤 남은 칸', pub.state.opened.length);
  t('되살림', (await A('draw_void', { ev: 'test1', id: d4.draw.id, v: false })).ok);
  t('건넴 확인', (await A('draw_got', { ev: 'test1', id: d4.draw.id, v: true })).ok);

  const rs = await A('reset', { ev: 'test1' });
  t('초기화 수', rs.n);
  pub = await rpc('kj_pub', { p_ev: 'test1' });
  t('초기화 뒤 열린 칸', pub.state.opened.length);
  const un = await A('reset_undo', { ev: 'test1' });
  t('초기화 되돌림', un.n);
  pub = await rpc('kj_pub', { p_ev: 'test1' });
  t('되돌린 뒤 열린 칸', pub.state.opened.length);
  await A('reset', { ev: 'test1' });
  await rpc('kj_draw', { p_ev: 'test1', p_pin: '1234' });
  t('새 뽑기 뒤 되돌리기 막힘', (await A('reset_undo', { ev: 'test1' })).ok);

  const cp = await A('ev_copy', { from: 'test1', id: 'test2', name: '복사본' });
  t('복사', cp.ok);
  pub = await rpc('kj_pub', { p_ev: 'test2' });
  t('복사본 경품', pub.state.prizes.length); t('복사본 열린 칸', pub.state.opened.length);
  t('복사본 사진', pub.state.prizes.find((p) => p.grade === 'A').img);
  t('지우기', (await A('ev_del', { ev: 'test2' })).ok);
  t('지운 행사 공개', (await rpc('kj_pub', { p_ev: 'test2' })).err);
  const evs = (await A('events', {})).events;
  t('지운 행사도 목록에', evs.some((e) => e.id === 'test2' && e.del));
  t('되살리기', (await A('ev_restore', { ev: 'test2' })).ok);
  t('기본 행사로', (await A('ev_cur', { ev: 'test2' })).ok);
  t('주소 없이 기본 행사', (await rpc('kj_pub', {})).state.ev);
  t('비밀번호 바꾸기 틀림', (await A('setpw', { cur: 'x', pw: 'abcd' })).ok);
  return out;
}

// 서버(PGlite): 시험 순서를 같게 하려고 random을 고정할 수는 없으니, 결과가 무작위인 칸은 모양만 견준다.
const S = await scenario(sqlRpc, 'sql');
// 체험 모드: 기본으로 들어있는 행사가 있으니 시험 행사만 다룬다
const L = await scenario(localRpc, 'local');
const RANDOM = new Set(['나간 상', '새 경품 뽑힘']);
for (let i = 0; i < Math.max(S.length, L.length); i++) {
  const [a, b] = [S[i], L[i]];
  if (!a || !b) { ok(false, `항목 수 다름 ${i}`); continue; }
  if (RANDOM.has(a[0])) { ok(typeof a[1] === typeof b[1], `${a[0]} 모양`); continue; }
  ok(JSON.stringify(a[1]) === JSON.stringify(b[1]), `${a[0]}: 서버 ${JSON.stringify(a[1])} / 체험 ${JSON.stringify(b[1])}`);
}
// 값이 맞는지(서버 기준)
const v = Object.fromEntries(S);
ok(v['틀린 비밀번호'] === 'pw', '비밀번호 틀림');
ok(v['나간 상'] === 'ABB', '3장 모두 나감: ' + v['나간 상']);
ok(v['라스트원상'] === 'LAST', '라스트원상');
ok(v['칸 겹침 없음'] === 3, '칸 겹침');
ok(v['기록 수'] === 4, '기록 수 4(라스트 포함)');
ok(v['PIN 숨김'] === false, 'PIN 숨김');
ok(v['복사본 사진'] === true, '복사본 사진');
ok(v['주소 없이 기본 행사'] === 'test2', '기본 행사');

// 지우기 막힘
for (const tb of ['kj_draws', 'kj_events', 'kj_prizes', 'kj_surveys']) {
  let blocked = false;
  try { await db.exec(`delete from ${tb} where true`); } catch { blocked = true; }
  ok(blocked, tb + ' 지우기 막힘');
  blocked = false;
  try { await db.exec(`truncate ${tb} cascade`); } catch { blocked = true; }
  ok(blocked, tb + ' truncate 막힘');
}
// 비밀번호는 두 번째 실행에 바뀌지 않아야
ok((await sqlRpc('kj_admin', { p_pw: 'demo', p_action: 'login', p: {} })).ok, '두 번 실행해도 비밀번호 그대로');
// 동시에 여러 번 뽑아도 넘치지 않는지(PGlite는 한 연결이라 차례로 돌지만, 수량 계산은 확인)
await sqlRpc('kj_admin', { p_pw: 'demo', p_action: 'ev_add', p: { id: 'many', name: '많이', prizes: [{ grade: 'A', qty: 3 }, { grade: 'B', qty: 47 }] } });
const got = await Promise.all(Array.from({ length: 55 }, () => sqlRpc('kj_draw', { p_ev: 'many' })));
ok(got.filter((x) => x.ok).length === 50, '50장만 나감');
ok(got.filter((x) => x.err === 'soldout').length === 5, '나머지는 다 나감');
ok(new Set(got.filter((x) => x.ok).map((x) => x.draw.slot)).size === 50, '칸 50개 모두 다름');
ok(got.filter((x) => x.ok && x.draw.grade === 'A').length === 3, 'A상 정확히 3장');

console.log(`서버·체험 모드 견주기: ${pass} 통과, ${fail} 실패`);
process.exit(fail ? 1 : 0);
