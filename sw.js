// Service Worker：オフライン利用と高速起動のためのキャッシュ。
// - アプリ本体（HTML/CSS/JS）は sw-shell.json の一覧を事前にキャッシュする。版（SHELL_VERSION）は gen-sw-list.mjs が
//   このファイルに書き込むので、本体が変わると sw.js も変わり、ブラウザが新しい Service Worker に入れ替える。
// - 教材データ：URLに版（?v=ハッシュ）が付いたものは内容が変わらないため「キャッシュ優先」。
//   manifest.json と版なしのデータは「ネットワーク優先・失敗時はキャッシュ」。開いたことのあるデータはオフラインでも読める。
const SHELL_LIST = 'sw-shell.json';
const SHELL_VERSION = 'dde5b4f98d28'; // tools/gen-sw-list.mjs が書き込む（手で変えない）
const DATA_CACHE = 'data-v2';
const MAX_DATA_ENTRIES = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const res = await fetch(SHELL_LIST, { cache: 'no-store' });
    const { files } = await res.json();
    const c = await caches.open(`shell-${SHELL_VERSION}`);
    // HTTP キャッシュを通さずに取得する（古い本体が新しい版のキャッシュに入らないように）
    await c.addAll(files.map((f) => new Request(f, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 古い本体のキャッシュを消す（いま動いている版だけ残す）
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== `shell-${SHELL_VERSION}`).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_DATA_ENTRIES) await Promise.all(keys.slice(0, keys.length - MAX_DATA_ENTRIES).map((k) => cache.delete(k)));
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/data/')) {
    const versioned = url.searchParams.has('v') || /\/data\/media\//.test(url.pathname);
    if (versioned) {
      e.respondWith(caches.open(DATA_CACHE).then(async (c) => {
        const hit = await c.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) { c.put(e.request, res.clone()); trim(c); }
        return res;
      }));
      return;
    }
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(DATA_CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: false }).then((r) => r || Response.error())));
    return;
  }
  // 本体は、この Service Worker の版のキャッシュだけから返す（古い版のキャッシュが残っていても混ざらない）
  // caches.open は無ければ作ってしまうため、cacheName 指定の caches.match を使う
  e.respondWith(caches.match(e.request, { cacheName: `shell-${SHELL_VERSION}`, ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
