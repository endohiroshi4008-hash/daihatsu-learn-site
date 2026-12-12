// ホーム：学習者が「今日は何をするか」で迷わないように、次の1単元・学習コースの段階・復習・続きからを示す（v0.5 で再構成）。
import { h } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { listItem } from './common.js';
import { unitState } from './learn.js';

/** 学習コース（Work の章立て＝学習順の109単元）。車種・リコールの教材は「調べる」側の資料として数えない */
export function courseUnits(core) {
  const ids = new Set((core.chapters || []).flatMap((c) => c.unitIds));
  return core.units.filter((u) => ids.has(u.id));
}

export async function nextUnit() {
  const core = await data.core();
  const course = courseUnits(core);
  const pool = course.length ? course : core.units;
  for (const u of pool) if (unitState(u).key === 'revised') return { u, why: '前に読んだ後に改訂されました。変わった段落を確認しましょう' };
  for (const u of pool) {
    if (unitState(u).key !== 'done') {
      const unread = u.prereqs.map((p) => core.byId.get(p)).filter((p) => p && !store.progress(p.id));
      return { u: unread[0] || u, why: unread[0] ? `「${u.title}」の前に読む教材です` : '' };
    }
  }
  return null;
}

// 段階は Work の章の優先度（S→A→B→C）。説明は Work の学習カリキュラム（docs/00）の考え方に沿う
const STAGES = [
  { pri: 'S', title: '基本を固める', desc: '安全・工具と測定・基本整備・法定点検。入社前から最初に学ぶ範囲' },
  { pri: 'A', title: 'しくみを知る', desc: 'ダイハツの技術と制御の原理' },
  { pri: 'B', title: '診断を練習する', desc: '診断の進め方・電気回路・症状から考える。シミュレーターと一緒に' },
  { pri: 'C', title: '先を見通す', desc: '技術検定と中長期の実習' },
];

