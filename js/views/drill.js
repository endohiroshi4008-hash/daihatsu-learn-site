// 章末実習（Work の drills）：口頭・記述で答え、回答例と評価観点で自己評価する。択一の正解率とは分けて記録する。
import { h, fill, toast } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { sourceList, listItem } from './common.js';

export async function drillView({ params: [raw] }) {
  const id = decodeURIComponent(raw);
  const [c, sources] = await Promise.all([data.core(), data.sources().catch(() => ({}))]);
  const d = (c.drills || []).find((x) => x.id === id);
  if (!d) throw new data.NotFound('章末実習', id);
  const ch = (c.chapters || []).find((x) => x.id === d.chapterId);
  const draftKey = `drill:${id}`;
  const draft = store.session(draftKey);
  const answer = h('textarea', { class: 'input', rows: 6, 'aria-label': '自分の答え（声に出してから書く）', placeholder: 'まず声に出して答え、要点をここに書きます（この端末にだけ保存）。' });
  answer.value = draft?.text || '';
  answer.addEventListener('input', () => store.saveSession(draftKey, { title: `章末実習：${d.title}`, href: `#/drill/${encodeURIComponent(id)}`, text: answer.value }));
  const result = h('div');
  const reveal = () => {
    const checks = d.criteria.map((t) => h('label', { class: 'check' }, h('input', { type: 'checkbox' }), h('span', null, t)));
    fill(result,
      h('section', { class: 'card' }, h('h3', null, '回答例'), h('p', null, d.example)),
      h('section', { class: 'card' }, h('h3', null, '評価の観点（自分の答えに当てはまるものを選ぶ）'), checks,
        h('button', { class: 'btn primary block', type: 'button', onclick: () => {
          const n = checks.filter((l) => l.querySelector('input').checked).length;
          store.recordDx(`drill:${id}`, { kind: 'drill', met: n, total: checks.length, correct: n === checks.length, text: answer.value.slice(0, 2000) });
          store.clearSession(draftKey);
          toast(`記録しました（観点 ${n}/${checks.length}）`);
          fill(result, h('div', { class: `callout ${n === checks.length ? 'tip' : 'note'}` }, h('b', null, `観点 ${n} / ${checks.length}`),
            h('p', null, n === checks.length ? 'すべての観点を満たしました。次は人に説明してみましょう。' : '足りなかった観点を、関連する教材で確かめてから、もう一度答えてみましょう。')),
          h('button', { class: 'btn block', type: 'button', onclick: () => { answer.value = ''; fill(result, revealBtn); } }, 'もう一度取り組む'));
        } }, '自己評価を記録する')));
  };
  const revealBtn = h('button', { class: 'btn primary block', type: 'button', onclick: reveal }, '答えたので、回答例と観点を見る');
  fill(result, revealBtn);
  const st = store.dxState(`drill:${id}`);
  const node = h('div', null,
    ch ? h('nav', { class: 'crumb small' }, h('a', { href: `#/chapter/${encodeURIComponent(ch.id)}` }, `第${ch.no}章 ${ch.name}`), '・章末実習') : null,
    h('div', { class: 'callout important' }, h('b', null, '課題'), h('p', null, d.task)),
    h('p', { class: 'small muted' }, '声に出して答えてから書き、回答例と比べます。この実習は択一問題の正解率には含めません。', st ? ` これまで ${st.attempts} 回実施。` : ''),
    answer, result,
    d.unitIds?.length ? [h('h3', null, '関連する教材'), h('ul', { class: 'list' }, d.unitIds.map((u) => c.byId.get(u)).filter(Boolean).map((u) => listItem({ href: `#/unit/${u.id}`, title: u.title })))] : null,
    d.sourceIds?.length ? h('details', { class: 'card' }, h('summary', null, `出典（${d.sourceIds.length}件）`), sourceList(d.sourceIds, sources)) : null);
  return { title: `章末実習：${d.title}`, node, resume: false };
}
