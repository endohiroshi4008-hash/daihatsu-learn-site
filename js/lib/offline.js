// オフライン用に教材データをまとめてこの端末に保存する（Service Worker のデータキャッシュに入れる）。
// 保存するのは版付きURL（?v=ハッシュ）なので、データが更新されると新しい版だけを取り直す。
import * as data from '../data/loader.js';

const DATA_CACHE = 'data-v2'; // sw.js と同じ名前
const BASE = new URL('../../data/', import.meta.url);

/** 保存の対象（教材・問題・車種・一覧・検索索引・画像・回路シミュレーター） */
async function targets() {
  const m = await data.getManifest();
  const urls = Object.entries(m.hashes || {}).map(([p, h]) => { const u = new URL(p, BASE); u.searchParams.set('v', h); return u.href; });
  try {
    const med = await data.media();
    for (const x of Object.values(med)) if (x.file) urls.push(new URL(x.file, BASE).href);
  } catch { /* 画像一覧がなければ省略 */ }
  try {
    const r = await fetch(new URL('sim/circuits/index.json', BASE));
    if (r.ok) { urls.push(r.url); for (const c of await r.json()) if (c.file) urls.push(new URL(`sim/circuits/${c.file}`, BASE).href); }
  } catch { /* 回路データがなければ省略 */ }
  return [...new Set(urls)];
}

export const available = () => 'caches' in self && 'serviceWorker' in navigator && location.protocol !== 'file:';

/** 保存済みの件数 { total, saved } */
export async function status() {
  if (!available()) return null;
  const [list, c] = await Promise.all([targets(), caches.open(DATA_CACHE)]);
  let saved = 0;
  await Promise.all(list.map(async (u) => { if (await c.match(u)) saved++; }));
  return { total: list.length, saved };
}

/** まとめて保存。onProgress(done, total)。同時に4件ずつ取得し、失敗した件数を返す */
export async function saveAll(onProgress = () => {}) {
  const list = await targets();
  const c = await caches.open(DATA_CACHE);
  let done = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < list.length) {
      const u = list[i++];
      try {
        if (!(await c.match(u))) { const r = await fetch(u); if (!r.ok) throw new Error(r.status); await c.put(u, r); }
      } catch { failed++; }
      onProgress(++done, list.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // 古い版（同じファイルで ?v= が違うもの）を消して容量を戻す
  const keep = new Set(list);
  for (const req of await c.keys()) { const u = new URL(req.url); if (u.searchParams.has('v') && !keep.has(u.href)) await c.delete(req); }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return { total: list.length, failed };
}
