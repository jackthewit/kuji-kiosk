// 쿠지 키오스크(아이패드·컴퓨터). 켜 둔 채로 두면 서버 상태를 계속 받아 화면을 갱신한다.
import { rpc, prizeImg, LIVE, OFFLINE, AUTO, EV, autoInfo, onModeChange } from './store.js';
import { cfgOf, gradeLabel } from './defaults.js';
import { $, $$, esc, sleep, qrSvg } from './util.js';
import { sfx, unlock, setSound } from './sound.js';
import { TearScene, webglOk } from './tear.js';

let evCode = EV;
if (!evCode) { try { evCode = localStorage.getItem('kj:ev') || ''; } catch { /* */ } }
let S = null, rev = 0, cfg = cfgOf({});
let screen = 'home', busy = false, lastInput = Date.now();
let session = null;                 // 한 사람의 참여: { done:Set, sv, pin }
let scene = null, result = null, fails = 0, homeSig = '', misSig = '';
let VERSION = null;

const t = { evName: $('#evName'), evSub: $('#evSub'), cnt: $('#cnt'), list: $('#prizeList'), start: $('#startBtn'), board: $('#board') };
// 배지: 체험 모드 / 오프라인(이 기기 사본으로 도는 중). 자동 모드에서 서버로 돌 때는 숨김.
function badge() {
  const i = autoInfo();
  $('#demoBadge').classList.toggle('on', !LIVE && !(AUTO && !i.local));
  if (OFFLINE) $('#demoBadge').textContent = '오프라인';
}
badge();
onModeChange(() => { badge(); rev = 0; poll(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ── 공통 ──
function go(name) {
  screen = name; lastInput = Date.now(); document.documentElement.dataset.screen = name;
  $$('.screen').forEach((s) => s.classList.toggle('on', s.id === name));
}
let toastTimer = 0;
function toast(msg, ms = 2600) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
function totals() {
  const ps = (S?.prizes || []).filter((p) => !p.last);
  const total = ps.reduce((s, p) => s + p.qty, 0), used = ps.reduce((s, p) => s + Math.min(p.used, p.qty), 0);
  return { total, left: Math.max(0, total - used) };
}
function medalHtml(p) {
  const g = p.grade || '?';
  if (p.last || g === 'LAST') return '<div class="medal lastone long"><b>LAST<br>ONE</b></div>';
  const short = /^[A-Za-z0-9]{1,2}$/.test(g);
  return short ? `<div class="medal${p.tier === 'top' ? ' gold' : ''}"><b>${esc(g)}</b><i>상</i></div>` : `<div class="medal long"><b>${esc(g)}</b></div>`;
}
async function loadImg(url, ms = 4000) {
  if (!url) return null;
  return Promise.race([
    new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; }),
    sleep(ms).then(() => null),
  ]);
}
let wake = null;
async function keepAwake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch { /* */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { keepAwake(); poll(); } });
document.addEventListener('pointerdown', () => { lastInput = Date.now(); unlock(); }, { capture: true });
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ── 서버 상태 받기 ──
async function poll() {
  try {
    const r = await rpc('kj_pub', { p_ev: evCode || null, p_rev: rev }, { tries: 1, timeout: 7000 });
    fails = 0; $('#offline').classList.remove('on');
    if (!r?.ok) { if (r?.err === 'noev') pickEvent(r.events || []); return; }
    $('#evModal').classList.remove('on');
    if (r.same) return;
    S = r.state; rev = S.rev; cfg = cfgOf(S.cfg);
    setSound(cfg.sound, cfg.vol);
    applyState();
  } catch {
    fails++; if (fails >= 3) $('#offline').classList.add('on');
  }
}
async function pollLoop() {
  await poll();
  setTimeout(pollLoop, screen === 'home' ? 1500 : 2500);
}

