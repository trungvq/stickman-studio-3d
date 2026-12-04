// Soạn hành động ở Thư viện: sửa `keys[]` trên JSON thô của hành động (giữ trường lạ), góc tay chân theo kênh nâng
// (`authoredAt: "side"`), bàn tay `turn` / `bend`, thân, đầu. Đích (`reach`) và ý định lòng tay (`palm` / `fingers`) nướng
// thành góc bằng `actArmAngles` của rig. README.md#soạn-hành-động
import {
  AIM_BEND,
  AIM_DEV,
  groupHold,
  TURN_MAX,
  type ActArmAngles,
  type SceneHold,
} from "@stickman3d/rig/core";

export type Json = Record<string, unknown>;
export type ArmCh = "armRight" | "armLeft";
export type LegCh = "legRight" | "legLeft";
export const ARM_CHS: readonly ArmCh[] = ["armRight", "armLeft"];
export const LEG_CHS: readonly LegCh[] = ["legRight", "legLeft"];

/** Một thanh kéo: chỗ trong tuple, tầm thanh, tầm thoải mái (ngoài là vàng) */
export interface Slot {
  i: number;
  label: string;
  min: number;
  max: number;
  ok?: readonly [number, number];
}

/** Thanh của kênh tay theo thứ tự trên panel; `i` là chỗ trong `[vai, khuỷu, lệch cổ tay, dang, xoắn vai]` */
export const ARM_SLOTS: readonly Slot[] = [
  { i: 0, label: "Vai nâng", min: -120, max: 240, ok: [-60, 180] },
  { i: 3, label: "Vai dang", min: -40, max: 180, ok: [-20, 120] },
  { i: 4, label: "Vai xoắn", min: -120, max: 120, ok: [-90, 90] },
  { i: 1, label: "Khuỷu gập", min: -10, max: 165, ok: [0, 150] },
  { i: 2, label: "Cổ tay lệch", min: -60, max: 60, ok: AIM_DEV },
];
/** `turn`, `bend` của bàn tay: tầm schema `±90`, thoải mái theo tầm rig tự giải */
export const HAND_SLOTS: readonly (Slot & { k: "turn" | "bend" })[] = [
  { i: 0, k: "turn", label: "Cẳng tay xoay", min: -90, max: 90, ok: [-TURN_MAX, TURN_MAX] },
  { i: 1, k: "bend", label: "Cổ tay gập", min: -90, max: 90, ok: AIM_BEND },
];
export const LEG_SLOTS: readonly Slot[] = [
  { i: 0, label: "Hông", min: -60, max: 150 },
  { i: 1, label: "Gối", min: -160, max: 10 },
  { i: 2, label: "Dang", min: -30, max: 90 },
];
export const TORSO_SLOTS: readonly Slot[] = [
  { i: 0, label: "Cúi", min: -40, max: 100 },
  { i: 1, label: "Nghiêng", min: -40, max: 40 },
];
export const HEAD_SLOTS: readonly Slot[] = [
  { i: 2, label: "Gật", min: -45, max: 45 },
  { i: 1, label: "Lắc", min: -80, max: 80 },
  { i: 0, label: "Nghiêng", min: -40, max: 40 },
];

const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
/** Số ghi ra: một chữ số thập phân, bỏ `-0` */
export const r1 = (v: number) => Math.round(v * 10) / 10 || 0;

export const keysOf = (raw: Json): Json[] => (Array.isArray(raw.keys) ? (raw.keys as Json[]) : []);
/** Giây của mốc `i` trong lượt đầu của cảnh thử (clip bắt đầu ở `0`) */
export const keySec = (raw: Json, i: number) =>
  Number(keysOf(raw)[i]?.t ?? 0) * Number(raw.duration ?? 1);

/** Mốc có giây gần `sec` nhất trong lượt chứa `sec` (`wrap` lặp), cách dưới `tol` giây */
export function keyNear(raw: Json, sec: number, tol: number): number | undefined {
  const d = Number(raw.duration ?? 1);
  const s = raw.end === "hold" ? sec : ((sec % d) + d) % d;
  let best: number | undefined;
  keysOf(raw).forEach((k, i) => {
    const e = Math.abs(Number(k.t) * d - s);
    if (e < tol && (best === undefined || e < Math.abs(keySec(raw, best) - s))) best = i;
  });
  return best;
}

