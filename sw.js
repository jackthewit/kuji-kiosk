// 앱 파일을 아이패드에 저장해 두는 서비스 워커.
// - 인터넷이 되면: 늘 서버에서 새로 받아(GitHub Pages의 10분 캐시도 다시 확인) 화면이 옛 판에 머물지 않게 한다.
// - 인터넷이 안 되면: 저장해 둔 파일로 연다(오프라인 모드).
// 서버 자료(Supabase) 요청은 건드리지 않는다.
const CACHE = 'kj-app';
const FONT_HOST = 'cdn.jsdelivr.net';
const FILES = [
  './', 'index.html', 'admin.html', 'manifest.webmanifest',
  'css/kiosk.css', 'css/admin.css',
  'js/kiosk.js', 'js/admin.js', 'js/tear.js', 'js/sound.js', 'js/store.js', 'js/config.js', 'js/local.js', 'js/defaults.js', 'js/util.js',
  'vendor/three.module.min.js', 'vendor/qrcode.js',
  'assets/abai-logo.png', 'assets/bi-pattern.png', 'assets/grain.jpg', 'assets/icon-512.png',
  'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css',
];

async function precache() {
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map(async (f) => {
    const ext = f.startsWith('http');
    const url = ext ? f : new URL(f, self.registration.scope).href;
    const r = await fetch(url, ext ? { mode: 'no-cors' } : { cache: 'reload' });
    if (!r.ok && r.type !== 'opaque') throw new Error(`${f}: ${r.status}`);
    await c.put(url, r);
  }));
}

self.addEventListener('install', (e) => { e.waitUntil(precache().catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// 관리자 화면의 「오프라인 모드로」가 부른다: 파일을 모두 새로 저장하고 결과를 알려 준다
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'precache') return;
  const port = e.ports[0];
  e.waitUntil(precache().then(() => port?.postMessage({ ok: true }), (err) => port?.postMessage({ ok: false, err: String(err?.message || err) })));
});

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const scope = new URL(self.registration.scope);
  const mine = u.origin === scope.origin && u.pathname.startsWith(scope.pathname);
  if (u.hostname === FONT_HOST) { e.respondWith(cacheFirst(req)); return; }
  if (!mine || u.pathname.endsWith('/version.json')) return;
  e.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const c = await caches.open(CACHE);
  try {
    const r = await timeout(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }), 5000);
    if (r.ok) c.put(req.url.split('?')[0], r.clone());
    return r;
  } catch {
    const hit = (await c.match(req.url.split('?')[0])) || (await c.match(req, { ignoreSearch: true }))
      || (req.mode === 'navigate' ? await c.match(new URL('index.html', self.registration.scope).href) : null);
    return hit || Response.error();
  }
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  try { const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; } catch { return Response.error(); }
}
