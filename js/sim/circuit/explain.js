// 電気回路シミュレーター：演習の出題・判定・解説の生成
// 解説の数値はすべて、その場で回路を計算し直して求める（固定の答えを持たない）。
import { simulate, FAULT_TYPES, TYPE_LABEL, allowedFaults, faultable, GND } from './engine.js';
import { measureVoltage, measureResistance, measureCurrent, measureUnit, measureAmmeterAcross, normalState, differs, fmtV } from './meter.js';

export const faultKey = (f) => `${f.target}:${f.type}`;
export const faultLabel = (c, f) => `${elementName(c, f.target)} の${FAULT_TYPES[f.type]?.label || f.type}`;
export function elementName(c, id) {
  const e = c.elements.find((x) => x.id === id);
  if (!e) return id;
  return e.label || `${TYPE_LABEL[e.type] || e.type} ${e.id}`;
}
export function pointName(c, id) {
  if (id === GND) return 'ボディアース';
  return `${id}点`;
}

const FAULT_TEXT = {
  open: '断線すると、その先に電流が流れなくなります。断線箇所より電源側は電源電圧のまま、アース側は0V付近になります。断線箇所の両端を測ると、テスターを通して回路がつながるため、ほぼ電源電圧が現れます。',
  short: '部品の両端が短絡すると、電流が短絡部を通るため部品に電圧がかからず動作しません。回路全体の抵抗が小さくなるので、他の部分の電流・電圧降下は大きくなります。',
  groundShort: '配線の被覆が傷んでボディに触れると（アース短絡）、負荷を通らずに電流が流れます。電源側の配線なら大電流でヒューズが切れ、アース側制御回路のスイッチ手前なら、スイッチを通らずにアースへ流れて負荷が止まらなくなります。電源を切ってからアースとの間の抵抗を測ると、0Ω付近になります。',
  powerShort: '配線が別の電源線に触れると（電源短絡）、スイッチと関係なく電圧がかかったり、本来より高い電圧が現れたりします。',
  highR: '配線や部品の抵抗が増えると、その部分で電圧降下が起き、負荷にかかる電圧が下がります。電流を流した状態で各部の両端の電圧（電圧降下）を測ると見つけられます。電源を切った抵抗測定では、わずかな抵抗の増加を見落としやすいので注意します。',
  contactPoor: 'コネクタ・端子の接触不良は、抵抗増大と同じく電圧降下として現れます。正常なコネクタの両端の電圧は、電流が流れていてもほぼ0Vです。',
  switchStuckOpen: 'スイッチを入れても接点が閉じないため、スイッチの入口には電圧があり、出口側には電圧が来ません。スイッチONの状態で、スイッチの両端に大きな電圧が現れます。',
  switchStuckClosed: 'スイッチを切っても接点が閉じたままなので、負荷が止まりません。スイッチOFFでも、スイッチの両端の電圧が0Vのままです。',
  switchHighR: '接点が焼けたり汚れたりすると、スイッチONでもスイッチの両端に電圧降下が出ます。',
  relayCoilOpen: 'コイルが断線すると、コイルの両端に電圧がかかっていても電流が流れず、接点が閉じません（作動音もしません）。リレー単体でコイルの抵抗を測ると OL になります。',
  relayStuckOpen: 'コイルは働いていても接点が閉じないため、接点の入口には電圧があり、出口側には電圧が来ません。',
  relayWelded: '接点が溶着すると、コイルに電流が流れていなくても負荷が動き続けます。リレー単体で、コイルに電圧を加えていない状態でも接点が導通します。',
};
export const faultText = (type) => FAULT_TEXT[type] || '';

/** 操作できるスイッチの ON/OFF の全組み合わせ（最大 16 通り） */
export function switchCombos(c) {
  const ids = c.elements.filter((e) => e.type === 'switch' && e.controllable !== false).map((e) => e.id).slice(0, 4);
  const out = [];
  for (let m = 0; m < 1 << ids.length; m++) {
    const sw = {};
    ids.forEach((id, i) => { sw[id] = m & (1 << i) ? 'on' : 'off'; });
    out.push(sw);
  }
  return out;
}

