// 電気回路シミュレーター：仮想テスター（電圧・電流・抵抗／導通）
// テスター自体の入力抵抗・内部抵抗・試験電流を回路に加えて計算するため、
// 断線部の両端に電源電圧が現れる、通電中は抵抗が正しく測れない、といった現象が計算から自然に出る。
import { simulate, expand, solveNetwork, vdiff, normState, plainState, METER, GND } from './engine.js';

export function fmtV(v) {
  if (v == null || !isFinite(v)) return '—';
  const r = Math.abs(v) < 0.005 ? 0 : v;
  return `${r.toFixed(Math.abs(r) >= 100 ? 1 : 2)} V`;
}
export function fmtA(i) {
  if (i == null || !isFinite(i)) return '—';
  const a = Math.abs(i);
  if (a < 0.0005) return '0.000 A';
  if (a < 1) return `${(a * 1000).toFixed(a < 0.01 ? 2 : 1)} mA`;
  return `${a.toFixed(a >= 100 ? 0 : 2)} A`;
}
export function fmtOhm(r) {
  if (r == null || !isFinite(r) || r > METER.ohmMax) return 'OL';
  const a = Math.abs(r);
  if (a < 0.05) return `${Math.max(0, r).toFixed(2)} Ω`;
  if (a < 1000) return `${r.toFixed(a < 10 ? 2 : 1)} Ω`;
  if (a < 1e6) return `${(r / 1000).toFixed(a < 1e4 ? 3 : 2)} kΩ`;
  return `${(r / 1e6).toFixed(2)} MΩ`;
}

/** 故障をすべて取り除いた「正常な回路」の状態（スイッチ・センサ・電源の操作は同じ） */
export function normalState(state) {
  return { switches: { ...(state.switches || {}) }, sensors: { ...(state.sensors || {}) }, powerOff: !!state.powerOff, faults: [], blown: [], relays: {}, regs: {} };
}

/** 電圧測定（赤プローブ red、黒プローブ black） */
export function measureVoltage(c, state, red, black = GND) {
  const base = { kind: 'V', red, black };
  if (red === black) return { ...base, ok: true, value: 0, display: fmtV(0) };
  const r = simulate(c, state, { extra: [{ id: 'meter:V', owner: 'meter', part: 'V', a: red, b: black, kind: 'R', G: 1 / METER.voltInput }] });
  if (!r.ok) return { ...base, ok: false, error: r.error, display: '計算不能' };
  const v = vdiff(r.raw, red, black);
  return { ...base, ok: true, value: v, display: fmtV(v) };
}

/** 電流測定（部品と直列にテスターを入れる。key は部品ID、リレーは K1:coil / K1:contact） */
export function measureCurrent(c, state, key) {
  const base = { kind: 'A', target: key };
  const r = simulate(c, state);
  if (!r.ok) return { ...base, ok: false, error: r.error, display: '計算不能' };
  const p = r.parts[key];
  if (!p) return { ...base, ok: false, error: { code: 'no-part', message: 'この部品の電流は測れません。' }, display: '—' };
  const i = p.I;
  if (Math.abs(i) > METER.ammeterMaxA) {
    return { ...base, ok: true, value: i, over: true, display: 'OL', flags: ['ammeter-over'],
      message: `電流が ${METER.ammeterMaxA} A レンジを超えています（約 ${Math.abs(i).toFixed(0)} A）。実際にはテスターのヒューズが切れるおそれがあります。` };
  }
  return { ...base, ok: true, value: i, display: fmtA(i), dir: i >= 0 ? 'ab' : 'ba' };
}