/** Bản sửa của `raw`: `fn` đổi mốc `i` (đã chép) */
function withKey(raw: Json, i: number, fn: (k: Json, out: Json) => void): Json {
  const out = structuredClone(raw);
  const k = keysOf(out)[i];
  if (!k) throw new Error(`không có mốc ${i}`);
  fn(k, out);
  return out;
}

/** `pose` của mốc là object (mốc gọi tên pose thì cần `expand` trải ra trước) */
const poseOf = (k: Json): Json => {
  if (!isObj(k.pose)) k.pose = {};
  return k.pose as Json;
};

/** Thêm kênh vào `mask` khi hành động khai `mask`: kênh ngoài mặt nạ thì rig không đọc */
function ensureMask(raw: Json, chs: readonly string[]) {
  if (!Array.isArray(raw.mask)) return;
  for (const c of chs) if (!raw.mask.includes(c)) (raw.mask as string[]).push(c);
}

export const armAt = (k: Json, ch: ArmCh | LegCh): number[] | undefined => {
  const v = isObj(k.pose) ? k.pose[ch] : undefined;
  return Array.isArray(v) ? (v as number[]) : undefined;
};

export function setLimb(raw: Json, i: number, ch: ArmCh | LegCh, at: number, v: number): Json {
  return withKey(raw, i, (k, out) => {
    const p = poseOf(k);
    const len = ch.startsWith("arm") ? 5 : 3;
    const cur = Array.isArray(p[ch]) ? [...(p[ch] as number[])] : [];
    while (cur.length < Math.max(len, at + 1)) cur.push(0);
    cur[at] = r1(v);
    // bỏ đuôi `0` vượt độ dài tối thiểu của schema (tay ba số, chân hai số)
    const min = ch.startsWith("arm") ? 3 : 2;
    while (cur.length > min && cur[cur.length - 1] === 0) cur.pop();
    p[ch] = cur;
    ensureMask(out, [ch]);
  });
}

export interface HandVals {
  pose?: string;
  w?: number;
  turn?: number;
  bend?: number;
  palm?: unknown;
  fingers?: unknown;
}

export const handAt = (k: Json, ch: ArmCh): HandVals | undefined => {
  const h = isObj(k.hand) ? k.hand[ch] : undefined;
  return typeof h === "string" ? { pose: h } : isObj(h) ? (h as HandVals) : undefined;
};

/** Bàn tay của mốc `i` sửa theo `patch`; `undefined` trong `patch` là bỏ trường ấy */
export function setHand(raw: Json, i: number, ch: ArmCh, patch: Partial<HandVals>): Json {
  const out = withKey(raw, i, (k) => {
    const h = { ...handAt(k, ch) } as Json;
    for (const [f, v] of Object.entries(patch))
      if (v === undefined) delete h[f];
      else h[f] = typeof v === "number" ? r1(v) : v;
    if (!isObj(k.hand)) k.hand = {};
    (k.hand as Json)[ch] = h;
  });
  ensureMask(out, ["hand"]);
  return out;
}

/** `[cúi, nghiêng]` của mốc; mốc không ghi thân thì `undefined` */
export function torsoAt(k: Json): [number, number] | undefined {
  const v = isObj(k.pose) ? k.pose.torso : undefined;
  if (typeof v === "number") return [v, 0];
  return Array.isArray(v) ? [Number(v[0] ?? 0), Number(v[1] ?? 0)] : undefined;
}

export function setTorso(raw: Json, i: number, at: 0 | 1, v: number): Json {
  return withKey(raw, i, (k, out) => {
    const p = poseOf(k);
    const cur = torsoAt(k) ?? [0, 0];
    cur[at] = r1(v);
    p.torso = cur[1] === 0 ? cur[0] : cur;
    ensureMask(out, ["torso"]);
  });
}

