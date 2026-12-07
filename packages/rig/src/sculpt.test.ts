import { describe, expect, it } from 'vitest';
import { parseCharacter, SculptSchema, type Sculpt } from './core/schema';
import { cardRings, rootLat, SCULPT_PRESETS, SCULPT_STYLES } from './core/sculpt';
import { sculptMesh } from './sculpt';
import { fromCharacter, type CharacterJson } from './stickman';
import { freeze } from './crowd';

/** Đổi mọi số của một trường; trường chữ hay cờ thì bỏ hẳn */
const nudge = (v: unknown): unknown => (typeof v === 'number' ? v * 1.5 + 0.1 : Array.isArray(v) ? v.map(nudge) : undefined);

describe('sculptMesh', () => {
  const presets: Partial<Sculpt>[] = Object.values(SCULPT_PRESETS).map((p) => p.sculpt);
  for (const [style, def] of Object.entries(SCULPT_STYLES) as unknown as [Sculpt['style'], Record<string, unknown>][]) {
    const sculpt = presets.find((p) => p.style === style) ?? { style };
    for (const key of Object.keys(def).filter((k) => !(Array.isArray(def[k]) && !(def[k] as unknown[]).length)))
      it(`${style}: đọc \`${key}\` của bảng kiểu`, () => {
        const before = JSON.stringify(sculptMesh(sculpt));
        const saved = def[key];
        def[key] = nudge(saved);
        try {
          expect(JSON.stringify(sculptMesh(sculpt))).not.toBe(before);
        } finally {
          def[key] = saved;
        }
      });
  }
});

describe('tóc anime', () => {
  const s = SCULPT_PRESETS.anime.sculpt;
  /** Điểm thấp nhất của lọn trước mặt, `y` của sọ đơn vị */
  const low = (sculpt: Partial<Sculpt>) => Math.min(...sculptMesh(sculpt).spikes.flat().filter(([x, , z]) => z > 0.6 && Math.abs(x) < 0.4).map(([, y]) => y));
  it('lọn mái rủ đè xuống trán dưới chân tóc, dài theo `spike`', () => {
    expect(low(s)).toBeLessThan(Math.sin((s.front * Math.PI) / 180) - 0.2);
    expect(low({ ...s, spike: 1.3 })).toBeLessThan(low(s));
    expect(sculptMesh({ ...s, spike: 0 }).spikes).toEqual([]);
  });
});

describe('lọn dẹt', () => {
  it('đổi dấu `part` thì lọn lật gương', () => {
    for (const k of ['neat', 'quiff', 'slick', 'bunWisps'] as const) {
      const s = { ...SCULPT_PRESETS[k].sculpt, wisps: 2 };
      const mirror = sculptMesh({ ...s, part: -s.part }).spikes.flat();
      const far = sculptMesh(s)
        .spikes.flat()
        .filter((_, i) => i % 7 === 0)
        .map(([x, y, z]) => Math.min(...mirror.map(([u, v, w]) => Math.hypot(x + u, y - v, z - w))));
      expect(Math.max(...far)).toBeLessThan(1e-9);
    }
  }, 30_000);
});

describe('tóc gai', () => {
  const s = SCULPT_PRESETS.spiky.sculpt;
  it('lọn đo từ giữa trán: đổi `part` không xoay bộ lọn', () => {
    expect(sculptMesh({ ...s, part: -40 }).spikes).toEqual(sculptMesh({ ...s, part: 35 }).spikes);
  });
  it('lọn lá dày hơn lọn dẹt mặc định', () => {
    const def = SCULPT_STYLES.spiky;
    const saved = def.lockShape;
    const span = () => {
      const ys = sculptMesh(s).spikes.flat().map(([x, y, z]) => Math.hypot(x, y, z));
      return Math.max(...ys) - Math.min(...ys);
    };
    const thick = span();
    def.lockShape = [0.3, 0];
    try {
      expect(span()).toBeLessThan(thick);
    } finally {
      def.lockShape = saved;
    }
  });
});

