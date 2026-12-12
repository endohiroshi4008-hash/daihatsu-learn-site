// エンジン・変速機（仕様から独立した実体）と、搭載車種の逆引き
import { h, fill } from '../lib/dom.js';
import { norm, terms } from '../lib/text.js';
import * as data from '../data/loader.js';
import { listItem, badges, testBadge, sourceList, specValueText, statusBadge, empty, pagedList } from './common.js';

export async function powertrainListView({ query }) {
  const pt = await data.powertrains();
  let tab = query.get('tab') || 'engine';
  const input = h('input', { class: 'input', type: 'search', placeholder: '型式・名称で絞り込み（例：KF）', 'aria-label': '絞り込み' });
  const box = h('div');
  const draw = () => {
    const ws = terms(input.value);
    const list = (tab === 'engine' ? pt.engines : pt.transmissions).filter((e) => ws.every((w) => norm(`${e.code || ''} ${e.name || ''} ${e.category || ''} ${e.induction || ''}`).includes(w)));
    fill(box, h('div', { class: 'seg', role: 'group' }, [['engine', `エンジン（${pt.engines.length}）`], ['tm', `変速機（${pt.transmissions.length}）`]].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(tab === k), onclick: () => { tab = k; draw(); } }, l))),
      list.length ? pagedList(list, (e) => listItem({ href: tab === 'engine' ? `#/engine/${e.id}` : `#/transmission/${e.id}`,
        title: tab === 'engine' ? `${e.code}${e.induction && e.induction !== 'なし' ? `（${e.induction}）` : ''}　${e.name || ''}` : `${e.name}${e.code ? `（${e.code}）` : ''}`,
        sub: `${tab === 'engine' ? e.fuel : e.category}・搭載 ${e.vehicleIds.length}車種 / ${e.variantIds.length}仕様`, right: testBadge(e.isTest) })) : empty('該当するものがありません。'));
  };
  input.addEventListener('input', draw); draw();
  return { title: 'エンジン・変速機', node: h('div', null, input, box) };
}

async function usage(e) {
  const [vi, vs] = await Promise.all([data.variantsIndex(), data.vehicles()]);
  const byV = new Map();
  for (const id of e.variantIds) { const r = vi.byId.get(id); if (!r) continue; if (!byV.has(r.vehicleId)) byV.set(r.vehicleId, []); byV.get(r.vehicleId).push(r); }
  const name = (id) => vs.find((v) => v.id === id)?.name || id;
  return byV.size ? [h('h3', null, `搭載している車種（${byV.size}車種・${e.variantIds.length}仕様）`),
    [...byV].map(([vid, rows]) => h('details', { class: 'card' }, h('summary', null, `${name(vid)}（${rows.length}仕様）`),
      h('ul', { class: 'list compact' }, rows.map((r) => listItem({ href: `#/variant/${r.id}`, title: `${r.grade} ${r.drive}`, sub: `${r.typeCode}・${r.catalogMonth}` })))))]
    : h('p', { class: 'small muted' }, '搭載している仕様は登録されていません（仕様側に engineId / transmissionId が付いたものだけを表示します）。');
}
const specTable = (e) => (e.specValues || []).length ? h('dl', { class: 'kv' }, e.specValues.map((x) => [h('dt', null, x.label), h('dd', null, specValueText(x), x.status !== '確認済み' ? [' ', statusBadge(x.status)] : null)])) : null;

export async function engineView({ params: [id] }) {
  const pt = await data.powertrains();
  const e = pt.engines.find((x) => x.id === data.resolveId(id));
  if (!e) throw new data.NotFound('エンジン', id);
  const node = h('article', null, h('h2', null, `${e.code}${e.induction && e.induction !== 'なし' ? `（${e.induction}）` : ''}`), h('div', { class: 'small muted' }, badges(e), ' ', e.name || ''),
    h('dl', { class: 'kv' }, [['原動機型式', e.code], ['燃料', e.fuel], ['過給', e.induction], ['気筒数', e.cylinders], ['総排気量', e.displacementCc ? `${e.displacementCc} cc` : null], ['ハイブリッド', e.hybrid]]
      .filter(([, v]) => v !== undefined).map(([k, v]) => [h('dt', null, k), h('dd', null, v ?? '不明')])),
    specTable(e), e.note ? h('p', null, e.note) : null, await usage(e),
    h('details', { class: 'card' }, h('summary', null, '出典'), sourceList([...e.sourceIds, ...(e.specValues || []).map((s) => s.sourceId).filter(Boolean)], pt._sources)));
  return { title: `エンジン ${e.code}`, node };
}
export async function transmissionView({ params: [id] }) {
  const pt = await data.powertrains();
  const e = pt.transmissions.find((x) => x.id === data.resolveId(id));
  if (!e) throw new data.NotFound('変速機', id);
  const node = h('article', null, h('h2', null, e.name), h('div', { class: 'small muted' }, badges(e)),
    h('dl', { class: 'kv' }, [['区分', e.category], ['型式', e.code ?? '不明（型式ではなく区分のみ確認）'], ['段数', e.gears ?? (e.category === 'CVT' ? '無段' : '不明')]].map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
    e.conceptId ? h('p', null, h('a', { href: `#/concept/${e.conceptId}` }, '仕組みの解説（技術）を見る ›')) : null,
    specTable(e), await usage(e),
    h('details', { class: 'card' }, h('summary', null, '出典'), sourceList(e.sourceIds, pt._sources)));
  return { title: e.name, node };
}
