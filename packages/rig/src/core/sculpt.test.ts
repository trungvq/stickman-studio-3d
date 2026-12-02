import { describe, expect, it } from "vitest";

import {
  HAIR_COLORS,
  HAIR_LOOK,
  SCULPT_PRESETS,
  chain,
  greyWeight,
  hairLook,
  sculptPresetOf,
} from "./index";
import type { Vec3 } from "./index";
import { SculptSchema } from "./schema";
import { wispRings } from "./sculpt";

const points = (d: string) =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe("tóc dựng khối", () => {
  it("nối nét: đoạn chung đỉnh thành một polyline, đoạn trùng vẽ một lần", () => {
    const at = (x: number, y: number): Vec3 => [x, y, 0];
    const d = chain([
      [at(0, 0), at(1, 0)],
      [at(2, 0), at(1, 0)],
      [at(1, 0), at(0, 0)],
      [at(2, 0), at(2, 1), at(3, 1)],
    ]);
    expect(d.split("M").length - 1).toBe(1);
    expect(points(d)).toHaveLength(5);
  });

  it("nhận ra mẫu từ bộ số", () => {
    expect(sculptPresetOf(undefined)).toBe("short");
    expect(sculptPresetOf(SCULPT_PRESETS.spiky.sculpt)).toBe("spiky");
    expect(sculptPresetOf({ ...SCULPT_PRESETS.spiky.sculpt, spike: 1.3 })).toBeUndefined();
  });

  it("mỗi mẫu là một bộ số riêng", () => {
    for (const [k, p] of Object.entries(SCULPT_PRESETS)) expect(sculptPresetOf(p.sculpt)).toBe(k);
  });

  it("màu tóc mẫu là mã #RRGGBB", () => {
    for (const c of Object.values(HAIR_COLORS))
      for (const v of [c.color, "greyColor" in c ? c.greyColor : c.color])
        expect(v).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("sợi bạc dồn về thái dương, gáy trước đỉnh; bề mặt tóc lấy mặc định", () => {
    expect(greyWeight("sides", 90, 0)).toBeGreaterThan(greyWeight("sides", 90, 1));
    expect(greyWeight("sides", 150, 0.2)).toBeGreaterThan(greyWeight("sides", 0, 0.2));
    expect(greyWeight("front", 0, 0.2)).toBeGreaterThan(greyWeight("front", 150, 0.2));
    expect(hairLook()).toEqual(HAIR_LOOK);
    expect(hairLook({ grey: 0.4, greyAt: "even" })).toEqual({
      ...HAIR_LOOK,
      grey: 0.4,
      greyAt: "even",
    });
  });

  it("tóc con lật theo ngôi: bên ngôi ngắn hơn, ngôi giữa đối xứng", () => {
    const tips = (part: number) =>
      wispRings(SculptSchema.parse({ ...SCULPT_PRESETS.bunWisps.sculpt, part, wisps: 1 })).map(
        (r) => r[r.length - 1][0],
      );
    const [a, b] = tips(25);
    const parted = a[0] > 0 ? a : b;
    const other = a[0] > 0 ? b : a;
    expect(parted[1]).toBeGreaterThan(other[1] + 0.05);
    const mirror = tips(-25).map(([x, y, z]) => [-x, y, z]);
    for (const p of [a, b])
      expect(Math.min(...mirror.map((q) => Math.hypot(...q.map((v, i) => v - p[i]))))).toBeLessThan(
        1e-9,
      );
    const [e, g] = tips(0);
    expect(e[1]).toBeCloseTo(g[1], 1);
  });
});
