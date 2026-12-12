// IndexedDB の最小限のラッパー（外部ライブラリなし）。
export const STORES = {
  meta: { keyPath: 'k' },               // 設定以外の雑多な値（最後に開いた画面・中断中の演習・既読のデータ版など）
  progress: { keyPath: 'unitId' },      // 教材・事例ごとの進み具合（改訂番号・最後の段落・理解度）
  qstats: { keyPath: 'questionId' },    // 問題ごとの集計と間隔反復の状態
  attempts: { keyPath: 'eventId', indexes: [['questionId', 'questionId'], ['at', 'at']] }, // 解答の履歴（追記のみ）
  cards: { keyPath: 'id' },             // 暗記カードの間隔反復
  bookmarks: { keyPath: 'key' },
  notes: { keyPath: 'id' },
  dx: { keyPath: 'caseId' },            // 故障診断・回路演習の結果
  snap: { keyPath: 'k' },               // 復元前の退避
};
export const DB_NAME = 'dlearn';
export const DB_VERSION = 1;

const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function open(name = DB_NAME) {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB が使えません');
  const r = indexedDB.open(name, DB_VERSION);
  r.onupgradeneeded = () => {
    const db = r.result;
    for (const [s, def] of Object.entries(STORES)) {
      if (db.objectStoreNames.contains(s)) continue;
      const os = db.createObjectStore(s, { keyPath: def.keyPath });
      for (const [iname, path] of def.indexes || []) os.createIndex(iname, path);
    }
  };
  const db = await req(r);
  db.onversionchange = () => db.close();
  return db;
}
export async function getAll(db, store) {
  return req(db.transaction(store).objectStore(store).getAll());
}
export async function count(db, store) {
  return req(db.transaction(store).objectStore(store).count());
}
export async function get(db, store, key) {
  return req(db.transaction(store).objectStore(store).get(key));
}
export async function byIndex(db, store, index, key) {
  return req(db.transaction(store).objectStore(store).index(index).getAll(key));
}
/** ops: [{ store, op:'put'|'delete'|'clear', value?, key? }] を1つのトランザクションで実行 */
export function write(db, ops) {
  const stores = [...new Set(ops.map((o) => o.store))];
  if (!stores.length) return Promise.resolve();
  return new Promise((res, rej) => {
    const tx = db.transaction(stores, 'readwrite');
    for (const o of ops) {
      const os = tx.objectStore(o.store);
      if (o.op === 'put') os.put(o.value);
      else if (o.op === 'delete') os.delete(o.key);
      else if (o.op === 'clear') os.clear();
    }
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error || new Error('トランザクションが中断されました'));
  });
}