/** `[nghiêng, lắc, gật]` của mốc, `null` là không ghi thành phần ấy */
export const headAt = (k: Json): (number | null)[] | undefined => {
  const v = isObj(k.pose) ? k.pose.head : undefined;
  return Array.isArray(v) ? (v as (number | null)[]) : undefined;
};

export function setHead(raw: Json, i: number, at: number, v: number | null): Json {
  return withKey(raw, i, (k, out) => {
    const p = poseOf(k);
    const cur = [...(headAt(k) ?? [null, null, null])];
    cur[at] = v === null ? null : r1(v);
    if (cur.every((x) => x === null)) delete p.head;
    else p.head = cur;
    ensureMask(out, ["head"]);
  });
}

export const reachAt = (k: Json, ch: ArmCh): Json | undefined => {
  const r = isObj(k.reach) ? k.reach[ch] : undefined;
  return isObj(r) ? r : undefined;
};

/** Mô tả ngắn một đích của mốc (`to: mouth` …) */
export function reachText(r: Json): string {
  const p = r.point ? ` · điểm ${String(r.point)}` : "";
  return r.to ? `tới mốc ${String(r.to)}${p}` : `tới toạ độ hệ thân${p}`;
}

/**
 * Mốc `i` ghi tay `ch` bằng góc `a` đang vẽ: góc kênh nâng, `turn` / `bend` của bàn tay; bỏ đích `reach` và ý định
 * `palm` / `fingers` của tay ấy (rig giải chúng ra chính góc này). Dáng ngón (`pose`, `w`) giữ
 */
export function bakeArm(raw: Json, i: number, ch: ArmCh, a: ActArmAngles): Json {
  const out = withKey(raw, i, (k) => {
    poseOf(k)[ch] = a.arm.map(r1);
    if (isObj(k.reach)) {
      delete k.reach[ch];
      if (!Object.keys(k.reach).length) delete k.reach;
    }
    const h = { ...handAt(k, ch) } as Json;
    delete h.palm;
    delete h.fingers;
    h.turn = r1(Math.max(-90, Math.min(90, a.turn)));
    h.bend = r1(Math.max(-90, Math.min(90, a.bend)));
    if (!isObj(k.hand)) k.hand = {};
    (k.hand as Json)[ch] = h;
  });
  ensureMask(out, [ch, "hand"]);
  return out;
}

/** Tay `ch` của mốc cần nướng mới sửa góc được: theo đích, hay lòng tay theo ý định (`turn` bị bỏ qua) */
export const needsBake = (k: Json, ch: ArmCh) => {
  const h = handAt(k, ch);
  return !!reachAt(k, ch) || h?.palm !== undefined || h?.fingers !== undefined;
};

/** Kênh tay mốc `i` có ghi (góc hay đích) */
export const armWritten = (k: Json, ch: ArmCh) => !!armAt(k, ch) || !!reachAt(k, ch);

export const EASES = ["linear", "smooth", "auto", "spring", "bezier"] as const;

export function setEase(raw: Json, i: number, ease: string): Json {
  return withKey(raw, i, (k) => {
    k.ease = ease;
    if (ease !== "bezier") delete k.bezier;
  });
}

/** Đổi `t` (tỉ lệ chu kỳ) của mốc `i`; phải nằm giữa hai mốc kề, không thì lỗi */
export function setKeyT(raw: Json, i: number, t: number): Json {
  const ks = keysOf(raw);
  const v = Math.round(t * 1000) / 1000;
  const lo = i > 0 ? Number(ks[i - 1].t) : -Infinity;
  const hi = i < ks.length - 1 ? Number(ks[i + 1].t) : Infinity;
  if (!(v >= 0 && v <= 1)) throw new Error("`t` của mốc trong 0…1");
  if (!(v > lo && v < hi)) throw new Error("mốc không vượt qua mốc kề — `t` phải tăng dần");
  return withKey(raw, i, (k) => (k.t = v));
}

export function removeKey(raw: Json, i: number): Json {
  if (keysOf(raw).length <= 1) throw new Error("hành động phải còn ít nhất một mốc");
  const out = structuredClone(raw);
  keysOf(out).splice(i, 1);
  return out;
}