/** 目で見て分かる状態（ランプ・モータ・リレー作動音・ヒューズ・ECU判定）の一覧 */
export function observe(c, state) {
  const r = simulate(c, state);
  if (!r.ok) return { ok: false, items: [], error: r.error };
  const items = [
    ...r.loads.filter((l) => l.type !== 'regulator').map((l) => ({ id: l.id, label: l.label, status: l.status, level: l.level })),
    ...r.monitors.map((m) => ({ id: m.id, label: m.label, status: m.status, level: m.level, V: m.V })),
  ];
  return { ok: true, items, result: r };
}

/** 正常時と故障時で、目で見て分かる状態に違いがあるか（スイッチの全組み合わせで調べる） */
export function symptomDiff(c, faults, sensors = {}) {
  const diffs = [];
  for (const sw of switchCombos(c)) {
    const n = observe(c, { switches: sw, sensors });
    const f = observe(c, { switches: sw, sensors, faults });
    if (!f.ok) { diffs.push({ switches: sw, error: f.error }); continue; }
    for (const it of f.items) {
      const ni = n.items.find((x) => x.id === it.id);
      if (ni && ni.status !== it.status) diffs.push({ switches: sw, id: it.id, label: it.label, normal: ni.status, fault: it.status });
    }
  }
  return diffs;
}
export function describeSwitches(c, sw) {
  return Object.entries(sw).map(([id, v]) => `${elementName(c, id)}${v === 'on' ? 'ON' : 'OFF'}`).join('・') || '通常の状態';
}
export function symptomText(c, diffs) {
  const bySw = new Map();
  for (const d of diffs) {
    if (d.error) continue;
    const k = JSON.stringify(d.switches);
    if (!bySw.has(k)) bySw.set(k, { sw: d.switches, list: [] });
    bySw.get(k).list.push(`${d.label}が「${d.fault}」（正常なら「${d.normal}」）`);
  }
  return [...bySw.values()].map((g) => `${describeSwitches(c, g.sw)}のとき：${g.list.join('、')}`);
}

/** 設定できる故障の候補（部品×故障の種類） */
export function faultCandidates(c) {
  const out = [];
  for (const e of c.elements) for (const type of allowedFaults(e)) out.push({ target: e.id, type });
  return out;
}

/** ランダムに出題する（目で見て分かる症状が出る故障だけ） */
export function randomProblem(c, rand = Math.random) {
  const cands = faultCandidates(c).filter((f) => symptomDiff(c, [f]).some((d) => !d.error));
  if (!cands.length) return null;
  const f = cands[Math.floor(rand() * cands.length)];
  const diffs = symptomDiff(c, [f]).filter((d) => !d.error);
  const setupSw = diffs[0].switches;
  return {
    id: `${c.id}-R-${f.target}-${f.type}`, title: 'ランダム出題', random: true, faults: [f], setup: { switches: setupSw },
    symptom: `${symptomText(c, diffs.filter((d) => JSON.stringify(d.switches) === JSON.stringify(setupSw)))[0]}。`,
    hint: '症状の出ている部分を電源側から順に測り、正常なら何Vになるはずかを考えよう。',
  };
}

/** 全ノードの電圧（アース基準）と目で見て分かる状態を、スイッチの全組み合わせで比べて同じなら「電気的に区別できない」 */
export function equivalent(c, fa, fb, sensors = {}) {
  const nodes = c.nodes.map((n) => n.id);
  for (const sw of switchCombos(c)) {
    for (const powerOff of [false, true]) {
      const sa = { switches: sw, sensors, faults: fa, powerOff }, sb = { switches: sw, sensors, faults: fb, powerOff };
      if (!powerOff) {
        const oa = observe(c, sa), ob = observe(c, sb);
        if (oa.ok !== ob.ok) return false;
        if (oa.items.map((i) => i.status).join() !== ob.items.map((i) => i.status).join()) return false;
        for (const n of nodes) if (differs(measureVoltage(c, sa, n), measureVoltage(c, sb, n))) return false;
      } else {
        for (const n of nodes) if (differs(measureResistance(c, sa, n, GND), measureResistance(c, sb, n, GND))) return false;
      }
    }
  }
  return true;
}

