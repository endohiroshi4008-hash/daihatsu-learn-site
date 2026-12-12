import { h } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { listItem, testBadge, empty } from './common.js';

/** 教材の状態（未読・読んだ・完了・改訂あり） */
export function unitState(u) {
  const p = store.progress(u.id);
  const r = store.revisionState(u);
  if (r.state === 'revised') return { key: 'revised', label: '改訂あり', cls: 'draft' };
  if (!p) return { key: 'new', label: '未読', cls: 'none' };
  if (p.status === 'done') return { key: 'done', label: '完了', cls: 'done' };
  return { key: 'read', label: '読んだ', cls: 'partial' };
}
export const stateBadge = (u) => { const s = unitState(u); return h('span', { class: `badge ${s.cls}` }, s.label); };
export function unitItem(u) {
  return listItem({ href: `#/unit/${u.id}`, title: h('span', null, u.type === 'case' ? (u.kind === '仮想' ? '【仮想事例】' : '【事例】') : '', u.title),
    sub: [u.lead, u.minutes ? `約${u.minutes}分` : '', u.qCount ? `問題${u.qCount}` : ''].filter(Boolean).join('　'),
    right: h('span', { class: 'badges' }, testBadge(u.isTest), stateBadge(u)) });
}

const chapterProgress = (c, byId) => {
  const list = c.unitIds.map((id) => byId.get(id)).filter(Boolean);
  const done = list.filter((x) => unitState(x).key === 'done').length;
  const read = list.filter((x) => unitState(x).key !== 'new').length;
  const nextU = list.find((x) => unitState(x).key !== 'done');
  return { list, done, read, nextU };
};
function progressBar(done, total, label) {
  return [h('div', { class: 'progress', 'aria-label': `${label} ${done}/${total}` }, h('i', { style: `width:${total ? (done / total) * 100 : 0}%` })),
    h('div', { class: 'small muted' }, `${label} ${done} / ${total}`)];
}

export async function learnView() {
  const c = await data.core();
  const byId = c.byId;
  const node = h('div', null);
  const chapters = c.chapters || [];
  if (chapters.length) {
    node.append(h('p', { class: 'small muted' }, '第1章から順に読むと、入社前に必要な安全・工具・点検の基本から、診断・検定へ進めます。'));
    for (const ch of chapters) {
      const pr = chapterProgress(ch, byId);
      node.append(h('section', { class: 'card chapter-card' },
        h('a', { class: 'chapter-head', href: `#/chapter/${encodeURIComponent(ch.id)}` },
          h('span', { class: 'ch-no' }, `第${ch.no}章`), h('span', { class: 'ch-name' }, ch.name), h('span', { class: 'chev' }, '›')),
        h('p', { class: 'small', style: 'margin:4px 0' }, ch.outcome),
        progressBar(pr.done, pr.list.length, '完了'),
        pr.nextU ? h('a', { class: 'btn block', href: `#/unit/${pr.nextU.id}` }, pr.read ? `続き：${pr.nextU.title}` : `はじめる：${pr.nextU.title}`) : h('p', { class: 'small' }, 'この章はすべて完了しました。')));
    }
  }
  // 課程（旧）：章立てがないときだけ使う
  const cur = [...(c.curriculum || [])].sort((a, b) => (a.isTest - b.isTest) || a.id.localeCompare(b.id));
  for (const u of cur) {
    const pr = chapterProgress(u, byId);
    node.append(h('section', { class: 'card' },
      h('div', { class: 'row-between' }, h('h3', { style: 'margin:0' }, u.name), h('span', { class: 'badges' }, testBadge(u.isTest), h('span', { class: 'badge none' }, `優先度${u.priority}`))),
      h('p', { class: 'small muted', style: 'margin:4px 0' }, `到達課題：${u.outcome}`),
      pr.list.length ? [progressBar(pr.done, pr.list.length, '完了'), h('ul', { class: 'list' }, pr.list.map(unitItem))] : h('p', { class: 'small muted' }, `教材は準備中です（${u.coverage}）`)));
  }
  const inCur = new Set([...chapters, ...cur].flatMap((u) => u.unitIds));
  // 章に入っていない教材（車種・リコールなど）は分野ごとに入口を示す
  // サイト担当の診断演習（教育用の仮想事例）は「練習」から開くので、ここには出さない
  const outside = (u) => !inCur.has(u.id) && u.owner !== 'S';
  const restTopics = c.topics.filter((t) => c.units.some((u) => u.topic === t.id && outside(u)));
  if (restTopics.length) {
    node.append(h('h2', null, '車種・リコールから学ぶ'));
    node.append(h('ul', { class: 'list' }, restTopics.map((t) => {
      const list = c.units.filter((u) => u.topic === t.id && outside(u));
      const done = list.filter((x) => unitState(x).key === 'done').length;
      return listItem({ href: `#/topic/${t.id}`, title: t.title, sub: `${t.desc}・${list.length}件${done ? `（完了 ${done}）` : ''}` });
    })));
  }
  if ((c.drills || []).length) node.append(h('h2', null, '章末実習（口頭・記述）'), h('ul', { class: 'list' }, c.drills.map((d) => listItem({ href: `#/drill/${encodeURIComponent(d.id)}`, title: d.title, sub: chapterName(c, d.chapterId), right: drillBadge(d.id) }))));
  if (!c.units.length) node.append(empty('教材がまだありません。'));
  return { title: '学ぶ', node };
}
const chapterName = (c, id) => { const ch = (c.chapters || []).find((x) => x.id === id); return ch ? `第${ch.no}章 ${ch.name}` : ''; };
const drillBadge = (id) => { const st = store.dxState(`drill:${id}`); return st ? h('span', { class: 'badge partial' }, `実施${st.attempts}回`) : null; };

