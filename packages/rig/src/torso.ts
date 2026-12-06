import { ShapeUtils, Vector2 } from 'three';
import { armholeAt, torsoSection, VEST, type ArmRoom } from './core/act3';
import { D } from './core/constants';
import type { Garment } from './core/schema';
import {
  COLLAR_INK, COLLAR_LEAN, COLLAR_LINE, curve, TRIM, GARMENT_STYLES, frontSide, garmentOf, humanNeckMin, INNER_COLLAR, NAPE, innerCollarOn, innerCollarShape, innerNeckOf, lerp, lerpAt, lipOf, neckRing, openBreak, profile, RIB_FRONT, SHIRT_COLLAR, spline,
  type Collar, type MarkFill, type P2, type Rig, type SP, type Surface,
} from './core/torso';
import { WrapSchema, type Clip, type Drape, type Necklace, type Shades } from './core/schema';
import { CLIP_BELT, clipSolids, type ClipBody } from './core/clip';
import { apronBandLift } from './core/hem';
import { APRON_LIFT } from './core/constants';
import { drapeSolid, shadesSolids } from './core/drape';
import { necklaceSolids } from './core/jewelry';
import { obiFront, WRAP_LIFT, wrapEdge, wrapParts, type WrapBody } from './core/wrap';
import { openParts } from './core/open';
import { printParts, type PrintPart } from './core/print';
import { bibCovers } from './core/bib';
import { clipHalf, panelParts } from './core/panel';

// Thân áo dựng khối từ bảng kiểu và mặt cắt `profile` của lõi: khối, nét và tấm ở 3D.

export type { ArmRoom, Rig };
type Vec3 = [number, number, number];

/** Thân áo dựng khối ở 3D, hệ nhóm thân của rig (px, gốc ở hông, `y` xuống, `z` ra trước ngực). */
export interface TorsoMesh {
  /** Mặt cắt dọc `[nửa rộng, y]` từ mép trên xuống gấu; tiết diện ngang là ellipse nửa rộng ấy, nửa sâu `depth` cùng hàng */
  profile: P2[];
  /** Nửa bề sâu nửa sau từng hàng của `profile` (`torsoSection`): theo bề rộng, trên ngang ngực lưng đi dốc ngắn từ mép trên */
  depth: number[];
  /** Nửa bề sâu nửa trước từng hàng: từ mép trên dốc dài tới ngang ngực, cộng bụng phệ (`garment.belly`) */
  front: number[];
  /** Nét trên mặt khối, `k` lần nét thân */
  lines: { pts: Vec3[]; k: number; ink?: number }[];
  /**
   * Mảng tô trên mặt khối: điểm 3D và chỉ số tam giác, cạnh không dài quá `FILL_EDGE` px. `decal`: mảng áo
   * (`garment.panels`), vẽ như hình in — không ghi độ sâu, không vào nét bóng dáng của thân, lớp trên vẽ sau theo `lift`.
   * `skin`: mảng da của người mặc đồ, vật liệu da tay trần, ghi độ sâu. `ink`: nét nhạt (`Mark.ink`), hình in màu `fill` pha
   * về màu thân bấy nhiêu. `neck`: da trong miệng cổ, cùng vật liệu ống cổ — chỗ nối với cổ không có nét
   */
  fills: { pts: Vec3[]; tris: number[]; fill: MarkFill; decal?: { lift: number; normals: Vec3[] }; skin?: boolean; ink?: number; neck?: boolean; inner?: true }[];
  dots: { p: Vec3; k: number }[];
  /**
   * Tấm nổi khối (cổ bẻ, viền gân, mũ trùm, dải cổ chéo): lưới cột × hàng, hàng `rims` có nét viền. `neck`: da trong miệng
   * cổ (cổ chéo), dựng như `fills[].neck`
   */
  sheets: { grid: Vec3[][]; rims: number[]; color: MarkFill; line: number; ink?: number; neck?: true; inner?: true; upright?: true }[];
  /**
   * Khối kín (đai, dây buộc, khoá, nút đai): tam giác quấn ra ngoài trong hệ thân `y` xuống. Có `ink` là đồ nhỏ (trang sức):
   * vỏ viền dày bấy nhiêu px, không nét hậu kỳ (`userData.noEdge`)
   */
  solids: { pts: Vec3[]; tris: number[]; color: MarkFill; ink?: number; clip?: true; glow?: true }[];
  /** Hình in bám mặt khối (chữ trên dải cổ, hình in, mặt thẻ tên): lưới cột × hàng và nội dung vẽ lên texture */
  prints: PrintPart[];
}

/** Nét nhạt (`Mark.ink`) nổi bấy nhiêu px: hình in như mảng áo, dưới mảng áo lớp `under` */
const FAINT_LIFT = 0.12;

/** Cạnh tam giác của mảng tô dài nhất bấy nhiêu px: dài hơn thì dây cung cắt xuyên mặt cong của khối */
const FILL_EDGE = 5;

