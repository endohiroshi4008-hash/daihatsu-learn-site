// 教材データの読み込み層（サイト用データ 形式2）。
// 画面はこの関数群だけを使い、ファイル配置を直接知らない。
// 一覧（軽量）は起動時・一覧画面で読み、詳細（1件1ファイル）は開いたときだけ読む。
import { resolveWith } from './model.js';

const BASE = new URL('../../data/', import.meta.url);
const cache = new Map();
let manifest = null;
export const SUPPORTED_FORMAT = 2;

async function getJSON(path, { fresh = false } = {}) {
  if (!fresh && cache.has(path)) return cache.get(path);
  const url = new URL(path, BASE);
  // 同じ版のデータはキャッシュを使い、版が変わったら新しいURLになる（manifest のハッシュを付ける）
  const h = manifest?.hashes?.[path];
  if (h) url.searchParams.set('v', h);
  const p = fetch(url, fresh ? { cache: 'no-store' } : undefined).then((r) => {
    if (!r.ok) throw new DataError(`データを読み込めません: ${path}（${r.status}）`);
    return r.json();
  });
  if (!fresh) cache.set(path, p);
  try { return await p; } catch (e) { cache.delete(path); throw e instanceof DataError ? e : new DataError(`データを読み込めません: ${path}（通信できません）`); }
}

export async function getManifest() {
  if (manifest) return manifest;
  const m = await getJSON('manifest.json', { fresh: true }).catch(() => getJSON('manifest.json'));
  if (m.format !== SUPPORTED_FORMAT) console.warn(`未対応のデータ形式です: ${m.format}`);
  manifest = m;
  return m;
}
/** サーバー上の最新の manifest を取りに行く（更新の確認） */
export async function fetchLatestManifest() {
  const r = await fetch(new URL('manifest.json', BASE), { cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
export const resolveId = (id) => resolveWith(manifest?.redirects, id);
const file = async (key) => getJSON((await getManifest()).files[key]);

// ---- 一覧（軽量）
let coreP = null;
export async function core() {
  if (!coreP) coreP = file('core').then((c) => ({ ...c, byId: new Map(c.units.map((u) => [u.id, u])) })).catch((e) => { coreP = null; throw e; });
  return coreP;
}
export const units = async () => (await core()).units;
export async function unitSummary(id) { return (await core()).byId.get(resolveId(id)) || null; }
export const topics = async () => (await core()).topics;
export const curriculum = async () => (await core()).curriculum;
export const vehicles = () => file('vehicles');
export const powertrains = () => file('powertrains');
let conceptsP = null;
export async function concepts() {
  if (!conceptsP) conceptsP = file('concepts').then((list) => ({ list, byId: new Map(list.map((c) => [c.id, c])) })).catch((e) => { conceptsP = null; throw e; });
  return conceptsP;
}
export const recalls = () => file('recalls');
export const faults = () => file('faults');
export const media = () => file('media');
export const sources = () => file('sources');
export const changes = () => file('changes');
let variantsP = null;
/** 全仕様の索引（列指向）→ オブジェクトの配列 */
export async function variantsIndex() {
  if (!variantsP) variantsP = file('variantsIndex').then((x) => {
    const rows = x.rows.map((r) => Object.fromEntries(x.cols.map((c, i) => [c, r[i]])));
    return { rows, byId: new Map(rows.map((r) => [r.id, r])), sameTypeCode: x.sameTypeCode || {} };
  }).catch((e) => { variantsP = null; throw e; });
  return variantsP;
}
let searchP = null;
/** 検索索引（種類ごとに分割。全部そろうまで待つ） */
export async function searchIndex() {
  if (!searchP) searchP = getManifest().then((m) => Promise.all(m.files.search.map((p) => getJSON(p)))).then((parts) => parts.flat()).catch((e) => { searchP = null; throw e; });
  return searchP;
}

// ---- 詳細（開いたときだけ読む）
export async function unit(id) {
  const rid = resolveId(id);
  if (!(await unitSummary(rid))) throw new NotFound('教材', id);
  return getJSON(`unit/${rid}.json`);
}
export async function questionsOf(unitId) {
  const u = await unitSummary(unitId);
  if (!u) throw new NotFound('教材', unitId);
  if (!u.qCount) return { unitId: u.id, questions: [], blockHeadings: {}, _media: {}, _sources: {} };
  return getJSON(`questions/${u.id}.json`);
}
export async function vehicle(id) {
  const rid = resolveId(id);
  const list = await vehicles();
  if (!list.some((v) => v.id === rid)) throw new NotFound('車種', id);
  return getJSON(`vehicle/${rid}.json`);
}
/** 仕様（T）から、その仕様を含む車種ファイルを読む */
export async function variant(id) {
  const rid = resolveId(id);
  const vi = await variantsIndex();
  const row = vi.byId.get(rid);
  if (!row) throw new NotFound('仕様', id);
  const v = await vehicle(row.vehicleId);
  return { vehicleData: v, variant: v.variants.find((x) => x.id === rid) };
}
/** 問題IDの一覧から問題本体を集める（記録に unitId があるので必要な教材の分だけ読む） */
export async function questionsByIds(ids, unitOf) {
  const want = new Set(ids.map(resolveId));
  const byUnit = new Map();
  for (const id of want) { const u = unitOf(id); if (!u) continue; if (!byUnit.has(u)) byUnit.set(u, []); byUnit.get(u).push(id); }
  const out = new Map();
  await Promise.all([...byUnit.keys()].map(async (u) => {
    try {
      const set = await questionsOf(u);
      for (const q of set.questions) if (want.has(q.id)) out.set(q.id, { ...q, _set: set });
    } catch (e) { if (!(e instanceof NotFound)) throw e; }
  }));
  return ids.map(resolveId).filter((id) => out.has(id)).map((id) => out.get(id));
}

export class NotFound extends Error {
  constructor(kind, id) { super(`${kind}が見つかりません（ID: ${id}）`); this.kind = kind; this.id = id; }
}
export class DataError extends Error {}
/** テスト・負荷試験用：読み込み済みの内容を捨てる */
export function _reset() { cache.clear(); manifest = null; coreP = conceptsP = variantsP = searchP = null; }
