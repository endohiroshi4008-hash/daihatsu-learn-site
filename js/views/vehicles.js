// 車種データベースの閲覧：歴代車種一覧・車種詳細・仕様・型式・比較
import { h, fill } from '../lib/dom.js';
import { norm, terms } from '../lib/text.js';
import * as data from '../data/loader.js';
import { matchApplies, MATCH_LABEL, EQ_STATE } from '../data/model.js';
import { listItem, badges, testBadge, variantCard, sourceList, sourceToggle, mediaFigure, bookmarkButton, notePanel, eqBadge, specValueText, pagedList, empty, statusBadge } from './common.js';

const MARK = { '◎': ['full', '確認済み'], '○': ['part', '一部'], '×': ['none', '未調査'], '－': ['na', '対象外'], '-': ['na', '対象外'] };
/** 担当Cの自己評価による、調査項目（16項目）の充足と教材の完成度。正確性の保証ではないことを明示する */
export function coveragePanel(c, { open = false } = {}) {
  if (!c) return null;
  const marks = c.items.map((k) => [k, ...(c.marks[k] || ['×', ''])]);
  const cnt = (m) => marks.filter(([, x]) => x === m).length;
  return h('section', { class: 'card coverage', id: 'coverage' },
    h('h3', { style: 'margin-top:0' }, '調べた範囲（調査項目の充足率と教材の完成度）'),
    h('div', { class: 'cov-meters' },
      meter('調査項目の充足率', c.fill), meter('教材の完成度', c.completeness), c.depth != null ? meter('根拠つき詳細度', c.depth) : null),
    c.depth != null ? h('p', { class: 'small muted' }, `根拠つき詳細度：出典を示せる事実の量で測った値（出典つきの事実 ${c.facts ?? '?'}件・出典 ${c.factSources ?? '?'}件）。`,
      c.completenessOld != null ? `教材の完成度は問題数・図を含まない新しい定義（旧定義では ${c.completenessOld}%）。` : '') : null,
    h('p', { class: 'small' }, `16項目のうち 確認済み ${cnt('◎')}・一部 ${cnt('○')}・未調査 ${cnt('×')}${cnt('－') + cnt('-') ? `・対象外 ${cnt('－') + cnt('-')}` : ''}。`,
      `詳細化した世代 ${c.detailGens ?? 0} / ${c.generations ?? '?'}、車種別の問題 ${c.questions ?? 0}問、図 ${c.figures ?? 0}点。`),
    h('details', { open }, h('summary', null, '16項目の内訳'),
      h('ul', { class: 'cov-items' }, marks.map(([k, m, note]) => h('li', { class: `cov-${(MARK[m] || MARK['×'])[0]}` },
        h('span', { class: 'cov-mark', 'aria-hidden': 'true' }, m), h('b', null, k), h('span', { class: 'sr-only' }, `：${(MARK[m] || MARK['×'])[1]}`), note ? h('span', { class: 'small muted' }, `　${note}`) : null)))),
    c.lesson ? h('a', { class: 'btn block', href: `#/unit/${c.lesson.id}` }, `この車種の体系教材を読む：${c.lesson.title}`) : null,
    h('p', { class: 'small muted' }, `調査担当（Claude②）の自己評価（${c.generatedOn || '日付不明'}時点）で、内容の正確さを保証するものではありません。「未調査」の項目は推測で埋めていません。`));
}
function meter(label, v) {
  const n = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null;
  return h('div', { class: 'cov-meter' }, h('div', { class: 'small' }, label, h('b', { style: 'float:right' }, n == null ? '—' : `${n}%`)),
    h('div', { class: 'bar', role: 'img', 'aria-label': `${label} ${n ?? '不明'}%` }, h('span', { style: `width:${n ?? 0}%` })));
}

const period = (g) => `${(g.launched || '').slice(0, 7)}〜${g.end ? g.end.slice(0, 7) : '（終了日未確定）'}`;