/** 候補となる測定（アース基準の電圧・各部品の両端電圧・電源OFFでのアースとの抵抗） */
function candidateMeasures(c, sw) {
  const list = [];
  for (const n of c.nodes) list.push({ kind: 'V', red: n.id, black: GND, sw });
  for (const e of c.elements) {
    if (e.type === 'ground') continue;
    if (e.type === 'relay') { list.push({ kind: 'V', red: e.a, black: e.b, sw }); list.push({ kind: 'V', red: e.ca, black: e.cb, sw }); }
    else list.push({ kind: 'V', red: e.a, black: e.b, sw });
  }
  for (const n of c.nodes) list.push({ kind: 'R', red: n.id, black: GND, sw, powerOff: true });
  return list;
}
function runMeasure(c, st, m) {
  switch (m.kind) {
    case 'V': return measureVoltage(c, st, m.red, m.black);
    case 'R': return measureResistance(c, st, m.red, m.black);
    case 'A': return measureCurrent(c, st, m.target);
    case 'R-unit': return measureUnit(c, st, m.target, { coilVolts: m.coilVolts });
    case 'A-across': return measureAmmeterAcross(c, st, m.red, m.black);
    default: return null;
  }
}
export function describeMeasure(c, m) {
  if (m.kind === 'V') return m.black === GND ? `${pointName(c, m.red)}の電圧（アース基準）` : `${pointName(c, m.red)}–${pointName(c, m.black)}間の電圧`;
  if (m.kind === 'R') return `${pointName(c, m.red)}–${pointName(c, m.black)}間の抵抗`;
  if (m.kind === 'A') return `${elementName(c, m.target.split(':')[0])}${m.target.includes(':coil') ? '（コイル側）' : m.target.includes(':contact') ? '（接点側）' : ''}の電流`;
  if (m.kind === 'R-unit') return `${elementName(c, m.target.split(':')[0])}${m.target.includes(':coil') ? '（コイル）' : m.target.includes(':contact') ? `（接点・コイル${m.coilVolts ? `${m.coilVolts}V印加` : '電圧なし'}）` : ''}の単体抵抗`;
  if (m.kind === 'A-across') return `${pointName(c, m.red)}–${pointName(c, m.black)}間に電流レンジをあてた`;
  return '';
}

/** 故障 fa と fb（[] なら正常）を区別できる測定を、差の大きい順に返す */
export function discriminating(c, fa, fb, setupSw, sensors = {}, limit = 3) {
  const out = [];
  const combos = [setupSw, ...switchCombos(c).filter((s) => JSON.stringify(s) !== JSON.stringify(setupSw))];
  for (const sw of combos) {
    for (const m of candidateMeasures(c, sw)) {
      const sa = { switches: sw, sensors, faults: fa, powerOff: !!m.powerOff };
      const sb = { switches: sw, sensors, faults: fb, powerOff: !!m.powerOff };
      const va = runMeasure(c, sa, m), vb = runMeasure(c, sb, m);
      if (differs(va, vb)) {
        const score = m.kind === 'V' ? Math.abs((va.value ?? 0) - (vb.value ?? 0)) : 0.8;
        out.push({ m, a: va, b: vb, score: score + (sw === setupSw ? 100 : 0) });
      }
    }
    if (out.length >= limit * 3) break;
  }
  out.sort((x, y) => y.score - x.score);
  return out.slice(0, limit);
}

/**
 * 回答を判定し、解説を作る。
 * @param log 測定記録 [{kind, red, black, target, coilVolts, snapshot:{switches, sensors, powerOff}, result}]
 */
