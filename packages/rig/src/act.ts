import * as THREE from 'three';
import { actAim, actAngles, actHand, actReach, actTwist, armFrame, legTwist, needsSolve, plainActing, shoulderLift, type ActFrame } from './core/act3';
import { blinkAt } from './core/face';
import type { Aim, ReachTerm } from './core/bodyMark';
import type { V3 } from './core/lens';
import type { BrowKind, EyeKind, MouthKind } from './core/types';
import { toThree, type Vec3 } from './khoi';
import { bendNeck, fitSkirt, hangJewelry, liftShoulders, type Figure, type Side } from './stickman';
import { poseHand } from './human';

// Diễn theo tư thế đã lấy mẫu của lõi (`sceneAt`, docs/01-rig.md#người-3d): package không đọc JSON hành
// động hay scene. Luật đọc góc (`actAngles`) và IK (`actReach`) ở lõi, `actJoints` của lõi tính lại đúng các khớp này
// cho `check` — đổi khung xương ở đây thì đổi cùng `core/act3.ts`.

/**
 * Đích cổ tay: hệ thân `[tiến, y xuống, ra ngoài]` đơn vị rig trong `pose.reach`, toạ độ thế giới rig trong `world.hands`;
 * `terms` (mốc thân, điểm bàn tay) và `aim` (lòng tay theo ý định, ở `world.hands`) `act` giải trên chính người ấy
 */
export interface ActReach { at: readonly number[]; elbow?: readonly number[]; w: number; terms?: readonly ReachTerm[]; aim?: Aim }
type Limb = 'al' | 'ar' | 'll' | 'lr';
/** `Pose` của lõi; góc độ, tay `[vai, khuỷu, cổ tay, dang, xoắn vai]`, chân `[hông, gối, dang]`, `head` là `[nghiêng, lắc, gật]` */
export interface ActPose {
  al: readonly number[];
  ar: readonly number[];
  ll: readonly number[];
  lr: readonly number[];
  torso: number;
  /** Nghiêng thân sang ngang, độ; dương như nghiêng đầu, về bên trái người */
  lean?: number;
  head: readonly number[];
  /** `[tay trái ×2, tay phải ×2, chân trái ×2, chân phải ×2]` */
  stretch: readonly number[];
  /** Nâng vai `[trái, phải]`, rig ở `height = 1`, dương lên */
  shoulders?: readonly number[];
  lift?: Partial<Record<Limb, boolean>>;
  reach?: Partial<Record<'al' | 'ar', ActReach>>;
  /** Bàn tay theo `HAND_DOF` của lõi: xoay cẳng tay, gập cổ tay, góc ngón */
  hand?: Partial<Record<'al' | 'ar', readonly number[]>>;
  /** Lòng tay theo ý định: `act` giải ra xoay và gập cổ tay */
  aim?: Partial<Record<'al' | 'ar', Aim>>;
  /** Giải tay trái trước: kênh tay đến từ clip soi gương */
  mirror?: boolean;
}
/** `World` của lõi: tâm hông thế giới rig, `yaw` radian (0 mặt về +x, π/2 về −z) */
export interface ActWorld {
  hip: readonly number[];
  yaw: number;
  s: number;
  seated?: boolean;
  /** Nằm: góc ngả cả người, radian */
  lie?: number;
  /** y của sàn (thế giới rig) */
  floor?: number;
  hands?: { right?: ActReach; left?: ActReach };
}
/** `ScenePose` của lõi — `sceneAt(rt, id, t, height, body3(c))` truyền thẳng vào được */
export interface Acting {
  pose: ActPose;
  world?: ActWorld;
  mouth: MouthKind;
  brow: BrowKind;
  eyes: EyeKind;
  /** Má ửng thêm `0..1`, cộng vào `face.blush` của nhân vật */
  blush?: number;
  /** Hướng nhìn `[ngang, dọc]` `-1..1`: ngang dương về bên trái người, dọc dương xuống */
  look?: readonly [number, number];
  /** Khẩu hình đang chuyển (`FaceState.mouthTween`): mồm anime đi từ `from` sang `to` */
  mouthTween?: { from: MouthKind; to: MouthKind; f: number };
}

const D = Math.PI / 180;

const num = (v: number | undefined) => (Number.isFinite(v) ? (v as number) : 0);

/** Đoạn chi dài `len · st`: dời khớp con và kéo nét */
function segment(j: THREE.Group, child: THREE.Group | undefined, len: number, st: number) {
  for (const m of j.children) if (m.userData.limb) m.userData.len = len * st;
  if (child) child.position.y = -len * st;
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

/** Tay `side` với tới đích hệ thân `rb` rồi đích thế giới `rw` (`actReach` của lõi) */
function reachArm(p: Figure, side: Side, rb: ActReach | undefined, rw: ActReach | undefined) {
  if (!(rb && rb.w > 0) && !(rw && rw.w > 0)) return;
  const { shoulder, elbow, wrist } = p.arms[side];
  const S = shoulder.getWorldPosition(new THREE.Vector3());
  const hq = p.root.getWorldQuaternion(new THREE.Quaternion());
  const frame: ActFrame = {
    point: (v) => v3(p.root.localToWorld(new THREE.Vector3(...v))),
    dir: (v) => v3(new THREE.Vector3(...v).applyQuaternion(hq)),
  };
  const k = p.root.scale.x;
  const chain = [S, elbow.getWorldPosition(new THREE.Vector3()), wrist.getWorldPosition(new THREE.Vector3())].map(v3) as [V3, V3, V3];
  const hinge = v3(new THREE.Vector3(1, 0, 0).applyQuaternion(shoulder.getWorldQuaternion(new THREE.Quaternion())));
  const ik = actReach(frame, side, chain, elbow.position.length() * k, wrist.position.length() * k, rb, rw, p.bones.height, hinge);
  if (!ik) return;
  // vai quay theo khung bản lề của IK, khuỷu chỉ gập: cẳng tay và bàn tay không lật giữa hai khung
  const { R, b } = armFrame(v3(S), ik[0], ik[1], ik[2]);
  _m.set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1);
  shoulder.quaternion.copy(shoulder.parent!.getWorldQuaternion(_q).invert().multiply(new THREE.Quaternion().setFromRotationMatrix(_m)));
  elbow.rotation.set(-b, 0, 0);
  shoulder.updateMatrixWorld(true);
}

