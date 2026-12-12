// 電気回路シミュレーター：計算エンジン（DOM 非依存。ブラウザと Node の両方で動く）
//
// 対象は「教育用の仮想回路」の直流定常状態のみ。実車固有の回路・値は扱わない。
// 計算方法：修正節点解析（MNA）。抵抗 0 の要素（配線・閉じた接点など）は節点を統合して扱い、
// その電流は統合した節点内のキルヒホッフの法則から後で求める。
//
// 主な状態の扱い
// - 浮遊節点：どの電源・アースともつながらない節点。電位は「不定」として null を返す。
// - 理想短絡：抵抗 0 の要素。内部抵抗 0 の電源が抵抗 0 で短絡された場合は「計算不能」を返す。
// - ヒューズ：定格を超える電流で溶断（以後は開放）。
// - リレー：コイル電圧が吸引電圧以上で ON、開放電圧未満で OFF（ヒステリシスあり）。状態が定まらない場合は打ち切る。
// - 定電圧電源（センサ用 5V 等）：供給電圧が最低電圧以上のときだけ出力する。

export const ENGINE_VERSION = '1.0.0';
export const GND = 'GND';

/** テスターの仮想特性（教育用の代表的な値） */
export const METER = {
  voltInput: 10e6,     // 電圧測定時の入力抵抗 [Ω]
  ammeterShunt: 0.05,  // 電流レンジの内部抵抗 [Ω]
  ammeterMaxA: 10,     // 電流レンジの上限 [A]
  ohmTestCurrent: 1e-3,// 抵抗測定の試験電流 [A]
  ohmMax: 40e6,        // これを超えたら OL [Ω]
  ohmVoltLimit: 0.02,  // 抵抗測定時、端子間にこれ以上の電圧があれば「電圧あり」 [V]
};

/** 故障の種類 */
export const FAULT_TYPES = {
  open:              { label: '断線', group: '断線' },
  short:             { label: '短絡（部品の両端が短絡）', group: '短絡' },
  groundShort:       { label: 'アース短絡（ボディに接触）', group: 'アース短絡' },
  powerShort:        { label: '電源短絡（電源線に接触）', group: '電源短絡' },
  highR:             { label: '抵抗増大', group: '抵抗増大', hasValue: true },
  contactPoor:       { label: '接触不良（端子の接触抵抗）', group: '接触不良', hasValue: true },
  switchStuckOpen:   { label: 'スイッチ不良（ONでも導通しない）', group: 'スイッチ不良' },
  switchStuckClosed: { label: 'スイッチ不良（OFFでも導通したまま）', group: 'スイッチ不良' },
  switchHighR:       { label: 'スイッチ不良（接点の抵抗増大）', group: 'スイッチ不良', hasValue: true },
  relayCoilOpen:     { label: 'リレー不良（コイル断線）', group: 'リレー不良' },
  relayStuckOpen:    { label: 'リレー不良（接点が閉じない）', group: 'リレー不良' },
  relayWelded:       { label: 'リレー不良（接点の溶着）', group: 'リレー不良' },
};

/** 部品の種類ごとに設定できる故障 */
export const ALLOWED_FAULTS = {
  wire: ['open', 'groundShort', 'powerShort', 'highR'],
  ground: ['open', 'highR'],
  connector: ['contactPoor', 'open'],
  fuse: ['open'],
  resistor: ['open', 'short', 'highR'],
  lamp: ['open', 'short'],
  motor: ['open', 'short'],
  sensor: ['open', 'short'],
  switch: ['switchStuckOpen', 'switchStuckClosed', 'switchHighR'],
  relay: ['relayCoilOpen', 'relayStuckOpen', 'relayWelded'],
  battery: [], regulator: [],
};

export const TYPE_LABEL = {
  battery: 'バッテリー', regulator: '定電圧電源', fuse: 'ヒューズ', wire: '配線', ground: 'アース線',
  connector: 'コネクタ', switch: 'スイッチ', resistor: '抵抗', lamp: 'ランプ', motor: 'モータ',
  sensor: 'センサ', relay: 'リレー',
};

export const DEFAULT_FAULT_R = { highR: 3, contactPoor: 5, switchHighR: 4 };

/** 故障を設定できる部品か */
export function faultable(e) {
  return e.faultable !== false && !e.internal && (ALLOWED_FAULTS[e.type] || []).length > 0;
}
export function allowedFaults(e) { return faultable(e) ? ALLOWED_FAULTS[e.type] : []; }

