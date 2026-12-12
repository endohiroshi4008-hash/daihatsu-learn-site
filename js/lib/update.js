// データ更新の確認と通知。新しい版が公開されていたら知らせ、再読み込みで反映する。
import { h } from './dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';

export async function checkForUpdate({ manual = false } = {}) {
  let cur, latest;
  try { cur = await data.getManifest(); latest = await data.fetchLatestManifest(); }
  catch { return { updated: false, message: '更新を確認できませんでした（オフラインの可能性）。' }; }
  if (latest.dataVersion !== cur.dataVersion) {
    showBanner(`教材データの新しい版（${latest.dataVersion}）があります。`, '更新する', () => reloadWithNewData());
    return { updated: true, message: `新しい版（${latest.dataVersion}）があります。` };
  }
  return { updated: false, message: manual ? `最新です（${cur.dataVersion}）。` : '' };
}
/** 起動時：前回見た版と違えば「更新されました」と知らせる */
export async function notifyIfChanged() {
  const m = await data.getManifest();
  const seen = store.getMeta('seenDataVersion');
  if (!seen) { store.setMeta('seenDataVersion', m.dataVersion); return; }
  if (seen === m.dataVersion) return;
  const ch = await data.changes().catch(() => null);
  const n = ch ? ch.revised.length + ch.added.length : 0;
  const mineRev = ch ? ch.revised.filter((x) => (x.type === 'question' ? store.qstat(x.id) : store.progress(x.id))).length : 0;
  showBanner(`教材データが更新されました${n ? `（追加・改訂 ${n}件${mineRev ? `、学習済みのうち改訂 ${mineRev}件` : ''}）` : ''}。`, '内容を見る', () => { location.hash = '#/updates'; });
}
async function reloadWithNewData() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch { /* なくてもよい */ }
  location.reload();
}
function showBanner(text, action, fn) {
  document.getElementById('update-banner')?.remove();
  const b = h('div', { id: 'update-banner', class: 'update-banner', role: 'status' }, h('span', { class: 'grow' }, text),
    h('button', { class: 'btn', type: 'button', onclick: () => { b.remove(); fn(); } }, action),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': '閉じる', onclick: () => b.remove() }, '×'));
  document.querySelector('.topbar')?.after(b);
}