/** 誤った使い方：電流レンジのまま2点間にあてた場合（テスター内部抵抗が並列に入る） */
export function measureAmmeterAcross(c, state, a, b) {
  const base = { kind: 'A-across', red: a, black: b, flags: ['improper-ammeter'] };
  if (a === b) return { ...base, ok: true, value: 0, display: fmtA(0) };
  const r = simulate(c, state, { extra: [{ id: 'meter:A', owner: 'meter', part: 'A', a, b, kind: 'R', G: 1 / METER.ammeterShunt }] });
  if (!r.ok) return { ...base, ok: false, error: r.error, display: '計算不能' };
  const i = r.I['meter:A'];
  const blownByMeter = r.events.filter((e) => e.type === 'fuse-blown').map((e) => e.id);
  const over = Math.abs(i) > METER.ammeterMaxA;
  return { ...base, ok: true, value: i, over, display: over ? 'OL' : fmtA(i), blownByMeter,
    message: '電流レンジのテスターは内部抵抗がとても小さいため、2点間にあてるとその2点を短絡したことになります。電流は必ず回路を切り離して直列に入れて測ります。'
      + (over ? ` 今回は約 ${Math.abs(i).toFixed(0)} A が流れ、テスターのヒューズが切れるおそれがあります。` : '')
      + (blownByMeter.length ? ` 回路のヒューズ（${blownByMeter.join('・')}）も切れる電流です。` : '') };
}

/**
 * 抵抗・導通測定（回路に付けたまま2点間を測る）
 * テスターから試験電流を流し、端子電圧÷試験電流を表示する。端子間に電圧があれば正しく測れない。
 */
export function measureResistance(c, state, a, b) {
  const base = { kind: 'R', red: a, black: b };
  const settled = simulate(c, state);
  const st = settled.state || normState(c, state);
  const ex = expand(c, st);
  // 測定端子間がつながっているか（開放以外の要素で）
  const par = new Map(ex.nodes.map((n) => [n, n]));
  const find = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  for (const p of ex.prims) if (p.kind !== 'O' && p.kind !== 'I') { const x = find(p.a), y = find(p.b); if (x !== y) par.set(y, x); }
  const powered = ex.prims.some((p) => p.kind === 'V' && find(p.a) === find(a));
  const flags = powered ? ['ohm-powered'] : [];
  if (a === b) return { ...base, ok: true, value: 0, display: fmtOhm(0), flags };
  if (find(a) !== find(b)) return { ...base, ok: true, value: Infinity, display: 'OL', continuity: false, flags };
  const r0 = solveNetwork(ex.nodes, ex.prims);
  if (!r0.ok) return { ...base, ok: false, error: r0.error, display: '計算不能', flags };
  const voc = vdiff(r0, a, b) ?? 0;
  if (Math.abs(voc) > METER.ohmVoltLimit) {
    return { ...base, ok: true, valid: false, value: null, voc, display: '測定不可', flags: [...flags, 'ohm-voltage'],
      message: `測定する2点間に約 ${fmtV(Math.abs(voc))} の電圧がかかっています。電圧がかかった状態では抵抗は正しく測れず、テスターを傷めるおそれがあります。電源を切る（バッテリー端子を外す・ヒューズを抜く）か、部品を外して測定します。` };
  }
  const r1 = solveNetwork(ex.nodes, [...ex.prims, { id: 'meter:I', owner: 'meter', part: 'I', a, b, kind: 'I', I: METER.ohmTestCurrent }]);
  if (!r1.ok) return { ...base, ok: false, error: r1.error, display: '計算不能', flags };
  const ohm = (vdiff(r1, a, b) ?? 0) / METER.ohmTestCurrent;
  const res = { ...base, ok: true, valid: true, value: ohm, display: fmtOhm(ohm), continuity: ohm < 1, flags };
  if (powered) res.message = '電源がつながったまま測定しました。今回は2点間に電圧がなかったため値は出ていますが、電源の内部を通る経路も含んだ値になります。抵抗測定は電源を切ってから行うのが原則です。';
  return res;
}