// ---------------------------------------------------------------------------
// 状態
// ---------------------------------------------------------------------------
/** 回路の操作状態を正規化する（呼び出し側のオブジェクトは変更しない） */
export function normState(c, s = {}) {
  const switches = {}, sensors = {};
  for (const e of c.elements) {
    if (e.type === 'switch') switches[e.id] = (s.switches?.[e.id] ?? e.state ?? 'off') === 'on' ? 'on' : 'off';
    if (e.type === 'sensor') sensors[e.id] = s.sensors?.[e.id] ?? e.default ?? e.R;
  }
  return {
    switches, sensors,
    faults: (s.faults || []).map((f) => ({ ...f })),
    blown: new Set(s.blown || []),
    relays: { ...(s.relays || {}) },
    regs: { ...(s.regs || {}) },
    powerOff: !!s.powerOff,
  };
}
/** 保存・比較用に状態を素のオブジェクトへ */
export function plainState(st) {
  return { switches: { ...st.switches }, sensors: { ...st.sensors }, faults: st.faults.map((f) => ({ ...f })), blown: [...st.blown], relays: { ...st.relays }, regs: { ...st.regs }, powerOff: st.powerOff };
}

// ---------------------------------------------------------------------------
// 回路 → 基本要素（R:抵抗 S:抵抗0 O:開放 V:電圧源 I:電流源）
// ---------------------------------------------------------------------------
export function expand(c, st, extra = []) {
  const prims = [];
  const nodes = [GND, ...c.nodes.map((n) => n.id)];
  const faults = new Map(st.faults.map((f) => [f.target, f]));
  const add = (owner, part, a, b, kind, more) => prims.push({ id: `${owner}:${part}`, owner, part, a, b, kind, ...more });
  const R = (owner, part, a, b, ohm) => {
    if (!(ohm > 0)) add(owner, part, a, b, 'S');
    else add(owner, part, a, b, 'R', { G: 1 / ohm });
  };
  const faultValue = (f) => (f.value > 0 ? f.value : c.faultDefaults?.[f.type] ?? DEFAULT_FAULT_R[f.type] ?? 3);

  for (const e of c.elements) {
    const f = faults.get(e.id);
    const ft = f?.type;
    switch (e.type) {
      case 'battery':
        if (st.powerOff) add(e.id, 'main', e.a, e.b, 'O');
        else add(e.id, 'main', e.a, e.b, 'V', { V: e.V, r: e.r ?? 0 });
        break;
      case 'regulator':
        if (st.regs[e.id]) add(e.id, 'main', e.a, e.b, 'V', { V: e.V, r: e.r ?? 0 });
        else add(e.id, 'main', e.a, e.b, 'O');
        break;
      case 'wire': case 'ground': case 'connector': case 'fuse': {
        if (e.type === 'fuse' && st.blown.has(e.id)) { add(e.id, 'main', e.a, e.b, 'O'); break; }
        const base = e.R ?? 0;
        if (ft === 'open') add(e.id, 'main', e.a, e.b, 'O');
        else if (ft === 'highR' || ft === 'contactPoor') R(e.id, 'main', e.a, e.b, base + faultValue(f));
        else if (ft === 'groundShort' || ft === 'powerShort') {
          const m = `${e.id}~m`; nodes.push(m);
          R(e.id, 'main', e.a, m, base / 2);
          R(e.id, 'b', m, e.b, base / 2);
          const to = ft === 'groundShort' ? GND : c.powerNode;
          R(e.id, 'fault', m, to, f.value > 0 ? f.value : 0);
        } else R(e.id, 'main', e.a, e.b, base);
        break;
      }
      case 'resistor': case 'lamp': case 'motor': case 'sensor': {
        const ohm = e.type === 'sensor' ? Number(st.sensors[e.id]) : e.R;
        if (ft === 'open') add(e.id, 'main', e.a, e.b, 'O');
        else {
          R(e.id, 'main', e.a, e.b, ft === 'highR' ? ohm + faultValue(f) : ohm);
          if (ft === 'short') R(e.id, 'fault', e.a, e.b, f.value > 0 ? f.value : 0);
        }
        break;
      }
      case 'switch': {
        let closed = st.switches[e.id] === 'on';
        if (ft === 'switchStuckOpen') closed = false;
        if (ft === 'switchStuckClosed') closed = true;
        if (!closed) add(e.id, 'main', e.a, e.b, 'O');
        else R(e.id, 'main', e.a, e.b, (e.R ?? 0) + (ft === 'switchHighR' ? faultValue(f) : 0));
        break;
      }
      case 'relay': {
        if (ft === 'relayCoilOpen') add(e.id, 'coil', e.a, e.b, 'O');
        else R(e.id, 'coil', e.a, e.b, e.R);
        const energized = !!st.relays[e.id];
        let closed = e.nc ? !energized : energized;
        if (ft === 'relayStuckOpen') closed = false;
        if (ft === 'relayWelded') closed = true;
        if (closed) R(e.id, 'contact', e.ca, e.cb, e.contactR ?? 0);
        else add(e.id, 'contact', e.ca, e.cb, 'O');
        break;
      }
      default:
        throw new Error(`未対応の部品種類: ${e.type}（${e.id}）`);
    }
  }
  for (const x of extra) prims.push({ ...x });
  return { prims, nodes };
}

