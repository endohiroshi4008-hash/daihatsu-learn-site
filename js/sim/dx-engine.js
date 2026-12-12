// 故障診断シミュレーターの計算部（画面から独立。node で単体テストできる）。
// 事例データ（cases）から診断モデルを作る。事例ごとのプログラムは書かない。
//  - diagnosis を持つ事例：点検・測定を選び、原因候補を絞り、結論を選ぶ演習
//  - steps と branches だけの事例（Work 1.0 形式）：段落を順に読み、分岐で観察結果を選ぶ再生
const STAGE_TYPE = { 正常: '情報', 申告: '症状', 分岐: '判断', 観察: '点検', 仮説: '判断', 問診: '問診', 検証: '点検', 仮想結果: '測定', 説明例: '情報', 結論: '結論' };
const QUALITY_PENALTY = { 最適: 0, 妥当: 5, 遠回り: 10, 不適切: 25, 危険: 50 };

export function buildModel(c) {
  if (c.diagnosis) {
    const d = c.diagnosis;
    return {
      mode: 'dx', id: c.id, title: c.title, startId: d.startId, answerId: d.answerId,
      candidates: d.candidates, nodes: new Map(d.nodes.map((n) => [n.id, n])), safetyNotes: d.safetyNotes || [],
    };
  }
  // Work 1.0 形式（steps＋branches）→ 再生用のモデル
  const steps = c.steps || [];
  const nodes = new Map();
  const branchesFrom = new Map();
  for (const b of c.branches || []) { if (!branchesFrom.has(b.fromId)) branchesFrom.set(b.fromId, []); branchesFrom.get(b.fromId).push(b); }
  steps.forEach((s, i) => {
    const next = steps[i + 1]?.id ?? null;
    const brs = branchesFrom.get(s.id);
    let options;
    if (brs) {
      options = brs.map((b) => {
        let to = b.nextId;
        if (to == null) { // 分岐先がない＝ action を示して終了
          to = `${b.id}:END`;
          nodes.set(to, { id: to, type: '終了', prompt: b.action, info: `観察：${b.observation}`, end: true, blockIds: [] });
        }
        return { id: b.id, label: b.observation, next: to, quality: '妥当', result: b.action };
      });
    } else {
      options = next ? [{ id: `${s.id}:NEXT`, label: '次へ', next, quality: '最適' }] : [];
    }
    nodes.set(s.id, { id: s.id, type: STAGE_TYPE[s.stage] || '情報', stage: s.stage, prompt: s.heading, info: s.text, blockIds: [s.id], options, end: !options.length });
  });
  return { mode: 'branches', id: c.id, title: c.title, startId: steps[0]?.id, answerId: null, candidates: [], nodes, safetyNotes: [] };
}

/** 診断の進行状態。toJSON / restore で中断・再開できる。 */
export class DxSession {
  constructor(model, saved = null) {
    this.m = model;
    this.nodeId = saved?.nodeId ?? model.startId;
    this.path = saved?.path ?? [];                 // [{ nodeId, optionId }]
    this.eliminated = new Set(saved?.eliminated ?? []);
    this.supported = saved?.supported ?? {};
    this.picked = saved?.picked ?? null;           // 結論で選んだ候補
    this.done = saved?.done ?? false;
    this.endReason = saved?.endReason ?? null;     // 'concluded' | 'stopped' | 'end'
  }
  get node() { return this.m.nodes.get(this.nodeId); }
  get isConclusion() { return this.node?.type === '結論'; }
  remaining() { return this.m.candidates.filter((c) => !this.eliminated.has(c.id)); }
  choose(optionId) {
    if (this.done) throw new Error('診断は終了しています');
    const n = this.node;
    const o = (n.options || []).find((x) => x.id === optionId);
    if (!o) throw new Error(`選択肢がありません: ${optionId}`);
    this.path.push({ nodeId: n.id, optionId });
    for (const c of o.eliminates || []) this.eliminated.add(c);
    for (const c of o.supports || []) this.supported[c] = (this.supported[c] || 0) + 1;
    if (o.next == null) { this.done = true; this.endReason = 'stopped'; }
    else {
      this.nodeId = o.next;
      if (this.node?.end) { this.done = true; this.endReason = 'end'; }
    }
    return o;
  }
  /** 結論の手順で原因を選ぶ */
  conclude(candidateId) {
    if (!this.isConclusion) throw new Error('結論の手順ではありません');
    if (!this.m.candidates.some((c) => c.id === candidateId)) throw new Error(`原因候補がありません: ${candidateId}`);
    this.picked = candidateId; this.done = true; this.endReason = 'concluded';
  }
  evaluate() {
    const steps = this.path.map(({ nodeId, optionId }) => {
      const n = this.m.nodes.get(nodeId); const o = n.options.find((x) => x.id === optionId);
      return { node: n, option: o, quality: o.quality };
    });
    const mistakes = steps.filter((s) => ['遠回り', '不適切', '危険'].includes(s.quality));
    let score = null, correct = null;
    if (this.m.mode === 'dx') {
      correct = this.endReason === 'concluded' && this.picked === this.m.answerId;
      score = Math.max(0, 100 - steps.reduce((n, s) => n + (QUALITY_PENALTY[s.quality] ?? 0), 0) - (correct ? 0 : 40));
      if (this.endReason !== 'concluded') score = 0;
    }
    return {
      correct, score, endReason: this.endReason, steps, mistakes, picked: this.picked,
      answer: this.m.candidates.find((c) => c.id === this.m.answerId) || null,
      conclusion: this.isConclusion ? this.node.conclusion : null,
      optimal: optimalPath(this.m), dangerous: steps.some((s) => s.quality === '危険'),
    };
  }
  toJSON() {
    return { nodeId: this.nodeId, path: this.path, eliminated: [...this.eliminated], supported: this.supported, picked: this.picked, done: this.done, endReason: this.endReason };
  }
}

/** 最短の模範手順（「最適」を優先し、なければ「妥当」も使う）。結論までの選択肢の列 */
export function optimalPath(m) {
  if (m.mode !== 'dx') return [];
  for (const allowed of [['最適'], ['最適', '妥当']]) {
    const q = [[m.startId, []]];
    const seen = new Set([m.startId]);
    while (q.length) {
      const [id, p] = q.shift();
      const n = m.nodes.get(id);
      if (n?.type === '結論' && n.conclusion?.candidateId === m.answerId) return p;
      for (const o of n?.options || []) {
        if (!allowed.includes(o.quality) || o.next == null || seen.has(o.next)) continue;
        seen.add(o.next); q.push([o.next, [...p, { nodeId: id, optionId: o.id, label: o.label }]]);
      }
    }
  }
  return [];
}
