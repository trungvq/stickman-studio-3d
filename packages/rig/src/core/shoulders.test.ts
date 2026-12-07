import { describe, expect, it } from "vitest";
import { actionDelta, composePose, deltaPose, parseAction, poseDelta } from "./action";
import { blendPose } from "./blend";
import { POSES } from "./poses";
import type { Pose } from "./types";

const rest: Pose = POSES.idle;
const action = (json: unknown) => {
  const r = parseAction(json);
  if (!r.success) throw r.error;
  return r.data;
};

describe("kênh `shoulders`", () => {
  it("nội suy giữa hai mốc, đi qua `deltaPose` / `poseDelta`", () => {
    const a = action({
      name: "nhun",
      duration: 1,
      keys: [
        { t: 0, pose: { shoulders: [0, 0] } },
        { t: 1, pose: { shoulders: [8, 4] } },
      ],
    });
    const d = actionDelta(a, 0.5);
    expect(d.shoulders).toEqual([4, 2]);
    expect(Object.keys(d)).toEqual(["shoulders"]);
    const p = deltaPose(d);
    expect(p.shoulders).toEqual([4, 2]);
    expect(poseDelta({ ...rest, ...p }).shoulders).toEqual([4, 2]);
  });

  it("lớp trên không ghi thì giữ của lớp dưới; hoà từ nền không có vai là từ `0`", () => {
    const up = composePose(rest, { shoulders: [6, 6] }, { torso: 3 });
    expect(up.shoulders).toEqual([6, 6]);
    expect(blendPose(rest, {}, { shoulders: [6, 2] }, 0.5).shoulders).toEqual([3, 1]);
  });

  it("ngoài tầm `-10..20` là lỗi schema", () => {
    expect(
      parseAction({ name: "x", duration: 1, keys: [{ t: 0, pose: { shoulders: [30, 0] } }] })
        .success,
    ).toBe(false);
  });
});
