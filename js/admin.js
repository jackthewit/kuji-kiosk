// 쿠지 관리자 페이지
import { rpc, prizeImg, LIVE, OFFLINE, AUTO, autoInfo, onModeChange, buildLocal } from './store.js';
import { DEFAULT_CFG, DEFAULT_PRIZES, cfgOf, gradeLabel } from './defaults.js';
import { $, $$, esc, qrSvg, shrinkImage, fmtTime, downloadText, csvRow } from './util.js';

let PW = '';
try { PW = sessionStorage.getItem('kj:pw') || ''; } catch { /* */ }
let EVENTS = [], EV = '', D = null, rev = 0, tab = 'dash', showVoid = false;
try { EV = localStorage.getItem('kj:adm-ev') || ''; tab = localStorage.getItem('kj:adm-tab') || 'dash'; } catch { /* */ }
function modeBadge() {
  const i = autoInfo();
  $('#demo').hidden = LIVE || (AUTO && !i.local);
  if (OFFLINE) $('#demo').textContent = AUTO ? (i.local ? '자동 모드 · 지금 오프라인(이 아이패드에 저장)' : '자동 모드 · 지금 온라인') : '오프라인 모드(이 아이패드에만 저장)';
}
modeBadge();
onModeChange(() => { modeBadge(); if (tab === 'events') renderEvents(); });
if (OFFLINE) { $('#kioskLink').removeAttribute('target'); $('#kioskLink').textContent = '키오스크 화면으로 ←'; }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ── 공통 ──
let tt = 0;
function toast(msg, bad = false) {
  const el = $('#toast'); el.textContent = msg; el.classList.toggle('bad', bad); el.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), bad ? 4200 : 2200);
}
async function A(action, p = {}) {
  let r;
  try { r = await rpc('kj_admin', { p_pw: PW, p_action: action, p }); }
  catch (e) { toast('서버에 닿지 못했어요: ' + e.message, true); throw e; }
  if (!r?.ok) {
    if (r?.err === 'pw') { logout('비밀번호가 맞지 않습니다.'); throw new Error('pw'); }
    if (r?.err === 'lock') { logout('여러 번 틀려서 2분 동안 잠겼어요. 잠시 뒤 다시 해 주세요.'); throw new Error('lock'); }
    toast(r?.err || '처리하지 못했어요.', true); throw new Error(r?.err);
  }
  return r;
}
// 「잠시 빼기」한 경품: 행사 설정(cfg.paused)에 { 경품 id: 원래 수량 } 으로 적어 둔다
const pausedOf = () => ({ ...((D?.state?.cfg || {}).paused || {}) });
const base = () => location.href.replace(/admin\.html.*$/, '').replace(/[?#].*$/, '');
const kioskUrl = (ev) => `${base()}?e=${encodeURIComponent(ev)}`;
const totals = () => {
  const ps = (D?.state.prizes || []).filter((p) => !p.last);
  const total = ps.reduce((s, p) => s + p.qty, 0), used = ps.reduce((s, p) => s + p.used, 0);
  return { total, used, left: Math.max(0, total - used) };
};

// ── 들어가기·나가기 ──
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  PW = $('#pw').value.trim(); $('#loginMsg').textContent = '';
  try {
    const r = await rpc('kj_admin', { p_pw: PW, p_action: 'login', p: {} });
    if (!r?.ok) { $('#loginMsg').textContent = r?.err === 'lock' ? '여러 번 틀려서 2분 동안 잠겼어요.' : '비밀번호가 맞지 않습니다.'; return; }
    try { sessionStorage.setItem('kj:pw', PW); } catch { /* */ }
    start(r.events);
  } catch (err) { $('#loginMsg').textContent = '서버에 닿지 못했어요: ' + err.message; }
});
function logout(msg = '') {
  PW = ''; try { sessionStorage.removeItem('kj:pw'); } catch { /* */ }
  $('#main').hidden = true; $('#login').hidden = false; $('#loginMsg').textContent = msg; $('#pw').value = '';
}
$('#logout').addEventListener('click', () => logout());

async function start(events) {
  $('#login').hidden = true; $('#main').hidden = false;
  setEvents(events);
  setTab(tab);
  await load();
  setInterval(pollRev, 3000);
}
function setEvents(events) {
  EVENTS = events || [];
  const live = EVENTS.filter((e) => !e.del);
  if (!live.some((e) => e.id === EV)) EV = (live.find((e) => e.cur) || live[0] || {}).id || '';
  $('#evSel').innerHTML = live.map((e) => `<option value="${esc(e.id)}"${e.id === EV ? ' selected' : ''}>${e.cur ? '★ ' : ''}${esc(e.name)} (${esc(e.id)})</option>`).join('') || '<option value="">행사 없음</option>';
}
$('#evSel').addEventListener('change', () => { EV = $('#evSel').value; try { localStorage.setItem('kj:adm-ev', EV); } catch { /* */ } rev = 0; load(); });

function setTab(name) {
  tab = name; try { localStorage.setItem('kj:adm-tab', name); } catch { /* */ }
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  $$('.tab').forEach((s) => s.classList.toggle('on', s.id === 'tab-' + name));
  render();
}
$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });

async function load() {
  if (!EV) { D = null; render(); return; }
  try {
    D = await A('detail', { ev: EV });
    rev = D.state.rev;
  } catch { return; }
  render();
}
let polling = false;
async function pollRev() {
  if (!EV || polling || document.hidden) return;
  if (tab === 'setup' && dirty) return;          // 설정을 고치는 중에는 덮어쓰지 않는다
  polling = true;
  try {
    const r = await rpc('kj_pub', { p_ev: EV, p_rev: rev }, { tries: 1 });
    if (r?.ok && !r.same) await load();
  } catch { /* 잠깐 끊김 */ } finally { polling = false; }
}