/** Douglas–Peucker trên polygon kín: bỏ đỉnh cách dây cung dưới `tol`, bỏ đỉnh trùng */
function simplify(poly: P2[], tol: number): P2[] {
  const pts = poly.filter((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) > 1e-6;
  });
  if (pts.length < 4) return pts;
  const far = (from: number, to: number) => {
    let [best, at] = [-1, -1];
    const [a, b] = [pts[from], pts[to % pts.length]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = from + 1; i < to; i++) {
      const p = pts[i];
      const d = l > 1e-9 ? Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > best) [best, at] = [d, i];
    }
    return [best, at] as const;
  };
  const keep = new Set<number>([0]);
  const split = (from: number, to: number) => {
    const [d, at] = far(from, to);
    if (at < 0 || d <= tol) return;
    keep.add(at);
    split(from, at);
    split(at, to);
  };
  // điểm xa điểm đầu nhất chia vòng làm hai nửa
  const mid = pts.reduce((m, p, i) => (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > Math.hypot(pts[m][0] - pts[0][0], pts[m][1] - pts[0][1]) ? i : m), 0);
  keep.add(mid);
  split(0, mid);
  split(mid, pts.length);
  return [...keep].sort((a, b) => a - b).map((i) => pts[i]);
}

/** Đồ dựng khối ở socket `neck` bám thân áo: khăn vắt vai màu `color`, kính gài nẹp, dây chuyền */
export interface NeckWear { drape?: Partial<Drape>; shades?: Partial<Shades>; necklace?: Partial<Necklace>; color: string }

/** Da trong miệng cổ: nổi khỏi mặt khối bấy nhiêu px (dưới mép trong viền gân), số hàng mặt bên và số vòng nắp */
const NECK_SKIN = { lift: 0.3, rows: 6 } as const;
const lerp3 = (p: Vec3, q: Vec3, t: number): Vec3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];

/**
 * Đồ giắt trên áo (`pieces.torsoAcc.clips`) và cạp đang mặc dưới thân áo: cạp váy cao hơn hông `rise` px (nhân
 * `rig.height`), tạp dề thì dây cạp cao `band` px, tấm nửa rộng `width`
 */
export interface TorsoWear { clips: Partial<Clip>[]; waist?: { rise: number; apron?: { band: number; width: number } } }

/** Nách khoét gilê nổi khỏi mặt khối bấy nhiêu px, dưới mọi mảng áo (`PANEL_LIFT`) */
const ARMHOLE_LIFT = 0.1;
/** Đáy nách gilê, lần bán kính nắp vai dưới tâm gốc vai: như `VEST.depth` của lõi */
const ARMHOLE_DEPTH = VEST.depth;

/**
 * `arm` có là người `clad`: vát vai `cladSlope`, sườn áo lùi theo `cladProfile`. `neck`: khăn vắt vai, kính gài nẹp
 * (`pieces.neck`), khối kín đè lên thân và nắp vai. `armhole`: màu tay áo của gilê (`arm.vest`), tô nách khoét (`armholeAt`)
 */
