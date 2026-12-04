import { parseAction } from "@stickman3d/rig/core";
import { describe, expect, it } from "vitest";
import {
  bakeArm,
  expandPose,
  handAt,
  headAt,
  insertKey,
  keyNear,
  keySec,
  keysOf,
  needsBake,
  previewHoldOf,
  removeKey,
  setEase,
  setHand,
  setHead,
  setKeyT,
  setLimb,
  setPreviewKeep,
  setTorso,
  splitActionPath,
  torsoAt,
  type Json,
} from "./actionEdit";

/** Hành động thử: tay phải theo đích tới miệng, lòng tay trái theo ý định, trường lạ ở gốc và trong mốc */
const action = (): Json => ({
  name: "thu-3d",
  schemaVersion: 22,
  authoredAt: "side",
  duration: 2,
  end: "wrap",
  mask: ["armRight", "torso"],
  ghi: "giữ",
  keys: [
    {
      t: 0,
      pose: { armRight: [10, 20, 0], torso: 5 },
      reach: { armRight: { to: "mouth", offset: [3, 0, 0] } },
      hand: { armRight: { pose: "chopsticks", w: 1, palm: "down" }, armLeft: "fist" },
      ease: "smooth",
      la: 1,
    },
    { t: 0.5, pose: { armRight: [30, 40, 0, 10], torso: [8, 2], head: [null, null, 6] } },
  ],
});

const ok = (raw: Json) => {
  const r = parseAction(raw);
  expect(r.success, r.success ? "" : r.error.message).toBe(true);
};