describe('bob ngôi giữa', () => {
  const locks = cardRings(SculptSchema.parse(SCULPT_PRESETS.centerBob.sculpt));
  const root = (l: number[][][]) => l[0].reduce((a, p) => a + p[0], 0) / l[0].length;
  it('lọn mọc từ ngôi giữa sang cả hai bên', () => {
    expect(locks.filter((l) => root(l) > 0.05).length).toBeGreaterThan(20);
    expect(locks.filter((l) => root(l) < -0.05).length).toBeGreaterThan(20);
  });
  it('hai mảng mái dài rủ trước má tới cằm, không quá cằm, hai bên ngang nhau', () => {
    const low = (side: number) => Math.min(...locks.map((l) => l[l.length - 1][0]).filter(([x, , z]) => z > 0 && x * side > 0.3).map(([, y]) => y));
    for (const side of [1, -1]) {
      expect(low(side)).toBeLessThan(-1.05);
      expect(low(side)).toBeGreaterThan(-1.13);
    }
    expect(Math.abs(low(1) - low(-1))).toBeLessThan(0.1);
  });
});

describe('tóc vuốt ngược', () => {
  const m = sculptMesh(SCULPT_PRESETS.slick.sculpt);
  it('nhìn nghiêng mái vát ra sau, không dựng vách', () => {
    /** Mặt trước của vỏ ở dải giữa đầu quanh độ cao `y` */
    const ahead = (y: number) => Math.max(...m.shell.flat().filter(([x, v, z]) => Math.abs(x) < 0.08 && z > 0 && Math.abs(v - y) < 0.03).map(([, , z]) => z));
    expect(ahead(1)).toBeLessThan(ahead(0.85) - 0.08);
    expect(ahead(1.15)).toBeLessThan(ahead(1) - 0.08);
  });
  it('lọn dừng trên đỉnh và hai bên, sau gáy là vỏ liền', () => {
    expect(m.spikes.length).toBeGreaterThan(0);
    expect(Math.min(...m.spikes.flat().map(([, , z]) => z))).toBeGreaterThan(-0.5);
    expect(m.lines).toEqual([]);
  });
});

describe('trường JSON của tóc', () => {
  const P = SCULPT_PRESETS;
  const cases: [keyof Sculpt, Partial<Sculpt>, number][] = [
    ['tieLon', P.bun.sculpt, 150],
    ['knotSize', P.bun.sculpt, 1.3],
    ['ahoge', P.neat.sculpt, 1],
    ['ahogeLength', { ...P.neat.sculpt, ahoge: 1 }, 0.7],
    ['ahogeHeading', { ...P.neat.sculpt, ahoge: 1 }, 60],
    ['ahogeBend', { ...P.neat.sculpt, ahoge: 1 }, 60],
    ['recede', P.slick.sculpt, 12],
    ['recedeAt', { ...P.slick.sculpt, recede: 12 }, 55],
    ['accentTo', P.baldLight.sculpt, 0.3],
    ['accentFrom', P.baldLight.sculpt, 40],
    ['wisps', P.bun.sculpt, 2],
    ['wispSide', P.bunWisps.sculpt, 'right' as never],
    ['wispAt', P.bunWisps.sculpt, 60],
    ['wispLength', P.bunWisps.sculpt, 1.1],
    ['wispCurl', P.bunWisps.sculpt, 0.9],
    ['wispWidth', P.bunWisps.sculpt, 0.1],
    ['cardLength', P.curtainBob.sculpt, 1.4],
    ['cardWidth', P.curtainBob.sculpt, 1.3],
    ['cardKeep', P.layered.sculpt, 0.7],
    ['part', P.curtainBob.sculpt, 30],
    ['cardLength', P.centerBob.sculpt, 1.3],
    ['part', P.centerBob.sculpt, 20],
    ['cardFringe', P.centerBob.sculpt, 0.75],
    ['cardFringeWidth', P.centerBob.sculpt, 1.8],
  ];
  for (const [key, s, v] of cases)
    it(`đọc \`${key}\``, () => {
      const opt = { accent: key.startsWith('accent') };
      expect(JSON.stringify(sculptMesh({ ...s, [key]: v }, opt))).not.toBe(JSON.stringify(sculptMesh(s, opt)));
    });
  it('màu phụ: không hỏi thì vỏ y như cũ, hỏi thì có tam giác màu phụ', () => {
    const s = P.baldLight.sculpt;
    expect(sculptMesh(s).tone).toBeUndefined();
    const tone = sculptMesh(s, { accent: true }).tone!;
    expect(tone.some(Boolean) && !tone.every(Boolean)).toBe(true);
  });
  it('`cut` bỏ cả khối búi, lọn có chân trong vùng', () => {
    expect(sculptMesh(P.bun.sculpt, { cut: () => true }).spikes).toEqual([]);
    expect(sculptMesh({ ...P.neat.sculpt, ahoge: 1 }, { cut: () => true }).spikes).toEqual([]);
  });
});

