import {
  actAngles,
  AIM_BEND,
  AIM_DEV,
  armAngles,
  clampRange,
  overRange,
  armFrame,
  BONES3,
  handAt,
  markAt,
  shoulderLift,
  TURN_MAX,
  trunk3,
  twoBone3,
  type ActCharacter,
  type ActHands,
  type ActInput,
  type ActJoint,
  type HandState,
  type HoldState,
  type PoseIn,
  type ReachIn,
  type Trunk3,
  type ActFrame,
} from "./arm3";
import { D } from "./constants";
import {
  HAND_BONES,
  HAND_REST,
  handFrames,
  handGrip,
  handPoint,
  wristTurn,
  type HandPiece,
  type HandVec,
} from "./hand";
import type { RoleMap } from "./graspGroups";
import {
  graspReport,
  type GraspBy,
  type GraspChoice,
  type GraspFrame,
  type GraspReport,
  type GraspSolution,
} from "./graspSolve";
import { handDims, itemGeom, type HandDims } from "./heldGeom";
import { holdFrom, holdHand, holdLinkFrame, inheritHold, type HoldLinkHand } from "./holdLink";
import { ARM_SOFT, prefPole } from "./elbow";
import {
  armInput,
  elbowInward,
  evalPhi,
  phiBasis,
  phiOf,
  elbowRig,
  settlePhi,
  SETTLE_HALF,
  gimbalBlend,
  wristAngles,
  wristClamp,
  wristOver,
  wristEase,
  type ArmInput,
  type ArmSeg,
  type ArmSol,
  type ElbowDir,
  type HandAim,
} from "./graspArm";
import {
  fromColumns,
  matMul as mm,
  matVec as mv,
  rotX as rx,
  rotY as ry,
  rotZ as rz,
  type M3,
  type V3,
} from "./lens";
import {
  isOtherHand,
  type Aim,
  type AimTerm,
  type AimDir,
  type HandPoint,
  type BodyMark,
  type ReachPoint,
  type ReachTerm,
} from "./bodyMark";
import {
  gripAxes,
  gripCenter,
  gripPoint,
  handAxes,
  HOLD_SLEW_STEP,
  mixGrip,
  mixRotation,
  type GripFrame,
  type GraspHand,
  type HoldAim,
  type HoldGrasp,
  type HoldTarget,
  type ReachHold,
  type WasHand,
} from "./heldItem";
import { defaultCharacter, type CharacterData } from "./schema";

export {
  actAngles,
  legTwist,
  AIM_BEND,
  AIM_DEV,
  armAngles,
  armFrame,
  armInner,
  armSide,
  bones3,
  BONES3,
  CLAD_DEPTH,
  CLAD_GAP,
  CLAD_TAPER,
  cladArm,
  cladHand,
  cladProfile,
  cladThigh,
  handScale,
  head3,
  markAt,
  markShape,
  openLength,
  roots3,
  shoulderLift,
  SLEEVE_EASE,
  sleeveGrow,
  SPLAY3,
  THIGH_CLEAR,
  THIGH_RAMP,
  THIGH_REACH,
  THIGH_ROOT,
  torsoSection,
  trunk3,
  VEST,
  armholeAt,
  vestCut,
  vestOf,
  TURN_MAX,
  twoBone3,
  type ActCharacter,
  type ActFrame,
  type ActHands,
  type ActInput,
  type ActJoint,
  type ArmRoom,
  type Bones3,
  type Build3,
  type Limb3,
  type PoseIn,
  type ReachIn,
  type Trunk3,
} from "./arm3";
import { hermiteN } from "./action";

/**
 * Xoắn vai và lệch cổ tay (độ) người 3D vẽ cho một kênh tay: số thứ năm và thứ ba của tuple ở kênh nâng; kênh không
 * nâng ở dáng nghỉ nên là `0`. Xoắn vai dương là xoay ngoài: khuỷu gập ra trước thì cẳng tay quay ra phía chính tay ấy
 */
export function actTwist(P: Pick<PoseIn, "al" | "ar" | "lift">, ch: "al" | "ar"): [number, number] {
  const v = P[ch];
  return P.lift?.[ch] ? [num(v[4]), num(v[2])] : [0, 0];
}

/** Bàn tay của một kênh tay (`HAND_DOF`): `pose.hand`, không ghi là `HAND_REST`; không cần cờ nâng */
export const actHand = (P: Pick<PoseIn, "hand">, ch: "al" | "ar"): readonly number[] =>
  P.hand?.[ch] ?? HAND_REST;

const num = (v: number | undefined) => (Number.isFinite(v) ? (v as number) : 0);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Hai hướng khuỷu chênh nhau tới ngần này (độ) thì `poleMix` đi đều như trên vòng; xa hơn thì bù dần về phía ngoài */
const POLE_EVEN = 120;
/** Phần bù về phía ngoài của `poleMix` ở hai hướng đối nhau: chừng ấy thì khuỷu đi gần đều cả khi đối nhau */
const POLE_OUT = 0.375;

/**
 * Hướng khuỷu `a` hoà với `b` theo phần `k` trên mặt vuông góc trục vai → cổ tay `n` (đơn vị): hướng đi đều trên vòng tới
 * `POLE_EVEN`, chênh hơn thế thì bù dần về `out`, phía ngoài của khuỷu ưu tiên; độ dài phần trên mặt ấy nội suy thẳng, phần
 * dọc trục (IK không đọc) bỏ. Hai đầu đúng `a`, `b` — liền theo cả `a`, `b`, `k`, không chọn nhánh góc (chỉ còn suy biến sát
 * hướng đối nhau phía trong)
 */
export function poleMix(n: V3, out: V3, a: V3, b: V3, k: number): V3 {
  if (!(k > 0)) return a;
  if (k >= 1) return b;
  const across = (v: V3) => sub(v, mul(n, dot(v, n)));
  const [p, q] = [across(a), across(b)];
  const lp = len(p);
  const lq = len(q);
  if (!(lp > 1e-9 && lq > 1e-9)) return add(mul(p, 1 - k), mul(q, k));
  const [pu, qu] = [mul(p, 1 / lp), mul(q, 1 / lq)];
  const th = Math.acos(Math.max(-1, Math.min(1, dot(pu, qu))));
  const t = Math.min(th, POLE_EVEN * D);
  const f = t > 1e-6 ? Math.sin(k * t) / (Math.sin(k * t) + Math.sin((1 - k) * t)) : k;
  const u = Math.max(0, (th - POLE_EVEN * D) / (Math.PI - POLE_EVEN * D));
  const m = add(
    add(mul(pu, 1 - f), mul(qu, f)),
    mul(out, POLE_OUT * 4 * f * (1 - f) * u * u * (3 - 2 * u)),
  );
  return mul(unit(m), (1 - k) * lp + k * lq);
}

/**
 * Phía ngoài của khuỷu ưu tiên `pref` quanh trục `n` cho tay `side` trên hông `Rr`: `o0` của `phiBasis`, chiều `φ`
 * dương
 */
function poleOut(Rr: M3, side: number, n: V3, pref: V3): V3 {
  const across = (v: V3) => sub(v, mul(n, dot(v, n)));
  let d0 = across(pref);
  if (len(d0) < 1e-9) d0 = across(mv(Rr, [side, 0, 0]));
  return unit(mul(cross(n, unit(d0)), side));
}

/**
 * Tay bên `side` (`-1` tay phải) với tới đích hệ thân `rb` rồi đích thế giới `rw`, hoà trên vị trí
 * cổ tay theo `w`: `S`, `E`, `T` là vai, khuỷu, cổ tay của chuỗi góc trong three, `hinge` trục bản lề khuỷu của chuỗi
 * ấy (cột x của vai). Trả khuỷu, cổ tay và trục bản lề mới, không có đích thì `undefined`. Chuỗi góc duỗi thẳng thì
 * phía khuỷu suy từ `hinge`, nên ở phần đích nhỏ bản lề IK trùng bản lề góc: cẳng tay không xoay giật lúc đích bắt
 * đầu kéo. Đích không khai `elbow` thì khuỷu theo hướng ưu tiên của cổ tay đã hoà (`prefPole`), khai thì hướng ấy hoà
 * với hướng khai theo phần `elbowW` (`poleMix`); soft IK `ARM_SOFT` theo phần đích.
 * Đích hệ thân soạn ở `height = 1`, nhân `height` như `reachToWorld`. `act` và `actJoints` cùng gọi.
 */
export function actReach(
  frame: ActFrame,
  side: number,
  [S, E, T0]: readonly [V3, V3, V3],
  l1: number,
  l2: number,
  rb: ReachIn | undefined,
  rw: ReachIn | undefined,
  height = 1,
  hinge?: V3,
): [V3, V3, V3] | undefined {
  if (!(rb && rb.w > 0) && !(rw && rw.w > 0)) return undefined;
  const body = ([f, y, o]: readonly number[]): V3 => [side * o, -y, f];
  const Rr = fromColumns(frame.dir([1, 0, 0]), frame.dir([0, 1, 0]), frame.dir([0, 0, 1]));
  let T = T0;
  const axis = unit(sub(T, S));
  const bend = sub(sub(E, S), mul(axis, dot(sub(E, S), axis)));
  const straight: V3 = hinge ? cross(hinge, axis) : [0, 0, 0];
  const kb = rb && rb.w > 0 ? Math.min(1, rb.w) : 0;
  const kw = rw && rw.w > 0 ? Math.min(1, rw.w) : 0;
  if (kb) T = add(T, mul(sub(frame.point(mul(body(rb!.at), 0.01 * height)), T), kb));
  if (kw) T = add(T, mul(sub([rw!.at[0] * 0.01, -rw!.at[1] * 0.01, -rw!.at[2] * 0.01], T), kw));
  const pref = unit(prefPole(Rr, side, S, T, l1 + l2));
  let pole =
    dot(bend, bend) > 1e-10 ? unit(bend) : dot(straight, straight) > 1e-10 ? unit(straight) : pref;
  const n = unit(sub(T, S));
  const out = poleOut(Rr, side, n, pref);
  const toward = (r: ReachIn, e: V3) => poleMix(n, out, pref, unit(e), Math.min(1, r.elbowW ?? 1));
  if (kb)
    pole = add(
      mul(pole, 1 - kb),
      mul(rb!.elbow ? toward(rb!, frame.dir(body(rb!.elbow))) : pref, kb),
    );
  if (kw)
    pole = add(
      mul(pole, 1 - kw),
      mul(rw!.elbow ? toward(rw!, [rw!.elbow[0], -rw!.elbow[1], -rw!.elbow[2]]) : pref, kw),
    );
  // IK mềm theo phần đích đã hoà: đích mờ về 0 thì tay về đúng chuỗi góc
  return twoBone3(S, T, l1, l2, pole, ARM_SOFT * (l1 + l2) * (1 - (1 - kb) * (1 - kw)));
}

/** Khung bàn tay three của một bên: cổ tay, hướng `Rw` (cột x, y, z của khung bàn tay `handFrames`), cỡ bàn tay */
interface Wrist3 {
  at: V3;
  R: M3;
  k: number;
  long: number;
  v: readonly number[];
}

/** Tay bên `side` của thân `T` ở tư thế `P` với đích thế giới `hands`: vai, khuỷu, cổ tay, khung bàn tay */
function arm3(T: Trunk3, P: PoseIn, hands: ActHands | undefined, side: number) {
  const { B, roots, s, at, frame } = T;
  const st = P.stretch;
  const isRight = side === -1;
  const ch = isRight ? "ar" : "al";
  const [a, b, sp] = actAngles(P, ch, false);
  const [twist, dev] = actTwist(P, ch);
  const sh = at(T.hips, T.Rs, [
    side * roots.shoulder[0],
    roots.shoulder[1] + shoulderLift(P, side, T.c.rig.height),
    0,
  ]);
  // Euler 'ZXY' của vai: dang · gập · xoắn quanh chính cánh tay
  const Rsh = mm(T.Rs, mm(mm(rz(side * (roots.splay + sp * D)), rx(-a * D)), ry(side * twist * D)));
  const l1 = B.upperArm * (st[isRight ? 2 : 0] ?? 1);
  const l2 = B.foreArm * (st[isRight ? 3 : 1] ?? 1);
  const el = at(sh, Rsh, [0, -l1, 0]);
  let Re = mm(Rsh, rx(-b * D));
  let wr = at(el, Re, [0, -l2, 0]);
  const ik = actReach(
    frame,
    side,
    [sh, el, wr],
    l1 * s,
    l2 * s,
    P.reach?.[ch],
    isRight ? hands?.right : hands?.left,
    B.height,
    mv(Rsh, [1, 0, 0]),
  );
  let elbow = el;
  let upper = { R: Rsh, b: b * D };
  if (ik) {
    upper = armFrame(sh, ik[0], ik[1], ik[2]);
    [elbow, wr] = ik;
    Re = mm(upper.R, rx(-upper.b));
  }
  const v = actHand(P, ch);
  const Rw = mm(Re, wristTurn(v[0], v[1], dev, side));
  const grip: V3 = T.hand
    ? handGrip(side, T.hand.k, T.hand.long)
    : [0, -(BONES3.limb * T.w.sleeve) / 10, 0];
  return { ch, sh, elbow, wr, upper, Re, Rw, dev, grip, v };
}

/** `pose3` theo từng mẫu `sp`: `actJoints` và `actPalms` hỏi cùng một mẫu nhiều lần */
const pose3Memo = new WeakMap<ActInput, { c: ActCharacter; p: ReturnType<typeof solvePose3> }>();

/** Khớp three (chưa đổi sang rig), khung bàn tay hai bên và hướng hông `Rr` của một người 3D; đích theo mốc đã giải */
function pose3(c: ActCharacter, sp0: ActInput) {
  const hit = pose3Memo.get(sp0);
  if (hit?.c === c) return hit.p;
  const p = solvePose3(c, sp0);
  pose3Memo.set(sp0, { c, p });
  return p;
}

function solvePose3(c: ActCharacter, sp0: ActInput) {
  const T0 = trunk3(c, sp0);
  if (!T0) return undefined;
  const solved = solveActing(T0, sp0);
  const sp = solved.input;
  const T = sp === sp0 ? T0 : { ...T0, P: sp.pose, W: sp.world! };
  const out = T.out;
  const wrists: Partial<Record<"R" | "L", Wrist3>> = {};
  const frames = {} as Record<
    "R" | "L",
    { at: V3; R: M3; Re: M3; upper: { R: M3; b: number }; wrist: [number, number, number] }
  >;
  for (const side of [-1, 1]) {
    const A = arm3(T, sp.pose, sp.world?.hands, side);
    const tag = T.tag(side);
    frames[tag] = {
      at: A.wr,
      R: A.Rw,
      Re: A.Re,
      upper: A.upper,
      wrist: [A.v[0] ?? 0, A.v[1] ?? 0, A.dev],
    };
    out[`shoulder${tag}` as ActJoint] = A.sh;
    out[`elbow${tag}` as ActJoint] = A.elbow;
    out[`wrist${tag}` as ActJoint] = A.wr;
    out[`hand${tag}` as ActJoint] = T.at(A.wr, A.Rw, A.grip);
    if (T.hand)
      wrists[tag] = { at: A.wr, R: A.Rw, k: T.hand.k * T.s, long: T.hand.long * T.s, v: A.v };
  }
  return {
    joints: out,
    wrists: T.hand ? (wrists as Record<"R" | "L", Wrist3>) : undefined,
    Rr: T.Rr,
    Rs: T.Rs,
    T,
    frames,
    trace: solved.trace,
  };
}

