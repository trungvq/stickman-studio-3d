import { D } from "./constants";
import { ClipSchema, type Clip } from "./schema";
import type { Vec3 } from "./sphere";
import { curve, type MarkFill, type SP, type Surface } from "./torso";
import { ballSolid, capped, cross, roundRect, sub, tubeSolid, unit } from "./wrap";

// Đồ giắt, kẹp trên áo (`pieces.torsoAcc.clips`): khối kín trong hệ thân (px, `y` xuống, `z` ra trước ngực), đặt theo mốc
// thân của áo đang mặc. docs/12-trang-phuc-3d.md#đồ-giắt-trên-áo

/** Mốc `chest`: phân số từ vành vai (`0`) xuống khớp hông (`1`), như `Surface.t`; quanh chỗ thẻ tên mặc định */
export const CLIP_CHEST = 0.15;
/** Mốc `belt` khi không có cạp váy: cạp quần cao hơn hông bấy nhiêu px, nhân `rig.height` */
export const CLIP_BELT = 22;
/** Phần chìm ép lùi sau mặt ngoài của đai, dây cạp bấy nhiêu px */
const CLIP_HIDE = 0.3;
/** Đồ giắt vào vật mang mỏng hơn nó ép lưng vào thân áo tới bấy nhiêu phần bề dày */
const CLIP_PRESS = 0.4;
/** Chân dây xoắn từ đỉnh đồ hạ về mặt áo trong bấy nhiêu px */
const CORD_LEAD = 2.5;
/** Nét viền của đồ giắt, px */
const CLIP_INK = 0.5;

/**
 * Vật mang ở mốc (đai, dây cạp): mép trên, nửa sâu mặt ngoài phía trước ở `x`, `y` (hệ thân) và bán kính bo mép trên của
 * mặt ấy — đồ giắt lùi sau mặt ngoài thêm bấy nhiêu cho khỏi lộ dưới chỗ bo
 */
export interface ClipCarrier {
  top: number;
  front: (x: number, y: number) => number;
  round: number;
}

/** Thân áo đang mặc, đủ để đặt đồ giắt */
export interface ClipBody {
  s: Surface;
  /** Điểm trên mặt khối nổi `lift` px theo pháp tuyến */
  raise: (sp: SP, lift: number) => Vec3;
  /** `rig.height` */
  height: number;
  obi?: ClipCarrier;
  apron?: ClipCarrier;
  /** `y` của cạp quần hay cạp váy */
  belt: number;
  /** Mép vạt áo khoác mở phía `+x` ở `y`; không có là áo kín */
  flap?: (y: number) => number;
  /** Mép ngoài dải cổ phía `+x` ở `y` (mép cổ áo nơi kẹp mic) */
  collar: (y: number) => number;
  /** Lớp áo nổi trên mặt khối ở `(x, y)`, px (dải cổ của áo `wrap`) */
  layer: (x: number, y: number) => number;
  /** Thẻ phẳng trên áo (`garment.badge`): tâm, cỡ trên hình phẳng (hệ thân) và độ nổi; dây luồn dưới thẻ */
  tags?: { x: number; y: number; w: number; h: number; lift: number }[];
}

export interface ClipSolid {
  pts: Vec3[];
  tris: number[];
  color: MarkFill;
  ink: number;
  /** Khối của đồ giắt: người 3D đánh dấu `userData.clip` */
  clip: true;
  /** Tự sáng: không nhận bóng (đèn đang bật) */
  glow?: true;
}

interface Frame {
  p: Vec3;
  r: Vec3;
  up: Vec3;
  n: Vec3;
}

