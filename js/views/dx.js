// 故障診断シミュレーター（データ駆動。事例ごとのプログラムはない）。
import { h, fill, toast } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { buildModel, DxSession } from '../sim/dx-engine.js';
import { listItem, testBadge, P, empty } from './common.js';

const QCLS = { 最適: 'verified', 妥当: 'partial', 遠回り: 'draft', 不適切: 'ng', 危険: 'ng' };

export async function dxListView() {
  const core = await data.core();
  const list = core.units.filter((u) => u.hasDx || u.hasBranches);
  const node = h('div', null,
    h('p', { class: 'muted' }, '症状の確認から、問診・点検・測定を自分で選び、原因を特定する練習です。測定値は教材上の設定値で、実車の基準値ではありません。'),
    list.length ? h('ul', { class: 'list' }, list.map((u) => {
      const st = store.dxState(u.id);
      return listItem({ href: `#/dx/${u.id}`, title: `${u.kind === '仮想' ? '【仮想】' : ''}${u.title}`,
        sub: [u.hasDx ? '点検・測定を選ぶ演習' : '分岐をたどる演習', st ? `挑戦${st.attempts}回${st.best != null ? `・最高${st.best}点` : ''}${st.solved ? '・特定済み' : ''}` : '未挑戦'].join('　'),
        right: testBadge(u.isTest) });
    })) : empty('診断の事例はまだありません。'));
  return { title: '故障診断', node };
}

