// 問題の採点（全7形式）。正答は常に選択肢IDで比べる（表示順・添字に依存しない）。
export const KIND_LABEL = { 単一選択: '選択式', 複数選択: '複数選択', 正誤: '○×', 順序: '作業順序', 名称識別: '名称の識別', 正常異常: '正常・異常の判断', 測定判断: '測定結果の判断' };

/** answer: { selectedId } | { selectedIds: [] } | { order: [] } */
export function grade(q, answer) {
  const ids = new Set(q.choices.map((c) => c.id));
  switch (q.kind) {
    case '複数選択': {
      const want = new Set(q.correctIds || [q.correctId]);
      const got = new Set((answer.selectedIds || []).filter((x) => ids.has(x)));
      const hit = [...got].filter((x) => want.has(x)).length;
      const correct = hit === want.size && got.size === want.size;
      return { correct, partial: !correct && hit > 0, selected: [...got] };
    }
    case '順序': {
      const want = q.correctOrder || [];
      const got = answer.order || [];
      const correct = got.length === want.length && want.every((x, i) => got[i] === x);
      const positions = want.filter((x, i) => got[i] === x).length;
      return { correct, partial: !correct && positions > 0, selected: got, positions };
    }
    default: {
      const sel = answer.selectedId;
      return { correct: sel === q.correctId && ids.has(sel), selected: sel };
    }
  }
}
/** 正解の表示用テキスト */
export function correctText(q) {
  const t = (id) => q.choices.find((c) => c.id === id)?.text ?? id;
  if (q.kind === '複数選択') return (q.correctIds || [q.correctId]).map(t).join('、');
  if (q.kind === '順序') return (q.correctOrder || []).map((id, i) => `${i + 1}. ${t(id)}`).join('　');
  return t(q.correctId);
}
/** 表示順を決める。○×・正常異常は固定順、それ以外はシャッフル */
export function displayOrder(q, rnd = Math.random) {
  const ids = q.choices.map((c) => c.id);
  if (q.kind === '正誤' || q.kind === '正常異常') return ids;
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