// ---------------------------------------------------------------------------
// 線形回路の求解
// ---------------------------------------------------------------------------
/**
 * @param {string[]} nodeIds 節点（GND を含む）
 * @param {object[]} prims 基本要素
 * @returns {{ok:true, V:Object<string,number|null>, rel:Object<string,number>, comp:Object<string,number>, floating:Object<string,boolean>, I:Object<string,number>, idealLoop:boolean, supernode:Object<string,number>} | {ok:false, error:{code:string,message:string}}}
 *   V: アース基準の電位（浮遊節点は null）
 *   rel: 各連結成分の基準節点に対する電位（浮遊成分内の電位差の計算用）
 *   comp: 連結成分の番号（同じ番号どうしなら電位差が定まる）
 */
export function solveNetwork(nodeIds, prims, ground = GND) {
  const idx = new Map(nodeIds.map((n, i) => [n, i]));
  for (const p of prims) for (const n of [p.a, p.b]) if (!idx.has(n)) throw new Error(`未定義の節点 ${n}（${p.id}）`);
  const N = nodeIds.length;

  // 1) 抵抗 0 の要素で節点を統合（素集合）
  const par = Array.from({ length: N }, (_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (const p of prims) if (p.kind === 'S') { const x = find(idx.get(p.a)), y = find(idx.get(p.b)); if (x !== y) par[y] = x; }

  for (const p of prims) {
    if (p.kind === 'V' && !(p.r > 0) && find(idx.get(p.a)) === find(idx.get(p.b)) && p.V !== 0) {
      return { ok: false, error: { code: 'ideal-source-shorted', message: `内部抵抗0の電源（${p.owner}）が抵抗0で短絡されており、電流が無限大になるため計算できません。` } };
    }
  }
  const snMap = new Map(); const snOf = new Array(N);
  for (let i = 0; i < N; i++) { const r = find(i); if (!snMap.has(r)) snMap.set(r, snMap.size); snOf[i] = snMap.get(r); }
  const M = snMap.size;
  const sn = (n) => snOf[idx.get(n)];

  // 2) 連結成分（R・V で結ばれた統合節点のまとまり）
  const cp = Array.from({ length: M }, (_, i) => i);
  const find2 = (x) => { while (cp[x] !== x) { cp[x] = cp[cp[x]]; x = cp[x]; } return x; };
  for (const p of prims) if (p.kind === 'R' || p.kind === 'V') { const x = find2(sn(p.a)), y = find2(sn(p.b)); if (x !== y) cp[y] = x; }
  const gsn = sn(ground);
  const groundComp = find2(gsn);
  const refOf = new Map([[groundComp, gsn]]);
  for (let s = 0; s < M; s++) { const c = find2(s); if (!refOf.has(c)) refOf.set(c, s); }
  const isRef = new Array(M).fill(false);
  for (const s of refOf.values()) isRef[s] = true;
  const uidx = new Array(M).fill(-1);
  let n = 0;
  for (let s = 0; s < M; s++) if (!isRef[s]) uidx[s] = n++;

  // 電流源は連結成分をまたげない（戻り道がない）
  for (const p of prims) if (p.kind === 'I' && find2(sn(p.a)) !== find2(sn(p.b))) {
    return { ok: false, error: { code: 'current-no-return', message: '電流の戻り道がないため計算できません。' } };
  }

  // 3) 方程式を組み立てる
  const ideal = prims.filter((p) => p.kind === 'V' && !(p.r > 0));
  const size = n + ideal.length;
  const A = Array.from({ length: size }, () => new Float64Array(size));
  const z = new Float64Array(size);
  const stampG = (sa, sb, G) => {
    if (sa === sb) return;
    const ia = uidx[sa], ib = uidx[sb];
    if (ia >= 0) { A[ia][ia] += G; if (ib >= 0) A[ia][ib] -= G; }
    if (ib >= 0) { A[ib][ib] += G; if (ia >= 0) A[ib][ia] -= G; }
  };
  const inject = (s, I) => { const i = uidx[s]; if (i >= 0) z[i] += I; };
  for (const p of prims) {
    const sa = sn(p.a), sb = sn(p.b);
    if (p.kind === 'R') stampG(sa, sb, p.G);
    else if (p.kind === 'V' && p.r > 0) { const G = 1 / p.r; stampG(sa, sb, G); inject(sa, G * p.V); inject(sb, -G * p.V); }
    else if (p.kind === 'I') { inject(sa, p.I); inject(sb, -p.I); }
  }
  ideal.forEach((p, k) => {
    const row = n + k, ia = uidx[sn(p.a)], ib = uidx[sn(p.b)];
    if (ia >= 0) { A[ia][row] += 1; A[row][ia] += 1; }
    if (ib >= 0) { A[ib][row] -= 1; A[row][ib] -= 1; }
    z[row] = p.V;
  });
  const x = gauss(A, z);
  if (!x) return { ok: false, error: { code: 'singular', message: '内部抵抗0の電源どうしが並列になっているなど、電流が一つに定まらないため計算できません。' } };

  // 4) 電位
  const Vsn = new Float64Array(M);
  for (let s = 0; s < M; s++) Vsn[s] = uidx[s] >= 0 ? x[uidx[s]] : 0;
  const V = {}, rel = {}, comp = {}, floating = {}, supernode = {};
  nodeIds.forEach((id, i) => {
    const s = snOf[i], c = find2(s);
    rel[id] = Vsn[s]; comp[id] = c; supernode[id] = s;
    floating[id] = c !== groundComp;
    V[id] = floating[id] ? null : Vsn[s];
  });

  // 5) 要素の電流（a→b の向きを正）
  const I = {};
  const out = new Float64Array(N); // 抵抗0以外の要素で各節点から流れ出る電流
  ideal.forEach((p, k) => { I[p.id] = x[n + k]; });
  for (const p of prims) {
    const va = Vsn[sn(p.a)], vb = Vsn[sn(p.b)];
    let i = 0;
    if (p.kind === 'R') i = (va - vb) * p.G;
    else if (p.kind === 'V' && p.r > 0) i = (va - vb - p.V) / p.r;
    else if (p.kind === 'V') i = I[p.id];
    else if (p.kind === 'I') i = -p.I;
    else continue; // S・O は後で
    I[p.id] = i;
    out[idx.get(p.a)] += i; out[idx.get(p.b)] -= i;
  }
  for (const p of prims) if (p.kind === 'O') I[p.id] = 0;

  // 抵抗0の要素：統合節点ごとに、要素どうしを等しい微小抵抗とみなした電流配分を求める。
  // 枝が木構造なら配分は一意（仮定に依存しない）。ループがある場合だけ仮定が効くので idealLoop を立てる。
  let idealLoop = false;
  const sEdges = new Map();
  for (const p of prims) if (p.kind === 'S') {
    const s = sn(p.a);
    if (!sEdges.has(s)) sEdges.set(s, []);
    sEdges.get(s).push(p);
  }
  for (const edges of sEdges.values()) {
    const members = [...new Set(edges.flatMap((p) => [p.a, p.b]))];
    const li = new Map(members.map((m, i) => [m, i]));
    const k = members.length;
    if (edges.length > k - 1) {
      // 自己ループ（a===b）以外の重複があればループ
      const real = edges.filter((p) => p.a !== p.b).length;
      if (real > k - 1) idealLoop = true;
    }
    if (k === 1) { edges.forEach((p) => { I[p.id] = 0; }); continue; }
    const L = Array.from({ length: k - 1 }, () => new Float64Array(k - 1));
    const rhs = new Float64Array(k - 1);
    for (const p of edges) {
      const a = li.get(p.a) - 1, b = li.get(p.b) - 1;
      if (a === b) continue;
      if (a >= 0) { L[a][a] += 1; if (b >= 0) L[a][b] -= 1; }
      if (b >= 0) { L[b][b] += 1; if (a >= 0) L[b][a] -= 1; }
    }
    members.forEach((m, i) => { if (i > 0) rhs[i - 1] = -out[idx.get(m)]; });
    const phi = gauss(L, rhs) || new Float64Array(k - 1);
    const ph = (m) => (li.get(m) === 0 ? 0 : phi[li.get(m) - 1]);
    for (const p of edges) I[p.id] = ph(p.a) - ph(p.b);
  }
  return { ok: true, V, rel, comp, floating, I, idealLoop, supernode };
}

/** 部分ピボット付きガウス消去。特異なら null */
export function gauss(A0, b0) {
  const n = b0.length;
  if (n === 0) return new Float64Array(0);
  const A = A0.map((r) => Float64Array.from(r));
  const b = Float64Array.from(b0);
  let scale = 0;
  for (const r of A) for (const v of r) scale = Math.max(scale, Math.abs(v));
  const tol = Math.max(scale, 1e-300) * 1e-13;
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(A[c][c]);
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > best) { best = Math.abs(A[r][c]); p = r; }
    if (best <= tol) return null;
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; [b[p], b[c]] = [b[c], b[p]]; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = s / A[r][r];
  }
  return x;
}