let logoImg = null, logoSrc = '';
function applyTheme() {
  const root = document.documentElement;
  root.classList.toggle('theme-abai', cfg.theme !== 'neon');
  root.classList.toggle('no-pattern', !cfg.pattern);
  if (cfg.logo !== logoSrc) {
    logoSrc = cfg.logo || '';
    const el = $('#evLogo');
    if (logoSrc) { el.onload = fitRows; el.src = logoSrc; el.alt = S.name; el.hidden = false; loadImg(logoSrc, 8000).then((i) => { if (logoSrc === cfg.logo) logoImg = i; }); }
    else { el.hidden = true; el.removeAttribute('src'); logoImg = null; }
    t.evName.classList.toggle('sr', !!logoSrc);
    homeSig = '';
  }
}
function applyState() {
  document.title = `${S.name} · 쿠지`;
  applyTheme();
  renderHome();
  if (screen === 'pick' && !busy) renderBoard();
  if (screen === 'mission') { const sig = JSON.stringify(cfg.missions); if (sig !== misSig) renderMissions(); }
  if ((screen === 'mission' || screen === 'pick') && !busy && (!S.open || totals().left <= 0)) {
    toast(S.open ? '모든 경품이 소진되었어요.' : '지금은 잠시 쉬는 중이에요.'); home();
  }
}

function pickEvent(events) {
  const m = $('#evModal');
  $('#evList').innerHTML = events.length
    ? events.map((e) => `<button data-ev="${esc(e.id)}">${esc(e.name)}</button>`).join('')
    : '<p class="mini">열린 행사가 없습니다. 관리자 페이지에서 행사를 만들어 주세요.</p>';
  m.classList.add('on');
}
$('#evList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ev]'); if (!b) return;
  evCode = b.dataset.ev; try { localStorage.setItem('kj:ev', evCode); } catch { /* */ }
  rev = 0; $('#evModal').classList.remove('on'); poll();
});

// ── 첫 화면 ──
function renderHome() {
  const paused = (S.cfg && S.cfg.paused) || {};
  const sig = JSON.stringify([S.name, S.sub, S.open, S.prizes, paused, window.innerWidth > window.innerHeight]);
  const { total, left } = totals();
  t.cnt.textContent = `${left}/${total}`;
  t.start.disabled = !S.open || left <= 0;
  t.start.textContent = !S.open ? '지금은 잠시 쉬는 중이에요' : left <= 0 ? '모든 경품이 소진되었어요' : '참여 시작';
  if (sig === homeSig) return; homeSig = sig;
  t.evName.textContent = S.name;
  t.evSub.textContent = S.sub || 'LUCKY KUJI EVENT';
  const ps = S.prizes.filter((p) => paused[p.id] == null);   // 「잠시 빼기」한 경품은 첫 화면에 안 보인다
  const land = window.innerWidth > window.innerHeight;
  const cols = ps.length <= 1 ? 1 : land ? (ps.length <= 4 ? 2 : 3) : 2;
  t.list.style.setProperty('--cols', cols);
  t.list.dataset.rows = Math.ceil(ps.length / cols);
  fitRows();
  t.list.innerHTML = ps.map((p) => {
    const lft = Math.max(0, p.qty - p.used);
    return `<div class="prize${lft <= 0 ? ' out' : ''}${p.last ? ' last' : ''}" data-id="${p.id}">
      <div class="pic${p.img ? '' : ' none'}">${p.img ? '' : '🎁'}${medalHtml(p)}</div>
      <div class="info">
        <div><div class="ev">${esc(S.name)}</div><div class="nm">${esc(p.name || gradeLabel(p.grade))}</div></div>
        <div class="left"><small>${p.last ? '마지막 한 장을 뽑은 분께' : '잔여 / 총수량'}</small><b>${p.last ? '' : `${lft}<i>/${p.qty}</i>`}</b></div>
      </div></div>`;
  }).join('');
  for (const p of ps) if (p.img) prizeImg(p.id, p.iv).then((url) => {
    const el = t.list.querySelector(`[data-id="${p.id}"] .pic`); if (el && url) el.style.backgroundImage = `url("${url}")`;
  });
}
function fitRows() {
  const rows = +t.list.dataset.rows || 1;
  t.list.style.setProperty('--rowh', '10px');   // 잠깐 줄여서 남는 높이를 잰다
  const avail = t.list.clientHeight || window.innerHeight * 0.6;
  const gap = parseFloat(getComputedStyle(t.list).rowGap) || 14;
  const rowh = Math.max(84, Math.min(230, (avail - 18 - gap * (rows - 1)) / rows));
  t.list.style.setProperty('--rowh', rowh + 'px');
}
window.addEventListener('resize', () => { homeSig = ''; if (S) { renderHome(); if (screen === 'pick' && !busy) renderBoard(); } });