const ZERO3: V3 = [0, 0, 0];
const tr = (R: M3): M3 => [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
/** Góc quay giữa hai khung, độ */
const ang3 = (A: M3, B: M3) => {
  const M = mm(tr(A), B);
  return Math.acos(Math.max(-1, Math.min(1, (M[0] + M[4] + M[8] - 1) / 2))) / D;
};
const ang = (a: V3, b: V3) =>
  (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;

/** Hướng hệ thân `[tiến, y, ra ngoài]` của tay bên `hand` ra three */
const bodyDir = (T: Trunk3, hand: number, [f, y, o]: readonly number[]): V3 =>
  unit(mv(T.Rr, [hand * o, -y, f]));
/** Như `bodyDir` ở hệ đầu: quay, gật, nghiêng theo đầu */
const headDir = (T: Trunk3, hand: number, [f, y, o]: readonly number[]): V3 =>
  unit(mv(T.Rn, [hand * o, -y, f]));

/** Số bước Newton tối đa của `aimWrist` khi tinh chỉnh trong hộp giới hạn */
const AIM_REFINE = 24;

/**
 * Xoay cẳng tay `turn`, gập cổ tay `bend` và lệch cổ tay `dev` (độ) cho khung cẳng tay `Re` của tay bên `side`: lòng tay
 * quay về `palm`, ngón chĩa về `fingers` (three). Lòng tay chỉ phụ thuộc xoay và gập (khung bàn tay: lòng tay `−side · x`
 * không đổi theo lệch), nên giải đúng hai góc ấy rồi lấy lệch cho ngón; chỉ có ngón thì lòng tay là hướng gần lòng tay
 * trung tính nhất vuông góc với ngón; `dev` thiếu là lệch cố định ở số ấy. `bend` khai thì giữ. Góc trước giới hạn ở `raw`;
 * góc trả ra dừng ở giới hạn liền trên vòng (`wristClamp`): ngoài tầm thì đứng ở mép, lòng tay đòi ngược hẳn thì về dần giữa tầm —
 * không lật mép này sang mép kia. Trong tầm mà lòng tay và ngón không vuông góc thì tinh chỉnh. Trả cả góc lệch còn lại
 */
export function aimWrist(
  Re: M3,
  side: number,
  palm: V3 | undefined,
  fingers: V3 | undefined,
  o: {
    bend?: number;
    dev?: number;
    /** Xoay gốc (bàn tay đang có): lòng tay gần dọc cẳng tay thì xoay về đây */
    turn?: number;
    fixedDev?: number;
    fast?: boolean;
    /** Trả góc trước giới hạn (`raw`), không tinh chỉnh */
    free?: boolean;
    /** Có `axes`: tinh chỉnh trong hộp từ góc này thay vì từ nghiệm chạm giới hạn (giữ nhánh của lần giải trước) */
    start?: readonly number[];
    /** Trục khung bàn tay `h` quay về hướng thế giới `d`, phần `w`: thay giá của lòng tay, ngón (ý định của món cầm) */
    axes?: readonly { h: V3; d: V3; w: number }[];
  } = {},
): {
  turn: number;
  bend: number;
  dev: number;
  raw: [number, number, number];
  palmErr?: number;
  fingerErr?: number;
  axisErr?: number[];
} {
  const Ri = tr(Re);
  const ax = o.axes?.map((a) => ({ h: a.h, d: mv(Ri, unit(a.d)), w: a.w }));
  const df = fingers && mv(Ri, unit(fingers));
  let dp = palm && mv(Ri, unit(palm));
  if (!dp && df) {
    // chỉ có ngón: lòng tay trung tính chiếu vuông góc ngón
    let q = sub([-side, 0, 0], mul(df, -side * df[0]));
    if (len(q) < 1e-6) q = sub([0, 0, 1], mul(df, df[2]));
    dp = unit(q);
  }
  const freeDev = o.fixedDev === undefined;
  const R = (t: number, b: number, d: number) => wristTurn(t, b, d, side);
  const n = (t: number, b: number) => mv(R(t, b, 0), [-side, 0, 0]);
  const fi = (t: number, b: number, d: number) => mv(R(t, b, d), [0, -1, 0]);
  const clampB = (b: number) => (o.bend !== undefined ? o.bend : clampRange(b, AIM_BEND));
  /** Lệch cổ tay trước giới hạn cho ngón ở xoay, gập đã chọn */
  const rawDev = (t: number, b: number) => {
    if (!df || !freeDev) return o.fixedDev ?? o.dev ?? 0;
    const M = R(t, b, 0);
    const c1 = dot(mv(M, [0, 1, 0]), df);
    const c2 = dot(mv(M, [0, 0, 1]), df);
    return (Math.atan2(c2, -c1) * 180) / Math.PI;
  };
  const cost = (t: number, b: number, d: number) =>
    ax
      ? ax.reduce((c, a) => c + a.w * (1 - dot(mv(R(t, b, d), a.h), a.d)), 0) + 1e-4 * (b / 90) ** 2
      : (dp ? 1 - dot(n(t, b), dp) : 0) +
        (df ? (palm ? 0.6 : 1) * (1 - dot(fi(t, b, d), df)) : 0) +
        1e-4 * (b / 90) ** 2;
  let raw: [number, number, number] = [0, o.bend ?? 0, o.dev ?? 0];
  let best: [number, number, number] = [
    0,
    clampB(0),
    freeDev ? clampRange(o.dev ?? 0, AIM_DEV) : o.fixedDev!,
  ];
  if (dp) {
    const lat = (Math.asin(Math.max(-1, Math.min(1, dp[1]))) * 180) / Math.PI;
    const b = o.bend ?? lat;
    // lòng tay gần dọc cẳng tay: phương vị của nó không xác định, xoay kéo dần về xoay gốc (`turn`) cho liền
    const t = (Math.atan2(-dp[2], -side * dp[0]) * 180) / Math.PI;
    const exact: [number, number, number] = [t, b, rawDev(t, b)];
    raw = o.free ? exact : gimbalBlend(exact);
    const [tc, bc, dc] = wristClamp(raw);
    // lòng tay gần dọc cẳng tay: phương vị của nó không xác định, xoay sau giới hạn kéo dần về xoay gốc (`turn`) cho liền
    const kp = smooth01((Math.abs(lat) - GIMBAL_BEND) / (90 - GIMBAL_BEND));
    const tf = tc + (clampRange(o.turn ?? 0, [-TURN_MAX, TURN_MAX]) - tc) * kp;
    const bf = o.bend ?? bc;
    // lệch lấy lại cho ngón ở xoay, gập đã chọn; gần cực thì theo lệch đã dồn
    const fit = freeDev && df ? wristClamp([0, 0, rawDev(tf, bf)])[2] : dc;
    best = o.free ? raw : [tf, bf, dc + (fit - dc) * (1 - kp)];
    const loose =
      o.bend !== undefined ||
      (!freeDev && !!df) ||
      (palm && df ? Math.abs(dot(unit(palm), unit(fingers!))) > 1e-3 : !!ax);
    if (!o.fast && !o.free && loose) {
      // gập khai sẵn, lệch giữ cố định, lòng tay và ngón không vuông góc: vài bước Newton trong hộp giới hạn từ nghiệm chạm
      // giới hạn — mỗi bước là hàm liền của đầu vào, nên bàn tay không nhảy giữa hai nghiệm
      const free = [true, o.bend === undefined, freeDev];
      const box = (q: number[]): [number, number, number] => [
        clampRange(q[0], [-TURN_MAX, TURN_MAX]),
        clampB(q[1]),
        freeDev ? clampRange(q[2], AIM_DEV) : o.fixedDev!,
      ];
      if (o.start) best = box([...o.start]);
      for (let k = 0; k < AIM_REFINE; k++) {
        const q = [...best];
        const c0 = cost(...best);
        for (let i = 0; i < 3; i++) {
          if (!free[i]) continue;
          const at = (x: number) => {
            const r: [number, number, number] = [...best];
            r[i] += x;
            return cost(...r);
          };
          const [a, z] = [at(-1), at(1)];
          const g = (z - a) / 2;
          const h = Math.max(a - 2 * c0 + z, 1e-5);
          q[i] += 10 * Math.tanh(-g / h / 10);
        }
        const next = box(q);
        const moved = Math.max(...next.map((x, i) => Math.abs(x - best[i])));
        best = next;
        if (moved < 1e-3) break;
      }
    }
  }
  const [t, b, d] = best;
  return {
    turn: t,
    bend: b,
    dev: d,
    raw,
    ...(palm && dp && { palmErr: ang(n(t, b), dp) }),
    ...(df && { fingerErr: ang(fi(t, b, d), df) }),
    ...(ax && { axisErr: ax.map((a) => ang(mv(R(t, b, d), a.h), a.d)) }),
  };
}

/** Một tay đã giải: đích đã quy về số, số bàn tay, và độ lệch còn lại so với cái đã khai */
export interface AimReport {
  /**
   * Mốc của đích (`at` là toạ độ thô với điểm khác cổ tay) và khe từ điểm bàn tay tới đích, rig; chỉ khi phần đích đủ `1`.
   * `hold`: đích do món đang cầm — `support` tay phụ với tới chỗ của nó trên món, `item` điểm `item:<mốc>`
   */
  reach?: { to: BodyMark | "at"; point: ReachPoint; gap: number; hold?: "support" | "item" };
  /** Góc lệch còn lại của lòng tay, của ngón so với hướng đã khai, độ */
  palm?: number;
  fingers?: number;
  /** Hai tay cùng bám vào tay kia: tay giải trước dùng chỗ chưa giải của tay kia */
  cycle?: boolean;
  /**
   * Ý định của món đang cầm, trục chính: trục trong khung món, hướng muốn và hướng đạt (thế giới rig, đơn vị), góc lệch
   * còn lại (độ) và các khớp cổ tay đang chạm giới hạn. Món đặt trước: trục là mặt trước (`+z` khung món), muốn theo bàn
   * tay đã giải, đạt theo bàn tay vẽ, lệch là góc quay giữa hai bàn tay ấy; `grasp` là chỗ cầm đã giải
   */
  hold?: {
    axis: V3;
    want: V3;
    got: V3;
    err: number;
    clamped: ("turn" | "bend" | "dev")[];
    /** Đích của trục chính như scene khai (`up`, `camera`, `holderFace`, `<người>.<mốc>`, mốc thân, vectơ) */
    toward?: string;
    grasp?: GraspReport;
  };
}

const hasTerms = (r: ReachIn | undefined) => !!(r && r.w > 0 && r.terms?.length);
/** Đích `r` nhắm mốc trên tay kia, kể cả ở mốc kề của đoạn `auto` (`spline`) */
export const reachesOther = (r: ReachIn | undefined): boolean =>
  !!r &&
  r.w > 0 &&
  [r.terms, ...(r.spline?.keys ?? [])].some((ts) => !!ts?.some((t) => isOtherHand(t.to)));
const usesOther = (r: ReachIn | undefined, a: Aim | undefined) =>
  reachesOther(r) || !!a?.terms.some((t) => isOtherHand(t.palm?.to) || isOtherHand(t.fingers?.to));

/** Có gì phải giải: đích có số hạng, bàn tay theo ý định */
export function needsSolve(sp: ActInput): boolean {
  const P = sp.pose;
  const h = sp.world?.hands;
  return !!(
    hasTerms(P.reach?.al) ||
    hasTerms(P.reach?.ar) ||
    P.aim?.al ||
    P.aim?.ar ||
    hasTerms(h?.right) ||
    hasTerms(h?.left) ||
    h?.right?.aim ||
    h?.left?.aim ||
    h?.right?.hold ||
    h?.left?.hold
  );
}

/** Bỏ phần theo mốc và ý định, giữ số ước lượng: cho chỗ không giải được (không biết nhân vật) */
export function plainActing<T extends ActInput>(sp: T): T {
  if (!needsSolve(sp)) return sp;
  const strip = (r: ReachIn | undefined) =>
    r &&
    ({
      at: r.at,
      ...(r.elbow && { elbow: r.elbow, ...(r.elbowW !== undefined && { elbowW: r.elbowW }) }),
      w: r.w,
    } as ReachIn);
  const P = sp.pose;
  const reach = P.reach && { al: strip(P.reach.al), ar: strip(P.reach.ar) };
  const h0 = sp.world?.hands;
  // đích thế giới theo mốc không có chỗ ước lượng: bỏ
  const marked = (r: ReachIn | undefined) => (r?.terms?.some((t) => t.to) ? undefined : r);
  const h = h0 && { right: marked(h0.right), left: marked(h0.left) };
  return {
    ...sp,
    pose: { ...P, ...(reach && { reach }), aim: undefined },
    ...(sp.world && {
      world: { ...sp.world, ...(h && { hands: { right: strip(h.right), left: strip(h.left) } }) },
    }),
  };
}

/** Quay `v` quanh trục đơn vị `u` một góc `a` (radian) */
const spin = (v: V3, u: V3, a: number): V3 => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(u, v), s)), mul(u, dot(u, v) * (1 - c)));
};

/** Độ xoay, gập, lệch cổ tay tối đa của tay mang món giữa hai mẫu `HOLD_SLEW_STEP` liền nhau */
export const HOLD_SLEW = 15;
/** Độ xoay khuỷu (quanh trục vai → đích) tối đa của tay mang món giữa hai mẫu `HOLD_SLEW_STEP` liền nhau */
export const HOLD_SWIVEL_SLEW = 5;

const lerp3 = (a: V3, b: V3, f: number): V3 => add(mul(a, 1 - f), mul(b, f));

/**
 * Liên kết của tay mang món ở khung này và tâm nắm của dáng: chỗ cầm đang có, hoà từ chỗ cầm trước của cùng món
 * (`hold.from`) trong quãng hoà
 */
export function leadGrip(
  h: ReachHold,
  side: number,
  k: number,
  long: number,
  s: number,
): { G: GripFrame; center: V3 } {
  const { G, center } = holdLinkFrame(h, side, k, long, s);
  const p = h.grasp?.mode === "item" && !h.grasp.keyed ? undefined : holdFrom(h);
  if (!p) return { G, center };
  const b = holdLinkFrame(p, side, k, long, s);
  const f = 1 - h.from!.k;
  return { G: mixGrip(b.G, G, f), center: lerp3(b.center, center, f) };
}

/** Bàn tay của lần cầm trước (`hold.from`) cho tay phụ: tay phụ của `both` cũ, hay chỗ cầm cũ của chính nó (đổi tay) */
function supportFrom(
  h: ReachHold,
  side: number,
  lead: number,
  dims: HandDims,
): GraspHand | undefined {
  const p = holdFrom(h);
  if (!p) return undefined;
  const L = holdHand(p, lead, dims);
  if (L?.both) return L.both.lead === lead ? L.both.other : undefined;
  return holdHand(p, side, dims)?.hand;
}

/** Vai trò một bàn tay với món đang cầm: `lead` mang món, `support` với tới mốc của nó trên món tay `lead` mang */
export interface HoldRole {
  hold: ReachHold;
  role: "lead" | "support";
  /** Bàn tay của chỗ cầm cho tay này */
  hand: GraspHand;
  /** Dáng ngón (`HAND_DOF`) của tay này khi cầm */
  pose: HandVec;
  /** Vai trò ngón (chỗ cầm nhóm) */
  roles?: RoleMap;
  /** Tầm cuộn của biến thể (chỗ cầm nhóm) */
  curl?: number;
  /** Bên (`-1` phải) của tay mang món */
  lead: number;
}

/**
 * Vai trò hai bàn tay theo lần cầm của `world.hands`. Cầm hai tay (`both`): món theo tay dẫn,
 * tay kia với tới chỗ của tay phụ (tay ấy không khai `hold` hay khai cùng món). Hai tay cùng khai một món không `both`
 * (đổi tay): tay cầm trước (`since` nhỏ hơn, bằng nhau thì tay phải) mang món, tay kia với tới chỗ cầm của mình.
 * Món đặt trước: mỗi tay khai nó đều theo món
 */
