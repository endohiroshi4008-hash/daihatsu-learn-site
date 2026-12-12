// 問題演習（7形式）。採点は選択肢IDで行い、問題ID・選択肢ID・改訂番号を記録する。
import { h, fill, toast } from '../lib/dom.js';
import * as data from '../data/loader.js';
import * as store from '../store/records.js';
import { grade, correctText, displayOrder, KIND_LABEL } from '../lib/scoring.js';
import { inline, mediaFigure, sourceToggle, testBadge, statusBadge, circuitPanel } from './common.js';

const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const N = 10;

async function loadUnits(unitIds) {
  const sets = await Promise.all(unitIds.map((u) => data.questionsOf(u).catch(() => null)));
  return sets.filter(Boolean).flatMap((s) => s.questions.map((q) => ({ ...q, _set: s })));
}
/** 出題する問題を決める */
export async function plan(key) {
  const core = await data.core();
  const withQ = core.units.filter((u) => u.qCount);
  const unitOf = (id) => store.qstat(id)?.unitId;
  if (key.startsWith('chapter:')) {
    const ch = (core.chapters || []).find((c) => c.id === decodeURIComponent(key.slice(8)));
    if (!ch) throw new data.NotFound('章', key.slice(8));
    return { title: `第${ch.no}章の確認問題`, questions: await loadUnits(ch.unitIds.filter((id) => core.byId.get(id)?.qCount)) };
  }
  if (key.startsWith('unit:')) {
    const u = core.byId.get(data.resolveId(key.slice(5)));
    if (!u) throw new data.NotFound('教材', key.slice(5));
    return { title: `確認問題：${u.title}`, questions: await loadUnits([u.id]) };
  }
  if (key.startsWith('vehicle:')) {
    const d = await data.vehicle(key.slice(8));
    const ids = d.lessons.map((l) => l.id).filter((id) => core.byId.get(id)?.qCount);
    return { title: `${d.vehicle.name}の問題`, questions: await loadUnits(ids) };
  }
  if (key === 'review') return { title: '間違えた問題の復習', questions: await data.questionsByIds(store.reviewIds(), unitOf) };
  if (key === 'due') return { title: '今日の復習（間隔反復）', questions: (await data.questionsByIds(store.dueQuestionIds(), unitOf)).slice(0, 20) };
  if (key === 'recheck') {
    const ch = await data.changes().catch(() => ({ revised: [] }));
    const cand = ch.revised.filter((x) => x.type === 'question' && store.qstat(x.id)).map((x) => x.id);
    const qs = await data.questionsByIds(cand, unitOf);
    return { title: '改訂された問題の再確認', questions: qs.filter((q) => store.questionRecheck(q)) };
  }
  if (key === 'weak') {
    const weak = store.weakTopics().map((w) => w.topic);
    const pool = withQ.filter((u) => weak.includes(u.topic));
    const qs = await loadUnits(shuffle(pool).slice(0, 8).map((u) => u.id));
    const score = (q) => { const s = store.qstat(q.id); return (s ? (s.last ? 2 : 0) : 1) + Math.random(); };
    return { title: '苦手分野から出題', questions: qs.sort((a, b) => score(a) - score(b)).slice(0, N), empty: weak.length ? null : '苦手分野はまだありません（各分野で3回以上解くと判定します）。' };
  }
  if (key.startsWith('kind:')) {
    const kind = decodeURIComponent(key.slice(5));
    const out = [];
    for (const u of shuffle(withQ).slice(0, 40)) { out.push(...(await loadUnits([u.id])).filter((q) => q.kind === kind)); if (out.length >= N) break; }
    return { title: `${KIND_LABEL[kind] || kind}の問題`, questions: shuffle(out).slice(0, N) };
  }
  if (key === 'mix') {
    const qs = await loadUnits(shuffle(withQ).slice(0, 6).map((u) => u.id));
    return { title: 'ランダム10問', questions: shuffle(qs).slice(0, N) };
  }
  throw new data.NotFound('問題の種類', key);
}