function home() {
  busy = false; session = null; result = null;
  $('#result').classList.remove('on'); $('#rLast').classList.remove('on');
  $$('.modal').forEach((m) => m.id !== 'evModal' && m.classList.remove('on'));
  scene?.reset();
  $('#hand').classList.remove('on'); $('#tearHint').textContent = '';
  go('home');
}
$$('[data-home]').forEach((b) => b.addEventListener('click', () => { sfx.tap(); home(); }));

t.start.addEventListener('click', () => {
  if (!S || t.start.disabled) return;
  unlock(); keepAwake(); sfx.tap();
  session = { done: new Set(), sv: null, pin: '' };
  if (cfg.gate && cfg.missions.length) { renderMissions(); go('mission'); }
  else if (S.cfg.hasPin) openPin();
  else toPick();
});

// ── 미션 ──
function renderMissions() {
  misSig = JSON.stringify(cfg.missions);
  $('#missionList').innerHTML = cfg.missions.map((m, i) => {
    const done = session?.done.has(i);
    const qr = m.url && m.type !== 'survey' ? `<div class="qr">${qrSvg(m.url)}</div>` : '';
    const btn = m.type === 'survey' ? (done ? '완료 ✓' : '설문하기') : done ? '완료 ✓' : '완료했어요';
    return `<div class="mis${done ? ' done' : ''}" data-i="${i}">
      <div class="no"><span>${i + 1}</span></div>
      <div><h4>${esc(m.t)}</h4><p>${esc(m.d || '')}</p></div>
      <div class="side">${qr}<button class="do" data-i="${i}">${btn}</button></div></div>`;
  }).join('');
  $('#goPick').disabled = !cfg.missions.every((_, i) => session?.done.has(i));
}
$('#missionList').addEventListener('click', (e) => {
  const b = e.target.closest('button.do'); if (!b || !session) return;
  const i = +b.dataset.i, m = cfg.missions[i];
  if (m.type === 'survey') { if (!session.done.has(i)) openSurvey(i); return; }
  if (session.done.has(i)) session.done.delete(i); else { session.done.add(i); sfx.check(); }
  renderMissions();
});
$('#goPick').addEventListener('click', () => { sfx.tap(); if (S.cfg.hasPin) openPin(); else toPick(); });

