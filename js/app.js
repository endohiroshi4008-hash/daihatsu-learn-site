// アプリ本体：ルーティング・共通レイアウト・設定の反映。
import * as data from './data/loader.js';
import * as store from './store/records.js';
import { h, toast } from './lib/dom.js';
import { routes } from './routes.js';
import { applySettings } from './lib/theme.js';
import { notifyIfChanged, checkForUpdate } from './lib/update.js';

const main = document.getElementById('main');
const titleEl = document.getElementById('page-title');
const backBtn = document.getElementById('back-btn');
let cleanup = null;
let navDepth = 0;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, query: new URLSearchParams(qs || ''), raw };
}

let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  const { path, query, raw } = parseHash();
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  let match = null;
  for (const r of routes) {
    const m = path.match(r.re);
    if (m) { match = { r, params: m.slice(1).map(decodeURIComponent) }; break; }
  }
  // タブの現在位置
  const tab = match?.r.tab || '';
  document.querySelectorAll('.tabbar a').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  backBtn.hidden = !match?.r.back;

  if (!match) { show('ページが見つかりません', h('p', { class: 'empty' }, 'ページが見つかりません。', h('a', { href: '#/' }, 'ホームへ戻る'))); return; }
  main.replaceChildren(h('p', { class: 'loading' }, '読み込み中…'));
  try {
    const res = await match.r.view({ params: match.params, query, raw });
    if (seq !== renderSeq) return; // 読み込み中に別の画面へ移動した（画面内の replaceState は対象外）
    show(res.title, res.node);
    cleanup = res.cleanup || null;
    if (res.resume !== false && match.r.resume) store.setLast('#' + raw, res.title);
    if (res.after) res.after();
    else window.scrollTo(0, 0);
  } catch (e) {
    if (!(e instanceof data.NotFound) && !(e instanceof data.DataError)) console.error(e);
    show('エラー', h('div', { class: 'card' },
      h('p', null, e instanceof data.NotFound ? e.message : e instanceof data.DataError ? `${e.message}。オフラインの場合は、一度開いた画面だけ表示できます。` : `表示中にエラーが発生しました：${e.message}`),
      e instanceof data.DataError ? h('p', null, h('button', { class: 'btn', type: 'button', onclick: () => render() }, '再試行')) : null,
      h('p', null, h('a', { href: '#/' }, 'ホームへ戻る'))));
  }
}
function show(title, node) {
  titleEl.textContent = title;
  document.title = `${title}｜整備実務ノート`;
  main.replaceChildren(node);
}

backBtn.addEventListener('click', () => { if (navDepth > 1) history.back(); else location.hash = '#/'; });
addEventListener('dlearn:save-error', () => toast('記録を保存できませんでした（容量不足の可能性）'));

async function start() {
  applySettings();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applySettings());
  try {
    const m = await data.getManifest();
    const banner = document.getElementById('sample-banner');
    banner.hidden = !m.hasTest;
    if (m.notice) banner.textContent = m.notice;
  } catch (e) {
    main.replaceChildren(h('div', { class: 'card' }, h('p', null, '教材データを読み込めませんでした。通信状態を確認してください。'), h('p', { class: 'small muted' }, e.message)));
    return;
  }
  await store.load({ resolveId: data.resolveId });
  navDepth = 1;
  // 記録の読み込み後に登録する（読み込み前の画面描画を防ぐ）
  addEventListener('hashchange', () => { navDepth++; render(); });
  // 現在と同じ画面へのリンク（例：復習結果から再度復習）は hashchange が起きないため再描画する
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (a && a.getAttribute('href') === location.hash && !e.defaultPrevented) { e.preventDefault(); render(); }
  });
  render();
  notifyIfChanged().catch(() => {});
  // 開いたままでも、復帰時に新しいデータの版がないか確かめる
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate().catch(() => {}); });
  // ブラウザに記録を消されにくくする（対応ブラウザのみ）
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW 登録失敗', e));
  }
}
start();
