// 日本語検索用の文字列正規化。
// 全角半角（NFKC）・大文字小文字・カタカナ/ひらがな・長音や空白の揺れを吸収する。
export function norm(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s・･\-－‐ー_/／]+/g, '');
}
/** クエリを空白で分割し、正規化した語の配列にする（AND 検索） */
export function terms(q) {
  return String(q ?? '').normalize('NFKC').split(/\s+/).map(norm).filter(Boolean);
}
/** text の中で query に一致する部分を <mark> で囲んだ HTML を返す（素朴な実装） */
export function highlight(text, q, esc) {
  const t = String(text ?? '');
  const words = String(q ?? '').normalize('NFKC').split(/\s+/).filter(Boolean);
  if (!words.length) return esc(t);
  const nt = t.normalize('NFKC').toLowerCase();
  const marks = new Array(t.length).fill(false);
  // NFKC で長さが変わる文字を含む場合は強調を諦める（誤った位置を強調しないため）
  if (nt.length !== t.length) return esc(t);
  for (const w of words) {
    const lw = w.toLowerCase();
    let i = nt.indexOf(lw);
    while (i >= 0 && lw) { for (let j = i; j < i + lw.length; j++) marks[j] = true; i = nt.indexOf(lw, i + lw.length); }
  }
  let out = '', open = false;
  for (let i = 0; i < t.length; i++) {
    if (marks[i] && !open) { out += '<mark>'; open = true; }
    if (!marks[i] && open) { out += '</mark>'; open = false; }
    out += esc(t[i]);
  }
  return out + (open ? '</mark>' : '');
}
