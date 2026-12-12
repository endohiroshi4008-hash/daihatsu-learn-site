// 調べる：入口、用語・部品・工具・技術・症状・警告灯、図鑑、出典一覧
import { h, fill } from '../lib/dom.js';
import { norm, terms } from '../lib/text.js';
import * as data from '../data/loader.js';
import { listItem, badges, testBadge, sourceList, mediaFigure, bookmarkButton, notePanel, empty, pagedList, sourceItem } from './common.js';

export async function lookupView() {
  const m = await data.getManifest();
  const c = m.counts || {};
  const input = h('input', { type: 'search', placeholder: '車名・型式・部品・症状・警告灯…', 'aria-label': '検索語', enterkeyhint: 'search' });
  const tcode = h('input', { class: 'input', type: 'search', placeholder: '型式（例：5BA-LA650S）', 'aria-label': '型式', autocapitalize: 'characters' });
  const tile = (href, t, s) => h('a', { class: 'tile', href }, h('b', null, t), h('span', null, s));
  const node = h('div', null,
    h('form', { class: 'search-box', role: 'search', onsubmit: (e) => { e.preventDefault(); location.hash = `#/search?q=${encodeURIComponent(input.value)}`; } }, input),
    h('div', { class: 'grid-2' },
      tile('#/vehicles', '歴代車種', `${c.vehicles || 0}車種・${c.variants || 0}仕様`),
      tile('#/powertrains', 'エンジン・変速機', '型式から搭載車種を逆引き'),
      tile('#/zukan/tech', '搭載技術', '技術から採用車種を探す'),
      tile('#/recalls', 'リコール等', `${c.recalls || 0}件`),
      tile('#/symptoms', '症状から探す', '事例・故障事例へ'),
      tile('#/faults', '故障事例', `${c.faults || 0}件`),
      tile('#/zukan/lamps', '警告灯図鑑', '色と意味・対応'),
      tile('#/zukan/parts', '部品・工具図鑑', '画像で名前を確認'),
      tile('#/glossary', '用語集', `${c.concepts || 0}語`),
      tile('#/sources', '出典一覧', `${c.sources || 0}件の資料`)),
    h('form', { class: 'card', onsubmit: (e) => { e.preventDefault(); if (tcode.value.trim()) location.hash = `#/typecode/${encodeURIComponent(tcode.value.trim())}`; } },
      h('label', { class: 'field' }, h('span', null, '型式から仕様を探す'), tcode), h('button', { class: 'btn', type: 'submit' }, '探す')));
  return { title: '調べる', node };
}

const KIND_GROUP = { lamps: ['警告灯'], parts: ['部品', '工具'], tech: ['技術'] };
export async function zukanView({ params: [g] }) {
  const [{ list }, med] = await Promise.all([data.concepts(), data.media()]);
  const items = list.filter((c) => KIND_GROUP[g].includes(c.kind));
  const title = { lamps: '警告灯図鑑', parts: '部品・工具図鑑', tech: '搭載技術' }[g];
  const input = h('input', { class: 'input', type: 'search', placeholder: '名前・別名で絞り込み', 'aria-label': '絞り込み' });
  const box = h('div');
  const draw = () => {
    const ws = terms(input.value);
    const hit = items.filter((c) => ws.every((w) => norm([c.name, ...c.aliases, c.definition].join(' ')).includes(w)));
    if (!hit.length) { fill(box, empty('該当するものがありません。')); return; }
    if (g === 'tech') { fill(box, pagedList(hit, (c) => listItem({ href: `#/concept/${c.id}`, title: c.name, sub: `${c.definition.slice(0, 60)}　採用 ${c.variantCount}仕様`, right: testBadge(c.isTest) }))); return; }
    fill(box, h('div', { class: 'zukan' }, hit.map((c) => {
      const m = med[c.mediaIds?.[0]];
      return h('a', { class: 'zk-item', href: `#/concept/${c.id}` },
        m?.file ? h('img', { src: new URL(`../../data/${m.file}`, import.meta.url).href, alt: m.alt, loading: 'lazy' }) : h('span', { class: 'zk-noimg' }, '画像なし'),
        h('b', null, c.name), c.lamp ? h('span', { class: `lamp-color c-${c.lamp.color}` }, c.lamp.color) : h('span', { class: 'small muted' }, c.kind), testBadge(c.isTest));
    })));
  };
  input.addEventListener('input', draw); draw();
  return { title, node: h('div', null, g === 'lamps' ? h('p', { class: 'small muted' }, '表示の形や色は車種・年式で異なります。実車では取扱説明書で確認してください。') : null, input, box) };
}

export async function glossaryView() {
  const { list } = await data.concepts();
  const input = h('input', { class: 'input', type: 'search', placeholder: '用語で絞り込み', 'aria-label': '絞り込み' });
  const box = h('div');
  const draw = () => { const ws = terms(input.value); const hit = list.filter((c) => ws.every((w) => norm([c.name, c.reading, ...c.aliases].join(' ')).includes(w))).sort((a, b) => (a.reading || a.name).localeCompare(b.reading || b.name, 'ja'));
    fill(box, hit.length ? pagedList(hit, (c) => listItem({ href: `#/concept/${c.id}`, title: c.name, sub: `${c.kind}・${c.definition.slice(0, 50)}`, right: testBadge(c.isTest) })) : empty('該当する用語がありません。')); };
  input.addEventListener('input', draw); draw();
  return { title: '用語集', node: h('div', null, input, box) };
}

