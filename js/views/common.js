// 画面間で共通の部品。
import { h, fill, esc, toast } from '../lib/dom.js';
import { statusClass, REVIEW_LABEL, EQ_STATE, safeUrl, canShowValue } from '../data/model.js';
import * as store from '../store/records.js';

export function statusBadge(status) {
  return h('span', { class: `badge ${statusClass(status)}`, title: '調査状況（情報の確認状況）' }, status || '不明');
}
export function reviewBadge(state) {
  if (!state) return null;
  return h('span', { class: `badge review ${state === '査読済み' ? 'verified' : state === '指摘あり' ? 'draft' : 'none'}`, title: '外部査読の状況' }, REVIEW_LABEL[state] || state);
}
export function testBadge(isTest) {
  return isTest ? h('span', { class: 'badge test', title: '動作確認用の架空データ' }, 'テストデータ') : null;
}
export function badges(x) {
  return h('span', { class: 'badges' }, testBadge(x.isTest), statusBadge(x.status), reviewBadge(x.review?.state || x.review));
}

/** 文中の簡易記法。必ずエスケープしてから置換する。**強調**  {{term:ID|表示名}} など */
export function inline(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\{\{(term|lesson|vehicle):([\w-]+)\|(.+?)\}\}/g, (_, t, id, label) => `<a class="${t === 'term' ? 'term-link' : ''}" href="#/${t === 'term' ? 'concept' : t === 'lesson' ? 'unit' : t}/${id}">${label}</a>`);
}
export const P = (text, tag = 'p') => h(tag, { html: inline(text) });
const paras = (text) => String(text || '').split(/\n+/).filter(Boolean).map((t) => P(t));

/** 出典の一覧（URLは https のときだけリンクにする） */
export function sourceItem(id, s) {
  if (!s) return h('li', null, `${id}（出典情報なし）`);
  const url = safeUrl(s.url);
  return h('li', { class: 'src' },
    h('div', null, h('b', null, s.title), s.edition ? `（${s.edition}）` : ''),
    h('div', { class: 'small muted' }, [s.publisher, s.locator && `該当箇所：${s.locator}`, s.checkedOn && `確認日：${s.checkedOn}`].filter(Boolean).join('　')),
    url ? h('a', { class: 'small src-link', href: url, target: '_blank', rel: 'noopener noreferrer' }, '出典を開く ↗') : null,
    s.scope ? h('div', { class: 'small muted' }, `範囲：${s.scope}`) : null,
    h('div', { class: 'small muted' }, `出典ID ${id}${s.rights ? `・${s.rights}` : ''}`));
}
export function sourceList(ids, map) {
  const u = [...new Set(ids || [])];
  if (!u.length) return h('p', { class: 'small muted' }, '出典：未登録');
  return h('ul', { class: 'src-list' }, u.map((id) => sourceItem(id, map?.[id])));
}
/** 段落末の小さな「出典」ボタン（押すと開く） */
export function sourceToggle(ids, map, label = '出典') {
  const u = [...new Set(ids || [])];
  if (!u.length) return null;
  return h('details', { class: 'src-toggle' }, h('summary', null, `${label}（${u.length}）`), sourceList(u, map));
}

/** 画像・図。タップで拡大（ピンチで更に拡大可能） */
export function mediaFigure(id, m, { size = '' } = {}) {
  if (!m) return null;
  if (!m.file) {
    const u = safeUrl(m.linkUrl);
    return h('figure', { class: 'media-ref' }, h('p', { class: 'small' }, '画像は掲載していません（参照のみの資料）。', u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, '出典で見る ↗') : null), h('figcaption', null, m.caption));
  }
  const src = new URL(`../../data/${m.file}`, import.meta.url).href;
  const img = h('img', { src, alt: m.alt || '', loading: 'lazy', decoding: 'async' });
  return h('figure', { class: `media ${size}` },
    h('button', { class: 'fig-box zoomable', type: 'button', 'aria-label': `拡大：${m.alt || m.caption || ''}`, onclick: () => openLightbox(src, m) }, img),
    h('figcaption', null, m.caption || '', m.isTest ? '（テスト用）' : '', m.author ? h('span', { class: 'muted' }, `　作成：${m.author}`) : null));
}
export function openLightbox(src, m) {
  const dlg = h('dialog', { class: 'lightbox', 'aria-label': '画像の拡大表示' },
    h('div', { class: 'lb-bar' }, h('span', { class: 'grow small' }, m.caption || ''), h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, '閉じる')),
    h('div', { class: 'lb-body' }, h('img', { src, alt: m.alt || '' })));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
}

