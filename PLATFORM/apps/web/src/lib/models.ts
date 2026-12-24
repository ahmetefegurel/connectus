/**
 * Nokta bulutu modelleri: her model basit yüzeylerden (kutu, silindir, tüp, dişli gövde) kurulur ve
 * yüzey alanına göre örneklenir. Dış dosya ya da kütüphane yok; her noktanın konumu ve yüzey yönü vardır.
 * Birim: model kabaca [-1, 1] küpüne sığar, y yukarı.
 */
type V = [number, number, number];
interface Hit {
  p: V;
  n: V;
}
interface Part {
  /** Örnekleme ağırlığı (yaklaşık alan) */
  w: number;
  at: (r: () => number) => Hit;
  /** 1 = vurgu renginde noktalar */
  tint?: number;
}
export interface Cloud {
  /** x, y, z, nx, ny, nz, tint */
  data: Float32Array;
  count: number;
}
export const STRIDE = 7;

const TAU = Math.PI * 2;
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => mul(a, 1 / (len(a) || 1));

/** Euler dönüşü (x, sonra y, sonra z; radyan) */
function rot([x, y, z]: V, [a, b, c]: V): V {
  let t = y * Math.cos(a) - z * Math.sin(a);
  z = y * Math.sin(a) + z * Math.cos(a);
  y = t;
  t = x * Math.cos(b) + z * Math.sin(b);
  z = -x * Math.sin(b) + z * Math.cos(b);
  x = t;
  return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z];
}

/** Parçaları birlikte döndür ve taşı */
const place = (parts: Part[], move: V, turn: V = [0, 0, 0]): Part[] =>
  parts.map((s) => ({
    ...s,
    at: (r) => {
      const h = s.at(r);
      return { p: add(rot(h.p, turn), move), n: rot(h.n, turn) };
    },
  }));

/** Yuvarlatılmış kutu. Kenarlara fazladan nokta düşer; biçimi kenarlar okutur. */
function box(c: V, s: V, round = 0.03, turn: V = [0, 0, 0], edge = 0.22): Part {
  const h: V = [s[0] / 2, s[1] / 2, s[2] / 2];
  const areas = [s[1] * s[2], s[0] * s[2], s[0] * s[1]];
  const sum = areas[0]! + areas[1]! + areas[2]!;
  return {
    w: sum * 2,
    at: (r) => {
      let k = r() * sum;
      const ax = k < areas[0]! ? 0 : (k -= areas[0]!) < areas[1]! ? 1 : 2;
      const p: V = [(r() * 2 - 1) * h[0], (r() * 2 - 1) * h[1], (r() * 2 - 1) * h[2]];
      p[ax] = (r() < 0.5 ? -1 : 1) * h[ax]!;
      if (r() < edge) {
        const o = (ax + 1 + Math.floor(r() * 2)) % 3;
        p[o] = (r() < 0.5 ? -1 : 1) * h[o]!;
      }
      const m = Math.min(round, h[0], h[1], h[2]);
      const inner = p.map((v, i) => Math.max(-(h[i]! - m), Math.min(h[i]! - m, v))) as V;
      const d = sub(p, inner);
      const n = len(d) > 1e-6 ? unit(d) : ([0, 0, 0].map((_, i) => (i === ax ? Math.sign(p[ax]!) : 0)) as V);
      return { p: add(rot(add(inner, mul(n, m)), turn), c), n: rot(n, turn) };
    },
  };
}

