// リコール・改善対策・サービスキャンペーン、故障事例の検索と詳細
import { h, fill } from '../lib/dom.js';
import { norm, terms } from '../lib/text.js';
import * as data from '../data/loader.js';
import { listItem, badges, testBadge, sourceList, empty, pagedList } from './common.js';

function appliesText(a) {
  if (!a) return '条件の登録なし（出典で確認）';
  const parts = [];
  if (a.generationIds?.length) parts.push(`世代 ${a.generationIds.join('・')}`);
  if (a.variantIds?.length) parts.push(`仕様 ${a.variantIds.join('・')}`);
  if (a.excludeVariantIds?.length) parts.push(`除外 ${a.excludeVariantIds.join('・')}`);
  if (a.typeCodes?.length) parts.push(`型式 ${a.typeCodes.join('・')}`);
  if (a.drives?.length) parts.push(`駆動 ${a.drives.join('・')}`);
  if (a.grades?.length) parts.push(`グレード ${a.grades.join('・')}`);
  if (a.productionFrom || a.productionTo) parts.push(`製作 ${a.productionFrom || ''}〜${a.productionTo || ''}`);
  if (a.note) parts.push(a.note);
  return parts.join('／') || '条件なし';
}

export async function recallListView({ query }) {
  const { recalls } = await data.recalls();
  const types = ['すべて', 'リコール', '改善対策', 'サービスキャンペーン'];
  let type = query.get('type') || 'すべて';
  const input = h('input', { class: 'input', type: 'search', placeholder: '車名・部位・届出番号で絞り込み', 'aria-label': '絞り込み', value: query.get('q') || '' });
  const box = h('div');
  const draw = () => {
    const ws = terms(input.value);
    const list = recalls.filter((r) => (type === 'すべて' || r.type === type) && ws.every((w) => norm(`${r.notificationNo} ${r.component} ${r.summary} ${r.vehicleNames.join(' ')}`).includes(w)))
      .sort((a, b) => b.notifiedOn.localeCompare(a.notifiedOn));
    fill(box, h('div', { class: 'chips' }, types.map((t) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(t === type), onclick: () => { type = t; draw(); } }, t))),
      h('p', { class: 'small muted' }, `${list.length}件（届出日の新しい順）`),
      list.length ? pagedList(list, (r) => listItem({ href: `#/recall/${r.id}`, title: `${r.component}`, sub: `${r.type}・届出${r.notificationNo}・${r.notifiedOn}・${r.vehicleNames.join('、')}`, right: testBadge(r.isTest) })) : empty('該当するものがありません。'));
  };
  input.addEventListener('input', draw); draw();
  return { title: 'リコール等', node: h('div', null, h('p', { class: 'small muted' }, '個々の車両が対象かどうかは、車台番号で正規の照会先を確認してください（このサイトには車台番号を保存しません）。'), input, box) };
}

export async function recallView({ params: [id] }) {
  const { recalls, _sources } = await data.recalls();
  const r = recalls.find((x) => x.id === data.resolveId(id));
  if (!r) throw new data.NotFound('リコール等', id);
  const { byId } = await data.concepts();
  const node = h('article', null, h('div', { class: 'small muted' }, r.type), h('h2', { style: 'margin:.2em 0' }, r.component), h('div', null, badges(r)),
    h('dl', { class: 'kv' },
      h('dt', null, '届出番号'), h('dd', null, r.notificationNo), h('dt', null, '届出日'), h('dd', null, r.notifiedOn),
      h('dt', null, '車種'), h('dd', null, r.vehicleIds.map((v, i) => [i ? '、' : '', h('a', { href: `#/vehicle/${v}` }, r.vehicleNames[i])])),
      h('dt', null, '対象の条件'), h('dd', null, appliesText(r.appliesTo)),
      r.units != null ? [h('dt', null, '対象台数'), h('dd', null, `${r.units.toLocaleString()} 台`)] : null),
    h('h3', null, '内容'), h('p', null, r.summary),
    r.defect ? [h('h3', null, '不具合の内容'), h('p', null, r.defect)] : null,
    r.remedy ? [h('h3', null, '改善の内容'), h('p', null, r.remedy)] : null,
    r.scopeNote ? h('div', { class: 'callout important' }, h('b', null, '対象の確認'), h('p', null, r.scopeNote)) : null,
    r.lessonId ? h('a', { class: 'btn block', href: `#/unit/${r.lessonId}` }, 'このリコールの教材を読む（確認問題つき）') : null,
    (r.symptomIds || []).length ? h('p', null, '関連する症状：', r.symptomIds.map((y, i) => [i ? '、' : '', h('a', { href: `#/concept/${y}` }, byId.get(y)?.name || y)])) : null,
    h('h3', null, '出典'), sourceList(r.sourceIds, _sources));
  return { title: `${r.type} ${r.notificationNo}`, node };
}

