import { h } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { KIND_LABEL } from '../lib/scoring.js';
import { listItem, testBadge, pagedList } from './common.js';

export default async function practiceView() {
  const [core, ch] = await Promise.all([data.core(), data.changes().catch(() => ({ revised: [] }))]);
  const due = store.dueQuestionIds().length;
  const review = store.reviewIds().length;
  const weak = store.weakTopics();
  const recheck = ch.revised.filter((x) => x.type === 'question' && store.qstat(x.id) && (store.qstat(x.id).lastRevision ?? x.to) < x.to).length;
  const sess = store.session('quiz');
  const topicTitle = (id) => core.topics.find((t) => t.id === id)?.title || id;
  const withQ = core.units.filter((u) => u.qCount);
  // 車種別教材（体系教材のタイトル【車種別】や車種に結び付いた教材）の問題数を車種ごとに集計
  const vehicleQ = Object.values(core.vehicleQuestions || {}).sort((a, b) => b.n - a.n);
  const node = h('div', null,
    sess ? h('a', { class: 'card card-link', href: `#/quiz/${encodeURIComponent(sess.key)}?resume=1` }, h('b', null, '中断した問題演習を再開'), h('div', { class: 'small muted' }, `${sess.title}・${sess.idx + 1}問目から（全${sess.ids.length}問）`)) : null,
    h('h2', null, '復習'),
    h('ul', { class: 'list' },
      listItem({ href: '#/quiz/due', title: `今日の復習（${due}問）`, sub: '忘れかけた頃に再出題する間隔反復' }),
      listItem({ href: '#/quiz/review', title: `間違えた問題（${review}問）`, sub: '2回続けて正解すると外れます' }),
      recheck ? listItem({ href: '#/quiz/recheck', title: `改訂された問題（${recheck}問）`, sub: '教材の改訂で内容が変わった問題を再確認' }) : null,
      listItem({ href: '#/quiz/weak', title: '苦手分野から出題', sub: weak.length ? `苦手：${weak.slice(0, 3).map((w) => `${topicTitle(w.topic)}（${Math.round(w.rate * 100)}%）`).join('、')}` : 'まだ判定できるほど解いていません' }),
      listItem({ href: '#/cards', title: '暗記カード', sub: '用語・部品・工具・警告灯をカードで覚える' })),
    h('h2', null, 'シミュレーター'),
    h('div', { class: 'grid-2' },
      h('a', { class: 'tile', href: '#/dx' }, h('b', null, '故障診断'), h('span', null, '問診・点検・測定を選んで原因を特定')),
      h('a', { class: 'tile', href: '#/circuit' }, h('b', null, '電気回路'), h('span', null, 'テスターで測って故障箇所を探す'))),
    h('h2', null, '形式から選ぶ'),
    h('div', { class: 'chips' }, h('a', { class: 'chip', href: '#/quiz/mix' }, 'ランダム10問'), Object.entries(KIND_LABEL).map(([k, l]) => h('a', { class: 'chip', href: `#/quiz/kind:${encodeURIComponent(k)}` }, l))),
    h('h2', null, '学習コースの章ごとに解く'),
    h('ul', { class: 'list' }, (core.chapters || []).map((c) => {
      const us = c.unitIds.map((id) => core.byId.get(id)).filter((u) => u?.qCount);
      if (!us.length) return null;
      const n = us.reduce((t, u) => t + u.qCount, 0), ans = us.reduce((t, u) => t + store.unitQuestionStats(u.id).answered, 0);
      return listItem({ href: `#/quiz/chapter:${encodeURIComponent(c.id)}`, title: `第${c.no}章 ${c.name}`, sub: `${n}問・解答済み ${Math.min(ans, n)}` });
    })),
    vehicleQ.length ? [h('h2', null, '車種ごとに解く'), h('p', { class: 'small muted', style: 'margin-top:-6px' }, '車種別教材の確認問題（問題が多い車種から）。'),
      h('div', { class: 'chips' }, vehicleQ.slice(0, 12).map((v) => h('a', { class: 'chip', href: `#/quiz/vehicle:${v.id}` }, `${v.name}（${v.n}問）`))),
      h('a', { class: 'btn block', href: '#/vehicles' }, 'ほかの車種は車種のページから')] : null,
    h('details', { class: 'card' }, h('summary', null, `教材ごとの確認問題（${withQ.length}件）`),
      pagedList(withQ, (u) => { const s = store.unitQuestionStats(u.id); return listItem({ href: `#/quiz/unit:${u.id}`, title: u.title, sub: `${u.qCount}問・解答済み ${s.answered}・復習 ${s.review}`, right: testBadge(u.isTest) }); }, { page: 30 })));
  return { title: '練習', node };
}