export async function vehicleListView({ query }) {
  const [vs, med] = await Promise.all([data.vehicles(), data.media()]);
  const cats = [...new Set(vs.map((v) => v.category).filter(Boolean))];
  let cat = query.get('cat') || '';
  let sort = query.get('sort') === 'done' ? 'done' : 'kana';
  const hasCov = vs.some((v) => v.completeness != null);
  const sortBox = h('div', { class: 'seg', role: 'group', 'aria-label': '並べ方' });
  const input = h('input', { class: 'input', type: 'search', placeholder: '車名・よみ・型式（例：LA650S）で絞り込み', 'aria-label': '車名・型式で絞り込み', value: query.get('q') || '' });
  const chipBox = h('div', { class: 'chips' });
  const list = h('div');
  const draw = () => {
    fill(chipBox, ['', ...cats].map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(cat === c), onclick: () => { cat = c; draw(); } }, c || 'すべて')));
    const ws = terms(input.value);
    if (hasCov) fill(sortBox, [['kana', 'よみ順'], ['done', '教材の完成度が低い順']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(sort === k), onclick: () => { sort = k; draw(); } }, l)));
    const hit0 = vs.filter((v) => (!cat || v.category === cat) && ws.every((w) => norm([v.name, v.kana, ...v.aliases, ...v.typeCodes, ...v.gens.flatMap((g) => g.modelCodes)].join(' ')).includes(w)));
    const hit = sort === 'done' ? [...hit0].sort((a, b) => (a.completeness ?? 101) - (b.completeness ?? 101) || (a.kana || a.name).localeCompare(b.kana || b.name, 'ja')) : hit0;
    fill(list, h('p', { class: 'small muted' }, `${hit.length}車種`), hit.length ? pagedList(hit, (v) => h('li', null, h('a', { href: `#/vehicle/${v.id}`, class: 'veh-row' },
      v.mediaId && med[v.mediaId]?.file ? h('img', { class: 'thumb', src: new URL(`../../data/${med[v.mediaId].file}`, import.meta.url).href, alt: '', loading: 'lazy' }) : h('span', { class: 'thumb' }),
      h('span', { class: 'grow' }, h('span', { class: 'title' }, v.name, ' ', testBadge(v.isTest)),
        h('span', { class: 'sub' }, v.gens.map((g) => `${g.label} ${(g.launched || '').slice(0, 4)}〜${g.end ? g.end.slice(0, 4) : ''}`).join('／')),
        h('span', { class: 'sub' }, [`${v.gens.length}世代`, v.variantCount ? `${v.variantCount}仕様` : '', v.recallCount ? `リコール等${v.recallCount}` : '', v.completeness != null ? `教材の完成度 ${v.completeness}%（充足率 ${v.fill}%）` : ''].filter(Boolean).join('・'))),
      h('span', { class: 'chev' }, '›')))) : empty('該当する車種がありません。'));
  };
  let t; input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 120); });
  draw();
  return { title: '歴代車種', node: h('div', null, input, chipBox, hasCov ? sortBox : null, list) };
}