export function holdRoles(
  hands: ActHands | undefined,
  dims: HandDims = handDims(1),
): Partial<Record<number, HoldRole>> {
  const out: Partial<Record<number, HoldRole>> = {};
  // món treo không chiếm bàn tay: không có vai trò, tay ấy cầm hai tay hay làm tay phụ được
  const links: Partial<Record<number, { h: ReachHold; x: HoldLinkHand }>> = {};
  for (const side of [-1, 1]) {
    const h0 = (side === -1 ? hands?.right : hands?.left)?.hold;
    const h = h0?.released ? undefined : h0;
    const x = h && holdHand(h, side, dims);
    if (x) links[side] = { h: h!, x };
  }
  const own = (side: number) => links[side]?.h;
  for (const side of [-1, 1]) {
    const l = links[side];
    if (!l?.x.both) continue;
    const { h, x } = l;
    const b = x.both!;
    const L = b.lead;
    const free = (y: ReachHold | undefined) => !y || y.item === h.item;
    if (out[L] || out[-L] || !free(own(L)) || !free(own(-L))) continue;
    // món đặt trước: tay phụ cầm theo nghiệm của chính nó (`ReachHold.solve`); chưa có thì tay ấy tự do
    const placed = h.grasp?.mode === "item";
    const sl = placed ? links[-L] : undefined;
    if (placed && sl?.h.grasp?.mode !== "item") continue;
    const sh = sl ? sl.h : h;
    const sb = sl ? { other: sl.x.hand, pose: sl.x.pose, roles: sl.x.roles, curl: sl.x.curl } : b;
    const lx = L === side ? x : holdHand(h, L, dims)!;
    out[L] = {
      hold: h,
      role: "lead",
      hand: lx.hand,
      pose: lx.pose,
      ...(lx.roles && { roles: lx.roles }),
      ...(lx.curl !== undefined && { curl: lx.curl }),
      lead: L,
    };
    out[-L] = {
      hold: sh,
      role: "support",
      hand: sb.other,
      pose: sb.pose,
      ...(sb.roles && { roles: sb.roles }),
      ...(sb.curl !== undefined && { curl: sb.curl }),
      lead: L,
    };
  }
  const right = own(-1);
  const left = own(1);
  const lead =
    right && left && right.item === left.item && right.grasp?.mode !== "item"
      ? left.since < right.since
        ? 1
        : -1
      : 0;
  for (const side of [-1, 1]) {
    const l = links[side];
    if (out[side] || !l) continue;
    const role = lead && side !== lead ? "support" : "lead";
    out[side] = {
      hold: l.h,
      role,
      hand: l.x.hand,
      pose: l.x.pose,
      ...(l.x.roles && { roles: l.x.roles }),
      ...(l.x.curl !== undefined && { curl: l.x.curl }),
      lead: lead || side,
    };
  }
  return out;
}

/** Phép quay quanh trục đơn vị `u` một góc `a` (radian) */
const spinM = (u: V3, a: number): M3 =>
  fromColumns(spin([1, 0, 0], u, a), spin([0, 1, 0], u, a), spin([0, 0, 1], u, a));

/** Phép quay đưa hướng đơn vị `a` về `b` theo đường ngắn nhất */
function turnTo(a: V3, b: V3): M3 {
  const c = Math.max(-1, Math.min(1, dot(a, b)));
  let u = cross(a, b);
  if (len(u) < 1e-9) {
    if (c > 0) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    u = cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  }
  const n = unit(u);
  const g = Math.acos(c);
  return fromColumns(spin([1, 0, 0], n, g), spin([0, 1, 0], n, g), spin([0, 0, 1], n, g));
}

const UP3: V3 = [0, 1, 0];

/** Xoay, gập, lệch cổ tay và góc xoay khuỷu quanh trục vai → đích (độ) */
type WristTbd = [number, number, number, number];

/** Xoay, gập, lệch cổ tay đã giải hai bên ở tư thế mẫu trước (`ReachHold.prior`), theo bên giải phẫu */
const priorWrists = new WeakMap<object, Map<string, Partial<Record<"R" | "L", WristTbd>>>>();

/** Dấu vân của nhân vật: chỗ gọi dựng lại object nhân vật mỗi khung vẫn trúng bộ nhớ của chuỗi */
const prints = new WeakMap<object, string>();
const printOf = (c: ActCharacter) => {
  let p = prints.get(c);
  if (p === undefined) prints.set(c, (p = JSON.stringify(c)));
  return p;
};

/**
 * Giá trị nhớ của `key` cho nhân vật `c`, mỗi dấu vân một ô: người 3D gọi bằng nhân vật rút gọn, lõi bằng JSON đủ, gọi xen
 * nhau thì một ô mỗi khoá là đè nhau và giải lại cả chuỗi
 */
function byPrint<K extends object, V>(
  m: WeakMap<K, Map<string, V>>,
  key: K,
  c: ActCharacter,
  f: () => V,
): V {
  const p = printOf(c);
  let at = m.get(key);
  if (!at) m.set(key, (at = new Map()));
  if (!at.has(p)) at.set(p, f());
  return at.get(p)!;
}

/**
 * Cổ tay bên `tag` ở mẫu trước của lần cầm `h`. Mẫu ấy giải theo mẫu trước nó, tới mốc đầu — một chuỗi chỉ phụ thuộc
 * scene, nên khung nào giải trước cũng ra cùng số
 */
function priorWrist(c: ActCharacter, h: ReachHold, tag: "R" | "L"): WristTbd | undefined {
  // lùi theo chuỗi tới mẫu đã giải rồi giải xuôi: mỗi lần giải chỉ hỏi mẫu ngay trước nó, đã có sẵn
  const p = printOf(c);
  const chain: ActInput[] = [];
  for (let cur: ReachHold | undefined = h; cur?.prior;) {
    const sp = cur.prior.pose() as ActInput;
    if (priorWrists.get(sp)?.has(p)) break;
    chain.push(sp);
    const W = sp.world;
    const [own, other] =
      tag === "R" ? [W?.hands?.right, W?.hands?.left] : [W?.hands?.left, W?.hands?.right];
    cur = own?.hold ?? other?.hold;
  }
  for (let i = chain.length - 1; i >= 0; i--)
    byPrint(priorWrists, chain[i], c, () => {
      const T = trunk3(c, chain[i]);
      return T ? solveActing(T, chain[i]).wrist : {};
    });
  const sp = h.prior?.pose();
  return sp && priorWrists.get(sp)?.get(p)?.[tag];
}

type PlacedSol = GraspSolution & { t0: number };

/** Nghiệm của tay cầm món đặt trước theo lần cầm của khung và nhân vật */
const placedMemo = new WeakMap<ReachHold, Map<string, PlacedSol | undefined>>();
/** Một object cho mỗi dấu vân nhân vật: bộ nhớ lần cầm của scene nhớ theo object nhân vật */
const canons = new Map<string, ActCharacter>();
const canon = (c: ActCharacter) => {
  const p = printOf(c);
  let x = canons.get(p);
  if (!x) {
    if (canons.size >= 32) canons.delete(canons.keys().next().value!);
    canons.set(p, (x = c));
  }
  return x;
};

/** Bàn tay của lần cầm đang hoà ra (`ReachHold.was`) trên nhân vật của thân `T` */
function wasHand(T: Trunk3, was: NonNullable<ReachHold["was"]>): WasHand | undefined {
  return byPrint(wasMemo, was, T.c, () => was.solve(canon(T.c), T));
}

/**
 * Tay cầm món đặt trước (`ReachHold.solve`) của thân `T`: nghiệm `graspAtTime` theo bên (`-1` phải), và `world.hands` với
 * khung cầm đã giải gắn vào lần cầm (`grasp.frame`); lần cầm cũ theo món còn hoà (`from`) mang khung của nghiệm cũ (`was`)
 */
function placedHolds(T: Trunk3, hands: ActHands | undefined) {
  const sols: Partial<Record<number, PlacedSol>> = {};
  let out = hands;
  for (const wk of ["right", "left"] as const) {
    const r0 = hands?.[wk];
    const h0 = r0?.hold;
    // tay dẫn kế thừa lựa chọn của lần cầm theo mốc liền trước
    const hi = h0 && inheritHold(h0, canon(T.c));
    if (hi && hi !== h0) out = { ...out, [wk]: { ...r0, hold: hi } };
    const r = out?.[wk];
    const h = r?.hold;
    const fg = h?.from?.grasp;
    if (h?.was && fg?.mode === "item" && !fg.frame && !h.released) {
      const old = wasHand(T, h.was);
      if (old && "G" in old.frame) {
        const from = { ...h.from!, grasp: { ...fg, frame: old.frame as GraspFrame } };
        out = { ...out, [wk]: { ...r, hold: { ...h, from } } };
      }
    }
    if (h?.grasp?.mode !== "item" || !h.solve || h.released) continue;
    const sol = byPrint(placedMemo, h0!, T.c, () => h.solve!(canon(T.c), T));
    if (!sol) continue;
    sols[wk === "right" ? -1 : 1] = sol;
    const cur = out?.[wk]?.hold ?? h;
    out = { ...out, [wk]: { ...r, hold: { ...cur, grasp: { ...h.grasp, frame: sol.frame } } } };
  }
  return { hands: out, sols };
}

/**
 * Một tay trong lần giải của `solveCore`, cho `actArm`: nghiệm của món đặt trước; hay hướng khuỷu khởi đầu (three) và
 * xoay, gập, lệch cổ tay theo ý định trước giới hạn `HOLD_SLEW`; tâm nắm của dáng chỗ cầm trong khung bàn tay
 */
export interface ArmTrace {
  placed?: PlacedSol;
  elbow0?: V3;
  aim?: readonly number[];
  gripAt?: V3;
  /** Bàn tay nhường ý định ở giới hạn cổ tay: góc quay giữa bàn tay theo ý định và bàn tay vẽ, độ (`aimYield`) */
  yield?: number;
  /** Phần khai của khuỷu đã hoà (`elbowW` · phần nguồn) ở tay theo đích; có khi dương */
  elbowK?: number;
  /**
   * Góc nhỏ nhất (độ, `0..90`) giữa hướng `elbow` khai của các nguồn và đường vai → tâm đích, vai → cổ tay ước: gần `0` thì
   * hướng khai chiếu lên vòng quanh trục ấy chỉ còn mẩu nhỏ, `φ` của nó lật theo dịch chuyển nhỏ (`elbowAxis` của `check`)
   */
  elbowAxis?: number;
}

type Solved = {
  input: ActInput;
  report: Record<"R" | "L", AimReport>;
  /** Xoay, gập, lệch cổ tay của tay mang món theo ý định: cho mẫu sau (`ReachHold.prior`) */
  wrist: Partial<Record<"R" | "L", WristTbd>>;
  trace: Partial<Record<"R" | "L", ArmTrace>>;
};

/** Bàn tay của lần cầm đang hoà ra (`ReachHold.was`) theo khung và nhân vật */
const wasMemo = new WeakMap<object, Map<string, WasHand | undefined>>();

/** Cánh tay vẽ ra để hoà: cổ tay, khung bàn tay, khuỷu (three), ngón và khung cẳng tay `Re` khi tay do `arm3` vẽ */
type ArmState = { Wp: V3; Rw: M3; El: V3; fingers: readonly number[]; Re?: M3 };

/**
 * `φ` của cánh tay vẽ: có `Re` thì hướng khuỷu đọc theo trục gập của khuỷu, không theo chỗ khuỷu — tay duỗi thẳng có khuỷu
 * nằm trên trục vai → cổ tay
 */
const statePhi = (inp: ArmInput, a: ArmState) =>
  a.Re
    ? phiOf(inp, a.Wp, add(inp.S, cross(mv(a.Re, [1, 0, 0]), sub(a.Wp, inp.S))))
    : phiOf(inp, a.Wp, a.El);

/**
 * Tay cầm món đặt trước hoà vào và ra trong `HOLD_BLEND` (docs/11-nhom-cam.md § Đổi lần cầm): từ nghiệm cũ — lần cầm món
 * đặt trước trước đó (`was`), hay tay tự do khi vừa cầm (`enter`) — sang nghiệm mới; cổ tay dời thẳng, bàn tay quay theo
 * đường ngắn nhất, `φ` hoà theo đường ngắn nhất, ngón hoà thẳng
 */
function solveActing(T: Trunk3, sp: ActInput): Solved {
  const hands = sp.world?.hands;
  if (!hands || !needsSolve(sp)) return solveCore(T, sp);
  const plan: { wk: "right" | "left"; side: number; f: number; old: WasHand | "free" }[] = [];
  let main: ActHands = hands;
  for (const wk of ["right", "left"] as const) {
    const r = hands[wk];
    const h = r?.hold;
    if (!r || !h) continue;
    const side = wk === "right" ? -1 : 1;
    if (h.released) main = { ...main, [wk]: { ...r, hold: undefined } };
    const old = h.was && wasHand(T, h.was);
    if (old) plan.push({ wk, side, f: 1 - h.was!.k, old });
    else if (h.grasp?.mode === "item" && h.solve && h.enter !== undefined && h.enter < 1)
      plan.push({ wk, side, f: h.enter, old: "free" });
  }
  const at = (x: ActHands) => (x === hands ? sp : { ...sp, world: { ...sp.world!, hands: x } });
  const out = solveCore(T, at(main));
  if (!plan.length) return out;
  let free: ActInput | undefined;
  if (plan.some((p) => p.old === "free")) {
    let x = main;
    for (const p of plan)
      if (p.old === "free") x = { ...x, [p.wk]: { ...x[p.wk]!, hold: undefined } };
    free = solveCore(T, at(x)).input;
  }
  let P: PoseIn = out.input.pose;
  const H: ActHands = { ...out.input.world!.hands };
  const drawn = (x: ActInput, side: number): ArmState => {
    const A = arm3(T, x.pose, x.world?.hands, side);
    return { Wp: A.wr, Rw: A.Rw, El: A.elbow, fingers: A.v.slice(2), Re: A.Re };
  };
  for (const p of plan) {
    const a: ArmState =
      p.old === "free"
        ? drawn(free!, p.side)
        : { Wp: p.old.Wp, Rw: p.old.Rw, El: p.old.arm.elbow, fingers: p.old.frame.pose.slice(2) };
    const b = drawn(out.input, p.side);
    const inp = armInput(T, p.side);
    const Wp = lerp3(a.Wp, b.Wp, p.f);
    const fa = statePhi(inp, a);
    const fb = statePhi(inp, b);
    const d = ((((fb - fa + 180) % 360) + 360) % 360) - 180;
    const arm = evalPhi(inp, Wp, mixRotation(a.Rw, b.Rw, p.f), fa + d * p.f);
    // góc cổ tay hoà giữa hai đầu sau giới hạn: góc tách từ khung bàn tay nhảy khi xoay vượt ±180
    const qa = wristOf(evalPhi(inp, a.Wp, a.Rw, fa));
    const qb = wristOf(evalPhi(inp, b.Wp, b.Rw, fb));
    const q = qa.map((x, i) => x + (qb[i] - x) * p.f);
    const fingers = b.fingers.map((x, i) => (a.fingers[i] ?? x) + (x - (a.fingers[i] ?? x)) * p.f);
    P = placeArm(P, H, p.side === -1 ? "ar" : "al", p.wk, Wp, arm.pole, q, fingers);
  }
  return { ...out, input: { pose: P, world: { ...out.input.world!, hands: H } } };
}

/**
 * Đặt tay kênh `ch` theo cánh tay đã giải `arm` với cổ tay `Wp` (three): đích thế giới có hướng khuỷu, góc cổ tay dừng ở giới
 * hạn, ngón `fingers`; ghi vào `H`, trả tư thế mới
 */
function placeArm(
  P: PoseIn,
  H: ActHands,
  ch: "ar" | "al",
  wk: "right" | "left",
  Wp: V3,
  pole: V3,
  [turn, bend, dev]: readonly number[],
  fingers: readonly number[],
): PoseIn {
  const a = P.lift?.[ch] ? [...P[ch]] : [0, 0, 0, 0, 0];
  a[2] = dev;
  H[wk] = { at: rigOf(Wp), elbow: rigDir(pole), w: 1 };
  return {
    ...P,
    [ch]: a,
    lift: { ...P.lift, [ch]: true },
    hand: { ...P.hand, [ch]: [turn, bend, ...fingers] },
  };
}

