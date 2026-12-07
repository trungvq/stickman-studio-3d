import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CLIP_BELT } from './core/clip';
import type { z } from 'zod';
import { defaultCharacter, PIECE_KEYS, parseCharacter, type ClipSchema } from './core/schema';
import { obiFront } from './core/wrap';
import { BUILT_SOCKETS, fromCharacter, wardrobe, type CharacterJson, type Figure } from './stickman';

vi.setConfig({ testTimeout: 60_000 });

// Đồ giắt trên áo (`pieces.torsoAcc.clips`): chồng lên thân áo đang mặc, đặt theo mốc thân, phần chìm không lộ trước đai

type Char = ReturnType<typeof defaultCharacter>;
type Clip = z.input<typeof ClipSchema>;
const OBI = { y: 72, width: 34, lift: 3, color: '#EFE4CF' };
const RADIO: Clip = { at: 'obi', x: 14, antenna: {}, light: {}, cord: {} };

const kimono = (edit: (c: Char) => void = () => {}): Char => {
  const c = defaultCharacter();
  c.palette.clad = true;
  c.head.form = 'human';
  c.pieces.torso = { ...c.pieces.torso, src: 'sculpt', garment: { style: 'wrap', wrap: { obi: OBI } } as never };
  edit(c);
  return c;
};
const wear = (c: Char, clips: Clip[]) => {
  c.pieces.torsoAcc = { ...c.pieces.torsoAcc, src: 'sculpt', clips: clips as never };
  return c;
};
const fig = (c: Char): Figure => fromCharacter(parseCharacter(c).data! as unknown as CharacterJson);

/** Đỉnh của các lưới đồ giắt, hệ thân (px, `y` xuống) */
const clipPoints = (f: Figure, pick: (m: THREE.Mesh) => boolean = () => true) => {
  const out: [number, number, number][] = [];
  f.spine.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.userData.clip || !pick(o)) return;
    const p = o.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) out.push([p.getX(i) * 100, -p.getY(i) * 100, p.getZ(i) * 100]);
  });
  return out;
};
const meshes = (f: Figure) => {
  const out: THREE.Mesh[] = [];
  f.spine.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.clip) out.push(o);
  });
  return out;
};

describe('socket `torsoAcc`', () => {
  it('có trong `PIECE_KEYS` và `BUILT_SOCKETS`; mặc định trống, không dựng gì', () => {
    expect(PIECE_KEYS).toContain('torsoAcc');
    expect(BUILT_SOCKETS).toContain('torsoAcc');
    const c = parseCharacter(defaultCharacter()).data!;
    expect(c.pieces.torsoAcc.src).toBe('none');
    expect(meshes(fig(kimono()))).toHaveLength(0);
  });

  it('`clips` lấy mặc định cỡ thật bộ đàm, phần tuỳ chọn chỉ có khi khai', () => {
    const c = parseCharacter(wear(kimono(), [{ at: 'chest' }])).data!;
    const [clip] = c.pieces.torsoAcc.clips!;
    expect(clip).toMatchObject({ at: 'chest', x: 12, width: 13.75, height: 22.5, depth: 6.25, sink: 15 });
    expect(clip.antenna ?? clip.light ?? clip.cord ?? clip.pouch).toBeUndefined();
  });

  it('`equip` bật, tắt, đổi vật; đổi áo `torso` không mất vật ở `torsoAcc`', () => {
    const c = kimono((c) => {
      c.items = {
        may: { torsoAcc: { src: 'sculpt', clips: [RADIO] } as never },
        'may-bat': { torsoAcc: { src: 'sculpt', clips: [{ ...RADIO, light: { color: '#F2362A', glow: true } }] } as never },
        yukata: { torso: { src: 'sculpt', garment: { style: 'wrap', wrap: { obi: { ...OBI, color: '#223344' } } } } as never },
      };
    });
    const data = parseCharacter(c).data!;
    const w = wardrobe(data, (worn) => fromCharacter(worn as unknown as CharacterJson));
    const on = w.get({ torsoAcc: 'may' });
    expect(on.fresh).toBe(true);
    expect(meshes(on.fig).length).toBeGreaterThan(4);
    expect(meshes(on.fig).some((m) => m.material instanceof THREE.MeshBasicMaterial)).toBe(false);
    const lit = w.get({ torsoAcc: 'may-bat' });
    expect(lit.fresh).toBe(true);
    expect(meshes(lit.fig).filter((m) => m.material instanceof THREE.MeshBasicMaterial)).toHaveLength(1);
    const changed = w.get([{ torsoAcc: 'may' }, { torso: 'yukata' }]);
    expect(changed.fresh).toBe(true);
    expect(clipPoints(changed.fig)).toHaveLength(clipPoints(on.fig).length);
    expect(meshes(w.get([{ torsoAcc: 'may' }, { torsoAcc: null }]).fig)).toHaveLength(0);
    expect(w.get([{ torsoAcc: 'may' }, { torsoAcc: 'base' }]).fig).toBe(w.get(undefined).fig);
  });
});

