import { describe, expect, it } from "vitest";

import talkLipsJson from "../../../../common/actions/talk-lips.json";
import {
  ActionSchema,
  parseAction,
  parseScene,
  resolveScene,
  sceneAt,
  type ActionData,
} from "./index";

function action(json: unknown): ActionData {
  const r = parseAction(json);
  if (!r.success) throw new Error(r.error.message);
  return r.data;
}

const LIP = action({
  name: "lip",
  duration: 1,
  end: "hold",
  lips: true,
  mask: ["face"],
  keys: [
    { t: 0, pose: {}, face: { mouth: "talkA" } },
    { t: 0.5, pose: {}, face: { mouth: "talkB" } },
  ],
});
const MOOD = action({
  name: "mood",
  duration: 1,
  end: "hold",
  mask: ["face"],
  keys: [{ t: 0, pose: {}, face: { mouth: "frown", brow: "furrowed", eyes: "squint" } }],
});

describe("khẩu hình `lips` đè mồm mọi track", () => {
  const ACTIONS = { lip: LIP, mood: MOOD, plain: { ...LIP, lips: undefined } };
  const at = (tracks: unknown[], t: number) => {
    const r = parseScene({
      lens: { eye: [0, -250, -1400], yaw: 0, pitch: 0, f: 800 },
      cast: [{ id: "a", tracks, world: { at: [0, 0, 400] } }],
    });
    if (!r.success) throw new Error(r.error.message);
    return sceneAt(resolveScene(r.data, ACTIONS), "a", t);
  };

  it("parse đi parse lại giữ `lips`", () => {
    expect(LIP.lips).toBe(true);
    expect(ActionSchema.parse(LIP)).toEqual(LIP);
    expect(action(talkLipsJson).lips).toBe(true);
  });

  it("track nét mặt nằm trên vẫn không đè khẩu hình; mắt, mày theo nét mặt", () => {
    const tracks = [
      {
        clips: [
          { action: "lip", start: 1, blend: 0 },
          { start: 2, blend: 0 },
        ],
      },
      { clips: [{ action: "mood", start: 0, blend: 0 }] },
    ];
    expect(at(tracks, 1.25)).toMatchObject({ mouth: "talkA", brow: "furrowed", eyes: "squint" });
    expect(at(tracks, 1.75).mouth).toBe("talkB");
    expect(at(tracks, 0.5).mouth).toBe("frown");
    expect(at(tracks, 2.5).mouth).toBe("frown");
  });

  it("hành động không khai `lips` thì thứ tự track quyết như cũ", () => {
    const tracks = [
      { clips: [{ action: "plain", start: 0, blend: 0 }] },
      { clips: [{ action: "mood", start: 0, blend: 0 }] },
    ];
    expect(at(tracks, 0.25).mouth).toBe("frown");
  });
});
