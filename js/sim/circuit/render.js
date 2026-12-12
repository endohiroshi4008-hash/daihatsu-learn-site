// 電気回路シミュレーター：回路図（SVG）の描画
// 回路図は回路データの座標から自動で描く。部品の状態は「外から見て分かること」だけを描く
// （スイッチは操作位置、リレー接点は通常の図記号どおり非作動の位置。内部の故障は描かない）。
import { GND } from './engine.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const f1 = (v) => Math.round(v * 10) / 10;
/** 線分 p→q を幅 w の長方形（タップ判定用）にする */
function band(p, q, w = 20) {
  const dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L * w / 2, ny = dx / L * w / 2;
  return [[p.x + nx, p.y + ny], [q.x + nx, q.y + ny], [q.x - nx, q.y - ny], [p.x - nx, p.y - ny]].map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ');
}
const HL = { wire: 0, ground: 0, connector: 8, fuse: 13, switch: 15, resistor: 16, sensor: 16, lamp: 12, motor: 13, battery: 7, regulator: 13, coil: 16, contact: 15 };

export function shortTag(e) {
  switch (e.type) {
    case 'fuse': return `${e.id} ${e.rating}A`;
    case 'resistor': return e.internal ? `${fmtR(e.R)}` : `${e.id} ${fmtR(e.R)}`;
    case 'battery': return `${e.V}V`;
    case 'regulator': return `${e.V}V`;
    default: return e.id;
  }
}
function fmtR(r) { return r >= 1000 ? `${r / 1000}kΩ` : `${r}Ω`; }

function geom(p1, p2, hl) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y, L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  const h = Math.min(hl, Math.max(0, L / 2 - 3));
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  return { ux, uy, L, h, mx, my, ang: Math.atan2(dy, dx) * 180 / Math.PI, s1: { x: mx - ux * h, y: my - uy * h }, s2: { x: mx + ux * h, y: my + uy * h } };
}

/** 部品の図記号（中心を原点、+x 方向が a→b、半長 h） */
function symbol(kind, h, o = {}) {
  switch (kind) {
    case 'resistor': return `<rect x="${-h}" y="-6" width="${2 * h}" height="12" class="sym-body"/>`;
    case 'sensor': return `<rect x="${-h}" y="-6" width="${2 * h}" height="12" class="sym-body"/><path d="M${-h + 2} 9 L${h - 2} -9 M${h - 2} -9 l-6 1 M${h - 2} -9 l-1 6" class="sym-line"/>`;
    case 'lamp': return `<circle r="${h}" class="sym-body lamp ${o.level || ''}"/><path d="M${-h * 0.7} ${-h * 0.7} L${h * 0.7} ${h * 0.7} M${-h * 0.7} ${h * 0.7} L${h * 0.7} ${-h * 0.7}" class="sym-line"/>`;
    case 'motor': return `<circle r="${h}" class="sym-body motor ${o.level || ''}"/><text class="sym-text" transform="rotate(${-o.ang})" text-anchor="middle" dy="4">M</text>`;
    case 'battery': return `<path d="M${-h} -13 V13" class="sym-line thick"/><path d="M${h} -7 V7" class="sym-line thicker"/><text class="sym-small" transform="translate(${-h - 6},-14) rotate(${-o.ang})" text-anchor="middle">+</text>`;
    case 'regulator': return `<circle r="${h}" class="sym-body"/><text class="sym-small" transform="rotate(${-o.ang})" text-anchor="middle" dy="3">REG</text>`;
    case 'fuse': return `<rect x="${-h}" y="-5" width="${2 * h}" height="10" rx="2" class="sym-body ${o.blown ? 'blown' : ''}"/>${o.blown ? `<path d="M${-h} 0 H-3 M3 0 H${h} M-3 -4 L3 4" class="sym-line"/>` : `<path d="M${-h} 0 H${h}" class="sym-line"/>`}`;
    case 'switch': case 'contact': {
      const end = o.closed ? `${h} 0` : `${h - 2} -12`;
      return `<circle cx="${-h}" r="2.5" class="sym-dot"/><circle cx="${h}" r="2.5" class="sym-dot"/><path d="M${-h} 0 L${end}" class="sym-line thick"/>`;
    }
    case 'coil': return `<rect x="${-h}" y="-7" width="${2 * h}" height="14" class="sym-body"/><path d="M${-h} 7 L${h} -7" class="sym-line"/>`;
    case 'connector': return `<path d="M${-h} -6 L${-2} 0 L${-h} 6 M${h} -6 L2 0 L${h} 6" class="sym-line"/>`;
    default: return '';
  }
}

