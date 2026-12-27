#!/usr/bin/env node
// =============================================================================
// scripts/erd/build-erd.mjs -- Menggambar ERD BHAP dari scripts/erd/schema.json.
//
//   node scripts/erd/build-erd.mjs            # docs/erd-bhap.drawio + .svg + .drawio.png
//   node scripts/erd/build-erd.mjs --no-png   # tanpa PNG (tanpa Edge/Chrome)
//
// schema.json berisi kolom tiap tabel sesuai skema hasil semua file SQL
// (bhap-api/sql, auth/sql, notification/sql). Tambah tabel/kolom baru di sana,
// lalu jalankan ulang. Letak tabel diatur di LAYOUT di bawah; garis relasi
// dicari otomatis (orthogonal, menghindari tabel), jadi tidak perlu diatur.
//
// PNG dibuat dari SVG dengan Microsoft Edge / Chrome mode headless.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const outDir = path.join(root, 'docs');
const schema = JSON.parse(fs.readFileSync(path.join(here, 'schema.json'), 'utf8'));

// ---------------------------------------------------------------------------
// Tata letak
// ---------------------------------------------------------------------------
const W = 340; // lebar tabel
const HEAD = 46; // tinggi judul tabel
const ROW = 20; // tinggi baris kolom
const COL_X = (i) => 40 + i * 450;
const ROW1_Y = 200;
const ROW2_Y = 830;
const GAP = 70;

const GROUPS = {
  user: { label: 'Pengguna & cabang', color: '#5b21b6' },
  catalog: { label: 'Katalog properti', color: '#0f766e' },
  product: { label: 'Produk bunga & simulasi', color: '#0e7490' },
  app: { label: 'Pengajuan', color: '#1d4ed8' },
  process: { label: 'Proses kredit', color: '#2563eb' },
  akad: { label: 'Akad & SPK', color: '#be185d' },
  integ: { label: 'Integrasi & audit', color: '#c2410c' },
};

const LAYOUT = [
  // [kolom, baris, grup, tabel...] -- tabel ditumpuk ke bawah
  [0, 1, 'user', 'gry_devices'],
  [1, 1, 'user', 'gry_applicant_identities'],
  [2, 1, 'user', 'gry_app_users'],
  [3, 1, 'app', 'gry_app_confirmations', 'gry_inbox_notifications'],
  [4, 1, 'user', 'gry_branches'],
  [0, 2, 'catalog', 'gry_developers', 'gry_properties', 'gry_property_images', 'gry_property_facilities'],
  [1, 2, 'product', 'gry_rates', 'gry_simulation_parameters', 'gry_simulations'],
  [2, 2, 'app', 'gry_applications', 'gry_application_counters'],
  [3, 2, 'process', 'gry_documents', 'gry_scores', 'gry_status_history', 'gry_approvals', 'gry_revision_requests'],
  [4, 2, 'akad', 'gry_akad_schedules', 'gry_credit_letters'],
  [5, 2, 'integ', 'gry_outbox_events', 'gry_auth_outbox_events', 'gry_notifications', 'gry_audit_logs'],
];

const COLUMN_LABELS = [
  [0, 'Katalog properti'],
  [1, 'Produk bunga & simulasi'],
  [2, 'Pengajuan'],
  [3, 'Proses kredit'],
  [4, 'Akad & SPK'],
  [5, 'Integrasi, notifikasi & audit'],
];