/** a'dan b'ye silindir ya da koni */
function cyl(a: V, b: V, ra: number, rb = ra, caps = true): Part {
  const d = sub(b, a);
  const L = len(d);
  const z = unit(d);
  const x = unit(cross(z, Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const y = cross(z, x);
  const side = Math.PI * (ra + rb) * L;
  const cap = caps ? Math.PI * (ra * ra + rb * rb) : 0;
  return {
    w: side + cap,
    at: (r) => {
      const t = r() * TAU;
      const dir = add(mul(x, Math.cos(t)), mul(y, Math.sin(t)));
      const rim = Math.PI * 0.5;
      if (r() * (side + cap) < cap) {
        const top = r() * (ra * ra + rb * rb) < rb * rb;
        const R = top ? rb : ra;
        const q = r() < 0.35 ? 1 : Math.sqrt(r());
        return { p: add(top ? b : a, mul(dir, R * q)), n: mul(z, top ? 1 : -1) };
      }
      const u = caps && r() < 0.12 * rim ? (r() < 0.5 ? 0 : 1) : r();
      return { p: add(add(a, mul(d, u)), mul(dir, ra + (rb - ra) * u)), n: dir };
    },
  };
}

function torus(c: V, R: number, q: number, turn: V = [0, 0, 0]): Part {
  return {
    w: TAU * R * TAU * q,
    at: (r) => {
      const a = r() * TAU;
      const b = r() * TAU;
      const n: V = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
      const p: V = [Math.cos(a) * R + n[0] * q, Math.sin(a) * R + n[1] * q, n[2] * q];
      return { p: add(rot(p, turn), c), n: rot(n, turn) };
    },
  };
}

function ball(c: V, R: V): Part {
  return {
    w: 4 * Math.PI * ((R[0] + R[1] + R[2]) / 3) ** 2,
    at: (r) => {
      const z = r() * 2 - 1;
      const t = r() * TAU;
      const k = Math.sqrt(1 - z * z);
      const n: V = [k * Math.cos(t), z, k * Math.sin(t)];
      return { p: [c[0] + n[0] * R[0], c[1] + n[1] * R[1], c[2] + n[2] * R[2]], n: unit([n[0] / R[0], n[1] / R[1], n[2] / R[2]]) };
    },
  };
}

/** Çokgenin z ekseninde kalınlaştırılmış hali (saat yönünün tersine köşeler) */
function prism(poly: [number, number][], z0: number, z1: number, hole = 0): Part {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[i]!;
      const [bx, by] = poly[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
    }
    return c && Math.hypot(x, y) >= hole;
  };
  const edges = poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length]! }));
  const ls = edges.map((e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]));
  const per = ls.reduce((s, l) => s + l, 0);
  const area = Math.abs(poly.reduce((s, [x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]!; return s + x * v - u * y; }, 0)) / 2 - Math.PI * hole * hole;
  const side = per * (z1 - z0) * 1.25;
  const bore = hole ? TAU * hole * (z1 - z0) : 0;
  return {
    w: side + area * 2 + bore,
    at: (r) => {
      let k = r() * (side + area * 2 + bore);
      if (k < side) {
        let q = r() * per;
        let i = 0;
        while (q > ls[i]! && i < ls.length - 1) q -= ls[i++]!;
        const { a, b } = edges[i]!;
        const u = r() < 0.12 ? 0 : q / ls[i]!;
        const z = r() < 0.3 ? (r() < 0.5 ? z0 : z1) : z0 + (z1 - z0) * r();
        const n = unit([b[1] - a[1], -(b[0] - a[0]), 0]);
        return { p: [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, z], n };
      }
      k -= side;
      if (k < bore) {
        const t = r() * TAU;
        return { p: [Math.cos(t) * hole, Math.sin(t) * hole, z0 + (z1 - z0) * r()], n: [-Math.cos(t), -Math.sin(t), 0] };
      }
      const top = r() < 0.5;
      for (let g = 0; g < 60; g++) {
        const x = x0 + (x1 - x0) * r();
        const y = y0 + (y1 - y0) * r();
        if (inside(x, y)) return { p: [x, y, top ? z1 : z0], n: [0, 0, top ? 1 : -1] };
      }
      return { p: [poly[0]![0], poly[0]![1], z1], n: [0, 0, 1] };
    },
  };
}

/** Vida dişi: sarmal boyunca nokta (z ekseni) */
function thread(z0: number, z1: number, r0: number, depth: number, pitch: number, taper = 0): Part {
  const L = z1 - z0;
  return {
    w: TAU * r0 * L * 1.7,
    at: (r) => {
      const t = r() * TAU;
      const u = r();
      // Noktaların çoğu diş tepesine düşer, sarmal net okunur
      const f = r() < 0.5 ? 0.5 + (r() - 0.5) * 0.12 : r();
      const turns = Math.floor((u * L) / pitch);
      const z = Math.min(z1, z0 + (turns + f + t / TAU) * pitch);
      const tri = 1 - Math.abs(f - 0.5) * 2;
      const k = 1 - taper * Math.max(0, (z - z0) / L);
      const R = (r0 - depth + depth * tri) * k;
      const nz = f < 0.5 ? -0.6 : 0.6;
      return { p: [Math.cos(t) * R, Math.sin(t) * R, z], n: unit([Math.cos(t), Math.sin(t), nz]) };
    },
  };
}