/**
 * Đặt người theo một khung của `sceneAt`: chỗ đứng và hướng (`world`), góc tay chân thân đầu, đích cổ tay, nét
 * mặt và hướng nhìn. `t` (giây) bật chớp mắt vu vơ (`blinkAt`) ở kiểu mắt đang mở. Kênh `ar`, `lr` là tay, chân phải.
 */
export function act(p: Figure, sp0: Acting, t?: number) {
  p.posing = true;
  try {
    placePose(p, sp0, t);
  } finally {
    p.posing = false;
  }
}

function placePose(p: Figure, sp0: Acting, t?: number) {
  // đích theo mốc thân, lòng tay theo ý định: quy về số trên chính người này, như `actJoints` của lõi
  // độ lệch còn lại từng tay giữ ở `p.aim` cho `heldHands` (ý định của món, tay phụ) — như `resolveActing`
  let sp = sp0;
  p.aim = undefined;
  if (needsSolve(sp0)) {
    const r = sp0.world ? actAim(p.body, sp0) : undefined;
    sp = r ? { ...sp0, pose: r.input.pose as Acting['pose'], world: r.input.world as Acting['world'] } : plainActing(sp0);
    if (r) p.aim = r.report;
  }
  const { pose: P, world: W } = sp;
  const seated = !!W?.seated;
  if (W) {
    p.root.position.copy(toThree(W.hip as Vec3));
    p.root.rotation.set(-(W.lie ?? 0), Math.PI / 2 - W.yaw, 0, 'YXZ');
    p.root.scale.setScalar(W.s);
    // hông của rig là tâm nét: người đứng nhấc lên nửa bề dày chi cho bàn chân nằm trên sàn
    p.hips.position.set(0, seated || W.lie ? 0 : p.bones.limb, 0);
  }
  p.floor = W?.floor === undefined ? undefined : (W.floor - W.hip[1]) / W.s + p.hips.position.y * 100;
  const st = P.stretch, B = p.bones;

  for (const side of [-1, 1] as const) {
    const isRight = side === -1;
    const { hip, knee, ankle } = p.legs[side];
    const [a, b, sp] = actAngles(P, isRight ? 'lr' : 'll', seated);
    hip.rotation.set(-a * D, side * legTwist(P, isRight ? 'lr' : 'll') * D, side * sp * D, 'ZXY');
    knee.rotation.set(-b * D, 0, 0);
    segment(hip, knee, B.thigh, st[isRight ? 6 : 4] ?? 1);
    segment(knee, ankle, B.shin, st[isRight ? 7 : 5] ?? 1);
  }

  p.spine.rotation.set(num(P.torso) * D, 0, -num(P.lean) * D);
  const [tilt, turn, nod] = P.head;
  // lắc dương là quay mặt về bên trái người, nghiêng dương đưa đỉnh đầu về phía ấy
  p.neck.rotation.set(num(nod) * D, num(turn) * D, -num(tilt) * D, 'YXZ');
  bendNeck(p);

  for (const side of [-1, 1] as const) {
    const ch = side === -1 ? 'ar' : 'al';
    const { shoulder, elbow, wrist } = p.arms[side];
    const [a, b, sp] = actAngles(P, ch, false);
    const [twist, dev] = actTwist(P, ch);
    const hand = actHand(P, ch);
    shoulder.rotation.set(-a * D, side * twist * D, side * (p.splay + sp * D), 'ZXY');
    elbow.rotation.set(-b * D, 0, 0);
    // khung bàn tay `wristTurn` của lõi: xoay quanh cẳng tay, gập, lệch
    wrist.rotation.set(-dev * D, -side * hand[0] * D, -side * hand[1] * D, 'YZX');
    if (p.hands) poseHand(p.hands[side], hand);
    segment(shoulder, elbow, B.upperArm, st[side === -1 ? 2 : 0] ?? 1);
    segment(elbow, wrist, B.foreArm, st[side === -1 ? 3 : 1] ?? 1);
  }
  p.root.updateMatrixWorld(true);
  fitSkirt(p);
  hangJewelry(p);
  liftShoulders(p, { [-1]: shoulderLift(P, -1, p.bones.height), [1]: shoulderLift(P, 1, p.bones.height) } as Record<Side, number>);
  for (const s of [-1, 1] as const) p.arms[s].shoulder.updateMatrixWorld(true);
  reachArm(p, -1, P.reach?.ar, W?.hands?.right);
  reachArm(p, 1, P.reach?.al, W?.hands?.left);

  p.face.set({ mouth: sp.mouth, brow: sp.brow, eyes: sp.eyes, blush: sp.blush, look: sp.look, mouthTween: sp.mouthTween }, t === undefined ? 0 : blinkAt(t, p.seed));
}
