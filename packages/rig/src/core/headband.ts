import { humanSkull } from "./humanHead";
import { HeadbandSchema, type Headband } from "./schema";
import type { Vec3 } from "./sphere";

/** Băng đô: số mẫu dọc cung, số đỉnh một vòng tiết diện */
const STEPS = 72;
const RING = 12;
/** Băng đô: hai đầu dừng cách mặt ngang qua tâm sọ bấy nhiêu độ (trên tai), quãng cuối chìm vào tóc */
export const HEADBAND_END = 14;
const TUCK = 12;
/** Băng đô: nửa cửa sổ (độ cung) lấy chỗ cao nhất dưới bản, cho băng vắt qua rãnh giữa các lọn như vành cứng */
const SPAN = 6;
/** Băng đô: khe giữa mặt dưới bản và mặt tóc */
const GAP = 0.006;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vec3): Vec3 => {
  const k = Math.hypot(...v) || 1;
  return [v[0] / k, v[1] / k, v[2] / k];
};

/** Tia từ tâm sọ theo `d` cắt tam giác ở khoảng bao xa (Möller–Trumbore); không cắt là `-1` */
function rayHit(d: Vec3, [a, b, c]: Vec3[]): number {
  const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return -1;
  const s: Vec3 = [-a[0], -a[1], -a[2]];
  const u = dot(s, p) / det;
  if (u < 0 || u > 1) return -1;
  const q = cross(s, e1);
  const v = dot(d, q) / det;
  if (v < 0 || u + v > 1) return -1;
  return dot(e2, q) / det;
}

/**
 * Băng đô dựng khối (`pieces.headAcc.headband`): bản cong tròn cạnh nằm trong mặt phẳng chứa trục hai tai, nghiêng `at`
 * độ ra sau, vắt qua đỉnh từ trên tai bên này sang bên kia. Mỗi điểm của cung nằm trên chỗ cao nhất của tóc (`hair`, tam
 * giác ở hệ sọ đơn vị đã uốn theo đầu) hay sọ dưới cả bề ngang bản, trong cửa sổ `SPAN` độ, nên băng không lún vào lọn,
 * không lơ lửng; hai đầu thu nhỏ và chìm vào tóc. Ra tam giác ở hệ sọ đơn vị. docs/12-trang-phuc-3d.md#băng-đô
 */
export function headbandMesh(band: Partial<Headband>, hair: Vec3[][], human: boolean): Vec3[][] {
  const b = HeadbandSchema.parse(band);
  const t = (b.at * Math.PI) / 180;
  // trục cung: `side` về +x, `up` lên và nghiêng ra sau; `n` pháp tuyến mặt băng (bề ngang bản)
  const side: Vec3 = [1, 0, 0];
  const up: Vec3 = [0, Math.cos(t), -Math.sin(t)];
  const n = cross(side, up);
  const skull = (d: Vec3) => (human ? Math.hypot(...humanSkull(d)) : 1);
  const near = hair.filter((tri) => tri.some((p) => Math.abs(dot(p, n)) < b.width + 0.1));
  const top = (d: Vec3) => {
    let r = skull(d);
    for (const tri of near) r = Math.max(r, rayHit(d, tri));
    return r;
  };
  const from = (HEADBAND_END * Math.PI) / 180;
  const phi = Array.from(
    { length: STEPS + 1 },
    (_, i) => from + ((Math.PI - 2 * from) * i) / STEPS,
  );
  const dir = (a: number, off: number) =>
    unit([0, 1, 2].map((k) => side[k] * Math.cos(a) + up[k] * Math.sin(a) + n[k] * off) as Vec3);
  const raw = phi.map((a) => Math.max(...[-0.5, 0, 0.5].map((k) => top(dir(a, k * b.width)))));
  const step = (Math.PI - 2 * from) / STEPS;
  const win = Math.max(1, Math.round((SPAN * Math.PI) / 180 / step));
  let r = raw.map((_, i) => Math.max(...raw.slice(Math.max(0, i - win), i + win + 1)));
  for (let k = 0; k < 3; k++)
    r = r.map((v, i) =>
      Math.max(raw[i], (r[Math.max(0, i - 1)] + 2 * v + r[Math.min(r.length - 1, i + 1)]) / 4),
    );
  const tuck = Math.max(1, Math.round((TUCK * Math.PI) / 180 / step));
  const rings = phi.map((a, i): Vec3[] => {
    const e = Math.min(i, STEPS - i) / tuck;
    const k = e >= 1 ? 1 : 0.6 + 0.4 * e;
    const d = dir(a, 0);
    const half = (b.width / 2) * k,
      th = (b.thick / 2) * k;
    const c = d.map((v) => v * (r[i] + GAP + th - (1 - Math.min(1, e)) * b.thick)) as Vec3;
    return Array.from({ length: RING }, (_, j) => {
      const g = (2 * Math.PI * j) / RING;
      const [cg, sg] = [Math.cos(g), Math.sin(g)];
      const u = Math.sign(cg) * Math.abs(cg) ** 0.6 * half;
      const w = Math.sign(sg) * Math.abs(sg) ** 0.6 * th;
      return [0, 1, 2].map((m) => c[m] + n[m] * u + d[m] * w) as Vec3;
    });
  });
  const tris: Vec3[][] = [];
  for (let i = 0; i + 1 < rings.length; i++)
    for (let j = 0; j < RING; j++) {
      const [a, b2, c, d] = [
        rings[i][j],
        rings[i][(j + 1) % RING],
        rings[i + 1][(j + 1) % RING],
        rings[i + 1][j],
      ];
      tris.push([a, b2, c], [a, c, d]);
    }
  for (const [ring, flip] of [
    [rings[0], true],
    [rings[rings.length - 1], false],
  ] as const) {
    const mid = [0, 1, 2].map((m) => ring.reduce((s, p) => s + p[m], 0) / RING) as Vec3;
    for (let j = 0; j < RING; j++) {
      const [p, q] = [ring[j], ring[(j + 1) % RING]];
      tris.push(flip ? [mid, q, p] : [mid, p, q]);
    }
  }
  return tris;
}