function render() {
  const st = D?.state;
  $('#kioskLink').href = EV ? kioskUrl(EV) : '#';
  $('#evState').textContent = st ? (st.open ? '뽑기 열림' : '뽑기 멈춤') : '';
  $('#evState').className = 'pill ' + (st ? (st.open ? 'on' : 'off') : '');
  const f = { dash: renderDash, prizes: renderPrizes, setup: renderSetup, draws: renderDraws, survey: renderSurvey, events: renderEvents }[tab];
  if (tab !== 'events' && !D) { $('#tab-' + tab).innerHTML = '<div class="card empty">행사가 없습니다. 「행사 관리」에서 행사를 만들어 주세요.</div>'; return; }
  f?.();
}

// ── 현황 ──
function renderDash() {
  const st = D.state, { total, used, left } = totals();
  const draws = D.draws.filter((d) => !d.void);
  const url = kioskUrl(EV);
  $('#tab-dash').innerHTML = `
    <div class="grid g4">
      <div class="card stat"><small>남은 카드 / 전체</small><b>${left} / ${total}</b></div>
      <div class="card stat"><small>뽑은 횟수</small><b>${used}</b></div>
      <div class="card stat"><small>만족도 응답</small><b>${D.surveys}</b></div>
      <div class="card stat"><small>뽑기 상태</small><b style="color:${st.open ? 'var(--ok)' : 'var(--bad)'}">${st.open ? '열림' : '멈춤'}</b><br>
        <button class="btn ${st.open ? 'danger' : 'primary'}" data-act="toggle">${st.open ? '⏸ 뽑기 잠시 멈추기' : '▶ 뽑기 열기'}</button></div>
    </div>
    <div class="grid g2" style="margin-top:14px">
      <div class="card"><h3>경품별 현황</h3><div class="bars">${st.prizes.map((p) => {
        const k = p.qty ? p.used / p.qty : 0;
        return `<div class="bar-row"><span class="g">${esc(gradeLabel(p.grade))}</span><div class="bar"><i style="width:${Math.min(100, k * 100)}%"></i><span>${esc(p.name)}</span></div><span class="n">${p.used} / ${p.qty}</span></div>`;
      }).join('')}</div></div>
      <div class="card"><h3>키오스크(아이패드) 주소</h3>
        <div class="link-box"><div class="qr">${qrSvg(url)}</div><code>${esc(url)}</code></div>
        <div class="row" style="margin-top:10px"><button class="btn" data-act="copy">주소 복사</button><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">새 창으로 열기 ↗</a></div>
        <p class="hint">아이패드 카메라로 QR을 찍어 열고, 사파리 공유 버튼 →「홈 화면에 추가」로 앱처럼 켜 두면 주소창 없이 전체 화면으로 돌아갑니다. 켜 둔 채로 두어도 경품·설정이 바뀌면 몇 초 안에 저절로 갱신돼요.</p>
      </div>
    </div>
    <div class="card" style="margin-top:14px"><h3>최근 뽑기 <small>실시간</small></h3>
      ${draws.length ? `<div class="tbl-wrap"><table><thead><tr><th>번호</th><th>시각</th><th>카드</th><th>상</th><th>경품</th><th>건넴</th></tr></thead><tbody>
      ${draws.slice(0, 10).map((d) => `<tr><td>${d.no}</td><td>${fmtTime(d.at)}</td><td>${d.slot ?? '-'}</td><td><b>${esc(gradeLabel(d.grade))}</b></td><td>${esc(d.name)}</td><td><input type="checkbox" data-got="${d.id}"${d.got ? ' checked' : ''}></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="empty">아직 뽑은 사람이 없어요.</p>'}
    </div>`;
}
$('#tab-dash').addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'toggle') { await A('ev_save', { ev: EV, open: !D.state.open }); toast(D.state.open ? '뽑기를 멈췄어요.' : '뽑기를 열었어요.'); load(); }
  if (a === 'copy') { try { await navigator.clipboard.writeText(kioskUrl(EV)); toast('주소를 복사했어요.'); } catch { toast('복사하지 못했어요. 주소를 길게 눌러 복사해 주세요.', true); } }
});
document.addEventListener('change', async (e) => {
  const id = e.target.dataset?.got; if (!id) return;
  await A('draw_got', { ev: EV, id, v: e.target.checked }); toast(e.target.checked ? '건넴으로 표시했어요.' : '건넴 표시를 지웠어요.'); load();
});

