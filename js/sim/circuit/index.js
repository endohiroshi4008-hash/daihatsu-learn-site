// 電気回路シミュレーター：画面（サイトへの組み込み口）
//
// 使い方（サイト側）:
//   import { mount, listCircuits } from './sim/circuit/index.js';
//   const ui = await mount(container, { circuitId: 'SIM-S0001', mode: 'explore', onResult, session, onSession });
//   ...画面を離れるとき ui.destroy();
// - DOM は container の中だけを操作する。localStorage・IndexedDB には触らない（記録は onResult / onSession で渡す）。
// - 表示するのは isEducational: true の教育用仮想回路だけ。
import { simulate, plainState, FAULT_TYPES, TYPE_LABEL, allowedFaults, faultable, GND, ENGINE_VERSION } from './engine.js';
import { measureVoltage, measureCurrent, measureResistance, measureUnit, measureAmmeterAcross, measureNormal, differs } from './meter.js';
import { observe, evaluate, randomProblem, describeMeasure, elementName, pointName, commentOn, faultLabel, faultKey } from './explain.js';
import { renderSVG } from './render.js';

export { ENGINE_VERSION };
const DEFAULT_BASE = new URL('../../../data/sim/circuits/', import.meta.url);
const LOG_MAX = 60;

// ---- 小さな DOM ヘルパー（サイト本体に依存しない） ----
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  add(el, children);
  return el;
}
function add(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
const fill = (el, ...ch) => { el.replaceChildren(); add(el, ch); return el; };
const btn = (label, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, onclick }, label);

async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`回路データを読み込めません（${r.status}）`);
  return r.json();
}
/** 回路一覧（index.json） */
export async function listCircuits(dataBase = DEFAULT_BASE) {
  const list = await getJSON(new URL('index.json', dataBase));
  return list.filter((x) => x.isEducational === true);
}
export async function loadCircuit(circuitId, dataBase = DEFAULT_BASE) {
  const list = await getJSON(new URL('index.json', dataBase));
  const ent = list.find((x) => x.id === circuitId);
  if (!ent) throw new Error(`回路 ${circuitId} は登録されていません。`);
  const c = await getJSON(new URL(ent.file, dataBase));
  if (c.isEducational !== true) throw new Error('教育用の仮想回路として登録されていないデータは表示しません。');
  return c;
}

const MODE_LABEL = { explore: '自由に測定', quiz: '故障診断の演習' };
const METER_LABEL = { V: '電圧', A: '電流', R: '抵抗・導通' };

/**
 * @param {HTMLElement} container
 * @param {{circuitId:string, mode?:'explore'|'quiz', onResult?:Function, dataBase?:string|URL, session?:object, onSession?:Function, circuit?:object}} opts
 */