export default async function home() {
  const first = store.isFirstUse();
  const [nx, core, vehicles] = await Promise.all([nextUnit(), data.core(), data.vehicles().catch(() => [])]);
  const course = courseUnits(core);
  const doneIds = new Set(course.filter((u) => unitState(u).key === 'done').map((u) => u.id));
  const due = store.dueQuestionIds().length, review = store.reviewIds().length;
  const node = h('div', { class: 'home' });

  // 1) 今日の一歩（次の1単元を大きく）
  if (nx) {
    const ch = (core.chapters || []).find((c) => c.unitIds.includes(nx.u.id));
    node.append(h('section', { class: 'card hero' },
      h('div', { class: 'small muted' }, first ? 'まずはここから' : '次に学ぶ'),
      h('h2', { class: 'hero-title' }, nx.u.title),
      h('p', { class: 'small' }, nx.why || nx.u.lead),
      h('div', { class: 'small muted' }, [ch ? `第${ch.no}章 ${ch.name}` : '', nx.u.minutes ? `約${nx.u.minutes}分` : '', nx.u.qCount ? `確認問題${nx.u.qCount}` : ''].filter(Boolean).join('・')),
      h('a', { class: 'btn primary block', href: `#/unit/${nx.u.id}`, style: 'margin-top:10px' }, first ? '読みはじめる' : '続きを読む'),
      course.length ? h('div', { class: 'course-meter', 'aria-label': `学習コースの完了 ${doneIds.size} / ${course.length}` },
        h('div', { class: 'progress' }, h('i', { style: `width:${Math.round((doneIds.size / course.length) * 100)}%` })),
        h('div', { class: 'small muted' }, `学習コース 完了 ${doneIds.size} / ${course.length}単元`)) : null));
  } else if (course.length) node.append(h('section', { class: 'card hero' }, h('h2', { class: 'hero-title' }, '学習コースをすべて完了しました'), h('p', { class: 'small' }, '復習と車種別の教材で、実車の知識を広げましょう。')));

  // 2) 今日の復習・続きから
  if (due || review) node.append(h('a', { class: 'card card-link', href: due ? '#/quiz/due' : '#/quiz/review' },
    h('b', null, due ? `今日の復習 ${due}問` : `間違えた問題 ${review}問`), h('div', { class: 'small muted' }, '数分で終わる復習から始めると、覚えたことが残りやすくなります')));
  const resume = [];
  const qs = store.session('quiz');
  if (qs) resume.push(listItem({ href: `#/quiz/${encodeURIComponent(qs.key)}?resume=1`, title: `問題演習を再開：${qs.title}`, sub: `${qs.idx + 1}問目から（全${qs.ids.length}問）` }));
  for (const s of store.sessions().filter((x) => x.key.startsWith('dx:')).slice(0, 2)) resume.push(listItem({ href: `#/dx/${s.key.slice(3)}`, title: `診断を再開：${s.title || s.key.slice(3)}`, sub: '中断した位置から' }));
  const last = store.last();
  if (last && (!nx || !last.hash.endsWith(`/unit/${nx.u.id}`))) resume.push(listItem({ href: last.hash, title: last.title, sub: '最後に開いた画面' }));
  if (resume.length) node.append(h('h2', null, '続きから'), h('ul', { class: 'list' }, resume));

  // 3) 学習コースの段階
  const chapters = core.chapters || [];
  if (chapters.length) {
    node.append(h('h2', null, '学習コース'), h('p', { class: 'small muted', style: 'margin-top:-6px' }, '上から順に進めます。章の中は前提の教材から並んでいます。'));
    const list = h('ol', { class: 'stages' });
    let current = true;
    for (const [i, st] of STAGES.entries()) {
      const chs = chapters.filter((c) => c.priority === st.pri);
      if (!chs.length) continue;
      const ids = chs.flatMap((c) => c.unitIds);
      const done = ids.filter((id) => doneIds.has(id)).length;
      const isCurrent = current && done < ids.length;
      if (isCurrent) current = false;
      list.append(h('li', { class: `stage${isCurrent ? ' current' : ''}${done === ids.length ? ' done' : ''}` },
        h('div', { class: 'stage-head' }, h('span', { class: 'stage-no', 'aria-hidden': 'true' }, done === ids.length ? '✓' : String(i + 1)),
          h('div', { class: 'grow' }, h("b", { class: "stage-title" }, st.title), h('div', { class: 'small muted' }, st.desc)),
          h('span', { class: 'small' }, `${done}/${ids.length}`)),
        isCurrent || done ? h('div', { class: 'chips' }, chs.map((c) => h('a', { class: 'chip', href: `#/chapter/${encodeURIComponent(c.id)}` }, `第${c.no}章 ${c.name}`))) : null));
    }
    node.append(list, h('a', { class: 'btn block', href: '#/learn' }, 'すべての章を見る'));
  }

  // 4) 車種を知る（教材の完成度が高い車種から）
  const ready = vehicles.filter((v) => v.completeness != null).sort((a, b) => b.completeness - a.completeness).slice(0, 4);
  if (ready.length) node.append(h('h2', null, '車種を知る'),
    h('p', { class: 'small muted', style: 'margin-top:-6px' }, '世代・型式・装備・点検・リコールを車種ごとにまとめた教材です（教材の完成度が高い順）。'),
    h('div', { class: 'grid-2' }, ready.map((v) => h('a', { class: 'tile', href: `#/vehicle/${v.id}` }, h('b', null, v.name), h('span', null, `完成度 ${v.completeness}%・${v.gens.length}世代`)))),
    h('a', { class: 'btn block', href: '#/vehicles', style: 'margin-top:8px' }, `歴代${vehicles.length}車種から探す`));

  // 5) 練習とシミュレーター
  node.append(h('h2', null, '練習する'), h('div', { class: 'grid-2' },
    tile('#/practice', '問題演習', `全${core.units.reduce((n, u) => n + (u.qCount || 0), 0)}問・形式別・苦手分野`), tile('#/inspection', '法定点検60項目', '区分と注記を項目ごとに'),
    tile('#/dx', '故障診断', '問診・点検・測定で原因を特定'), tile('#/circuit', '電気回路', 'テスターで測って故障を探す')));

  // 6) 初めての人へ（使い方・端末への保存）
  node.append(h('details', { class: 'card', open: first || undefined }, h('summary', null, h('b', null, '使い方と、スマートフォンで使うときの準備')),
    h('ul', { style: 'padding-left:1.2em;margin:8px 0' },
      h('li', null, h('b', null, '学ぶ'), '：学習コースの順に教材を読み、最後に確認問題を解く'),
      h('li', null, h('b', null, '調べる'), '：車種・型式・部品・症状・警告灯から探す'),
      h('li', null, h('b', null, '練習'), '：問題・暗記カード・故障診断・電気回路'),
      h('li', null, h('b', null, '記録'), '：進み具合・苦手分野・メモ・バックアップ')),
    h('p', { class: 'small' }, 'ブラウザのメニューから「ホーム画面に追加」すると、アプリのように開けます。電波のない場所で使う前に、',
      h('a', { href: '#/settings' }, '設定の「オフラインで使う」'), 'で教材をこの端末に保存してください。'),
    h('p', { class: 'small muted' }, '記録はこの端末の中にだけ保存され、外部には送信しません。機種変更に備えて、ときどき設定からバックアップしてください。'),
    h('p', { class: 'small muted' }, '個人の学習用に作った非公式のサイトです。メーカー・販売会社の公式情報ではありません。内容は人による査読が済んでいないため、実車の整備は整備書と職場の指示に従ってください。')));

  if (!first) node.append(h('div', { class: 'stat-grid', style: 'margin-top:12px' }, stat(store.streakDays(), '連続学習日数'), stat(`${doneIds.size}/${course.length}`, 'コース完了'), stat(store.attemptsTotal(), '解答数')));
  return { title: '整備実務ノート', node };
}
const tile = (href, t, s) => h('a', { class: 'tile', href }, h('b', null, t), h('span', null, s));
const stat = (v, l) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, l));