export function evaluate(c, problem, answer, log = []) {
  const truth = problem.faults;
  const ansF = [{ target: answer.target, type: answer.type, value: truth[0]?.target === answer.target ? truth[0].value : undefined }];
  const sensors = problem.setup?.sensors || {};
  const exact = truth.length === 1 && truth[0].target === answer.target && truth[0].type === answer.type;
  const equiv = !exact && equivalent(c, truth, ansF, sensors);
  const correct = exact || equiv;
  const sameGroup = truth.some((f) => FAULT_TYPES[f.type]?.group === FAULT_TYPES[answer.type]?.group);
  const partial = !correct && (truth.some((f) => f.target === answer.target) || sameGroup && equivalentLocation(c, truth, answer));

  const paras = [];
  const truthLabel = truth.map((f) => faultLabel(c, f)).join('、');
  if (exact) paras.push(`正解です。故障は「${truthLabel}」でした。`);
  else if (equiv) paras.push(`正解です。設定された故障は「${truthLabel}」ですが、あなたの回答「${faultLabel(c, ansF[0])}」とは、この回路のどの点を測っても区別できない（電気的に同じ）ため正解としました。実車では、コネクタを外すなどして範囲を絞り込み、場所を特定します。`);
  else if (partial) paras.push(`惜しい答えです。故障は「${truthLabel}」でした。あなたの回答は「${faultLabel(c, ansF[0])}」です。`);
  else paras.push(`不正解です。故障は「${truthLabel}」でした。あなたの回答は「${faultLabel(c, ansF[0])}」です。`);
  for (const f of truth) paras.push(faultText(f.type));

  // 決め手になる測定（正常な回路と比べて違いが出る測定）
  const setupSw = problem.setup?.switches || {};
  const key = discriminating(c, truth, [], setupSw, sensors, 3).map((d) => ({
    text: `${describeSwitches(c, d.m.sw)}${d.m.powerOff ? '・電源OFF' : ''}で ${describeMeasure(c, d.m)}：正常なら ${d.b.display}、今回は ${d.a.display}`, m: d.m,
  }));

  // あなたの測定の振り返り
  const review = log.map((e) => {
    const flags = e.result?.flags || [];
    return { text: `${describeMeasure(c, e)}：${e.result?.display ?? '—'}（正常時 ${e.normal?.display ?? '—'}）`, abnormal: differs(e.result, e.normal), improper: flags.filter((x) => x !== 'ohm-powered'), caution: flags.includes('ohm-powered') };
  });

  // 誤答のとき：あなたの推定と矛盾する測定
  const conflicts = [];
  let suggest = [];
  if (!correct) {
    for (const e of log) {
      const st = { ...e.snapshot, faults: ansF };
      const hyp = runMeasure(c, st, e);
      if (hyp && differs(hyp, e.result)) conflicts.push(`${describeMeasure(c, e)}は、あなたの推定どおりなら ${hyp.display} になるはずですが、実際は ${e.result.display} でした。`);
    }
    if (!conflicts.length) {
      suggest = discriminating(c, truth, ansF, setupSw, sensors, 2).map((d) => `${describeSwitches(c, d.m.sw)}${d.m.powerOff ? '・電源OFF' : ''}で ${describeMeasure(c, d.m)}を測ると、あなたの推定なら ${d.b.display}、実際は ${d.a.display} となり区別できます。`);
    }
  }
  const improper = review.filter((r) => r.improper.length).length;
  const cautions = review.filter((r) => r.caution).length;
  return { correct, exact, equivalent: equiv, partial, truthLabel, paragraphs: paras.filter(Boolean), key, review, conflicts, suggest, improper, cautions };
}

function equivalentLocation(c, truth, answer) {
  return truth.some((f) => f.target === answer.target);
}

/** 自由操作モード用：測定結果について短い解説を返す */
export function commentOn(c, state, m, result, normal) {
  const out = [];
  if (!result?.ok) return result?.error?.message ? [result.error.message] : [];
  if (result.message) out.push(result.message);
  if (m.kind === 'V' && normal?.ok && differs(result, normal)) out.push(`正常な回路なら ${normal.display} になる測定です。差があるので、この付近に原因がある可能性があります。`);
  if (m.kind === 'V' && m.black !== GND && result.ok && Math.abs(result.value) < 0.2 && normal?.ok && !differs(result, normal)) out.push('2点間の電圧がほぼ0Vなので、この区間での電圧降下はほとんどありません。');
  if (m.kind === 'R' && result.valid && result.continuity) out.push('導通あり（ほぼ0Ω）です。');
  if (m.kind === 'R' && result.display === 'OL') out.push('OL：測定範囲を超える高抵抗、つまり導通なし（つながっていない）です。');
  return out;
}

export { runMeasure };
export const _internal = { candidateMeasures, fmtV };