// 만족도
let svIdx = -1, svVals = [];
function openSurvey(i) {
  svIdx = i; const qs = cfg.survey.qs || []; svVals = qs.map(() => 0);
  const faces = [['😞', '매우 불만족'], ['🙁', '불만족'], ['😐', '보통'], ['🙂', '만족'], ['😍', '매우 만족']];
  $('#surveyBody').innerHTML = qs.map((q, k) => `<div class="q"><p>${k + 1}. ${esc(q)}</p><div class="scale" data-k="${k}">${faces.map(([f, l], v) => `<button data-v="${v + 1}"><span>${f}</span>${l}</button>`).join('')}</div></div>`).join('')
    + (cfg.survey.memo ? `<div class="q"><p>${esc(cfg.survey.memoQ || '하고 싶은 말 (선택)')}</p><textarea id="svMemo" maxlength="500"></textarea></div>` : '');
  $('#surveySend').disabled = qs.length > 0;
  $('#surveyModal').classList.add('on');
}
$('#surveyBody').addEventListener('click', (e) => {
  const b = e.target.closest('.scale button'); if (!b) return;
  const k = +b.parentElement.dataset.k; svVals[k] = +b.dataset.v; sfx.tap();
  $$('button', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
  $('#surveySend').disabled = svVals.some((v) => !v);
});
$('#surveySend').addEventListener('click', async () => {
  const btn = $('#surveySend'); btn.disabled = true;
  try {
    const answers = { v: svVals, q: cfg.survey.qs, memo: ($('#svMemo')?.value || '').trim().slice(0, 500) };
    const r = await rpc('kj_survey', { p_ev: S.ev, p_answers: answers }, { tries: 1 });
    if (!r?.ok) throw new Error(r?.err);
    session.sv = r.id; session.done.add(svIdx); sfx.check();
    $('#surveyModal').classList.remove('on'); renderMissions(); toast('설문에 답해 주셔서 감사해요!');
  } catch { btn.disabled = false; toast('저장하지 못했어요. 다시 눌러 주세요.'); }
});
$$('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('.modal').classList.remove('on')));

// 스태프 숫자
let pinBuf = '';
function openPin() {
  pinBuf = ''; drawPin();
  $('#keypad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '지움', '0', '확인'].map((k) => `<button data-k="${k}">${k}</button>`).join('');
  $('#pinModal').classList.add('on');
}
function drawPin() { $('#pinDots').innerHTML = Array.from({ length: Math.max(4, pinBuf.length) }, (_, i) => `<i class="${i < pinBuf.length ? 'on' : ''}"></i>`).join(''); }
$('#keypad').addEventListener('click', (e) => {
  const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; sfx.tap();
  if (k === '지움') pinBuf = pinBuf.slice(0, -1);
  else if (k === '확인') { if (!pinBuf) return; session.pin = pinBuf; $('#pinModal').classList.remove('on'); toPick(); return; }
  else if (pinBuf.length < 8) pinBuf += k;
  drawPin();
});

// ── 카드 고르기 ──
function toPick() { renderBoard(); go('pick'); requestAnimationFrame(renderBoard); }
function renderBoard() {
  const { total, left } = totals();
  $('#pickCnt').textContent = `남은 카드 ${left}장`;
  const opened = new Map((S.opened || []).map(([slot, g]) => [slot, g]));
  const n = Math.max(total, ...[...opened.keys()].filter(Boolean), 1);
  const bw = t.board.clientWidth || window.innerWidth * 0.9, bh = t.board.clientHeight || window.innerHeight * 0.6;
  const gap = n > 150 ? 4 : n > 80 ? 6 : n > 40 ? 8 : 12, ratio = 1.5;
  let best = { tw: 0 };
  for (let c = 1; c <= Math.min(n, 30); c++) {
    const r = Math.ceil(n / c);
    let tw = (bw - (c - 1) * gap) / c, th = tw / ratio;
    if (r * th + (r - 1) * gap > bh) { th = (bh - (r - 1) * gap) / r; tw = th * ratio; }
    if (tw > best.tw) best = { tw, th, c };
  }
  const tw = Math.min(best.tw, 200), th = tw / ratio;
  t.board.style.setProperty('--bc', best.c); t.board.style.setProperty('--tw', tw + 'px'); t.board.style.setProperty('--th', th + 'px'); t.board.style.setProperty('--gap', gap + 'px');
  let html = '';
  for (let s = 1; s <= n; s++) {
    const g = opened.get(s);
    if (g != null) { const short = /^[A-Za-z0-9]{1,2}$/.test(g); html += `<div class="tk open"><b>${esc(g)}${short ? '<i>상</i>' : ''}</b></div>`; }
    else if (s <= total) html += `<button class="tk" data-slot="${s}" aria-label="${s}번 카드"></button>`;
  }
  t.board.innerHTML = html;
}
t.board.addEventListener('click', (e) => { const b = e.target.closest('.tk[data-slot]'); if (b) draw(+b.dataset.slot, false); });
$('#randomBtn').addEventListener('click', () => draw(null, true));

function roulette() {
  const tiles = $$('.tk[data-slot]', t.board); let cur = null, stop = false, target, land;
  const t0 = performance.now();
  const hop = (el) => { if (!el) return; cur?.classList.remove('hot'); cur = el; el.classList.add('hot'); sfx.tick(); };
  const rand = () => tiles[Math.floor(Math.random() * tiles.length)];
  (async () => {
    while (target === undefined || performance.now() - t0 < 1400) { hop(rand()); await sleep(75); if (stop) return; }
    const N = 11;
    for (let i = 0; i < N; i++) {
      if (stop) return;
      hop(i === N - 1 ? (t.board.querySelector(`.tk[data-slot="${target}"]`) || rand()) : rand());
      await sleep(90 + i * i * 6);
    }
    land(cur);
  })();
  return {
    land: (slot) => new Promise((r) => { land = r; target = slot; }),
    cancel: () => { stop = true; cur?.classList.remove('hot'); },
  };
}

async function draw(slot, random) {
  if (busy || !S || !session) return;
  busy = true; t.board.classList.add('busy'); $('#randomBtn').disabled = true;
  unlock(); sfx.tap();
  let rl = null, el = null;
  if (random) rl = roulette();
  else { el = t.board.querySelector(`.tk[data-slot="${slot}"]`); el?.classList.add('chosen'); }
  let res;
  try {
    res = await rpc('kj_draw', { p_ev: S.ev, p_slot: slot, p_pin: session.pin || null, p_sv: session.sv || null }, { tries: 1, timeout: AUTO ? 7000 : 12000 });
  } catch {
    rl?.cancel(); el?.classList.remove('chosen'); busy = false; t.board.classList.remove('busy'); $('#randomBtn').disabled = false;
    toast('인터넷이 불안정해요. 잠시 뒤 다시 눌러 주세요.'); return;
  }
  if (!res?.ok) {
    rl?.cancel(); el?.classList.remove('chosen'); busy = false; t.board.classList.remove('busy'); $('#randomBtn').disabled = false;
    if (res?.err === 'pin') { toast('스태프 확인 숫자가 맞지 않아요.'); openPin(); }
    else if (res?.err === 'soldout') { toast('모든 경품이 소진되었어요.'); home(); }
    else if (res?.err === 'closed') { toast('지금은 잠시 쉬는 중이에요.'); home(); }
    else { toast('뽑지 못했어요. 다시 눌러 주세요.'); rev = 0; poll(); }
    return;
  }
  const imgP = res.draw.img ? prizeImg(res.draw.prize, res.draw.iv).then((u) => loadImg(u)) : Promise.resolve(null);
  if (rl) el = await rl.land(res.draw.slot);
  else await sleep(650);
  el = el || t.board.querySelector(`.tk[data-slot="${res.draw.slot}"]`);
  sfx.pick();
  await flyCard(el);
  const img = await Promise.race([imgP, sleep(3500).then(() => null)]);
  startTear(res, img);
}

async function flyCard(el) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'tk fly';
  Object.assign(f.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', '--th': r.height + 'px' });
  document.body.appendChild(f);
  await sleep(30);
  const w = Math.min(window.innerWidth * 0.7, 640), h = w / 1.5;
  Object.assign(f.style, { left: (window.innerWidth - w) / 2 + 'px', top: (window.innerHeight - h) / 2 + 'px', width: w + 'px', height: h + 'px', opacity: '0.0', transform: 'rotate(-6deg)' });
  await sleep(420);
  setTimeout(() => f.remove(), 400);
}

// ── 종이 뜯기 ──
const HINT = { tear: '👉 손잡이를 잡고 오른쪽으로 쭉 뜯어 주세요!' };
function ensureScene() {
  if (scene || !webglOk()) return scene;
  try {
    scene = new TearScene($('#stage3d'), {
      onStage: (st) => {
        $('#tearHint').textContent = HINT[st] || '';
        $('#hand').classList.toggle('on', st === 'tear');
      },
      onFrame: () => {
        if (screen !== 'tear') return;
        const h = scene.hintPath(); if (!h) return;
        const hand = $('#hand');
        hand.style.transform = `translate(${h.x}px, ${h.y}px)`;
        hand.firstElementChild.style.setProperty('--dx', h.dx + 'px'); hand.firstElementChild.style.setProperty('--dy', h.dy + 'px');
      },
      onProgress: (k) => { if (k > 0.04) $('#hand').classList.remove('on'); },
      onLost: () => { if (screen === 'home') location.reload(); },
    });
  } catch { scene = null; }
  window.kjScene = scene;   // 점검용
  return scene;
}

async function startTear(res, img) {
  result = res; go('tear');
  const d = res.draw;
  t.board.classList.remove('busy'); $('#randomBtn').disabled = false;
  const sc = ensureScene();
  if (sc) {
    await sc.play({ grade: d.grade, name: d.name || gradeLabel(d.grade), tier: d.tier, img, slot: d.slot, cover: cfg.cover, eventName: S.name, gradeText: gradeLabel(d.grade), logo: logoImg, theme: cfg.theme });
    if (screen !== 'tear' || result !== res) return;
    sc.celebrate(d.tier === 'top');
    await sleep(d.tier === 'top' ? 1500 : 900);
    if (result !== res) return;
    sc.focusTop(0.5);
  } else {
    $('#stage3d').innerHTML = `<div class="fallback-reveal">${medalHtml(d)}</div>`;
    sfx.fanfare(d.tier === 'top');
  }
  showResult(res);
}

function showResult(res) {
  const d = res.draw;
  $('#rMedal').innerHTML = medalHtml(d);
  $('#rGrade').textContent = gradeLabel(d.grade);
  $('#rName').textContent = d.name || gradeLabel(d.grade);
  $('#rThanks').textContent = cfg.thanks || '';
  $('#rLast').classList.remove('on');
  $('#result').classList.add('on');
  lastInput = Date.now();
  if (res.last) {
    setTimeout(() => {
      if (result !== res) return;
      $('#rLast').textContent = `✨ 마지막 카드! LAST ONE상 「${res.last.name || '라스트원상'}」도 당첨! ✨`;
      $('#rLast').classList.add('on'); sfx.lastOne(); scene?.firework(true); scene?.firework(true);
    }, 1800);
  }
}
$('#rDone').addEventListener('click', () => { sfx.tap(); home(); busy = false; rev = 0; poll(); });

// ── 오래 손대지 않으면 처음으로 / 뜯다 만 종이는 저절로 열림 ──
setInterval(() => {
  const idle = Date.now() - lastInput;
  if ((screen === 'mission' || screen === 'pick') && !busy && idle > (cfg.idle || 90) * 1000) home();
  if (screen === 'tear' && scene) {
    const sIdle = performance.now() - (scene.idleSince || performance.now());
    if (scene.stage === 'tear' && sIdle > 120000) { scene.strip.target = 99; scene.idleSince = performance.now(); }
    if ($('#result').classList.contains('on') && idle > 240000) home();
  }
}, 1000);

// 왼쪽 위 모서리를 2초 누르면 처음 화면(스태프용 비상 탈출)
// 첫 화면에서 6초 누르면 관리자 화면(같은 창 — 홈 화면 앱 안에서 같은 저장 공간을 쓰도록)
// 왼쪽 위 모서리: 2초 누르면 처음 화면, 6초 누르면 관리자 화면. 아이패드에서 길게 누르기가 잘 안 되면 빠르게 5번 톡톡 눌러도 관리자 화면.
let cornerT = 0, adminT = 0, taps = [];
const goAdmin = () => { location.href = 'admin.html' + (EV ? '?e=' + encodeURIComponent(EV) : ''); };
const cornerOff = () => { clearTimeout(cornerT); clearTimeout(adminT); };
$('#corner').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const now = Date.now(); taps = taps.filter((x) => now - x < 3000); taps.push(now);
  if (taps.length >= 5) { taps = []; return goAdmin(); }
  cornerOff();
  cornerT = setTimeout(() => { if (screen !== 'home') { home(); toast('처음 화면으로 돌아왔어요.'); } }, 2000);
  adminT = setTimeout(goAdmin, 6000);
});
['pointerup', 'touchend', 'mouseup'].forEach((ev) => $('#corner').addEventListener(ev, cornerOff));
$('#corner').addEventListener('contextmenu', (e) => e.preventDefault());

// ── 새 판이 올라오면 첫 화면에서 쉬는 틈에 스스로 새로 고침 ──
async function checkVersion() {
  try {
    const v = (await (await fetch('version.json?t=' + Date.now(), { cache: 'no-store' })).json()).v;
    if (VERSION == null) VERSION = v;
    else if (v !== VERSION && screen === 'home' && Date.now() - lastInput > 15000) location.reload();
  } catch { /* 오프라인 */ }
}
checkVersion(); setInterval(checkVersion, 60000);

pollLoop();
