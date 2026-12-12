// 検索の言い換え（新人がよく使う言い方 ⇔ 教材の言い方）。どれか1つで探すと、同じ組のほかの語でも当たる。
// 語の追加はここだけでよい（正規化は text.js の norm と同じ：カタカナ→ひらがな、長音・空白・中点は無視）。
import { norm } from './text.js';

const GROUPS = [
  ['上がり', 'あがり'],
  ['セルモーター', 'セル', 'スターター', 'スタータ', 'スタータモータ'],
  ['オルタネータ', 'オルタネーター', '発電機'],
  ['冷却水', 'クーラント', 'LLC', 'ロングライフクーラント'],
  ['点火プラグ', 'スパークプラグ'],
  ['エンジンオイル', 'エンジン油', 'エンジンオイル量'],
  ['車検', '継続検査'],
  ['定期点検', '法定点検'],
  ['チェックランプ', '警告灯', 'ウォーニングランプ'],
  ['エアコン', 'エアーコンディショナ', 'エアコンディショナ'],
  ['ハンドル', 'ステアリング'],
  ['サイドブレーキ', '駐車ブレーキ', 'パーキングブレーキ'],
  ['アイドリングストップ', 'エコアイドル'],
  ['マフラー', '排気管', 'サイレンサ'],
];
const MAP = new Map();
for (const g of GROUPS) { const n = [...new Set(g.map(norm))]; for (const w of n) MAP.set(w, n); }
const KEYS = [...MAP.keys()].sort((a, b) => b.length - a.length);

/** 正規化済みの語 w の言い換え（w 自身を含む）。語の一部が言い換え表にあれば、その部分を置き換えた語も返す */
export function variants(w) {
  if (MAP.has(w)) return MAP.get(w);
  for (const k of KEYS) {
    if (k.length >= 2 && w.includes(k)) return [...new Set(MAP.get(k).map((alt) => w.replace(k, alt)))];
  }
  return [w];
}