/** Báo chỗ cầm kèm độ lấn theo bán kính tay của cánh tay đã vẽ (luật `arm` của `check`) */
const withBody = (r: GraspReport, a: ArmSol): GraspReport => ({
  ...r,
  arm: {
    ...r.arm,
    bodyRatio: a.bodyRatio,
    ...(a.bodyPart && { bodyPart: a.bodyPart }),
    inward: a.inward,
  },
});

/**
 * Báo chỗ cầm của tay dẫn bên `side` (`mode: "hand"`): lựa chọn đã điền của khung cầm, nguồn `scene` / `default`, cánh
 * tay đọc trên tay đã vẽ `A` (khuỷu `φ`, góc cổ tay như vẽ, lấn thân và tay kia `B`)
 */
function handGrasp(
  T: Trunk3,
  side: number,
  g: HoldGrasp,
  fr: Pick<GraspFrame, "choice" | "base" | "high">,
  A: ReturnType<typeof arm3>,
  B?: ReturnType<typeof arm3>,
): GraspReport {
  const inp = armInput(T, side);
  const other = B && { S: B.sh, E: B.elbow, W: B.wr };
  const a = evalPhi(inp, A.wr, A.Rw, phiOf(inp, A.wr, A.elbow), undefined, other);
  const said = g.hold as Partial<Record<keyof GraspChoice, unknown>>;
  const by: GraspBy = {};
  const choice = fr.choice;
  for (const k of Object.keys(choice) as (keyof GraspChoice)[])
    if (k !== "featureIndex") by[k] = said[k] !== undefined ? "scene" : "default";
  const [turn, bend, dev] = [A.v[0] ?? 0, A.v[1] ?? 0, A.dev];
  return {
    item: g.hold.item,
    group: g.hold.group,
    mode: "hand",
    t0: g.t0,
    choice,
    ...(fr.base && { base: fr.base }),
    ...(fr.high && { high: fr.high }),
    by,
    arm: {
      phi: a.phi,
      wrist: {
        turn,
        bend,
        dev,
        over: Math.max(
          Math.abs(turn) - TURN_MAX,
          overRange(bend, AIM_BEND),
          overRange(dev, AIM_DEV),
          0,
        ),
        off: 0,
      },
      body: a.body,
      bodyRatio: a.bodyRatio,
      ...(a.bodyPart && { bodyPart: a.bodyPart }),
      inward: a.inward,
      gap: a.gap,
    },
  };
}

/** Xoay, gập, lệch cổ tay của cánh tay đã giải, dừng ở giới hạn liền trên vòng như người 3D vẽ (`wristClamp`) */
const wristOf = ({ wrist: w }: ArmSol): number[] => wristClamp([w.turn, w.bend, w.dev]);
const wrapDeg = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
/**
 * Cổ tay vượt giới hạn bao nhiêu ở góc trước giới hạn `q` (xoay, gập, lệch; có thể đã cuộn vòng): `wristOver` sau
 * `gimbalBlend`
 */
const overOf = (q: readonly number[]) =>
  wristOver(...gimbalBlend([wrapDeg(q[0]), q[1], wrapDeg(q[2])]));
/** Khớp cổ tay của góc trước giới hạn `q` vượt giới hạn */
const overKeys = (q: readonly number[]): ("turn" | "bend" | "dev")[] => {
  const o = overOf(q);
  return (["turn", "bend", "dev"] as const).filter((k) => o[k] > 0.05);
};
const overMax = (q: readonly number[]) => Math.max(...Object.values(overOf(q)));
const smooth01 = (x: number) => {
  const u = Math.max(0, Math.min(1, x));
  return u * u * (3 - 2 * u);
};
/** Lòng tay lệch khỏi mặt vuông góc cẳng tay quá ngần này độ thì phương vị của nó kéo dần về xoay gốc (`aimWrist`) */
const GIMBAL_BEND = 70;
/** Hướng lòng tay, ngón đã khai (three, đơn vị) của các số hạng ý định, theo phần */
type AimDirs = { k: number; palm?: V3; fingers?: V3 }[];
/** Trục khung bàn tay mà ý định chốt, theo phần: giá của bàn tay nhường ở giới hạn cổ tay; `hold` là trục của món */
type AimAxes = { h: V3; w: number; hold?: true }[];
/** Trục phụ yếu giữ độ lăn khi ý định chỉ chốt một trục (lòng tay, ngón, trục món) */
const ROLL_W = 0.15;
/**
 * Độ nhường (độ) từ bàn tay `Hi` tới bàn tay `Hd`: góc lớn nhất của các trục ý định chốt (từ nửa trọng số lớn nhất); không
 * ý định thì góc quay giữa hai khung
 */
const yieldAngle = (Hi: M3, Hd: M3, axes: AimAxes) => {
  const top = Math.max(0, ...axes.map((a) => a.w));
  if (!(top > 0)) return ang3(Hi, Hd);
  return Math.max(
    ...axes.filter((a) => a.w >= 0.5 * top).map((a) => ang(mv(Hi, a.h), mv(Hd, a.h))),
  );
};
/** Cung (độ) trước điểm đối diện giữa tầm xoay, lệch mà bàn tay nhường nhạt dần về nghiệm chạm giới hạn liền trên vòng */
const OPP_RAMP = 45;
/**
 * Giá ý định mất khi bàn tay nhường, trong `E(φ)`: `W_MISS · Σ w · (1 − cos lệch) / 2` trên các trục ý định chốt (không ý
 * định: cả khung) — trơn và phẳng ở lệch 180°, nên ý định đòi ngược hẳn không đẩy khuỷu về hai phía
 */
export const W_MISS = 10;
/** Phần ý định mất giữa bàn tay theo ý định `Hi` và bàn tay đã nhường `Hy` trên các trục `axes` */
const missOf = (Hi: M3, Hy: M3, axes: AimAxes) =>
  axes.reduce((m, a) => m + (a.w * (1 - dot(mv(Hi, a.h), mv(Hy, a.h)))) / 2, 0);
/** Mốc đầu của người cầm mà mặt món quay vào là áp mặt (áp tai): trục `top` của món theo đường tai – miệng */
const EAR_MARKS: readonly BodyMark[] = ["head", "ear", "cheek"];
/** Mốc tay (`to` của đích) của món áp tai: phần đích đặt ở đây là phần của giá đường tai – miệng */
const EAR_REACH: readonly BodyMark[] = ["ear", "cheek"];
/** Thang (độ) của giá trục `top` món áp tai lệch đường tai – miệng: lệch ngần này có giá `1`, như cổ tay gập 50° */
export const EAR_LINE_SPAN = 15;
/** Hệ số nhân giá `E(φ)` khi áp tai đủ phần: trung bình Gibbs của `settlePhi` lạnh đi ngần ấy lần */
const EAR_SETTLE_SHARP = 10;
/**
 * Giá trục `top` của món (three, đơn vị) lệch hướng `line` (miệng → tai) nhìn dọc trục hai tai `n` (đơn vị):
 * `2 · (|a| − a · line / |line|) / EAR_LINE_SPAN²` với `a` là `top` chiếu vuông góc `n` — gần `(lệch / EAR_LINE_SPAN)²`, liền
 * cả khi `top` dọc `n`. docs/11-nhom-cam.md#9-palmbox--hộp-cỡ-lòng-tay-bản-đầu
 */
export function earLineCost(top: V3, line: V3, n: V3): number {
  const a = sub(top, mul(n, dot(top, n)));
  const l = sub(line, mul(n, dot(line, n)));
  const ll = len(l);
  if (ll < 1e-9) return 0;
  return (2 * (len(a) - dot(a, l) / ll)) / (EAR_LINE_SPAN * D) ** 2;
}

