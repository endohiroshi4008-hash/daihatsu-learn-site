// 全体検索。索引は種類ごとに分割済み（ビルド時に正規化した文字列で照合）。
import { h, fill, esc } from '../lib/dom.js';
import { norm, terms, highlight } from '../lib/text.js';
import { variants } from '../lib/synonyms.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { TYPE_LABEL, hrefFor } from './common.js';

const GROUPS = [['all', 'すべて'], ['learn', '教材・事例'], ['vehicle', '車種・仕様'], ['pt', 'エンジン・変速機'], ['term', '用語・部品・技術'], ['symptom', '症状・故障・リコール'], ['note', '自分のメモ']];
const GROUP_OF = { lesson: 'learn', case: 'learn', vehicle: 'vehicle', variant: 'vehicle', engine: 'pt', transmission: 'pt', term: 'term', tech: 'term', lamp: 'term', symptom: 'symptom', fault: 'symptom', recall: 'symptom', note: 'note' };
const PAGE = 30;
const WEIGHT = { vehicle: 8, variant: 4, lesson: 6, case: 6, symptom: 6, lamp: 5, term: 5, tech: 5, engine: 5, transmission: 5, recall: 3, fault: 4, note: 2 };

/** entries: [type, id, title, sub, normalizedText, isTest] */
export function searchEntries(entries, q, { group = 'all', limit = Infinity } = {}) {
  const ws = terms(q).map(variants);
  if (!ws.length) return [];
  const out = [];
  for (const e of entries) {
    if (group !== 'all' && GROUP_OF[e[0]] !== group) continue;
    const nt = e._nt ??= norm(e[2]);
    const nx = e[4];
    let score = 0, ok = true;
    for (const alts of ws) {
      let s = 0;
      for (const w of alts) s = Math.max(s, (nt === w ? 100 : nt.startsWith(w) ? 60 : nt.includes(w) ? 40 : 0) + (nx.includes(w) ? 10 : 0));
      if (!s) { ok = false; break; }
      score += s;
    }
    if (ok) out.push({ e, score: score + (WEIGHT[e[0]] || 0) - (e[5] ? 1 : 0) });
  }
  out.sort((a, b) => b.score - a.score);
  return (limit < Infinity ? out.slice(0, limit) : out).map((x) => x.e);
}

export default async function searchView({ query }) {
  let q = query.get('q') || '', group = query.get('g') || 'all', shown = PAGE;
  const input = h('input', { type: 'search', value: q, placeholder: '例：5BA-LA650S　エコアイドル　セルが回らない', 'aria-label': '検索語', enterkeyhint: 'search', autocomplete: 'off' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': '種類で絞り込み' });
  const results = h('div', { 'aria-live': 'polite' }, h('p', { class: 'loading' }, '索引を読み込み中…'));
  const idx = await data.searchIndex();
  const noteEntries = store.notes().map((n) => ['note', n.id, n.target ? `メモ：${n.target.title}` : 'メモ', '', norm(n.body), 0]);
  const entries = [...idx, ...noteEntries];
  const syncUrl = () => { const p = new URLSearchParams(); if (q) p.set('q', q); if (group !== 'all') p.set('g', group); history.replaceState(null, '', `#/search${p.toString() ? '?' + p : ''}`); };
  const draw = () => {
    fill(chips, GROUPS.map(([k, label]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(group === k), onclick: () => { group = k; shown = PAGE; syncUrl(); draw(); } }, label)));
    if (!q.trim()) { fill(results, h('p', { class: 'empty' }, '検索語を入力してください。空白で区切ると、すべての語を含む項目を探します。全角・半角、カタカナ・ひらがなの違いは区別しません。')); return; }
    const t0 = performance.now();
    const hits = searchEntries(entries, q, { group });
    const ms = performance.now() - t0;
    const sameCode = hits.filter((e) => e[0] === 'variant');
    const codes = new Map();
    for (const e of sameCode) { const code = e[3].split('・')[0]; if (!codes.has(code)) codes.set(code, 0); codes.set(code, codes.get(code) + 1); }
    const multi = [...codes].filter(([c, n]) => n > 1 && norm(c) === norm(q.trim()));
    fill(results,
      h('p', { class: 'small muted' }, `${hits.length}件（${ms.toFixed(0)} ms）`),
      multi.map(([c, n]) => h('div', { class: 'callout warning' }, h('b', null, `型式 ${c} には ${n} 件の仕様があります`), h('p', null, '先頭の1件だけで判断せず、グレード・装備で確認してください。'), h('a', { href: `#/typecode/${encodeURIComponent(c)}` }, 'この型式の仕様を一覧で見る ›'))),
      hits.length ? h('ul', { class: 'list' }, hits.slice(0, shown).map((e) => h('li', null, h('a', { href: hrefFor(e[0], e[1]) },
        h('span', { class: 'grow' }, h('span', { class: 'sub' }, TYPE_LABEL[e[0]] || e[0], e[3] ? `・${e[3]}` : '', e[5] ? '・テストデータ' : ''), h('span', { class: 'title', html: highlight(e[2], q, esc) })),
        h('span', { class: 'chev' }, '›'))))) : h('p', { class: 'empty' }, '見つかりませんでした。語を短くするか、別の言い方で試してください。'),
      hits.length > shown ? h('button', { class: 'btn block', type: 'button', onclick: () => { shown += PAGE; draw(); } }, `さらに表示（残り ${hits.length - shown}件）`) : null);
  };
  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { q = input.value; shown = PAGE; syncUrl(); draw(); }, 150); });
  draw();
  const node = h('div', null, h('form', { class: 'search-box', role: 'search', onsubmit: (e) => { e.preventDefault(); input.blur(); } }, input), chips, results);
  return { title: '検索', node, resume: false, after: () => { window.scrollTo(0, 0); if (!q) input.focus(); } };
}
