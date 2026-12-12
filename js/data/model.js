// データの意味に関わる小さな関数（画面から独立。node でも単体テストできる）。
export const STATUS = ['未調査', '確認済み', '部分確認', '要確認', '資料未入手', '非公開'];
const STATUS_CLASS = { 確認済み: 'verified', 部分確認: 'partial', 要確認: 'draft', 未調査: 'none', 資料未入手: 'none', 非公開: 'none' };
export const statusClass = (s) => STATUS_CLASS[s] || 'none';
export const REVIEW_LABEL = { 未査読: '査読前', 査読中: '査読中', 指摘あり: '査読で指摘あり', 査読済み: '査読済み' };
/** 規定値などの数値を出してよいか（調査状況が「確認済み」のときだけ） */
export const canShowValue = (status) => status === '確認済み';

export const EQ_STATE = {
  装着: { cls: 'eq-yes', label: '装着' },
  非装着: { cls: 'eq-no', label: '非装着' },
  オプション: { cls: 'eq-opt', label: 'オプション' },
  未確認: { cls: 'eq-unk', label: '未確認' },
};
/** 仕様の装備状態。関係がない場合は「未確認」（非装着とは言わない） */
export function equipmentState(variant, conceptId) {
  const e = variant?.equipment?.[conceptId];
  return e ? { state: e.state, ...e } : { state: '未確認' };
}

const ym = (s) => (s ? String(s).slice(0, 7) : null);
/**
 * 適用条件（appliesTo）と仕様の照合。'match' | 'nomatch' | 'unknown'
 * - 書かれた項目はすべて満たす（AND）、配列の中はいずれか（OR）
 * - 仕様側の値が分からない項目があれば 'unknown'（該当とはみなさない）
 */
export function matchApplies(a, v) {
  if (!a) return 'match';
  if (!v) return 'unknown';
  if ((a.excludeVariantIds || []).includes(v.id)) return 'nomatch';
  let unknown = false;
  const check = (list, val) => {
    if (!list || !list.length) return true;
    if (val == null || val === '') { unknown = true; return true; }
    return list.includes(val);
  };
  const tests = [
    check(a.vehicleIds, v.vehicleId), check(a.generationIds, v.generationId), check(a.variantIds, v.id),
    check(a.typeCodes, v.typeCode), check(a.engineIds, v.engineId), check(a.transmissionIds, v.transmissionId),
    check(a.grades, v.grade), check(a.drives, v.drive), check(a.markets, v.market), check(a.catalogMonths, v.catalogMonth),
  ];
  if (tests.includes(false)) return 'nomatch';
  if (a.productionFrom || a.productionTo) {
    const pr = v.productionRange;
    if (!pr || !pr.from) unknown = true;
    else {
      const f = ym(pr.from), t = pr.to ? ym(pr.to) : null;
      const F = ym(a.productionFrom), T = ym(a.productionTo);
      if ((T && f > T) || (F && t && t < F)) return 'nomatch';               // 期間が重ならない
      if ((F && f < F) || (T && (!t || t > T))) unknown = true;             // 一部だけ重なる（個車で確認が必要）
    }
  }
  return unknown ? 'unknown' : 'match';
}
export const MATCH_LABEL = { match: '該当', nomatch: '該当しない', unknown: '判定できない（個車で確認）' };

/** 旧ID→新IDの読み替え（循環に強い） */
export function resolveWith(redirects, id) {
  let cur = id, guard = 0;
  while (redirects && redirects[cur] && guard++ < 20) cur = redirects[cur];
  return cur;
}
/** https のURLだけを許可（javascript: などを防ぐ） */
export function safeUrl(u) {
  try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; }
}