function solveCore(T: Trunk3, sp: ActInput): Solved {
  const report = { R: {}, L: {} } as Record<"R" | "L", AimReport>;
  const wrist: Partial<Record<"R" | "L", WristTbd>> = {};
  const trace: Partial<Record<"R" | "L", ArmTrace>> = {};
  if (!needsSolve(sp)) return { input: sp, report, wrist, trace };
  const P0 = sp.pose;
  const W0 = sp.world!;
  let P: PoseIn = { ...P0, reach: { ...P0.reach }, hand: { ...P0.hand }, aim: undefined };
  const hands: ActHands = { ...W0.hands };
  const { s } = T;
  const k = T.hand ? T.hand.k * s : 1;
  const long = T.hand ? T.hand.long * s : 1;
  const dims = handDims(k / s, long / s);
  const placed = placedHolds(T, W0.hands);
  const roles = holdRoles(placed.hands, dims);
  // món trong khung bàn tay (tay mang món) và tâm nắm của dáng chỗ cầm; người que không bàn tay nắm ở mút nét
  const extras: Partial<Record<number, HoldState>> = {};
  for (const side of [-1, 1]) {
    const r = roles[side];
    if (!r) continue;
    const stick: V3 | undefined = T.hand
      ? undefined
      : [0, (-(BONES3.limb * T.w.sleeve) / 10) * s, 0];
    let center = gripCenter(r.hand.pose, side, k, long);
    let G: GripFrame | undefined;
    if (r.role === "lead") {
      ({ G, center } = leadGrip(r.hold, side, k, long, s));
      if (stick) G = { ...G, p: add(sub(G.p, center), stick) };
    }
    extras[side] = { gripAt: stick ?? center, ...(G && { G, spec: r.hold.spec }) };
  }
  const state = (A: ReturnType<typeof arm3>, side: number): HandState => ({
    at: A.wr,
    R: A.Rw,
    k,
    long,
    v: A.v,
    side,
    ...(!T.hand && { stick: mul(A.grip, s) }),
    ...extras[side],
  });
  // tay của kênh `armRight` của hành động giải trước: clip soi gương thì tay trái
  const first = P0.mirror ? 1 : -1;
  const sides = [first, -first];
  const dep = (side: number) => {
    const rw = side === -1 ? W0.hands?.right : W0.hands?.left;
    const ch = side === -1 ? "ar" : "al";
    return (
      usesOther(P0.reach?.[ch], P0.aim?.[ch]) ||
      usesOther(rw, rw?.aim) ||
      roles[side]?.role === "support"
    );
  };
  // tay bám vào tay kia giải sau tay kia
  if (dep(first) && !dep(-first)) sides.reverse();
  const cycle = dep(-1) && dep(1);
  const done: Partial<Record<number, HandState>> = {};
  const fromRig = (p: readonly number[]): V3 => [p[0] * 0.01, -p[1] * 0.01, -p[2] * 0.01];
  for (const side of sides) {
    const ch = side === -1 ? "ar" : "al";
    const wk = side === -1 ? "right" : "left";
    const rb = P0.reach?.[ch];
    const role = roles[side];
    const item = placed.sols[side];
    if (item) {
      // món đặt trước: cổ tay, khung bàn tay và khuỷu là nghiệm `graspAtTime`, không ý định, không đi từ mẫu trước;
      // cổ tay vượt giới hạn thì vẽ cổ tay dừng ở giới hạn, ngoài tầm với thì tay duỗi về `Wp`
      const w = item.arm.wrist;
      const fingers = (role ?? { pose: actHand(P0, ch) }).pose.slice(2);
      P = placeArm(P, hands, ch, wk, item.Wp, item.arm.pole, wristOf(item.arm), fingers);
      const A = arm3(T, P, hands, side);
      const front = (R: M3) => rigDir(unit(mv(R, mv(item.frame.G.R, [0, 0, 1]))));
      const off = mm(tr(item.Rw), A.Rw);
      const clamped = (["turn", "bend", "dev"] as const).filter((x) => w.over[x] > 0);
      report[T.tag(side)] = {
        reach: { to: "at", point: "wrist", gap: (len(sub(A.wr, item.Wp)) * 100) / s },
        hold: {
          axis: [0, 0, 1],
          want: front(item.Rw),
          got: front(A.Rw),
          err: Math.acos(Math.max(-1, Math.min(1, (off[0] + off[4] + off[8] - 1) / 2))) / D,
          clamped,
          grasp: withBody(
            {
              ...graspReport(item, item.t0, "item"),
              ...(W0.hands?.[wk]?.hold?.grasp?.keyed && { keyed: true as const }),
            },
            item.arm,
          ),
        },
      };
      done[side] = state(A, side);
      const gripAt = extras[side]?.gripAt;
      trace[T.tag(side)] = { placed: item, ...(gripAt && { gripAt }) };
      continue;
    }
    let rw = W0.hands?.[wk];
    const lead = role?.role === "support" ? done[role.lead] : undefined;
    let entering = false;
    if (role?.role === "support" && lead?.G && lead.spec) {
      // tay phụ: đích là chỗ cầm của tay này trên món tay kia mang, lòng tay và ngón theo khung món
      let ax = gripAxes(role.hand);
      const h0 = supportFrom(role.hold, side, role.lead, dims);
      if (h0) {
        // đổi chỗ cầm: mốc của tay phụ trên món hoà từ chỗ cũ
        const a0 = gripAxes(h0);
        const f = 1 - role.hold.from!.k;
        ax = {
          at: lerp3(a0.at, ax.at, f),
          palm: unit(lerp3(a0.palm, ax.palm, f)),
          fingers: unit(lerp3(a0.fingers, ax.fingers, f)),
        };
      }
      const toW = (v: V3) => mv(lead.R, mv(lead.G!.R, v));
      const at = rigOf(add(lead.at, mv(lead.R, gripPoint(lead.G, ax.at))));
      const item: ReachTerm = { k: 1, at, point: "grip" };
      const held: AimTerm = {
        k: 1,
        palm: { abs: toW(ax.palm) },
        fingers: { abs: toW(ax.fingers) },
      };
      // vừa cầm: tay phụ hoà từ chỗ nó đang ở (đích của nó, hay hành động) tới mốc trên món
      const own = rw?.hold?.item === role.hold.item ? rw.hold : role.hold;
      const e = own.enter ?? 1;
      entering = e < 0.999;
      const was: readonly ReachTerm[] | undefined =
        rw && rw.w > 0
          ? hasTerms(rw)
            ? rw.terms
            : [{ k: 1, at: [...rw.at] as V3, point: "wrist" }]
          : undefined;
      const fade = (ts: readonly ReachTerm[]) => ts.map((t) => ({ ...t, k: t.k * (1 - e) }));
      const grab = (ts: readonly ReachTerm[]) => [...fade(ts), { ...item, k: e }];
      const spline = entering ? rw?.spline : undefined;
      rw = {
        w: entering ? (was ? rw!.w + (1 - rw!.w) * e : e) : 1,
        at,
        ...(rw?.elbow && {
          elbow: rw.elbow,
          ...(rw.elbowW !== undefined && { elbowW: rw.elbowW }),
        }),
        terms: entering ? [...fade(was ?? []), { ...item, k: was ? e : 1 }] : [item],
        // đoạn `auto`: mỗi mốc của chuỗi hoà cùng phần với chỗ cầm, cổ tay vẫn đi theo `spline`
        ...(spline && {
          spline: {
            ...spline,
            keys: [
              spline.keys[0] && grab(spline.keys[0]),
              grab(spline.keys[1]),
              grab(spline.keys[2]),
              spline.keys[3] && grab(spline.keys[3]),
            ],
          },
        }),
        aim: {
          terms: entering
            ? [
                { ...held, k: e },
                ...(rw?.aim?.terms ?? [{ k: 1, keep: true }]).map((t) => ({
                  ...t,
                  k: t.k * (1 - e),
                })),
              ]
            : [held],
        },
        ...(rw?.hold && { hold: rw.hold }),
      };
    }
    const aimB = P0.aim?.[ch];
    const aimW = rw && (rw.w > 0 || rw.hold) ? rw.aim : undefined;
    if (!hasTerms(rb) && !hasTerms(rw) && !aimB && !aimW && !role) continue;
    const other = done[-side] ?? state(arm3(T, P, hands, side * -1), -side);
    const rep: AimReport = cycle ? { cycle: true } : {};
    const raw = actHand(P0, ch);
    // đang cầm: ngón theo dáng của chỗ cầm, không theo hành động
    const fingersV = role ? role.pose.slice(2) : raw.slice(2);
    const body = (v: readonly number[]): V3 => [side * v[2], -v[1], v[0]];
    /** Điểm đích (three) của một số hạng và điểm bàn tay đặt vào đó */
    const goal = (t: ReachTerm, world: boolean): [V3, ReachPoint] => [
      t.to
        ? markAt(T, { to: t.to, side: t.side, offset: t.offset }, side, other)
        : world
          ? fromRig(t.at!)
          : T.frame.point(mul(body(t.at!), 0.01 * T.B.height)),
      t.point ?? (t.to ? "palm" : "wrist"),
    ];
    /** Cổ tay (three) đưa các điểm bàn tay vào đích khi khung bàn tay là `R`, góc ngón `v` */
    const wristFor = (terms: readonly ReachTerm[], world: boolean, R: M3, v: readonly number[]) => {
      let acc: V3 = ZERO3;
      let sum = 0;
      for (const t of terms) {
        const [p, pt] = goal(t, world);
        const h: HandState = {
          at: ZERO3,
          R,
          k,
          long,
          v,
          side,
          ...(!T.hand && { stick: [0, (-(BONES3.limb * T.w.sleeve) / 10) * s, 0] as V3 }),
          ...extras[side],
        };
        acc = add(acc, mul(sub(p, handAt(h, pt)), t.k));
        sum += t.k;
      }
      return mul(acc, 1 / (sum || 1));
    };
    /** Cổ tay của đích thế giới `r`: đoạn `auto` giải cổ tay từng mốc rồi nội suy bậc ba */
    const worldWrist = (r: ReachIn, R: M3, v: readonly number[]): V3 => {
      const s = r.spline;
      if (!s) return hasTerms(r) ? wristFor(r.terms!, true, R, v) : fromRig(r.at as V3);
      const [a, b, c, d] = s.keys.map((k) => k && wristFor(k, true, R, v));
      return hermiteN(a, b!, c!, d, ...s.h, s.f) as V3;
    };
    const toBody = (p: V3): [number, number, number] => {
      const v = mul(mv(tr(T.Rr), sub(p, T.root)), 1 / (s * 0.01 * T.B.height));
      return [v[2], -v[1], side * v[0]];
    };
    /**
     * Điểm đích chính của tay (three) và điểm bàn tay đặt vào đó: hướng tới một mốc đo từ chỗ bàn tay sẽ ở (điểm ấy đã
     * nằm trên đích), không từ chỗ bàn tay đang thử — điểm bàn tay sát mốc thì hướng ấy không lắc theo từng vòng giải
     */
    const anchorOf = (r: ReachIn, world: boolean, k: number) => {
      if (!hasTerms(r))
        return world ? [{ at: fromRig(r.at as V3), pt: "wrist" as ReachPoint, k }] : [];
      const sum = r.terms!.reduce((n, t) => n + t.k, 0) || 1;
      return r.terms!.map((t) => {
        const [at, pt] = goal(t, world);
        return { at, pt, k: (k * t.k) / sum };
      });
    };
    // hai nguồn đích hoà như `actReach` (thân trước, thế giới đè lên): phần của mỗi nguồn trong đích đã hoà
    const kb = rb && rb.w > 0 ? Math.min(1, rb.w) : 0;
    const kw = rw && rw.w > 0 ? Math.min(1, rw.w) : 0;
    const kAll = 1 - (1 - kb) * (1 - kw);
    const share = { b: kAll > 0 ? (kb * (1 - kw)) / kAll : 0, w: kAll > 0 ? kw / kAll : 0 };
    // mọi số hạng của mọi nguồn theo phần của nó: đích đổi số hạng nặng nhất thì hướng `to` không nhảy
    const anchors = [
      ...(share.b > 0 ? anchorOf(rb!, false, share.b) : []),
      ...(share.w > 0 ? anchorOf(rw!, true, share.w) : []),
    ];
    const dirOf = (d: AimDir | undefined, h: HandState, from: HandPoint) =>
      d &&
      (d.abs
        ? d.abs
        : d.to
          ? sub(
              markAt(T, { to: d.to, side: d.side, offset: d.offset }, side, other),
              anchors.reduce(
                (p, a) => add(p, mul(sub(a.at, handAt(h, a.pt)), a.k)),
                handAt(h, from),
              ),
            )
          : bodyDir(T, side, d.v!));
    const eye = W0.eye ?? W0.lens?.eye;
    /** Số hạng ý định `ha` thuộc lần cầm tay dẫn đang mang */
    const leads = (ha: HoldAim) =>
      role?.role === "lead" &&
      rw?.hold?.item === ha.item &&
      (rw.hold.grip === ha.grip || rw.hold.from?.grip === ha.grip);
    /**
     * Mặt món quay vào đầu người cầm, cảnh không khai `roll`, món khai `top`: giá trục `top` của món ở khung bàn tay `R` lệch
     * đường tai – miệng nhìn ngang đầu (`earLineCost`)
     */
    const earOf = (ha: HoldAim): { k: number; f: (R: M3) => number } | undefined => {
      const x = extras[side];
      const t = ha.face?.target;
      if (!x?.G || !x.spec?.top || ha.roll || !t || !("to" in t) || !leads(ha)) return undefined;
      if (!EAR_MARKS.includes(t.to) || t.side === "other" || !hasTerms(rw)) return undefined;
      // bình phương phần đích ở tai, má: vừa rời chỗ cũ thì giá tai gần như chưa có
      const all = rw!.terms!.reduce((s, r) => s + r.k, 0);
      const k =
        ((Math.min(1, rw!.w) *
          rw!.terms!.reduce((s, r) => s + (r.to && EAR_REACH.includes(r.to) ? r.k : 0), 0)) /
          (all || 1)) **
        2;
      if (!(k > 0)) return undefined;
      const ear = markAt(T, { to: "ear" }, side, other);
      const n = unit(sub(ear, markAt(T, { to: "ear", side: "other" }, side, other)));
      const line = sub(ear, markAt(T, { to: "mouth" }, side, other));
      const top = unit(mv(x.G.R, itemGeom(x.spec).U));
      return { k, f: (R) => earLineCost(mv(R, top), line, n) };
    };
    /** Ý định của món tay này mang: trục chính (và trục phụ) quay về đích, giải qua `aimWrist`; `undefined` là giữ bàn tay */
    const holdSolve = (
      ha: HoldAim,
      ref: readonly number[],
      A: Pick<ReturnType<typeof arm3>, "Re">,
      h: HandState,
    ) => {
      const G = h.G;
      const main = ha.face ?? ha.roll;
      if (!G || !main || !leads(ha)) return undefined;
      const origin = add(h.at, mv(h.R, G.p));
      // tâm sọ đo từ đích tay (chỗ món áp vào): món áp đầu nằm tiếp tuyến sọ ở đó, không xoay theo tâm món
      const onHead = anchors.reduce((p, a) => add(p, mul(sub(a.at, origin), a.k * kAll)), origin);
      const dirTo = (t: HoldTarget): V3 | undefined => {
        if ("name" in t) {
          if (t.name === "camera") return eye && sub(fromRig(eye), origin);
          const a = markAt(T, { to: "eye" }, side, other);
          const b = markAt(T, { to: "eye", side: "other" }, side, other);
          return sub(mul(add(a, b), 0.5), origin);
        }
        if ("v" in t) return t.head ? headDir(T, side, t.v) : bodyDir(T, side, t.v);
        if ("to" in t)
          return sub(
            markAt(T, { to: t.to, side: t.side, offset: t.offset }, side, other),
            t.to === "head" ? onHead : origin,
          );
        return sub(fromRig(t.at), origin);
      };
      const want = (x: NonNullable<HoldAim["face"]>) => {
        const d0 = dirTo(x.target);
        if (!d0 || len(d0) < 1e-9) return undefined;
        let d = unit(d0);
        const u = cross(d, UP3);
        if (x.tilt && len(u) > 1e-6) d = spin(d, unit(u), x.tilt * D);
        return d;
      };
      const aH = unit(mv(G.R, main.axis));
      const dMain = want(main);
      if (!dMain) return undefined;
      const { n, f } = handAxes(side);
      const R0 = handR(A, ref);
      const axes = [{ h: aH, d: dMain, w: 1 }];
      let Rt: M3 | undefined;
      const second = ha.face && ha.roll;
      const dR0 = second && want(second);
      if (second && dR0) {
        const r0 = mv(G.R, second.axis);
        const rH = sub(r0, mul(aH, dot(r0, aH)));
        const dR = sub(dR0, mul(dMain, dot(dR0, dMain)));
        if (len(rH) > 1e-3 && len(dR) > 1e-3) {
          const [ru, du] = [unit(rH), unit(dR)];
          Rt = mm(fromColumns(dMain, du, cross(dMain, du)), tr(fromColumns(aH, ru, cross(aH, ru))));
          axes.push({ h: ru, d: du, w: 0.3 });
        }
      }
      if (!Rt) {
        // một trục: lăn quanh trục chính theo giá thoải mái cổ tay trên cẳng tay này (áp tai: cộng giá trục máy lệch
        // đường tai – miệng), từ cú quay ít nhất (lấy liền)
        const R1 = mm(turnTo(unit(mv(R0, aH)), dMain), R0);
        const roll = (p: number) => mm(spinM(dMain, p * D), R1);
        const earE = earOf(ha);
        const ease = (p: number) => {
          const R = roll(p);
          const w = wristAngles(mm(tr(A.Re), R), side);
          const e = wristEase(...gimbalBlend([w.turn, w.bend, w.dev]));
          return e.ease + e.over + (earE ? earE.k * earE.f(R) : 0);
        };
        Rt = roll(settlePhi((p) => p, ease, 0, -SETTLE_HALF, SETTLE_HALF).x);
      }
      const sol = aimWrist(A.Re, side, mv(Rt, n), mv(Rt, f), {
        turn: ref[0],
        dev: ref[2],
        free: true,
        axes,
      });
      const err = sol.axisErr?.[0] ?? 0;
      const got = mv(mm(A.Re, wristTurn(sol.turn, sol.bend, sol.dev, side)), aH);
      const bH = Math.abs(dot(n, aH)) < Math.abs(dot(f, aH)) ? n : f;
      return {
        sol,
        err,
        axes:
          axes.length > 1
            ? axes.map((a) => ({ h: a.h, w: a.w }))
            : [
                { h: aH, w: 1 },
                { h: bH, w: ROLL_W },
              ],
        report: {
          axis: [...main.axis] as V3,
          want: rigDir(dMain),
          got: rigDir(unit(got)),
          err,
          clamped: overKeys([sol.turn, sol.bend, sol.dev]),
          ...(main.label && { toward: main.label }),
        },
      };
    };
    const dev0 = P0.lift?.[ch] ? num(P0[ch][2]) : 0;
    /**
     * Xoay, gập, lệch cổ tay (trước giới hạn) của các số hạng ý định cộng theo phần, trên cẳng tay `A`: `keep` lấy `base`; bậc
     * tự do ý định không chốt (lăn quanh lòng tay, quanh ngón, quanh trục món) theo `ref` trên chính cẳng tay ấy
     */
    const solveAim = (
      aim: Aim,
      base: [number, number, number],
      ref: readonly number[],
      A: Pick<ReturnType<typeof arm3>, "Re">,
      h: HandState,
    ) => {
      const err = { palm: 0, fingers: 0, wp: 0, wf: 0 };
      const dirs: AimDirs = [];
      const yAxes: AimAxes = [];
      let held: { k: number; report: NonNullable<AimReport["hold"]> } | undefined;
      // các số hạng hoà theo khung bàn tay (đường ngắn), không cộng góc: góc trước giới hạn của một số hạng cuộn vòng được
      let acc: M3 | undefined;
      let sum = 0;
      const add = (q: readonly number[], k: number) => {
        const M = wristTurn(q[0], q[1], q[2], side);
        sum += k;
        acc = acc ? mixRotation(acc, M, k / sum) : M;
      };
      for (const a of aim.terms) {
        if (a.hold) {
          const r = holdSolve(a.hold, ref, A, h);
          add(r ? [r.sol.turn, r.sol.bend, r.sol.dev] : base, a.k);
          if (r) for (const x of r.axes) yAxes.push({ h: x.h, w: a.k * x.w, hold: true });
          if (r && (!held || a.k > held.k)) held = { k: a.k, report: r.report };
          continue;
        }
        if (a.raw || a.keep || (!a.palm && !a.fingers)) {
          add(a.raw ? [a.raw[0], a.raw[1], base[2]] : base, a.k);
          continue;
        }
        const dp = dirOf(a.palm, h, "palm");
        const df = dirOf(a.fingers, h, "wrist");
        dirs.push({ k: a.k, palm: dp && unit(dp), fingers: df && unit(df) });
        const { n, f } = handAxes(side);
        yAxes.push(
          { h: n, w: a.k * (dp ? 1 : ROLL_W) },
          { h: f, w: a.k * (df ? (dp ? 0.6 : 1) : ROLL_W) },
        );
        const sol = aimWrist(A.Re, side, dp, df, {
          bend: a.bend,
          turn: ref[0],
          dev: ref[2],
          free: true,
        });
        add([sol.turn, sol.bend, sol.dev], a.k);
        if (sol.palmErr !== undefined)
          [err.palm, err.wp] = [err.palm + a.k * sol.palmErr, err.wp + a.k];
        if (sol.fingerErr !== undefined)
          [err.fingers, err.wf] = [err.fingers + a.k * sol.fingerErr, err.wf + a.k];
      }
      // phần còn thiếu tới đủ là góc 0
      if (sum < 1) add([0, 0, 0], 1 - sum);
      return {
        tbd: anglesNear(acc!, base),
        palm: err.wp > 0.5 ? err.palm / err.wp : undefined,
        fingers: err.wf > 0.5 ? err.fingers / err.wf : undefined,
        hold: held?.report,
        dirs,
        axes: yAxes,
      };
    };
    const drive = kAll > 0;
    // hướng khuỷu khai ở từng nguồn và phần của nó (`elbowW`); phần còn lại là khuỷu ưu tiên của cổ tay (`φ = 0`)
    const declOf = (r: ReachIn | undefined, k: number, body: boolean) =>
      k > 0 && r?.elbow
        ? { e: { v: r.elbow, ...(body && { body }) } as ElbowDir, k: Math.min(1, r.elbowW ?? 1) }
        : undefined;
    const decl = [declOf(rb, share.b, true), declOf(rw, share.w, false)] as const;
    // phần khai của khuỷu đã hoà
    const declK = share.b * (decl[0]?.k ?? 0) + share.w * (decl[1]?.k ?? 0);
    /** Hướng khuỷu thô (three) của từng nguồn ở cổ tay `Wg`: khuỷu ưu tiên hoà với hướng khai theo `elbowW`, như `actReach` */
    const rawPoles = (inp: ArmInput, Wg: V3, n: V3, out: V3) => {
      const p = unit(prefPole(inp.Rr, side, inp.S, Wg, inp.l1 + inp.l2));
      return decl.map((d) => {
        if (!d) return p;
        const e = elbowRig(inp.Rr, side, d.e);
        return poleMix(n, out, p, unit([e[0], -e[1], -e[2]]), d.k);
      }) as [V3, V3];
    };
    // khuỷu khoá (`elbowLock` của `world.hands`): phần ấy của khuỷu nằm đúng `elbow`, không dò, không `HOLD_SWIVEL_SLEW`
    const lock = decl[1] ? Math.min(1, rw!.elbowLock ?? 0) * share.w * decl[1].k : 0;
    // nguồn tự nó vào bộ giải (đích theo mốc, ý định, món); nguồn trần chỉ nhận khuỷu đã giải theo phần của nguồn kia
    const own = {
      b: hasTerms(rb) || !!aimB || !!role || !!rw?.hold,
      w: hasTerms(rw) || !!aimW || !!role,
    };
    /** Hướng khuỷu (three) đặt vào từng nguồn đang kéo tay: `actReach` hoà chúng */
    let poles: { b: V3; w: V3 } | undefined;
    /** Đặt đích, hướng khuỷu, bàn tay và lệch cổ tay vào tư thế đang giải; cổ tay đích theo khung bàn tay `R` */
    const place = (R: M3, q: readonly number[]) => {
      const v = [q[0], q[1], ...fingersV];
      const elOf = (r: ReachIn, k: number, e: V3 | undefined) =>
        k > 0 && e
          ? { elbow: e }
          : r.elbow && { elbow: r.elbow, ...(r.elbowW !== undefined && { elbowW: r.elbowW }) };
      if (hasTerms(rb)) {
        const at = toBody(wristFor(rb!.terms!, false, R, v));
        const e = elOf(rb!, kb, poles && toBodyDir(T, side, poles.b));
        P = { ...P, reach: { ...P.reach, [ch]: { at, ...e, w: rb!.w } } };
      } else if (kb > 0 && poles) {
        P = {
          ...P,
          reach: { ...P.reach, [ch]: { ...rb!, elbow: toBodyDir(T, side, poles.b), elbowW: 1 } },
        };
      }
      if (rw) {
        const g = worldWrist(rw, R, v);
        const e = elOf(rw, kw, poles && rigDir(poles.w));
        hands[wk] = { at: [g[0] * 100, -g[1] * 100, -g[2] * 100], ...e, w: rw.w };
      }
      // kênh không nâng là tay buông ở góc 0: nâng nó với góc 0 để mang lệch cổ tay
      const arm = P.lift?.[ch] ? [...P[ch]] : [0, 0, 0, 0, 0];
      arm[2] = q[2];
      P = { ...P, [ch]: arm, lift: { ...P.lift, [ch]: true }, hand: { ...P.hand, [ch]: v } };
    };
    const handR = (A: Pick<ReturnType<typeof arm3>, "Re">, q: readonly number[]) =>
      mm(A.Re, wristTurn(q[0], q[1], q[2], side));
    /** Xoay, gập, lệch của bàn tay `M` trên cẳng tay, xoay và lệch cuộn về gần `q` */
    const anglesNear = (M: M3, q: readonly number[]): [number, number, number] => {
      const w = wristAngles(M, side);
      return [q[0] + wrapDeg(w.turn - q[0]), w.bend, q[2] + wrapDeg(w.dev - q[2])];
    };
    // phần ý định của nguồn thế giới trong bàn tay: món đang cầm là đủ
    const wwOf = rw?.hold ? 1 : Math.min(1, rw?.w ?? 0);
    // áp tai không khai `roll`: giá trục máy lệch đường tai – miệng theo phần ý định, cho cả bước chọn khuỷu
    const ears = (aimW?.terms ?? []).flatMap((a) => {
      const e = a.hold && earOf(a.hold);
      return e ? [{ k: a.k * wwOf * e.k, f: e.f }] : [];
    });
    const earMiss = (R: M3) => ears.reduce((e, x) => e + x.k * x.f(R), 0);
    const earK = Math.min(
      1,
      ears.reduce((s, x) => s + x.k, 0),
    );
    const aimK = (a: Aim | undefined, w: number) =>
      a
        ? w *
          Math.min(
            1,
            a.terms.reduce((n, t) => n + (t.palm || t.fingers || t.hold ? t.k : 0), 0),
          )
        : 0;
    // phần ý định của bàn tay đã hoà; phần còn lại giữ cả khung bàn tay khi nhường ở giới hạn cổ tay
    const intentK = 1 - (1 - aimK(aimB, 1)) * (1 - aimK(aimW, wwOf));
    /**
     * Bàn tay theo ý định (đích hệ thân rồi thế giới) ở cẳng tay `A`, bàn tay `h`, từ góc `base` (bàn tay không ý định):
     * góc trước giới hạn, báo
     */
    const aimAt = (
      A: Pick<ReturnType<typeof arm3>, "Re">,
      h: HandState,
      base: [number, number, number],
    ) => {
      let nb = base;
      const out: Pick<AimReport, "palm" | "fingers" | "hold"> = {};
      let dirs: AimDirs = [];
      let axes: AimAxes = [];
      if (aimB) {
        const r = solveAim(aimB, nb, base0, A, h);
        nb = r.tbd;
        [out.palm, out.fingers, dirs, axes] = [r.palm, r.fingers, r.dirs, r.axes];
      }
      if (aimW) {
        const r = solveAim(aimW, nb, aimB ? nb : base0, A, h);
        const M = wristTurn(nb[0], nb[1], nb[2], side);
        nb = anglesNear(mixRotation(M, wristTurn(r.tbd[0], r.tbd[1], r.tbd[2], side), wwOf), nb);
        if (wwOf >= 0.999)
          [out.palm, out.fingers, out.hold, dirs] = [r.palm, r.fingers, r.hold, r.dirs];
        axes = [
          ...axes.map((a) => ({ ...a, w: a.w * (1 - wwOf) })),
          ...r.axes.map((a) => ({ ...a, w: a.w * wwOf })),
        ];
      }
      return { tbd: nb, rep: out, dirs, axes };
    };
    /** Lệch còn lại của lòng tay, ngón (độ) ở bàn tay `Hd` so với hướng đã khai `dirs`, như `aimWrist` đo */
    const aimErr = (Hd: M3, dirs: AimDirs) => {
      const e = { palm: 0, fingers: 0, wp: 0, wf: 0 };
      for (const d of dirs) {
        if (d.palm)
          [e.palm, e.wp] = [e.palm + d.k * ang(mv(Hd, [-side, 0, 0]), d.palm), e.wp + d.k];
        if (d.fingers)
          [e.fingers, e.wf] = [e.fingers + d.k * ang(mv(Hd, [0, -1, 0]), d.fingers), e.wf + d.k];
      }
      return {
        palm: e.wp > 0.5 ? e.palm / e.wp : undefined,
        fingers: e.wf > 0.5 ? e.fingers / e.wf : undefined,
      };
    };
    /**
     * Ý định nhường ở giới hạn cổ tay: bàn tay `Hi` (góc trước giới hạn `q` trên cẳng tay `Re`) vượt giới hạn thì về trong giới
     * hạn — lòng tay và ngón dừng ở giới hạn liền trên vòng như `aimWrist` (ngoài tầm đứng ở mép, đòi ngược hẳn thì về
     * dần giữa tầm); món còn độ lăn tự do thì bàn tay gần nhất theo trục món, tinh chỉnh trong hộp từ nghiệm chạm giới
     * hạn. Trong giới hạn thì đúng `q`
     */
    const yieldTo = (
      q: readonly number[],
      Re: M3,
      Hi: M3,
      axes: AimAxes,
      start?: readonly number[],
    ): [number, number, number] => {
      if (!(overMax(q) > 0)) return [q[0], q[1], q[2]];
      const { n, f } = handAxes(side);
      const unwrap = (y: readonly number[]): [number, number, number] => [
        q[0] + wrapDeg(y[0] - q[0]),
        y[1],
        q[2] + wrapDeg(y[2] - q[2]),
      ];
      if (!axes.some((a) => a.hold && a.w > 0)) {
        // trục ý định chốt (phần không ý định chốt cả khung): chỉ khai lòng tay thì ngón tự do, lệch theo hành động
        const keep = 1 - intentK;
        const wn = axes.reduce((x, a) => x + (dot(a.h, n) > 0.999 ? a.w : 0), keep);
        const wf = axes.reduce((x, a) => x + (dot(a.h, f) > 0.999 ? a.w : 0), keep);
        const top = Math.max(wn, wf);
        const c = aimWrist(
          Re,
          side,
          wn > 0.5 * top ? mv(Hi, n) : undefined,
          wf > 0.5 * top ? mv(Hi, f) : undefined,
          { turn: base0[0], dev: wf > 0.5 * top ? q[2] : base0[2] },
        );
        return unwrap([c.turn, c.bend, c.dev]);
      }
      const all = [...axes, { h: n, w: 1 - intentK }, { h: f, w: 1 - intentK }].filter(
        (a) => a.w > 0,
      );
      const g = gimbalBlend([wrapDeg(q[0]), q[1], wrapDeg(q[2])]);
      const k0 = wristClamp(g);
      // tinh chỉnh trong hộp (`aimWrist` có `axes`) từ nghiệm chạm giới hạn liền trên vòng — liền theo bàn tay cả khi lòng
      // tay gần dọc cẳng tay, chỗ xoay và lệch riêng lẻ nhảy — hay từ bàn tay đã nhường của lượt trước
      const c = aimWrist(Re, side, mv(Hi, n), undefined, {
        turn: q[0],
        dev: q[2],
        axes: all.map((a) => ({ h: a.h, d: mv(Hi, a.h), w: a.w })),
        start: start ?? k0,
      });
      // ý định gần điểm đối diện giữa tầm xoay hay lệch: tinh chỉnh nhạt dần về nghiệm chạm giới hạn (ở đó về giữa tầm),
      // nên qua điểm ấy bàn tay không lật mép này sang mép kia
      const opp = Math.min(
        180 - Math.abs(g[0]),
        180 - Math.abs(wrapDeg(g[2] - (AIM_DEV[0] + AIM_DEV[1]) / 2)),
      );
      const u = smooth01(opp / OPP_RAMP);
      return unwrap([c.turn, c.bend, c.dev].map((x, j) => k0[j] + (x - k0[j]) * u));
    };
    // tay mang món theo ý định, tay đỡ món: cổ tay, khuỷu đi từ nghiệm của mẫu trước, mỗi mẫu tối đa `HOLD_SLEW`,
    // `HOLD_SWIVEL_SLEW`
    const slew =
      role?.role === "support" ||
      (role?.role === "lead" && !!aimW?.terms.some((t) => t.hold && t.k > 0.01))
        ? (priorWrist(T.c, role.hold, T.tag(side)) ?? null)
        : undefined;
    // phần của một mẫu đã trôi từ mẫu trước: tốc độ đều cả khi khung dày hơn mẫu
    const part = Math.min(1, (role?.hold.prior?.dt ?? HOLD_SLEW_STEP) / HOLD_SLEW_STEP);
    const base0: [number, number, number] = [raw[0] ?? 0, raw[1] ?? 0, dev0];
    /** Góc `base0` đọc lại trên cẳng tay `Re` của bàn tay `Hk`, cuộn về gần `base0` */
    const keepOn = (Re: M3, Hk: M3): [number, number, number] => {
      const w = wristAngles(mm(tr(Re), Hk), side);
      return [base0[0] + wrapDeg(w.turn - base0[0]), w.bend, base0[2] + wrapDeg(w.dev - base0[2])];
    };
    let A = arm3(T, P, hands, side);
    let tbd: [number, number, number] = base0;
    let H: M3;
    let phi: number | undefined;
    let pref: V3 | undefined;
    let elbowAxis: number | undefined;
    /** Bàn tay theo ý định trước khi nhường, và hướng đã khai của nó */
    let Hi: M3;
    let qi: [number, number, number];
    let dirs: AimDirs;
    let pinned: AimAxes = [];
    if (!drive) {
      // không đích: cẳng tay theo chuỗi góc, bàn tay theo ý định trên chính cẳng tay ấy, nhường tại chỗ
      const Hk = handR(A, base0);
      const r = aimAt(A, { ...state(A, side), R: Hk }, base0);
      [qi, dirs, pinned] = [r.tbd, r.dirs, r.axes];
      Hi = handR(A, qi);
      Object.assign(rep, r.rep);
      tbd = yieldTo(qi, A.Re, Hi, r.axes);
      H = handR(A, tbd);
    } else {
      const inp = armInput(T, side);
      // tay kia như đang đặt: số hạng lấn
      const B2 = arm3(T, P, hands, -side);
      const seg: ArmSeg = { S: B2.sh, E: B2.elbow, W: B2.wr };
      const soft = ARM_SOFT * (inp.l1 + inp.l2);
      /** Tâm đích (three): các điểm đích theo phần, chưa trừ điểm bàn tay — gốc của khuỷu, bàn tay không ý định */
      const centerOf = (terms: readonly ReachTerm[], world: boolean): V3 => {
        let acc: V3 = ZERO3;
        let sum = 0;
        for (const t of terms) [acc, sum] = [add(acc, mul(goal(t, world)[0], t.k)), sum + t.k];
        return mul(acc, 1 / (sum || 1));
      };
      const srcCenter = (r: ReachIn, world: boolean): V3 => {
        if (world && r.spline) {
          const [a, b, c, d] = r.spline.keys.map((k) => k && centerOf(k, true));
          return hermiteN(a, b!, c!, d, ...r.spline.h, r.spline.f) as V3;
        }
        if (hasTerms(r)) return centerOf(r.terms!, world);
        return world ? fromRig(r.at as V3) : T.frame.point(mul(body(r.at), 0.01 * T.B.height));
      };
      const Pt = add(
        share.b > 0 ? mul(srcCenter(rb!, false), share.b) : ZERO3,
        share.w > 0 ? mul(srcCenter(rw!, true), share.w) : ZERO3,
      );
      /** Cổ tay (three) đặt bàn tay khung `R` vào đích đã hoà hai nguồn */
      const wristAt = (R: M3, q: readonly number[]): V3 => {
        const v = [q[0], q[1], ...fingersV];
        const at = (r: ReachIn, world: boolean) =>
          world
            ? worldWrist(r, R, v)
            : hasTerms(r)
              ? wristFor(r.terms!, false, R, v)
              : T.frame.point(mul(body(r.at), 0.01 * T.B.height));
        return add(
          share.b > 0 ? mul(at(rb!, false), share.b) : ZERO3,
          share.w > 0 ? mul(at(rw!, true), share.w) : ZERO3,
        );
      };
      /**
       * Khung `φ` quanh trục vai → `Wx` (`phiBasis`): hướng khai của từng nguồn (`rawPoles`) và `want`, `φ` của chúng hoà
       * theo phần nguồn. `φ` thử đo từ `want` ở chính cổ tay của lần thử, nên khuỷu khai, khuỷu khoá đúng hướng ở cổ tay cuối
       */
      const frameAt = (Wx: V3) => {
        const B = phiBasis(inp, Wx);
        const n = unit(sub(Wx, inp.S));
        const at = (p: number) => unit(add(mul(B.d0, Math.cos(p * D)), mul(B.o0, Math.sin(p * D))));
        const phiOfV = (v: V3) => Math.atan2(dot(v, B.o0), dot(v, B.d0)) / D;
        const src = rawPoles(inp, Wx, n, B.o0);
        return {
          n,
          o0: B.o0,
          at,
          phiOfV,
          src,
          want: phiOfV(poleMix(n, B.o0, src[0], src[1], share.w)),
        };
      };
      /** Cẳng tay của tay với tới `Wx`, khuỷu lệch `d` độ khỏi hướng khai ở đó (`free`: khỏi khuỷu ưu tiên) */
      const foreTo = (Wx: V3, F: ReturnType<typeof frameAt>, d: number, free = false): M3 => {
        const [El, Wr, hinge] = twoBone3(
          inp.S,
          Wx,
          inp.l1,
          inp.l2,
          F.at((free ? 0 : F.want) + d),
          soft,
        );
        const f = armFrame(inp.S, El, Wr, hinge);
        return mm(f.R, rx(-f.b));
      };
      // cổ tay ước (hai bước cố định, không lặp): bàn tay của hành động trên tay với tới tâm đích, rồi cổ tay đặt bàn tay
      // ấy vào đích — điểm bàn tay xa cổ tay (đầu món, đầu ngón) thì cẳng tay gốc vẫn đúng hướng
      const C = wristAt(handR({ Re: foreTo(Pt, frameAt(Pt), 0) }, base0), base0);
      const F0 = frameAt(C);
      pref = F0.at(F0.want);
      if (declK > 0) {
        const axes = [unit(sub(Pt, inp.S)), F0.n];
        for (const e of decl) {
          if (!e) continue;
          const v = unit(rigDir(elbowRig(inp.Rr, side, e.e)));
          for (const n of axes) {
            const a = Math.asin(Math.min(1, len(sub(v, mul(n, dot(v, n)))))) / D;
            elbowAxis = Math.min(elbowAxis ?? 90, a);
          }
        }
      }
      /** Cẳng tay gốc của bàn tay ở mỗi lần thử: tay với tới cổ tay ước, khuỷu lệch `d` độ khỏi hướng khai */
      const foreAt = (d: number, free = false): M3 => foreTo(C, F0, d, free);
      // bàn tay không ý định: khung của tay với tới cổ tay ước theo khuỷu ưu tiên (hay khai) cộng góc của hành động, tinh
      // thêm một lượt ở cổ tay của chính bàn tay ấy — hàm trơn của chỗ đích trong hệ thân
      const Wk = wristAt(handR({ Re: foreAt(0) }, base0), base0);
      const Hk = handR({ Re: foreTo(Wk, frameAt(Wk), 0) }, base0);
      const h0: HandState = { ...state(A, side), at: wristAt(Hk, base0), R: Hk };
      /**
       * Một lần thử, khuỷu lệch `d` khỏi hướng khai: bàn tay theo ý định trên cẳng tay thử, nhường ở giới hạn cổ tay trên
       * chính cẳng tay ấy, cổ tay đặt bàn tay đã nhường vào đích. `free`: lệch `d` khỏi khuỷu ưu tiên, giá như không khai
       */
      const seen = new Map<
        number,
        {
          c: ArmSol;
          E: number;
          Hi: M3;
          H: M3;
          q: [number, number, number];
          rep: object;
          dirs: AimDirs;
          axes: AimAxes;
        }
      >();
      const ev = (d: number, free = false) => {
        const key = Math.round(d * 1e9) * 2 + (free ? 1 : 0);
        let x = seen.get(key);
        if (x) return x;
        // hai lượt cố định: cẳng tay tới cổ tay ước, rồi tới cổ tay của bàn tay lượt đầu
        const pass = (Re1: M3, h: HandState, from?: M3) => {
          const r = aimAt({ Re: Re1 }, h, keepOn(Re1, Hk));
          const Hp = handR({ Re: Re1 }, r.tbd);
          const w = from && wristAngles(mm(tr(Re1), from), side);
          const q = yieldTo(r.tbd, Re1, Hp, r.axes, w && [w.turn, w.bend, w.dev]);
          const Hy = q.every((v, j) => v === r.tbd[j]) ? Hp : handR({ Re: Re1 }, q);
          return { r, Hp, q, Hy, W: wristAt(Hy, q) };
        };
        const p1 = pass(foreAt(d, free), h0);
        const {
          r,
          Hp,
          q,
          Hy,
          W: Wp,
        } = pass(foreTo(p1.W, frameAt(p1.W), d, free), { ...h0, at: p1.W, R: p1.Hy }, p1.Hy);
        const F = frameAt(Wp);
        const declared: ElbowDir | undefined =
          declK > 0 && !free ? { v: rigDir(F.at(F.want)) } : undefined;
        // giá cổ tay là của bàn tay theo ý định trên cẳng tay thử: khuỷu xoay cứu cổ tay trước khi ý định nhường
        const hand: HandAim = (fore) => {
          const w = wristAngles(mm(tr(fore), Hp), side);
          return { turn: w.turn, bend: w.bend, dev: w.dev };
        };
        const c = evalPhi(inp, Wp, hand, (free ? 0 : F.want) + d, undefined, seg, declared);
        const { n, f } = handAxes(side);
        const E =
          c.E +
          earMiss(Hy) +
          W_MISS *
            missOf(
              Hp,
              Hy,
              r.axes.length
                ? r.axes
                : [
                    { h: n, w: 1 },
                    { h: f, w: 1 },
                  ],
            );
        x = { c, E, Hi: Hp, H: Hy, q, rep: r.rep, dirs: r.dirs, axes: r.axes };
        seen.set(key, x);
        return x;
      };
      // khuỷu khai giữ hướng khai theo phần khai (`elbowW` · phần nguồn), đủ thì đúng hướng ấy; khuỷu ưu tiên dò tự do —
      // xoay khuỷu là thứ nhường trước khi cổ tay vượt giới hạn. Khai hoà một phần: khuỷu đi từ hướng khai tới chỗ dò tự do
      // (như không khai) đúng theo phần đã nhạt, nên xoay đều suốt quãng hoà chứ không bám mép khoảng dò
      let d = 0;
      if (lock < 1 && declK < 1) {
        // món đang mang thì giao với khoảng hãm `HOLD_SWIVEL_SLEW` quanh mẫu trước (`φ` của mẫu ấy đo từ hướng khai ở
        // cổ tay ước), khoảng ấy nở dần cùng lúc nên hai khoảng luôn giao nhau và tới đủ thì còn đúng hướng khai
        const g = 1 - declK;
        const sw = slew ? HOLD_SWIVEL_SLEW * part : 0;
        const from = slew ? wrapDeg(slew[3] - F0.want) : 0;
        const half = (slew ? 180 + sw : SETTLE_HALF) * g;
        const lo = Math.max(slew ? from - sw - 180 * (1 - g) : -Infinity, -half);
        const hi = Math.min(slew ? from + sw + 180 * (1 - g) : Infinity, half);
        // áp tai: Gibbs lạnh đi theo phần áp tai để khuỷu tới đáy trong khoảng hãm, không bò khi người đứng yên
        const sharp = 1 + earK * (EAR_SETTLE_SHARP - 1);
        const cost = (x: ReturnType<typeof ev>) => x.E * sharp;
        // chỗ dò tự do: khoảng như khi không khai (món đang mang: khoảng hãm quanh mẫu trước, đo từ khuỷu ưu tiên), nên tới
        // đủ phần nhạt thì liền với nhánh không khai
        const freeAt = () => {
          const fr = slew ? wrapDeg(slew[3]) : 0;
          const [a, b] = slew
            ? [
                Math.max(fr - sw - 180 * (1 - g), -180 - sw),
                Math.min(fr + sw + 180 * (1 - g), 180 + sw),
              ]
            : [-SETTLE_HALF, SETTLE_HALF];
          return settlePhi((x) => ev(x, true), cost, (a + b) / 2, a, b).x;
        };
        const sol =
          declK > 0
            ? Math.max(lo, Math.min(hi, g * freeAt()))
            : settlePhi(ev, cost, (lo + hi) / 2, lo, hi).x;
        d =
          lock > 0
            ? F0.phiOfV(poleMix(F0.n, F0.o0, F0.at(F0.want + sol), pref, lock)) - F0.want
            : sol;
      }
      const best = ev(d);
      Object.assign(rep, best.rep);
      dirs = best.dirs;
      // `φ` cho mẫu sau đo từ hướng khai ở cổ tay ước, như chỗ mẫu sau đọc nó
      phi = F0.want + d;
      /** Đặt bàn tay khung `Hx` (góc `q` cho ngón) vào đích: cổ tay theo điểm bàn tay, khuỷu lệch `d` khỏi hướng khai ở đó */
      const settle = (Hx: M3, q: readonly number[]) => {
        const F = frameAt(wristAt(Hx, q));
        const pole = F.at(F.want + d);
        // nguồn trần: từ hướng thô của nó tới khuỷu đã giải theo phần của nguồn kia
        const mix = (r: V3, k: number) => F.at(F.phiOfV(poleMix(F.n, F.o0, r, pole, k)));
        poles = { b: own.b ? pole : mix(F.src[0], kw), w: own.w ? pole : mix(F.src[1], kb) };
        place(Hx, q);
        A = arm3(T, P, hands, side);
        // góc cổ tay đọc ra trên cẳng tay đã vẽ, cuộn về gần `q`
        const w = wristAngles(mm(tr(A.Re), Hx), side);
        return [q[0] + wrapDeg(w.turn - q[0]), w.bend, q[2] + wrapDeg(w.dev - q[2])] as [
          number,
          number,
          number,
        ];
      };
      // bước một: bàn tay của lần thử (đã nhường trên cẳng tay thử), cổ tay đặt nó vào đích
      Hi = best.Hi;
      H = best.H;
      let t1 = settle(H, best.q);
      pinned = best.axes;
      if (kAll < 1) {
        // đích hoà một phần: bàn tay hoà theo phần đích từ bàn tay của tay không đích (ý định trên chính cẳng tay đã vẽ, góc
        // của hành động) — đích tắt dần thì bàn tay về đúng nghiệm không đích, không nhảy
        const r = aimAt(A, { ...state(A, side), R: handR(A, base0) }, base0);
        const Hn = handR(A, r.tbd);
        t1 = anglesNear(mm(tr(A.Re), mixRotation(Hn, handR(A, t1), kAll)), t1);
        Hi = mixRotation(Hn, Hi, kAll);
        if (r.axes.length) pinned = r.axes;
      }
      qi = anglesNear(mm(tr(A.Re), Hi), best.q);
      // bước hai: cẳng tay đã vẽ lệch cẳng tay thử (cổ tay dời theo bàn tay, đích hoà một phần) nên bàn tay ấy còn vượt thì
      // nhường nốt tại chỗ, cổ tay giữ nguyên: điểm bàn tay trôi đúng phần ấy
      tbd = yieldTo(t1, A.Re, handR(A, t1), pinned);
    }
    const yielded = yieldAngle(Hi, handR(A, tbd), pinned);
    if (yielded > 1e-6) {
      // ý định nhường: lệch còn lại đo ở bàn tay vẽ
      Object.assign(rep, aimErr(handR(A, tbd), dirs));
      if (rep.hold) rep.hold = { ...rep.hold, clamped: overKeys(qi) };
    }
    const solved = tbd;
    if (slew !== undefined) {
      // ý định đổi nhánh cổ tay (xoay quá tầm, gập gần 90): cổ tay đi dần tới nghiệm mới
      if (slew)
        tbd = tbd.map(
          (x, j) =>
            slew[j] + Math.max(-HOLD_SLEW * part, Math.min(HOLD_SLEW * part, wrapDeg(x - slew[j]))),
        ) as typeof tbd;
      wrist[T.tag(side)] = [...tbd, phi ?? 0];
    }
    // cổ tay đích theo bàn tay đã giải: góc còn đang đi tới nghiệm chỉ đổi bàn tay, không dời cổ tay
    place(H, tbd);
    A = arm3(T, P, hands, side);
    const h = state(A, side);
    if (rep.hold && h.G && (yielded > 1e-6 || tbd.some((x, j) => Math.abs(x - solved[j]) > 1e-9))) {
      // ý định nhường, hay cổ tay còn đang đi tới nghiệm: lệch của món đo ở bàn tay đã vẽ
      const got = rigDir(unit(mv(handR(A, tbd), unit(mv(h.G.R, rep.hold.axis)))));
      rep.hold = { ...rep.hold, got, err: ang(got, rep.hold.want) };
    }
    const lg = role?.role === "lead" ? role.hold.grasp : undefined;
    const fr = lg?.mode === "hand" && h.G ? holdHand(role!.hold, side, dims)?.frame : undefined;
    if (lg && fr) {
      const grasp = handGrasp(T, side, lg, fr, A, done[-side] && arm3(T, P, hands, -side));
      if (rep.hold) rep.hold = { ...rep.hold, grasp };
      else {
        // không ý định: trục là mặt trước của món, muốn và đạt theo bàn tay vẽ
        const front = rigDir(unit(mv(A.Rw, mv(h.G!.R, [0, 0, 1]))));
        rep.hold = { axis: [0, 0, 1], want: front, got: front, err: 0, clamped: [], grasp };
      }
    }
    const full =
      rw && rw.w >= 0.999 && hasTerms(rw) && !entering
        ? rw
        : rb && rb.w >= 0.999 && hasTerms(rb) && !(rw && rw.w > 0)
          ? rb
          : undefined;
    if (full) {
      const main = full.terms!.reduce((a, b) => (b.k > a.k ? b : a));
      const [want, pt] = goal(main, full === rw);
      let gap = len(sub(handAt(h, pt), want));
      if (full === rw && rw.spline) gap = Math.min(gap, len(sub(h.at, worldWrist(rw, h.R, h.v))));
      else if (full.terms!.length > 1) {
        // đang hoà giữa hai đích: đo tới đích đã hoà (đúng chỗ bộ giải nhắm), không tới đích của số hạng nặng nhất
        let acc: V3 = ZERO3;
        let sum = 0;
        for (const t of full.terms!) {
          const [p, q] = goal(t, full === rw);
          acc = add(acc, mul(sub(handAt(h, q), p), t.k));
          sum += t.k;
        }
        gap = Math.min(gap, len(acc) / (sum || 1));
      }
      rep.reach = {
        to: main.to ?? "at",
        point: pt,
        gap: (gap * 100) / s,
        ...(role?.role === "support" && full === rw
          ? { hold: "support" as const }
          : role && pt.startsWith("item:") && { hold: "item" as const }),
      };
    }
    report[T.tag(side)] = rep;
    const gripAt = extras[side]?.gripAt;
    trace[T.tag(side)] = {
      ...(pref && { elbow0: pref }),
      ...((aimB || aimW) && { aim: solved }),
      ...(gripAt && { gripAt }),
      ...(yielded > 1e-6 && { yield: yielded }),
      ...(elbowAxis !== undefined && { elbowK: declK, elbowAxis }),
    };
    done[side] = h;
  }
  return {
    input: {
      pose: { ...P, aim: undefined },
      world: { ...W0, ...(W0.hands && { hands }) },
    },
    report,
    wrist,
    trace,
  };
}