export async function vehicleView({ params: [rawId] }) {
  const d = await data.vehicle(rawId);
  const v = d.vehicle;
  const gens = d.generations;
  const byGen = new Map(gens.map((g) => [g.id, d.variants.filter((x) => x.generationId === g.id)]));
  const allMedia = (ids) => (ids || []).map((m) => mediaFigure(m, d._media[m]));
  const genSection = (g) => {
    const vars = byGen.get(g.id) || [];
    const rels = d.generationRelations.filter((e) => e.subject === g.id);
    return h('section', { class: 'card gen', id: `g-${g.id}` },
      h('div', { class: 'row-between' }, h('h3', { style: 'margin:0' }, `${g.label || `${g.generation}代目`}`), badges(g)),
      h('div', { class: 'small muted' }, period(g), g.modelCodes?.length ? `　型式：${g.modelCodes.join('・')}` : ''),
      g.coverage ? h('p', { class: 'small' }, g.coverage) : null,
      g.minorChanges?.length ? h('details', null, h('summary', null, `改良の履歴（${g.minorChanges.length}）`), h('ul', null, g.minorChanges.map((m) => h('li', null, `${m.on}：${m.summary}`)))) : null,
      rels.map((e) => h('div', { class: 'callout note' }, h('b', null, `${{ location: '位置', debut: '初採用', uses: '使用' }[e.relation] || e.relation}：`), h('a', { href: `#/concept/${e.target}` }, e.targetName), h('p', { class: 'small' }, `条件：${e.condition}`), sourceToggle(e.sourceIds, d._sources, '根拠'))),
      vars.length ? [h('ul', { class: 'list compact' }, vars.map((t) => listItem({ href: `#/variant/${t.id}`, title: `${t.grade}　${t.drive}`, sub: `${t.typeCode}・${t.catalogMonth}${t.catalogEdition ? `（${t.catalogEdition}）` : ''}・${t.engineLabel || t.engine}・${t.transmissionLabel || t.transmission}`, right: testBadge(t.isTest) }))),
        h('a', { class: 'btn block', href: `#/compare?ids=${vars.map((t) => t.id).join(',')}` }, `この世代の${vars.length}仕様を比べる`)] : h('p', { class: 'small muted' }, '仕様は未登録です。'));
  };
  // 歴代モデル比較（世代ごとの要約）
  const genCompare = gens.length > 1 ? h('section', null, h('h3', null, '歴代モデルの比較'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'cmp' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, '項目'), gens.map((g) => h('th', { scope: 'col' }, g.label || `${g.generation}代目`)))),
      h('tbody', null,
        h('tr', null, h('th', { scope: 'row' }, '期間'), gens.map((g) => h('td', null, period(g)))),
        h('tr', null, h('th', { scope: 'row' }, '型式'), gens.map((g) => h('td', null, (g.modelCodes || []).join('、') || '未登録'))),
        h('tr', null, h('th', { scope: 'row' }, '仕様数'), gens.map((g) => h('td', null, String((byGen.get(g.id) || []).length)))),
        h('tr', null, h('th', { scope: 'row' }, 'エンジン'), gens.map((g) => h('td', null, [...new Set((byGen.get(g.id) || []).map((t) => t.engineLabel || t.engine))].join('、') || '未登録'))),
        h('tr', null, h('th', { scope: 'row' }, '変速機'), gens.map((g) => h('td', null, [...new Set((byGen.get(g.id) || []).map((t) => t.transmissionLabel || t.transmission))].join('、') || '未登録'))),
        h('tr', null, h('th', { scope: 'row' }, '装着がある技術'), gens.map((g) => h('td', null, [...new Set((byGen.get(g.id) || []).flatMap((t) => Object.entries(t.equipment).filter(([, e]) => e.state === '装着').map(([c]) => d.concepts[c]?.name || c)))].join('、') || '情報なし'))),
        gens.some((g) => g.mediaIds?.length) ? h('tr', null, h('th', { scope: 'row' }, '外観'), gens.map((g) => h('td', null, (g.mediaIds || []).slice(0, 1).map((m) => mediaFigure(m, d._media[m], { size: 'small' }))))) : null)))) : null;

  const recallRows = d.recalls.map((r) => listItem({ href: `#/recall/${r.id}`, title: `${r.type}：${r.component}`, sub: `届出${r.notificationNo}・${r.notifiedOn}` }));
  const faultRows = d.faults.map((f) => listItem({ href: `#/fault/${f.id}`, title: f.title, sub: f.sourceType }));
  const node = h('article', null,
    h('div', { class: 'row-top' }, h('div', { class: 'grow' }, h('h2', { style: 'margin:.2em 0' }, v.name), h('div', { class: 'small muted' }, badges(v), ' ', v.category || '', v.kana ? `　${v.kana}` : '')), bookmarkButton('vehicle', v.id, v.name)),
    d.isTest ? h('div', { class: 'callout note' }, h('b', null, 'テストデータ'), h('p', null, '画面の確認用に作った架空の車種です。実在の車種・型式とは関係ありません。')) : null,
    allMedia(v.mediaIds),
    v.summary ? h('p', null, v.summary) : null,
    coveragePanel(d.coverage),
    h('nav', { class: 'chips', 'aria-label': '世代へ移動' }, gens.map((g) => h('a', { class: 'chip', href: `#/vehicle/${v.id}`, onclick: (e) => { e.preventDefault(); document.getElementById(`g-${g.id}`)?.scrollIntoView({ behavior: 'smooth' }); } }, g.label || `${g.generation}代目`))),
    genCompare,
    h('h3', null, '世代と仕様'), gens.length ? gens.map(genSection) : empty('世代の情報は未登録です。'),
    recallRows.length ? [h('h3', null, `リコール・改善対策（${recallRows.length}）`), h('ul', { class: 'list' }, recallRows.slice(0, 5)),
      recallRows.length > 5 ? h('details', null, h('summary', { class: 'btn block' }, `残り ${recallRows.length - 5} 件を表示`), h('ul', { class: 'list' }, recallRows.slice(5))) : null] : null,
    faultRows.length ? [h('h3', null, `故障事例（${faultRows.length}）`), h('ul', { class: 'list' }, faultRows)] : null,
    d.qCount ? h('a', { class: 'btn primary block', href: `#/quiz/vehicle:${v.id}`, style: 'margin:12px 0' }, `この車種の問題を解く（${d.qCount}問）`) : null,
    d.courseLessons?.length ? [h('h3', null, 'この車種の技術を学習コースで学ぶ'), h('ul', { class: 'list' }, d.courseLessons.map((l) => listItem({ href: `#/unit/${l.id}`, title: l.title, sub: l.via.join('・') })))] : null,
    d.lessons.length ? [h('h3', null, `この車種を扱う教材（${d.lessons.length}）`), h('ul', { class: 'list' }, d.lessons.slice(0, 5).map((l) => listItem({ href: `#/unit/${l.id}`, title: l.title }))),
      d.lessons.length > 5 ? h('details', null, h('summary', { class: 'btn block' }, `残り ${d.lessons.length - 5} 件を表示`), h('ul', { class: 'list' }, d.lessons.slice(5).map((l) => listItem({ href: `#/unit/${l.id}`, title: l.title })))) : null] : null,
    notePanel('vehicle', v.id, v.name),
    h('details', { class: 'card' }, h('summary', null, '出典'), sourceList(Object.keys(d._sources), d._sources)));
  return { title: v.name, node };
}

