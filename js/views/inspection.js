// 法定点検の項目一覧（Work の work-map.inspection を表示する）。項目ごとに、対応する教材の段落へ移動できる。
import { h } from '../lib/dom.js';
import * as data from '../data/loader.js';
import { empty } from './common.js';

export default async function inspectionView({ query }) {
  const c = await data.core();
  const rows = c.inspection || [];
  if (!rows.length) return { title: '法定点検の項目', node: empty('点検項目のデータがありません。') };
  let filter = query.get('f') || 'all';
  const units = [...new Set(rows.map((r) => r.unitId))];
  const group = (months, title) => {
    const list = rows.filter((r) => r.periodMonths === months);
    return h('details', { class: 'card', open: true, id: `insp-${months}` }, h('summary', null, h('b', null, `${title}（${list.length}項目）`)),
      h('ul', { class: 'insp-list' }, list.map((r) => h('li', null, h('a', { href: `#/unit/${r.unitId}?b=${encodeURIComponent(r.blockId)}` },
        h('span', { class: 'code' }, r.code),
        h('span', { class: 'grow' }, h('span', { class: 'title' }, r.name), h('span', { class: 'sub small muted', style: 'display:block' }, `教材：${r.unitTitle}`),
          r.distanceEligible || r.notes.length ? h('span', { class: 'small', style: 'display:block' }, [r.distanceEligible ? '走行距離による省略の対象' : null, ...r.notes.filter((n) => n !== '距離条件あり')].filter(Boolean).join('・')) : null),
        h('span', { class: 'chev' }, '›'))))));
  };
  const n12 = rows.filter((r) => r.periodMonths === 12).length, n24 = rows.filter((r) => r.periodMonths === 24).length;
  const node = h('div', null,
    h('p', null, `自家用乗用自動車等の定期点検の項目です。12か月点検は ${n12} 項目、24か月点検はそれに ${n24} 項目を加えた ${n12 + n24} 項目です。項目を選ぶと、対応する教材の段落を開きます。`),
    h('div', { class: 'callout warning' }, h('p', null, '項目の区分・省略条件は教材作成時（Work）の公開資料による代表例です。実務では、適用日の法令、対象車の用途・装備、点検記録を確認してください。走行距離による省略は項目ごとに判断し、まとめて省略しません。')),
    h('p', { class: 'small muted' }, `関係する教材：${units.length}件（`, units.map((u, i) => [i ? '、' : '', h('a', { href: `#/unit/${u}` }, c.byId.get(u)?.title || u)]), '）'),
    filter !== '24' ? group(12, '12か月・24か月に共通') : null,
    filter !== '12' ? group(24, '24か月点検で加わる') : null);
  return { title: `法定点検の項目（${rows.length}）`, node };
}