/** Hướng three ra hệ thân `[tiến, y, ra ngoài]` của tay bên `side` */
const toBodyDir = (T: Trunk3, side: number, d: V3): [number, number, number] => {
  const v = mv(tr(T.Rr), d);
  return [v[2], -v[1], side * v[0]];
};

/**
 * Đích theo mốc (`Reach.terms`) và bàn tay theo ý định (`Pose.aim`, `aim` của `world.hands`) của một người 3D quy về số
 * mà `act` và `actJoints` đọc: đích cổ tay hệ thân, thế giới và `turn` / `bend` của bàn tay. Mốc tính trên đúng nhân vật
 * `c` ở tư thế ấy; tay bám vào tay kia giải sau tay kia. Không có gì phải giải thì trả nguyên `sp`.
 * docs/01-rig.md#đích-theo-mốc
 */
export function resolveActing<T extends ActInput>(c: ActCharacter, sp: T): T {
  if (!needsSolve(sp)) return sp;
  const T0 = trunk3(c, sp);
  if (!T0) return plainActing(sp);
  const r = solveActing(T0, sp).input;
  return { ...sp, pose: r.pose, world: r.world } as T;
}

/** Như `resolveActing`, kèm độ lệch còn lại từng tay (`AimReport`): `check`, `scene_probe` đọc */
export function actAim(
  c: ActCharacter,
  sp: ActInput,
): { input: ActInput; report: Record<"R" | "L", AimReport> } | undefined {
  const T0 = trunk3(c, sp);
  return T0 && solveActing(T0, sp);
}

