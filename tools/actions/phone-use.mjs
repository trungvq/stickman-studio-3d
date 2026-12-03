// Cầm điện thoại xem: tay kia gõ màn (`phone-use-*`), hay một tay lướt (`phone-scroll-*`), lặp. Chạy
// `node tools/actions/phone-use.mjs`.
import { emit } from "./emit.mjs";

/**
 * `hold` kênh tay cầm máy, `at` tâm nắm của tay ấy so với mốc `shoulder` cùng bên, khung thân: người ngả, cúi thì máy theo
 * vai, tầm với không đổi theo bụng; `up`, `down` đầu ngón trỏ tay gõ (`point: "tip"`) so với tâm nắm
 * tay cầm, hệ thân: nhấc khỏi màn cỡ `2,5` dọc pháp tuyến màn, chạm màn (trục đốt cách mặt màn đúng bán kính ngón) — đo
 * trên `dien-thoai@palmBox` với `roll` đầu máy ra trước; màn nghiêng khác nhau theo chỗ cầm nên mỗi chỗ một cặp
 */
const LOW = { up: [-0.9, -5, 4.9], down: [0.7, -2.9, 3.6] };
const HIGH = { up: [-2.9, -4.6, 4.5], down: [-0.8, -3.1, 3.6] };
const ROWS = [
  {
    name: "phone-use-3d",
    hold: "armRight",
    at: [92, 35, 3],
    ...LOW,
    what: "trước ngực, tay phải cầm máy",
  },
  {
    name: "phone-use-left-3d",
    hold: "armLeft",
    at: [92, 35, 3],
    ...LOW,
    what: "trước ngực, tay trái cầm máy",
  },
  {
    name: "phone-use-high-3d",
    hold: "armRight",
    at: [102, 11, -13],
    ...HIGH,
    what: "giơ cao ngang ngực trên, tay phải cầm máy",
  },
  {
    name: "phone-use-high-left-3d",
    hold: "armLeft",
    at: [102, 11, -13],
    ...HIGH,
    what: "giơ cao ngang ngực trên, tay trái cầm máy",
  },
];

/** Giây (phần lượt) chạm màn: hai cú gần nhau, nghỉ, một cú */
const TAPS = [0, 0.15, 0.3, 0.42, 0.55, 0.8, 0.92, 1];
const DOWN = new Set([0.15, 0.42, 0.92]);
const num = (v) => String(v).replace(".", ",");

await emit(
  ROWS.map((r) => {
    const tap = r.hold === "armRight" ? "armLeft" : "armRight";
    const right = r.hold === "armRight";
    const hold = { to: "shoulder", offset: r.at, elbow: [-0.6, 1, 0.4], point: "grip" };
    const hand = {
      [r.hold]: { pose: "span", w: 1, palm: { toward: "mouth" } },
      [tap]: { pose: "point", w: 1, palm: "down", fingers: [0.6, 0.75, -0.3] },
    };
    return {
      name: r.name,
      duration: 1.4,
      end: "wrap",
      authoredAt: "side",
      mask: ["armRight", "armLeft", "hand"],
      keys: TAPS.map((t) => ({
        t,
        pose: {},
        reach: {
          [r.hold]: hold,
          [tap]: {
            to: "otherGrip",
            offset: DOWN.has(t) ? r.down : r.up,
            point: "tip",
            elbow: [-0.3, 0.7, 1],
          },
        },
        hand,
        ease: "smooth",
      })),
      note: `Cầm điện thoại xem và gõ, ${r.what}: tâm nắm tay cầm cách mốc \`shoulder\` cùng bên [${r.at.map(num).join(", ")}] (khung thân: ngả lưng, cúi thì máy theo vai), tay kia gõ màn bằng lòng đầu ngón trỏ (mốc \`otherGrip\`, \`point: "tip"\`, lòng tay úp) ba cú mỗi lượt 1,4 s, lặp. Ghi hai tay, \`hand\`. Nền \`stand-3d\` hay \`sit-3d\`; món ở \`world.hands[].hold\` của tay cầm, như \`dien-thoai@palmBox\` với \`roll\` đầu máy ra trước. Chồng \`look-down-*\` cho đầu cúi nhìn máy; cùng họ: \`phone-use-3d\`, \`-left\`, \`-high\`, \`-high-left\`; một tay lướt là \`phone-scroll-3d\`. Sinh bằng \`tools/actions/phone-use.mjs\`.`,
      preview: {
        stage: "stand",
        hold: {
          [right ? "right" : "left"]: {
            item: "dien-thoai",
            group: "palmBox",
            roll: { axis: "top", toward: "forward" },
          },
        },
      },
    };
  }),
);

/** Một tay cầm máy lướt, tay kia để nền: tâm nắm so với mốc `shoulder` cùng bên; mỗi lượt máy nhích lên `NUDGE` rồi về (một nhịp lướt) */
const SCROLL = [90, 29, -16];
const NUDGE = [0, -3, 0];
const SCROLL_T = [0, 0.62, 0.75, 1];

await emit(
  ["armRight", "armLeft"].map((arm) => {
    const right = arm === "armRight";
    const name = right ? "phone-scroll-3d" : "phone-scroll-left-3d";
    return {
      name,
      duration: 1.6,
      end: "wrap",
      authoredAt: "side",
      mask: [arm, "hand"],
      keys: SCROLL_T.map((t) => ({
        t,
        pose: {},
        reach: {
          [arm]: {
            to: "shoulder",
            offset: t === 0.75 ? SCROLL.map((v, i) => v + NUDGE[i]) : SCROLL,
            elbow: [-0.6, 1, 0.4],
            point: "grip",
          },
        },
        hand: { [arm]: { pose: "span", w: 1, palm: { toward: "mouth" } } },
        ease: "smooth",
      })),
      note: `Một tay cầm điện thoại xem, lướt, tay ${right ? "phải" : "trái"} cầm máy: tâm nắm cách mốc \`shoulder\` cùng bên [${SCROLL.map(num).join(", ")}] (khung thân: ngả lưng, cúi thì máy theo vai), lòng tay về mồm; mỗi lượt 1,6 s máy nhích lên 3 rồi về một nhịp lướt, lặp. Chỉ ghi \`${arm}\`, \`hand\`; tay kia để nền. Nền \`stand-3d\` hay \`sit-3d\` (cả ngả lưng); món ở \`world.hands[].hold\` tay cầm, như \`dien-thoai@palmBox\` với \`roll\` đầu máy ra trước. Chồng \`look-down-*\` cho đầu cúi nhìn máy; bản ${right ? "tay trái" : "tay phải"} là \`${right ? "phone-scroll-left-3d" : "phone-scroll-3d"}\`, tay kia gõ màn là \`phone-use-*\`. Sinh bằng \`tools/actions/phone-use.mjs\`.`,
      preview: {
        stage: "chair",
        hold: {
          [right ? "right" : "left"]: {
            item: "dien-thoai",
            group: "palmBox",
            roll: { axis: "top", toward: "forward" },
          },
        },
      },
    };
  }),
);
