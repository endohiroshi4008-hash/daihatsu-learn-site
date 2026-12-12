// 学習記録の保存層（IndexedDB）。
// - 画面からは同期的に読めるよう、起動時に記録をメモリへ読み込み、書き込みはまとめて非同期で保存する。
// - 解答の履歴（attempts）は追記のみで、メモリには件数だけを持つ（長期間の履歴でも起動を軽くするため）。
// - 問題ID・選択肢ID・改訂番号を保存し、教材が改訂されたら再確認を促す。
// - 教材データ（配布物）と個人の記録・メモは完全に別に保存する。
import * as idb from './idb.js';
import { schedule, qualityFromResult, isDue } from '../lib/srs.js';

export const RECORD_SCHEMA = 2;
export const BACKUP_VERSION = 2;
const SETTINGS_KEY = 'dlearn.settings';
const MEM_STORES = ['meta', 'progress', 'qstats', 'cards', 'bookmarks', 'notes', 'dx'];
let db = null;
let resolver = (id) => id;
export let persistent = false;
const M = Object.fromEntries(MEM_STORES.map((s) => [s, new Map()]));
let attemptCount = 0;
let pending = [];
let flushTimer = null;

const now = () => Date.now();
const iso = (t = now()) => new Date(t).toISOString();
const dayKey = (t = now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const uid = (p) => `${p}-${now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function keyOf(store) { return idb.STORES[store].keyPath; }
function put(store, value) {
  if (M[store]) M[store].set(value[keyOf(store)], value);
  pending.push({ store, op: 'put', value });
  schedule_();
}
function del(store, key) {
  M[store]?.delete(key);
  pending.push({ store, op: 'delete', key });
  schedule_();
}
function schedule_() { if (!flushTimer) flushTimer = setTimeout(flush, 60); }
export async function flush() {
  clearTimeout(flushTimer); flushTimer = null;
  if (!pending.length || !db) { pending = db ? pending : pending; return; }
  const ops = pending; pending = [];
  try { await idb.write(db, ops); }
  catch (e) {
    // 失敗した分は捨てずに戻し、次の保存で再試行する（容量不足が続く場合はメモリ上にだけ残る）
    pending = ops.concat(pending);
    console.error('記録の保存に失敗しました', e); dispatchEvent(new CustomEvent('dlearn:save-error'));
  }
}

/** 起動時に1回呼ぶ。resolveId はデータ側のID読み替え（manifest.redirects） */
export async function load({ resolveId, dbName } = {}) {
  if (resolveId) resolver = resolveId;
  try {
    db = await idb.open(dbName);
    persistent = true;
    const all = await Promise.all(MEM_STORES.map((s) => idb.getAll(db, s)));
    MEM_STORES.forEach((s, i) => { M[s].clear(); for (const v of all[i]) M[s].set(v[keyOf(s)], v); });
    attemptCount = await idb.count(db, 'attempts');
  } catch (e) {
    console.warn('IndexedDB を使えないため、記録はこの画面を閉じるまでの一時保存になります', e);
    db = null; persistent = false;
  }
  if (!M.meta.has('schema')) {
    await migrateFromLocalStorage();
    put('meta', { k: 'schema', v: RECORD_SCHEMA, createdAt: iso() });
  }
  applyRedirects();
  await flush();
  if (typeof addEventListener === 'function') {
    addEventListener('pagehide', () => { flush(); });
    document?.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  }
}
/** データ側でIDが統合・改名されたとき、記録のIDを読み替える */
function applyRedirects() {
  for (const [store, field] of [['progress', 'unitId'], ['qstats', 'questionId'], ['dx', 'caseId']]) {
    for (const [k, v] of [...M[store]]) {
      const nk = resolver(k);
      if (nk !== k && !M[store].has(nk)) { del(store, k); put(store, { ...v, [field]: nk, redirectedFrom: k }); }
    }
  }
  for (const [k, b] of [...M.bookmarks]) {
    const nid = resolver(b.id);
    if (nid !== b.id) { del('bookmarks', k); put('bookmarks', { ...b, id: nid, key: `${b.type}:${nid}` }); }
  }
}

// ---------------------------------------------------------------- v0.1（localStorage）からの移行
export function convertV1(r, n) {
  const out = { progress: [], qstats: [], attempts: [], bookmarks: [], notes: [], dx: [], meta: [] };
  if (r && typeof r === 'object') {
    for (const [id, l] of Object.entries(r.lessons || {})) {
      out.progress.push({ unitId: id, revision: null, status: l.status === 'done' ? 'done' : 'read', understanding: l.status === 'done' ? '復習中' : '未学習',
        firstAt: iso(l.firstAt || now()), updatedAt: iso(l.lastAt || now()), scroll: l.scroll || 0, lastBlockId: null });
    }
    for (const [id, a] of Object.entries(r.answers || {})) {
      out.qstats.push({ questionId: id, unitId: null, n: a.n || 0, correct: a.correct || 0, streak: a.streak || 0, last: !!a.last,
        lastAt: iso(a.lastAt || now()), topic: a.topic || '', lastRevision: null, lastCorrectRevision: a.last ? null : undefined,
        review: !!(r.review || {})[id], srs: null, migrated: true });
    }
    for (const e of r.log || []) {
      if (e.kind === 'answer') out.attempts.push({ eventId: uid('m'), unitId: null, questionId: e.id, questionRevision: null, selectedId: null, correct: !!e.ok, at: iso(e.t), migrated: true });
    }
    for (const b of Object.values(r.bookmarks || {})) out.bookmarks.push({ key: `${b.type}:${b.id}`, type: b.type, id: b.id, title: b.title, at: iso(b.at || now()) });
    for (const [id, d] of Object.entries(r.diagnosis || {})) out.dx.push({ caseId: id, attempts: d.attempts || 0, solved: !!d.solved, best: null, lastAt: iso(d.lastAt || now()), history: [] });
    if (r.last) out.meta.push({ k: 'last', v: { hash: r.last.hash, title: r.last.title, at: iso(r.last.at) } });
  }
  for (const nn of Object.values((n && n.notes) || {})) out.notes.push({ id: nn.id, body: nn.body, target: nn.target || null, createdAt: iso(nn.createdAt), updatedAt: iso(nn.updatedAt) });
  return out;
}
async function migrateFromLocalStorage() {
  let r = null, n = null;
  try { r = JSON.parse(localStorage.getItem('dlearn.records') || 'null'); n = JSON.parse(localStorage.getItem('dlearn.notes') || 'null'); } catch { /* 壊れていれば移行しない */ }
  if (!r && !n) return;
  const c = convertV1(r, n);
  for (const [s, rows] of Object.entries(c)) for (const v of rows) put(s, v);
  attemptCount += c.attempts.length;
  put('meta', { k: 'migratedFromV1', v: iso(), counts: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.length])) });
  try { localStorage.setItem('dlearn.records.v1-backup', localStorage.getItem('dlearn.records') || ''); localStorage.removeItem('dlearn.records'); } catch { /* 失敗しても記録は IndexedDB にある */ }
}

// ---------------------------------------------------------------- 汎用
export const getMeta = (k) => M.meta.get(k)?.v;
export function setMeta(k, v) { put('meta', { k, v }); }
function touchDay(kind) {
  const days = { ...(getMeta('days') || {}) };
  const k = dayKey(); days[k] = (days[k] || 0) + 1; setMeta('days', days);
  const log = [...(getMeta('log') || []), { t: iso(), kind }].slice(-200); setMeta('log', log);
}
export function streakDays() {
  const days = getMeta('days') || {};
  let n = 0; const d = new Date();
  if (!days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const activityDays = () => getMeta('days') || {};
export const isFirstUse = () => !M.progress.size && !M.qstats.size && !Object.keys(getMeta('days') || {}).length;

// ---------------------------------------------------------------- 再開
export function setLast(hash, title) { setMeta('last', { hash, title, at: iso() }); }
export const last = () => getMeta('last') || null;
export const session = (key) => getMeta(`session:${key}`) || null;
export function saveSession(key, state) { setMeta(`session:${key}`, { ...state, savedAt: iso() }); }
export function clearSession(key) { del('meta', `session:${key}`); }
export function sessions() {
  return [...M.meta.values()].filter((m) => m.k.startsWith('session:') && m.v).map((m) => ({ key: m.k.slice(8), ...m.v })).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}

// ---------------------------------------------------------------- 教材の進み具合
export const progress = (unitId) => M.progress.get(unitId) || null;
export const allProgress = () => [...M.progress.values()];
/** 教材を開いた。初回は現在の改訂を記録する。改訂後は revision を古いまま残し、画面が再確認を促す */
export function openUnit(u) {
  const p = M.progress.get(u.id);
  if (!p) put('progress', { unitId: u.id, revision: u.rev, blockRevs: u.blockRevs || {}, status: 'read', understanding: '未学習', firstAt: iso(), updatedAt: iso(), lastBlockId: null, scroll: 0 });
  else put('progress', { ...p, updatedAt: iso() });
  touchDay('unit');
}
/** 改訂の確認（再読）を済ませた */
export function ackRevision(u) {
  const p = M.progress.get(u.id); if (!p) return;
  put('progress', { ...p, revision: u.rev, blockRevs: u.blockRevs || {}, ackAt: iso(), understanding: p.understanding === '説明できる' ? '復習中' : p.understanding });
}
export function setDone(u, done) {
  const p = M.progress.get(u.id) || { unitId: u.id, firstAt: iso(), understanding: '未学習' };
  put('progress', { ...p, status: done ? 'done' : 'read', revision: u.rev, blockRevs: u.blockRevs || {}, updatedAt: iso(), understanding: done && p.understanding === '未学習' ? '復習中' : p.understanding });
  if (done) touchDay('done');
}
export function setUnderstanding(unitId, level) {
  const p = M.progress.get(unitId); if (!p) return;
  put('progress', { ...p, understanding: level, updatedAt: iso() });
}
export function savePosition(unitId, scroll, lastBlockId) {
  const p = M.progress.get(unitId); if (!p) return;
  if (p.scroll === scroll && p.lastBlockId === lastBlockId) return;
  put('progress', { ...p, scroll, lastBlockId });
}
/** 改訂の判定：'new'（未読）| 'ok' | 'revised'（読んだ後に改訂） */
export function revisionState(u) {
  const p = M.progress.get(u.id);
  if (!p) return { state: 'new' };
  if (p.revision == null) return { state: 'ok', unknown: true }; // 旧版からの移行分は改訂番号が分からない
  if ((u.rev || 1) > p.revision) {
    const changed = Object.entries(u.blockRevs || {}).filter(([b, r]) => !p.blockRevs?.[b] || p.blockRevs[b] < r).map(([b]) => b);
    return { state: 'revised', from: p.revision, to: u.rev, changedBlocks: changed };
  }
  return { state: 'ok' };
}

// ---------------------------------------------------------------- 問題
export const qstat = (id) => M.qstats.get(id) || null;
export const allQStats = () => [...M.qstats.values()];
export const attemptsTotal = () => attemptCount;
/**
 * 解答を記録する。attempts（履歴）と qstats（集計・間隔反復）を更新する。
 * answer: { selectedId | selectedIds | order }
 */
export function recordAttempt(q, answer, result, { mode = 'quiz' } = {}) {
  const t = iso();
  const ev = {
    eventId: uid('e'), unitId: q.unitId, questionId: q.id, questionRevision: q.revision, kind: q.kind,
    selectedId: answer.selectedId ?? null, selectedIds: answer.selectedIds ?? null, order: answer.order ?? null,
    correct: !!result.correct, partial: !!result.partial, at: t, mode,
  };
  pending.push({ store: 'attempts', op: 'put', value: ev }); attemptCount++;
  const s = M.qstats.get(q.id) || { questionId: q.id, n: 0, correct: 0, streak: 0, wrongChoices: {} };
  const ns = { ...s, unitId: q.unitId, topic: q.topic || s.topic || '', n: s.n + 1, lastAt: t, last: !!result.correct, lastRevision: q.revision };
  if (result.correct) { ns.correct = s.correct + 1; ns.streak = (s.streak || 0) + 1; ns.lastCorrectRevision = q.revision; }
  else { ns.streak = 0; if (answer.selectedId) ns.wrongChoices = { ...(s.wrongChoices || {}), [answer.selectedId]: ((s.wrongChoices || {})[answer.selectedId] || 0) + 1 }; }
  // 復習の対象：間違えたら入り、2回連続で正解したら外れる
  ns.review = result.correct ? (s.review && ns.streak < 2) : true;
  ns.srs = schedule(s.srs, qualityFromResult(result));
  put('qstats', ns);
  touchDay('answer');
  return ev;
}
export const reviewIds = () => [...M.qstats.values()].filter((s) => s.review).map((s) => s.questionId);
export const dueQuestionIds = (t = now()) => [...M.qstats.values()].filter((s) => isDue(s.srs, t)).sort((a, b) => a.srs.due - b.srs.due).map((s) => s.questionId);
/** 問題の改訂判定：解いた後に改訂された／選んだ選択肢が無くなった */
export function questionRecheck(q) {
  const s = M.qstats.get(q.id);
  if (!s || s.lastRevision == null) return null;
  if (q.revision > s.lastRevision) return { from: s.lastRevision, to: q.revision };
  return null;
}
export function topicStats() {
  const out = {};
  for (const s of M.qstats.values()) {
    const t = s.topic || 'other';
    out[t] ??= { n: 0, correct: 0, questions: 0, wrongNow: 0 };
    out[t].n += s.n; out[t].correct += s.correct; out[t].questions++; if (s.review) out[t].wrongNow++;
  }
  for (const v of Object.values(out)) v.rate = v.n ? v.correct / v.n : 0;
  return out;
}
/** 苦手分野：解答が一定数以上あり、正答率が低い分野 */
export function weakTopics({ minAttempts = 3, threshold = 0.7 } = {}) {
  return Object.entries(topicStats()).filter(([, v]) => v.n >= minAttempts && v.rate < threshold).sort((a, b) => a[1].rate - b[1].rate).map(([k, v]) => ({ topic: k, ...v }));
}
export function unitQuestionStats(unitId) {
  const ss = [...M.qstats.values()].filter((s) => s.unitId === unitId);
  return { answered: ss.length, correctNow: ss.filter((s) => s.last).length, review: ss.filter((s) => s.review).length };
}
export async function attemptsOf(questionId) {
  if (!db) return [];
  await flush();
  return idb.byIndex(db, 'attempts', 'questionId', questionId);
}

// ---------------------------------------------------------------- 暗記カード
export const card = (id) => M.cards.get(id) || null;
export function rateCard(id, quality) {
  const c = M.cards.get(id) || { id };
  put('cards', { ...c, srs: schedule(c.srs, quality), n: (c.n || 0) + 1, lastAt: iso() });
  touchDay('card');
}
export const cardDue = (id, t = now()) => { const c = M.cards.get(id); return !c || isDue(c.srs, t); };
export const cardsSeen = () => M.cards.size;

// ---------------------------------------------------------------- 診断・回路演習
export const dxState = (id) => M.dx.get(id) || null;
export function recordDx(id, result) {
  const d = M.dx.get(id) || { caseId: id, attempts: 0, solved: false, best: null, history: [] };
  const h = { ...result, simAt: result.at, at: iso() };
  put('dx', { ...d, attempts: d.attempts + 1, solved: d.solved || !!result.correct, best: result.score != null ? Math.max(d.best ?? 0, result.score) : d.best,
    lastAt: h.at, history: [...(d.history || []), h].slice(-30) });
  touchDay('dx');
}

// ---------------------------------------------------------------- ブックマーク・メモ
export const isBookmarked = (type, id) => M.bookmarks.has(`${type}:${id}`);
export function toggleBookmark(type, id, title) {
  const key = `${type}:${id}`;
  if (M.bookmarks.has(key)) { del('bookmarks', key); return false; }
  put('bookmarks', { key, type, id, title, at: iso() }); return true;
}
export const bookmarks = () => [...M.bookmarks.values()].sort((a, b) => b.at.localeCompare(a.at));
export const notes = () => [...M.notes.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
export const note = (id) => M.notes.get(id) || null;
export const notesFor = (type, id) => notes().filter((n) => n.target?.type === type && n.target?.id === id);
export function saveNote({ id, body, target }) {
  const nid = id || uid('note');
  const prev = M.notes.get(nid);
  put('notes', { id: nid, body: String(body).slice(0, 20000), target: target ?? prev?.target ?? null, createdAt: prev?.createdAt || iso(), updatedAt: iso() });
  return nid;
}
export function deleteNote(id) { del('notes', id); }

// ---------------------------------------------------------------- 設定（起動直後の表示に使うため localStorage）
export const DEFAULT_SETTINGS = { fontScale: 1, theme: 'auto', lineHeight: 'normal', showTestBadge: true };
export function settings() { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; } }
export function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* 容量不足 */ } }

// ---------------------------------------------------------------- バックアップ・復元
async function dumpAll() {
  await flush();
  const stores = {};
  for (const s of MEM_STORES) stores[s] = [...M[s].values()];
  stores.attempts = db ? await idb.getAll(db, 'attempts') : [];
  return stores;
}
export async function exportBackup(dataVersion) {
  return { app: 'dlearn', kind: 'backup', backupVersion: BACKUP_VERSION, recordSchema: RECORD_SCHEMA, exportedAt: iso(), dataVersion, stores: await dumpAll(), settings: settings() };
}
const isStr = (x) => typeof x === 'string';
const VALIDATORS = {
  meta: (v) => isStr(v.k),
  progress: (v) => isStr(v.unitId),
  qstats: (v) => isStr(v.questionId) && Number.isFinite(v.n),
  attempts: (v) => isStr(v.eventId) && isStr(v.questionId) && typeof v.correct === 'boolean' && isStr(v.at),
  cards: (v) => isStr(v.id),
  bookmarks: (v) => isStr(v.key) && isStr(v.type) && isStr(v.id),
  notes: (v) => isStr(v.id) && isStr(v.body),
  dx: (v) => isStr(v.caseId),
};
/** バックアップの中身を検査し、取り込める形に正規化する。不正なら例外（現在の記録は変更しない） */
export function parseBackup(obj) {
  if (!obj || obj.app !== 'dlearn' || obj.kind !== 'backup') throw new Error('このアプリのバックアップファイルではありません');
  let stores;
  if (obj.backupVersion === 1) stores = { ...convertV1(obj.records, obj.notes), cards: [] };
  else if (obj.backupVersion === 2) stores = obj.stores;
  else throw new Error(`対応していないバックアップの形式です（${obj.backupVersion}）`);
  if (!stores || typeof stores !== 'object') throw new Error('学習記録が含まれていません');
  const clean = {}; const rejected = {};
  for (const [s, ok] of Object.entries(VALIDATORS)) {
    const rows = Array.isArray(stores[s]) ? stores[s] : [];
    clean[s] = rows.filter((v) => v && typeof v === 'object' && ok(v));
    if (clean[s].length !== rows.length) rejected[s] = rows.length - clean[s].length;
  }
  clean.meta = clean.meta.filter((m) => m.k !== 'schema');
  return { stores: clean, rejected, settings: obj.settings, exportedAt: obj.exportedAt };
}
/** mode: 'replace'（置き換え）| 'merge'（統合。同じ eventId の解答は二重に取り込まない） */
export async function importBackup(obj, { mode = 'merge', includeNotes = true } = {}) {
  const parsed = parseBackup(obj);
  const cur = await dumpAll();
  const snapOps = [{ store: 'snap', op: 'put', value: { k: 'pre-import', at: iso(), stores: cur } }];
  if (db) await idb.write(db, snapOps);
  const ops = [];
  const stats = { added: {}, skipped: {} };
  for (const s of [...MEM_STORES, 'attempts']) {
    if (s === 'notes' && !includeNotes) continue;
    const incoming = parsed.stores[s] || [];
    const key = keyOf(s);
    if (mode === 'replace') { ops.push({ store: s, op: 'clear' }); if (M[s]) M[s].clear(); }
    const existing = s === 'attempts' ? new Set(mode === 'replace' ? [] : cur.attempts.map((a) => a.eventId)) : null;
    let added = 0, skipped = 0;
    for (const v of incoming) {
      if (s === 'attempts') { if (existing.has(v.eventId)) { skipped++; continue; } existing.add(v.eventId); }
      else if (mode === 'merge' && M[s].has(v[key])) {
        const old = M[s].get(v[key]);
        const newer = (x) => x.updatedAt || x.lastAt || x.at || '';
        if (newer(old) >= newer(v)) { skipped++; continue; }
      }
      ops.push({ store: s, op: 'put', value: v }); if (M[s]) M[s].set(v[key], v); added++;
    }
    stats.added[s] = added; stats.skipped[s] = skipped;
  }
  if (db) { await flush(); await idb.write(db, ops); attemptCount = await idb.count(db, 'attempts'); }
  if (parsed.settings) saveSettings({ ...DEFAULT_SETTINGS, ...parsed.settings });
  applyRedirects(); await flush();
  return { ...stats, rejected: parsed.rejected };
}
export async function hasSnapshot() { return db ? !!(await idb.get(db, 'snap', 'pre-import')) : false; }
export async function restoreSnapshot() {
  const s = db && await idb.get(db, 'snap', 'pre-import');
  if (!s) return false;
  await importBackup({ app: 'dlearn', kind: 'backup', backupVersion: 2, stores: s.stores }, { mode: 'replace' });
  await idb.write(db, [{ store: 'snap', op: 'delete', key: 'pre-import' }]);
  return true;
}
export async function resetRecords() {
  const cur = await dumpAll();
  const ops = [{ store: 'snap', op: 'put', value: { k: 'pre-import', at: iso(), stores: cur } }];
  for (const s of [...MEM_STORES, 'attempts']) { ops.push({ store: s, op: 'clear' }); M[s]?.clear(); }
  if (db) { await flush(); await idb.write(db, ops); }
  attemptCount = 0;
  put('meta', { k: 'schema', v: RECORD_SCHEMA, createdAt: iso() });
  await flush();
}
/** 記録を消えにくくする（ブラウザの容量整理の対象から外す）。結果：true＝許可、false＝不許可、null＝非対応 */
export async function persistState() { try { return navigator.storage?.persisted ? await navigator.storage.persisted() : null; } catch { return null; } }
export async function requestPersist() { try { return navigator.storage?.persist ? await navigator.storage.persist() : null; } catch { return null; } }
export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
export const counts = () => ({ progress: M.progress.size, qstats: M.qstats.size, attempts: attemptCount, cards: M.cards.size, notes: M.notes.size, bookmarks: M.bookmarks.size, dx: M.dx.size });