const STYLE_CALLOUT = { 重要: 'important', 注意: 'warning', 補足: 'note' };
/** 教材・事例の本文。段落ごとにアンカー（#b-段落ID）を付け、出典は段落末に折りたたむ */
/** Work の閲覧版にあった図・表・注意書き（work-inserts）を1つ描く */
export function renderInsert(x) {
  if (x.type === 'alert') return h('div', { class: 'callout warning insert' }, h('p', null, x.text));
  if (x.type === 'pause') return h('div', { class: 'callout note insert pause' }, h('b', null, '考えてみよう'), h('p', null, x.text));
  if (x.type === 'table') return h('figure', { class: 'insert table-wrap' }, x.title ? h('figcaption', { class: 'tbl-title' }, x.title) : null,
    h('table', { class: 'grid' }, h('thead', null, h('tr', null, x.head.map((c) => h('th', { scope: 'col' }, c)))),
      h('tbody', null, x.rows.map((r) => h('tr', null, r.map((c, i) => (i ? h('td', null, c) : h('th', { scope: 'row' }, c))))))));
  if (x.type === 'flow') return h('figure', { class: 'insert flow' }, x.items.map((it) => h('div', { class: 'flow-item' }, h('b', null, it.title), h('p', null, it.text))), x.caption ? h('figcaption', null, x.caption) : null);
  if (x.type === 'figure') return mediaFigure(x.file, { file: x.file, alt: x.alt, caption: x.caption });
  return null;
}
/** Work の机上回路：図・前提・（必要なら）電位の早見表・シミュレーターへの入口 */
export function circuitPanel(c, { table = true, open = true, sources = {} } = {}) {
  if (!c) return null;
  const tbl = h('div', { class: 'table-wrap' }, h('table', { class: 'grid circuit-table' },
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, '状態'), c.nodes.map((n) => h('th', { scope: 'col' }, n)), h('th', { scope: 'col' }, '電流'))),
    h('tbody', null, c.rows.map((r) => h('tr', null, h('th', { scope: 'row' }, r.label), r.potentialV.map((v) => h('td', null, String(v))), h('td', null, `${r.currentA} A`))))));
  const body = [
    c.svg ? mediaFigure(c.svg, { file: c.svg, alt: '机上回路の図', caption: c.caption }) : null,
    h('p', { class: 'small' }, c.note),
    table ? [h('p', { class: 'small' }, c.after), tbl, h('p', { class: 'small muted' }, c.tip)] : h('p', { class: 'small muted' }, '電位の早見表は、解答した後に表示します。'),
    c.simId ? h('a', { class: 'btn block', href: `#/circuit/${c.simId}` }, '同じ回路をシミュレーターで測ってみる') : null,
    c.sourceIds?.length ? h('details', null, h('summary', { class: 'small' }, `回路の出典（${c.sourceIds.length}件）`), sourceList(c.sourceIds, sources)) : null,
  ];
  return h('details', { class: 'card circuit-panel', open }, h('summary', null, h('b', null, '一つの回路を8通りで読む（机上回路）')), body);
}