// Relasi yang digambar: [tabel, kolom FK, tabel tujuan, kolom tujuan, jenis]
// jenis: 'fk' (FK di database) | 'one' (1:1) | 'logic' (tanpa FK, lewat event_id)
const EDGES = [
  ['gry_properties', 'developers_id', 'gry_developers', 'developers_id'],
  ['gry_property_images', 'properties_id', 'gry_properties', 'properties_id'],
  ['gry_property_facilities', 'properties_id', 'gry_properties', 'properties_id'],
  ['gry_simulations', 'properties_id', 'gry_properties', 'properties_id'],
  ['gry_simulations', 'rates_id', 'gry_rates', 'rates_id'],
  ['gry_simulations', 'app_users_id', 'gry_app_users', 'app_users_id'],
  ['gry_simulation_parameters', 'preview_rates_id', 'gry_rates', 'rates_id'],
  ['gry_applications', 'app_users_id', 'gry_app_users', 'app_users_id'],
  ['gry_applications', 'properties_id', 'gry_properties', 'properties_id'],
  ['gry_applications', 'rates_id', 'gry_rates', 'rates_id'],
  ['gry_applications', 'branches_id', 'gry_branches', 'branches_id'],
  ['gry_applications', 'previous_applications_id', 'gry_applications', 'applications_id'],
  ['gry_app_users', 'branches_id', 'gry_branches', 'branches_id'],
  ['gry_app_users', 'preferred_branches_id', 'gry_branches', 'branches_id'],
  ['gry_applicant_identities', 'app_users_id', 'gry_app_users', 'app_users_id', 'one'],
  ['gry_devices', 'app_users_id', 'gry_app_users', 'app_users_id'],
  ['gry_inbox_notifications', 'app_users_id', 'gry_app_users', 'app_users_id'],
  ['gry_inbox_notifications', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_app_confirmations', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_app_confirmations', 'app_users_id', 'gry_app_users', 'app_users_id'],
  ['gry_documents', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_scores', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_status_history', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_approvals', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_revision_requests', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_akad_schedules', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_akad_schedules', 'branches_id', 'gry_branches', 'branches_id'],
  ['gry_credit_letters', 'applications_id', 'gry_applications', 'applications_id'],
  ['gry_credit_letters', 'akad_schedules_id', 'gry_akad_schedules', 'akad_schedules_id'],
  ['gry_outbox_events', 'event_id', 'gry_notifications', 'event_id', 'logic'],
  ['gry_auth_outbox_events', 'event_id', 'gry_notifications', 'event_id', 'logic'],
];

// FK "pelaku" ke gry_app_users (siapa yang mengerjakan). Tidak digambar sebagai
// garis supaya diagram terbaca; ditandai di barisnya.
const ACTOR_FKS = {
  gry_documents: ['verified_by'],
  gry_status_history: ['changed_by'],
  gry_approvals: ['reviewer_id'],
  gry_revision_requests: ['requested_by'],
  gry_akad_schedules: ['created_by'],
  gry_credit_letters: ['generated_by'],
  gry_simulation_parameters: ['updated_by'],
  gry_audit_logs: ['changed_by'],
};

// ---------------------------------------------------------------------------
// Posisi tabel
// ---------------------------------------------------------------------------
const tables = {};
for (const [col, row, group, ...names] of LAYOUT) {
  let y = row === 1 ? ROW1_Y : ROW2_Y;
  for (const name of names) {
    const def = schema[name];
    if (!def) throw new Error(`Tabel ${name} tidak ada di schema.json`);
    const h = HEAD + def.cols.length * ROW;
    tables[name] = { name, ...def, group, x: COL_X(col), y, w: W, h };
    y += h + GAP;
  }
}
const missing = Object.keys(schema).filter((n) => !tables[n]);
if (missing.length) throw new Error(`Belum ada di LAYOUT: ${missing.join(', ')}`);

const rowY = (t, colName) => {
  const i = t.cols.findIndex((c) => c.name === colName);
  if (i < 0) throw new Error(`${t.name}.${colName} tidak ada`);
  return t.y + HEAD + i * ROW + ROW / 2;
};

const maxX = Math.max(...Object.values(tables).map((t) => t.x + t.w)) + 60;
const maxY = Math.max(...Object.values(tables).map((t) => t.y + t.h)) + 60;
const WIDTH = Math.ceil(maxX / 10) * 10;
const HEIGHT = Math.ceil(maxY / 10) * 10;

// Label kolom (juga jadi penghalang garis).
const labels = COLUMN_LABELS.map(([col, text]) => ({ x: COL_X(col), y: ROW2_Y - 44, w: W, h: 26, text }));
labels.push({ x: COL_X(0), y: ROW1_Y - 44, w: W * 3, h: 26, text: 'Pengguna, cabang & interaksi nasabah' });

// ---------------------------------------------------------------------------
// Router orthogonal (A* di grid 10 px)
// ---------------------------------------------------------------------------
const G = 10;
const GW = WIDTH / G;
const GH = HEIGHT / G;
const blocked = new Uint8Array(GW * GH);
const used = new Map(); // cell -> [{dir, target}]
const idx = (x, y) => y * GW + x;

function block(x, y, w, h, margin) {
  const x0 = Math.max(0, Math.floor((x - margin) / G));
  const y0 = Math.max(0, Math.floor((y - margin) / G));
  const x1 = Math.min(GW - 1, Math.ceil((x + w + margin) / G));
  const y1 = Math.min(GH - 1, Math.ceil((y + h + margin) / G));
  for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) blocked[idx(xx, yy)] = 1;
}
for (const t of Object.values(tables)) block(t.x, t.y, t.w, t.h, 10);
for (const l of labels) block(l.x, l.y, l.w, l.h, 0);