describe('hói chữ M (`recede`) với mọi kiểu', () => {
  const styles = Object.keys(SCULPT_STYLES) as Sculpt['style'][];
  const presetOf = (style: Sculpt['style']): Partial<Sculpt> => Object.values(SCULPT_PRESETS).map((p): Partial<Sculpt> => p.sculpt).find((p) => p.style === style) ?? { style };
  const D = Math.PI / 180;
  for (const style of styles)
    it(`${style}: mọi đỉnh hữu hạn, nét ngôi không xuống chỗ hói`, () => {
      for (const base of [presetOf(style), { style, part: 28, fringe: 6, volume: 0.09, front: 48 }])
        for (const recede of [8, 14, 20])
          for (const recedeAt of [30, 42, 55]) {
            const sculpt = { ...base, style, recede, recedeAt };
            const m = sculptMesh(sculpt);
            const all = [m.shell, m.spikes, m.hang, m.lines].flat(2);
            expect(all.every((p) => p.every(Number.isFinite)), JSON.stringify(sculpt)).toBe(true);
            const s = SculptSchema.parse(sculpt);
            const bare = m.lines.flat().filter(([x, y, z]) => Math.asin(y / Math.hypot(x, y, z)) / D < rootLat(s, Math.atan2(x, z) / D) - 3);
            expect(bare, JSON.stringify(sculpt)).toEqual([]);
          }
    });
  it('người đầu `human` dựng được với mọi kiểu tóc có `recede`', () => {
    for (const style of styles) {
      const r = parseCharacter({
        name: 'hoi',
        rig: { stature: 1.7, shoulderHalf: 44 },
        head: { form: 'human' },
        palette: { clad: true },
        pieces: { hair: { src: 'sculpt', color: '#2A221E', sculpt: { ...presetOf(style), style, part: 28, fringe: 6, volume: 0.09, front: 48, recede: 14, recedeAt: 42 } } },
      });
      expect(r.success).toBe(true);
      expect(() => fromCharacter(r.data as unknown as CharacterJson), style).not.toThrow();
    }
  }, 30_000);
});

