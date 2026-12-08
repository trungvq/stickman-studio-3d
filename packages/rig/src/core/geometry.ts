import { D, RIG } from "./constants";
import { limbWidths, type CharacterData } from "./schema";
import { limbSpread, shoulderRoot } from "./torso";
import type { Pose, Pt, Stretch } from "./types";

export const tip = (x: number, y: number, len: number, deg: number): Pt => [
  x + Math.sin(deg * D) * len,
  y + Math.cos(deg * D) * len,
];

/** Độ dài các đoạn sau khi nhân chiều cao; đầu không co theo, xem docs/01-rig.md */
export interface Lengths {
  torso: number;
  neck: number;
  upperArm: number;
  foreArm: number;
  thigh: number;
  shin: number;
}

export const lengths = (height: number): Lengths => ({
  torso: RIG.torso * height,
  neck: RIG.neck * height,
  upperArm: RIG.upperArm * height,
  foreArm: RIG.foreArm * height,
  thigh: RIG.thigh * height,
  shin: RIG.shin * height,
});

export interface Figure {
  /** Độ dài chuẩn, chưa nhân `stretch`; hộp mảnh đo theo đây */
  len: Lengths;
  stretch: Stretch;
  shoulderSpan: number;
  hipSpan: number;
  cap: number;
  armOuter: number;
  legL: Pt[];
  legR: Pt[];
  armL: Pt[];
  armR: Pt[];
  shL: Pt;
  shR: Pt;
  /** y của bàn chân thấp nhất, tính từ hông */
  lowest: number;
}

// Cổ tay không vào chuỗi: rig không vẽ bàn tay, nó chỉ xoay đồ cầm
const chain = (root: Pt, a: readonly number[], l1: number, l2: number): Pt[] => {
  const k = tip(root[0], root[1], l1, a[0]);
  const f = tip(k[0], k[1], l2, a[0] + a[1]);
  return [root, k, f];
};

/**
 * Hai bàn chân `[trái, phải]` so với tâm hông, bỏ bề ngang hông vì nó là hằng số. `spread` là của
 * người 3D: chân nâng xoay đùi thì ống chân quay quanh trục đùi, dang ra thì cả chân quay quanh trục tiến, như `act` dựng.
 */
export function feet(P: Pose, height: number, spread = false): [Pt, Pt] {
  const thigh = RIG.thigh * height;
  const shin = RIG.shin * height;
  const s = P.stretch;
  const foot = (ch: "ll" | "lr", l1: number, l2: number): Pt => {
    const [, k, f] = chain([0, 0], P[ch], l1, l2);
    if (!spread || !P.lift?.[ch]) return f;
    // ống chân quay quanh trục đùi (`twisted` của figure3d, phía ngoài `+`), rồi cả chân dang quanh trục tiến
    const th = -(P[ch][3] ?? 0) * D;
    const n = Math.hypot(k[0], k[1]) || 1;
    const u = [k[0] / n, k[1] / n];
    const v = [f[0] - k[0], f[1] - k[1]];
    const along = u[0] * v[0] + u[1] * v[1];
    const x = k[0] + u[0] * along + (v[0] - u[0] * along) * Math.cos(th);
    const y = k[1] + u[1] * along + (v[1] - u[1] * along) * Math.cos(th);
    const z = (u[0] * v[1] - u[1] * v[0]) * Math.sin(th);
    const sp = (P[ch][2] ?? 0) * D;
    return [x, y * Math.cos(sp) - z * Math.sin(sp)];
  };
  return [foot("ll", thigh * s[4], shin * s[5]), foot("lr", thigh * s[6], shin * s[7])];
}

/**
 * Toàn bộ hình học của một pose nhìn chính diện, gốc ở tâm hông. `stretch` nhân riêng từng đoạn chi.
 * Thân áo dựng khối thì gốc chi chiếu từ vành vai và vành hông của khối.
 */
export function computeFigure(c: CharacterData, P: Pose): Figure {
  const { rig, palette } = c;
  const wLine = rig.stroke;
  const len = lengths(rig.height);
  const clad = palette.clad;
  const s = P.stretch;

  const armOuter = limbWidths(palette).sleeve + (clad ? wLine : 0);
  const cap = armOuter / 2;
  const solid = c.pieces.torso.src === "sculpt";
  const shoulderSpan = solid ? limbSpread(shoulderRoot(c), 0) : rig.shoulderHalf;
  const hipSpan = solid ? limbSpread(rig.hipHalf, 0) : rig.hipHalf;
  // khung nhìn chính diện: bên phải người ở `−x`
  const hipR: Pt = [-hipSpan, 0];
  const hipL: Pt = [hipSpan, 0];
  const legL = chain(hipL, P.ll, len.thigh * s[4], len.shin * s[5]);
  const legR = chain(hipR, P.lr, len.thigh * s[6], len.shin * s[7]);

  const shY = -len.torso + rig.shoulderDrop;
  const shR: Pt = [-shoulderSpan, shY];
  const shL: Pt = [shoulderSpan, shY];
  const armL = chain(shL, P.al, len.upperArm * s[0], len.foreArm * s[1]);
  const armR = chain(shR, P.ar, len.upperArm * s[2], len.foreArm * s[3]);

  return {
    len,
    stretch: P.stretch,
    shoulderSpan,
    hipSpan,
    cap,
    armOuter,
    legL,
    legR,
    armL,
    armR,
    shL,
    shR,
    lowest: Math.max(legL[2][1], legR[2][1]),
  };
}

export const mix = (hex: string, target: string, k: number) => {
  const A = parseInt(hex.slice(1), 16);
  const B = parseInt(target.slice(1), 16);
  const f = (sh: number) => Math.round(((A >> sh) & 255) * (1 - k) + ((B >> sh) & 255) * k);
  return `rgb(${f(16)},${f(8)},${f(0)})`;
};

export const pathOf = (pts: Pt[]) =>
  pts.map((q, i) => `${i ? "L" : "M"} ${q[0]} ${q[1]}`).join(" ");

/** Một cubic Bézier: `[đầu, tay cầm đầu, tay cầm cuối, cuối]` */
export type Cubic = [Pt, Pt, Pt, Pt];

/**
 * Nét chi cong kiểu rubber hose: Catmull-Rom đều qua ba khớp `[gốc, khớp giữa, ngọn]`, tách ở
 * khớp giữa thành hai cubic nên hai nửa vẽ riêng vẫn liền tiếp tuyến. Hai đầu giữ nguyên điểm
 * và hướng của đoạn thẳng — vai áo và đồ cầm tay treo theo `chain()` không lệch. `k` là độ
 * cong `0..1`, `0` là hai đoạn thẳng. docs/01-rig.md#vẽ-chi
 */
export function limbCurves(pts: Pt[], k: number): [Cubic, Cubic] {
  const [P0, P1, P2] = pts;
  const f = k / 6;
  const T0: Pt = [(P1[0] - P0[0]) * f, (P1[1] - P0[1]) * f];
  const T1: Pt = [(P2[0] - P0[0]) * f, (P2[1] - P0[1]) * f];
  const T2: Pt = [(P2[0] - P1[0]) * f, (P2[1] - P1[1]) * f];
  return [
    [P0, [P0[0] + T0[0], P0[1] + T0[1]], [P1[0] - T1[0], P1[1] - T1[1]], P1],
    [P1, [P1[0] + T1[0], P1[1] + T1[1]], [P2[0] - T2[0], P2[1] - T2[1]], P2],
  ];
}
