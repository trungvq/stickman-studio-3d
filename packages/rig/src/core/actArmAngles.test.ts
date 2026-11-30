import { describe, expect, it } from "vitest";
import { actArmAngles, actJoints, actPalms, type ActInput, type ActJoint } from "./act3";
import { defaultCharacter } from "./schema";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

const ARM_JOINTS: ActJoint[] = [
  "shoulderR",
  "elbowR",
  "wristR",
  "handR",
  "shoulderL",
  "elbowL",
  "wristL",
  "handL",
];

describe("actArmAngles", () => {
  it("góc đọc ra đặt lại ở kênh nâng, không đích, không ý định: người 3D vẽ đúng tay, đúng bàn tay như trước", () => {
    const r = rng(5);
    const ang = (k = 60) => (r() * 2 - 1) * k;
    const MARKS = ["mouth", "chin", "chest", "belly", "hip", "thigh", "shoulder", "ear"] as const;
    for (const [height, seated] of [
      [1, false],
      [0.9, true],
      [0.75, false],
    ] as const) {
      const c = defaultCharacter();
      c.palette.clad = true;
      c.rig.height = height;
      for (let i = 0; i < 30; i++) {
        const fingers = () => Array.from({ length: 9 }, () => ang(40) + 40);
        const hand = { ar: [ang(80), ang(60), ...fingers()], al: [ang(80), ang(60), ...fingers()] };
        const ik = r() < 0.6;
        const sp = {
          pose: {
            al: [ang(120), ang(70) + 60, ang(20), ang(40), ang(60)],
            ar: [ang(120), ang(70) + 60, ang(20), ang(40), ang(60)],
            ll: seated ? [90, -90] : [0, 0],
            lr: seated ? [90, -90] : [0, 0],
            torso: ang(25),
            lean: ang(10),
            head: [ang(15), ang(30), ang(15)],
            stretch: [1, 1, 1, 1, 1, 1, 1, 1],
            lift: { al: true, ar: true, ll: true, lr: true },
            hand,
            ...(ik && {
              reach: {
                ar: {
                  at: [0, 0, 0],
                  w: 0.4 + r() * 0.6,
                  terms: [
                    {
                      k: 1,
                      to: MARKS[Math.floor(r() * MARKS.length)],
                      offset: [ang(15), ang(15), ang(15)],
                    },
                  ],
                },
              },
              aim: {
                al: {
                  terms: [{ k: 1, palm: { v: [0, 1, 0] as [number, number, number] } }],
                },
              },
            }),
          },
          world: { hip: [ang(300), -150, ang(300)], yaw: ang(Math.PI), s: 0.8 + r() * 0.4, seated },
        } as unknown as ActInput;
        const want = actJoints(c, sp)!;
        const wantPalm = actPalms(c, sp)!;
        const got = actArmAngles(c, sp)!;
        const flat = {
          ...sp,
          pose: {
            ...sp.pose,
            ar: got.R.arm,
            al: got.L.arm,
            hand: {
              ar: [got.R.turn, got.R.bend, ...hand.ar.slice(2)],
              al: [got.L.turn, got.L.bend, ...hand.al.slice(2)],
            },
            reach: undefined,
            aim: undefined,
          },
        } as unknown as ActInput;
        const J = actJoints(c, flat)!;
        const P = actPalms(c, flat)!;
        for (const k of ARM_JOINTS)
          for (let j = 0; j < 3; j++)
            expect(J[k][j], `${k}[${j}] ca ${i} cao ${height}`).toBeCloseTo(want[k][j], 5);
        for (const s of ["R", "L"] as const)
          for (const f of ["palm", "finger"] as const)
            for (let j = 0; j < 3; j++)
              expect(P[s][f][j], `${f}${s}[${j}] ca ${i}`).toBeCloseTo(wantPalm[s][f][j], 5);
      }
    }
  });

  it("chọn nhánh Euler gần `ref`: góc đã soạn đọc lại đúng số", () => {
    const c = defaultCharacter();
    c.palette.clad = true;
    const arm = [150, 40, 5, 20, -30];
    const sp = {
      pose: {
        al: [10, 20, 0, 0, 0],
        ar: arm,
        ll: [0, 0],
        lr: [0, 0],
        torso: 0,
        head: [0, 0, 0],
        stretch: [1, 1, 1, 1, 1, 1, 1, 1],
        lift: { al: true, ar: true },
        hand: { ar: [30, -20, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      },
      world: { hip: [0, -180, 0], yaw: 0, s: 1 },
    } as unknown as ActInput;
    const got = actArmAngles(c, sp, { R: [150, 20] })!.R;
    got.arm.forEach((v, j) => expect(v).toBeCloseTo(arm[j], 6));
    expect(got.turn).toBeCloseTo(30, 6);
    expect(got.bend).toBeCloseTo(-20, 6);
  });
});
