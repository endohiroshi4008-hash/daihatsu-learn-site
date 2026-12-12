import * as offline from '../lib/offline.js';
import { h, fill, toast, confirmButton } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { applySettings } from '../lib/theme.js';
import { checkForUpdate } from '../lib/update.js';

export default async function settingsView() {
  const m = await data.getManifest();
  let s = store.settings();
  const save = (patch) => { s = { ...s, ...patch }; store.saveSettings(s); applySettings(s); drawPrefs(); };
  const prefs = h('div');
  const seg = (label, key, opts) => h('div', { class: 'field' }, h('span', null, label), h('div', { class: 'seg', role: 'group', 'aria-label': label },
    opts.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(s[key] === v), onclick: () => save({ [key]: v }) }, l))));
  const drawPrefs = () => fill(prefs,
    seg('文字の大きさ', 'fontScale', [[0.9, '小'], [1, '標準'], [1.15, '大'], [1.3, '特大']]),
    seg('行の間隔', 'lineHeight', [['normal', '標準'], ['wide', '広め']]),
    seg('画面の色', 'theme', [['auto', '端末に合わせる'], ['light', '明るい'], ['dark', '暗い']]));
  drawPrefs();

  const status = h('div', { class: 'small muted', 'aria-live': 'polite' });
  const est = await store.storageEstimate();
  const persisted = await store.persistState();
  const persistBtn = persisted === false ? h('button', { class: 'btn', type: 'button', onclick: async () => {
    const ok = await store.requestPersist();
    toast(ok ? '記録を消えにくい設定にしました' : 'ブラウザが許可しませんでした（ホーム画面に追加すると許可されやすくなります）');
    if (ok) persistBtn.remove();
  } }, '記録を消えにくくする') : null;
  const c = store.counts();
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', 'aria-label': 'バックアップファイル', class: 'input' });
  let mode = 'merge';
  const modeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': '復元の方法' });
  const drawMode = () => fill(modeSeg, [['merge', '今の記録に統合'], ['replace', '置き換える']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(mode === k), onclick: () => { mode = k; drawMode(); } }, l)));
  drawMode();
  const exportBtn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    const obj = await store.exportBackup(m.dataVersion);
    const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `dlearn-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('バックアップを保存しました');
  } }, '記録をファイルに保存');
  const importBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const f = fileInput.files?.[0];
    if (!f) { toast('ファイルを選んでください'); return; }
    if (f.size > 50 * 1024 * 1024) { fill(status, '50MBを超えるファイルは読み込めません。'); return; }
    try {
      const obj = JSON.parse(await f.text());
      const r = await store.importBackup(obj, { mode });
      const added = Object.values(r.added).reduce((a, b) => a + b, 0), skipped = Object.values(r.skipped).reduce((a, b) => a + b, 0);
      const rej = Object.values(r.rejected).reduce((a, b) => a + b, 0);
      fill(status, `復元しました：取り込み ${added}件、重複・古いため省略 ${skipped}件${rej ? `、形式が不正で除外 ${rej}件` : ''}。復元前の状態は1回分だけ戻せます。`);
      toast('復元しました');
    } catch (e) { fill(status, `復元できませんでした：${e.message}（今の記録は変更していません）`); }
  } }, 'ファイルから復元');
  const undoBox = h('div');
  if (await store.hasSnapshot()) undoBox.append(h('button', { class: 'btn', type: 'button', onclick: async () => { if (await store.restoreSnapshot()) { toast('復元前の状態に戻しました'); undoBox.replaceChildren(); } } }, '直前の復元・リセットを取り消す'));

  const updBox = h('div', { class: 'small muted' });
  const node = h('div', null,
    h('section', { class: 'card' }, h('h3', null, '表示'), prefs),
    h('section', { class: 'card' }, h('h3', null, '学習記録のバックアップ'),
      h('p', { class: 'small' }, '記録はこの端末のブラウザ（IndexedDB）にだけ保存されます。機種変更やブラウザのデータ削除に備えて、ときどきファイルに保存してください。'),
      h('dl', { class: 'kv small' }, h('dt', null, '保存先'), h('dd', null, store.persistent ? 'IndexedDB（端末内）' : '一時保存（画面を閉じると消えます）'),
        h('dt', null, '件数'), h('dd', null, `教材${c.progress}・問題${c.qstats}・解答履歴${c.attempts}・カード${c.cards}・メモ${c.notes}・ブックマーク${c.bookmarks}`),
        est ? [h('dt', null, '使用量'), h('dd', null, `${(est.usage / 1024 / 1024).toFixed(1)} MB（上限の目安 ${(est.quota / 1024 / 1024 / 1024).toFixed(1)} GB）`)] : null),
      persisted === false ? h('p', { class: 'small muted' }, 'ブラウザは容量が足りないときや、長く使わなかったときに、この記録を自動で消すことがあります。') : null,
      h('div', { class: 'btn-row' }, exportBtn, persistBtn),
      h('h4', null, '復元'), fileInput, modeSeg,
      h('p', { class: 'small muted' }, '「統合」では、同じ解答（eventId）は二重に取り込まず、より新しい記録を残します。'),
      h('div', { class: 'btn-row' }, importBtn), status, undoBox),
    offlineSection(),
    h('section', { class: 'card' }, h('h3', null, '教材データ'),
      h('dl', { class: 'kv small' }, h('dt', null, 'データの版'), h('dd', null, m.dataVersion), h('dt', null, '仕様'), h('dd', null, m.specVersion), m.hasTest ? [h('dt', null, '注意'), h('dd', null, 'テストデータ（架空）を含みます')] : null),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'button', onclick: async () => { fill(updBox, '確認中…'); const r = await checkForUpdate({ manual: true }); fill(updBox, r.message); } }, '更新を確認'), h('a', { class: 'btn', href: '#/updates' }, '更新情報')), updBox),
    h('section', { class: 'card' }, h('h3', null, '記録のリセット'), h('p', { class: 'small' }, '学習記録をすべて消します（メモも含む）。直前の状態は1回分だけ戻せます。'),
      confirmButton('記録をリセット', 'もう一度押すとリセット', async () => { await store.resetRecords(); toast('記録をリセットしました'); location.hash = '#/'; })),
    h('p', { class: 'small muted' }, '外部への送信・解析は行っていません。表示しているデータは個人の学習用です。'));
  return { title: '設定', node, resume: false };
}

/** オフライン用の一括保存（v0.5） */
function offlineSection() {
  if (!offline.available()) return h('section', { class: 'card', id: 'offline' }, h('h3', null, 'オフラインで使う'),
    h('p', { class: 'small' }, 'この開き方（ファイルを直接開いた場合など）ではオフライン保存を使えません。https のアドレスで開いてください。'));
  const info = h('p', { class: 'small', 'aria-live': 'polite' }, '確認中…');
  const bar = h('div', { class: 'progress', hidden: true }, h('i', { style: 'width:0%' }));
  const btn = h('button', { class: 'btn primary', type: 'button' }, 'すべての教材をこの端末に保存');
  const show = (st) => {
    if (!st) return;
    const all = st.saved >= st.total;
    info.textContent = all ? `保存済み：${st.total}件すべて。電波のない場所でも全部の教材・問題・車種を開けます。` : `保存済み：${st.saved} / ${st.total}件。保存していない画面は、電波のない場所では開けません。`;
    btn.textContent = all ? '最新の版を確認して保存し直す' : 'すべての教材をこの端末に保存';
  };
  offline.status().then(show).catch(() => { info.textContent = '保存状況を確認できませんでした。'; });
  btn.addEventListener('click', async () => {
    btn.disabled = true; bar.hidden = false;
    const r = await offline.saveAll((d, t) => { bar.firstChild.style.width = `${Math.round((d / t) * 100)}%`; info.textContent = `保存中… ${d} / ${t}件`; });
    btn.disabled = false;
    toast(r.failed ? `${r.failed}件を保存できませんでした。通信状態を確認して、もう一度押してください。` : 'すべて保存しました');
    show(await offline.status());
  });
  return h('section', { class: 'card', id: 'offline' }, h('h3', null, 'オフラインで使う'),
    h('p', { class: 'small' }, '工場や移動中など電波のない場所で使う前に、Wi-Fi のある場所で一度保存してください（約8MB）。教材データが更新されたときは、新しい版だけを取り直します。'),
    info, bar, h('div', { class: 'btn-row' }, btn));
}
