// 暗記カード（用語・部品・工具・技術・警告灯）。自己評価で間隔反復する。
import { h, fill } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { mediaFigure, testBadge } from './common.js';

const KINDS = ['すべて', '部品', '工具', '技術', '警告灯', '症状'];
const RATE = [['もう一度', 1, 'ng'], ['難しい', 3, ''], ['できた', 4, ''], ['簡単', 5, 'ok']];

export default async function cardsView({ query }) {
  const [{ list }, med] = await Promise.all([data.concepts(), data.media()]);
  let kind = query.get('kind') || 'すべて';
  const box = h('div');
  const draw = () => {
    const pool = list.filter((c) => kind === 'すべて' || c.kind === kind);
    const due = pool.filter((c) => store.card(c.id) && store.cardDue(c.id));
    const fresh = pool.filter((c) => !store.card(c.id));
    const queue = [...due, ...fresh];
    const chips = h('div', { class: 'chips' }, KINDS.map((k) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; history.replaceState(null, '', `#/cards?kind=${encodeURIComponent(k)}`); draw(); } }, k)));
    if (!queue.length) { fill(box, chips, h('p', { class: 'empty' }, '今はめくるカードがありません。時間をおくと復習のカードが戻ってきます。')); return; }
    const c = queue[0];
    let shown = false;
    const back = h('div', { class: 'card-back', hidden: true },
      h('p', null, c.definition),
      c.aliases?.length ? h('p', { class: 'small muted' }, `別名：${c.aliases.join('、')}`) : null,
      c.lamp ? h('p', { class: 'small' }, `色：${c.lamp.color}　意味：${c.lamp.meaning}　対応：${c.lamp.action}`) : null,
      h('a', { class: 'small', href: `#/concept/${c.id}` }, '詳しく見る ›'));
    const rateRow = h('div', { class: 'btn-row rate', hidden: true }, RATE.map(([l, qv, cls]) => h('button', { class: `btn ${cls}`, type: 'button', onclick: () => { store.rateCard(c.id, qv); draw(); } }, l)));
    const flip = h('button', { class: 'btn primary block', type: 'button', onclick: () => { shown = true; back.hidden = false; rateRow.hidden = false; flip.hidden = true; } }, '答えを見る');
    fill(box, chips,
      h('p', { class: 'small muted' }, `復習 ${due.length}枚・新しいカード ${fresh.length}枚`),
      h('section', { class: 'flashcard card' },
        h('div', { class: 'small muted' }, c.kind, ' ', testBadge(c.isTest)),
        h('div', { class: 'fc-front' }, c.mediaIds?.[0] ? mediaFigure(c.mediaIds[0], med[c.mediaIds[0]], { size: 'mid' }) : null, h('h2', null, c.name)),
        back),
      flip, rateRow);
  };
  draw();
  return { title: '暗記カード', node: box };
}