const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

class Heap {
  constructor() {
    this.a = [];
  }
  push(n) {
    const a = this.a;
    a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

const BEND = 12;
const OVERLAP = 14;
const CROSS = 4;

function route(start, startDir, goal, goalDir, targetKey) {
  // start/goal dalam sel grid; startDir = arah keluar dari tabel; goalDir = arah masuk ke tabel
  const key = (x, y, d) => (idx(x, y) << 2) | d;
  const best = new Map();
  const heap = new Heap();
  const h = (x, y) => Math.abs(x - goal[0]) + Math.abs(y - goal[1]);
  const s = { x: start[0], y: start[1], d: startDir, g: 0, f: h(start[0], start[1]), prev: null };
  heap.push(s);
  best.set(key(s.x, s.y, s.d), 0);
  while (heap.size) {
    const n = heap.pop();
    if (n.x === goal[0] && n.y === goal[1]) {
      const cost = n.g + (n.d === goalDir ? 0 : BEND);
      if (n.d === goalDir || n.prev === null) return { node: n, cost };
    }
    if (n.g > (best.get(key(n.x, n.y, n.d)) ?? Infinity)) continue;
    for (let d = 0; d < 4; d++) {
      if (d === ((n.d + 2) & 3)) continue; // tidak berbalik
      const nx = n.x + DIRS[d][0];
      const ny = n.y + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const atGoal = nx === goal[0] && ny === goal[1];
      if (blocked[idx(nx, ny)] && !atGoal) continue;
      let g = n.g + 1 + (d === n.d ? 0 : BEND);
      const marks = used.get(idx(nx, ny));
      if (marks) {
        for (const m of marks) {
          if (m.target === targetKey) continue; // garis ke titik yang sama boleh menyatu
          g += (m.dir & 1) === (d & 1) ? OVERLAP : CROSS;
        }
      }
      if (atGoal && d !== goalDir) g += BEND;
      const k = key(nx, ny, d);
      if (g >= (best.get(k) ?? Infinity)) continue;
      best.set(k, g);
      heap.push({ x: nx, y: ny, d, g, f: g + h(nx, ny), prev: n });
    }
  }
  return null;
}

function cellsOf(node) {
  const out = [];
  for (let n = node; n; n = n.prev) out.push(n);
  return out.reverse();
}

function simplify(points) {
  const out = [];
  for (const p of points) {
    out.push(p);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) out.splice(-2, 1);
      else break;
    }
  }
  return out;
}

const STUB = 24; // jarak ujung garis dari sisi tabel

function sides(t, y) {
  return [
    { side: 'L', x: t.x, y, out: [t.x - STUB, y], dir: 2 },
    { side: 'R', x: t.x + t.w, y, out: [t.x + t.w + STUB, y], dir: 0 },
  ];
}

const routed = [];
// Garis pendek dulu: jalur terbaiknya diambil lebih awal.
const order = EDGES.map((e, i) => {
  const a = tables[e[0]];
  const b = tables[e[2]];
  return { e, i, dist: Math.abs(a.x - b.x) + Math.abs(rowY(a, e[1]) - rowY(b, e[3])) };
}).sort((p, q) => p.dist - q.dist);

for (const { e } of order) {
  const [from, fromCol, to, toCol, kind = 'fk'] = e;
  const a = tables[from];
  const b = tables[to];
  const ya = rowY(a, fromCol);
  const yb = rowY(b, toCol);
  const targetKey = `${to}.${toCol}`;
  let bestRes = null;
  for (const sa of sides(a, ya)) {
    for (const sb of sides(b, yb)) {
      if (from === to && sa.side !== sb.side) continue;
      const start = [Math.round(sa.out[0] / G), Math.round(sa.out[1] / G)];
      const goal = [Math.round(sb.out[0] / G), Math.round(sb.out[1] / G)];
      const goalDir = (sb.dir + 2) & 3; // masuk ke tabel = berlawanan arah keluar sisi
      const res = route(start, sa.dir, goal, goalDir, targetKey);
      if (res && (!bestRes || res.cost < bestRes.cost)) bestRes = { ...res, sa, sb };
    }
  }
  if (!bestRes) throw new Error(`Tidak ada jalur untuk ${from}.${fromCol} -> ${to}`);
  const cells = cellsOf(bestRes.node);
  for (const c of cells) {
    const k = idx(c.x, c.y);
    if (!used.has(k)) used.set(k, []);
    used.get(k).push({ dir: c.d, target: targetKey });
  }
  const pts = simplify([
    [bestRes.sa.x, ya],
    ...cells.map((c) => [c.x * G, c.y * G]),
    [bestRes.sb.x, yb],
  ]);
  // Rapikan: titik grid di sekitar port disejajarkan dengan baris kolom.
  pts[1][1] = ya;
  pts[pts.length - 2][1] = yb;
  routed.push({ from, fromCol, to, toCol, kind, pts: simplify(pts), sa: bestRes.sa, sb: bestRes.sb });
}