/**
 * Thêm mốc ở `t` (tỉ lệ chu kỳ): chép mốc liền trước (không có thì mốc đầu), rồi `fill` ghi dáng đang vẽ lên nó. Trả bản mới
 * và chỉ số mốc mới
 */
export function insertKey(raw: Json, t: number, fill: (k: Json) => void): { raw: Json; i: number } {
  const v = Math.round(t * 1000) / 1000;
  const out = structuredClone(raw);
  const ks = keysOf(out);
  if (ks.some((k) => Math.abs(Number(k.t) - v) < 1e-6)) throw new Error(`đã có mốc ở t = ${v}`);
  let i = ks.findIndex((k) => Number(k.t) > v);
  if (i < 0) i = ks.length;
  const k = structuredClone(ks[Math.max(0, i - 1)] ?? { pose: {} }) as Json;
  k.t = v;
  delete k.face;
  delete k.equip;
  fill(k);
  ks.splice(i, 0, k);
  return { raw: out, i };
}

/** Mốc gọi tên pose (`pose: "idle"`) trải thành góc `delta` để sửa từng kênh */
export const expandPose = (raw: Json, i: number, delta: Json): Json =>
  withKey(raw, i, (k) => {
    if (typeof k.pose === "string") k.pose = structuredClone(delta);
  });

const HOLD_SIDE: Record<ArmCh, "right" | "left"> = { armRight: "right", armLeft: "left" };

/** Món mẫu tay `ch` cầm ở cảnh thử (`preview.hold`): mô tả và có tắt ý định của món (`keep`) không */
export function previewHoldOf(raw: Json, ch: ArmCh): { label: string; keep: boolean } | undefined {
  const h =
    isObj(raw.preview) && isObj(raw.preview.hold) ? raw.preview.hold[HOLD_SIDE[ch]] : undefined;
  if (h === undefined) return undefined;
  try {
    const g = groupHold(h as SceneHold);
    return {
      label: `${g.item}@${g.group}${g.variant ? `/${g.variant}` : ""}`,
      keep: g.keep === true,
    };
  } catch {
    return undefined;
  }
}

/**
 * Bật / tắt `keep` của món mẫu tay `ch` (`preview.hold`): bật thì rig không xoay cổ tay theo ý định của món, cổ tay theo
 * `turn` / `bend` của mốc. Chuỗi `món@nhóm` thành object
 */
export function setPreviewKeep(raw: Json, ch: ArmCh, on: boolean): Json {
  const out = structuredClone(raw);
  const hold = isObj(out.preview) && isObj(out.preview.hold) ? out.preview.hold : undefined;
  const h = hold?.[HOLD_SIDE[ch]];
  if (!hold || h === undefined) throw new Error("tay này không cầm món mẫu (`preview.hold`)");
  const g = { ...groupHold(h as SceneHold) } as Json;
  if (on) g.keep = true;
  else delete g.keep;
  hold[HOLD_SIDE[ch]] = g;
  return out;
}

/** Tên hành động mới hợp lệ cho `actions/<tên>.json` */
export const ACTION_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Thư mục con dưới `actions/` (`t09`, `t09/lip`) — cùng luật `FOLDER` của server */
const ACTION_DIR = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/;

/**
 * Ô tên của Lưu thành hành động mới: `tên` ghi ở gốc `actions/`, `thư-mục/tên` ghi vào thư mục con ấy; sai luật thì
 * `null`. Tên vẫn là phần sau gạch chéo cuối, duy nhất trên cả cây
 */
export function splitActionPath(s: string): { name: string; dir?: string } | null {
  const i = s.lastIndexOf("/");
  const name = s.slice(i + 1);
  const dir = i < 0 ? undefined : s.slice(0, i);
  if (!ACTION_NAME.test(name) || (dir !== undefined && !ACTION_DIR.test(dir))) return null;
  return dir === undefined ? { name } : { name, dir };
}

/** Có thanh nào lệch khỏi tầm thoải mái: `0` trong, `1` ngoài */
export const outside = (s: Slot, v: number) => (s.ok && (v < s.ok[0] || v > s.ok[1]) ? 1 : 0);