export async function variantView({ params: [rawId] }) {
  const { vehicleData: d, variant: t } = await data.variant(rawId);
  if (!t) throw new data.NotFound('仕様', rawId);
  const vi = await data.variantsIndex();
  const same = (vi.sameTypeCode[t.typeCode] || []).filter((x) => x !== t.id);
  const ctx = { ...t, vehicleId: d.vehicle.id };
  const recalls = d.recalls.map((r) => ({ r, m: matchApplies(r.appliesTo || { generationIds: r.generationIds, variantIds: r.variantIds?.length ? r.variantIds : undefined }, ctx) }));
  const faults = d.faults.map((f) => ({ f, m: matchApplies(f.appliesTo, ctx) }));
  const mBadge = (m) => h('span', { class: `badge ${m === 'match' ? 'draft' : m === 'nomatch' ? 'none' : 'partial'}` }, MATCH_LABEL[m]);
  const title = `${t.vehicleName} ${t.generationLabel} ${t.grade}`;
  const node = h('article', null,
    h('div', { class: 'row-top' }, h('div', { class: 'grow' }, h('div', { class: 'small muted' }, h('a', { href: `#/vehicle/${d.vehicle.id}` }, d.vehicle.name), ` ＞ ${t.generationLabel}`)), bookmarkButton('variant', t.id, title)),
    same.length ? h('div', { class: 'callout warning' }, h('b', null, `同じ型式 ${t.typeCode} の仕様がほかに ${same.length} 件あります`),
      h('p', null, '型式だけでは仕様を1つに決められません。グレード・装備・製作時期で確認してください。'),
      h('a', { href: `#/typecode/${encodeURIComponent(t.typeCode)}` }, `型式 ${t.typeCode} の全仕様を見る ›`)) : null,
    variantCard(t, { concepts: d.concepts, sources: d._sources, open: true }),
    h('p', { class: 'small muted' }, '装備で「未確認」と表示されるものは、資料で確認できていない項目です。非装着とは限りません。'),
    h('a', { class: 'btn block', href: `#/compare?ids=${[t.id, ...same].join(',')}` }, same.length ? '同じ型式の仕様と比べる' : '比較表で見る'),
    recalls.length ? [h('h3', null, 'リコール・改善対策との照合'), h('ul', { class: 'list' }, recalls.map(({ r, m }) => listItem({ href: `#/recall/${r.id}`, title: `${r.type}：${r.component}`, sub: `届出${r.notificationNo}`, right: mBadge(m) }))),
      h('p', { class: 'small muted' }, '照合は登録された条件による目安です。個々の車両が対象かどうかは、正規の照会先で確認してください。')] : null,
    faults.length ? [h('h3', null, '故障事例との照合'), h('ul', { class: 'list' }, faults.map(({ f, m }) => listItem({ href: `#/fault/${f.id}`, title: f.title, right: mBadge(m) })))] : null,
    d.lessons.length ? [h('h3', null, '関連する教材'), h('ul', { class: 'list' }, d.lessons.map((l) => listItem({ href: `#/unit/${l.id}`, title: l.title })))] : null,
    notePanel('variant', t.id, title));
  return { title, node };
}