describe('tóc con quanh mặt', () => {
  const s = SCULPT_PRESETS.bunWisps.sculpt;
  const extra = (sculpt: Partial<Sculpt>) => {
    const base = new Set(sculptMesh({ ...sculpt, wisps: 0 }).spikes.map((t) => JSON.stringify(t)));
    return sculptMesh(sculpt).spikes.filter((t) => !base.has(JSON.stringify(t))).flat();
  };
  it('rủ xuống quanh má, cách da, theo bên đã chọn', () => {
    const all = extra(s);
    expect(all.length).toBeGreaterThan(0);
    expect(Math.min(...all.map(([, y]) => y))).toBeLessThan(-0.6);
    // dưới chân tóc thái dương lọn nằm ngoài sọ
    for (const p of all.filter(([, y]) => y < 0.1)) expect(Math.hypot(...p)).toBeGreaterThan(1);
    expect(extra({ ...s, wispSide: 'right' }).every(([x]) => x < 0.05)).toBe(true);
    expect(extra({ ...s, wispSide: 'left' }).every(([x]) => x > -0.05)).toBe(true);
  });
  it('bên ngôi lọn lùi về tai và ngắn hơn bên mái; ngôi giữa thì hai bên như nhau', () => {
    const tip = (sculpt: Partial<Sculpt>, side: number) => {
      const pts = extra({ ...sculpt, wisps: 1 }).filter(([x]) => Math.sign(x) === side);
      return { y: Math.min(...pts.map(([, y]) => y)), front: Math.max(...pts.map(([, , z]) => z)) };
    };
    const lean = Math.sign(s.part);
    expect(tip(s, lean).y).toBeGreaterThan(tip(s, -lean).y + 0.05);
    expect(tip(s, lean).front).toBeLessThan(tip(s, -lean).front);
    const mid = { ...s, part: 0 };
    expect(tip(mid, 1).y).toBeCloseTo(tip(mid, -1).y, 1);
  });
  it('`fall` chỉ đúng tam giác tóc con', () => {
    const m = sculptMesh(s);
    const [a, b] = m.fall!;
    expect(b - a).toBe(extra(s).length / 3);
    expect(sculptMesh({ ...s, wisps: 0 }).fall).toBeUndefined();
  });
  it('không lấn vào tai', () => {
    // tai ở kinh độ quanh ±95, vĩ độ quanh −11
    const near = extra({ ...s, wisps: 5, wispAt: 85 }).filter(([x, y, z]) => Math.abs(y + 0.2) < 0.15 && Math.abs(Math.atan2(Math.abs(x), z) * 180 / Math.PI - 95) < 4);
    expect(near).toEqual([]);
  });
  it('vật tóc trong `items` giữ `sculpt`', () => {
    const r = parseCharacter({ name: 'toc', pieces: { hair: { src: 'sculpt' } }, items: { buoi: { hair: { src: 'sculpt', sculpt: { style: 'bun', ahoge: 0, wisps: 2 } } } } });
    expect(r.success).toBe(true);
    expect(r.data!.items.buoi.hair?.sculpt).toMatchObject({ style: 'bun', ahoge: 0, wisps: 2 });
  });
});

describe('tóc rủ', () => {
  it('đầu `human`: mặt rủ sau gáy buông thẳng, không kéo vào cổ', () => {
    for (const k of ['shoulder', 'center', 'bob', 'longSide'] as const) {
      const r = parseCharacter({ name: 'rui', head: { form: 'human' }, pieces: { hair: { src: 'sculpt', color: '#2A221E', sculpt: SCULPT_PRESETS[k].sculpt } } });
      expect(r.success).toBe(true);
      const fig = fromCharacter(r.data as unknown as CharacterJson);
      const pos = (hair: string) => {
        let a: ArrayLike<number> = [];
        fig.head.traverse((o) => o.userData.hair === hair && (a = (o as unknown as { geometry: { attributes: { position: { array: ArrayLike<number> } } } }).geometry.attributes.position.array));
        return Array.from({ length: a.length / 3 }, (_, i) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]);
      };
      const shell = pos('shell');
      const R = Math.max(...shell.map((p) => Math.abs(p[0])));
      const back = Math.min(...shell.map((p) => p[2]));
      const nape = pos('hang').filter(([x, y, z]) => Math.abs(x) < 0.1 * R && z < 0 && y < -0.3 * R);
      expect(nape.length, k).toBeGreaterThan(0);
      for (const p of nape) expect(p[2], k).toBeLessThan(back * 0.9);
    }
  });

  it('màu phụ phủ cả mặt rủ của cột có màu phụ', () => {
    const m = sculptMesh(SCULPT_PRESETS.longSide.sculpt, { accent: true });
    expect(m.hangTone).toHaveLength(m.hang.length);
    expect(m.hangTone!.some(Boolean)).toBe(true);
    expect(sculptMesh(SCULPT_PRESETS.longSide.sculpt).hangTone).toBeUndefined();
  });
});