export async function symptomsView() {
  const { list } = await data.concepts();
  const ys = list.filter((c) => c.kind === '症状');
  return { title: '症状から探す', node: h('div', null, h('p', { class: 'muted' }, '症状から、練習用の事例・故障事例・リコールをたどれます。'),
    ys.length ? h('ul', { class: 'list' }, ys.map((y) => listItem({ href: `#/concept/${y.id}`, title: y.name, sub: `事例${y.cases.length}・故障事例${y.faults.length}・リコール${y.recalls.length}　別名：${y.aliases.join('、')}`, right: testBadge(y.isTest) }))) : empty('症状はまだ登録されていません。')) };
}

export async function conceptView({ params: [rawId] }) {
  const id = data.resolveId(rawId);
  const [{ byId }, med, core, src, vi, vs] = await Promise.all([data.concepts(), data.media(), data.core(), data.sources(), data.variantsIndex(), data.vehicles()]);
  const c = byId.get(id);
  if (!c) throw new data.NotFound('用語', rawId);
  const unitLinks = (ids, sub) => ids.map((u) => core.byId.get(u)).filter(Boolean).map((u) => listItem({ href: `#/unit/${u.id}`, title: u.title, sub }));
  const [{ faults }, { recalls }] = c.faults.length || c.recalls.length ? await Promise.all([data.faults(), data.recalls()]) : [{ faults: [] }, { recalls: [] }];
  const vname = (vid) => vs.find((v) => v.id === vid)?.name || vid;
  const adopting = (c.variantIds || []).map((t) => vi.byId.get(t)).filter(Boolean);
  const node = h('article', null,
    h('div', { class: 'row-top' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, c.kind), h('h2', { style: 'margin:.2em 0' }, c.name), badges(c)), bookmarkButton('concept', id, c.name)),
    (c.mediaIds || []).map((m) => mediaFigure(m, med[m], { size: 'mid' })),
    h('p', null, c.definition),
    c.aliases.length ? h('p', { class: 'small muted' }, `別名・言い換え：${c.aliases.join('、')}`) : null,
    c.lamp ? h('div', { class: 'callout important' }, h('b', null, `${c.lamp.color}色の表示`), h('p', null, `意味：${c.lamp.meaning}`), h('p', null, `対応：${c.lamp.action}`)) : null,
    c.kind === '症状' ? h('div', { class: 'callout note' }, h('b', null, 'この症状から調べる'), h('p', { class: 'small' }, '症状だけで原因は決まりません。事例で点検の順番を練習しましょう。')) : null,
    c.cases.length ? [h('h3', null, `練習用の事例（${c.cases.length}）`), h('ul', { class: 'list' }, c.cases.map((u) => core.byId.get(u)).filter(Boolean).map((u) => listItem({ href: u.hasDx || u.hasBranches ? `#/dx/${u.id}` : `#/unit/${u.id}`, title: `${u.kind === '仮想' ? '【仮想】' : ''}${u.title}`, sub: '故障診断の練習' })))] : null,
    c.faults.length ? [h('h3', null, `故障事例（${c.faults.length}）`), h('ul', { class: 'list' }, c.faults.map((f) => faults.find((x) => x.id === f)).filter(Boolean).map((f) => listItem({ href: `#/fault/${f.id}`, title: f.title, sub: f.sourceType })))] : null,
    c.recalls.length ? [h('h3', null, `リコール等（${c.recalls.length}）`), h('ul', { class: 'list' }, c.recalls.map((r) => recalls.find((x) => x.id === r)).filter(Boolean).map((r) => listItem({ href: `#/recall/${r.id}`, title: r.component, sub: `${r.type}・${r.notifiedOn}` })))] : null,
    c.lessons.length ? [h('h3', null, '関連する教材'), h('ul', { class: 'list' }, unitLinks(c.lessons))] : null,
    adopting.length ? [h('h3', null, `採用している仕様（${c.variantCount}）`), h('p', { class: 'small muted' }, '装着またはオプションの根拠がある仕様だけを表示します。'),
      pagedList(adopting, (r) => listItem({ href: `#/variant/${r.id}`, title: `${vname(r.vehicleId)} ${r.grade}`, sub: `${r.typeCode}・${r.drive}・${r.catalogMonth}` }), { page: 20 })] : null,
    notePanel('concept', id, c.name),
    h('details', { class: 'card' }, h('summary', null, '出典'), sourceList(c.sourceIds, src)));
  return { title: c.name, node };
}

export async function sourcesView() {
  const src = await data.sources();
  const all = Object.entries(src);
  const input = h('input', { class: 'input', type: 'search', placeholder: '資料名・発行者で絞り込み', 'aria-label': '絞り込み' });
  const box = h('div');
  const draw = () => { const ws = terms(input.value); const hit = all.filter(([id, s]) => ws.every((w) => norm(`${id} ${s.title} ${s.publisher} ${s.locator}`).includes(w)));
    fill(box, h('p', { class: 'small muted' }, `${hit.length}件。同じURLでも版や該当箇所が違う資料は別に管理しています。`), hit.length ? pagedList(hit, ([id, s]) => sourceItem(id, s), { cls: 'src-list' }) : empty('該当する出典がありません。')); };
  input.addEventListener('input', draw); draw();
  return { title: '出典一覧', node: h('div', null, input, box) };
}