function inspTags(r) {
  return h('div', { class: 'insp-tags', 'aria-label': '法定点検の区分' },
    h('a', { href: '#/inspection', class: r.periodMonths === 24 ? 'add' : '' }, `点検項目 ${r.code}　${r.periodMonths === 12 ? '12・24か月共通' : '24か月で追加'}`),
    (r.notes || []).map((n) => h('span', null, n)));
}
export function renderUnitBody(u, { changedBlocks = [], afterBlock } = {}) {
  const blocks = u.blocks || u.steps || [];
  const wrap = h('div', { class: 'lesson-body' });
  const ins = u._inserts || [];
  const insertAt = (key) => ins.filter((x) => x.after === key).map(renderInsert);
  wrap.append(...insertAt('start'));
  for (const b of blocks) {
    const changed = changedBlocks.includes(b.id);
    const cls = STYLE_CALLOUT[b.style];
    const insp = u._inspection?.[b.id];
    const body = [
      insp ? inspTags(insp) : null,
      b.stage ? h('span', { class: 'stage' }, b.stage) : null,
      h('h3', { class: 'blk-h' }, b.heading, changed ? h('span', { class: 'badge draft', style: 'margin-left:6px' }, '改訂') : null),
      ...paras(b.text),
      b.items?.length ? h(b.style === '手順' ? 'ol' : 'ul', { class: b.style === '手順' ? 'steps' : '' }, b.items.map((t) => P(t, 'li'))) : null,
      ...(b.mediaIds || []).map((m) => mediaFigure(m, u._media?.[m])),
      h('div', { class: 'blk-foot' }, sourceToggle(b.sourceIds, u._sources), b.status !== '確認済み' ? statusBadge(b.status) : null),
    ];
    wrap.append(h('section', { id: `b-${b.id}`, class: `blk${cls ? ` callout ${cls}` : ''}${changed ? ' changed' : ''}`, 'data-block': b.id }, body));
    if (afterBlock && afterBlock.id === b.id) wrap.append(afterBlock.node);
    wrap.append(...insertAt(b.id));
  }
  wrap.append(...insertAt(null), ...ins.filter((x) => x.after === undefined).map(renderInsert));
  return wrap;
}

export function eqBadge(state, extra) {
  const s = EQ_STATE[state] || EQ_STATE['未確認'];
  return h('span', { class: `eq ${s.cls}`, title: extra || '' }, s.label);
}
/** 1仕様を縦に表示するカード（スマートフォンでも読める） */
export function variantCard(v, { concepts = {}, sources = {}, open = false, compareToggle } = {}) {
  const eq = Object.entries(v.equipment || {});
  const sv = (v.specValues || []);
  const rows = [
    ['型式', v.typeCode], ['グレード', v.grade], ['駆動', v.drive], ['カタログ月', v.catalogMonth + (v.catalogEdition ? `（${v.catalogEdition}）` : '')],
    ['エンジン', v.engineLabel || v.engine, v.engineId ? `#/engine/${v.engineId}` : null], ['過給', v.induction],
    ['変速機', v.transmissionLabel || v.transmission, v.transmissionId ? `#/transmission/${v.transmissionId}` : null],
    v.productionRange ? ['製作期間', `${v.productionRange.from}〜${v.productionRange.to || ''}`] : ['製作期間', '不明（未登録）'],
  ];
  return h('article', { class: 'vcard', id: `v-${v.id}` },
    h('header', null,
      h('div', { class: 'grow' }, h('a', { href: `#/variant/${v.id}`, class: 'vc-title' }, `${v.vehicleName || ''} ${v.generationLabel || ''} ${v.grade}`),
        h('div', { class: 'small muted' }, `仕様 ${v.id}`, ' ', badges(v))),
      compareToggle || null),
    h('dl', { class: 'kv' }, rows.map(([k, val, href]) => [h('dt', null, k), h('dd', null, href ? h('a', { href }, val) : (val ?? '不明'))])),
    eq.length || open ? h('div', null, h('div', { class: 'small muted', style: 'margin-top:6px' }, '装備（関係データがないものは「未確認」）'),
      h('ul', { class: 'eq-list' }, eq.map(([cid, e]) => h('li', null, eqBadge(e.state), ' ', h('a', { href: `#/concept/${cid}` }, concepts[cid]?.name || cid),
        e.condition ? h('span', { class: 'small muted' }, `　条件：${e.condition}`) : null)))) : null,
    sv.length ? h('details', { class: 'spec-values' }, h('summary', null, `諸元（${sv.length}項目）`),
      h('dl', { class: 'kv' }, sv.map((x) => [h('dt', null, x.label), h('dd', null, specValueText(x), x.status !== '確認済み' ? [' ', statusBadge(x.status)] : null)]))) : null,
    sourceToggle([...(v.sourceIds || []), ...eq.flatMap(([, e]) => e.sourceIds || [])], sources, '根拠'));
}
export function specValueText(x) {
  if (x.value == null) return '不明';
  if (typeof x.value === 'number' && !canShowValue(x.status)) return '（確認中のため数値は表示しません）';
  return `${x.value}${x.unit ? ` ${x.unit}` : ''}`;
}