export async function mount(container, opts = {}) {
  const base = opts.dataBase ? new URL(opts.dataBase, location.href) : DEFAULT_BASE;
  const root = h('div', { class: 'simc' });
  container.replaceChildren(root);
  let c;
  try { c = opts.circuit || await loadCircuit(opts.circuitId, base); }
  catch (e) { fill(root, h('div', { class: 'card' }, h('p', null, e.message))); return { destroy() { root.remove(); } }; }
  if (c.isEducational !== true) { fill(root, h('div', { class: 'card' }, h('p', null, '教育用の仮想回路として登録されていないデータは表示しません。'))); return { destroy() { root.remove(); } }; }

  const switchIds = c.elements.filter((e) => e.type === 'switch' && e.controllable !== false).map((e) => e.id);
  const initState = (sw = {}) => ({ switches: Object.fromEntries(c.elements.filter((e) => e.type === 'switch').map((e) => [e.id, sw[e.id] ?? e.state ?? 'off'])), sensors: {}, faults: [], blown: [], relays: {}, regs: {}, powerOff: false });
  const S = {
    mode: opts.mode === 'quiz' ? 'quiz' : 'explore',
    st: initState(), meter: 'V', probes: { red: null, black: GND }, placing: 'red',
    reading: null, log: [], seq: 0, selected: null, selPart: null,
    ov: { potential: false, flow: false, compare: false },
    pin: true,
    problem: null, answered: false, result: null, hintsUsed: 0, hintShown: false, notice: '',
    exploreFaults: [],
  };
  // 前回の続き
  const ses = opts.session;
  if (ses && ses.circuitId === c.id) {
    if (ses.rev !== c.revision) S.notice = '回路データが改訂されたため、前回の続きは破棄しました。';
    else {
      S.mode = ses.mode || S.mode;
      S.st = { ...initState(), ...ses.st };
      S.log = ses.log || []; S.seq = S.log.reduce((m, x) => Math.max(m, x.seq || 0), 0);
      S.hintsUsed = ses.hintsUsed || 0; S.pin = ses.pin !== false; S.answered = !!ses.answered; S.exploreFaults = ses.exploreFaults || [];
      if (ses.problem) S.problem = ses.problem;
      if (S.answered && S.problem && ses.answer) S.result = { answer: ses.answer, ev: evaluate(c, S.problem, ses.answer, S.log) };
      S.notice = '前回の続きから再開しました。';
    }
  }
  let sim = null, normalSim = null;

  // ---- 骨組み ----
  const el = {};
  el.head = h('div', { class: 'simc-head' },
    h('div', { class: 'simc-badges' }, h('span', { class: 'badge sample' }, '教育用の仮想回路'), h('span', { class: 'badge' }, `レベル${c.level}`), h('span', { class: 'badge' }, `改訂${c.revision}`)),
    h('h2', null, c.title),
    h('p', { class: 'small muted' }, c.notice || '教育用の仮想回路です。実車の回路・規定値ではありません。'));
  el.modes = h('div', { class: 'seg simc-modeseg', role: 'group', 'aria-label': 'モード' });
  el.notice = h('p', { class: 'simc-notice small', role: 'status' });
  el.quizTop = h('div', { class: 'simc-quiztop' });
  el.svg = h('div', { class: 'simc-svgwrap' });
  el.ovbar = h('div', { class: 'chips simc-ov', role: 'group', 'aria-label': '表示の切り替え' });
  el.meter = h('section', { class: 'card simc-meter', 'aria-label': 'テスター' });
  el.sel = h('section', { class: 'card simc-sel', 'aria-label': '選んだ部品' });
  el.ops = h('section', { class: 'card simc-ops', 'aria-label': '回路の操作' });
  el.status = h('section', { class: 'card simc-status', 'aria-label': '回路の状態' });
  el.fault = h('section', { class: 'card simc-fault' });
  el.answer = h('section', { class: 'card simc-answer' });
  el.log = h('section', { class: 'card simc-log', 'aria-label': '測定の記録' });
  el.about = h('details', { class: 'card simc-about' });
  root.append(el.head, el.modes, el.notice, el.quizTop,
    h('figure', { class: 'simc-diagram' }, el.svg, el.ovbar),
    el.meter, el.sel, el.ops, el.status, el.answer, el.fault, el.log, el.about);

  el.svg.addEventListener('click', (ev) => {
    const n = ev.target.closest('[data-node]');
    if (n) { onNode(n.dataset.node); return; }
    const e = ev.target.closest('[data-el]');
    if (e) onElement(e.dataset.el, e.dataset.part || e.dataset.el);
  });

  // ---- 計算 ----
  function recompute() {
    sim = simulate(c, S.st);
    if (sim.state) S.st = plainState(sim.state);
    normalSim = S.st.faults.length ? simulate(c, { ...S.st, faults: [], blown: [], relays: {}, regs: {} }) : sim;
  }
  const quizHidden = () => S.mode === 'quiz' && !S.answered;
  const canSeeNormal = (entry) => S.mode === 'explore' ? S.ov.compare : (S.answered || entry?.hint);

  function measure(m) {
    const snapshot = { switches: { ...S.st.switches }, sensors: { ...S.st.sensors }, powerOff: S.st.powerOff };
    let result;
    switch (m.kind) {
      case 'V': result = measureVoltage(c, S.st, m.red, m.black); break;
      case 'A': result = measureCurrent(c, S.st, m.target); break;
      case 'A-across': result = measureAmmeterAcross(c, S.st, m.red, m.black); break;
      case 'R': result = measureResistance(c, S.st, m.red, m.black); break;
      case 'R-unit': result = measureUnit(c, S.st, m.target, { coilVolts: m.coilVolts }); break;
      default: return;
    }
    const normal = measureNormal(c, S.st, m);
    const entry = { ...m, seq: ++S.seq, at: Date.now(), snapshot, result: slim(result), normal: slim(normal) };
    S.log.push(entry);
    if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
    S.reading = entry;
  }
  const slim = (r) => r && { ok: r.ok, value: Number.isFinite(r.value) ? r.value : (r.value === Infinity ? Infinity : r.value ?? null), display: r.display, valid: r.valid, over: r.over, flags: r.flags, message: r.message, error: r.error, kind: r.kind, continuity: r.continuity };

  function remeasure() {
    // プローブを当てたまま操作した場合は、同じ測定を新しい状態でやり直す
    const r = S.reading;
    if (!r) return;
    const m = { kind: r.kind, red: r.red, black: r.black, target: r.target, coilVolts: r.coilVolts };
    if (m.kind === 'R-unit' || m.kind === 'A-across') { S.reading = null; return; }
    measure(m);
  }

  // ---- 操作 ----
  function onNode(id) {
    if (S.meter === 'A') { S.probes[S.placing] = id; if (S.placing === 'black') S.placing = 'red'; update(); return; }
    S.probes[S.placing] = id;
    if (S.placing === 'black') S.placing = 'red';
    if (S.probes.red && S.probes.black) measure({ kind: S.meter === 'R' ? 'R' : 'V', red: S.probes.red, black: S.probes.black });
    update();
  }
  function onElement(id, part) {
    S.selected = id; S.selPart = part;
    if (S.meter === 'A') measure({ kind: 'A', target: part });
    update();
    el.sel.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }
  function change(fn) { fn(); recompute(); remeasure(); update(); }
  function setMode(m) {
    if (S.mode === m) return;
    if (S.mode === 'explore') S.exploreFaults = S.st.faults;
    S.mode = m; S.reading = null; S.log = []; S.ov = { potential: false, flow: false, compare: false };
    if (m === 'quiz') { S.st = initState(); S.problem = null; S.answered = false; S.result = null; }
    else { S.st = { ...initState(), faults: S.exploreFaults }; S.problem = null; }
    recompute(); update();
  }
  function startProblem(p) {
    S.problem = p; S.answered = false; S.result = null; S.hintsUsed = 0; S.hintShown = false; S.log = []; S.reading = null; S.selected = null;
    S.st = { ...initState(p.setup?.switches), sensors: { ...(p.setup?.sensors || {}) }, faults: p.faults.map((f) => ({ ...f })) };
    S.ov = { potential: false, flow: false, compare: false };
    recompute(); update();
    el.quizTop.scrollIntoView?.({ block: 'start' });
  }
  function submitAnswer(target, type) {
    const answer = { target, type };
    const ev = evaluate(c, S.problem, answer, S.log);
    S.answered = true; S.result = { answer, ev };
    opts.onResult?.({ circuitId: c.id, rev: c.revision, problemId: S.problem.id, faultKey: S.problem.faults.map(faultKey).join('+'), answerKey: faultKey(answer), correct: ev.correct, partial: ev.partial, measurements: S.log.length, improper: ev.improper, hintsUsed: S.hintsUsed, at: Date.now() });
    update();
    el.answer.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }

  // ---- 描画 ----
  function update() {
    renderModes(); renderNotice(); renderQuizTop(); renderDiagram(); renderMeter(); renderSel(); renderOps(); renderStatus(); renderFault(); renderAnswer(); renderLog(); renderAbout();
    saveSession();
  }
  function saveSession() {
    if (!opts.onSession) return;
    try {
      opts.onSession({ v: 1, circuitId: c.id, rev: c.revision, mode: S.mode, st: S.st, log: S.log, hintsUsed: S.hintsUsed, answered: S.answered, answer: S.result?.answer || null, pin: S.pin, problem: S.problem, exploreFaults: S.mode === 'explore' ? S.st.faults : S.exploreFaults, at: Date.now() });
    } catch (e) { console.warn('session 保存に失敗', e); }
  }
  function renderModes() {
    fill(el.modes, ['explore', 'quiz'].map((m) => h('button', { type: 'button', 'aria-pressed': String(S.mode === m), onclick: () => setMode(m) }, MODE_LABEL[m])));
  }
  function renderNotice() { el.notice.textContent = S.notice; el.notice.hidden = !S.notice; }
  function renderQuizTop() {
    el.quizTop.hidden = S.mode !== 'quiz';
    if (S.mode !== 'quiz') return;
    if (!S.problem) {
      fill(el.quizTop, h('div', { class: 'card' },
        h('h3', null, '問題を選ぶ'),
        h('p', { class: 'small muted' }, '故障箇所は隠されています。症状を確かめ、テスターで測定して故障箇所と種類を答えます。'),
        h('ul', { class: 'list' }, c.problems.map((p) => h('li', null, h('button', { type: 'button', class: 'row simc-rowbtn', onclick: () => startProblem(p) },
          h('span', { class: 'grow' }, h('span', { class: 'title' }, p.title), h('span', { class: 'sub' }, p.symptom)))))),
        h('div', { class: 'btn-row' }, btn('ランダムに出題', () => { const p = randomProblem(c); if (p) startProblem(p); }, 'btn primary'))));
      return;
    }
    const p = S.problem;
    fill(el.quizTop, h('div', { class: 'card simc-problem' },
      h('h3', null, `問題：${p.title}`),
      h('p', null, h('b', null, '症状　'), p.symptom),
      p.setup?.switches && Object.keys(p.setup.switches).length ? h('p', { class: 'small muted' }, `開始時の状態：${Object.entries(p.setup.switches).map(([k, v]) => `${elementName(c, k)} ${v === 'on' ? 'ON' : 'OFF'}`).join('、')}`) : null,
      S.hintShown ? h('div', { class: 'callout note' }, h('b', null, 'ヒント'), h('p', null, p.hint)) : null,
      h('div', { class: 'btn-row' },
        !S.hintShown && !S.answered ? btn('ヒントを見る', () => { S.hintShown = true; S.hintsUsed++; update(); }) : null,
        btn('問題を選び直す', () => { S.problem = null; S.answered = false; S.result = null; S.st = initState(); S.log = []; S.reading = null; recompute(); update(); }))));
  }
  function renderDiagram() {
    const hidden = quizHidden();
    el.svg.innerHTML = renderSVG(c, {
      sim, normalSim, potential: S.ov.potential && !hidden, flow: S.ov.flow && !hidden, showCompare: S.mode === 'explore' ? S.ov.compare : S.answered,
      probes: S.meter === 'A' && !S.probes.red ? {} : S.probes, selected: S.selected,
      reveal: S.mode === 'explore' ? S.st.faults : (S.answered ? S.problem?.faults : []),
      switches: S.st.switches,
    });
    const chip = (key, label) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!!S.ov[key]), disabled: hidden && key !== 'none', onclick: () => { S.ov[key] = !S.ov[key]; update(); } }, label);
    el.svg.parentElement.classList.toggle('pinned', S.pin);
    fill(el.ovbar,
      chip('potential', '各点の電位'), chip('flow', '電流の流れ'),
      S.mode === 'explore' ? chip('compare', '正常時と比較') : null,
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(S.pin), title: 'スクロールしても回路図を画面上部に表示したままにする', onclick: () => { S.pin = !S.pin; update(); } }, '図を固定'),
      hidden ? h('span', { class: 'small muted simc-ovnote' }, '電位・電流の表示は回答後に使えます') : null);
  }
  function probeText(id) { return id ? pointName(c, id) : '未設定'; }
  function renderMeter() {
    const seg = h('div', { class: 'seg simc-meterseg', role: 'group', 'aria-label': '測定の種類' },
      ['V', 'A', 'R'].map((k) => h('button', { type: 'button', 'aria-pressed': String(S.meter === k), onclick: () => { S.meter = k; S.placing = 'red'; if (k === 'A') S.probes = { red: null, black: null }; else if (!S.probes.black) S.probes = { red: S.probes.red, black: GND }; update(); } }, METER_LABEL[k])));
    const guide = {
      V: '回路図の点をタップすると赤プローブを当てます。黒プローブは最初はボディアースです。',
      A: '電流を測りたい部品をタップします（テスターを部品と直列に入れて測る想定です）。',
      R: '2点をタップして抵抗を測ります。抵抗・導通は電源を切ってから測るのが原則です。',
    }[S.meter];
    const probes = S.meter !== 'A' ? h('div', { class: 'simc-probes' },
      h('span', { class: 'pr red' }, `赤（＋）：${probeText(S.probes.red)}`), h('span', { class: 'pr black' }, `黒（−）：${probeText(S.probes.black)}`),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: `btn small ${S.placing === 'black' ? 'primary' : ''}`, 'aria-pressed': String(S.placing === 'black'), onclick: () => { S.placing = S.placing === 'black' ? 'red' : 'black'; update(); } }, S.placing === 'black' ? '黒を置く点をタップ…' : '黒プローブを動かす'),
        S.probes.black !== GND ? btn('黒をボディアースに', () => { S.probes.black = GND; S.placing = 'red'; if (S.probes.red) measure({ kind: S.meter === 'R' ? 'R' : 'V', red: S.probes.red, black: GND }); update(); }, 'btn small') : null,
        S.probes.red && S.probes.black ? btn('赤黒を入れ替え', () => { S.probes = { red: S.probes.black, black: S.probes.red }; measure({ kind: S.meter === 'R' ? 'R' : 'V', red: S.probes.red, black: S.probes.black }); update(); }, 'btn small') : null))
      : h('div', { class: 'simc-probes' },
        h('details', { class: 'simc-misuse' }, h('summary', null, '誤った使い方を試す（電流レンジを2点間にあてる）'),
          h('p', { class: 'small' }, `赤：${probeText(S.probes.red)}／黒：${probeText(S.probes.black)}　（「黒プローブを動かす」で黒を置けます）`),
          h('div', { class: 'btn-row' },
            h('button', { type: 'button', class: `btn small ${S.placing === 'black' ? 'primary' : ''}`, onclick: () => { S.placing = S.placing === 'black' ? 'red' : 'black'; update(); } }, S.placing === 'black' ? '黒を置く点をタップ…' : '黒プローブを動かす'),
            btn('2点間にあてる', () => { if (S.probes.red && S.probes.black) { measure({ kind: 'A-across', red: S.probes.red, black: S.probes.black }); update(); } }, 'btn small danger'))));
    // 回路図をタップできない場合（キーボード操作・読み上げ）や細かい点を選びにくい場合のための選択欄
    const pts = [...c.nodes.filter((n) => !n.hidden).map((n) => [n.id, `${n.label ?? n.id}点`]), [GND, 'ボディアース']];
    const pick = S.meter !== 'A'
      ? h('div', { class: 'simc-pick' },
        ['red', 'black'].map((k) => h('label', { class: 'simc-field' }, h('span', null, k === 'red' ? '赤（＋）を当てる点' : '黒（−）を当てる点'),
          h('select', { 'data-probe': k, onchange: (ev) => { S.probes[k] = ev.target.value || null; S.placing = 'red'; if (S.probes.red && S.probes.black) measure({ kind: S.meter === 'R' ? 'R' : 'V', red: S.probes.red, black: S.probes.black }); update(); } },
            h('option', { value: '' }, '選んでください'), pts.map(([id, lb]) => h('option', { value: id, selected: S.probes[k] === id }, lb))))))
      : h('label', { class: 'simc-field simc-pick' }, h('span', null, '電流を測る部品'),
        h('select', { 'data-part': '1', onchange: (ev) => { if (ev.target.value) { S.selected = ev.target.value.split(':')[0]; measure({ kind: 'A', target: ev.target.value }); update(); } } },
          h('option', { value: '' }, '選んでください'),
          c.elements.filter((e) => e.type !== 'battery' && e.type !== 'regulator').flatMap((e) => (e.type === 'relay' ? [[`${e.id}:coil`, `${e.label}（コイル側）`], [`${e.id}:contact`, `${e.label}（接点側）`]] : [[e.id, e.label]]))
            .map(([k, lb]) => h('option', { value: k, selected: S.reading?.kind === 'A' && S.reading.target === k }, lb))));
    fill(el.meter, h('h3', null, 'テスター'), seg, h('p', { class: 'small muted simc-guide' }, guide), probes, h('details', { class: 'simc-pickwrap', open: !!S.pickOpen, ontoggle: (ev) => { S.pickOpen = ev.target.open; } }, h('summary', null, '一覧から測定点を選ぶ'), pick), renderReading(),
      S.meter === 'R' ? h('div', { class: 'callout warning' }, h('b', null, '安全上の注意'),
        h('p', null, '抵抗・導通の測定は、測る部分に電圧がかかっていない状態で行います（電源を切る・ヒューズを抜く・部品を外す）。電圧がかかったまま抵抗レンジで測ると、正しい値が出ないうえテスターを傷めます。'),
        h('div', { class: 'btn-row' }, btn(S.st.powerOff ? 'バッテリー端子をつなぐ' : 'バッテリー端子を外す（電源OFF）', () => change(() => { S.st.powerOff = !S.st.powerOff; }), 'btn small'))) : null,
      S.meter === 'A' ? h('p', { class: 'small muted' }, `電流レンジの上限は ${10} A（仮想テスター）。短絡などで上限を超える場合は「OL」と表示します。`) : null);
  }
  function renderReading() {
    const r = S.reading;
    if (!r) return h('div', { class: 'simc-reading empty' }, h('span', { class: 'val' }, '— —'), h('span', { class: 'what small muted' }, '測定するとここに表示します'));
    const res = r.result || {};
    const comments = commentOn(c, S.st, r, res, canSeeNormal(r) ? r.normal : null);
    const showNormal = canSeeNormal(r);
    const bad = (res.flags || []).some((f) => f !== 'ohm-powered') || res.valid === false || res.over;
    return h('div', { class: `simc-reading ${bad ? 'bad' : ''}`, 'aria-live': 'polite' },
      h('span', { class: 'what small' }, `${describeMeasure(c, r)}${r.snapshot?.powerOff ? '（電源OFF）' : ''}`),
      h('span', { class: 'val' }, res.display ?? '—'),
      showNormal && r.normal ? h('span', { class: `normal small ${differs(res, r.normal) ? 'diff' : ''}` }, `正常な回路では ${r.normal.display}${differs(res, r.normal) ? '　← 違いあり' : ''}`) : null,
      S.mode === 'quiz' && !S.answered && !r.hint ? btn('正常時の値を見る（ヒント）', () => { r.hint = true; S.hintsUsed++; update(); }, 'btn small') : null,
      comments.length ? h('ul', { class: 'simc-comments small' }, comments.map((t) => h('li', null, t))) : null);
  }
  function renderSel() {
    const e = c.elements.find((x) => x.id === S.selected);
    el.sel.hidden = !e;
    if (!e) return;
    const acts = [];
    if (e.type === 'relay') {
      acts.push(btn('コイルの電流を測る', () => { measure({ kind: 'A', target: `${e.id}:coil` }); update(); }, 'btn small'));
      acts.push(btn('接点側の電流を測る', () => { measure({ kind: 'A', target: `${e.id}:contact` }); update(); }, 'btn small'));
      acts.push(btn('単体：コイル抵抗', () => { measure({ kind: 'R-unit', target: `${e.id}:coil` }); update(); }, 'btn small'));
      acts.push(btn('単体：接点（電圧なし）', () => { measure({ kind: 'R-unit', target: `${e.id}:contact`, coilVolts: 0 }); update(); }, 'btn small'));
      acts.push(btn('単体：接点（コイルに12V）', () => { measure({ kind: 'R-unit', target: `${e.id}:contact`, coilVolts: 12 }); update(); }, 'btn small'));
    } else if (e.type !== 'battery' && e.type !== 'regulator') {
      acts.push(btn('この部品の電流を測る', () => { measure({ kind: 'A', target: e.id }); update(); }, 'btn small'));
      if (!['wire', 'ground'].includes(e.type) && !e.internal) acts.push(btn('外して単体の抵抗を測る', () => { measure({ kind: 'R-unit', target: e.id }); update(); }, 'btn small'));
    }
    if (e.type === 'switch' && e.controllable !== false) acts.push(btn(`スイッチを${S.st.switches[e.id] === 'on' ? 'OFF' : 'ON'}にする`, () => change(() => { S.st.switches[e.id] = S.st.switches[e.id] === 'on' ? 'off' : 'on'; }), 'btn small primary'));
    if (S.mode === 'explore' && faultable(e)) acts.push(btn('この部品に故障を設定…', () => { el.fault.querySelector('select')?.focus(); faultDraft.target = e.id; faultDraft.type = allowedFaults(e)[0]; renderFault(); el.fault.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, 'btn small'));
    if (S.mode === 'quiz' && S.problem && !S.answered && faultable(e)) acts.push(btn('この部品を回答欄に入れる', () => { ansDraft.target = e.id; ansDraft.type = allowedFaults(e)[0]; renderAnswer(); el.answer.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, 'btn small'));
    const terms = e.type === 'relay' ? `コイル：${e.a}–${e.b}点／接点：${e.ca}–${e.cb}点` : e.type === 'ground' ? `${e.a}点–ボディ` : `${e.a}点–${e.b}点`;
    fill(el.sel, h('div', { class: 'simc-selhead' }, h('h3', null, e.label), btn('閉じる', () => { S.selected = null; update(); }, 'btn small')),
      h('p', { class: 'small muted' }, `${TYPE_LABEL[e.type] || e.type}・${terms}${e.internal ? '・ECU内部（故障設定の対象外）' : ''}`),
      h('div', { class: 'btn-row' }, acts));
  }
  function renderOps() {
    const sw = c.elements.filter((e) => e.type === 'switch' && e.controllable !== false);
    const sensors = c.elements.filter((e) => e.type === 'sensor');
    const blown = (sim?.loads || []).filter((l) => l.type === 'fuse' && S.st.blown.includes(l.id));
    fill(el.ops, h('h3', null, '回路の操作'),
      h('div', { class: 'simc-opgrid' },
        sw.map((e) => h('button', { type: 'button', class: `btn simc-toggle ${S.st.switches[e.id] === 'on' ? 'on' : ''}`, 'aria-pressed': String(S.st.switches[e.id] === 'on'), onclick: () => change(() => { S.st.switches[e.id] = S.st.switches[e.id] === 'on' ? 'off' : 'on'; }) },
          h('span', null, e.label), h('b', null, S.st.switches[e.id] === 'on' ? 'ON' : 'OFF'))),
        sensors.map((e) => h('label', { class: 'simc-field' }, h('span', null, e.label),
          h('select', { onchange: (ev) => change(() => { S.st.sensors[e.id] = Number(ev.target.value); }) },
            (e.values || []).map((o) => h('option', { value: o.R, selected: Number(S.st.sensors[e.id] ?? e.default) === o.R }, `${o.label}（${o.R >= 1000 ? o.R / 1000 + 'kΩ' : o.R + 'Ω'}）`))))),
        h('button', { type: 'button', class: `btn simc-toggle ${S.st.powerOff ? '' : 'on'}`, 'aria-pressed': String(!S.st.powerOff), onclick: () => change(() => { S.st.powerOff = !S.st.powerOff; }) },
          h('span', null, 'バッテリー端子'), h('b', null, S.st.powerOff ? '外している' : '接続中'))),
      blown.length ? h('div', { class: 'btn-row' }, blown.map((l) => btn(`${l.id} を新品に交換`, () => change(() => { S.st.blown = S.st.blown.filter((x) => x !== l.id); }), 'btn small'))) : null,
      !sw.length ? h('p', { class: 'small muted' }, 'この回路には操作するスイッチがありません。') : null);
  }
  function renderStatus() {
    const o = observe(c, S.st);
    const nItems = (S.mode === 'explore' && S.ov.compare && S.st.faults.length) || (S.mode === 'quiz' && S.answered) ? observe(c, { ...S.st, faults: [], blown: [], relays: {}, regs: {} }).items : null;
    const evs = sim?.events || [];
    fill(el.status, h('h3', null, '回路の状態（見て分かること）'),
      !sim?.ok ? h('div', { class: 'callout important' }, h('b', null, '計算できません'), h('p', null, sim?.error?.message || '')) : null,
      evs.filter((e) => e.type === 'fuse-blown').map((e) => h('div', { class: 'callout important', role: 'alert' }, h('b', null, 'ヒューズが切れました'), h('p', null, `${elementName(c, e.id)} に約 ${Math.round(e.I)} A が流れ、溶断しました。`))),
      h('ul', { class: 'simc-states' }, o.items.map((it) => {
        const n = nItems?.find((x) => x.id === it.id);
        return h('li', { class: `lv-${it.level}` }, h('span', { class: 'lbl' }, it.label), h('span', { class: 'st' }, it.status, it.V != null && !quizHidden() ? `（${it.V.toFixed(2)} V）` : it.V != null ? `（${it.V.toFixed(2)} V）` : ''),
          n && n.status !== it.status ? h('span', { class: 'nm small' }, `正常：${n.status}`) : null);
      })),
      (sim?.warnings || []).length ? h('ul', { class: 'simc-warn small' }, sim.warnings.map((w) => h('li', null, w.message))) : null);
  }
  const faultDraft = { target: '', type: '', value: '' };
  function renderFault() {
    el.fault.hidden = S.mode !== 'explore';
    if (S.mode !== 'explore') return;
    const cands = c.elements.filter(faultable);
    if (!faultDraft.target || !cands.some((e) => e.id === faultDraft.target)) { faultDraft.target = cands[0]?.id || ''; faultDraft.type = ''; }
    const e = c.elements.find((x) => x.id === faultDraft.target);
    const types = e ? allowedFaults(e) : [];
    if (!types.includes(faultDraft.type)) faultDraft.type = types[0] || '';
    const needVal = FAULT_TYPES[faultDraft.type]?.hasValue;
    const def = c.faultDefaults?.[faultDraft.type] ?? { highR: 3, contactPoor: 5, switchHighR: 4 }[faultDraft.type];
    fill(el.fault, h('h3', null, '故障を設定する'),
      h('p', { class: 'small muted' }, '部品を選んで故障を設定し、正常時との違いを測定で確かめます。回路図の部品をタップしても選べます。'),
      h('label', { class: 'simc-field' }, h('span', null, '部品'), h('select', { onchange: (ev) => { faultDraft.target = ev.target.value; faultDraft.type = ''; renderFault(); } },
        cands.map((x) => h('option', { value: x.id, selected: x.id === faultDraft.target }, `${x.id}：${x.label}`)))),
      h('label', { class: 'simc-field' }, h('span', null, '故障の種類'), h('select', { onchange: (ev) => { faultDraft.type = ev.target.value; renderFault(); } },
        types.map((t) => h('option', { value: t, selected: t === faultDraft.type }, FAULT_TYPES[t].label)))),
      needVal ? h('label', { class: 'simc-field' }, h('span', null, '増える抵抗（Ω）'), h('input', { type: 'number', min: '0.01', step: 'any', inputmode: 'decimal', value: faultDraft.value || def, onchange: (ev) => { faultDraft.value = ev.target.value; } })) : null,
      h('div', { class: 'btn-row' }, btn('この故障を設定', () => change(() => {
        const f = { target: faultDraft.target, type: faultDraft.type };
        if (needVal) f.value = Number(faultDraft.value || def);
        S.st.faults = [...S.st.faults.filter((x) => x.target !== f.target), f];
      }), 'btn primary')),
      S.st.faults.length ? h('div', null, h('h4', null, '設定中の故障'), h('ul', { class: 'list' }, S.st.faults.map((f) => h('li', null, h('div', { class: 'row' },
        h('span', { class: 'grow' }, faultLabel(c, f), f.value ? `（+${f.value}Ω）` : ''),
        btn('解除', () => change(() => { S.st.faults = S.st.faults.filter((x) => x !== f); }), 'btn small'))))),
      h('div', { class: 'btn-row' }, btn('すべて解除', () => change(() => { S.st.faults = []; S.st.blown = []; }), 'btn small danger'))) : h('p', { class: 'small muted' }, '現在、故障は設定されていません（正常な回路）。'));
  }
  const ansDraft = { target: '', type: '' };
  function renderAnswer() {
    el.answer.hidden = !(S.mode === 'quiz' && S.problem);
    if (el.answer.hidden) return;
    if (S.answered && S.result) { fill(el.answer, renderResult(S.result)); return; }
    const cands = c.elements.filter(faultable);
    const e = c.elements.find((x) => x.id === ansDraft.target);
    const types = e ? allowedFaults(e) : [];
    if (!types.includes(ansDraft.type)) ansDraft.type = types[0] || '';
    fill(el.answer, h('h3', null, '故障箇所を答える'),
      h('p', { class: 'small muted' }, `ここまでの測定：${S.log.length}回。故障していると考える部品と、故障の種類を選びます。`),
      h('label', { class: 'simc-field' }, h('span', null, '故障箇所'), h('select', { onchange: (ev) => { ansDraft.target = ev.target.value; ansDraft.type = ''; renderAnswer(); } },
        h('option', { value: '' }, '選んでください'),
        cands.map((x) => h('option', { value: x.id, selected: x.id === ansDraft.target }, `${x.id}：${x.label}`)))),
      h('label', { class: 'simc-field' }, h('span', null, '故障の種類'), h('select', { disabled: !e, onchange: (ev) => { ansDraft.type = ev.target.value; } },
        types.map((t) => h('option', { value: t, selected: t === ansDraft.type }, FAULT_TYPES[t].label)))),
      h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn primary', disabled: !(e && ansDraft.type), onclick: () => submitAnswer(ansDraft.target, ansDraft.type) }, '回答する')));
  }
  function renderResult({ ev }) {
    const verdict = ev.correct ? ['ok', '正解'] : ev.partial ? ['weak', '惜しい'] : ['ng', '不正解'];
    return h('div', { class: 'simc-result' },
      h('h3', { class: `verdict ${verdict[0]}` }, verdict[1]),
      ev.paragraphs.map((t) => h('p', null, t)),
      ev.key.length ? [h('h4', null, '決め手になる測定'), h('ul', null, ev.key.map((k) => h('li', null, k.text)))] : null,
      ev.conflicts.length ? [h('h4', null, 'あなたの推定と合わない測定'), h('ul', null, ev.conflicts.map((t) => h('li', null, t)))] : null,
      ev.suggest.length ? [h('h4', null, '区別するには'), h('ul', null, ev.suggest.map((t) => h('li', null, t)))] : null,
      ev.review.length ? [h('h4', null, `あなたの測定の振り返り（${ev.review.length}回）`), h('ul', { class: 'simc-review' }, ev.review.map((r) => h('li', { class: r.abnormal ? 'abn' : '' }, r.text, r.abnormal ? h('b', null, '　異常') : null,
        r.improper.length ? h('span', { class: 'improper' }, '　不適切な測定方法') : null, r.caution ? h('span', { class: 'improper' }, '　電源ONのまま抵抗測定') : null)))] : h('p', { class: 'small muted' }, '測定をせずに回答しました。測定して根拠を確かめる練習をしましょう。'),
      ev.improper ? h('div', { class: 'callout warning' }, h('b', null, '測定方法の注意'), h('p', null, '電圧がかかった部分での抵抗測定や、電流レンジを2点間にあてる測定は、実際にはテスターや回路を傷めるおそれがあります。')) : null,
      h('p', { class: 'small muted' }, `ヒントの使用：${S.hintsUsed}回。回路図に故障箇所と、各点の電位・電流の流れを表示できるようになりました。`),
      h('div', { class: 'btn-row' },
        btn('同じ問題をもう一度', () => startProblem(S.problem), 'btn'),
        btn('次の問題', () => {
          const i = c.problems.findIndex((p) => p.id === S.problem.id);
          const next = i >= 0 && i + 1 < c.problems.length ? c.problems[i + 1] : randomProblem(c);
          if (next) startProblem(next);
        }, 'btn primary'),
        btn('この故障を自由に調べる', () => { S.exploreFaults = S.problem.faults.map((f) => ({ ...f })); const sw = { ...S.st.switches }; setMode('explore'); S.st.switches = sw; recompute(); update(); }, 'btn')));
  }
  function renderLog() {
    const showNormal = (e) => canSeeNormal(e);
    fill(el.log, h('div', { class: 'simc-selhead' }, h('h3', null, `測定の記録（${S.log.length}件）`), S.log.length ? btn('消去', () => { S.log = []; S.reading = null; update(); }, 'btn small') : null),
      S.log.length ? h('ol', { class: 'simc-loglist', reversed: true }, [...S.log].reverse().slice(0, 30).map((e) => h('li', { class: (e.result?.flags || []).some((f) => f !== 'ohm-powered') || e.result?.valid === false ? 'improper' : '' },
        h('span', { class: 'what' }, describeMeasure(c, e), e.snapshot?.powerOff ? '（電源OFF）' : '', switchIds.length ? `［${switchIds.map((id) => `${id}:${e.snapshot?.switches?.[id] === 'on' ? 'ON' : 'OFF'}`).join(' ')}］` : ''),
        h('b', null, e.result?.display ?? '—'),
        showNormal(e) && e.normal ? h('span', { class: `small ${differs(e.result, e.normal) ? 'diff' : 'muted'}` }, `正常 ${e.normal.display}`) : null)))
        : h('p', { class: 'small muted' }, 'まだ測定していません。'));
  }
  function renderAbout() {
    fill(el.about, h('summary', null, 'この回路について・計算の前提'),
      h('p', null, c.description),
      c.goals?.length ? [h('h4', null, '学習のねらい'), h('ul', null, c.goals.map((g) => h('li', null, g)))] : null,
      h('h4', null, '計算の前提（教育用の簡略化）'),
      h('ul', { class: 'small' },
        h('li', null, '直流の定常状態だけを計算します。測定値は暗記用の固定値ではなく、回路の状態からオームの法則とキルヒホッフの法則で毎回計算します。'),
        h('li', null, 'ランプ・モータは一定の抵抗として扱います（実物のランプは点灯中と消灯中で抵抗が大きく変わり、モータは回転中に逆起電力が生じますが、ここでは省略）。'),
        h('li', null, 'テスターの仮定：電圧レンジの入力抵抗 10MΩ、電流レンジの上限 10A、抵抗レンジの試験電流 1mA。'),
        h('li', null, 'どこにもつながっていない点（浮遊節点）の電位は「不定」と表示します。テスターを当てると入力抵抗を通して電位が決まります。'),
        h('li', null, '部品の値・判定範囲はすべて仮想の値です。実車の回路・規定値ではありません。')),
      h('p', { class: 'small muted' }, `回路ID ${c.id}／改訂 ${c.revision}／計算エンジン ${ENGINE_VERSION}`));
  }

  recompute();
  update();
  return {
    destroy() { root.remove(); },
    /** テスト・デバッグ用 */
    _state: () => S,
  };
}