/**
 * @param c 回路データ
 * @param v 表示用の情報 { sim, normalSim, potential, flow, probes:{red,black}, selected, reveal:[faults], showCompare, switches }
 */
export function renderSVG(c0, v) {
  // 座標などの数値は必ず数値に変換してから SVG に埋め込む（不正なデータによる属性注入を防ぐ）
  const num = (x, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d);
  const c = {
    ...c0,
    nodes: c0.nodes.map((n) => ({ ...n, x: num(n.x), y: num(n.y), lx: n.lx == null ? undefined : num(n.lx), ly: n.ly == null ? undefined : num(n.ly) })),
    elements: c0.elements.map((e) => ({ ...e, gx: e.gx == null ? undefined : num(e.gx), gy: e.gy == null ? undefined : num(e.gy), lx: e.lx == null ? undefined : num(e.lx), ly: e.ly == null ? undefined : num(e.ly), lanchor: ['start', 'middle', 'end'].includes(e.lanchor) ? e.lanchor : undefined })),
    boxes: (c0.boxes || []).map((b) => ({ ...b, x: num(b.x), y: num(b.y), w: num(b.w), h: num(b.h) })),
  };
  const W = num(c.view?.w, 360) || 360, H = num(c.view?.h, 300) || 300;
  const node = Object.fromEntries(c.nodes.map((n) => [n.id, n]));
  const sim = v.sim?.ok ? v.sim : null;
  const st = sim?.state;
  const loads = Object.fromEntries((sim?.loads || []).map((l) => [l.id, l]));
  const out = [];
  out.push(`<svg viewBox="0 0 ${W} ${H}" class="simc-svg" role="img" aria-label="${esc(c.title)}の回路図（教育用の仮想回路）" xmlns="http://www.w3.org/2000/svg">`);
  out.push('<defs><marker id="simc-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="flow-arrow"/></marker></defs>');
  for (const b of c.boxes || []) {
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="6" class="simc-box"/><text x="${b.x + b.w - 6}" y="${b.y + 14}" text-anchor="end" class="simc-boxlabel">${esc(b.label)}</text>`);
  }
  const hits = [];
  const layers = { sel: [], base: [], flow: [], sym: [], label: [], mark: [] };
  const segs = [];
  for (const e of c.elements) {
    const parts = e.type === 'relay'
      ? [{ key: `${e.id}:coil`, a: e.a, b: e.b, kind: 'coil' }, { key: `${e.id}:contact`, a: e.ca, b: e.cb, kind: 'contact' }]
      : [{ key: e.id, a: e.a, b: e.b, kind: e.type }];
    for (const p of parts) {
      const p1 = node[p.a];
      if (!p1) continue;
      if (e.type === 'ground') {
        const g = { x: e.gx ?? p1.x, y: e.gy ?? p1.y + 30 };
        segs.push({ e, p, p1, p2: g });
        layers.base.push(`<path d="M${p1.x} ${p1.y} L${g.x} ${g.y}" class="w ${e.internal ? 'internal' : ''}"/>`);
        layers.sym.push(`<path d="M${g.x - 10} ${g.y} H${g.x + 10} M${g.x - 6} ${g.y + 4} H${g.x + 6} M${g.x - 2.5} ${g.y + 8} H${g.x + 2.5}" class="sym-line"/>`);
        if (v.selected === e.id) layers.sel.push(`<path d="M${p1.x} ${p1.y} L${g.x} ${g.y}" class="sel"/>`);
        hits.push(`<polygon points="${band(p1, { x: g.x, y: g.y - 6 }, 16)}" class="hit-el" data-el="${esc(e.id)}"><title>${esc(e.label)}</title></polygon>`);
        hits.push(`<circle cx="${g.x}" cy="${g.y + 4}" r="11" class="hit-node" data-node="${GND}"><title>ボディアース</title></circle>`);
        layers.label.push(`<text x="${g.x + 12}" y="${g.y + 9}" class="el-label small">${esc(e.id)}</text>`);
        continue;
      }
      const p2 = node[p.b];
      if (!p2) continue;
      const G = geom(p1, p2, HL[p.kind] ?? 12);
      segs.push({ e, p, p1, p2, G });
      const cls = `w ${e.internal ? 'internal' : ''}`;
      if (G.h > 0) layers.base.push(`<path d="M${p1.x} ${p1.y} L${f1(G.s1.x)} ${f1(G.s1.y)} M${f1(G.s2.x)} ${f1(G.s2.y)} L${p2.x} ${p2.y}" class="${cls}"/>`);
      else layers.base.push(`<path d="M${p1.x} ${p1.y} L${p2.x} ${p2.y}" class="${cls}"/>`);
      const o = { ang: G.ang, level: loads[e.id]?.level };
      if (p.kind === 'switch') o.closed = (st?.switches?.[e.id] ?? v.switches?.[e.id] ?? e.state) === 'on';
      if (p.kind === 'contact') o.closed = !!e.nc;
      if (p.kind === 'fuse') o.blown = loads[e.id]?.level === 'ng';
      if (G.h > 0) layers.sym.push(`<g transform="translate(${f1(G.mx)} ${f1(G.my)}) rotate(${f1(G.ang)})">${symbol(p.kind, G.h, o)}</g>`);
      if (v.selected === e.id) layers.sel.push(`<path d="M${p1.x} ${p1.y} L${p2.x} ${p2.y}" class="sel"/>`);
      hits.push(`<polygon points="${band({ x: p1.x + G.ux * 9, y: p1.y + G.uy * 9 }, { x: p2.x - G.ux * 9, y: p2.y - G.uy * 9 }, G.h > 0 ? 24 : 16)}" class="hit-el" data-el="${esc(e.id)}" data-part="${esc(p.key)}"><title>${esc(e.label)}</title></polygon>`);
      // ラベル：横向きは上、縦向きは左右の空いている側
      if (p.kind !== 'wire' || v.potential) {
        const horiz = Math.abs(G.ux) > 0.7;
        let lx, ly, anchor;
        if (horiz) { lx = G.mx; ly = G.my + (G.h ? 22 : 14); anchor = 'middle'; }
        else { const left = G.mx > W / 2; lx = G.mx + (left ? -(G.h ? 16 : 6) : (G.h ? 16 : 6)); ly = G.my + 4; anchor = left ? 'end' : 'start'; }
        if (e.lx != null) { lx = G.mx + e.lx; ly = G.my + e.ly; anchor = e.lanchor || 'middle'; }
        if (p.kind !== 'wire' && !(p.kind === 'contact')) layers.label.push(`<text x="${f1(lx)}" y="${f1(ly)}" text-anchor="${anchor}" class="el-label">${esc(p.kind === 'coil' ? e.id : shortTag(e))}</text>`);
      }
      if (p.kind === 'coil') {
        const cp1 = node[e.ca], cp2 = node[e.cb];
        if (cp1 && cp2) {
          const cm = { x: (cp1.x + cp2.x) / 2, y: (cp1.y + cp2.y) / 2 };
          layers.sym.push(`<path d="M${f1(G.mx)} ${f1(G.my - 8)} L${f1(cm.x)} ${f1(cm.y + 4)}" class="sym-link"/>`);
        }
      }
    }
  }
  // 電流の流れ
  if (v.flow && sim) {
    for (const s of segs) {
      const part = sim.parts[s.p.key];
      let i = part?.I ?? 0;
      if (s.e.type === 'ground') i = sim.parts[s.e.id]?.I ?? 0;
      if (Math.abs(i) < 1e-3) continue;
      const [q1, q2] = i >= 0 ? [s.p1, s.p2] : [s.p2, s.p1];
      const mx = (q1.x + q2.x) / 2, my = (q1.y + q2.y) / 2;
      layers.flow.push(`<polyline points="${q1.x},${q1.y} ${f1(mx)},${f1(my)} ${q2.x},${q2.y}" class="flow${Math.abs(i) > 20 ? ' big' : ''}" marker-mid="url(#simc-arrow)"/>`);
    }
  }
  // 故障箇所（回答後・自由操作モード）
  for (const f of v.reveal || []) {
    const s = segs.find((x) => x.e.id === f.target);
    if (!s) continue;
    const mx = s.G ? s.G.mx : (s.p1.x + s.p2.x) / 2, my = s.G ? s.G.my : (s.p1.y + s.p2.y) / 2;
    layers.mark.push(`<g class="fault-mark"><circle cx="${f1(mx)}" cy="${f1(my)}" r="17"/><text x="${f1(mx + 14)}" y="${f1(my - 14)}">故障</text></g>`);
  }
  out.push(`<g class="layer-sel">${layers.sel.join('')}</g><g class="layer-base">${layers.base.join('')}</g><g class="layer-flow">${layers.flow.join('')}</g><g class="layer-sym">${layers.sym.join('')}</g><g class="layer-label">${layers.label.join('')}</g>`);
  // 節点
  const nodeOut = [];
  for (const n of c.nodes) {
    if (n.hidden) continue;
    const deg = c.elements.filter((e) => [e.a, e.b, e.ca, e.cb].includes(n.id)).length;
    nodeOut.push(`<circle cx="${n.x}" cy="${n.y}" r="${deg > 2 ? 3.5 : 2.8}" class="node${n.internal ? ' internal' : ''}"/>`);
    let lx = n.x + (n.lx ?? 6);
    const ly = n.y + (n.ly ?? -6);
    let anchorEnd = (n.lx ?? 6) < 0;
    let tag = esc(n.label ?? n.id);
    let plain = String(n.label ?? n.id);
    if (v.potential && sim) {
      const val = sim.V[n.id];
      const txt = val == null ? '不定' : `${(Math.abs(val) < 0.05 ? 0 : val).toFixed(1)}V`;
      let cmp = '';
      if (v.showCompare && v.normalSim?.ok) {
        const nv = v.normalSim.V[n.id];
        const ntxt = nv == null ? '不定' : `${(Math.abs(nv) < 0.05 ? 0 : nv).toFixed(1)}V`;
        if (ntxt !== txt) cmp = ` <tspan class="pot-normal">(正常${ntxt})</tspan>`;
      }
      tag += ` <tspan class="pot ${val == null ? 'float' : ''}">${txt}</tspan>${cmp}`;
      plain += ` ${txt}${cmp ? ' (正常00.0V)' : ''}`;
    }
    // 右端・左端からはみ出す場合は向きを変える（全角は広めに見積もる）
    const width = [...plain].reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? 10.5 : 6.3), 0);
    if (!anchorEnd && lx + width > W - 2) { anchorEnd = true; lx = n.x - 6; }
    if (anchorEnd && lx - width < 2) { anchorEnd = false; lx = n.x + 6; }
    nodeOut.push(`<text x="${lx}" y="${ly}" class="node-label" ${anchorEnd ? 'text-anchor="end"' : ''}>${tag}</text>`);
    hits.push(`<circle cx="${n.x}" cy="${n.y}" r="13" class="hit-node" data-node="${esc(n.id)}"><title>${esc(n.label ?? n.id)}点</title></circle>`);
  }
  out.push(`<g class="layer-node">${nodeOut.join('')}</g>`);
  out.push(`<g class="layer-mark">${layers.mark.join('')}</g>`);
  // プローブ
  const probeAt = (id) => {
    if (id === GND) { const g = c.elements.find((e) => e.type === 'ground' && !e.internal); return g ? { x: g.gx, y: g.gy + 4 } : null; }
    return node[id];
  };
  for (const [k, id] of Object.entries(v.probes || {})) {
    if (!id) continue;
    const p = probeAt(id);
    if (p) out.push(`<g class="probe ${k}"><circle cx="${p.x}" cy="${p.y}" r="8"/><text x="${p.x}" y="${p.y + 3.5}" text-anchor="middle">${k === 'red' ? '+' : '−'}</text></g>`);
  }
  out.push(`<g class="layer-hit">${hits.join('')}</g>`);
  out.push('</svg>');
  return out.join('');
}