export function torsoMesh(raw: Partial<Garment> | undefined, rig: Rig, arm?: ArmRoom, neck?: NeckWear, human?: number, armhole?: string, wear?: TorsoWear): TorsoMesh {
  const g0 = garmentOf(raw, !!arm, rig);
  const def = GARMENT_STYLES[g0.style];
  const pr = profile(g0, rig, rig.stroke / 2);
  // cổ `human` (nửa rộng nhân `human`, `humanNeckWidth`): mặt cắt thân (vai, gốc tay) giữ theo `g.neck` gốc, chỉ viền cổ,
  // cổ áo và cổ sơ mi `inner.collar` nới ra quanh chân cổ (`humanNeckMin`)
  const neckMin = human ? humanNeckMin(human) : undefined;
  const g = neckMin === undefined ? g0 : { ...g0, neck: Math.max(g0.neck, neckMin + (innerCollarOn(g0) ? INNER_COLLAR.inset : 0)) };
  const { pts, back: depth, front } = torsoSection(pr.pts, g, rig.height, arm);
  const aAt = (y: number) => lerpAt(pts, y, 1, 0);
  const deep: P2[] = pts.map(([, y], i) => [depth[i], y]);
  const ahead: P2[] = pts.map(([, y], i) => [front[i], y]);
  const dAt = (y: number) => lerpAt(deep, y, 1, 0);
  const fAt = (y: number) => lerpAt(ahead, y, 1, 0);
  const yOf = (a: number) => lerpAt(pr.upper, a, 0, 1);
  const at = (x: number, y: number, back = false): SP => {
    const lon = Math.asin(Math.max(-1, Math.min(1, x / Math.max(aAt(y), 1e-6)))) / D;
    return [back ? 180 - lon : lon, y];
  };
  const top = (grow = 0) => yOf(g.neck + grow);
  // đầu `human`: hàng cao nhất nửa sau đã sâu tới `NAPE` (`Surface.nape`)
  const deepAt = depth.findIndex((d) => d >= NAPE - 0.05);
  const nape = neckMin === undefined || deepAt < 1 ? undefined : lerp(pts[deepAt - 1][1], pts[deepAt][1], (NAPE - 0.05 - depth[deepAt - 1]) / (depth[deepAt] - depth[deepAt - 1]));
  const surf: Surface = {
    g,
    yC: pr.yC,
    yS: pr.yS,
    yH: pr.yH,
    a: aAt,
    top,
    at,
    depth: (y, back = false) => (back ? dAt : fAt)(y),
    neck: (phi, grow = 0) => neckRing({ g, top, at, nape }, g.neckline ?? def.neckline, phi, grow),
    t: (tt) => pr.yS * (1 - tt),
    ...(neckMin !== undefined && { neckMin }),
    ...(nape !== undefined && { nape }),
  };
  const solid = ([lon, y]: SP): [Vec3, Vec3] => {
    const s = Math.sin(lon * D), c = Math.cos(lon * D), half = c > 0 ? fAt : dAt;
    const a = Math.max(aAt(y), 1e-6), d = Math.max(half(y), 1e-6);
    const p: Vec3 = [a * s, y, d * c];
    const da = (aAt(y + 4) - aAt(y - 4)) / 8, dd = (half(y + 4) - half(y - 4)) / 8;
    // pháp tuyến của ellipse nửa rộng a(y), nửa sâu d(y) (nửa trước, nửa sau riêng): gradient của x²/a² + z²/d²
    const n: Vec3 = [s / a, -(s * s * da) / a - (c * c * dd) / d, c / d];
    const l = Math.hypot(...n) || 1;
    return [p, n.map((v) => v / l) as Vec3];
  };
  const raise = (sp: SP, lift: number, h: number, lean = COLLAR_LEAN): Vec3 => {
    const [p, n] = solid(sp);
    const [x, y, z] = [p[0] + n[0] * lift, p[1] + n[1] * lift - h, p[2] + n[2] * lift];
    return [x, y - lean * ((Math.hypot(z, 8) - z) / 2), z];
  };
  /** Nét và mảng nổi khỏi mặt khối một chút cho khỏi chìm vào ruột */
  const onTorso = (sp: SP, lift = 0.5) => raise(sp, lift, 0, 0);
  const dense = (pts: SP[], closed = false) => {
    const out: SP[] = [];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const [p, q] = [pts[i], pts[(i + 1) % pts.length]];
      const m = Math.max(1, Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])) / 3));
      for (let j = 0; j < m; j++) out.push([p[0] + ((q[0] - p[0]) * j) / m, p[1] + ((q[1] - p[1]) * j) / m]);
    }
    out.push(closed ? pts[0] : pts[pts.length - 1]);
    return out;
  };

  /** Tam giác hoá polygon ở toạ độ mặt rồi chẻ đôi cạnh dài (cạnh chung chẻ một lần cho cả hai bên, không hở) */
  const fillMesh = (poly: SP[], lift = 0.3) => {
    const sp = poly.slice(0, -1);
    const pts = sp.map((p) => onTorso(p, lift));
    let tris = ShapeUtils.triangulateShape(sp.map(([x, y]) => new Vector2(x, y)), []);
    for (let pass = 0; pass < 12; pass++) {
      const mids = new Map<string, number>();
      const mid = (i: number, j: number) => {
        const key = i < j ? `${i} ${j}` : `${j} ${i}`;
        let m = mids.get(key);
        if (m === undefined) {
          const [p, q] = [pts[i], pts[j]];
          m = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > FILL_EDGE ? sp.length : -1;
          if (m >= 0) {
            sp.push([(sp[i][0] + sp[j][0]) / 2, (sp[i][1] + sp[j][1]) / 2]);
            pts.push(onTorso(sp[m], lift));
          }
          mids.set(key, m);
        }
        return m;
      };
      const next: number[][] = [];
      for (const v of tris) {
        const m = [0, 1, 2].map((k) => mid(v[k], v[(k + 1) % 3]));
        const at = (k: number) => k % 3;
        const cut = m.filter((x) => x >= 0).length;
        if (cut === 0) next.push(v);
        else if (cut === 3) next.push([v[0], m[0], m[2]], [m[0], v[1], m[1]], [m[2], m[1], v[2]], [m[0], m[1], m[2]]);
        else if (cut === 1) {
          const k = m.findIndex((x) => x >= 0);
          next.push([v[k], m[k], v[at(k + 2)]], [m[k], v[at(k + 1)], v[at(k + 2)]]);
        } else {
          const k = m.findIndex((x) => x < 0);
          const [a, b] = [m[at(k + 1)], m[at(k + 2)]];
          next.push([a, v[at(k + 2)], b], [v[k], v[at(k + 1)], a], [v[k], a, b]);
        }
      }
      const done = next.length === tris.length;
      tris = next;
      if (done) break;
    }
    return { pts, tris: tris.flat() };
  };

  /**
   * Mảng áo: cắt polygon theo lưới ô cỡ `FILL_EDGE` trên mặt khối rồi tam giác hoá từng ô — sọc dài quanh khối mà tam giác
   * hoá cả polygon thì thành tam giác dài, chẻ mãi mới bám mặt cong
   */
  const rowYs = pts.map(([, y]) => y);
  const gridMesh = (poly: SP[], lift: number) => {
    // bỏ đỉnh gần thẳng hàng (lệch dưới `0.1`): sọc quanh khối còn bốn đỉnh, tam giác hoá ra vài tam giác thay vì hàng trăm mảnh dẹt
    const sp = simplify(poly.slice(0, -1), 0.1);
    if (sp.length < 3) return { pts: [], tris: [], normals: [] };
    const pts: Vec3[] = [];
    const normals: Vec3[] = [];
    const tris: number[] = [];
    // đỉnh chung giữa các ô dùng chung một chỉ số: pháp tuyến đỉnh trơn, không thành bậc thang theo ô
    const ids = new Map<string, number>();
    const id = (p: SP) => {
      const key = `${Math.round(p[0] * 1e3)} ${Math.round(p[1] * 1e3)}`;
      let i = ids.get(key);
      if (i === undefined) {
        ids.set(key, (i = pts.push(onTorso(p, lift)) - 1));
        normals.push(solid(p)[1]);
      }
      return i;
    };
    const step = FILL_EDGE * 0.8;
    // cắt theo ô chỉ đúng với hình lồi: tam giác hoá cả polygon trước, rồi cắt từng tam giác theo ô
    for (const t of ShapeUtils.triangulateShape(sp.map(([x, y]) => new Vector2(x, y)), [])) {
      const tri = t.map((i) => sp[i]);
      const [y0, y1] = [Math.min(...tri.map((p) => p[1])), Math.max(...tri.map((p) => p[1]))];
      // hàng cắt cả ở từng hàng của mặt cắt: góc bo gấu, bo vai đổi bề ngang nhanh, ô thưa thì dây cung chui vào khối
      const cuts = [...new Set([...rowYs.filter((y) => y > y0 && y < y1), ...Array.from({ length: Math.ceil(y1 / step) - Math.floor(y0 / step) + 1 }, (_, k) => (Math.floor(y0 / step) + k) * step)])].sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i++) {
        const ya = cuts[i], yb = cuts[i + 1];
        if (yb <= y0 || ya >= y1) continue;
        const row = clipHalf(clipHalf(tri, (p) => p[1] - ya), (p) => yb - p[1]);
        if (row.length < 3) continue;
        // ô ngang đo theo kinh độ: cỡ `step` px ở chỗ rộng nhất của hàng
        const dl = step / (Math.max(aAt(ya), aAt(yb), 1) * D);
        const [l0, l1] = [Math.min(...row.map((p) => p[0])), Math.max(...row.map((p) => p[0]))];
        for (let j = Math.floor(l0 / dl); j * dl < l1; j++) {
          const cell = clipHalf(clipHalf(row, (p) => p[0] - j * dl), (p) => (j + 1) * dl - p[0]);
          if (cell.length < 3) continue;
          const v = cell.map(id);
          for (let k = 1; k + 1 < v.length; k++) {
            const [a, b, c] = [v[0], v[k], v[k + 1]];
            if (a === b || b === c || a === c) continue;
            // mặt trước quay ra ngoài khối: vật liệu hai mặt lật pháp tuyến theo mặt nhìn thấy
            const [A, B, C] = [pts[a], pts[b], pts[c]];
            const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
            const n = normals[a];
            const side = (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
            // hệ thân `y` xuống, sang three lật `y`: quấn ra ngoài là `side < 0`
            if (side < 0) tris.push(a, b, c);
            else tris.push(a, c, b);
          }
        }
      }
    }
    return { pts, tris, normals };
  };

  const decalOf = (poly: SP[], lift: number) => {
    const { pts, tris, normals } = gridMesh([...poly, poly[0]], lift);
    return { pts, tris, decal: { lift, normals } };
  };
  /** px dọc mặt khối từ đường giữa trước ra kinh độ ở độ cao `y`, và ngược lại */
  const pxOf = ([lon, y]: SP): P2 => [lon * D * Math.max(aAt(y), 1e-6), y];
  const lonOf = ([x, y]: P2): SP => [x / (D * Math.max(aAt(y), 1e-6)), y];
  /** Dải bề ngang `w` px dọc đường `pts`, thon về hai đầu như nét bút */
  const ribbon = (pts: SP[], w: number): SP[] => {
    const q = pts.map(pxOf);
    const side = (s: number) =>
      q.map((p, i) => {
        const [a, b] = [q[Math.max(0, i - 1)], q[Math.min(q.length - 1, i + 1)]];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const h = (s * w * (0.35 + 0.65 * Math.sin((Math.PI * i) / (q.length - 1)))) / 2;
        return lonOf([p[0] - ((b[1] - a[1]) / l) * h, p[1] + ((b[0] - a[0]) / l) * h]);
      });
    return [...side(1), ...side(-1).reverse()];
  };
  const disc = (c: SP, r: number): SP[] => {
    const [x, y] = pxOf(c);
    return curve(10, (u) => lonOf([x + r * Math.cos(2 * Math.PI * u), y + r * Math.sin(2 * Math.PI * u)])).slice(0, -1);
  };

  const out: TorsoMesh = { profile: pts, depth, front, lines: [], fills: [], dots: [], sheets: [], solids: [], prints: [] };
  // nét, chấm, mảng của kiểu dưới yếm bị che: bỏ phần nằm trong yếm
  const bib = g.bib;
  const hidden = ([lon, y]: SP) => {
    if (!bib) return false;
    const up = -y / rig.height;
    if (bib.band && up < bib.waist) return true;
    return Math.abs(lon) < 90 && bibCovers(bib, pxOf([lon, y])[0], up);
  };
  const styleMarks = (g.marks === false ? [] : def.marks(surf)).flatMap((m) => {
    if (!bib) return [m];
    // mảng của kiểu (áo trong, cà vạt, túi) nằm dưới yếm nổi cao hơn chúng; nét, chấm là ống nổi lên qua yếm nên bỏ
    if (m.fill) return [m];
    if (m.dot) return hidden(m.pts[0]) ? [] : [m];
    const runs: SP[][] = [[]];
    for (const p of dense(m.pts, !!m.closed)) {
      if (hidden(p)) runs.push([]);
      else runs[runs.length - 1].push(p);
    }
    return runs.filter((r) => r.length > 1).map((pts) => ({ ...m, pts, closed: false }));
  });
  for (const m of styleMarks) {
    if (m.ink !== undefined && m.ink < 1 && !m.fill) {
      out.fills.push({ ...decalOf(m.dot ? disc(m.pts[0], (m.k * rig.stroke) / 2) : ribbon(dense(m.pts), m.k * rig.stroke), FAINT_LIFT), fill: 'line', ink: m.ink });
      continue;
    }
    if (m.dot) {
      out.dots.push({ p: onTorso(m.pts[0], 0), k: m.k });
      continue;
    }
    const pts = dense(m.pts, m.closed || !!m.fill);
    if (m.fill) out.fills.push({ ...fillMesh(pts, m.lift), fill: m.fill, ...(m.inner && { inner: m.inner }) });
    // viền mảng tô nhạt (`ink`): ống nét pha màu nét về màu áo
    if (m.k > 0) out.lines.push({ pts: pts.map((p) => onTorso(p)), k: m.k, ...(m.ink !== undefined && m.ink < 1 && { ink: m.ink }) });
  }
  // nách khoét của gilê: hai mảng màu tay áo dưới mọi mảng áo, mép là `armholeAt` đo theo bề ngang trên mặt cắt
  if (arm?.vest && armhole) {
    const y1 = arm.at[1] + ARMHOLE_DEPTH * arm.cap;
    const ys: number[] = [];
    for (let y = pts[0][1]; y < y1; y += 1) if (aAt(y) > armholeAt(arm, y, aAt(y))) ys.push(y);
    if (ys.length) {
      ys.push(y1);
      const lon = (y: number) => Math.min(90, at(Math.min(armholeAt(arm, y, aAt(y)), aAt(y)), y)[0]);
      const half: SP[] = [...ys.map((y): SP => [lon(y), y]), ...ys.slice(0, -1).reverse().map((y): SP => [180 - lon(y), y])];
      for (const poly of [half, half.map(([l, y]): SP => [-l, y]).reverse()]) {
        const m = gridMesh([...poly, poly[0]], ARMHOLE_LIFT);
        out.fills.push({ pts: m.pts, tris: m.tris, fill: armhole as MarkFill, decal: { lift: ARMHOLE_LIFT, normals: m.normals } });
      }
    }
  }
  // mảng cùng màu cùng độ nổi gộp một lưới: hoạ tiết là hàng trăm mảnh nhỏ
  const merged = new Map<string, TorsoMesh['fills'][number]>();
  const panels = panelParts(surf, g, rig.height);
  for (const f of panels.fills) {
    // da của người mặc đồ ghi độ sâu và có nét hậu kỳ: lưới kín không khe, khe giữa ô lộ thân áo thành chấm mực
    if (f.fill === 'skin' && arm) {
      const m = fillMesh(f.pts, f.lift);
      // quấn ra ngoài khối như `gridMesh`: lượt pháp tuyến của nét hậu kỳ đọc mặt trước
      for (let i = 0; i < m.tris.length; i += 3) {
        const [A, B, C] = [m.pts[m.tris[i]], m.pts[m.tris[i + 1]], m.pts[m.tris[i + 2]]];
        const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
        if ((u[1] * w[2] - u[2] * w[1]) * A[0] + (u[0] * w[1] - u[1] * w[0]) * A[2] > 0) [m.tris[i + 1], m.tris[i + 2]] = [m.tris[i + 2], m.tris[i + 1]];
      }
      out.fills.push({ ...m, fill: f.fill, skin: true });
      continue;
    }
    const m = gridMesh(f.pts, f.lift);
    const key = `${f.fill} ${f.lift}`;
    const into = merged.get(key);
    if (!into) merged.set(key, { pts: m.pts, tris: m.tris, fill: f.fill, decal: { lift: f.lift, normals: m.normals } });
    else {
      const base = into.pts.length;
      for (const q of m.pts) into.pts.push(q);
      for (const n of m.normals) into.decal!.normals.push(n);
      for (const i of m.tris) into.tris.push(i + base);
    }
  }
  out.fills.push(...merged.values());
  // viền mảng áo pha màu nét về màu áo như nẹp (`TRIM.ink`): túi, mảng áo trong khỏi viền đen dày
  for (const l of panels.lines) out.lines.push({ pts: l.pts.map((p) => onTorso(p, l.lift)), k: l.k, ink: TRIM.ink });

  const NU = 144;
  const NV = 6;
  const sheet = (grid: Vec3[][], rims: number[], color: MarkFill, line: number, ink?: number) =>
    out.sheets.push({ grid, rims: line > 0 ? rims : [], color, line, ...(ink !== undefined && ink < 1 && { ink }) });

  const rib = def.rib;
  if (rib) {
    const [liftIn, liftOut] = rib.lift;
    const ribAt = (phi: number, v: number) => {
      const [i, o] = [surf.neck(phi), surf.neck(phi, rib.width)];
      const back = Math.cos(phi * D) <= 0 ? 1 : Math.sin(phi * D) ** 2;
      return raise(
        [lerp(i[0], o[0], v), lerp(i[1], o[1], v)],
        lerp(liftIn, liftOut, v) * lerp(RIB_FRONT, 1, back),
        rib.stand * back * (1 - v) ** 2,
        (rib.lean ?? COLLAR_LEAN) * (1 - v) ** 2,
      );
    };
    sheet(curve(NU, (u) => curve(NV, (v) => ribAt(360 * u, v))), [0, NV], rib.fill ?? "color", rib.line, COLLAR_INK);
  }

  // miệng cổ của người mặc đồ lộ da: mặt khối từ viền cổ lên đỉnh và nắp đỉnh khối, dưới viền gân, cổ bẻ, áo trong
  if (arm) {
    const ring = curve(NU, (u) => surf.neck(360 * u - 180));
    const yTop = pts[0][1];
    const side = ring.map(([lon, y]) => curve(NECK_SKIN.rows, (v) => raise([lon, lerp(y, yTop, v)], NECK_SKIN.lift, 0, 0)));
    const rim = side.map((col) => col[col.length - 1]);
    const c: Vec3 = [0, Math.min(...rim.map((p) => p[1])), rim.reduce((z, p) => z + p[2], 0) / rim.length];
    const grid = side.map((col, i) => [...col, ...curve(NECK_SKIN.rows, (v) => lerp3(rim[i], c, v)).slice(1)]);
    const rows = grid[0].length;
    const tris: number[] = [];
    for (let i = 0; i < NU; i++)
      for (let j = 0; j + 1 < rows; j++) {
        const [a, b, d, e] = [i * rows + j, (i + 1) * rows + j, (i + 1) * rows + j + 1, i * rows + j + 1];
        tris.push(a, b, d, a, d, e);
      }
    const flat = grid.flat();
    // quấn ra ngoài khối như mảng da của `panels` (hệ thân `y` xuống): đo ở ô giữa ngực, hàng dưới
    const [A, B, C] = [0, rows, rows + 1].map((k) => flat[(NU / 2) * rows + k]);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    if ((u[1] * w[2] - u[2] * w[1]) * A[0] + (u[0] * w[1] - u[1] * w[0]) * A[2] > 0)
      for (let k = 0; k < tris.length; k += 3) [tris[k + 1], tris[k + 2]] = [tris[k + 2], tris[k + 1]];
    out.fills.push({ pts: flat, tris, fill: 'skin', skin: true, neck: true });
  }

  const hood = def.hood;
  if (hood) {
    const drop = hood.drop;
    const nodes: [number, number][] = [
      ...drop.slice(1).map(([p, y]): [number, number] => [-p, y]).reverse(),
      ...drop,
      ...drop.slice(0, -1).map(([p, y]): [number, number] => [360 - p, y]).reverse(),
    ];
    const collarOf = (a: number, d: number): SP => {
      const [sn, c] = [Math.sin(a * D), Math.cos(a * D)];
      const dip = c < 0 ? g.neckBack * -c : g.neckFront * (1 - sn);
      return at(d * g.neck * sn, top() + dip, c < 0);
    };
    const hoodAt = (a: number, d: number, v: number) => {
      const i = collarOf(a, d);
      const [lon] = collarOf(Math.abs(a), a < 0 ? -d : d);
      const o: SP = [lon, top() + spline(nodes, Math.abs(a))];
      const phi = d > 0 ? a : 360 - a;
      const wrap = (l: number) => l + 360 * Math.round((phi - l) / 360);
      const pile = lerp(hood.pile[0], hood.pile[1], Math.sin((a * D) / 2) ** 4);
      return raise(
        [lerp(wrap(i[0]), wrap(o[0]), v), lerp(i[1], o[1], v)],
        lerp(hood.lift[0], hood.lift[1], v) * lerp(RIB_FRONT, 1, Math.cos(a * D) <= 0 ? 1 : Math.sin(a * D) ** 2) +
          pile * 16 * v ** 2 * (1 - v) ** 2,
        0,
        0,
      );
    };
    const HV = 12;
    const span = 360 + 2 * hood.tuck;
    const n = Math.round(span / 2.5);
    sheet(
      curve(n, (u) => {
        const phi = span * u - hood.tuck;
        return curve(HV, (v) => (phi <= 180 ? hoodAt(phi, 1, v) : hoodAt(360 - phi, -1, v)));
      }),
      [0, HV],
      "color",
      hood.line,
    );
  }

  const body: WrapBody = { s: surf, depth: dAt, front: fAt, raise: (sp, lift) => raise(sp, lift, 0, 0), height: rig.height, belly: !!g.belly };
  if (def.wrap) {
    const w = wrapParts(body, WrapSchema.parse(g.wrap ?? {}));
    out.sheets.push(...w.sheets);
    out.solids.push(...w.solids);
    out.prints.push(...w.prints);
  }
  out.prints.push(...printParts(body, g));
  if (g.open) {
    const o = openParts(body, g.inner?.color ?? 'accent', !!def.zip);
    out.sheets.push(...o.sheets);
    out.solids.push(...o.solids);
  }

  if (neck?.drape) {
    const d = drapeSolid({ s: surf, depth: dAt, front: fAt, height: rig.height, ...(arm && { shoulder: { at: arm.at, r: arm.cap } }) }, neck.drape);
    if (d) out.solids.push({ ...d, color: neck.color as MarkFill });
  }
  if (neck?.shades) out.solids.push(...shadesSolids({ s: surf, raise: (sp, lift) => raise(sp, lift, 0, 0) }, neck.shades));
  if (neck?.necklace) out.solids.push(...necklaceSolids({ s: surf, raise: (sp, lift) => raise(sp, lift, 0, 0) }, neck.necklace));
  if (wear?.clips.length) {
    const cb = clipBody(body, def.wrap ? WrapSchema.parse(g.wrap ?? {}) : undefined, wear.waist, aAt, dAt);
    if (g.badge) cb.tags = [{ x: g.badge.x, y: -g.badge.y * rig.height, w: g.badge.width, h: g.badge.height, lift: g.badge.lift }];
    for (const c of wear.clips) out.solids.push(...clipSolids(cb, c));
  }

  /**
   * Cổ bẻ trên miệng cổ của `s`. `hang`: lá cổ nửa sau không trải xuống thân mà rủ dọc chân cổ, mép dừng cao hơn viền cổ
   * `stand − hang` px ở giữa lưng — cổ sơ mi nằm trong chân cổ áo khoác
   */
  const collarSheets = (spec: Collar, s: Surface, up = 0, hang?: number) => {
    const lip = lipOf(s, spec.side, spec.flap);
    const lens = lip.map((q, i) => (i ? Math.hypot(q[0] - lip[i - 1][0], q[1] - lip[i - 1][1]) : 0));
    for (let i = 1; i < lens.length; i++) lens[i] += lens[i - 1];
    const along = (t: number): P2 => {
      const d = t * lens[lens.length - 1];
      let i = 1;
      while (i < lens.length - 1 && lens[i] < d) i++;
      const u = (d - lens[i - 1]) / (lens[i] - lens[i - 1] || 1);
      return [lerp(lip[i - 1][0], lip[i][0], u), lerp(lip[i - 1][1], lip[i][1], u)];
    };
    const frontAt = (phi: number) =>
      Math.cos(phi * D) > 0 ? 1 - Math.asin(Math.abs(Math.sin(phi * D))) / (Math.PI / 2) : undefined;
    const [fx, fy] = spec.flap[spec.tipAt ?? spec.flap.length - 1];
    const tipT = lens[lip.findIndex(([x, y]) => Math.hypot(x - fx, y - fy) < 1e-6)] / lens[lens.length - 1];
    const onAxis = lens[lip.findIndex(([x]) => x < openBreak(s.g) + 1e-6)] / lens[lens.length - 1];
    const tipLift = (phi: number) => {
      const t = frontAt(phi);
      return t === undefined ? 0 : spec.tip * Math.exp(-(((t - tipT) / 0.25) ** 2));
    };
    const outer = (phi: number): SP => {
      const t = frontAt(phi);
      if (t === undefined) {
        const c = Math.cos(phi * D);
        const [l, y] = s.neck(phi);
        return [l, y + (hang === undefined ? spec.side + (spec.band - spec.side) * c * c : spec.side * (1 - c * c))];
      }
      const [x, y] = along(Math.min(t, onAxis));
      const [l] = at(frontSide(phi) * x, y);
      return [l + 360 * Math.round((phi - l) / 360), y];
    };
    const [liftFold, liftEdge] = spec.lift;
    const stand: Vec3[][] = [];
    const leaf: Vec3[][] = [];
    for (let i = 0; i <= NU; i++) {
      const phi = (360 * i) / NU;
      const c = Math.cos(phi * D);
      const h = spec.stand * (c <= 0 ? 1 : lerp(spec.closed ?? 0, 1, Math.abs(Math.sin(phi * D))));
      const rest = hang === undefined || c > 0 ? 0 : Math.max(0, spec.stand - hang) * c * c;
      const inner = s.neck(phi);
      const o = outer(phi);
      // nâng sau gáy (`COLLAR_LEAN`) theo phần dựng: chân cổ và mép lá cổ nằm trên mặt khối, không treo trên vai
      stand.push([0, 1].map((w) => raise(inner, liftFold * w, h * w, COLLAR_LEAN * w)));
      const down = curve(NV, (v) => {
        const rise = rest + (h - rest) * (1 - v) ** 2;
        return raise(
          [lerp(inner[0], o[0], v), lerp(inner[1], o[1], v)],
          lerp(liftFold, liftEdge + tipLift(phi), v),
          rise,
          h > 0 ? (COLLAR_LEAN * rise) / h : 0,
        );
      });
      leaf.push(up > 0 ? popUp(down, solid(inner)[1], phi, up) : down);
    }
    sheet(stand, [], spec.fill ?? "color", spec.line ?? COLLAR_LINE, spec.ink ?? COLLAR_INK);
    sheet(leaf, [0, NV], spec.fill ?? "color", spec.line ?? COLLAR_LINE, spec.ink ?? COLLAR_INK);
  };

  const spec = def.collar?.(surf);
  if (spec) collarSheets(spec, surf, g.collarUp ?? 0);
  // cổ sơ mi dưới áo khoác cổ V, áo chui cổ tròn: miệng cổ, lá cổ màu áo trong
  if (innerCollarOn(g)) {
    const C = INNER_COLLAR;
    const shape = innerCollarShape(g);
    const shirt = innerNeckOf(surf);
    const n0 = out.sheets.length;
    const fill = g.inner?.color ?? 'accent';
    const flap: P2[] = [[shape.point[0], shirt.top() + shape.front + shape.point[1]]];
    if (shape === C.over) {
      // áo chui cổ tròn: lá cổ lật ra ngoài phủ viền gân, rủ quanh gáy như cổ sơ mi mặc riêng
      const O = C.over;
      collarSheets(
        { stand: O.stand, band: O.band, side: O.side, flap, lift: [...O.lift], tip: O.tip, closed: O.closed, fill, line: SHIRT_COLLAR.line, ink: SHIRT_COLLAR.ink },
        shirt,
      );
    } else
      collarSheets(
        {
          stand: C.stand,
          band: 0,
          side: 0,
          flap,
          lift: [...C.lift],
          tip: C.tip,
          closed: shape.closed,
          fill,
          // ống viền mép: lá cổ cùng màu sơ mi bên dưới, nét hậu kỳ không vẽ chỗ giáp cùng vật liệu
          line: C.line,
          ink: C.ink,
        },
        shirt,
        0,
        C.fall,
      );
    for (const sh of out.sheets.slice(n0)) sh.inner = true;
  }
  return out;
}

