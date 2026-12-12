// 記録：学習進捗・苦手分野・改訂の再確認・ブックマーク・メモ・データの更新情報
import { h, fill, toast, fmtDate, relTime, confirmButton } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { listItem, empty, hrefFor, TYPE_LABEL } from './common.js';
import { unitState } from './learn.js';

const isoTime = (s) => (s ? new Date(s).getTime() : 0);

export async function recordsView() {
  const [core, ch] = await Promise.all([data.core(), data.changes().catch(() => ({ revised: [] }))]);
  const units = core.units;
  const states = units.map((u) => ({ u, s: unitState(u) }));
  const cnt = (k) => states.filter((x) => x.s.key === k).length;
  // v0.5：学習コース（章立ての単元）と、車種・リコールの教材を分けて数える
  const courseIds = new Set((core.chapters || []).flatMap((c) => c.unitIds));
  const cs = states.filter((x) => courseIds.has(x.u.id)), os = states.filter((x) => !courseIds.has(x.u.id) && x.u.owner !== 'S');
  const ccnt = (list, k) => list.filter((x) => x.s.key === k).length;
  const line = (list) => `完了 ${ccnt(list, 'done')}・読んだ ${ccnt(list, 'read')}・改訂あり ${ccnt(list, 'revised')}・未読 ${ccnt(list, 'new')}（全${list.length}）`;
  const qs = store.allQStats();
  const answered = qs.reduce((n, s) => n + s.n, 0), correct = qs.reduce((n, s) => n + s.correct, 0);
  const ts = store.topicStats();
  const topicTitle = (id) => core.topics.find((t) => t.id === id)?.title || id;
  const revisedUnits = states.filter((x) => x.s.key === 'revised').map((x) => x.u);
  const recheckQ = ch.revised.filter((x) => x.type === 'question' && store.qstat(x.id) && (store.qstat(x.id).lastRevision ?? x.to) < x.to);
  const days = store.activityDays();
  const last14 = [...Array(14)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (13 - i)); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return [k, days[k] || 0]; });
  const max = Math.max(1, ...last14.map(([, n]) => n));
  const node = h('div', null,
    !store.persistent ? h('div', { class: 'callout warning' }, h('b', null, '記録を保存できません'), h('p', null, 'このブラウザでは IndexedDB が使えないため、画面を閉じると記録が消えます。通常のブラウザ画面で開いてください。')) : null,
    h('div', { class: 'stat-grid' }, stat(store.streakDays(), '連続学習日数'), stat(cnt('done'), '完了した教材'), stat(answered, '解答数'), stat(answered ? `${Math.round((correct / answered) * 100)}%` : '―', '正答率')),
    h('section', { class: 'card' }, h('h3', null, '最近14日の学習'), h('div', { class: 'bars', role: 'img', 'aria-label': `最近14日の学習回数：${last14.map(([k, n]) => `${k.slice(5)} ${n}回`).join('、')}` },
      last14.map(([k, n]) => h('div', { class: 'bar' }, h('i', { style: `height:${(n / max) * 100}%` }), h('span', null, k.slice(8)))))),
    h('h2', null, '教材の進み具合'),
    cs.length ? [h('h3', null, '学習コース'), h('div', { class: 'progress' }, h('i', { style: `width:${(ccnt(cs, 'done') / cs.length) * 100}%` })), h('p', { class: 'small muted' }, line(cs))] : null,
    os.length ? [h('h3', null, '車種・リコールの教材'), h('div', { class: 'progress' }, h('i', { style: `width:${(ccnt(os, 'done') / os.length) * 100}%` })), h('p', { class: 'small muted' }, line(os))] : null,
    !cs.length && !os.length ? h('p', { class: 'small muted' }, `完了 ${cnt('done')}（全${units.length}）`) : null,
    revisedUnits.length || recheckQ.length ? h('section', { class: 'callout warning' }, h('b', null, '改訂の再確認'),
      revisedUnits.length ? h('ul', null, revisedUnits.slice(0, 20).map((u) => h('li', null, h('a', { href: `#/unit/${u.id}` }, u.title), '（読んだ後に改訂）'))) : null,
      recheckQ.length ? h('p', null, h('a', { href: '#/quiz/recheck' }, `改訂された問題 ${recheckQ.length}問を解き直す ›`)) : null) : null,
    h('h2', null, '分野別の正答率'),
    Object.keys(ts).length ? h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, '分野'), h('th', null, '正答率'), h('th', null, '解答数'), h('th', null, '復習中'))),
      h('tbody', null, Object.entries(ts).sort((a, b) => a[1].rate - b[1].rate).map(([t, v]) => h('tr', { class: v.n >= 3 && v.rate < 0.7 ? 'weak' : '' }, h('th', { scope: 'row' }, topicTitle(t), v.n >= 3 && v.rate < 0.7 ? '（苦手）' : ''), h('td', null, `${Math.round(v.rate * 100)}%`), h('td', null, String(v.n)), h('td', null, String(v.wrongNow))))))) : h('p', { class: 'muted' }, 'まだ問題を解いていません。'),
    h('p', { class: 'small muted' }, '正答率は学習の目安です。作業の資格や技能の判定には使いません。'),
    h('h2', null, 'その他'),
    h('ul', { class: 'list' },
      listItem({ href: '#/bookmarks', title: 'ブックマーク', sub: `${store.bookmarks().length}件` }),
      listItem({ href: '#/notes', title: '自分のメモ', sub: `${store.notes().length}件` }),
      listItem({ href: '#/updates', title: '教材データの更新情報', sub: '追加・改訂された教材と問題' }),
      listItem({ href: '#/settings', title: 'バックアップ・復元・設定', sub: '記録のファイル保存と読み込み' })));
  return { title: '記録', node };
}
const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, l));