const hex = (R: number): [number, number][] => Array.from({ length: 6 }, (_, i) => [R * Math.cos((i * TAU) / 6), R * Math.sin((i * TAU) / 6)]);
const heavy = (p: Part, k: number, tint = 0): Part => ({ ...p, w: p.w * k, tint });

/* ── Modeller ── */

/** Berjer: kulaklı sırt, yuvarlak kollar, ayaklar */
function koltuk(): Part[] {
  const back: V = [-0.2, 0, 0];
  const s: Part[] = [
    box([0, -0.36, 0.06], [1.12, 0.26, 1.0], 0.07),
    box([0, -0.13, 0.13], [0.84, 0.24, 0.94], 0.1),
    box([0, 0.42, -0.42], [0.92, 1.16, 0.24], 0.11, back),
  ];
  // Sırttaki düğmeler
  for (const [x, y] of [[-0.24, 0.62], [0, 0.62], [0.24, 0.62], [-0.12, 0.42], [0.12, 0.42], [-0.24, 0.22], [0, 0.22], [0.24, 0.22]] as const)
    s.push(heavy(ball([x, y, -0.29 - (y - 0.42) * 0.2], [0.035, 0.035, 0.022]), 5, 1));
  for (const m of [-1, 1]) {
    s.push(box([m * 0.54, -0.1, 0.1], [0.17, 0.42, 0.94], 0.06));
    s.push(cyl([m * 0.56, 0.13, -0.36], [m * 0.56, 0.13, 0.6], 0.125));
    s.push(heavy(torus([m * 0.56, 0.13, 0.6], 0.1, 0.012), 3));
    s.push(box([m * 0.52, 0.52, -0.24], [0.13, 0.78, 0.44], 0.06, [-0.2, m * -0.24, 0]));
    s.push(heavy(cyl([m * 0.44, -0.48, 0.46], [m * 0.48, -0.86, 0.52], 0.055, 0.03), 1.6));
    s.push(heavy(cyl([m * 0.42, -0.48, -0.34], [m * 0.45, -0.86, -0.46], 0.055, 0.03), 1.6));
  }
  return s;
}

/** Altı köşe başlı cıvata ve üstündeki somun */
function civata(): Part[] {
  const nut = place([heavy(prism(hex(0.42), -0.15, 0.15, 0.215), 1.25, 1), heavy(torus([0, 0, 0.15], 0.235, 0.014), 2, 1), heavy(torus([0, 0, -0.15], 0.235, 0.014), 2, 1)], [0, 0, 0.42], [0, 0, 0.35]);
  const s: Part[] = [
    heavy(prism(hex(0.46), -1.08, -0.78), 1.15),
    heavy(torus([0, 0, -1.08], 0.33, 0.012), 2.2),
    cyl([0, 0, -0.78], [0, 0, -0.73], 0.4),
    cyl([0, 0, -0.73], [0, 0, -0.4], 0.2, 0.2, false),
    thread(-0.4, 1.02, 0.205, 0.05, 0.105),
    cyl([0, 0, 1.02], [0, 0, 1.08], 0.16, 0.13),
    ...nut,
  ];
  return place(s, [0, 0, 0], [Math.PI / 2 - 0.12, 0, 0.62]);
}