describe('đặt theo mốc thân', () => {
  const top = (pts: [number, number, number][]) => Math.min(...pts.map((p) => p[1]));
  const body = (f: Figure) => clipPoints(f, (m) => !(m.geometry.getAttribute('position').count < 200));

  it('`obi`: đỉnh thân cao hơn mép trên đai đúng phần lộ, ở mọi cỡ người', () => {
    for (const stature of [1.45, 1.62, 1.85]) {
      const c = wear(kimono((c) => Object.assign(c.rig, { stature })), [{ at: 'obi', x: 14 }]);
      const p = parseCharacter(c).data!;
      const h = p.rig.height;
      const edge = -(OBI.y + OBI.width / 2) * h;
      const pts = clipPoints(fig(c));
      expect(top(pts)).toBeCloseTo(edge - (22.5 - 15), 0);
      expect(Math.max(...pts.map((q) => q[1]))).toBeCloseTo(edge + 15, 0);
    }
  });

  it('`obi`: phần dưới mép đai lùi sau mặt ngoài đai', () => {
    const c = wear(kimono(), [{ at: 'obi', x: 14 }]);
    const f = fig(c);
    const h = parseCharacter(c).data!.rig.height;
    const edge = -(OBI.y + OBI.width / 2) * h;
    // mặt ngoài đai đo trên khối dựng ra (không phải đồ giắt): chỗ nhô trước nhất cùng cột
    const obi: [number, number, number][] = [];
    f.spine.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.clip) return;
      const p = o.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++) obi.push([p.getX(i) * 100, -p.getY(i) * 100, p.getZ(i) * 100]);
    });
    const sunk = clipPoints(f).filter((q) => q[1] > edge + 3);
    expect(sunk.length).toBeGreaterThan(0);
    for (const q of sunk) {
      // đai là trụ đứng: lấy mọi đỉnh đai cùng cột trong bản đai
      const col = obi.filter((o) => Math.abs(o[0] - q[0]) < 3 && o[1] > edge && o[1] < edge + OBI.width * h);
      const front = Math.max(...col.map((o) => o[2]));
      expect(q[2]).toBeLessThan(front);
    }
  });

  it('`obiFront` khớp mặt ngoài đai ở giữa bụng', () => {
    const s = { a: () => 40, top: () => -150, yH: 60 } as never;
    const o = obiFront({ s, depth: () => 30, front: () => 32, raise: () => [0, 0, 0], height: 1 }, { ...OBI, cord: 0, clasp: 0, knot: 'none' } as never);
    expect(o.top).toBeCloseTo(-(72 + 17), 6);
    expect(o.front(0, -80)).toBeCloseTo(32 + 3, 6);
  });

  it('`belt` không có cạp váy thì ở `CLIP_BELT`; `chest`, `flap` dời chỗ; `x` âm sang ngực phải', () => {
    const at = (clip: Clip, edit?: (c: Char) => void) => {
      const pts = body(fig(wear(kimono(edit), [clip])));
      return [pts.reduce((s, q) => s + q[0], 0) / pts.length, top(pts)];
    };
    const h = parseCharacter(kimono()).data!.rig.height;
    // thân theo dây cung mặt áo nên đỉnh lệch dưới một px
    expect(Math.abs(at({ at: 'belt', sink: 0 })[1] + CLIP_BELT * h + 22.5)).toBeLessThan(1.5);
    expect(at({ at: 'chest', sink: 0 })[1]).toBeLessThan(at({ at: 'belt', sink: 0 })[1] - 30);
    expect(at({ at: 'chest', x: -14 })[0]).toBeLessThan(0);
    expect(at({ at: 'chest', x: 14 })[0]).toBeGreaterThan(0);
    const open = (c: Char) => {
      c.pieces.torso.garment = { style: 'wrap', wrap: { band: 7, open: { gap: 8 } } } as never;
    };
    expect(at({ at: 'flap', x: 4 }, open)[0]).toBeGreaterThan(at({ at: 'belt', x: 4 }, open)[0] + 4);
  });

  it('`apron`: mép trên dây cạp tạp dề', () => {
    const c = wear(
      kimono((c) => {
        c.pieces.torso.garment = { style: 'wrap', hem: 6 } as never;
        c.pieces.hem = { ...c.pieces.hem, src: 'sculpt', skirt: { style: 'apron', rise: 27, apron: { band: 5 } } as never };
      }),
      [{ at: 'apron', x: 12 }],
    );
    const h = parseCharacter(c).data!.rig.height;
    expect(top(clipPoints(fig(c)))).toBeCloseTo(-27 * h - 2.5 - 7.5, 0);
  });

  it('dây xoắn lên mic ở mép cổ cùng bên với máy, luồn dưới thẻ tên', () => {
    const cordOf = (c: Char) => {
      const f = fig(c);
      const m = meshes(f).reduce((a, b) => (b.geometry.getAttribute('position').count > a.geometry.getAttribute('position').count ? b : a));
      return clipPoints(f, (x) => x === m);
    };
    const c = wear(kimono(), [{ ...RADIO, cord: { drop: 22 } }]);
    const h = parseCharacter(c).data!.rig.height;
    const cord = cordOf(c);
    expect(Math.min(...cord.map((p) => p[0]))).toBeGreaterThan(0);
    // `drop` mặc định quá chỗ hai vạt kimono giao: mic dời lên, dây không vắt qua giữa ngực
    expect(Math.min(...cordOf(wear(kimono(), [{ ...RADIO, cord: {} }])).map((p) => p[0]))).toBeGreaterThan(0);
    expect(Math.min(...cord.map((p) => p[1]))).toBeLessThan(-(OBI.y + OBI.width / 2) * h - 15);
    // thẻ tên che quãng giữa dây: dây trong thẻ lún sau mặt thẻ
    const yMid = cord.reduce((s, p) => s + p[1], 0) / cord.length;
    const xMid = cord.filter((p) => Math.abs(p[1] - yMid) < 1).reduce((s, p, _, a) => s + p[0] / a.length, 0);
    const badge = { x: xMid, y: -yMid / h, width: 12, height: 8, text: 'A' };
    const tagged = wear(kimono((c) => Object.assign(c.pieces.torso.garment!, { badge })), [{ ...RADIO, cord: { drop: 22 } }]);
    const zIn = (pts: [number, number, number][]) => Math.max(...pts.filter((p) => Math.abs(p[1] - yMid) < 1.5).map((p) => p[2]));
    expect(zIn(cordOf(tagged))).toBeLessThan(zIn(cord) - 1);
  });
});