export async function dxView({ params: [rawId], query }) {
  const id = data.resolveId(rawId);
  const u = await data.unit(id);
  if (!u.steps) throw new data.NotFound('診断の事例', id);
  const model = buildModel(u);
  const skey = `dx:${id}`;
  const saved = store.session(skey);
  let sess = new DxSession(model, saved && saved.rev === u.revision && !query.get('restart') ? saved.state : null);
  if (saved && saved.rev !== u.revision) store.clearSession(skey);
  const blocks = new Map((u.steps || []).map((b) => [b.id, b]));
  const box = h('div');
  const showCands = { on: false };

  const logEntry = (s) => {
    const o = s.option, n = s.node;
    if (model.mode === 'branches' && o.label === '次へ') return null;
    return h('li', { class: 'diag-entry' },
      h('div', { class: 'k' }, h('span', { class: 'badge none' }, n.type), ' ', o.label),
      o.result ? h('div', { class: 'v' }, o.result) : null,
      o.measurement ? h('div', { class: 'v meas' }, `測定：${o.measurement.point}　`, h('b', null, o.measurement.value != null ? `${o.measurement.value} ${o.measurement.unit || ''}` : (o.measurement.note || '―')),
        `　判定：${o.measurement.judgement}`, h('span', { class: 'fake' }, o.measurement.isCalculated ? '（計算上の値）' : '（教材上の設定値）')) : null);
  };
  const candidatePanel = () => model.mode !== 'dx' ? null : h('details', { class: 'card cands', open: showCands.on, ontoggle: (e) => { showCands.on = e.target.open; } },
    h('summary', null, `原因候補（残り ${sess.remaining().length} / ${model.candidates.length}）`),
    h('ul', { class: 'cand-list' }, model.candidates.map((c) => h('li', { class: sess.eliminated.has(c.id) ? 'out' : '' }, c.label, sess.supported[c.id] ? h('span', { class: 'small muted' }, `　裏付け${sess.supported[c.id]}`) : null, sess.eliminated.has(c.id) ? h('span', { class: 'small muted' }, '　（否定された）') : null))));

  const persist = () => store.saveSession(skey, { rev: u.revision, title: u.title, state: sess.toJSON() });

  const draw = () => {
    if (sess.done) return drawResult();
    persist();
    const n = sess.node;
    const ctx = (n.blockIds || []).map((b) => blocks.get(b)).filter(Boolean);
    const body = [];
    if (model.mode === 'branches') {
      body.push(h('div', { class: 'card' }, n.stage ? h('span', { class: 'stage' }, n.stage) : null, h('h3', null, n.prompt), P(n.info || '')));
    } else {
      body.push(h('div', { class: 'card dx-node' }, h('span', { class: 'badge none' }, n.type), h('h3', null, n.prompt), n.info ? P(n.info) : null,
        ctx.length ? h('details', { class: 'small' }, h('summary', null, '教材の該当部分を見る'), ctx.map((b) => h('div', null, h('b', null, b.heading), P(b.text)))) : null));
    }
    if (sess.isConclusion) {
      body.push(h('p', { class: 'small muted' }, 'これまでの結果から、原因を1つ選んでください。'),
        h('div', { class: 'choices' }, model.candidates.map((c) => h('button', { class: `choice${sess.eliminated.has(c.id) ? ' dim' : ''}`, type: 'button', onclick: () => { sess.conclude(c.id); draw(); } }, h('span', null, c.label)))));
    } else {
      body.push(h('div', { class: 'choices' }, (n.options || []).map((o) => h('button', { class: 'choice', type: 'button', onclick: () => {
        const picked = sess.choose(o.id);
        if (picked.quality === '危険') toast('危険な操作です。振り返りで理由を確認してください');
        draw();
      } }, h('span', null, o.label)))));
    }
    const logItems = sess.path.map(({ nodeId, optionId }) => { const nn = model.nodes.get(nodeId); return logEntry({ node: nn, option: nn.options.find((x) => x.id === optionId) }); }).filter(Boolean);
    fill(box, header(), candidatePanel(), logItems.length ? [h('h3', null, 'これまでの経過'), h('ol', { class: 'diag-log' }, logItems)] : null, ...body);
  };

  const header = () => h('div', null,
    h('div', { class: 'case-kind virtual' }, u.kind === '仮想' ? '【仮想事例】実在の車両・お客様の記録ではありません' : '【事例】', ' ', testBadge(u.isTest)),
    model.safetyNotes.length ? h('div', { class: 'callout warning' }, h('b', null, '安全上の注意'), h('ul', null, model.safetyNotes.map((s) => h('li', null, s)))) : null);

  const drawResult = () => {
    store.clearSession(skey);
    const ev = sess.evaluate();
    store.recordDx(id, { rev: u.revision, mode: model.mode, correct: ev.correct, score: ev.score, endReason: ev.endReason, steps: sess.path.length });
    const last = sess.node;
    const verdict = model.mode === 'dx'
      ? h('div', { class: `feedback ${ev.correct ? 'ok' : 'ng'}` },
        h('h3', null, ev.endReason === 'stopped' ? '診断を中断しました' : ev.correct ? '原因を正しく特定しました' : '原因の特定が違います'),
        ev.score != null ? h('p', null, `得点 ${ev.score} 点（遠回り・不適切・危険な判断で減点）`) : null,
        ev.endReason === 'concluded' && !ev.correct ? h('p', null, 'あなたの判断：', model.candidates.find((c) => c.id === ev.picked)?.label, '　正しい原因：', h('b', null, ev.answer?.label)) : null,
        ev.conclusion?.text && ev.endReason === 'concluded' ? h('p', null, ev.conclusion.text) : null)
      : h('div', { class: 'feedback ok' }, h('h3', null, last?.type === '終了' ? 'この分岐の結論' : '事例の最後まで進みました'), last?.type === '終了' ? [h('p', null, last.info), h('p', null, h('b', null, '次の行動：'), last.prompt)] : null);
    const review = ev.steps.filter((s) => !(model.mode === 'branches' && s.option.label === '次へ')).map((s, i) => h('li', { class: 'diag-entry' },
      h('div', { class: 'k' }, `${i + 1}. `, s.option.label, ' ', model.mode === 'dx' ? h('span', { class: `badge ${QCLS[s.quality] || 'none'}` }, s.quality) : null),
      s.option.feedback ? h('div', { class: 'v' }, s.option.feedback) : null,
      (s.option.blockIds || []).map((b) => h('a', { class: 'small', href: `#/unit/${id}?b=${b}` }, `教材「${blocks.get(b)?.heading || b}」`))));
    fill(box, header(), verdict,
      h('h3', null, '診断過程の振り返り'), h('ol', { class: 'diag-log' }, review),
      ev.mistakes.length ? h('div', { class: 'callout important' }, h('b', null, `見直したい判断（${ev.mistakes.length}）`), h('ul', null, ev.mistakes.map((m) => h('li', null, `${m.option.label}：${m.option.feedback || m.quality}`)))) : null,
      ev.optimal.length ? [h('h3', null, '模範的な手順'), h('ol', null, ev.optimal.map((s) => h('li', null, s.label)))] : null,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => { sess = new DxSession(model); draw(); window.scrollTo(0, 0); } }, 'もう一度挑戦'),
        h('a', { class: 'btn', href: `#/unit/${id}` }, '事例の教材を読む'),
        h('a', { class: 'btn', href: '#/dx' }, '一覧へ')));
    window.scrollTo(0, 0);
  };
  if (saved && sess.path.length) toast('前回の続きから再開します');
  draw();
  return { title: `診断：${u.title}`, node: box, resume: false };
}