describe("soạn hành động trên JSON thô", () => {
  it("góc tay, thân, đầu: ghi đúng chỗ, giữ trường lạ, thêm kênh vào `mask`, bản gốc không đổi", () => {
    const raw = action();
    const before = JSON.stringify(raw);
    let out = setLimb(raw, 1, "armRight", 4, -12.345);
    expect(keysOf(out)[1].pose).toMatchObject({ armRight: [30, 40, 0, 10, -12.3] });
    out = setLimb(out, 1, "armLeft", 1, 90);
    expect((keysOf(out)[1].pose as Json).armLeft).toEqual([0, 90, 0]);
    expect(out.mask).toEqual(["armRight", "torso", "armLeft"]);
    out = setTorso(out, 0, 1, 3);
    expect(torsoAt(keysOf(out)[0])).toEqual([5, 3]);
    out = setTorso(out, 1, 1, 0);
    expect((keysOf(out)[1].pose as Json).torso).toBe(8);
    out = setHead(out, 1, 0, 4);
    expect(headAt(keysOf(out)[1])).toEqual([4, null, 6]);
    out = setHead(setHead(out, 1, 0, null), 1, 2, null);
    expect((keysOf(out)[1].pose as Json).head).toBeUndefined();
    expect(out.mask).toContain("head");
    expect(out.ghi).toBe("giữ");
    expect(keysOf(out)[0].la).toBe(1);
    expect(JSON.stringify(raw)).toBe(before);
    ok(out);
  });

  it("bàn tay: dáng tên thành object, `undefined` bỏ trường, thêm `hand` vào `mask`", () => {
    let out = setHand(action(), 0, "armLeft", { turn: 33.33 });
    expect(handAt(keysOf(out)[0], "armLeft")).toEqual({ pose: "fist", turn: 33.3 });
    out = setHand(out, 0, "armRight", { palm: undefined, bend: -20 });
    expect(handAt(keysOf(out)[0], "armRight")).toEqual({ pose: "chopsticks", w: 1, bend: -20 });
    expect(out.mask).toContain("hand");
    ok(out);
  });

  it("nướng tay: góc kênh nâng, `turn` / `bend`, bỏ đích và ý định lòng tay, giữ dáng ngón", () => {
    const raw = action();
    expect(needsBake(keysOf(raw)[0], "armRight")).toBe(true);
    const out = bakeArm(raw, 0, "armRight", {
      arm: [50.44, 120.06, 1.21, 60, -30.04],
      turn: 120,
      bend: -10.04,
    });
    const k = keysOf(out)[0];
    expect((k.pose as Json).armRight).toEqual([50.4, 120.1, 1.2, 60, -30]);
    expect(k.reach).toBeUndefined();
    expect(handAt(k, "armRight")).toEqual({ pose: "chopsticks", w: 1, turn: 90, bend: -10 });
    expect(needsBake(k, "armRight")).toBe(false);
    expect(out.mask).toEqual(["armRight", "torso", "hand"]);
    ok(out);
  });

  it("mốc: thêm chép mốc trước (bỏ nét mặt, đồ), xoá, dời giữa hai mốc kề, ease", () => {
    const raw = action();
    const { raw: a, i } = insertKey(raw, 0.25, (k) => (k.mark = true));
    expect(i).toBe(1);
    expect(keysOf(a).map((k) => k.t)).toEqual([0, 0.25, 0.5]);
    expect(keysOf(a)[1]).toMatchObject({ ease: "smooth", mark: true });
    expect(() => insertKey(a, 0.25, () => {})).toThrow(/đã có mốc/);
    expect(insertKey(a, 0.9, () => {}).i).toBe(3);
    expect(() => setKeyT(a, 1, 0.6)).toThrow(/mốc kề/);
    expect(keysOf(setKeyT(a, 1, 0.4))[1].t).toBe(0.4);
    const e = setEase(
      { ...a, keys: [{ ...keysOf(a)[0], ease: "bezier", bezier: [0, 0, 1, 1] }] },
      0,
      "auto",
    );
    expect(keysOf(e)[0]).toMatchObject({ ease: "auto" });
    expect(keysOf(e)[0].bezier).toBeUndefined();
    expect(keysOf(removeKey(a, 1)).map((k) => k.t)).toEqual([0, 0.5]);
    expect(() => removeKey({ ...raw, keys: [keysOf(raw)[0]] }, 0)).toThrow(/ít nhất một mốc/);
    ok(a);
  });

  it("giây của mốc và mốc gần giây đang xem: lặp theo `duration` khi `wrap`", () => {
    const raw = action();
    expect(keySec(raw, 1)).toBe(1);
    expect(keyNear(raw, 3.01, 0.05)).toBe(1);
    expect(keyNear(raw, 0.7, 0.05)).toBeUndefined();
    expect(keyNear({ ...raw, end: "hold" }, 3, 0.05)).toBeUndefined();
  });

  it("món mẫu (`preview.hold`): bật `keep` thành object, tắt bỏ `keep`; tay không cầm thì lỗi", () => {
    const raw = { ...action(), preview: { hold: { left: "bat-com@bowl/pinch" } } };
    expect(previewHoldOf(raw, "armLeft")).toEqual({ label: "bat-com@bowl/pinch", keep: false });
    expect(previewHoldOf(raw, "armRight")).toBeUndefined();
    const on = setPreviewKeep(raw, "armLeft", true);
    expect((on.preview as Json).hold).toEqual({
      left: { item: "bat-com", group: "bowl", variant: "pinch", keep: true },
    });
    expect(previewHoldOf(on, "armLeft")?.keep).toBe(true);
    expect(previewHoldOf(setPreviewKeep(on, "armLeft", false), "armLeft")?.keep).toBe(false);
    expect(() => setPreviewKeep(raw, "armRight", true)).toThrow(/không cầm/);
    ok(on);
  });

  it("mốc gọi tên pose trải thành góc trước khi sửa", () => {
    const raw = { ...action(), keys: [{ t: 0, pose: "idle" }] };
    const out = expandPose(raw, 0, { armRight: [1, 2, 3] });
    expect(keysOf(out)[0].pose).toEqual({ armRight: [1, 2, 3] });
  });
});

describe("splitActionPath", () => {
  it("tên trần ghi ở gốc, `thư-mục/tên` ghi vào thư mục con; sai luật thì null", () => {
    expect(splitActionPath("moi-3d")).toEqual({ name: "moi-3d" });
    expect(splitActionPath("t09/moi-3d")).toEqual({ name: "moi-3d", dir: "t09" });
    expect(splitActionPath("t09/lip/moi-3d")).toEqual({ name: "moi-3d", dir: "t09/lip" });
    for (const bad of ["../moi-3d", "/moi-3d", "t09/", "T09/moi-3d", "t09//moi-3d", "Moi-3d"])
      expect(splitActionPath(bad)).toBeNull();
  });
});
