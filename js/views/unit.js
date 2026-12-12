// 教材・事例の表示。前提教材の未読判定、改訂の再確認、段落への直接移動、仕様の比較を含む。
import { h, toast, fill } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { renderUnitBody, badges, bookmarkButton, notePanel, listItem, sourceList, variantCard, P, circuitPanel } from './common.js';
import { stateBadge } from './learn.js';

const UNDERSTANDING = ['未学習', '復習中', '説明できる'];

export function variantBlock(u) {
  const vs = u._variants || [];
  if (!vs.length) return null;
  const byCode = new Map();
  for (const v of vs) { if (!byCode.has(v.typeCode)) byCode.set(v.typeCode, []); byCode.get(v.typeCode).push(v); }
  const multi = [...byCode].filter(([, l]) => l.length > 1);
  return h('section', { class: 'variant-block', 'aria-label': '比較する仕様' },
    h('h3', null, `比較する仕様（${vs.length}件）`),
    multi.map(([code, l]) => h('div', { class: 'callout warning' }, h('b', null, `型式 ${code} には ${l.length} つの仕様があります`),
      h('p', null, l.map((v) => `${v.grade}（${v.drive}・${v.induction === 'なし' ? '過給なし' : v.induction}）`).join('／'), '。型式だけで1つに決めず、グレード・装備・製作時期で確認します。'))),
    vs.map((v) => variantCard(v, { concepts: u._concepts, sources: u._sources })),
    h('a', { class: 'btn block', href: `#/compare?ids=${vs.map((v) => v.id).join(',')}` }, '表で比べる（違いを強調）'));
}