// ---------------------------------------------------------------------------
// Kardinalitas
// ---------------------------------------------------------------------------
function cardinality(r) {
  const fk = tables[r.from].cols.find((c) => c.name === r.fromCol);
  if (r.kind === 'one') return { child: 'zeroOne', parent: 'one' };
  if (r.kind === 'logic') return { child: 'zeroMany', parent: 'one' };
  return { child: 'zeroMany', parent: fk.nn ? 'one' : 'zeroOne' };
}

// ---------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textW = (s, size) => s.length * size * 0.56;

const BADGE = { PK: '#a16207', FK: '#1d4ed8', UK: '#7c3aed' };
const MARK = {
  ENC: { text: 'ENC', fill: '#fef3c7', stroke: '#d97706', color: '#92400e' },
  'ENC (name/email)': { text: 'ENC name/email', fill: '#fef3c7', stroke: '#d97706', color: '#92400e' },
  HMAC: { text: 'HMAC', fill: '#ede9fe', stroke: '#8b5cf6', color: '#5b21b6' },
  MASK: { text: 'MASK', fill: '#f1f5f9', stroke: '#94a3b8', color: '#334155' },
  ACTOR: { text: '→ app_users', fill: '#eff6ff', stroke: '#93c5fd', color: '#1d4ed8' },
};
const OWNER_LABEL = { 'bhap-api': 'ditulis oleh bhap-api', auth: 'ditulis oleh auth', notification: 'ditulis oleh notification' };

function pill(x, y, mark) {
  const m = MARK[mark];
  const w = textW(m.text, 9) + 10;
  return {
    w,
    svg:
      `<rect x="${x}" y="${y - 7}" width="${w.toFixed(1)}" height="14" rx="7" fill="${m.fill}" stroke="${m.stroke}" stroke-width="0.8"/>` +
      `<text x="${(x + w / 2).toFixed(1)}" y="${y + 3}" font-size="9" font-weight="600" fill="${m.color}" text-anchor="middle">${esc(m.text)}</text>`,
  };
}