/** Bàn tay bên `side` (`-1` phải) người 3D vẽ ở `sp`: cổ tay, khung bàn tay, khuỷu (three) và dáng — cho `ReachHold.was` */
export function actHandAt(c: ActCharacter, sp: ActInput, side: number): WasHand | undefined {
  const T = trunk3(c, sp);
  if (!T) return undefined;
  const x = solveActing(T, sp).input;
  const A = arm3(T, x.pose, x.world?.hands, side);
  return { Wp: A.wr, Rw: A.Rw, arm: { elbow: A.elbow }, frame: { pose: A.v } };
}

/** Tay một bên người 3D vẽ ra (three) kèm cái bộ giải đã dùng cho nó: `actArm` */
export interface ActArm {
  inp: ArmInput;
  /** Vai, khuỷu, cổ tay, khung bàn tay như vẽ */
  S: V3;
  E: V3;
  W: V3;
  Rw: M3;
  /** Xoay, gập, lệch cổ tay như vẽ */
  wrist: [number, number, number];
  /** Tâm nắm như điểm `grip` của đích tay */
  grip: V3;
  /** Tay kia như vẽ */
  other: ArmSeg;
  report: AimReport;
  trace?: ArmTrace;
}

/**
 * Tay bên `side` (`-1` phải) người 3D vẽ ở `sp`, cùng lần giải với `actAim` / `actJoints`: khớp, góc cổ tay, tâm nắm,
 * báo của tay ấy và vết bộ giải (`ArmTrace`) — `handReport` của scene đọc
 */