export default async function unitView({ params: [rawId], query }) {
  const id = data.resolveId(rawId);
  const [u, sum, core] = await Promise.all([data.unit(id), data.unitSummary(id), data.core()]);
  const revState = store.revisionState(sum);
  const prevProgress = store.progress(id);
  store.openUnit(sum);

  // 前提教材：まだ開いていないものを推奨リンクで示す
  const prereqs = (u.prerequisites || []).map((p) => core.byId.get(p)).filter(Boolean);
  const unread = prereqs.filter((p) => !store.progress(p.id));
  const prereqBox = prereqs.length ? h('div', { class: unread.length ? 'callout important' : 'small muted prereq-ok' },
    unread.length ? [h('b', null, '先に読むとよい教材（未読）'), h('ul', null, unread.map((p) => h('li', null, h('a', { href: `#/unit/${p.id}` }, p.title))))]
      : ['前提教材：', prereqs.map((p, i) => [i ? '、' : '', h('a', { href: `#/unit/${p.id}` }, p.title)]), '（読了）']) : null;

  const revBox = revState.state === 'revised' ? h('div', { class: 'callout warning', id: 'rev-box' },
    h('b', null, `この教材は前回読んだ後に改訂されました（改訂${revState.from} → ${revState.to}）`),
    revState.changedBlocks.length ? h('p', null, '変更・追加された段落：', revState.changedBlocks.map((b, i) => [i ? '、' : '', h('a', { href: `#/unit/${id}?b=${b}` }, (u.blocks || u.steps).find((x) => x.id === b)?.heading || b)])) : null,
    h('button', { class: 'btn', type: 'button', onclick: (e) => { store.ackRevision(sum); toast('改訂を確認済みにしました'); e.target.closest('#rev-box').remove(); } }, '改訂内容を確認した')) : null;

  const blocks = u.blocks || u.steps || [];
  const vBlock = variantBlock(u);
  const after = vBlock ? { id: u.variantTableAfter || blocks[blocks.length - 1]?.id, node: vBlock } : null;
  const body = renderUnitBody(u, { changedBlocks: revState.changedBlocks || [], afterBlock: after });
  // v0.6：段落が多い教材（車種別の詳細など）は目次を出して、読みたい段落へすぐ移れるようにする
  const heads = blocks.filter((b) => b.heading);
  const toc = heads.length >= 6 ? h('details', { class: 'card toc' }, h('summary', null, `目次（${heads.length}段落）`),
    h('ol', { class: 'toc-list' }, heads.map((b) => h('li', null, h('a', { href: `#b-${b.id}`, onclick: (e) => { e.preventDefault(); document.getElementById(`b-${b.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); e.target.closest('details').open = false; } }, b.heading))))) : null;

  // 事例の分岐（Work 1.0 形式）を本文の下に表で示す
  const branchBox = u.branches?.length ? h('section', { class: 'card' }, h('h3', null, '分岐（観察 → 次の行動）'),
    h('ul', { class: 'list' }, u.branches.map((b) => h('li', null, h('div', { class: 'row' }, h('span', { class: 'grow' }, h('span', { class: 'title' }, b.observation),
      h('span', { class: 'sub' }, `→ ${b.action}${b.nextId ? `（${blocks.find((x) => x.id === b.nextId)?.heading || b.nextId}へ）` : '（ここで終了）'}`))))))) : null;

  const doneBtn = h('button', { class: 'btn primary block', type: 'button' });
  const syncDone = () => { const d = store.progress(id)?.status === 'done'; doneBtn.textContent = d ? '✓ 完了済み（タップで取り消し）' : 'この教材を完了にする'; doneBtn.classList.toggle('primary', !d); };
  doneBtn.addEventListener('click', () => { const d = store.progress(id)?.status === 'done'; store.setDone(sum, !d); toast(d ? '完了を取り消しました' : '完了にしました'); syncDone(); fill(stateHolder, stateBadge(sum)); });
  syncDone();
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '理解度' });
  const drawSeg = () => fill(seg, UNDERSTANDING.map((lv) => h('button', { type: 'button', 'aria-pressed': String((store.progress(id)?.understanding || '未学習') === lv), onclick: () => { store.setUnderstanding(id, lv); drawSeg(); } }, lv)));
  drawSeg();
  const stateHolder = h('span', null, stateBadge(sum));

  const order = core.units.map((x) => x.id);
  const i = order.indexOf(id);
  const prev = core.byId.get(order[i - 1]), next = core.byId.get(order[i + 1]);
  const qs = store.unitQuestionStats(id);
  const practice = [];
  if (u.qCount || u._questions?.length) practice.push(listItem({ href: `#/quiz/unit:${id}`, title: `確認問題（${u._questions.length}問）`, sub: qs.answered ? `解答済み ${qs.answered}問・復習 ${qs.review}問` : 'まだ解いていません' }));
  if (u.diagnosis || u.branches?.length) practice.push(listItem({ href: `#/dx/${id}`, title: u.diagnosis ? '故障診断シミュレーターで練習する' : '分岐をたどって練習する', sub: u.diagnosis ? '点検・測定を自分で選んで原因を特定' : '観察結果を選んで進む' }));
  for (const f of u._faults || []) practice.push(listItem({ href: `#/fault/${f.id}`, title: f.title, sub: '関連する故障事例' }));
  if (u._inspection) practice.push(listItem({ href: '#/inspection', title: '法定点検の項目一覧へ', sub: `この教材の点検項目 ${Object.keys(u._inspection).length}件・全${core.inspection?.length || 0}項目の索引` }));
  for (const d of u._drills || []) { const dr = core.drills?.find((x) => x.id === d); if (dr) practice.push(listItem({ href: `#/drill/${encodeURIComponent(d)}`, title: `章末実習：${dr.title}`, sub: '口頭・記述で答え、観点で自己評価する' })); }
  const conceptLinks = Object.entries(u._concepts || {});
  // v0.5：この教材の技術を採用している車種（車種別教材へ）
  const vehBox = u._vehicles?.length ? h('section', { class: 'card' }, h('h3', { style: 'margin-top:0' }, 'この内容を車種で確かめる'),
    h('ul', { class: 'list compact' }, u._vehicles.map((v) => listItem({ href: `#/vehicle/${v.id}`, title: v.name, sub: `${v.via.join('・')}を採用` })))) : null;
  const rel = u._related;
  const relBox = rel ? h('div', { class: 'chips', 'aria-label': '関連する車種・リコール' },
    rel.vehicleId ? h('a', { class: 'chip', href: `#/vehicle/${rel.vehicleId}` }, `車種：${rel.vehicleName}`) : null,
    rel.recallId ? h('a', { class: 'chip', href: `#/recall/${rel.recallId}` }, 'このリコールの詳細') : null) : null;
  // Work が「未確認・適用の限界」として残した事項
  const gapBox = u._gaps?.length ? h('section', { class: 'callout note gaps' }, h('b', null, '未確認事項・適用の限界'),
    u._gaps.map((g) => h('div', { class: 'gap' }, h('div', null, h('span', { class: 'badge none' }, g.status), ' ', h('b', null, g.name)), h('p', { class: 'small' }, g.limit), g.next ? h('p', { class: 'small muted' }, `次に確かめること：${g.next}`) : null))) : null;
  const ch = u._chapter ? core.chapters?.find((c) => c.id === u._chapter.id) : null;
  const crumb = ch ? h('nav', { class: 'crumb small', 'aria-label': '章' }, h('a', { href: `#/chapter/${encodeURIComponent(ch.id)}` }, `第${ch.no}章 ${ch.name}`), ` ・${ch.unitIds.indexOf(id) + 1} / ${ch.unitIds.length}`) : null;
  const owner = sum.owner === 'W' ? '教材作成：GPT Work' : sum.owner === 'C' ? '作成：Claude②（車種・リコール調査）' : sum.owner === 'S' ? '作成：サイト担当（教育用の仮想事例・未査読）' : null;

  const node = h('article', { class: 'unit' },
    h('div', { class: 'row-top' },
      h('div', { class: 'grow' },
        crumb,
        u.type === 'case' ? h('div', { class: `case-kind ${u.kind === '仮想' ? 'virtual' : ''}` }, u.kind === '仮想' ? '【仮想事例】実在の車両・お客様の記録ではありません' : '【実例】') : null,
        h('h2', { style: 'margin:.2em 0' }, u.title),
        h('div', { class: 'small muted' }, badges(u), ' ', stateHolder, u.minutes ? ` 約${u.minutes}分` : '', ` ・改訂${u.revision}`, owner ? ` ・${owner}` : '')),
      bookmarkButton('unit', id, u.title)),
    u.isTest ? h('div', { class: 'callout note' }, h('b', null, 'テストデータ'), h('p', null, '画面と機能の確認用の架空の教材です。正式な教材ではありません。')) : null,
    prereqBox, revBox,
    h('dl', { class: 'goal' }, h('dt', null, '到達目標'), h('dd', null, u.goal), h('dt', null, '要点'), h('dd', null, u.lead), u.scope ? [h('dt', null, '適用範囲'), h('dd', null, u.scope)] : null),
    toc, body, u._circuit ? circuitPanel(u._circuit, { sources: u._sources, open: true }) : null, branchBox, gapBox, relBox, vehBox,
    conceptLinks.length ? h('div', { class: 'chips', 'aria-label': '関連する用語' }, conceptLinks.map(([cid, c]) => h('a', { class: 'chip', href: `#/concept/${cid}` }, c.name))) : null,
    practice.length ? [h('h3', null, '練習する'), h('ul', { class: 'list' }, practice)] : null,
    h('div', { class: 'card' }, h('div', { class: 'small muted' }, '理解度（自己評価）'), seg, h('div', { style: 'margin-top:10px' }, doneBtn)),
    h('nav', { class: 'lesson-nav', 'aria-label': '前後の教材' },
      prev ? h('a', { class: 'btn', href: `#/unit/${prev.id}` }, '‹ 前へ') : h('span'),
      next ? h('a', { class: 'btn', href: `#/unit/${next.id}` }, '次へ ›') : h('span')),
    notePanel('unit', id, u.title),
    h('details', { class: 'card' }, h('summary', null, `この教材の出典（${new Set(u.sourceIds).size}件）`), sourceList(u.sourceIds, u._sources)));

  // 読んでいる段落を記録（中断・再開用）
  let io = null, timer = null, current = null;
  const save = () => { timer = null; store.savePosition(id, Math.round(window.scrollY), current); };
  const target = query.get('b');
  return {
    title: u.title, node,
    after: () => {
      const goto = target || (revState.state !== 'revised' ? prevProgress?.lastBlockId : null);
      const el = goto && document.getElementById(`b-${goto}`);
      if (el) {
        el.scrollIntoView({ block: 'start' });
        if (target) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2500); }
        else toast('前回読んでいた段落から表示しています');
      } else window.scrollTo(0, 0);
      io = new IntersectionObserver((ents) => {
        for (const e of ents) if (e.isIntersecting) { current = e.target.dataset.block; if (!timer) timer = setTimeout(save, 800); }
      }, { rootMargin: '-20% 0px -70% 0px' });
      node.querySelectorAll('[data-block]').forEach((el2) => io.observe(el2));
    },
    cleanup: () => { io?.disconnect(); if (timer) { clearTimeout(timer); save(); } },
  };
}