function tableSvg(t) {
  const color = GROUPS[t.group].color;
  const actors = ACTOR_FKS[t.name] ?? [];
  let s = `<g>`;
  s += `<rect x="${t.x + 2}" y="${t.y + 3}" width="${t.w}" height="${t.h}" rx="8" fill="#0f172a" opacity="0.08"/>`;
  s += `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="8" fill="#ffffff" stroke="${color}" stroke-width="1.2"/>`;
  s += `<path d="M${t.x} ${t.y + HEAD} V${t.y + 8} a8 8 0 0 1 8 -8 H${t.x + t.w - 8} a8 8 0 0 1 8 8 V${t.y + HEAD} Z" fill="${color}"/>`;
  s += `<text x="${t.x + t.w / 2}" y="${t.y + 21}" font-size="14.5" font-weight="700" fill="#ffffff" text-anchor="middle">${esc(t.name)}</text>`;
  s += `<text x="${t.x + t.w / 2}" y="${t.y + 37}" font-size="10" fill="#ffffff" opacity="0.85" text-anchor="middle">${esc(OWNER_LABEL[t.owner])}</text>`;
  t.cols.forEach((c, i) => {
    const y = t.y + HEAD + i * ROW;
    const cy = y + ROW / 2;
    const isPk = c.keys.includes('PK');
    if (isPk) s += `<rect x="${t.x + 1}" y="${y}" width="${t.w - 2}" height="${ROW}" fill="#fef9c3"/>`;
    else if (i % 2 === 1) s += `<rect x="${t.x + 1}" y="${y}" width="${t.w - 2}" height="${ROW}" fill="#f8fafc"/>`;
    if (i === t.cols.length - 1) {
      // sudut bawah membulat: tutup ulang garis tepi
    }
    const badge = c.keys.join('·');
    if (badge) {
      const bc = BADGE[c.keys[0]];
      s += `<text x="${t.x + 9}" y="${cy + 3.5}" font-size="9.5" font-weight="700" fill="${bc}">${badge}</text>`;
    }
    const nameX = t.x + 44;
    const weight = c.nn || isPk ? '600' : '400';
    const fill = c.nn || isPk ? '#0f172a' : '#475569';
    const deco = isPk ? ' text-decoration="underline"' : '';
    s += `<text x="${nameX}" y="${cy + 4}" font-size="11.5" font-weight="${weight}" fill="${fill}"${deco}>${esc(c.name)}</text>`;
    // Tanda rata kanan, tepat sebelum tipe data (Consolas 9.5px ~ 5.25 px/karakter).
    const marks = [];
    if (c.mark) marks.push(c.mark);
    if (actors.includes(c.name)) marks.push('ACTOR');
    let px = t.x + t.w - 9 - c.type.length * 5.25 - 8;
    for (const m of marks) {
      const w = textW(MARK[m].text, 9) + 10;
      px -= w;
      s += pill(px, cy, m).svg;
      px -= 4;
    }
    s += `<text x="${t.x + t.w - 9}" y="${cy + 3.5}" font-size="9.5" font-family="Consolas, 'Cascadia Mono', monospace" fill="#64748b" text-anchor="end">${esc(c.type)}</text>`;
  });
  s += `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="8" fill="none" stroke="${color}" stroke-width="1.2"/>`;
  s += `</g>`;
  return s;
}

// Penanda crow's foot di ujung garis. (x,y) = titik di sisi tabel, dir = arah dari tabel ke luar.
function markerSvg(x, y, outward, type, color) {
  const sx = outward; // +1 keluar ke kanan, -1 ke kiri
  const at = (d) => x + sx * d;
  const bar = (d) => `<line x1="${at(d)}" y1="${y - 7}" x2="${at(d)}" y2="${y + 7}" stroke="${color}" stroke-width="1.6"/>`;
  const circle = (d) => `<circle cx="${at(d)}" cy="${y}" r="4" fill="#ffffff" stroke="${color}" stroke-width="1.6"/>`;
  const crow = () =>
    `<path d="M${at(0)} ${y - 7} L${at(11)} ${y} L${at(0)} ${y + 7}" fill="none" stroke="${color}" stroke-width="1.6"/>`;
  switch (type) {
    case 'one':
      return bar(6) + bar(11);
    case 'zeroOne':
      return bar(6) + circle(16);
    case 'zeroMany':
      return crow() + circle(16);
    default:
      return '';
  }
}

function pathD(pts) {
  const R = 8;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(R, l1 / 2, l2 / 2);
    const ax = cx - ((cx - px) / l1) * r;
    const ay = cy - ((cy - py) / l1) * r;
    const bx = cx + ((nx - cx) / l2) * r;
    const by = cy + ((ny - cy) / l2) * r;
    d += ` L${ax.toFixed(1)} ${ay.toFixed(1)} Q${cx} ${cy} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${last[0]} ${last[1]}`;
  return d;
}

function edgeColor(r) {
  if (r.kind === 'logic') return '#c2410c';
  return GROUPS[tables[r.from].group].color;
}