export default async function quizView({ params: [rawKey], query }) {
  const key = decodeURIComponent(rawKey);
  let sess = store.session('quiz');
  let questions;
  if (query.get('resume') && sess && sess.key === key) {
    questions = await data.questionsByIds(sess.ids, (id) => sess.unitOf[id]);
    if (sess.idx > 0) toast(`${sess.idx + 1}問目から再開します`);
  } else {
    const p = await plan(key);
    questions = p.questions;
    sess = { key, title: p.title, ids: questions.map((q) => q.id), unitOf: Object.fromEntries(questions.map((q) => [q.id, q.unitId])), idx: 0, results: {}, emptyMsg: p.empty };
  }
  const byId = new Map(questions.map((q) => [q.id, q]));
  sess.ids = sess.ids.filter((id) => byId.has(id));
  if (!sess.ids.length) {
    return { title: sess.title, resume: false, node: h('div', null, h('p', { class: 'empty' }, sess.emptyMsg || (key === 'review' ? '復習が必要な問題はありません。' : key === 'due' ? '今日復習する問題はありません。' : '出題できる問題がありません。')), h('a', { class: 'btn block', href: '#/practice' }, '練習へ戻る')) };
  }
  const box = h('div');

  const drawQuestion = () => {
    if (sess.idx >= sess.ids.length) return drawResult();
    store.saveSession('quiz', sess);
    const q = byId.get(sess.ids[sess.idx]);
    const n = sess.idx + 1, total = sess.ids.length;
    const recheck = store.questionRecheck(q);
    const med = q._set._media || {};
    const head = h('div', null,
      h('div', { class: 'q-head' }, h('span', null, `${n} / ${total}`), h('span', { class: 'badges' }, h('span', { class: 'badge none' }, KIND_LABEL[q.kind] || q.kind), testBadge(q.isTest), q.status !== '確認済み' ? statusBadge(q.status) : null)),
      h('div', { class: 'progress', style: 'margin-top:4px' }, h('i', { style: `width:${((n - 1) / total) * 100}%` })),
      recheck ? h('div', { class: 'callout warning' }, h('b', null, '改訂された問題'), h('p', null, `前回解いた後に改訂されました（改訂${recheck.from}→${recheck.to}）。もう一度確認しましょう。`)) : null,
      h('p', { class: 'q-text', html: inline(q.prompt) }),
      q.promptMediaId ? mediaFigure(q.promptMediaId, med[q.promptMediaId], { size: 'mid' }) : null,
      q.given?.length ? h('table', { class: 'given' }, h('caption', { class: 'small muted' }, q.given.some((g) => g.isCalculated) ? '条件・測定値（計算上の値を含む）' : '条件・測定値（教材上の設定値）'),
        h('tbody', null, q.given.map((g) => h('tr', null, h('th', { scope: 'row' }, g.label), h('td', null, `${g.value}${g.unit ? ` ${g.unit}` : ''}${g.isCalculated ? '（計算値）' : ''}`))))) : null);
    const fb = h('div');
    // 前提の表示：問題文が図・表・前の条件を指すとき、または教材から離れて出題するとき（Work の指示）
    const texts = (q.blockIds || []).filter((b) => q._set.blockTexts?.[b]);
    const refers = /同じ|この|表|図|上の|前の/.test(q.prompt);
    const standalone = !key.startsWith('unit:');
    const ctx = [];
    if (q._set.circuit) ctx.push(circuitPanel(q._set.circuit, { table: false, open: true, sources: q._set._sources }));
    if (texts.length) ctx.push(h('details', { class: 'card premise', open: refers && standalone && !q._set.circuit },
      h('summary', null, h('b', null, refers ? '前提（教材の段落）' : standalone ? '前提を見る（教材の段落）' : '教材の段落を見直す')),
      texts.map((b) => h('div', { class: 'premise-blk' }, h('div', { class: 'small muted' }, `${q._set.unitTitle}「${q._set.blockHeadings?.[b] || b}」`), h('p', { class: 'small', html: inline(q._set.blockTexts[b]) })))));
    head.append(...ctx);
    const ui = q.kind === '順序' ? orderUI(q, fb) : q.kind === '複数選択' ? multiUI(q, fb) : singleUI(q, fb);
    fill(box, head, ui, fb);
    window.scrollTo(0, 0);
  };

  const finish = (q, answer, fb, extra) => {
    const r = grade(q, answer);
    store.recordAttempt(q, answer, r);
    sess.results[q.id] = r.correct; sess.idx++;
    store.saveSession('quiz', sess);
    const set = q._set;
    const wrongExp = !r.correct && answer.selectedId && q.choiceExplanations?.[answer.selectedId];
    const next = h('button', { class: 'btn primary block', type: 'button', onclick: drawQuestion }, sess.idx >= sess.ids.length ? '結果を見る' : '次の問題へ');
    fill(fb, h('div', { class: `feedback ${r.correct ? 'ok' : 'ng'}`, role: 'status' },
      h('h3', null, r.correct ? '正解' : r.partial ? '一部正解' : '不正解'),
      r.correct ? null : h('p', null, '正解：', h('b', null, correctText(q))), extra || null,
      wrongExp ? h('p', { class: 'small' }, h('b', null, 'あなたの選択について：'), wrongExp) : null,
      h('p', { html: inline(q.explanation) }),
      q.blockIds?.length ? h('p', { class: 'small' }, '解説の段落：', q.blockIds.map((b, i) => [i ? '、' : '', h('a', { href: `#/unit/${q.unitId}?b=${b}` }, `${set.unitTitle}「${set.blockHeadings?.[b] || b}」`)])) : null,
      sourceToggle(q.sourceIds, set._sources)),
      set.circuit ? circuitPanel(set.circuit, { table: true, open: true, sources: set._sources }) : null,
      h('div', { class: 'sticky-actions' }, next));
    next.focus({ preventScroll: true });
    fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const choiceBody = (q, c, k) => {
    const m = c.mediaId && q._set._media?.[c.mediaId];
    const key = q.kind === '正誤' ? '' : String(k + 1);
    return [key ? h('span', { class: 'key' }, key) : null, m ? h('img', { class: 'choice-img', src: new URL(`../../data/${m.file}`, import.meta.url).href, alt: m.alt }) : null, h('span', { html: inline(c.text) })];
  };
  const singleUI = (q, fb) => {
    const order = displayOrder(q);
    const byC = new Map(q.choices.map((c) => [c.id, c]));
    const wrap = h('div', { class: `choices${q.kind === '正誤' || q.kind === '正常異常' ? ' two' : ''}`, role: 'group', 'aria-label': '選択肢' });
    const btns = order.map((cid, k) => h('button', { class: 'choice', type: 'button', 'data-choice': cid, onclick: () => {
      btns.forEach((b) => { b.disabled = true; if (b.dataset.choice === q.correctId) b.classList.add('correct'); });
      btns[k].classList.add('picked'); if (cid !== q.correctId) btns[k].classList.add('wrong');
      finish(q, { selectedId: cid }, fb);
    } }, choiceBody(q, byC.get(cid), k)));
    wrap.append(...btns);
    return wrap;
  };
  const multiUI = (q, fb) => {
    const order = displayOrder(q);
    const byC = new Map(q.choices.map((c) => [c.id, c]));
    const picked = new Set();
    const submit = h('button', { class: 'btn primary block', type: 'button', disabled: true }, '選んだものを解答する');
    const btns = order.map((cid, k) => h('button', { class: 'choice', type: 'button', 'aria-pressed': 'false', 'data-choice': cid, onclick: (e) => {
      const b = e.currentTarget; if (picked.has(cid)) picked.delete(cid); else picked.add(cid);
      b.setAttribute('aria-pressed', String(picked.has(cid))); b.classList.toggle('picked', picked.has(cid)); submit.disabled = !picked.size;
    } }, choiceBody(q, byC.get(cid), k)));
    submit.addEventListener('click', () => {
      const want = new Set(q.correctIds || [q.correctId]);
      btns.forEach((b) => { b.disabled = true; const c = b.dataset.choice; if (want.has(c)) b.classList.add('correct'); else if (picked.has(c)) b.classList.add('wrong'); });
      submit.remove(); finish(q, { selectedIds: [...picked] }, fb);
    });
    return h('div', null, h('p', { class: 'small muted' }, '当てはまるものをすべて選んでください。'), h('div', { class: 'choices', role: 'group' }, btns), h('div', { style: 'margin-top:12px' }, submit));
  };
  const orderUI = (q, fb) => {
    const byC = new Map(q.choices.map((c) => [c.id, c]));
    const picked = [];
    const pickedBox = h('ol', { class: 'order-picked', 'aria-label': '選んだ順番' });
    const pool = h('div', { class: 'choices' });
    const items = displayOrder(q);
    const submit = h('button', { class: 'btn primary block', type: 'button', disabled: true });
    const draw = () => {
      fill(pickedBox, picked.map((cid, k) => h('li', null, h('button', { class: 'choice picked', type: 'button', 'aria-label': `${k + 1}番目：${byC.get(cid).text}（タップで取り消し）`, onclick: () => { picked.splice(k, 1); draw(); } },
        h('span', { class: 'key' }, String(k + 1)), h('span', null, byC.get(cid).text)))));
      fill(pool, items.filter((cid) => !picked.includes(cid)).map((cid) => h('button', { class: 'choice', type: 'button', onclick: () => { picked.push(cid); draw(); } }, h('span', { class: 'key' }, '＋'), h('span', null, byC.get(cid).text))));
      submit.disabled = picked.length !== q.choices.length;
      submit.textContent = submit.disabled ? `すべて並べてください（${picked.length}/${q.choices.length}）` : 'この順番で解答する';
    };
    submit.addEventListener('click', () => {
      pickedBox.querySelectorAll('button').forEach((b, k) => { b.disabled = true; b.classList.add(picked[k] === q.correctOrder[k] ? 'correct' : 'wrong'); });
      submit.remove(); pool.remove();
      finish(q, { order: [...picked] }, fb);
    });
    draw();
    return h('div', null, h('p', { class: 'small muted' }, '正しい順にタップしてください。選んだ項目をタップすると取り消せます。'), pickedBox, pool, h('div', { style: 'margin-top:12px' }, submit));
  };

  const drawResult = () => {
    store.clearSession('quiz');
    const ids = sess.ids;
    const ok = ids.filter((id) => sess.results[id]).length;
    const wrong = ids.filter((id) => sess.results[id] === false);
    fill(box,
      h('div', { class: 'card', style: 'text-align:center' }, h('div', { class: 'muted small' }, sess.title),
        h('div', { style: 'font-size:2rem;font-weight:700' }, `${ok} / ${ids.length}`), h('div', { class: 'muted' }, `正答率 ${Math.round((ok / ids.length) * 100)}%`)),
      wrong.length ? [h('h3', null, '間違えた問題'), h('ul', { class: 'list' }, wrong.map((id) => { const q = byId.get(id); return h('li', null, h('div', { class: 'row' }, h('span', { class: 'grow' }, h('span', { class: 'title', html: inline(q.prompt) }),
        h('span', { class: 'sub' }, '正解：', correctText(q), '　', q.blockIds?.[0] ? h('a', { href: `#/unit/${q.unitId}?b=${q.blockIds[0]}` }, '解説の段落へ') : null)))); }))] : h('p', null, 'すべて正解です。'),
      h('p', { class: 'small muted' }, '間違えた問題は「復習」に入ります。2回続けて正解すると外れます。正解した問題も、忘れる前に「今日の復習」で再出題します。'),
      h('div', { class: 'btn-row' }, wrong.length ? h('a', { class: 'btn primary', href: '#/quiz/review' }, '間違えた問題を復習') : null, h('a', { class: 'btn', href: '#/practice' }, '練習へ戻る')));
    toast('結果を記録しました');
  };
  drawQuestion();
  return { title: sess.title, node: box, resume: false };
}