export async function faultListView({ query }) {
  const { faults } = await data.faults();
  const input = h('input', { class: 'input', type: 'search', placeholder: '症状・部位・原因で絞り込み', 'aria-label': '絞り込み', value: query.get('q') || '' });
  const box = h('div');
  const draw = () => {
    const ws = terms(input.value);
    const list = faults.filter((f) => ws.every((w) => norm(`${f.title} ${f.summary} ${f.symptomNames.join(' ')} ${f.cause || ''}`).includes(w)));
    fill(box, h('p', { class: 'small muted' }, `${list.length}件`), list.length ? pagedList(list, (f) => listItem({ href: `#/fault/${f.id}`, title: f.title, sub: `${f.sourceType}・${f.symptomNames.join('、')}`, right: testBadge(f.isTest) })) : empty('該当するものがありません。'));
  };
  input.addEventListener('input', draw); draw();
  return { title: '故障事例', node: h('div', null, h('p', { class: 'small muted' }, '公式資料などで確認できる事例です。「教育用仮想」は練習用の架空の事例です。'), h('a', { class: 'btn block', href: '#/symptoms' }, '症状から探す'), input, box) };
}

export async function faultView({ params: [id] }) {
  const [{ faults, _sources }, { byId }, core] = await Promise.all([data.faults(), data.concepts(), data.core()]);
  const f = faults.find((x) => x.id === data.resolveId(id));
  if (!f) throw new data.NotFound('故障事例', id);
  const unitLinks = [...(f.caseIds || []), ...(f.lessonIds || [])].map((u) => core.byId.get(u)).filter(Boolean);
  const node = h('article', null, h('div', { class: 'small muted' }, `故障事例・${f.sourceType}`), h('h2', { style: 'margin:.2em 0' }, f.title), h('div', null, badges(f)),
    f.sourceType === '教育用仮想' ? h('div', { class: 'callout note' }, h('b', null, '教育用の仮想事例'), h('p', null, '練習のための架空の事例です。実在の車両の記録ではありません。')) : null,
    h('p', null, '症状：', f.symptomIds.map((y, i) => [i ? '、' : '', h('a', { href: `#/concept/${y}` }, byId.get(y)?.name || y)])),
    h('p', null, f.summary),
    f.appliesTo ? h('p', { class: 'small' }, `対象の条件：${appliesText(f.appliesTo)}`) : null,
    f.checks?.length ? [h('h3', null, '確認すること'), h('ol', null, f.checks.map((c) => h('li', null, c)))] : null,
    f.cause ? [h('h3', null, '原因'), h('p', null, f.cause)] : null,
    f.remedy ? [h('h3', null, '処置'), h('p', null, f.remedy)] : null,
    unitLinks.length ? [h('h3', null, '練習・教材'), h('ul', { class: 'list' }, unitLinks.map((u) => listItem({ href: u.hasDx || u.hasBranches ? `#/dx/${u.id}` : `#/unit/${u.id}`, title: u.title, sub: u.hasDx ? '故障診断シミュレーター' : '教材' })))] : null,
    (f.recallIds || []).length ? h('p', null, '関連するリコール：', f.recallIds.map((r, i) => [i ? '、' : '', h('a', { href: `#/recall/${r}` }, r)])) : null,
    h('h3', null, '出典'), sourceList(f.sourceIds, _sources));
  return { title: f.title, node };
}