/**
 * Lá cổ dựng hẳn lên chếch ra ngoài theo pháp tuyến ngang của mặt khối ở chân cổ: bấy nhiêu phần ở sau gáy, tới phần thứ
 * hai ở giữa ngực — hai mũi cổ xoè ra hai bên cằm thay vì đâm lên
 */
export const COLLAR_POP_FLARE = [0.25, 1.5] as const;

/**
 * Lá cổ gập `down` (hàng `0` ở nếp gập) dựng lên phần `w` quanh nếp gập, ở góc `phi` quanh trục cổ: mỗi điểm giữ khoảng
 * cách tới nếp gập, hướng từ hướng gập xuống sang hướng dựng — lên trên, chếch ra ngoài theo pháp tuyến `n` của mặt khối
 */
function popUp(down: Vec3[], n: Vec3, phi: number, w: number): Vec3[] {
  const F = down[0];
  const l = Math.hypot(n[0], n[2]) || 1;
  const c = Math.max(0, Math.cos(phi * D));
  const out = lerp(COLLAR_POP_FLARE[0], COLLAR_POP_FLARE[1], c * c * (3 - 2 * c));
  const rise: Vec3 = [(n[0] / l) * out, -1, (n[2] / l) * out];
  const k = Math.hypot(...rise);
  return down.map((p, j) => {
    if (!j) return p;
    const d = [p[0] - F[0], p[1] - F[1], p[2] - F[2]];
    const len = Math.hypot(...d);
    const dir = [0, 1, 2].map((i) => lerp(d[i] / (len || 1), rise[i] / k, w));
    const m = len / (Math.hypot(...dir) || 1);
    return [F[0] + dir[0] * m, F[1] + dir[1] * m, F[2] + dir[2] * m];
  });
}