/** Akülü matkap */
function matkap(): Part[] {
  const s: Part[] = [
    cyl([-0.62, 0.42, 0], [0.18, 0.42, 0], 0.25),
    heavy(cyl([-0.72, 0.42, 0], [-0.62, 0.42, 0], 0.19, 0.25), 1.2),
    heavy(cyl([0.18, 0.42, 0], [0.36, 0.42, 0], 0.235, 0.2), 1.5, 1),
    cyl([0.36, 0.42, 0], [0.62, 0.42, 0], 0.15, 0.085),
    box([-0.3, -0.14, 0], [0.27, 0.86, 0.25], 0.1, [0, 0, -0.16]),
    box([-0.36, -0.68, 0], [0.62, 0.28, 0.42], 0.05),
    heavy(box([-0.36, -0.5, 0], [0.5, 0.08, 0.34], 0.02), 1.2, 1),
    heavy(box([-0.08, 0.1, 0], [0.07, 0.17, 0.1], 0.03, [0, 0, -0.1]), 3, 1),
  ];
  for (let i = 0; i < 5; i++) s.push(heavy(torus([-0.5 + i * 0.07, 0.42, 0], 0.252, 0.007, [0, Math.PI / 2, 0]), 2.4));
  const bit = place([thread(0, 0.5, 0.05, 0.022, 0.11)], [0.62, 0.42, 0], [0, Math.PI / 2, 0]);
  s.push(...bit.map((b) => heavy(b, 3.4)));
  return s;
}

/** Altı eksenli robot kol */
function robot(): Part[] {
  const A: V = [-0.28, -0.34, 0];
  const B: V = [-0.5, 0.44, 0];
  const C: V = [0.34, 0.66, 0];
  const D: V = [0.56, 0.2, 0];
  const s: Part[] = [
    cyl([-0.28, -0.98, 0], [-0.28, -0.88, 0], 0.46),
    cyl([-0.28, -0.88, 0], [-0.28, -0.62, 0], 0.32, 0.27),
    heavy(torus([-0.28, -0.62, 0], 0.27, 0.02, [Math.PI / 2, 0, 0]), 2, 1),
    box([-0.28, -0.46, 0], [0.4, 0.3, 0.42], 0.06),
  ];
  for (let i = 0; i < 8; i++) s.push(heavy(ball([-0.28 + Math.cos((i * TAU) / 8) * 0.39, -0.87, Math.sin((i * TAU) / 8) * 0.39], [0.028, 0.02, 0.028]), 5));
  const link = (p: V, q: V, w0: number, w1: number, d: number): Part[] => [cyl(add(p, [0, 0, d]), add(q, [0, 0, d]), w0, w1, false), cyl(add(p, [0, 0, -d]), add(q, [0, 0, -d]), w0, w1, false), cyl(p, q, w0 * 1.05, w1 * 1.05, false)];
  s.push(...link(A, B, 0.13, 0.1, 0.06));
  s.push(cyl([A[0], A[1], -0.27], [A[0], A[1], 0.27], 0.2), heavy(torus([A[0], A[1], 0.27], 0.13, 0.014), 2.5, 1), heavy(torus([A[0], A[1], -0.27], 0.13, 0.014), 2.5, 1));
  s.push(cyl([B[0], B[1], -0.23], [B[0], B[1], 0.23], 0.18), heavy(torus([B[0], B[1], 0.23], 0.11, 0.014), 2.5, 1), heavy(torus([B[0], B[1], -0.23], 0.11, 0.014), 2.5, 1));
  s.push(cyl(B, C, 0.14, 0.09, false), box([-0.62, 0.42, 0], [0.2, 0.2, 0.24], 0.04));
  s.push(cyl([C[0], C[1], -0.13], [C[0], C[1], 0.13], 0.115), heavy(torus([C[0], C[1], 0.13], 0.07, 0.01), 3, 1));
  s.push(heavy(cyl(C, D, 0.075, 0.065), 1.3), heavy(cyl(D, [0.585, 0.15, 0], 0.12), 1.6, 1));
  for (const m of [-1, 1]) {
    s.push(heavy(box([0.59 + m * 0.085, 0.07, 0], [0.05, 0.15, 0.09], 0.012, [0, 0, 0.15 + m * 0.2]), 2.2));
    s.push(heavy(box([0.63 + m * 0.07, -0.07, 0], [0.04, 0.16, 0.08], 0.012, [0, 0, 0.15 - m * 0.22]), 2.4));
  }
  // Tuttuğu parça
  s.push(...place([heavy(prism(hex(0.1), -0.05, 0.05, 0.045), 3.2, 1)], [0.655, -0.17, 0]));
  return s;
}