export function bookmarkButton(type, id, title) {
  const b = h('button', { class: 'icon-btn bm-btn', type: 'button' });
  const sync = (on) => { b.textContent = on ? '★' : '☆'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'ブックマークを解除' : 'ブックマークに追加'); };
  sync(store.isBookmarked(type, id));
  b.addEventListener('click', () => { const on = store.toggleBookmark(type, id, title); sync(on); toast(on ? 'ブックマークに追加しました' : 'ブックマークを解除しました'); });
  return b;
}

/** 個人メモ欄（教材データとは別に、この端末にだけ保存） */
export function notePanel(type, id, title) {
  const box = h('section', { class: 'card', 'aria-label': '個人メモ' });
  const draw = () => {
    const list = store.notesFor(type, id);
    const ta = h('textarea', { placeholder: '自分用のメモ（この端末にだけ保存されます）', 'aria-label': 'メモ', style: 'min-height:90px', maxlength: '20000' });
    fill(box,
      h('h3', null, '自分のメモ'),
      h('p', { class: 'small muted' }, '車台番号・お客様の情報・社内資料の内容は書かないでください。'),
      list.length ? h('ul', { class: 'list' }, list.map((n) => h('li', null, h('a', { href: `#/note/${n.id}` },
        h('span', { class: 'grow' }, h('span', { class: 'title', style: 'font-weight:400;white-space:pre-wrap' }, n.body.slice(0, 120))), h('span', { class: 'chev' }, '›'))))) : null,
      ta,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'button', onclick: () => {
        const body = ta.value.trim(); if (!body) return;
        store.saveNote({ body, target: { type, id, title } }); toast('メモを保存しました'); draw();
      } }, 'メモを保存')));
  };
  draw();
  return box;
}

export function listItem({ href, title, sub, right, cls }) {
  return h('li', { class: cls || null }, h('a', { href },
    h('span', { class: 'grow' }, h('span', { class: 'title' }, title), sub ? h('span', { class: 'sub' }, sub) : null),
    right || null, h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
}
export const TYPE_LABEL = { unit: '教材', lesson: '教材', case: '事例', vehicle: '車種', variant: '仕様', engine: 'エンジン', transmission: '変速機', term: '用語・部品', tech: '技術',
  symptom: '症状', lamp: '警告灯', recall: 'リコール等', fault: '故障事例', note: 'メモ', question: '問題' };
export function hrefFor(type, id) {
  return { unit: `#/unit/${id}`, lesson: `#/unit/${id}`, case: `#/unit/${id}`, vehicle: `#/vehicle/${id}`, variant: `#/variant/${id}`, engine: `#/engine/${id}`, transmission: `#/transmission/${id}`,
    term: `#/concept/${id}`, tech: `#/concept/${id}`, symptom: `#/concept/${id}`, lamp: `#/concept/${id}`, recall: `#/recall/${id}`, fault: `#/fault/${id}`, note: `#/note/${id}`,
    diagnosis: `#/dx/${id}` }[type] || '#/';
}
export const empty = (text) => h('p', { class: 'empty' }, text);
export function sectionHead(title, link) {
  return h('div', { class: 'section-head' }, h('h2', null, title), link ? h('a', { href: link.href }, link.label) : null);
}
/** 長い一覧を少しずつ表示する */
export function pagedList(items, render, { page = 40, cls = 'list' } = {}) {
  const ul = h('ul', { class: cls });
  const more = h('button', { class: 'btn block', type: 'button' }, 'さらに表示');
  let shown = 0;
  const step = () => { const next = items.slice(shown, shown + page); ul.append(...next.map(render)); shown += next.length; more.hidden = shown >= items.length; more.textContent = `さらに表示（残り ${items.length - shown}件）`; };
  more.addEventListener('click', step);
  step();
  return h('div', null, ul, more);
}