/** Váy dựng khối (`SkirtSchema` của rig): nón cụt tiết diện ellipse treo ở hông */

/**
 * Mốc thân cho đồ giắt (`clipSolids`) trên khối thân `b`: đai, dây cạp tạp dề, cạp, mép vạt áo khoác mở, dải cổ và lớp
 * dải cổ nổi của áo `wrap`. `aAt`, `dAt`: nửa rộng, nửa sâu sau của khối như dây cạp tạp dề đo (`apronTie`)
 */
function clipBody(b: WrapBody, w: ReturnType<typeof WrapSchema.parse> | undefined, waist: TorsoWear['waist'], aAt: (y: number) => number, dAt: (y: number) => number): ClipBody {
  const { s } = b, h = b.height;
  const belt = -(waist?.rise ?? CLIP_BELT) * h;
  let apron: ClipBody['apron'];
  if (waist?.apron) {
    const { band, width } = waist.apron;
    const [aW, dW] = [aAt(belt) + 0.5, dAt(belt) + 0.5];
    const W = Math.min(width, 0.97 * (aW + APRON_LIFT));
    // mặt trong của dây cạp, chỗ tấm tạp dề buông xuống: góc quanh thân dò lại một lần theo độ nổi
    const front = (x: number) => {
      let p = Math.asin(Math.max(-1, Math.min(1, x / aW)));
      p = Math.asin(Math.max(-1, Math.min(1, x / (aW + apronBandLift(aW, W, p)))));
      return (dW + apronBandLift(aW, W, p)) * Math.cos(p);
    };
    apron = { top: belt - band / 2, front, round: 0 };
  }
  const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  /** Dải rộng `width` từ mép `edge` (hình phẳng) về phía `+x`: nổi `WRAP_LIFT[0]` trong dải, mép vát một px */
  const strip = (x: number, y: number, edge: (y: number) => number, width: number) => {
    const slope = edge(y + 0.5) - edge(y - 0.5);
    const d = x - edge(y), wd = width * Math.hypot(1, slope);
    return WRAP_LIFT[0] * smooth(-1, 0, d) * (1 - smooth(wd, wd + 1, d));
  };
  if (w?.open) {
    const E = wrapEdge(s, -w.open.gap / 2);
    return {
      s, raise: b.raise, height: h, apron, belt,
      flap: (y) => E.x(y) + w.band,
      collar: (y) => E.x(y) + w.band,
      layer: (x, y) => (y < E.top ? 0 : Math.max(strip(x, y, E.x, w.band), strip(-x, y, E.x, w.band))),
      ...(w.obi && { obi: obiFront(b, w.obi) }),
    };
  }
  if (w) {
    const e = wrapEdge(s, w.overlap), width = w.under + w.band;
    return {
      s, raise: b.raise, height: h, apron, belt,
      collar: (y) => e.x(y) + width,
      // vạt dưới chỉ lộ dải cổ trên chỗ giao
      layer: (x, y) => (y < e.top ? 0 : Math.max(strip(x, y, e.x, width), y < e.cross ? strip(-x, y, e.x, width) : 0)),
      ...(w.obi && { obi: obiFront(b, w.obi) }),
    };
  }
  return {
    s, raise: b.raise, height: h, apron, belt,
    ...(s.g.open && { flap: () => s.g.open! / 2 }),
    collar: () => s.g.neck + 1,
    layer: () => 0,
  };
}