// ---------------------------------------------------------------------------
// 回路全体のシミュレーション（ヒューズ・リレー・定電圧電源の状態が落ち着くまで繰り返す）
// ---------------------------------------------------------------------------
const MAX_ITER = 40;

/**
 * @param {object} c 回路データ
 * @param {object} state 操作状態（switches, sensors, faults, blown, relays, regs, powerOff）
 * @param {{extra?: object[], freeze?: boolean}} opts extra: 追加の基本要素（テスター等） freeze: 状態を更新しない
 */
export function simulate(c, state = {}, opts = {}) {
  const st = normState(c, state);
  const events = [];
  let res, ex;
  for (let it = 0; it < MAX_ITER; it++) {
    ex = expand(c, st, opts.extra);
    res = solveNetwork(ex.nodes, ex.prims);
    if (!res.ok || opts.freeze) break;
    let changed = false;
    for (const e of c.elements) {
      if (e.type !== 'fuse' || st.blown.has(e.id)) continue;
      const i = Math.abs(res.I[`${e.id}:main`] ?? 0);
      if (i > e.rating) { st.blown.add(e.id); events.push({ type: 'fuse-blown', id: e.id, I: i }); changed = true; }
    }
    if (changed) continue; // ヒューズ溶断を先に反映
    for (const e of c.elements) {
      if (e.type === 'relay') {
        // コイルにかかる実効電圧＝コイル電流×コイル抵抗（コイルが断線していれば 0）
        const vc = Math.abs(res.I[`${e.id}:coil`] ?? 0) * e.R;
        const on = !!st.relays[e.id];
        if (!on && vc >= e.pickup) { st.relays[e.id] = true; changed = true; }
        else if (on && vc < e.dropout) { st.relays[e.id] = false; changed = true; }
      } else if (e.type === 'regulator') {
        const vs = vdiff(res, e.supply, e.b) ?? 0;
        const on = !!st.regs[e.id];
        const want = vs >= e.minSupply;
        if (on !== want) { st.regs[e.id] = want; changed = true; }
      }
    }
    if (!changed) return finish(c, st, res, ex, events, opts);
    if (it === MAX_ITER - 1) {
      return { ok: false, error: { code: 'unstable', message: 'リレーなどの状態が一つに定まらない（ON・OFFを繰り返す）ため、計算を打ち切りました。' }, state: st, events };
    }
  }
  if (!res.ok) return { ok: false, error: res.error, state: st, events };
  return finish(c, st, res, ex, events, opts);
}