export async function bookmarksView() {
  const list = store.bookmarks();
  return { title: 'ブックマーク', node: list.length ? h('ul', { class: 'list' }, list.map((b) => listItem({ href: hrefFor(b.type, b.id), title: b.title, sub: `${TYPE_LABEL[b.type] || b.type}・${relTime(isoTime(b.at))}` }))) : empty('ブックマークはまだありません。教材や車種の ☆ を押すと追加できます。') };
}
export async function notesView() {
  const list = store.notes();
  const node = h('div', null, h('a', { class: 'btn block', href: '#/note/new' }, '新しいメモを書く'),
    list.length ? h('ul', { class: 'list' }, list.map((n) => listItem({ href: `#/note/${n.id}`, title: n.body.slice(0, 60) || '（空のメモ）', sub: `${n.target ? `${n.target.title}・` : ''}${relTime(isoTime(n.updatedAt))}` }))) : empty('メモはまだありません。'));
  return { title: '自分のメモ', node };
}
export async function noteEditView({ params: [id] }) {
  const n = id === 'new' ? null : store.note(id);
  if (id !== 'new' && !n) throw new data.NotFound('メモ', id);
  const ta = h('textarea', { 'aria-label': 'メモ本文', style: 'min-height:220px', maxlength: '20000' }, n?.body || '');
  const node = h('div', null,
    n?.target ? h('p', { class: 'small' }, '対象：', h('a', { href: hrefFor(n.target.type, n.target.id) }, n.target.title)) : null,
    h('p', { class: 'small muted' }, '車台番号・お客様の情報・社内資料の内容は書かないでください。メモはこの端末にだけ保存されます。'),
    ta,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => { const nid = store.saveNote({ id: n?.id, body: ta.value, target: n?.target }); toast('保存しました'); if (!n) location.replace(`#/note/${nid}`); } }, '保存'),
      n ? confirmButton('削除', 'もう一度押すと削除', () => { store.deleteNote(n.id); toast('削除しました'); location.hash = '#/notes'; }) : null),
    n ? h('p', { class: 'small muted' }, `作成 ${fmtDate(isoTime(n.createdAt))}・更新 ${fmtDate(isoTime(n.updatedAt))}`) : null);
  return { title: n ? 'メモの編集' : '新しいメモ', node, resume: false };
}
export async function updatesView() {
  const [m, ch] = await Promise.all([data.getManifest(), data.changes().catch(() => null)]);
  store.setMeta('seenDataVersion', m.dataVersion);
  const typeLabel = { lesson: '教材', case: '事例', question: '問題', other: 'データ' };
  const mine = (x) => (x.type === 'question' ? !!store.qstat(x.id) : !!store.progress(x.id));
  const row = (x, kind) => h('li', null, h('div', { class: 'row' }, h('span', { class: 'grow' },
    h('span', { class: 'title' }, x.type === 'question' ? h('a', { href: `#/quiz/unit:${x.unitId || ''}` }, x.title) : x.type === 'lesson' || x.type === 'case' ? h('a', { href: `#/unit/${x.id}` }, x.title) : x.title || x.id),
    h('span', { class: 'sub' }, `${typeLabel[x.type] || ''} ${x.id}${kind === 'rev' ? `・改訂${x.from}→${x.to}` : ''}${mine(x) ? '・学習済み（再確認をおすすめ）' : ''}`))));
  const node = h('div', null,
    h('dl', { class: 'kv' }, h('dt', null, 'データの版'), h('dd', null, m.dataVersion), h('dt', null, '作成日時'), h('dd', null, fmtDate(isoTime(m.builtAt))), h('dt', null, '前の版'), h('dd', null, ch?.prevDataVersion || '―')),
    !ch || (!ch.added.length && !ch.revised.length && !ch.removed.length) ? h('p', { class: 'muted' }, '前の版からの変更はありません（または初回の版です）。') : [
      ch.revised.length ? [h('h3', null, `改訂（${ch.revised.length}）`), h('ul', { class: 'list' }, ch.revised.slice(0, 200).map((x) => row(x, 'rev')))] : null,
      ch.added.length ? [h('h3', null, `追加（${ch.added.length}）`), h('ul', { class: 'list' }, ch.added.slice(0, 200).map((x) => row(x, 'add')))] : null,
      ch.removed.length ? h('p', { class: 'small muted' }, `削除・統合 ${ch.removed.length}件（記録は読み替え先へ引き継ぎます）`) : null,
      ch.truncated ? h('p', { class: 'small muted' }, `変更が多いため一部だけ表示しています（全${ch.truncated}件）`) : null]);
  return { title: '更新情報', node };
}
