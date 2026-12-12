// 間隔反復（SM-2 を簡略化）。quality: 0〜5（3以上で正解扱い）
const DAY = 86400000;
export function schedule(prev, quality, now = Date.now()) {
  const s = { ease: 2.5, interval: 0, reps: 0, lapses: 0, ...(prev || {}) };
  if (quality < 3) {
    s.reps = 0; s.lapses++; s.interval = 0;          // 当日中にもう一度
    s.due = now + 10 * 60 * 1000;
  } else {
    s.reps++;
    s.interval = s.reps === 1 ? 1 : s.reps === 2 ? 3 : Math.round(s.interval * s.ease);
    s.due = now + s.interval * DAY;
  }
  s.ease = Math.max(1.3, s.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
  s.last = now;
  return s;
}
export const isDue = (s, now = Date.now()) => !!s && s.due != null && s.due <= now;
/** 問題演習の結果を SRS の評価に変換（正解4、部分正解2、不正解1） */
export const qualityFromResult = ({ correct, partial }) => (correct ? 4 : partial ? 2 : 1);
