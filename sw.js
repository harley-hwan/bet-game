// 서비스 워커: 한 버전의 파일을 한 캐시에. 게임 중에 버전이 섞이지 않게 페이지가 고른 때에만 넘어간다 (index.html).
//  - 설치: 이 버전의 파일 전부(web-stamp.py가 적은 목록)를 'betgame-<빌드>' 캐시에 받아 둔다. 두 번째 실행부터는 오프라인으로도 뜬다.
//  - 응답: 캐시 먼저 (주소의 ?v= 등은 무시), 없으면 네트워크. 페이지 이동(주소창·홈 화면 아이콘)은 늘 index.html.
//  - version.json(배포 확인)과 licenses/(안내 문서)는 거치지 않는다.
//  - clients.claim()은 하지 않는다: 첫 방문 페이지는 끝까지 네트워크로, 다음 실행부터 이 워커가 맡는다.
//    새 버전은 대기(waiting)하다가 페이지가 'skipWaiting'을 보낼 때 넘어간다 (게임 중이 아니고, 앱이 가려졌거나 아직 스플래시일 때).
// 로컬 빌드(찍지 않은 것)는 index.html이 이 워커를 등록하지 않는다. web-stamp.py로 찍은 사이트에서만 돈다.
const BUILD_ID = 'L7-5227756';
const PRECACHE = ["index.html", "0c7a3ff214d646587a58.wasm", "1fe363329f2ddf99a0c3.wasm", "betgame-pcm.worklet.js", "betgame.js", "fonts/betgame-emoji.ttf", "fonts/betgame-sans-400.otf", "fonts/betgame-sans-500.otf", "fonts/betgame-sans-700.otf", "fonts/betgame-sans-900.otf", "fonts/betgame-symbols.ttf", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "manifest.webmanifest"];          // web-stamp.py: ["index.html","betgame.js","<hash>.wasm",...,"fonts/...","betgame-pcm.worklet.js",...]
const CACHE = 'betgame-' + BUILD_ID;

self.addEventListener('install', e => {
  // no-cache: HTTP 캐시(ETag)로 재검증만 → 첫 방문 직후 7MB를 다시 받지 않는다.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'no-cache' })))));
});

self.addEventListener('activate', e => {
  // 지난 버전의 캐시를 지운다 (이 사이트의 것만: 'betgame-'로 시작하는 이름).
  // 'naegi-'는 옛 주소(/naegi-hwan/) 시절의 캐시다. 캐시 저장소는 같은 출처(harley-hwan.github.io)끼리 하나라 여기서도 보인다.
  // 지우면 옛 주소의 옛 워커가 캐시를 못 찾고 네트워크로 가서, 거기 남겨 둔 이사 안내(새 주소로 넘김)를 받는다.
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => (k.startsWith('betgame-') && k !== CACHE) || k.startsWith('naegi-')).map(k => caches.delete(k)))));
});

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  // 페이지(index.html)가 자기 빌드와 이 워커의 빌드가 같은지 묻는다. 다르면 페이지가 안전한 때 다시 읽는다.
  else if (e.data === 'version' && e.ports && e.ports[0]) e.ports[0].postMessage(BUILD_ID);
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // licenses는 끝의 /가 없어도 워커를 거치지 않는다 (Pages가 licenses/로 넘겨 준다. 워커가 받으면 그 주소에 앱이 열린다).
  if (u.origin !== location.origin || u.pathname.endsWith('/version.json') || /\/licenses(\/|$)/.test(u.pathname)) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: true }))
    .then(hit => hit || fetch(r)));
});