const add = (a: Vec3, ...m: [Vec3, number][]): Vec3 =>
  m.reduce<Vec3>((o, [v, k]) => [o[0] + v[0] * k, o[1] + v[1] * k, o[2] + v[2] * k], [...a]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Khung mặt áo ở `(x, y)`: điểm trên mặt khối, `r` về `+x`, `up` lên, `n` pháp tuyến; nghiêng `tilt` độ quanh `n`.
 * `span`: `up` theo dây cung của mặt áo từ `y + span[0]` lên `y − span[1]` (vật cứng dài không bám từng chỗ cong).
 * `carrier`: `up` thẳng đứng, `n` nằm ngang theo mặt ngoài vật mang — vật giắt trong đai, dây cạp đứng theo mặt đai
 */
function frameAt(
  b: ClipBody,
  x: number,
  y: number,
  tilt = 0,
  span: [number, number] = [2, 2],
  carrier?: ClipCarrier,
): Frame {
  const sp = b.s.at(x, y);
  const p = b.raise(sp, 0);
  const n = carrier
    ? unit([-(carrier.front(x + 1, y) - carrier.front(x - 1, y)) / 2, 0, 1])
    : unit(sub(b.raise(sp, 1), p));
  const u0: Vec3 = carrier
    ? [0, -1, 0]
    : sub(b.raise(b.s.at(x, y - span[1]), 0), b.raise(b.s.at(x, y + span[0]), 0));
  const up0 = unit(add(u0, [n, -dot(u0, n)]));
  const r0 = cross(n, up0);
  const [c, sn] = [Math.cos(tilt * D), Math.sin(tilt * D)];
  return { p, n, up: add([0, 0, 0], [up0, c], [r0, sn]), r: add([0, 0, 0], [r0, c], [up0, -sn]) };
}

/** Mặt áo nhô quá mặt phẳng của khung `f` nhiều nhất bấy nhiêu px dọc `n` (âm là lùi sau), trong quãng `v0…v1` và bề ngang `±hw` */
function clearance(b: ClipBody, f: Frame, hw: number, v0: number, v1: number) {
  let most = -Infinity;
  for (const v of curve(Math.max(2, Math.ceil((v1 - v0) / 1.5)), (u) => v0 + (v1 - v0) * u))
    for (const u of [-hw, 0, hw]) {
      const q = add(f.p, [f.r, u], [f.up, v]);
      const on = b.raise(b.s.at(q[0], q[1]), 0);
      most = Math.max(most, dot(sub(on, f.p), f.n) - dot(sub(q, f.p), f.n));
    }
  return most;
}

const at = (f: Frame, u: number, v: number, d: number) => add(f.p, [f.r, u], [f.up, v], [f.n, d]);

/**
 * Hộp bo góc trên khung `f`: nửa rộng `hw`, dọc mặt từ `v0` tới `v1`, mặt lưng ở `base` px trên mặt áo, dày `depth`; góc
 * nhìn từ trước bo `round`, cạnh dọc vát `round / 3`. `clamp` sửa từng đỉnh theo `v` (ép phần chìm)
 */
function box(
  f: Frame,
  base: number,
  hw: number,
  v0: number,
  v1: number,
  depth: number,
  round: number,
  clamp?: (p: Vec3, v: number) => Vec3,
  extra: number[] = [],
) {
  const rr = Math.max(0, Math.min(round, hw, (v1 - v0) / 2));
  const rd = Math.min(round / 3, depth / 3, 1);
  const marks: [number, number][] = [
    ...curve(4, (u): [number, number] => [
      v0 + rr * (1 - Math.cos((u * Math.PI) / 2)),
      hw - rr + rr * Math.sin((u * Math.PI) / 2),
    ]),
    ...curve(4, (u): [number, number] => [
      v1 - rr * (1 - Math.cos((u * Math.PI) / 2)),
      hw - rr + rr * Math.sin((u * Math.PI) / 2),
    ]),
  ];
  const span = v1 - v0 - 2 * rr;
  for (let k = 1; k < Math.ceil(span / 2); k++)
    marks.push([v0 + rr + (span * k) / Math.ceil(span / 2), hw]);
  for (const v of extra) if (v > v0 + rr && v < v1 - rr) marks.push([v, hw]);
  marks.sort((a, b) => a[0] - b[0]);
  const rows = marks.filter((m, i) => i === 0 || m[0] - marks[i - 1][0] > 1e-4);
  const rings = rows.map(([v, w]) =>
    roundRect(0, depth / 2, Math.max(w, 0.05), depth / 2, rd, 3).map(([u, d]) => {
      const p = at(f, u, v, base + d);
      return clamp ? clamp(p, v) : p;
    }),
  );
  return capped(rings);
}

/** Đường thẳng trên hình phẳng từ `a` tới `b` (`[x, y]` hệ thân) cho dây bán kính `r`: nằm trên mặt áo, luồn dưới thẻ */
function along(b: ClipBody, a: [number, number], z: [number, number], r: number, n: number) {
  const smooth = (t: number) => {
    const k = Math.min(1, Math.max(0, t));
    return k * k * (3 - 2 * k);
  };
  return curve(n, (u): Vec3 => {
    const [x, y] = [a[0] + (z[0] - a[0]) * u, a[1] + (z[1] - a[1]) * u];
    let lift = b.layer(x, y) + r + 0.3;
    for (const t of b.tags ?? []) {
      // lún dần trong một px rưỡi trong mép thẻ: ra khỏi thẻ là đã lên mặt áo
      const k = smooth(Math.min(t.w / 2 - Math.abs(x - t.x), t.h / 2 - Math.abs(y - t.y)) / 1.5);
      lift += k * (Math.min(lift, t.lift - 2 * r - CLIP_INK) - lift);
    }
    return b.raise(b.s.at(x, y), lift);
  });
}

/** Lò xo bán kính `a`, bước `pitch` quanh đường `path`, mỗi vòng `k` điểm */
function coil(path: Vec3[], a: number, pitch: number, k = 6): Vec3[] {
  const lens = [0];
  for (let i = 1; i < path.length; i++)
    lens.push(lens[i - 1] + Math.hypot(...sub(path[i], path[i - 1])));
  const L = lens[lens.length - 1];
  const N = Math.max(8, Math.ceil((L / pitch) * k));
  let j = 0;
  return curve(N, (u) => {
    const s = u * L;
    while (j < path.length - 2 && lens[j + 1] < s) j++;
    const w = (s - lens[j]) / (lens[j + 1] - lens[j] || 1);
    const p = add(path[j], [sub(path[j + 1], path[j]), w]);
    const t = unit(sub(path[j + 1], path[j]));
    const n1 = unit(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const n2 = cross(t, n1);
    // hai đầu dây thu về tâm: không lòi vòng xoắn ra khỏi giắc, đuôi mic
    const e = Math.min(1, Math.min(s, L - s) / pitch);
    const th = (2 * Math.PI * s) / pitch;
    return add(p, [n1, a * e * Math.cos(th)], [n2, a * e * Math.sin(th)]);
  });
}

/**
 * Khối kín của một đồ giắt `raw` trên thân `b`: thân hộp (phần dưới mốc ép sau mặt ngoài đai, dây cạp), ăng-ten, đèn,
 * bao bọc phần dưới mốc, dây xoắn lên mic kẹp ở mép cổ áo cùng bên
 */
export function clipSolids(b: ClipBody, raw: Partial<Clip>): ClipSolid[] {
  const c = ClipSchema.parse(raw);
  const { s } = b;
  const h = b.height;
  const carrier = c.at === "obi" ? b.obi : c.at === "apron" ? b.apron : undefined;
  const line =
    c.at === "chest"
      ? s.t(CLIP_CHEST)
      : c.at === "obi" || c.at === "apron"
        ? (carrier?.top ?? b.belt)
        : b.belt;
  const y = line - c.y * h;
  const side = c.x < 0 ? -1 : 1;
  const x = c.at === "flap" && b.flap ? side * (b.flap(y) + Math.abs(c.x)) : c.x;
  const [hw, v0, v1, dep] = [c.width / 2, -c.sink, c.height - c.sink, c.depth];
  const f = frameAt(b, x, y, c.tilt, [c.sink, v1], carrier);
  // phần lộ không lún vào chỗ áo phồng (ngực); vật mang mỏng hơn đồ thì mặt trước đồ lùi ngang mặt ngoài vật mang, lưng
  // ép vào thân áo tới `CLIP_PRESS` bề dày
  const clear = clearance(b, f, hw, carrier ? 1.5 : v0, v1);
  let base = b.layer(x, y) + c.lift + Math.max(0, clear);
  if (carrier)
    base = Math.max(
      clear - CLIP_PRESS * dep,
      Math.min(base, (carrier.front(x, y) - carrier.round - f.p[2]) * f.n[2] - dep - CLIP_HIDE),
    );
  const out: ClipSolid[] = [];
  const put = (m: { pts: Vec3[]; tris: number[] }, color: string, glow = false) =>
    out.push({
      ...m,
      color: color as MarkFill,
      ink: CLIP_INK,
      clip: true,
      ...(glow && { glow: true as const }),
    });
  const hide = carrier
    ? (p: Vec3, v: number): Vec3 =>
        v < 0
          ? [p[0], p[1], Math.min(p[2], carrier.front(p[0], p[1]) - carrier.round - CLIP_HIDE)]
          : p
    : undefined;
  put(box(f, base, hw, v0, v1, dep, c.round, hide, hide ? [0, -0.01, -1] : []), c.color);

  if (c.pouch && c.sink > 0) {
    const g = c.pouch.grow;
    put(
      box(f, base - 0.2, hw + g, v0 - g, 0, dep + 1.2 * g, Math.min(1.2, c.round)),
      c.pouch.color,
    );
    if (c.pouch.rim)
      put(box(f, base - 0.4, hw + g + 0.3, -1.3, -0.4, dep + 1.2 * g + 0.5, 0.3), c.pouch.rim);
  }
  const a = c.antenna;
  if (a) {
    const r = Math.min(a.radius, a.height / 2);
    const foot = at(f, a.x, v1 - 1.5, base + dep / 2);
    const tip = at(f, a.x, v1 + a.height - r, base + dep / 2);
    put(tubeSolid([foot, tip], r, 10), a.color);
    put(ballSolid(tip, r, 10), a.color);
  }
  const l = c.light;
  if (l)
    put(
      ballSolid(at(f, l.x, v1 - l.down, base + dep - 0.3 * l.size), l.size / 2, 12),
      l.color,
      l.glow,
    );

  const cd = c.cord;
  if (cd) {
    // mic không qua chỗ hai vạt giao (cổ chéo cài cao): mép cổ còn sát trục thì dời mic lên tới chỗ đủ cho mic và dây
    const room = cd.mic.width + cd.width;
    let yM = s.top() + cd.drop * h;
    while (yM > s.top() && b.collar(yM) + cd.out < room) yM -= 0.5;
    const xM = side * (b.collar(yM) + cd.out);
    const m = frameAt(b, xM, yM);
    const mBase = b.layer(xM, yM) + 0.2;
    const mHalf = cd.mic.size / 2;
    put(
      box(m, mBase, cd.mic.width / 2, -mHalf, mHalf, cd.mic.width * 0.8, cd.mic.width / 2),
      cd.mic.color,
    );
    const r = cd.width / 2;
    const jack = at(f, cd.x, v1 - 0.5, base + dep / 2);
    const rise = at(f, cd.x, v1 + 1, base + dep / 2);
    const tail = at(m, 0, -mHalf - 0.6, mBase + cd.mic.width * 0.4);
    const run = along(
      b,
      [rise[0], rise[1] - 1],
      [tail[0], tail[1] + 2],
      r,
      Math.max(8, Math.ceil(Math.abs(tail[1] - rise[1]) / 0.8)),
    );
    // chân dây từ đỉnh hộp hạ về sát mặt áo trong `CORD_LEAD` px đầu
    const k = Math.max(1, Math.round(CORD_LEAD / 0.8));
    const lead = run.map((p, i) => (i < k ? add(p, [sub(rise, run[0]), (1 - i / k) ** 2]) : p));
    const path = [jack, rise, ...lead, tail];
    put(
      cd.coil ? tubeSolid(coil(path, r * 0.3, cd.width * 0.55), r * 0.7, 5) : tubeSolid(path, r, 8),
      cd.color,
    );
  }
  return out;
}
