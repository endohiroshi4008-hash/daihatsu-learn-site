// 電気回路シミュレーターの入口。本体は別モジュール（js/sim/circuit/index.js）で、
// mount(container, { circuitId, mode, onResult, session, onSession }) を呼ぶだけにする。
import { h, fill, toast } from '../lib/dom.js';
import * as store from '../store/records.js';
import * as data from '../data/loader.js';
import { listItem, empty } from './common.js';

async function loadSim() {
  const m = await data.getManifest();
  if (!m.features?.circuit) return null; // まだ組み込まれていない（ビルド時に確認）
  try { return await import('../sim/circuit/index.js'); }
  catch (e) { console.warn('回路シミュレーターを読み込めません', e); return null; }
}
const CAT = { series: '直列回路', parallel: '並列回路', combined: '複合回路', relay: 'リレー回路', highside: 'ハイサイド制御', lowside: 'ローサイド制御', sensor: 'センサー回路', motor: 'モーター回路', lighting: '灯火回路', other: 'その他' };
const notice = () => h('div', { class: 'callout note' }, h('b', null, '教育用の仮想回路'), h('p', null, '学習用に単純化した回路です。実車の回路図・基準値ではありません。表示する電圧・電流は、回路の状態から物理法則で計算した値です。'));

export async function circuitListView() {
  const sim = await loadSim();
  if (!sim?.listCircuits) return { title: '電気回路', node: h('div', null, notice(), empty('回路シミュレーターは準備中です。')) };
  const list = await sim.listCircuits();
  const node = h('div', null, notice(), list.length ? h('ul', { class: 'list' }, list.map((c) => {
    const st = store.dxState(`circuit:${c.id}`);
    return listItem({ href: `#/circuit/${c.id}`, title: c.title, sub: [CAT[c.category] || c.category, c.level ? `難易度${c.level}` : '', st ? `演習${st.attempts}回・正解${st.history.filter((x) => x.correct).length}回` : ''].filter(Boolean).join('・') });
  })) : empty('回路がありません。'));
  return { title: '電気回路', node };
}

export async function circuitView({ params: [id], query }) {
  const sim = await loadSim();
  if (!sim?.mount) return { title: '電気回路', node: h('div', null, notice(), empty('回路シミュレーターは準備中です。')) };
  // モードの切り替えはシミュレーター内のボタンで行う。中断・再開の状態はシミュレーターの内部形式のまま保存する。
  const skey = `circuit:${id}`;
  const saved = store.session(skey)?.state || null;
  const mode = query.get('mode') === 'quiz' ? 'quiz' : query.get('mode') === 'explore' ? 'explore' : (saved?.mode || 'explore');
  const host = h('div', { class: 'circuit-host' });
  let inst = null, alive = true;
  const start = async () => {
    const ui = await sim.mount(host, {
      circuitId: id, mode,
      session: saved && (!query.get('mode') || saved.mode === mode) ? saved : null,
      onSession: (state) => (state ? store.saveSession(skey, { title: `回路演習 ${id}`, state, href: `#/circuit/${id}` }) : store.clearSession(skey)),
      onResult: (r) => { store.recordDx(`circuit:${r.circuitId || id}`, { ...r, kind: 'circuit' }); toast(r.correct ? '正解を記録しました' : '結果を記録しました'); },
    });
    if (!alive) ui?.destroy?.(); else inst = ui;
  };
  const core = await data.core().catch(() => null);
  const links = (core?.simLinks?.[id] || []).map((u) => core.byId.get(u)).filter(Boolean);
  const rel = links.length ? h('section', null, h('h3', null, 'この回路を使う教材'), h('ul', { class: 'list' }, links.map((u) => listItem({ href: `#/unit/${u.id}`, title: u.title })))) : null;
  const node = h('div', null, host, rel); // 教育用回路の注意書きはシミュレーター側が表示する
  return { title: '電気回路シミュレーター', node, resume: false, after: () => { window.scrollTo(0, 0); start(); }, cleanup: () => { alive = false; inst?.destroy?.(); } };
}