// ── 경품 ──
function renderPrizes() {
  const ps = D.state.prizes, paused = pausedOf();
  $('#tab-prizes').innerHTML = `
    <div class="card"><h3>경품 <small>칸을 고치고 다른 곳을 누르면 바로 저장돼요</small></h3>
    <div class="tbl-wrap"><table><thead><tr><th></th><th>사진</th><th>등급</th><th>경품 이름</th><th>수량</th><th>뽑힘</th><th>남음</th><th>연출</th><th>라스트원</th><th></th></tr></thead><tbody>
    ${ps.map((p, i) => { const pz = paused[p.id] != null; return `<tr data-id="${p.id}"${pz ? ' class="paused"' : ''}>
      <td><div class="ord"><button data-mv="-1" ${i === 0 ? 'disabled' : ''}>▲</button><button data-mv="1" ${i === ps.length - 1 ? 'disabled' : ''}>▼</button></div></td>
      <td><div class="thumb${p.img ? ' has' : ''}" data-img="${p.id}" data-iv="${p.iv}" title="눌러서 사진 바꾸기">${p.img ? '' : '사진<br>넣기'}</div>
        ${p.img ? `<button class="btn sm ghost" data-noimg="${p.id}">사진 빼기</button>` : ''}</td>
      <td><input type="text" class="grade" data-f="grade" value="${esc(p.grade)}" maxlength="10"></td>
      <td><input type="text" data-f="name" value="${esc(p.name)}" maxlength="60"></td>
      <td>${pz ? `<span class="pz-tag">빼 둠</span><br><small>원래 ${paused[p.id]}개</small>` : `<input type="number" class="qty" data-f="qty" value="${p.qty}" min="0" max="9999">`}</td>
      <td>${p.used}</td><td><b>${pz ? '0' : p.last ? '-' : Math.max(0, p.qty - p.used)}</b></td>
      <td><select data-f="tier"><option value="n"${p.tier !== 'top' ? ' selected' : ''}>보통</option><option value="top"${p.tier === 'top' ? ' selected' : ''}>대박(화려하게)</option></select></td>
      <td><input type="checkbox" data-f="last"${p.last ? ' checked' : ''} title="마지막 한 장을 뽑은 분께 덤으로 주는 상"></td>
      <td><div class="row" style="gap:6px;flex-wrap:nowrap">${pz
        ? `<button class="btn sm primary" data-unpause="${p.id}">다시 넣기</button>`
        : `<button class="btn sm" data-pause="${p.id}">잠시 빼기</button>`}
        <button class="btn sm danger" data-del="${p.id}">지우기</button></div></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-add>+ 경품 더하기</button></div>
    <p class="hint">· 등급은 A, B, C처럼 적으면 화면에 「A상」으로 나옵니다. · 「대박」은 뽑혔을 때 빛줄기·폭죽이 더 크게 터집니다. · 「라스트원」에 체크한 경품은 카드 판에 들어가지 않고, 마지막 카드를 뽑은 분께 덤으로 나갑니다. · 이미 뽑힌 수보다 수량을 줄일 수는 없어요.<br>· <b>「잠시 빼기」</b>: 물건이 아직 안 왔을 때 눌러요. 남은 수량이 카드 판에서 빠지고(뽑히지 않음), 키오스크 첫 화면에서도 안 보여요. 물건이 오면 <b>「다시 넣기」</b>로 원래 수량 그대로 돌아와요.</p>
    </div>
    ${D.trash.length ? `<div class="card" style="margin-top:14px"><h3>지운 경품 <small>되살릴 수 있어요</small></h3>${D.trash.map((p) => `<div class="row" style="padding:6px 0"><b>${esc(gradeLabel(p.grade))}</b> ${esc(p.name)} · ${p.qty}개 <button class="btn sm" data-restore="${p.id}">되살리기</button></div>`).join('')}</div>` : ''}`;
  $$('#tab-prizes [data-img]').forEach((el) => {
    const p = ps.find((x) => x.id === el.dataset.img);
    if (p?.img) prizeImg(p.id, p.iv).then((u) => { if (u) el.style.backgroundImage = `url("${u}")`; });
  });
}
const T = $('#tab-prizes');
T.addEventListener('change', async (e) => {
  const f = e.target.dataset.f; if (!f) return;
  const id = e.target.closest('tr').dataset.id;
  const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  try { await A('prize_save', { ev: EV, id, [f]: f === 'qty' ? parseInt(v, 10) || 0 : v }); toast('저장했어요.'); } catch { /* 토스트로 알림 */ }
  load();
});
let imgTarget = null;
T.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('[data-add]')) {
    const used = new Set(D.state.prizes.map((p) => p.grade));
    const next = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((c) => !used.has(c)) || '?';
    await A('prize_save', { ev: EV, grade: next, name: `${next}상 경품`, qty: 1 }); toast('경품을 더했어요.'); return load();
  }
  const mv = t.closest('[data-mv]');
  if (mv) {
    const ids = D.state.prizes.map((p) => p.id), id = mv.closest('tr').dataset.id, i = ids.indexOf(id), j = i + +mv.dataset.mv;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await A('prize_order', { ev: EV, ids }); return load();
  }
  if (t.closest('[data-del]')) {
    const id = t.closest('[data-del]').dataset.del, p = D.state.prizes.find((x) => x.id === id);
    if (!confirm(`「${gradeLabel(p.grade)} ${p.name}」을(를) 지울까요? 아래 「지운 경품」에서 되살릴 수 있어요.`)) return;
    await A('prize_del', { ev: EV, id }); toast('지웠어요.'); return load();
  }
  if (t.closest('[data-pause]')) {
    const id = t.closest('[data-pause]').dataset.pause, p = D.state.prizes.find((x) => x.id === id);
    const lft = Math.max(0, p.qty - p.used);
    if (!confirm(`「${gradeLabel(p.grade)} ${p.name}」을(를) 잠시 뺄까요?\n남은 ${lft}개가 카드 판에서 빠지고, 「다시 넣기」를 누르면 원래 수량(${p.qty}개)으로 돌아와요.`)) return;
    const before = pausedOf();
    await A('ev_save', { ev: EV, cfg: { ...D.state.cfg, paused: { ...before, [id]: p.qty } } });
    try { await A('prize_save', { ev: EV, id, qty: p.used }); }
    catch { await A('ev_save', { ev: EV, cfg: { ...D.state.cfg, paused: before } }).catch(() => {}); return load(); }
    toast('잠시 뺐어요. 물건이 오면 「다시 넣기」를 눌러 주세요.'); return load();
  }
  if (t.closest('[data-unpause]')) {
    const id = t.closest('[data-unpause]').dataset.unpause, p = D.state.prizes.find((x) => x.id === id);
    const rest = { ...pausedOf() }, qty = Math.max(+rest[id] || 0, p.used); delete rest[id];
    await A('prize_save', { ev: EV, id, qty });
    await A('ev_save', { ev: EV, cfg: { ...D.state.cfg, paused: rest } });
    toast(`다시 넣었어요. (${qty}개)`); return load();
  }
  if (t.closest('[data-restore]')) { await A('prize_restore', { ev: EV, id: t.closest('[data-restore]').dataset.restore }); toast('되살렸어요.'); return load(); }
  if (t.closest('[data-noimg]')) { await A('prize_save', { ev: EV, id: t.closest('[data-noimg]').dataset.noimg, img: '' }); toast('사진을 뺐어요.'); return load(); }
  const th = t.closest('[data-img]');
  if (th) { imgTarget = th.dataset.img; $('#fileIn').value = ''; $('#fileIn').click(); }
});
$('#fileIn').addEventListener('change', async () => {
  const f = $('#fileIn').files[0]; if (!f || !imgTarget) return;
  try {
    const url = await shrinkImage(f, 640);
    await A('prize_save', { ev: EV, id: imgTarget, img: url }); toast('사진을 넣었어요.'); load();
  } catch (e) { if (e.message) toast('사진을 넣지 못했어요: ' + e.message, true); }
});

// ── 참여 설정 ──
let dirty = false, C = null;
const TYPE = { check: '확인만', link: 'QR 보여 주기', survey: '만족도 조사' };
function renderSetup() {
  if (!dirty || !C) C = structuredClone({ name: D.state.name, sub: D.state.sub, cfg: cfgOf(D.state.cfg) });
  const c = C.cfg;
  const logoOpt = c.logo === 'assets/abai-logo.png' ? 'abai' : c.logo ? 'url' : 'none';
  $('#tab-setup').innerHTML = `
  <div class="grid g2">
    <div class="card form"><h3>행사 화면</h3>
      <label class="field"><span>행사 이름</span><input type="text" data-k="name" value="${esc(C.name)}" maxlength="60"></label>
      <label class="field"><span>이름 아래 한 줄</span><input type="text" data-k="sub" value="${esc(C.sub)}" maxlength="60" placeholder="비우면 LUCKY KUJI EVENT"></label>
      <label class="field"><span>화면 색</span><select data-c="theme"><option value="abai"${c.theme !== 'neon' ? ' selected' : ''}>아바이(초록 결·검정·흰색)</option><option value="neon"${c.theme === 'neon' ? ' selected' : ''}>보라 네온</option></select></label>
      <label class="field"><span>로고</span><select data-logo><option value="abai"${logoOpt === 'abai' ? ' selected' : ''}>아바이패션조합 로고</option><option value="none"${logoOpt === 'none' ? ' selected' : ''}>없음(행사 이름 글씨)</option><option value="url"${logoOpt === 'url' ? ' selected' : ''}>그림 주소 직접 적기</option></select>
        ${logoOpt === 'url' ? `<input type="url" data-c="logo" value="${esc(c.logo)}" placeholder="https://… 투명 배경 png">` : ''}</label>
      <label class="check"><input type="checkbox" data-c="pattern"${c.pattern ? ' checked' : ''}> 속초 BI 무늬로 꾸미기(아바이 색일 때)</label>
      <label class="field"><span>쿠지 종이 겉면 글씨</span><input type="text" data-c="cover" value="${esc(c.cover)}" maxlength="24"></label>
      <label class="field"><span>당첨 화면 안내 문구</span><input type="text" data-c="thanks" value="${esc(c.thanks)}" maxlength="60"></label>
      <label class="field"><span>손을 안 대면 처음 화면으로(초)</span><input type="number" data-c="idle" value="${c.idle}" min="20" max="600"></label>
      <label class="check"><input type="checkbox" data-c="sound"${c.sound ? ' checked' : ''}> 소리 켜기</label>
      <label class="field"><span>소리 크기</span><input type="range" data-c="vol" min="0" max="1" step="0.05" value="${c.vol}"></label>
    </div>
    <div class="card form"><h3>참여 미션</h3>
      <label class="check"><input type="checkbox" data-c="gate"${c.gate ? ' checked' : ''}> 뽑기 전에 미션 화면 보여 주기</label>
      <div id="misEd">${c.missions.map((m, i) => `
        <div class="mis-ed" data-i="${i}">
          <select data-m="type">${Object.entries(TYPE).map(([k, v]) => `<option value="${k}"${m.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select>
          <div class="row"><button class="btn sm" data-mm="-1" title="위로">▲</button><button class="btn sm" data-mm="1" title="아래로">▼</button><button class="btn sm danger" data-mdel title="빼기">✕</button></div>
          <input class="full" type="text" data-m="t" value="${esc(m.t)}" placeholder="미션 제목">
          <input class="full" type="text" data-m="d" value="${esc(m.d || '')}" placeholder="설명 한 줄">
          ${m.type !== 'survey' ? `<input class="full" type="url" data-m="url" value="${esc(m.url || '')}" placeholder="QR로 보여 줄 주소(예: 인스타그램 주소) — 비우면 QR 없이">` : ''}
        </div>`).join('')}</div>
      <div class="row"><button class="btn" data-madd>+ 미션 더하기</button></div>
      <p class="hint">「만족도 조사」 미션은 아래 문항으로 키오스크에서 바로 답합니다. 참여자가 「완료했어요」를 눌러 스스로 체크하므로, 확인이 필요하면 아래 스태프 확인 숫자를 쓰세요.</p>
      <label class="field"><span>스태프 확인 숫자</span><input type="text" inputmode="numeric" data-c="pin" value="${esc(c.pin || '')}" maxlength="8" placeholder="비우면 묻지 않음"></label>
      <p class="hint">숫자를 정하면, 미션을 마친 뒤 스태프가 키오스크에서 이 숫자를 눌러야 카드를 고를 수 있어요.</p>
      <h3 style="margin-top:8px">만족도 문항 <small>한 줄에 하나, 5점 척도</small></h3>
      <label class="field"><textarea data-sq>${esc((c.survey.qs || []).join('\n'))}</textarea></label>
      <label class="check"><input type="checkbox" data-sv="memo"${c.survey.memo ? ' checked' : ''}> 자유롭게 한마디 칸 넣기</label>
      <label class="field"><input type="text" data-sv="memoQ" value="${esc(c.survey.memoQ || '')}" placeholder="한마디 칸 질문"></label>
    </div>
  </div>
  <div class="sticky-save"><span id="dirtyMsg" class="hint" style="align-self:center">${dirty ? '저장하지 않은 변경이 있어요.' : ''}</span>
    <button class="btn" data-reset ${dirty ? '' : 'disabled'}>되돌리기</button><button class="btn primary" data-save ${dirty ? '' : 'disabled'}>저장하기</button></div>`;
}
const S2 = $('#tab-setup');
function markDirty() { dirty = true; $('#dirtyMsg').textContent = '저장하지 않은 변경이 있어요.'; S2.querySelector('[data-save]').disabled = false; S2.querySelector('[data-reset]').disabled = false; }
S2.addEventListener('input', (e) => {
  const t = e.target, c = C.cfg;
  if (t.dataset.k) C[t.dataset.k] = t.value;
  else if (t.dataset.c) {
    const k = t.dataset.c;
    c[k] = t.type === 'checkbox' ? t.checked : t.type === 'number' || t.type === 'range' ? Number(t.value) : t.value;
  } else if (t.dataset.m) {
    const i = +t.closest('.mis-ed').dataset.i; c.missions[i][t.dataset.m] = t.value;
    if (t.dataset.m === 'type') { markDirty(); return renderSetup(); }
  } else if (t.dataset.sq != null) c.survey.qs = t.value.split('\n').map((s) => s.trim()).filter(Boolean);
  else if (t.dataset.sv) c.survey[t.dataset.sv] = t.type === 'checkbox' ? t.checked : t.value;
  else if (t.dataset.logo != null) { c.logo = t.value === 'abai' ? 'assets/abai-logo.png' : t.value === 'url' ? 'https://' : ''; markDirty(); return renderSetup(); }
  else return;
  markDirty();
});
S2.addEventListener('click', async (e) => {
  const t = e.target, c = C?.cfg;
  const row = t.closest('.mis-ed');
  if (t.closest('[data-madd]')) { c.missions.push({ type: 'check', t: '새 미션', d: '', url: '' }); markDirty(); return renderSetup(); }
  if (t.closest('[data-mdel]')) { c.missions.splice(+row.dataset.i, 1); markDirty(); return renderSetup(); }
  if (t.closest('[data-mm]')) {
    const i = +row.dataset.i, j = i + +t.closest('[data-mm]').dataset.mm;
    if (j < 0 || j >= c.missions.length) return;
    [c.missions[i], c.missions[j]] = [c.missions[j], c.missions[i]]; markDirty(); return renderSetup();
  }
  if (t.closest('[data-reset]')) { dirty = false; C = null; return renderSetup(); }
  if (t.closest('[data-save]')) {
    if (!String(C.name).trim()) return toast('행사 이름을 적어 주세요.', true);
    if (c.pin && !/^\d{2,8}$/.test(c.pin)) return toast('스태프 확인 숫자는 숫자 2~8자리로 적어 주세요.', true);
    if (c.missions.some((m) => m.type === 'survey') && !(c.survey.qs || []).length) return toast('만족도 문항을 하나 이상 적어 주세요.', true);
    await A('ev_save', { ev: EV, name: C.name, sub: C.sub, cfg: { ...c, paused: pausedOf() } });
    dirty = false; C = null; toast('저장했어요. 키오스크에 몇 초 안에 반영돼요.'); load();
  }
});
window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

// ── 뽑기 기록 ──
function renderDraws() {
  const list = D.draws.filter((d) => showVoid || !d.void);
  const voids = D.draws.filter((d) => d.void).length;
  $('#tab-draws').innerHTML = `
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h3 style="margin:0">뽑기 기록 <small>${D.draws.length - voids}건${voids ? ` · 취소 ${voids}건` : ''}</small></h3>
        <div class="row">
          <label class="check"><input type="checkbox" id="showVoid"${showVoid ? ' checked' : ''}> 취소한 기록도 보기</label>
          <button class="btn" data-csv>엑셀(CSV) 내려받기</button>
        </div>
      </div>
      ${list.length ? `<div class="tbl-wrap"><table><thead><tr><th>번호</th><th>시각</th><th>카드</th><th>상</th><th>경품</th><th>만족도</th><th>건넴</th><th></th></tr></thead><tbody>
      ${list.map((d) => `<tr class="${d.void ? 'void' : ''}"><td>${d.no}${d.kind === 'last' ? ' (라스트원)' : ''}</td><td>${fmtTime(d.at)}</td><td>${d.slot ?? '-'}</td><td><b>${esc(gradeLabel(d.grade))}</b></td><td>${esc(d.name)}</td><td>${d.sv ? '응답' : '-'}</td>
        <td class="keep"><input type="checkbox" data-got="${d.id}"${d.got ? ' checked' : ''}${d.void ? ' disabled' : ''}></td>
        <td class="keep">${d.void ? `<button class="btn sm" data-unvoid="${d.id}">되살리기</button>` : `<button class="btn sm danger" data-void="${d.id}">취소</button>`}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="empty">기록이 없어요.</p>'}
      <p class="hint">· 「취소」는 잘못 뽑힌 기록을 무효로 돌리고 그 카드와 경품을 다시 판에 넣습니다(기록은 지워지지 않고 되살릴 수 있어요).</p>
    </div>
    <div class="card" style="margin-top:14px"><h3>처음부터 다시</h3>
      <div class="row"><button class="btn danger" data-reset-all>이 행사 뽑기 전체 초기화</button><button class="btn" data-undo-reset>초기화 되돌리기</button></div>
      <p class="hint">초기화는 지금까지의 뽑기를 모두 「취소」로 돌려 카드 판을 처음 상태로 만듭니다. 기록은 남고, 그 뒤로 새로 뽑기 전이라면 「초기화 되돌리기」로 되살릴 수 있어요. 리허설 뒤에 쓰세요.</p>
    </div>`;
}
const DR = $('#tab-draws');
DR.addEventListener('change', (e) => { if (e.target.id === 'showVoid') { showVoid = e.target.checked; renderDraws(); } });
DR.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('[data-void]')) {
    const d = D.draws.find((x) => x.id === t.closest('[data-void]').dataset.void);
    if (!confirm(`${d.no}번 「${gradeLabel(d.grade)} ${d.name}」 뽑기를 취소할까요? 카드와 경품이 다시 판으로 돌아갑니다.`)) return;
    await A('draw_void', { ev: EV, id: d.id, v: true }); toast('취소했어요.'); return load();
  }
  if (t.closest('[data-unvoid]')) { await A('draw_void', { ev: EV, id: t.closest('[data-unvoid]').dataset.unvoid, v: false }); toast('되살렸어요.'); return load(); }
  if (t.closest('[data-reset-all]')) {
    const ans = prompt('이 행사의 뽑기를 모두 취소합니다. 계속하려면 「초기화」라고 적어 주세요.');
    if (ans?.trim() !== '초기화') return;
    const r = await A('reset', { ev: EV }); toast(`${r.n}건을 초기화했어요.`); return load();
  }
  if (t.closest('[data-undo-reset]')) { const r = await A('reset_undo', { ev: EV }); toast(`${r.n}건을 되살렸어요.`); return load(); }
  if (t.closest('[data-csv]')) {
    const rows = [['번호', '시각', '종류', '카드', '상', '경품', '만족도 응답', '건넴', '상태']].concat(D.draws.slice().reverse().map((d) => [d.no, new Date(d.at).toLocaleString('ko-KR'), d.kind === 'last' ? '라스트원' : '보통', d.slot ?? '', gradeLabel(d.grade), d.name, d.sv ? 'O' : '', d.got ? 'O' : '', d.void ? '취소' : '정상']));
    downloadText(`${D.state.name}_뽑기기록.csv`, rows.map(csvRow).join('\n'));
  }
});

// ── 만족도 ──
let SV = null;
async function renderSurvey() {
  $('#tab-survey').innerHTML = '<div class="card empty">불러오는 중…</div>';
  try { SV = (await A('surveys', { ev: EV })).list; } catch { return; }
  const qs = [];
  for (const s of SV) (s.a.q || []).forEach((q, i) => { if (!qs[i]) qs[i] = q; });
  const avg = qs.map((_, i) => { const v = SV.map((s) => s.a.v?.[i]).filter((x) => x); return { n: v.length, m: v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0, dist: [1, 2, 3, 4, 5].map((k) => v.filter((x) => x === k).length) }; });
  $('#tab-survey').innerHTML = `
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h3 style="margin:0">만족도 <small>응답 ${SV.length}건</small></h3><button class="btn" data-svcsv ${SV.length ? '' : 'disabled'}>엑셀(CSV) 내려받기</button></div>
      ${qs.length ? `<div class="bars">${qs.map((q, i) => `<div style="margin-bottom:10px"><b>${i + 1}. ${esc(q)}</b>
        <div class="bar-row" style="margin-top:6px"><span class="g">${avg[i].m.toFixed(2)}</span><div class="bar"><i style="width:${(avg[i].m / 5) * 100}%"></i><span>5점 만점 평균</span></div><span class="n">${avg[i].n}명</span></div>
        <p class="hint">매우 불만족 ${avg[i].dist[0]} · 불만족 ${avg[i].dist[1]} · 보통 ${avg[i].dist[2]} · 만족 ${avg[i].dist[3]} · 매우 만족 ${avg[i].dist[4]}</p></div>`).join('')}</div>` : '<p class="empty">아직 응답이 없어요.</p>'}
    </div>
    ${SV.some((s) => s.a.memo) ? `<div class="card" style="margin-top:14px"><h3>한마디</h3><div class="tbl-wrap"><table><thead><tr><th>시각</th><th>내용</th></tr></thead><tbody>
      ${SV.filter((s) => s.a.memo).reverse().map((s) => `<tr><td style="white-space:nowrap">${fmtTime(s.at)}</td><td>${esc(s.a.memo)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
}
$('#tab-survey').addEventListener('click', (e) => {
  if (!e.target.closest('[data-svcsv]') || !SV) return;
  const n = Math.max(0, ...SV.map((s) => (s.a.q || []).length));
  const head = ['시각', ...Array.from({ length: n }, (_, i) => SV.find((s) => s.a.q?.[i])?.a.q[i] || `문항 ${i + 1}`), '한마디', '뽑기 연결'];
  const rows = SV.map((s) => [new Date(s.at).toLocaleString('ko-KR'), ...Array.from({ length: n }, (_, i) => s.a.v?.[i] ?? ''), s.a.memo || '', s.draw ? 'O' : '']);
  downloadText(`${D.state.name}_만족도.csv`, [head, ...rows].map(csvRow).join('\n'));
});

// ── 행사 관리 ──
// ── 오프라인 모드 ──
// 인터넷이 될 때, 행사에 쓸 아이패드의 「홈 화면 앱」 안에서 누른다(홈 화면 앱과 사파리는 저장 공간이 따로다).
// 앱 파일과 지금 행사(경품·사진·설정·뽑기 기록·비밀번호)를 이 기기에 저장하고, 그 뒤로는 서버 없이 이 기기 안에서만 돈다.
function offlineCard() {
  const i = autoInfo();
  if (AUTO) {
    const state = i.dirty
      ? `<p><b>지금 오프라인으로 돌고 있어요.</b> 이 아이패드에서 인터넷 없이 뽑은 기록이 있어서, 인터넷이 돌아와도 <b>오늘은 계속 이 아이패드 기록으로</b> 이어 가요(처음 상태로 돌아가지 않아요).</p>
         <p class="hint">이 아이패드의 기록은 서버에 올라가지 않아요. 행사가 끝나면 「뽑기 기록」·「만족도」에서 CSV로 꼭 내려받아 두세요.</p>`
      : i.local
        ? '<p><b>지금 인터넷이 안 돼서</b> 이 아이패드 사본으로 돌아요. 여기서 한 장이라도 뽑기 전에 인터넷이 돌아오면 자동으로 서버로 돌아가요.</p>'
        : '<p><b>지금 온라인</b>이에요. 뽑기는 서버에 저장되고, 이 아이패드 사본도 1분마다·뽑을 때마다 맞춰져요. 인터넷이 끊기면 알아서 오프라인으로 바뀌어요.</p>';
    return `<div class="card" style="margin-top:14px;max-width:640px"><h3>자동 모드 <span class="pill ${i.local ? 'warn' : 'on'}">${i.local ? '오프라인' : '온라인'}</span></h3>
      ${state}
      ${i.dirty ? '<div class="row" style="margin-top:10px"><button class="btn" data-goon>행사 끝: 서버로 돌아가기</button></div><p class="hint">행사가 끝나고 CSV를 받아 둔 뒤에만 누르세요. 이 아이패드의 오프라인 기록은 서버 내용으로 덮어써져요.</p>'
        : localStorage.getItem('kj:mode') === 'auto' ? '<div class="row" style="margin-top:10px"><button class="btn" data-goon>저장한 비밀번호 지우기</button></div>' : ''}</div>`;
  }
  if (OFFLINE) return `<div class="card" style="margin-top:14px;max-width:640px"><h3>오프라인 모드 <span class="pill warn">켜짐</span></h3>
    <p>이 아이패드는 지금 <b>인터넷 없이</b> 돌아가요. 뽑기 기록·만족도는 <b>이 아이패드 안에만</b> 저장돼요(서버로 보내지지 않음).</p>
    <div class="row" style="margin-top:10px"><button class="btn primary" data-gooff>자동 모드로 바꾸기</button> <button class="btn" data-goon>온라인으로 되돌리기</button></div></div>`;
  return `<div class="card" style="margin-top:14px;max-width:640px"><h3>자동 모드 <small>인터넷이 끊겨도 계속 뽑기</small></h3>
    <p>인터넷이 되면 <b>서버</b>로, 끊기면 <b>이 아이패드 안의 사본</b>으로 알아서 바꿔 가며 뽑아요. <b>아이패드 한 대</b>로 할 때만 쓰세요.</p>
    <ol class="hint" style="margin:8px 0 0 18px;line-height:1.7"><li>인터넷이 될 때, 행사에 쓸 아이패드의 <b>홈 화면 앱</b>에서 왼쪽 위 모서리를 6초 눌러 이 화면으로 와서</li><li>아래 버튼을 누르세요. 그 뒤로는 따로 누를 것이 없어요.</li></ol>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-gooff>이 기기를 자동 모드로</button></div>
    <p class="hint">관리자 비밀번호가 이 아이패드에 저장돼요(서버 내용을 받아 오려고). 행사가 끝나면 비밀번호를 바꾸는 걸 권해요.</p></div>`;
}
async function goOffline(btn) {
  let old = null; try { old = JSON.parse(localStorage.getItem('kj:off') || 'null'); } catch { /* */ }
  const dirty = localStorage.getItem('kj:dirty') === '1';
  const oldN = old && dirty ? old.draws.filter((d) => !d.void).length : 0;
  if (!confirm(`이 기기를 자동 모드로 바꿀까요?\n\n· 인터넷이 되면 서버로, 끊기면 이 기기 사본으로 뽑아요.\n· 관리자 비밀번호가 이 기기에 저장돼요.${oldN ? `\n\n⚠ 이 기기에 오프라인으로 뽑은 기록이 있어요. 새로 받으면 그 기록은 사라져요. 먼저 「뽑기 기록」에서 CSV로 받아 두세요.` : ''}`)) return;
  btn.disabled = true; const label = btn.textContent; btn.textContent = '내려받는 중…';
  try {
    if (!('serviceWorker' in navigator) || !('caches' in window)) throw new Error('이 브라우저는 오프라인 저장을 못 해요. 사파리에서 홈 화면 앱으로 열어 주세요.');
    const reg = await navigator.serviceWorker.ready;
    await new Promise((res, rej) => {
      const ch = new MessageChannel(); const t = setTimeout(() => rej(new Error('앱 파일 저장이 너무 오래 걸려요. 인터넷을 확인해 주세요.')), 60000);
      ch.port1.onmessage = (m) => { clearTimeout(t); if (m.data?.ok) res(); else rej(new Error('앱 파일을 저장하지 못했어요: ' + (m.data?.err || ''))); };
      (reg.active || reg.waiting || reg.installing).postMessage({ type: 'precache' }, [ch.port2]);
    });
    if (dirty) localStorage.removeItem('kj:off');      // 옛 오프라인 사본은 버리고 새로
    const db = await buildLocal(PW, EV, (n, all) => { btn.textContent = `사진 내려받는 중… ${n}/${all}`; });
    db.surveys = [];
    localStorage.setItem('kj:off', JSON.stringify(db));
    localStorage.setItem('kj:pw', PW);
    localStorage.setItem('kj:auto-ev', EV);
    localStorage.removeItem('kj:dirty');
    localStorage.setItem('kj:mode', 'auto');
    alert('자동 모드로 바꿨어요. 이제 인터넷이 끊겨도 계속 뽑을 수 있어요.\n키오스크 화면으로 갈게요.');
    location.href = kioskUrl(EV);
  } catch (e) {
    toast(e.message || '바꾸지 못했어요.', true);
    if (/quota|저장 공간/i.test(String(e.message || e.name))) toast('기기 저장 공간이 모자라요. 경품 사진 수를 줄여 주세요.', true);
    btn.disabled = false; btn.textContent = label;
  }
}
function goOnline() {
  const dirty = localStorage.getItem('kj:dirty') === '1' || (OFFLINE && !AUTO);
  if (!confirm(dirty
    ? '정말 서버로 돌아갈까요?\n\n⚠ 이 아이패드에서 오프라인으로 뽑은 기록은 서버에 없어요. 돌아가면 화면의 남은 수량·카드가 그 뽑기 전 상태로 보이고(경품이 두 번 나갈 수 있어요), 이 아이패드의 오프라인 기록도 서버 내용으로 덮어써져요.\n· 먼저 「뽑기 기록」·「만족도」에서 CSV로 받아 두세요.'
    : '자동 모드를 끄고 서버로만 돌릴까요?\n\n· 저장해 둔 비밀번호도 이 기기에서 지워요.')) return;
  ['kj:mode', 'kj:pw', 'kj:auto-ev', 'kj:dirty'].forEach((k) => localStorage.removeItem(k));
  location.href = kioskUrl(EV);
}

function renderEvents() {
  const live = EVENTS.filter((e) => !e.del), gone = EVENTS.filter((e) => e.del);
  $('#tab-events').innerHTML = `
    <div class="grid g2">
      <div class="card"><h3>행사 목록</h3>
        ${live.map((e) => `<div class="ev-row"><div><b>${e.cur ? '★ ' : ''}${esc(e.name)}</b>
          <div class="meta">코드 ${esc(e.id)} · 카드 ${e.used}/${e.qty} 뽑힘 · ${new Date(e.at).toLocaleDateString('ko-KR')} 만듦 · ${e.open ? '열림' : '멈춤'}</div></div>
          <div class="row">${e.id !== EV ? `<button class="btn sm" data-open="${esc(e.id)}">열기</button>` : '<span class="pill on">보는 중</span>'}
          ${e.cur ? '' : `<button class="btn sm" data-cur="${esc(e.id)}" title="주소에 행사 코드가 없을 때 열리는 행사">기본 행사로</button>`}
          <button class="btn sm" data-copy="${esc(e.id)}">복사</button><button class="btn sm danger" data-evdel="${esc(e.id)}">지우기</button></div></div>`).join('') || '<p class="empty">행사가 없어요.</p>'}
        <p class="hint">「복사」는 경품(사진 포함)·미션·설정을 그대로 옮기고 뽑기 기록은 비운 새 행사를 만듭니다. 리허설용 사본을 만들 때도 좋아요.</p>
      </div>
      <div class="card form"><h3>새 행사 만들기</h3>
        <label class="field"><span>행사 이름</span><input type="text" id="newName" maxlength="60" placeholder="예: 아바이패션조합 성과공유회"></label>
        <label class="field"><span>행사 코드(주소에 들어감, 비우면 자동)</span><input type="text" id="newId" maxlength="24" placeholder="영어 소문자·숫자·- 예: abai-1212"></label>
        <div class="row"><button class="btn primary" data-new>만들기</button></div>
        <p class="hint">기본 경품 A~F상과 라스트원상, 기본 미션 세 가지가 들어갑니다. 만든 뒤 「경품」·「참여 설정」에서 고치세요.</p>
      </div>
    </div>
    ${gone.length ? `<div class="card" style="margin-top:14px"><h3>지운 행사 <small>자료는 그대로 남아 있어 되살릴 수 있어요</small></h3>
      ${gone.map((e) => `<div class="ev-row del"><div><b>${esc(e.name)}</b><div class="meta">코드 ${esc(e.id)} · 카드 ${e.used}/${e.qty} 뽑힘 · ${new Date(e.del).toLocaleString('ko-KR')} 지움</div></div><button class="btn sm" data-evrestore="${esc(e.id)}">되살리기</button></div>`).join('')}</div>` : ''}
    ${offlineCard()}
    <div class="card form" style="margin-top:14px;max-width:520px"><h3>관리자 비밀번호 바꾸기</h3>
      <label class="field"><span>지금 비밀번호</span><input type="password" id="pwCur"></label>
      <label class="field"><span>새 비밀번호(4자 이상)</span><input type="password" id="pwNew"></label>
      <div class="row"><button class="btn" data-setpw>바꾸기</button></div>
    </div>`;
}
$('#tab-events').addEventListener('click', async (e) => {
  const t = e.target, g = (k) => t.closest(`[data-${k}]`)?.dataset[k];
  if (t.closest('[data-gooff]')) return goOffline(t.closest('[data-gooff]'));
  if (t.closest('[data-goon]')) return goOnline();
  let id;
  if ((id = g('open'))) { EV = id; try { localStorage.setItem('kj:adm-ev', EV); } catch { /* */ } setEvents(EVENTS); rev = 0; await load(); return setTab('dash'); }
  if ((id = g('cur'))) { const r = await A('ev_cur', { ev: id }); setEvents(r.events); toast('기본 행사로 정했어요.'); return renderEvents(); }
  if ((id = g('copy'))) {
    const src = EVENTS.find((x) => x.id === id);
    const name = prompt('새 행사 이름', `${src.name} (사본)`); if (!name) return;
    const code = prompt('새 행사 코드(비우면 자동)', '') ?? '';
    const r = await A('ev_copy', { from: id, name, id: code }); setEvents(r.events); toast(`「${name}」을 만들었어요.`); return renderEvents();
  }
  if ((id = g('evdel'))) {
    const ev = EVENTS.find((x) => x.id === id);
    if (!confirm(`「${ev.name}」 행사를 지울까요?\n키오스크에서 더 이상 열리지 않지만, 기록은 남아 있어 아래 「지운 행사」에서 되살릴 수 있어요.`)) return;
    const r = await A('ev_del', { ev: id }); setEvents(r.events); toast('지웠어요.'); rev = 0; await load(); return renderEvents();
  }
  if ((id = g('evrestore'))) { const r = await A('ev_restore', { ev: id }); setEvents(r.events); toast('되살렸어요.'); return renderEvents(); }
  if (t.closest('[data-new]')) {
    const name = $('#newName').value.trim(); if (!name) return toast('행사 이름을 적어 주세요.', true);
    const r = await A('ev_add', { name, id: $('#newId').value.trim(), cfg: DEFAULT_CFG, prizes: DEFAULT_PRIZES });
    setEvents(r.events); EV = r.id; try { localStorage.setItem('kj:adm-ev', EV); } catch { /* */ } setEvents(r.events);
    toast(`「${name}」을 만들었어요.`); rev = 0; await load(); return setTab('prizes');
  }
  if (t.closest('[data-setpw]')) {
    await A('setpw', { cur: $('#pwCur').value, pw: $('#pwNew').value });
    PW = $('#pwNew').value; try { sessionStorage.setItem('kj:pw', PW); } catch { /* */ }
    toast('비밀번호를 바꿨어요.'); return renderEvents();
  }
});

// 새로 고침해도 로그인 유지(이 탭이 열려 있는 동안)
if (PW) {
  rpc('kj_admin', { p_pw: PW, p_action: 'login', p: {} }).then((r) => { if (r?.ok) start(r.events); else logout(); }).catch(() => logout('서버에 닿지 못했어요.'));
}