/** 部品単体の抵抗（回路から外して測定）。リレー接点は coilVolts でコイルに加える電圧を指定 */
export function measureUnit(c, state, key, { coilVolts = 0 } = {}) {
  const [id, part] = key.split(':');
  const e = c.elements.find((x) => x.id === id);
  const base = { kind: 'R-unit', target: key, coilVolts };
  if (!e) return { ...base, ok: false, display: '—' };
  const ends = part === 'contact' ? [e.ca, e.cb] : [e.a, e.b];
  const mini = { ...c, nodes: [...new Set(ends)].map((nid) => ({ id: nid, x: 0, y: 0 })), elements: [{ ...e }], monitors: [] };
  const st0 = normState(c, state);
  const faults = st0.faults.filter((f) => f.target === id && f.type !== 'groundShort' && f.type !== 'powerShort');
  let energized = false;
  if (e.type === 'relay' && coilVolts > 0) {
    const coilOpen = faults.some((f) => f.type === 'relayCoilOpen');
    energized = !coilOpen && coilVolts >= e.pickup;
  }
  const st = { ...plainState(st0), faults, relays: { [id]: energized }, blown: st0.blown.has(id) ? [id] : [], powerOff: true };
  const ex = expand(mini, normState(mini, st));
  const prims = ex.prims.filter((p) => (part ? p.part === part || (part === 'coil' && p.part === 'fault') : p.part !== 'coil' && p.part !== 'contact'));
  const [a, b] = ends;
  const par = new Map(ex.nodes.map((n) => [n, n]));
  const find = (x) => { while (par.get(x) !== x) x = par.get(x); return x; };
  for (const p of prims) if (p.kind !== 'O') { const x = find(p.a), y = find(p.b); if (x !== y) par.set(y, x); }
  if (find(a) !== find(b)) return { ...base, ok: true, value: Infinity, display: 'OL', continuity: false };
  const r1 = solveNetwork(ex.nodes, [...prims, { id: 'meter:I', owner: 'meter', part: 'I', a, b, kind: 'I', I: METER.ohmTestCurrent }]);
  if (!r1.ok) return { ...base, ok: false, error: r1.error, display: '計算不能' };
  const ohm = (vdiff(r1, a, b) ?? 0) / METER.ohmTestCurrent;
  return { ...base, ok: true, value: ohm, display: fmtOhm(ohm), continuity: ohm < 1 };
}

/** 測定の種類に応じて、正常な回路で同じ測定をした値を求める */
export function measureNormal(c, state, m) {
  const ns = normalState(state);
  switch (m.kind) {
    case 'V': return measureVoltage(c, ns, m.red, m.black);
    case 'A': return measureCurrent(c, ns, m.target);
    case 'A-across': return measureAmmeterAcross(c, ns, m.red, m.black);
    case 'R': return measureResistance(c, ns, m.red, m.black);
    case 'R-unit': return measureUnit(c, ns, m.target, { coilVolts: m.coilVolts });
    default: return null;
  }
}

/** 2つの測定値が「異なる」と判断できるか（テスターの分解能と誤差を考慮した学習用の目安） */
export function differs(m, n) {
  if (!m || !n || !m.ok || !n.ok) return false;
  if (m.valid === false || n.valid === false) return m.valid !== n.valid;
  const a = m.value, b = n.value;
  if (m.kind === 'R' || m.kind === 'R-unit') {
    const ia = !isFinite(a) || a > METER.ohmMax, ib = !isFinite(b) || b > METER.ohmMax;
    if (ia || ib) return ia !== ib;
    return Math.abs(a - b) > Math.max(0.5, 0.1 * Math.max(Math.abs(a), Math.abs(b)));
  }
  if (m.over || n.over) return !!m.over !== !!n.over;
  if (m.kind === 'V') return Math.abs(a - b) > Math.max(0.2, 0.05 * Math.max(Math.abs(a), Math.abs(b)));
  return Math.abs(Math.abs(a) - Math.abs(b)) > Math.max(0.02, 0.05 * Math.max(Math.abs(a), Math.abs(b)));
}