const LEGEND_Y = 96;
function legendSvg() {
  const parts = [];
  const pad = 16;
  // Kotak 1: kelompok tabel
  {
    let x = pad;
    let body = `<text x="${x}" y="4" font-size="11" font-weight="700" fill="#334155">Kelompok tabel</text>`;
    for (const g of Object.values(GROUPS)) {
      body += `<rect x="${x}" y="18" width="14" height="14" rx="3" fill="${g.color}"/>`;
      body += `<text x="${x + 20}" y="29" font-size="11" fill="#334155">${esc(g.label)}</text>`;
      x += 20 + textW(g.label, 11) + 18;
    }
    parts.push({ w: x - 18 + pad, body });
  }
  // Kotak 2: tanda kolom
  {
    let x = pad;
    let body = `<text x="${x}" y="4" font-size="11" font-weight="700" fill="#334155">Tanda kolom</text>`;
    const items = [
      [null, 'PK / FK / UK = primary / foreign / unique key'],
      ['ENC', 'dienkripsi AES-256-GCM'],
      ['HMAC', 'blind index'],
      ['MASK', 'disamarkan'],
      ['ACTOR', 'FK pelaku ke gry_app_users (tanpa garis)'],
    ];
    for (const [m, label] of items) {
      if (m) {
        const p = pill(x, 25, m);
        body += p.svg;
        x += p.w + 6;
      }
      body += `<text x="${x}" y="29" font-size="11" fill="#334155">${esc(label)}</text>`;
      x += textW(label, 11) + 18;
    }
    body += `<text x="${pad}" y="46" font-size="10" fill="#64748b">Nama tebal = NOT NULL · baris kuning = primary key</text>`;
    parts.push({ w: x - 18 + pad, body });
  }
  // Kotak 3: relasi
  {
    const c = '#475569';
    let x = pad;
    let body = `<text x="${x}" y="4" font-size="11" font-weight="700" fill="#334155">Relasi</text>`;
    // penanda kiri digambar ke arah dalam garis
    const inward = (y, type) => markerSvg(x, y, 1, type, c);
    body += `<line x1="${x}" y1="25" x2="${x + 64}" y2="25" stroke="${c}" stroke-width="1.6"/>` + inward(25, 'zeroMany') + markerSvg(x + 64, 25, -1, 'one', c);
    body += `<text x="${x + 76}" y="29" font-size="11" fill="#334155">0..N ke tepat 1</text>`;
    const x2 = x + 76 + textW('0..N ke tepat 1', 11) + 24;
    body += `<line x1="${x2}" y1="25" x2="${x2 + 64}" y2="25" stroke="${c}" stroke-width="1.6"/>` + markerSvg(x2, 25, 1, 'zeroMany', c) + markerSvg(x2 + 64, 25, -1, 'zeroOne', c);
    body += `<text x="${x2 + 76}" y="29" font-size="11" fill="#334155">0..N ke 0..1 (FK boleh kosong)</text>`;
    body += `<line x1="${x}" y1="43" x2="${x + 64}" y2="43" stroke="#c2410c" stroke-width="1.6" stroke-dasharray="6 4"/>`;
    body += `<text x="${x + 76}" y="47" font-size="11" fill="#334155">relasi logis lewat event_id (RabbitMQ, tanpa FK)</text>`;
    parts.push({ w: Math.max(x2 + 76 + textW('0..N ke 0..1 (FK boleh kosong)', 11), x + 76 + textW('relasi logis lewat event_id (RabbitMQ, tanpa FK)', 11)) + pad, body });
  }
  // Susun ke kanan, kotak terakhir mengisi sisa lebar.
  const gap = 16;
  const total = WIDTH - 80;
  const used = parts.reduce((a, p) => a + p.w, 0) + gap * (parts.length - 1);
  parts[parts.length - 1].w += Math.max(0, total - used);
  let s = '';
  let x = 40;
  for (const p of parts) {
    s += `<g transform="translate(${x} ${LEGEND_Y})"><rect x="0" y="-14" width="${p.w.toFixed(0)}" height="68" rx="8" fill="#ffffff" stroke="#e2e8f0"/>${p.body}</g>`;
    x += p.w + gap;
  }
  if (x - gap > WIDTH - 40 + 1) console.warn('legenda melebihi lebar diagram');
  return s;
}