export async function chapterView({ params: [raw] }) {
  const c = await data.core();
  const id = decodeURIComponent(raw);
  const ch = (c.chapters || []).find((x) => x.id === id);
  if (!ch) throw new data.NotFound('章', id);
  const pr = chapterProgress(ch, c.byId);
  const node = h('div', null,
    h('p', null, h('b', null, ch.outcome)),
    ch.bridge ? h('p', null, ch.bridge) : null,
    ch.scope ? h('p', { class: 'small muted' }, `範囲：${ch.scope}`) : null,
    (ch.inserts || []).map((x) => x.type === 'levels'
      ? h('section', { class: 'card' }, h('h3', null, x.title), h('p', { class: 'small' }, x.text),
        h('ul', { class: 'list' }, (c.levels || []).map((lv) => h('li', null, h('div', { class: 'row' }, h('span', { class: 'grow' }, h('span', { class: 'title' }, `${lv.grade}級　目標 ${lv.targetYear}年目`), h('span', { class: 'sub' }, lv.outline)))))))
      : h('div', { class: 'callout warning' }, h('p', null, x.text))),
    (c.inspection || []).some((r) => ch.unitIds.includes(r.unitId)) ? h('a', { class: 'btn block', href: '#/inspection' }, `法定点検の項目一覧（${c.inspection.length}項目）`) : null,
    progressBar(pr.done, pr.list.length, '完了'),
    h('ul', { class: 'list' }, pr.list.map(unitItem)),
    ch.drillIds?.length ? [h('h3', null, '章末実習'), h('ul', { class: 'list' }, ch.drillIds.map((d) => c.drills.find((x) => x.id === d)).filter(Boolean).map((d) => listItem({ href: `#/drill/${encodeURIComponent(d.id)}`, title: d.title, sub: '口頭・記述で答え、観点で自己評価する', right: drillBadge(d.id) })))] : null,
    pr.list.some((u) => u.qCount) ? h('a', { class: 'btn block', href: `#/quiz/chapter:${encodeURIComponent(ch.id)}` }, 'この章の確認問題をまとめて解く') : null);
  return { title: `第${ch.no}章 ${ch.name}`, node };
}

export async function topicView({ params: [id] }) {
  const c = await data.core();
  const t = c.topics.find((x) => x.id === id);
  if (!t) throw new data.NotFound('分野', id);
  const list = c.units.filter((u) => u.topic === id);
  return { title: t.title, node: h('div', null, h('p', { class: 'muted' }, t.desc), list.length ? h('ul', { class: 'list' }, list.map(unitItem)) : empty('この分野の教材は準備中です。')) };
}
