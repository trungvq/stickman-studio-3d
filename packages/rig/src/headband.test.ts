import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HEADBAND_END, headbandMesh } from './core/headband';
import { defaultCharacter, parseCharacter } from './core/schema';
import { fromCharacter, R, type CharacterJson, type Figure } from './stickman';
import type { Vec3 } from './core/sphere';

vi.setConfig({ testTimeout: 60_000 });

// Băng đô: mặc định không có, bám mặt ngoài tóc (không lún, không lơ lửng), kiểu tóc nào cũng mang được

type Char = ReturnType<typeof defaultCharacter>;
const figure = (style: string | null, headband?: object): Figure => {
  const c: Char = defaultCharacter();
  c.head.form = 'human';
  if (style) c.pieces.hair = { ...c.pieces.hair, src: 'sculpt', sculpt: { style } as never };
  if (headband) c.pieces.headAcc = { ...c.pieces.headAcc, src: 'sculpt', headband: headband as never };
  return fromCharacter(c as unknown as CharacterJson);
};

/** Tam giác của các lưới khớp `pick` trên đầu, đổi về hệ sọ đơn vị */
const unitTris = (f: Figure, pick: (m: THREE.Mesh) => boolean): Vec3[][] => {
  const out: Vec3[][] = [];
  f.head.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !pick(o)) return;
    const g = o.geometry as THREE.BufferGeometry;
    const p = g.getAttribute('position');
    const at = (i: number): Vec3 => [p.getX(i) / R.head, p.getY(i) / (R.head * 1.04), p.getZ(i) / (R.head * 0.98)];
    const idx = g.getIndex();
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i += 3) out.push([0, 1, 2].map((k) => at(idx ? idx.getX(i + k) : i + k)));
  });
  return out;
};
const bandOf = (f: Figure) => unitTris(f, (m) => !!m.userData.headband);
const hairOf = (f: Figure) => unitTris(f, (m) => !!m.userData.hair);

/** Tia từ tâm sọ theo `d` (đơn vị) cắt tam giác ở khoảng bao xa; không cắt là `-1` */
function hit(d: Vec3, [a, b, c]: Vec3[]) {
  const e1 = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const e2 = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const dv = new THREE.Vector3(...d);
  const p = new THREE.Vector3().crossVectors(dv, e2);
  const det = e1.dot(p);
  if (Math.abs(det) < 1e-12) return -1;
  const s = new THREE.Vector3(-a[0], -a[1], -a[2]);
  const u = s.dot(p) / det;
  if (u < 0 || u > 1) return -1;
  const q = new THREE.Vector3().crossVectors(s, e1);
  const v = dv.dot(q) / det;
  if (v < 0 || u + v > 1) return -1;
  return e2.dot(q) / det;
}
const top = (hair: Vec3[][], d: Vec3) => hair.reduce((r, t) => Math.max(r, hit(d, t)), 0);

/** Đỉnh băng ở quãng giữa cung (bỏ hai đầu thu nhỏ chìm vào tóc) */
const middle = (band: Vec3[][]) => {
  const seen = new Map<string, Vec3>();
  for (const t of band)
    for (const p of t) {
      const r = Math.hypot(...p);
      if (Math.asin(Math.abs(p[1]) / r) > ((HEADBAND_END + 16) * Math.PI) / 180 && p[1] > 0) seen.set(p.join(' '), p);
    }
  return [...seen.values()];
};

describe('băng đô', () => {
  it('đọc được trường, mặc định như schema', () => {
    const c = defaultCharacter();
    expect(parseCharacter(c).data?.pieces.headAcc.headband).toBeUndefined();
    c.pieces.headAcc = { ...c.pieces.headAcc, src: 'sculpt', headband: { color: '#A99BCB' } as never };
    expect(parseCharacter(c).data?.pieces.headAcc.headband).toEqual({ color: '#A99BCB', width: 0.14, thick: 0.05, at: -20 });
  });

  it('không khai thì không có; khai thì thêm đúng một lưới băng, không cắm trâm mặc định', () => {
    const plain = figure('bob');
    expect(bandOf(plain)).toHaveLength(0);
    const banded = figure('bob', {});
    expect(banded.head.children.length).toBe(plain.head.children.length + 1);
    let n = 0;
    banded.head.traverse((o) => (n += o.userData.headband ? 1 : 0));
    expect(n).toBe(1);
  });

  for (const style of ['bob', 'bun', 'centerBob'])
    it(`nằm trên mặt ngoài tóc \`${style}\`: không lún, không lơ lửng`, () => {
      const f = figure(style, {});
      const hair = hairOf(f);
      const pts = middle(bandOf(f));
      expect(pts.length).toBeGreaterThan(100);
      let sunk = 0,
        gap = Infinity;
      for (const p of pts) {
        const r = Math.hypot(...p);
        const h = top(hair, p.map((v) => v / r) as Vec3);
        sunk = Math.max(sunk, h - r);
        gap = Math.min(gap, r - h);
      }
      expect(sunk, 'lún vào tóc').toBeLessThan(0.02);
      expect(gap, 'chỗ sát tóc nhất').toBeLessThan(0.03);
    });

  it('không có tóc thì nằm trên sọ, `at` nghiêng mặt băng, `width` `thick` đổi cỡ', () => {
    const band = (b: object) => headbandMesh(b, [], false).flat();
    const r = band({}).map((p) => Math.hypot(...p));
    expect(Math.max(...r)).toBeLessThan(1 + 0.006 + 0.05 + 1e-6);
    // điểm cao nhất của cung lệch ra trước (`z > 0`) khi `at` âm, ra sau khi dương
    const crest = (at: number) => band({ at }).reduce((a, p) => (p[1] > a[1] ? p : a));
    expect(crest(-30)[2]).toBeGreaterThan(0.3);
    expect(crest(30)[2]).toBeLessThan(-0.3);
    const span = (b: object) => {
      const z = band(b).filter((p) => p[1] > 0.95).map((p) => p[2]);
      return Math.max(...z) - Math.min(...z);
    };
    expect(span({ at: 0, width: 0.3 })).toBeGreaterThan(span({ at: 0 }) * 1.8);
    expect(Math.max(...band({ thick: 0.12 }).map((p) => Math.hypot(...p)))).toBeGreaterThan(1.1);
  });
});