describe('bề mặt tóc', () => {
  const styles = Object.keys(SCULPT_STYLES) as Sculpt['style'][];
  const presetOf = (style: Sculpt['style']): Partial<Sculpt> => Object.values(SCULPT_PRESETS).map((p): Partial<Sculpt> => p.sculpt).find((p) => p.style === style) ?? { style };
  it('vân từng đỉnh song song với tam giác, mọi số hữu hạn', () => {
    for (const style of styles)
      for (const sculpt of [presetOf(style), { ...presetOf(style), length: 1.3, ahoge: 2, wisps: 2 }]) {
        const m = sculptMesh(sculpt);
        for (const k of ['shell', 'spikes', 'hang'] as const) {
          expect(m.flow[k].length, `${style} ${k}`).toBe(m[k].length);
          expect(m.flow[k].every((t) => t.length === 3 && t.every((f) => f.length === 6 && f.every(Number.isFinite))), `${style} ${k}`).toBe(true);
        }
      }
  });
  it('tóc rủ: sợi đi liền từ vỏ xuống mặt rủ', () => {
    const m = sculptMesh(SCULPT_PRESETS.longSide.sculpt);
    const along = m.flow.hang.flat().map((f) => f[4]);
    expect(Math.max(...along)).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(Math.min(...along)).toBeGreaterThanOrEqual(0);
  });
  const hairOf = (hair: Record<string, unknown>) => {
    const r = parseCharacter({ name: 'toc', head: { form: 'human' }, pieces: { hair: { src: 'sculpt', color: '#2A221E', sculpt: SCULPT_PRESETS.neat.sculpt, ...hair } } });
    expect(r.success).toBe(true);
    const meshes: { geometry: { attributes: Record<string, unknown> }; material: { defines?: Record<string, string> } }[] = [];
    fromCharacter(r.data as unknown as CharacterJson).head.traverse((o) => o.userData.hair && o.userData.hair !== 'hat' && meshes.push(o as unknown as (typeof meshes)[number]));
    return meshes;
  };
  it('mặc định có vân sợi: lưới mang `hairFlow`, `hairGrey`, vật liệu `HAIR`', () => {
    const m = hairOf({});
    expect(m.length).toBeGreaterThan(0);
    for (const x of m) {
      expect(x.geometry.attributes.hairFlow).toBeDefined();
      expect(x.geometry.attributes.hairGrey).toBeDefined();
      expect(x.material.defines?.HAIR).toBeDefined();
    }
  });
  it('tắt vân sợi và sợi bạc thì tóc là vỏ trơn một màu', () => {
    for (const x of hairOf({ strands: 0, grey: 0 })) {
      expect(x.geometry.attributes.hairFlow).toBeUndefined();
      expect(x.material.defines?.HAIR).toBeUndefined();
    }
  });
  it('người nền đóng băng giữ vân tóc', () => {
    const r = parseCharacter({ name: 'toc', head: { form: 'human' }, pieces: { hair: { src: 'sculpt', color: '#2A221E', grey: 0.4, sculpt: SCULPT_PRESETS.bun.sculpt } } });
    const g = freeze(fromCharacter(r.data as unknown as CharacterJson));
    const hair = g.children.filter((m) => ((m as unknown as { material: { defines?: Record<string, string> } }).material.defines ?? {}).HAIR !== undefined);
    expect(hair.length).toBeGreaterThan(0);
    for (const m of hair) expect((m as unknown as { geometry: { attributes: Record<string, unknown> } }).geometry.attributes.hairGrey).toBeDefined();
  });
  it('sợi bạc và màu phụ cũ cùng dựng được', () => {
    expect(hairOf({ grey: 0.5, greyColor: '#B9B6B1', greyAt: 'front', accent: '#9A958F' }).every((x) => x.material.defines?.USE_TINT !== undefined)).toBe(true);
  });
  it('trường bề mặt tóc qua zod ở cả `pieces.hair` lẫn vật `items`', () => {
    const r = parseCharacter({ name: 'toc', pieces: { hair: { src: 'sculpt', grey: 0.3, greyAt: 'even', strands: 0 } }, items: { bac: { hair: { src: 'sculpt', grey: 0.8, greyColor: '#CCCCCC' } } } });
    expect(r.success).toBe(true);
    expect(r.data!.pieces.hair).toMatchObject({ grey: 0.3, greyAt: 'even', strands: 0 });
    expect(r.data!.items.bac.hair).toMatchObject({ grey: 0.8, greyColor: '#CCCCCC' });
    expect(parseCharacter({ name: 'toc', pieces: { hair: { src: 'sculpt', grey: 2 } } }).success).toBe(false);
  });
});