export async function typeCodeView({ params: [raw] }) {
  const code = decodeURIComponent(raw);
  const vi = await data.variantsIndex();
  const vs = await data.vehicles();
  const name = (id) => vs.find((v) => v.id === id)?.name || id;
  const rows = vi.rows.filter((r) => norm(r.typeCode) === norm(code));
  const node = h('div', null,
    rows.length > 1 ? h('div', { class: 'callout warning' }, h('b', null, `型式 ${code} には ${rows.length} 件の仕様があります`), h('p', null, '先頭の1件だけを採用せず、グレード・駆動・装備・製作時期で絞り込んでください。')) : null,
    rows.length ? h('ul', { class: 'list' }, rows.map((r) => listItem({ href: `#/variant/${r.id}`, title: `${name(r.vehicleId)} ${r.grade}`, sub: `${r.drive}・${r.catalogMonth}・${r.engine}・${r.transmission}`, right: testBadge(r.isTest) }))) : empty('この型式の仕様は登録されていません。'),
    rows.length > 1 ? h('a', { class: 'btn block', href: `#/compare?ids=${rows.map((r) => r.id).join(',')}` }, 'これらの仕様を比べる') : null);
  return { title: `型式 ${code}`, node };
}

/** 仕様の比較。スマートフォンでは「縦に並べる（1仕様ずつ）」と「表（違いを強調）」を切り替えられる */
export async function compareView({ query }) {
  const ids = (query.get('ids') || '').split(',').filter(Boolean).slice(0, 12);
  const vi = await data.variantsIndex();
  const rows = [];
  const files = new Map();
  for (const id of ids) {
    const r = vi.byId.get(data.resolveId(id)); if (!r) continue;
    if (!files.has(r.vehicleId)) files.set(r.vehicleId, await data.vehicle(r.vehicleId));
    const d = files.get(r.vehicleId); const t = d.variants.find((x) => x.id === r.id);
    if (t) rows.push({ t, d });
  }
  let mode = query.get('mode') || (matchMedia('(max-width: 600px)').matches && rows.length > 2 ? 'cards' : 'table');
  let diffOnly = query.get('diff') === '1';
  const concepts = Object.assign({}, ...rows.map((x) => x.d.concepts));
  const sources = Object.assign({}, ...rows.map((x) => x.d._sources));
  const box = h('div');
  const attrs = [
    ['車種', (t) => t.vehicleName], ['世代', (t) => t.generationLabel], ['グレード', (t) => t.grade], ['型式', (t) => t.typeCode], ['駆動', (t) => t.drive],
    ['カタログ月', (t) => t.catalogMonth + (t.catalogEdition ? `（${t.catalogEdition}）` : '')], ['エンジン', (t) => t.engineLabel || t.engine], ['過給', (t) => t.induction],
    ['変速機', (t) => t.transmissionLabel || t.transmission], ['調査状況', (t) => t.status],
  ];
  const eqIds = [...new Set(rows.flatMap(({ t }) => Object.keys(t.equipment)))];
  const svKeys = [...new Map(rows.flatMap(({ t }) => (t.specValues || []).map((s) => [s.key, s.label]))).entries()];
  const draw = () => {
    history.replaceState(null, '', `#/compare?ids=${rows.map((x) => x.t.id).join(',')}&mode=${mode}${diffOnly ? '&diff=1' : ''}`);
    const ctrl = h('div', { class: 'cmp-ctrl' },
      h('div', { class: 'seg', role: 'group', 'aria-label': '表示方法' }, [['table', '表で比べる'], ['cards', '1仕様ずつ縦に']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(mode === k), onclick: () => { mode = k; draw(); } }, l))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: diffOnly, onchange: (e) => { diffOnly = e.target.checked; draw(); } }), ' 違いがある行だけ'));
    if (!rows.length) { fill(box, empty('比べる仕様がありません。車種や型式の画面から選んでください。')); return; }
    if (mode === 'cards') { fill(box, ctrl, rows.map(({ t, d }) => variantCard(t, { concepts: d.concepts, sources: d._sources }))); return; }
    const line = (label, vals, render = (x) => x ?? '不明') => {
      const differ = new Set(vals.map((x) => JSON.stringify(x))).size > 1;
      if (diffOnly && !differ) return null;
      return h('tr', { class: differ ? 'diff' : '' }, h('th', { scope: 'row' }, label), vals.map((x) => h('td', null, render(x))));
    };
    const table = h('table', { class: 'cmp' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, '項目'), rows.map(({ t }) => h('th', { scope: 'col' }, h('a', { href: `#/variant/${t.id}` }, t.grade), h('div', { class: 'small muted' }, t.id),
        h('button', { class: 'linkish small', type: 'button', 'aria-label': `${t.grade} を比較から外す`, onclick: () => { rows.splice(rows.findIndex((x) => x.t.id === t.id), 1); draw(); } }, '外す'))))),
      h('tbody', null,
        attrs.map(([l, f]) => line(l, rows.map(({ t }) => f(t)))),
        eqIds.length ? h('tr', { class: 'group' }, h('th', { colspan: String(rows.length + 1) }, '装備（関係データがないものは未確認）')) : null,
        eqIds.map((c) => line(concepts[c]?.name || c, rows.map(({ t }) => t.equipment[c]?.state || '未確認'), (s) => eqBadge(s))),
        svKeys.length ? h('tr', { class: 'group' }, h('th', { colspan: String(rows.length + 1) }, '諸元')) : null,
        svKeys.map(([k, l]) => line(l, rows.map(({ t }) => { const s = (t.specValues || []).find((x) => x.key === k); return s ? specValueText(s) : '不明'; })))));
    fill(box, ctrl, h('div', { class: 'table-wrap cmp-wrap' }, table),
      h('p', { class: 'small muted' }, '色の付いた行は仕様によって値が違う項目です。表は横にスクロールできます。'),
      h('details', { class: 'card' }, h('summary', null, '根拠（出典）'), sourceList(rows.flatMap(({ t }) => [...t.sourceIds, ...Object.values(t.equipment).flatMap((e) => e.sourceIds || [])]), sources)));
  };
  draw();
  return { title: `仕様の比較（${rows.length}件）`, node: box, resume: false };
}