/** Dikiş makinesi */
function dikis(): Part[] {
  const s: Part[] = [
    box([0, -0.66, 0], [1.7, 0.2, 0.62], 0.05),
    box([0.5, -0.12, 0], [0.4, 0.92, 0.42], 0.09),
    box([-0.06, 0.42, 0], [1.4, 0.34, 0.4], 0.12),
    box([-0.62, 0.22, 0], [0.32, 0.62, 0.38], 0.08),
    heavy(cyl([0.7, 0.36, 0], [0.8, 0.36, 0], 0.09), 1.6),
    heavy(torus([0.84, 0.36, 0], 0.21, 0.04, [0, Math.PI / 2, 0]), 1.5, 1),
    heavy(cyl([0.8, 0.36, 0], [0.87, 0.36, 0], 0.17), 1),
    heavy(cyl([-0.62, -0.1, 0], [-0.62, -0.3, 0], 0.032), 4),
    heavy(cyl([-0.62, -0.3, 0], [-0.62, -0.55, 0], 0.014, 0.004), 9, 1),
    heavy(cyl([-0.54, -0.1, 0], [-0.54, -0.48, 0], 0.018), 5),
    heavy(box([-0.58, -0.51, 0.02], [0.17, 0.03, 0.15], 0.01), 3),
    heavy(box([-0.6, -0.55, 0], [0.34, 0.015, 0.34], 0.004), 1.6),
    heavy(cyl([0.18, 0.58, 0], [0.18, 1.0, 0], 0.014), 5),
    heavy(cyl([0.18, 0.62, 0], [0.18, 0.93, 0], 0.1, 0.075), 2.6, 1),
    heavy(torus([0.18, 0.62, 0], 0.115, 0.014, [Math.PI / 2, 0, 0]), 3),
    heavy(cyl([0.5, 0.06, 0.21], [0.5, 0.06, 0.27], 0.1), 2, 1),
    heavy(cyl([0.5, -0.24, 0.21], [0.5, -0.24, 0.26], 0.065), 2.4),
    heavy(cyl([-0.62, 0.34, 0.19], [-0.62, 0.34, 0.25], 0.055), 3),
  ];
  // Makaradan iğneye iplik
  const path: V[] = [[0.18, 0.8, 0.1], [-0.2, 0.68, 0.06], [-0.5, 0.62, 0.12], [-0.6, 0.45, 0.2], [-0.6, 0.0, 0.2], [-0.62, -0.5, 0.01]];
  for (let i = 0; i < path.length - 1; i++) s.push(heavy(cyl(path[i]!, path[i + 1]!, 0.004, 0.004, false), 26, 1));
  return s;
}

/** Marka işareti: iki parça. gap > 0 iken alıcı ve satıcı ayrı durur, 0 iken birbirine geçer. */
function isaret(gap: number): Part[] {
  // Logo yolu (95 133 834 758), merkez 512,512; y ters
  const k = 1 / 430;
  const pt = (x: number, y: number): [number, number] => [(x - 512) * k, -(y - 512) * k];
  const L = [pt(95, 133), pt(95, 891), pt(474, 891), pt(474, 588), pt(683, 673), pt(683, 351), pt(474, 436), pt(474, 133)];
  const R = [pt(521, 133), pt(521, 365), pt(730, 280), pt(730, 744), pt(521, 659), pt(521, 891), pt(929, 891), pt(929, 133)];
  return [...place([prism(L, -0.2, 0.2)], [-gap, 0, 0]), ...place([{ ...prism(R, -0.2, 0.2), tint: 1 }], [gap, 0, 0])];
}

const MODELS = { koltuk, civata, matkap, robot, dikis, ayri: () => isaret(0.62), bir: () => isaret(0) };
export type ModelName = keyof typeof MODELS;

export function buildCloud(name: ModelName, count: number): Cloud {
  // Sabit tohum: aynı model her açılışta aynı görünür; "ayrı" ve "bir" aynı sırayla örneklenir, parçalar düz kayar
  let a = 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const parts = MODELS[name]();
  const total = parts.reduce((s, p) => s + p.w, 0);
  const data = new Float32Array(count * STRIDE);
  for (let i = 0; i < count; i++) {
    let k = rnd() * total;
    let j = 0;
    while (k > parts[j]!.w && j < parts.length - 1) k -= parts[j++]!.w;
    const { p, n } = parts[j]!.at(rnd);
    data.set([...p, ...n, parts[j]!.tint ?? 0], i * STRIDE);
  }
  return { data, count };
}