/** 2 節点間の電位差。別々の連結成分（つながっていない）なら null */
export function vdiff(res, a, b) {
  if (res.comp[a] !== res.comp[b]) return null;
  return res.rel[a] - res.rel[b];
}

function finish(c, st, res, ex, events, opts) {
  const parts = {};
  for (const p of ex.prims) {
    const key = p.part === 'main' || p.part === 'a' ? p.owner : `${p.owner}:${p.part}`;
    if (p.part === 'b' || p.owner === 'meter') continue;
    const vab = vdiff(res, p.a, p.b);
    parts[key] = { owner: p.owner, part: p.part, a: p.a, b: p.b, I: res.I[p.id] ?? 0, Vab: vab, kind: p.kind };
  }
  // 配線の途中のアース短絡などで分割した要素は、電源側（a 側）の電流を代表値とする
  const loads = [];
  const warnings = [];
  for (const e of c.elements) {
    const p = e.type === 'relay' ? parts[`${e.id}:coil`] : parts[e.id];
    const info = { id: e.id, type: e.type, label: e.label };
    if (e.type === 'lamp' || e.type === 'motor') {
      // 部品自体にかかる実効電圧＝部品の電流×部品の抵抗（部品内部の断線・短絡を反映するため端子電圧ではなく電流から求める）
      info.I = Math.abs(p?.I ?? 0);
      const v = info.I * e.R, r = v / e.ratedV;
      info.V = v; info.ratio = r;
      const over = r > 1.25;
      if (e.type === 'lamp') info.status = over ? '明るすぎる（過電圧）' : r >= 0.8 ? '点灯' : r >= 0.35 ? '暗く点灯' : '消灯';
      else info.status = over ? '回転が速すぎる（過電圧）' : r >= 0.8 ? '回転' : r >= 0.35 ? '低速で回転' : '停止';
      info.level = over ? 'ng' : r >= 0.8 ? 'ok' : r >= 0.35 ? 'weak' : 'off';
      loads.push(info);
    } else if (e.type === 'relay') {
      info.status = st.relays[e.id] ? '作動（作動音あり）' : '非作動';
      info.level = st.relays[e.id] ? 'ok' : 'off';
      loads.push(info);
    } else if (e.type === 'fuse') {
      const blown = st.blown.has(e.id) || st.faults.some((f) => f.target === e.id && f.type === 'open');
      info.status = blown ? '溶断' : '正常';
      info.level = blown ? 'ng' : 'ok';
      loads.push(info);
    } else if (e.type === 'regulator') {
      info.status = st.regs[e.id] ? `出力あり` : '停止（供給電圧不足）';
      info.level = st.regs[e.id] ? 'ok' : 'off';
      loads.push(info);
    }
    const i = Math.abs(p?.I ?? 0);
    if ((e.type === 'wire' || e.type === 'ground' || e.type === 'connector') && i > (c.wireLimitA ?? 30)) {
      warnings.push({ code: 'overcurrent', id: e.id, I: i, message: `${e.label || e.id} に ${fmtNum(i)} A の過大電流（実際には配線が発熱・焼損するおそれ）` });
    }
  }
  for (const [k, pp] of Object.entries(parts)) {
    if (k.endsWith(':fault') && Math.abs(pp.I) > (c.wireLimitA ?? 30)) warnings.push({ code: 'overcurrent', id: k, I: Math.abs(pp.I), message: `短絡部に ${fmtNum(Math.abs(pp.I))} A の過大電流（実際には配線が発熱・焼損するおそれ）` });
  }
  const monitors = (c.monitors || []).map((m) => {
    const v = vdiff(res, m.node, m.ref || GND);
    const active = !m.requires || !!st.regs[m.requires];
    let status, level;
    if (!active) { status = '判定停止（ECU電源なし）'; level = 'off'; }
    else if (v == null) { status = '不定'; level = 'ng'; }
    else if (v < m.range[0]) { status = m.lowLabel || '範囲外（低い）'; level = 'ng'; }
    else if (v > m.range[1]) { status = m.highLabel || '範囲外（高い）'; level = 'ng'; }
    else {
      const band = (m.bands || []).find((b) => v <= b.upTo);
      status = band ? `正常範囲（${band.label}）` : '正常範囲'; level = 'ok';
    }
    return { id: m.id, label: m.label, V: v, status, level, range: m.range };
  });
  if (res.idealLoop) warnings.push({ code: 'ideal-loop', message: '抵抗0の配線がループを作っています。ループ内の電流配分は各配線の抵抗を等しいと仮定しています。' });
  return {
    ok: true, V: res.V, rel: res.rel, comp: res.comp, floating: res.floating, I: res.I, parts, loads, monitors,
    warnings, events, state: opts.freeze ? undefined : st, raw: res,
  };
}

export function fmtNum(v, digits = 2) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && a < 0.01) return v.toExponential(1);
  return v.toFixed(a >= 1000 ? 0 : digits);
}