function buildSvg() {
  const fkCount = EDGES.filter((e) => (e[4] ?? 'fk') !== 'logic').length + Object.values(ACTOR_FKS).flat().length;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="'Segoe UI', 'Inter', Arial, sans-serif">`;
  s += `<rect width="100%" height="100%" fill="#f8fafc"/>`;
  s += `<text x="40" y="50" font-size="26" font-weight="700" fill="#0f172a">ERD BHAP — KPR Online</text>`;
  s += `<text x="40" y="74" font-size="13" fill="#475569">${Object.keys(tables).length} tabel · ${fkCount} foreign key · Oracle (skema bersama bhap-api, auth, notification) · sesuai SQL sampai 21-cek-validasi-tolak-awal.sql</text>`;
  s += legendSvg();
  for (const l of labels) {
    s += `<text x="${l.x}" y="${l.y + 18}" font-size="13" font-weight="700" fill="#64748b" letter-spacing="0.6">${esc(l.text.toUpperCase())}</text>`;
  }
  // Garis di bawah tabel
  for (const r of routed) {
    const color = edgeColor(r);
    const dash = r.kind === 'logic' ? ' stroke-dasharray="6 4"' : '';
    s += `<path d="${pathD(r.pts)}" fill="none" stroke="${color}" stroke-width="1.5" opacity="0.85"${dash}/>`;
  }
  for (const t of Object.values(tables)) s += tableSvg(t);
  // Penanda di atas tabel. Beberapa garis bisa bertemu di satu port PK:
  // penandanya digambar sekali (tepat satu bila ada FK NOT NULL).
  const parentPorts = new Map();
  for (const r of routed) {
    const color = edgeColor(r);
    const card = cardinality(r);
    const [x0, y0] = r.pts[0];
    s += markerSvg(x0, y0, r.sa.side === 'R' ? 1 : -1, card.child, color);
    const [x1, y1] = r.pts[r.pts.length - 1];
    const k = `${x1},${y1}`;
    const prev = parentPorts.get(k);
    const type = prev && (prev.type === 'one' || card.parent === 'one') ? 'one' : card.parent;
    parentPorts.set(k, { x: x1, y: y1, out: r.sb.side === 'R' ? 1 : -1, type, color: prev?.color ?? color });
  }
  for (const p of parentPorts.values()) s += markerSvg(p.x, p.y, p.out, p.type, p.color);
  s += `</svg>`;
  return s;
}

// ---------------------------------------------------------------------------
// draw.io (letak dan jalur garis sama dengan SVG; bisa diedit di diagrams.net)
// ---------------------------------------------------------------------------
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function buildDrawio() {
  let id = 2;
  const cells = [];
  const rowIds = {};
  const add = (attrs, inner = '') => {
    const a = Object.entries(attrs)
      .map(([k, v]) => `${k}="${xmlEsc(v)}"`)
      .join(' ');
    cells.push(inner ? `<mxCell ${a}>${inner}</mxCell>` : `<mxCell ${a}/>`);
  };
  const geo = (x, y, w, h) => `<mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/>`;

  add(
    { id: `t${id++}`, value: '<b>ERD BHAP — KPR Online</b><br><font style="font-size:12px">Dibuat oleh scripts/erd/build-erd.mjs dari scripts/erd/schema.json</font>', style: 'text;html=1;align=left;verticalAlign=top;fontSize=24;', vertex: '1', parent: '1' },
    geo(40, 20, 1200, 60)
  );
  for (const l of labels) {
    add({ id: `l${id++}`, value: l.text.toUpperCase(), style: 'text;html=1;align=left;fontSize=13;fontStyle=1;fontColor=#64748b;', vertex: '1', parent: '1' }, geo(l.x, l.y, l.w, l.h));
  }
  let lx = 40;
  for (const g of Object.values(GROUPS)) {
    add({ id: `g${id++}`, value: g.label, style: `rounded=1;whiteSpace=wrap;html=1;fontSize=11;fontColor=#ffffff;fillColor=${g.color};strokeColor=none;`, vertex: '1', parent: '1' }, geo(lx, 96, 150, 26));
    lx += 160;
  }
  add({ id: `n${id++}`, value: 'ENC = dienkripsi AES-256-GCM · HMAC = blind index · MASK = disamarkan · → app_users = FK pelaku (tanpa garis) · tebal = NOT NULL', style: 'text;html=1;align=left;fontSize=11;fontColor=#334155;', vertex: '1', parent: '1' }, geo(1180, 96, 1000, 26));

  for (const t of Object.values(tables)) {
    const color = GROUPS[t.group].color;
    const tid = `tbl_${t.name}`;
    add(
      {
        id: tid,
        value: `<b>${t.name}</b><br><font style="font-size:10px">${OWNER_LABEL[t.owner]}</font>`,
        style: `swimlane;html=1;fontStyle=0;childLayout=stackLayout;horizontal=1;startSize=${HEAD};horizontalStack=0;resizeParent=1;resizeLast=0;collapsible=0;marginBottom=0;rounded=1;arcSize=4;fillColor=${color};strokeColor=${color};fontColor=#ffffff;swimlaneFillColor=#ffffff;fontSize=14;`,
        vertex: '1',
        parent: '1',
      },
      geo(t.x, t.y, t.w, t.h)
    );
    const actors = ACTOR_FKS[t.name] ?? [];
    t.cols.forEach((c, i) => {
      const rid = `${tid}__${c.name}`;
      rowIds[`${t.name}.${c.name}`] = rid;
      const isPk = c.keys.includes('PK');
      const badge = c.keys.length ? `<font color="${BADGE[c.keys[0]]}"><b>${c.keys.join('·')}</b></font>` : '';
      const marks = [c.mark && MARK[c.mark].text, actors.includes(c.name) && MARK.ACTOR.text].filter(Boolean);
      const name = isPk ? `<b><u>${c.name}</u></b>` : c.nn ? `<b>${c.name}</b>` : c.name;
      const markHtml = marks.map((m) => ` <font color="#92400e" style="font-size:9px">[${m}]</font>`).join('');
      add(
        {
          id: rid,
          value: `${badge ? badge + '&nbsp;&nbsp;' : ''}${name}${markHtml}<span style="float:right;font-family:Consolas,monospace;font-size:9px;color:#64748b">${c.type}</span>`,
          style: `text;html=1;align=left;verticalAlign=middle;spacingLeft=8;spacingRight=8;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;fontSize=11;strokeColor=none;fillColor=${isPk ? '#fef9c3' : i % 2 ? '#f8fafc' : 'none'};`,
          vertex: '1',
          parent: tid,
        },
        geo(0, HEAD + i * ROW, t.w, ROW)
      );
    });
  }

  const ER = { one: 'ERmandOne', zeroOne: 'ERzeroToOne', zeroMany: 'ERzeroToMany' };
  for (const r of routed) {
    const card = cardinality(r);
    const color = edgeColor(r);
    const exitX = r.sa.side === 'R' ? 1 : 0;
    const entryX = r.sb.side === 'R' ? 1 : 0;
    const inner = r.pts
      .slice(1, -1)
      .map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`)
      .join('');
    add(
      {
        id: `e${id++}`,
        style: `edgeStyle=none;rounded=1;html=1;startArrow=${ER[card.child]};endArrow=${ER[card.parent]};startFill=0;endFill=0;strokeColor=${color};strokeWidth=1.5;exitX=${exitX};exitY=0.5;entryX=${entryX};entryY=0.5;${r.kind === 'logic' ? 'dashed=1;' : ''}`,
        edge: '1',
        parent: '1',
        source: rowIds[`${r.from}.${r.fromCol}`],
        target: rowIds[`${r.to}.${r.toCol}`],
      },
      `<mxGeometry relative="1" as="geometry"><Array as="points">${inner}</Array></mxGeometry>`
    );
  }

  return (
    `<mxfile host="app.diagrams.net" type="device">\n  <diagram id="erd-bhap" name="ERD BHAP">\n` +
    `    <mxGraphModel dx="1600" dy="900" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="${WIDTH}" pageHeight="${HEIGHT}" math="0" shadow="0">\n` +
    `      <root>\n        <mxCell id="0"/>\n        <mxCell id="1" parent="0"/>\n` +
    cells.map((c) => `        ${c}`).join('\n') +
    `\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`
  );
}

// ---------------------------------------------------------------------------
// PNG lewat browser headless
// ---------------------------------------------------------------------------
function findBrowser() {
  const candidates = [
    process.env.ERD_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

function renderPng(svgPath, pngPath) {
  const browser = findBrowser();
  if (!browser) throw new Error('Edge/Chrome tidak ditemukan; set ERD_BROWSER atau pakai --no-png');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'erd-'));
  const html = path.join(tmp, 'erd.html');
  fs.writeFileSync(html, `<!doctype html><html><body style="margin:0">${fs.readFileSync(svgPath, 'utf8')}</body></html>`);
  execFileSync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--user-data-dir=${path.join(tmp, 'profile')}`,
    '--force-device-scale-factor=1.5',
    `--window-size=${WIDTH},${HEIGHT}`,
    `--screenshot=${pngPath}`,
    `file:///${html.replace(/\\/g, '/')}`,
  ], { stdio: 'ignore', timeout: 120000 });
  fs.rmSync(tmp, { recursive: true, force: true });
}

const svgPath = path.join(outDir, 'erd-bhap.svg');
fs.writeFileSync(svgPath, buildSvg());
fs.writeFileSync(path.join(outDir, 'erd-bhap.drawio'), buildDrawio());
if (!process.argv.includes('--no-png')) renderPng(svgPath, path.join(outDir, 'erd-bhap.drawio.png'));
console.log(`ERD: ${Object.keys(tables).length} tabel, ${routed.length} garis, ${WIDTH}x${HEIGHT} -> docs/erd-bhap.{drawio,svg,drawio.png}`);