export function actArm(c: ActCharacter, sp: ActInput, side: number): ActArm | undefined {
  const T = trunk3(c, sp);
  if (!T) return undefined;
  const r = solveActing(T, sp);
  const x = r.input;
  const A = arm3(T, x.pose, x.world?.hands, side);
  const B = arm3(T, x.pose, x.world?.hands, -side);
  const tag = T.tag(side);
  const trace = r.trace[tag];
  const h: HandState = {
    at: A.wr,
    R: A.Rw,
    k: T.hand ? T.hand.k * T.s : 1,
    long: T.hand ? T.hand.long * T.s : 1,
    v: A.v,
    side,
    ...(!T.hand && { stick: mul(A.grip, T.s) }),
    ...(trace?.gripAt && { gripAt: trace.gripAt }),
  };
  return {
    inp: armInput(T, side),
    S: A.sh,
    E: A.elbow,
    W: A.wr,
    Rw: A.Rw,
    wrist: [A.v[0] ?? 0, A.v[1] ?? 0, A.dev],
    grip: handAt(h, "grip"),
    other: { S: B.sh, E: B.elbow, W: B.wr },
    report: r.report[tag],
    ...(trace && { trace }),
  };
}

const rigOf = (p: V3): V3 => [p[0] * 100, -p[1] * 100, -p[2] * 100];
const rigDir = (p: V3): V3 => [p[0], -p[1], -p[2]];

/**
 * Khớp của người 3D đúng như `act` đặt người que three: cùng khung xương (`bones3`, `roots3`), cùng
 * luật đọc góc (`actAngles`, `actTwist`, `actHand`) và cùng IK (`actReach`, `armFrame`), trả trong toạ độ thế giới
 * rig; `hand` là chỗ treo đồ cầm (`handGrip`, người que ở mút nét). Không có `world` thì không có gì. `check` đo giật
 * tay chân trên các khớp này. docs/01-rig.md#khớp-người-3d-vẽ-ra
 */
export function actJoints(
  c: Pick<CharacterData, "rig" | "pieces" | "palette" | "head">,
  sp: ActInput,
): Record<ActJoint, V3> | undefined {
  const p = pose3(c, sp);
  if (!p) return undefined;
  const out = {} as Record<ActJoint, V3>;
  for (const k of Object.keys(p.joints) as ActJoint[]) out[k] = rigOf(p.joints[k]);
  return out;
}

/**
 * Một tay của `actElbows`: góc cổ tay `[turn, bend, dev]` như vẽ, khuỷu ngược `elbowInward`, vết bộ giải; `body()` là lấn
 * thân (`evalPhi`)
 */
export interface ActElbow {
  wrist: [number, number, number];
  inward: number;
  trace?: ArmTrace;
  body: () => number;
}

/**
 * Cổ tay và khuỷu hai tay người 3D đúng như `actJoints` vẽ ở cùng mẫu `sp`, đọc lại lần giải ấy (không giải lại): `check`
 * đo khuỷu rung, lật, ngược trên đó. docs/03-scene.md#khuỷu-và-cổ-tay-trên-hình
 */
export function actElbows(
  c: Pick<CharacterData, "rig" | "pieces" | "palette" | "head">,
  sp: ActInput,
): Record<"R" | "L", ActElbow> | undefined {
  const p = pose3(c, sp);
  if (!p) return undefined;
  const { T, joints: J, frames } = p;
  const arm = (side: number): ActElbow => {
    const tag = T.tag(side);
    const [S, E, W] = [J[`shoulder${tag}`], J[`elbow${tag}`], J[`wrist${tag}`]];
    const l1 = T.B.upperArm * (T.P.stretch[side === -1 ? 2 : 0] ?? 1) * T.s;
    return {
      wrist: frames[tag].wrist,
      inward: elbowInward({ S, side, Rr: T.Rr, l1 }, W, E),
      ...(p.trace[tag] && { trace: p.trace[tag] }),
      body: () => {
        const inp = armInput(T, side);
        const o = T.tag(-side);
        const other = { S: J[`shoulder${o}`], E: J[`elbow${o}`], W: J[`wrist${o}`] };
        return evalPhi(inp, W, frames[tag].R, phiOf(inp, W, E), undefined, other).bodyRatio;
      },
    };
  };
  return { R: arm(-1), L: arm(1) };
}

/** Góc một tay như `actArmAngles` đọc: góc kênh tay `[vai, khuỷu, lệch cổ tay, dang, xoắn vai]`, xoay cẳng tay, gập cổ tay */
export interface ActArmAngles {
  arm: [number, number, number, number, number];
  turn: number;
  bend: number;
}

/**
 * Góc hai tay (`R` phải, `L` trái người) đúng như `actJoints` vẽ ở `sp` — đích (IK), ý định lòng tay, ý định món đã giải ra
 * khung: đặt lại thành góc ở kênh nâng (`authoredAt: "side"`) cùng `turn`, `bend` của bàn tay, không đích, thì người 3D
 * vẽ lại đúng chừng ấy. `ref`: `[vai, dang]` của mỗi tay để chọn nhánh Euler (`armAngles`)
 */
export function actArmAngles(
  c: Pick<CharacterData, "rig" | "pieces" | "palette" | "head">,
  sp: ActInput,
  ref: Partial<Record<"R" | "L", readonly [number, number]>> = {},
): Record<"R" | "L", ActArmAngles> | undefined {
  const p = pose3(c, sp);
  if (!p) return undefined;
  const one = (k: "R" | "L"): ActArmAngles => {
    const f = p.frames[k];
    const [turn, bend, dev] = f.wrist;
    return { arm: armAngles(p.T, k === "R" ? -1 : 1, f.upper, dev, ref[k]), turn, bend };
  };
  return { R: one("R"), L: one("L") };
}

/**
 * Bàn tay người 3D vẽ ra, toạ độ thế giới rig: `at` tâm lòng bàn tay, `palm` pháp tuyến lòng bàn tay (hướng lòng tay
 * quay về, phía các ngón gập vào), `finger` hướng dọc bàn tay từ cổ tay ra đầu ngón; hai vectơ đơn vị. `forward` là
 * hướng mặt người nằm ngang, `out` hướng ngang từ thân ra phía tay ấy. `skin`: các điểm ngoài cùng của bàn tay theo dáng
 * đang vẽ — giữa lòng tay, giữa mu tay, hai mép lòng bàn tay, đầu ngón cái, trỏ, giữa, út (trên trục đốt)
 */
export interface ActPalm {
  at: V3;
  palm: V3;
  finger: V3;
  forward: V3;
  out: V3;
  skin: V3[];
}

/**
 * Bàn tay hai bên (`R` phải, `L` trái người) đúng như `act` đặt: cùng khung `Rw = Re · wristTurn` của `actJoints`.
 * Khung bàn tay `handFrames`: lòng tay quay về `−side · x`, ngón mọc theo −y. Chỉ người mặc đồ (`palette.clad`) có bàn
 * tay; người que thì không có gì. docs/01-rig.md#hướng-lòng-bàn-tay
 */
export function actPalms(
  c: Pick<CharacterData, "rig" | "pieces" | "palette" | "head">,
  sp: ActInput,
): Record<"R" | "L", ActPalm> | undefined {
  const p = pose3(c, sp);
  if (!p?.wrists) return undefined;
  const forward = rigDir(mv(p.Rr, [0, 0, 1]));
  const out = {} as Record<"R" | "L", ActPalm>;
  for (const k of ["R", "L"] as const) {
    const side = k === "R" ? -1 : 1;
    const { at, R, k: size, long, v } = p.wrists[k];
    const world = (l: V3) => rigOf(add(at, mv(R, l)));
    const mid = (-HAND_BONES.palm.len * long) / 2;
    const [thick, half] = HAND_BONES.palm.half.map((h) => h * size);
    const f = handFrames(v, side, size, long);
    const tip = (n: HandPiece) => world(add(f[n].o, mv(f[n].R, [0, -f[n].len, 0])));
    out[k] = {
      at: world([0, mid, 0]),
      palm: rigDir(unit(mv(R, [-side, 0, 0]))),
      finger: rigDir(unit(mv(R, [0, -1, 0]))),
      forward,
      out: rigDir(mv(p.Rr, [side, 0, 0])),
      skin: [
        world([-side * thick, mid, 0]),
        world([side * thick, mid, 0]),
        world([0, mid, half]),
        world([0, mid, -half]),
        tip("thumb1"),
        tip("index1"),
        tip("middle1"),
        tip("pinky1"),
      ],
    };
  }
  return out;
}

/** Món một bàn tay đang mang (`world.hands[].hold`), thế giới rig: gốc khung món `at`, ba trục khung món (three, y lên) */
export interface ActHeld {
  item: string;
  grip: string;
  /** Gốc khung món, toạ độ thế giới rig */
  at: V3;
  /** Trục x, y, z của khung món trong thế giới three (y lên, z ra trước); món to theo `s` */
  R: M3;
  s: number;
}

/**
 * Món hai bàn tay đang mang theo `world.hands[].hold` (`R` phải, `L` trái người), đúng như `act` đặt tay và như `hold`
 * với chỗ cầm gắn món: tay phụ của món cầm hai tay không mang món. Chỉ người 3D có `world`. docs/03-scene.md#đồ-cầm-tay
 */
export function actHeld(c: ActCharacter, sp: ActInput): Partial<Record<"R" | "L", ActHeld>> {
  const p = pose3(c, sp);
  if (!p) return {};
  const T = p.T;
  const dims = T.hand ? handDims(T.hand.k, T.hand.long) : handDims(1 / T.s);
  const placed = placedHolds(T, sp.world?.hands);
  const roles = holdRoles(placed.hands, dims);
  const out: Partial<Record<"R" | "L", ActHeld>> = {};
  for (const side of [-1, 1]) {
    const r = roles[side];
    if (r?.role !== "lead") continue;
    const tag = T.tag(side);
    // món nằm ở mốc `rest` trong lúc bàn tay tới hay rời: món đứng ở mốc, không theo bàn tay
    const still = r.hold.grasp?.rest ? placed.sols[side]?.still : undefined;
    if (still) {
      const Q = still.R;
      const R3: M3 = [Q[0], Q[1], Q[2], -Q[3], -Q[4], -Q[5], -Q[6], -Q[7], -Q[8]];
      out[tag] = {
        item: r.hold.item,
        grip: r.hold.grip,
        at: [...still.P] as V3,
        R: R3,
        s: still.s,
      };
      continue;
    }
    const W = p.wrists?.[tag];
    const { at, R } = p.frames[tag];
    const k = W?.k ?? 1;
    const long = W?.long ?? 1;
    const lg = leadGrip(r.hold, side, k, long, T.s);
    const center = lg.center;
    let G = lg.G;
    if (!W) {
      const stick: V3 = [0, (-(BONES3.limb * T.w.sleeve) / 10) * T.s, 0];
      G = { ...G, p: add(sub(G.p, center), stick) };
    }
    out[tag] = {
      item: r.hold.item,
      grip: r.hold.grip,
      at: rigOf(add(at, mv(R, G.p))),
      R: mm(R, G.R),
      s: T.s,
    };
  }
  return out;
}

/** Người mẫu cho `reachEstimate`: người mặc đồ đầu `human` số đo mặc định */
let sample: ActCharacter | undefined;

type ReachJson = {
  at?: readonly number[];
  to?: BodyMark;
  side?: "same" | "other";
  offset?: readonly number[];
  point?: HandPoint;
};

/** `reachEstimate` theo nội dung đích (không theo object: JSON sửa tại chỗ vẫn đúng); đầy thì xoá cả bảng */
const estimateMemo = new Map<string, [number, number, number]>();
const ESTIMATE_MEMO_MAX = 4096;

/**
 * Cổ tay hệ thân `[tiến, y, ra ngoài]` (rig, `height = 1`) ước lượng cho một đích JSON trên người mẫu đứng thẳng, thân cúi
 * `torso`: `at` của mẫu đích theo mốc (`Reach.at`), góc suy từ đích (`reachAngles`). Người 3D giải đích trên chính người ấy, không đọc số này
 */
export function reachEstimate(r: ReachJson, torso = 0): [number, number, number] {
  if (r.at && (!r.point || r.point === "wrist")) return [r.at[0], r.at[1], r.at[2]];
  const key = `${torso}|${r.to ?? ""}|${r.side ?? ""}|${r.point ?? ""}|${r.at ?? ""}|${r.offset ?? ""}`;
  let w = estimateMemo.get(key);
  if (!w) {
    if (estimateMemo.size >= ESTIMATE_MEMO_MAX) estimateMemo.clear();
    estimateMemo.set(key, (w = estimateOnSample(r, torso)));
  }
  return [w[0], w[1], w[2]];
}

function estimateOnSample(r: ReachJson, torso: number): [number, number, number] {
  if (!sample) {
    const c = defaultCharacter();
    c.palette.clad = true;
    c.head.form = "human";
    sample = c;
  }
  const z3 = [0, 0, 0];
  const T = trunk3(sample, {
    pose: { al: z3, ar: z3, ll: z3, lr: z3, torso, head: z3, stretch: [1, 1, 1, 1, 1, 1, 1, 1] },
    world: { hip: z3, yaw: Math.PI / 2, s: 1 },
  })!;
  const side = -1;
  const k = T.hand ? T.hand.k : 1;
  const long = T.hand ? T.hand.long : 1;
  const p = r.to
    ? markAt(T, { to: r.to, side: r.side, offset: r.offset }, side, undefined)
    : T.frame.point(mul([side * r.at![2], -r.at![1], r.at![0]], 0.01));
  // bàn tay dựng đứng, lòng tay vào thân: điểm khác cổ tay lùi về cổ tay dọc trục ấy
  const pt = handPoint(r.point ?? (r.to ? "palm" : "wrist"), HAND_REST, side, k, long);
  const w = sub(p, pt);
  return [w[2] * 100, -w[1] * 100, side * w[0] * 100];
}

/**
 * Chỗ của mốc thân `to` (toạ độ thế giới rig) trên người `c` ở khung `sp`, cho tay bên `hand` (`R` / `L`): đúng điểm mà
 * đích theo mốc nhắm tới, gồm `offset`. Mốc trên tay kia đọc tay kia như đang vẽ. docs/01-rig.md#đích-theo-mốc
 */
export function bodyMarkAt(
  c: ActCharacter,
  sp: ActInput,
  ref: { to: BodyMark; side?: "same" | "other"; offset?: readonly number[] },
  hand: "R" | "L" = "R",
): V3 | undefined {
  const T = trunk3(c, sp);
  if (!T) return undefined;
  const side = hand === "R" ? -1 : 1;
  const r = solveActing(T, sp).input;
  const T2 = { ...T, P: r.pose, W: r.world! };
  const A = arm3(T2, r.pose, r.world?.hands, -side);
  const other: HandState = {
    at: A.wr,
    R: A.Rw,
    k: T.hand ? T.hand.k * T.s : 1,
    long: T.hand ? T.hand.long * T.s : 1,
    v: A.v,
    side: -side,
    ...(!T.hand && { stick: mul(A.grip, T.s) }),
  };
  return rigOf(markAt(T, ref, side, other));
}
