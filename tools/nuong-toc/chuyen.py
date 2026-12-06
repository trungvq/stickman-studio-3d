# Bước Blender của `tools/nuong-toc.mjs`: đọc lưới tóc mẫu và đầu ma-nơ-canh, tách dải tóc theo đảo UV, căn đầu mẫu vào sọ
# rig, chuyển mép từng dải sang sọ đơn vị (giữ hướng từ tâm sọ và độ cao trên mặt đầu mẫu). Mẫu dạng khối (`lane` > 0):
# mỗi đảo UV là một tấm, cắt lớp theo khoảng cách trắc địa từ ngôi rồi chia làn rộng `lane` thành lọn. Xem README § Nướng tóc.
# blender -b --factory-startup -P chuyen.py -- <mẫu> <skull.json> <out.json> <tóc> <đầu> <crop|auto> <klat> <mirror 0|1>
#   <rest 0|1> <lane> <crown> <floor|none> <tuck>
import bpy, bmesh, sys, json, math, heapq
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, skull, out, HAIR, HEAD, CROP, KLAT, MIRROR, REST, LANE, CROWN, FLOOR, TUCK = sys.argv[sys.argv.index("--") + 1:]
CROWN = float(CROWN)
FLOOR = None if FLOOR == "none" else float(FLOOR)
TUCK = float(TUCK)
KLAT = float(KLAT)
MIRROR = MIRROR == "1"
LANE = float(LANE)

# ---- đọc mẫu
ext = src.lower().rsplit(".", 1)[-1]
if ext == "blend":
    bpy.ops.wm.open_mainfile(filepath=src, use_scripts=False)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    {"fbx": lambda: bpy.ops.import_scene.fbx(filepath=src),
     "glb": lambda: bpy.ops.import_scene.gltf(filepath=src),
     "gltf": lambda: bpy.ops.import_scene.gltf(filepath=src),
     "obj": lambda: bpy.ops.wm.obj_import(filepath=src)}[ext]()


def find(name):
    obs = [o for o in bpy.data.objects if o.type == "MESH"]
    hit = [o for o in obs if o.name == name] or [o for o in obs if o.name.startswith(name)]
    if not hit:
        sys.exit(f"không có lưới '{name}'; lưới trong mẫu: {', '.join(o.name for o in obs)}")
    return hit[0]


# tư thế nghỉ: lưới gắn armature đọc ở tư thế dựng (đầu thẳng), bỏ vỏ viền Solidify của tóc và đầu
if REST == "1":
    for a in bpy.data.armatures:
        a.pose_position = "REST"
    for o in (find(HAIR), find(HEAD)):
        for m in o.modifiers:
            if m.type == "SOLIDIFY":
                m.show_viewport = False
dg = bpy.context.evaluated_depsgraph_get()


def mesh_of(o):
    """Lưới đã áp modifier, toạ độ thế giới"""
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    me.transform(o.matrix_world)
    return me


# Blender (z lên, mặt mẫu nhìn −y) → hệ đầu rig (y lên, z ra trước mặt); `mirror` đổi bên ngôi
def bl2t(P):
    P = np.asarray(P, float)
    return np.c_[-P[:, 0] if MIRROR else P[:, 0], P[:, 2], -P[:, 1]]


me = mesh_of(find(HEAD))
D = bl2t([v.co[:] for v in me.vertices])
Fd = []
for p in me.polygons:
    vs = list(p.vertices)
    Fd += [[vs[0], vs[k], vs[k + 1]] for k in range(1, len(vs) - 1)]
Fd = np.array(Fd)

me = mesh_of(find(HAIR))
H = bl2t([v.co[:] for v in me.vertices])
bm = bmesh.new()
bm.from_mesh(me)
bm.faces.ensure_lookup_table()
uvl = bm.loops.layers.uv.active
if uvl is None:
    sys.exit("lưới tóc không có UV: cần UV chạy dọc từng dải")

# ---- đảo UV: hai mặt nối nhau qua cạnh có cùng UV hai đầu
key = lambda l: tuple(np.round(l[uvl].uv, 5))
par = list(range(len(bm.faces)))


def root(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


for e in bm.edges:
    ls = list(e.link_loops)
    for i in range(len(ls)):
        for j in range(i + 1, len(ls)):
            a, b = ls[i], ls[j]
            if key(a) == key(b.link_loop_next) and key(a.link_loop_next) == key(b):
                par[root(a.face.index)] = root(b.face.index)
islands, isl_faces = {}, {}
for f in bm.faces:
    isl_faces.setdefault(root(f.index), []).append(f.index)
    isl = islands.setdefault(root(f.index), {})
    for l in f.loops:
        isl[l.vert.index] = tuple(l[uvl].uv)

# ---- căn đầu mẫu vào sọ rig (hệ đầu, bỏ `R.head`): cầu khớp phần sọ trên, rồi ICP theo góc cúi và tỉ lệ
K = json.load(open(skull))
SK = np.array(K["SKULL3"])
KP = np.array(K["pts"]) * SK


def fit_sphere(P):
    A = np.c_[2 * P, np.ones(len(P))]
    b = (P ** 2).sum(1)
    x = np.linalg.lstsq(A, b, rcond=None)[0]
    c = x[:3]
    return c, math.sqrt(x[3] + c @ c)


def cranium(P, frac=0.42):
    top = P[:, 1].max()
    h = top - P[:, 1].min()
    zf = P[:, 2].max()
    depth = zf - P[:, 2].min()
    return P[(P[:, 1] > top - frac * h) & (P[:, 2] < zf - 0.25 * depth)]


def neck_crop(P):
    """Khúc đầu tính từ đỉnh tới cổ: lát ngang hẹp nhất dưới chỗ đầu rộng nhất"""
    top, low = P[:, 1].max(), P[:, 1].min()
    n = 60
    ys = top - (top - low) * (np.arange(n) + 0.5) / n
    band = (top - low) / n
    w = np.array([np.ptp(P[np.abs(P[:, 1] - y) < band, 0]) if (np.abs(P[:, 1] - y) < band).sum() > 2 else np.nan for y in ys])
    k = int(np.nanargmax(w[: n // 2]))
    # đi xuống tới khi bề ngang nở quá chỗ rộng nhất của đầu (vai); cổ là lát hẹp nhất trong quãng ấy
    j = k
    while j + 1 < n and not (w[j + 1] > w[k]):
        j += 1
    seg = w[k:j + 1]
    return top - ys[k + int(np.nanargmin(seg))]


crop = neck_crop(D) if CROP == "auto" else float(CROP)
Dh = D[D[:, 1] > D[:, 1].max() - crop]
cd, rd = fit_sphere(cranium(Dh))
ck, rk = fit_sphere(cranium(KP[KP[:, 1] > -0.2]))


def Rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


srcP = cranium(Dh)
tgt = cranium(KP[KP[:, 1] > -0.2], 0.55)
s, t, a = rk / rd, ck - (rk / rd) * cd, 0.0
for _ in range(30):
    res = []
    for ang in np.radians(np.arange(-15, 15.1, 1)):
        P = (srcP @ Rx(ang).T) * s + t
        nn = tgt[((P[:, None, :] - tgt[None]) ** 2).sum(-1).argmin(1)]
        Q = srcP @ Rx(ang).T
        qm, nm = Q.mean(0), nn.mean(0)
        ss = ((Q - qm) * (nn - nm)).sum() / ((Q - qm) ** 2).sum()
        tt = nm - ss * qm
        res.append((math.sqrt((((Q * ss + tt) - nn) ** 2).sum(1).mean()), ang, ss, tt))
    e, a, s, t = min(res, key=lambda r: r[0])
M = lambda P: ((P @ Rx(a).T) * s + t) / SK
Du, Hu = M(D), M(H)

# ---- chuyển: hướng từ tâm sọ, độ cao trên mặt đầu mẫu; độ từ đỉnh giãn `klat`
bvh = BVHTree.FromPolygons([Vector(p) for p in Du], [list(map(int, f)) for f in Fd])


def to_unit(X):
    """Điểm hệ đầu mẫu (đã căn) → sọ đơn vị; kèm số tia trượt đầu mẫu"""
    r = np.linalg.norm(X, axis=1)
    d = X / r[:, None]
    hit = np.array([(bvh.ray_cast(Vector((0, 0, 0)), Vector(x))[3] or np.nan) for x in d])
    h = r - np.nan_to_num(hit, nan=1.0)
    # `crown`: độ cao trên mặt đầu mẫu nhân bấy nhiêu từ vĩ độ 50° lên, nhạt dần về 1 ở 10°
    u = np.clip((np.degrees(np.arcsin(np.clip(d[:, 1], -1, 1))) - 10) / 40, 0, 1)
    h = h * (1 - (1 - CROWN) * u * u * (3 - 2 * u))
    th = np.minimum(np.pi, np.arccos(np.clip(d[:, 1], -1, 1)) * KLAT)
    hz = np.hypot(d[:, 0], d[:, 2])
    hz = np.where(hz < 1e-9, 1, hz)
    d2 = np.c_[d[:, 0] / hz * np.sin(th), np.cos(th), d[:, 2] / hz * np.sin(th)]
    return d2 * (1 + h[:, None]), int(np.isnan(hit).sum())


P, miss = to_unit(Hu)


# ---- dải: trục dọc là trục UV nhiều giá trị hơn; mỗi giá trị dọc là một hàng, hai đỉnh ngoài cùng theo chiều ngang là hai
# mép của hàng (hàng một đỉnh là mũi). Ghép mép theo cả dải thì dải hình quạt, UV cong ra bề ngang sai
def flat_cards():
    cards, skipped = [], 0
    for isl in islands.values():
        vs = np.array(list(isl))
        U = np.array([isl[v] for v in vs])
        along = 0 if len(np.unique(U[:, 0].round(4))) >= len(np.unique(U[:, 1].round(4))) else 1
        key_ = U[:, along].round(4)
        rows = [vs[key_ == x] for x in np.unique(key_)]
        if len(rows) >= 2 and sum(len(r) < 2 for r in rows) <= 1:
            edge = []
            for r in rows:
                across = np.array([isl[int(v)][1 - along] for v in r])
                edge.append((int(r[across.argmin()]), int(r[across.argmax()])))
            cards.append((along, edge))
            continue
        # UV dải xiên (hai mép lệch nhau theo chiều dọc): hàng toàn một đỉnh. Lấy hai cột ngoài cùng theo chiều ngang làm hai
        # mép, xếp theo chiều dọc, ghép đỉnh theo thứ tự (cột lệch số đỉnh thì ghép theo tỉ lệ)
        col = U[:, 1 - along].round(4)
        lo, hi = vs[col == col.min()], vs[col == col.max()]
        if col.min() == col.max() or min(len(lo), len(hi)) < 2:
            skipped += 1
            continue
        lo, hi = (c[np.argsort([isl[int(v)][along] for v in c])] for c in (lo, hi))
        n = max(len(lo), len(hi))
        pick = lambda c, i: int(c[round(i * (len(c) - 1) / (n - 1))])
        cards.append((along, [(pick(lo, i), pick(hi, i)) for i in range(n)]))

    # chân lọn: cả bộ chung một chiều UV theo đa số "đầu cao hơn là chân" (mỗi trục UV một phiếu riêng). Xét riêng từng dải thì
    # lọn mái cong móc xuống trán bị lật: ngọn nằm thấp hơn mà sát da hơn chân
    vote = {0: 0, 1: 0}
    for along, edge in cards:
        vote[along] += 1 if Hu[list(edge[0]), 1].mean() > Hu[list(edge[-1]), 1].mean() else -1
    agree = sum(abs(v) for v in vote.values()) / max(1, len(cards))
    cards = [[[P[x].round(5).tolist(), P[y].round(5).tolist()] for x, y in (edge if vote[along] > 0 else edge[::-1])]
             for along, edge in cards]
    return cards, skipped, f"{len(cards)} dải ({skipped} đảo UV không ra dải), chiều chân lọn đồng thuận {agree:.0%}"


# ---- mẫu khối: mỗi đảo UV là một tấm (mặt ngoài khối tóc, lọn tách ngón ở đuôi). Khoảng cách trắc địa trên tấm tính từ
# chỗ gần ngôi nhất; lát tấm theo từng mức thành các đoạn cắt ngang, mỗi đoạn chia làn rộng chừng `LANE`. Làn đi tiếp xuống
# mức sau trong cùng mảnh tấm nối giữa hai mức; đoạn hẹp thì bớt làn (ngọn), rộng thì tách làn mới từ hàng trước của làn bên
# cạnh (chân nằm trong lọn cũ, không lộ đầu cụt); ngón tách ra thì làn theo ngón gần nhất nên đuôi so le theo mẫu
PART_LAT, ROOT_TOL, NARROW, WIDE, THIN, RELAX, SMOOTH = math.radians(35), 0.05, 0.5, 1.8, 0.4, 0.35, 3


def flatten(pts, closed):
    """Đoạn cắt mỏng (vòng quanh một lọn dạng ống, hay chữ U gập) → đường giữa hở theo trục dài"""
    c = pts.mean(0)
    ax = np.linalg.svd(pts - c, full_matrices=False)[2]
    p1, p2 = (pts - c) @ ax[0], (pts - c) @ ax[1]
    L = np.linalg.norm(np.diff(pts, axis=0), axis=1).sum()
    if np.ptp(p2) > THIN * LANE or (not closed and L < 1.3 * np.ptp(p1)):
        return pts, closed
    k = max(2, int(np.ptp(p1) / (LANE / 8)))
    at = np.minimum(((p1 - p1.min()) / max(np.ptp(p1), 1e-9) * k).astype(int), k - 1)
    mid = [pts[at == i].mean(0) for i in range(k) if (at == i).any()]
    return (np.array(mid), False) if len(mid) >= 2 else (pts, closed)


def mass_cards():
    STEP = LANE / 6
    out_rows, sheets = [], 0
    for fl in isl_faces.values():
        tris = []
        for fi in fl:
            vs = [v.index for v in bm.faces[fi].verts]
            tris += [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]
        vids = sorted({v for t in tris for v in t})
        X = Hu
        # chân của tấm: đỉnh gần ngôi giữa (mặt x = 0 trên vĩ độ PART_LAT) nhất
        dv = X[vids] / np.linalg.norm(X[vids], axis=1)[:, None]
        psi = np.arcsin(np.abs(dv[:, 0])) + np.maximum(0, PART_LAT - np.arcsin(np.clip(dv[:, 1], -1, 1)))
        adj = {}
        for t in tris:
            for i in range(3):
                u, w = t[i], t[(i + 1) % 3]
                L = float(np.linalg.norm(X[u] - X[w]))
                adj.setdefault(u, {})[w] = L
                adj.setdefault(w, {})[u] = L
        g = {v: math.inf for v in vids}
        heap = [(0.0, v) for v, p in zip(vids, psi) if p <= psi.min() + ROOT_TOL]
        for _, v in heap:
            g[v] = 0.0
        heapq.heapify(heap)
        while heap:
            dist, v = heapq.heappop(heap)
            if dist > g[v]:
                continue
            for w, L in adj[v].items():
                if dist + L < g[w]:
                    g[w] = dist + L
                    heapq.heappush(heap, (dist + L, w))
        gmax = max(g.values())
        if gmax < 2 * STEP:
            continue
        sheets += 1
        tg = [(min(g[a] for a in t), max(g[a] for a in t)) for t in tris]

        def cut(phi):
            """Đoạn cắt ngang ở mức `phi`: [(điểm, kín?, tam giác)]"""
            node, link, tri_of = {}, {}, {}
            for ti, t in enumerate(tris):
                if not (tg[ti][0] < phi <= tg[ti][1]):
                    continue
                cr = []
                for i in range(3):
                    u, w = t[i], t[(i + 1) % 3]
                    gu, gw = g[u] - phi, g[w] - phi
                    if (gu < 0) != (gw < 0):
                        k = (min(u, w), max(u, w))
                        if k not in node:
                            node[k] = X[u] + (X[w] - X[u]) * (gu / (gu - gw))
                        cr.append(k)
                if len(cr) == 2:
                    link.setdefault(cr[0], []).append(cr[1])
                    link.setdefault(cr[1], []).append(cr[0])
                    tri_of.setdefault(cr[0], set()).add(ti)
                    tri_of.setdefault(cr[1], set()).add(ti)
            seen, comps = set(), []
            for s0 in sorted(link, key=lambda k: len(link[k])):
                if s0 in seen:
                    continue
                path, cur = [s0], s0
                seen.add(s0)
                while True:
                    nxt = [k for k in link[cur] if k not in seen]
                    if not nxt:
                        break
                    cur = nxt[0]
                    seen.add(cur)
                    path.append(cur)
                closed = len(path) > 2 and s0 in link[path[-1]]
                pts = np.array([node[k] for k in path] + ([node[path[0]]] if closed else []))
                comps.append((*flatten(pts, closed), set().union(*(tri_of[k] for k in path))))
            return comps

        def band(lo, hi):
            """Mảnh của tấm giữa hai mức: tam giác → số mảnh"""
            inb = [ti for ti in range(len(tris)) if tg[ti][0] <= hi and tg[ti][1] >= lo]
            par_ = {ti: ti for ti in inb}

            def rt(x):
                while par_[x] != x:
                    par_[x] = par_[par_[x]]
                    x = par_[x]
                return x

            by_edge = {}
            for ti in inb:
                t = tris[ti]
                for i in range(3):
                    k = (min(t[i], t[(i + 1) % 3]), max(t[i], t[(i + 1) % 3]))
                    if k in by_edge:
                        par_[rt(ti)] = rt(by_edge[k])
                    else:
                        by_edge[k] = ti
            return {ti: rt(ti) for ti in inb}

        def walker(pts, closed):
            sl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
            L = sl[-1]

            def at(x):
                x = x % L if closed else min(max(x, 0), L)
                j = min(max(int(np.searchsorted(sl, x)) - 1, 0), len(pts) - 2)
                u = (x - sl[j]) / max(1e-12, sl[j + 1] - sl[j])
                return pts[j] + (pts[j + 1] - pts[j]) * u

            def near(c):
                seg = pts[1:] - pts[:-1]
                ln2 = np.maximum((seg ** 2).sum(1), 1e-18)
                u = np.clip(((c - pts[:-1]) * seg).sum(1) / ln2, 0, 1)
                q = pts[:-1] + seg * u[:, None]
                dd = np.linalg.norm(q - c, axis=1)
                j = int(dd.argmin())
                return dd[j], sl[j] + u[j] * (sl[j + 1] - sl[j])

            return L, at, near

        lanes = []  # {"rows": [(tâm, nửa ngang)], "on": bool, "root": bool}
        prev = None  # [(walker, comp, [làn])]
        n_lv = int(gmax / STEP)
        for j in range(n_lv):
            phi = (j + 0.5) * STEP
            comps = [c for c in cut(phi) if len(c[0]) >= 2]
            cur = [(walker(c[0], c[1]), c, []) for c in comps]
            cur = [x for x in cur if x[0][0] > 1e-6]
            if prev is not None:
                bmap = band(phi - STEP, phi)
                bid = lambda c: bmap[next(iter(c[2]))]
                for (wk, comp, held) in prev:
                    b0 = bid(comp)
                    for lane in held:
                        c = lane["rows"][-1][0]
                        cand = [(x[0][2](c), k) for k, x in enumerate(cur) if bid(x[1]) == b0]
                        if not cand:
                            lane["on"] = False
                            continue
                        (dd, sv), k = min(cand, key=lambda z: z[0][0])
                        cur[k][2].append((sv, lane))
            for (L, at, near), comp, held in cur:
                closed = comp[1]
                if not held:
                    if L < 0.3 * LANE:
                        continue
                    # mảnh chưa có làn: làn mới, chân tựa vào hàng cuối của làn gần nhất ở mức trước
                    n = max(1, round(L / LANE))
                    for k in range(n):
                        c = at((k + 0.5) * L / n)
                        lane = {"rows": [], "on": True, "root": j == 0}
                        if prev:
                            last = [h for (_, _, hh) in prev for h in hh if h["rows"]]
                            if last:
                                par0 = min(last, key=lambda h: np.linalg.norm(h["rows"][-1][0] - c))
                                if np.linalg.norm(par0["rows"][-1][0] - c) < 2 * LANE:
                                    lane["rows"].append((par0["rows"][-1][0], par0["rows"][-1][1] * 0.5))
                        lanes.append(lane)
                        held.append((k * L / n, lane))
                held.sort(key=lambda z: z[0])
                n = len(held)
                m = max(1, int(L / (LANE * NARROW)))
                if m < n:
                    drop = {int((k + 0.5) * n / (n - m)) for k in range(n - m)}
                    for k in drop:
                        held[k][1]["on"] = False
                    held[:] = [h for k, h in enumerate(held) if k not in drop]
                    n = len(held)
                while L / n > LANE * WIDE:
                    # tách: làn mới nằm cạnh làn ở giữa, chân từ hàng trước của làn ấy
                    k = n // 2
                    par0 = held[k][1]
                    lane = {"rows": [(r[0], r[1] * 0.5) for r in par0["rows"][-1:]], "on": True, "root": False}
                    lanes.append(lane)
                    held.insert(k + 1, (held[k][0], lane))
                    n += 1
                off = 0.0
                if closed:
                    # vòng kín: giữ thứ tự, xoay cả bộ cho làn ít dời nhất
                    ang = [2 * math.pi * (sv / L - (k + 0.5) / n) for k, (sv, _) in enumerate(held)]
                    off = math.atan2(sum(map(math.sin, ang)), sum(map(math.cos, ang))) / (2 * math.pi) * L
                half = L / (2 * n)
                for k, (s0, lane) in enumerate(held):
                    sv = off + (k + 0.5) * L / n
                    if not closed:
                        # hở: làn giữ chỗ chiếu xuống, kéo một phần về chỗ chia đều, không nhảy ngang khi đoạn đổi bề
                        sv = min(max(s0 + (sv - s0) * RELAX, half / 2), L - half / 2)
                    c = at(sv)
                    lane["rows"].append((c, (at(sv + half) - at(sv - half)) / 2))
                held[:] = [lane for _, lane in held]
            prev = cur
        for lane in lanes:
            if len(lane["rows"]) < 3:
                continue
            C = np.array([r[0] for r in lane["rows"]])
            W = np.array([r[1] for r in lane["rows"]])
            for k in range(1, len(W)):  # bề ngang cùng chiều suốt lọn, không thì vòng tiết diện xoắn
                if W[k] @ W[k - 1] < 0:
                    W[k] = -W[k]
            for _ in range(SMOOTH):
                C[1:-1] = (C[:-2] + 2 * C[1:-1] + C[2:]) / 4
                W[1:-1] = (W[:-2] + 2 * W[1:-1] + W[2:]) / 4
            A, _ = to_unit(C - W)
            B, _ = to_unit(C + W)
            rows = [[a_.round(5).tolist(), b_.round(5).tolist()] for a_, b_ in zip(A, B)]
            if lane["root"]:
                # chân lọn mọc từ ngôi: thêm hàng trên mặt sọ cho chân cắm vào da
                m0 = (A[0] + B[0]) / 2
                r0 = m0 / np.linalg.norm(m0)
                w0 = (B[0] - A[0]) / 2
                rows.insert(0, [(r0 - w0).round(5).tolist(), (r0 + w0).round(5).tolist()])
            out_rows.append(rows)
    return out_rows, 0, f"{len(out_rows)} lọn từ {sheets} tấm (làn {LANE})"


cards, skipped, said = (mass_cards if LANE > 0 else flat_cards)()


# đáy mềm: dưới `FLOOR + SOFT` độ cao nén dần (tanh), không điểm nào xuống dưới `FLOOR`; đuôi giữ so le và độ thon.
# `TUCK`: dưới `TUCK_Y` phần sau mặt khum vào trục dọc tới `TUCK` phần bán kính ngang ở đáy, như đuôi bob cụp vào
SOFT, TUCK_Y = 0.3, -0.3


def soften(p):
    x, y, z = p
    if FLOOR is not None and y < FLOOR + SOFT:
        y = FLOOR + SOFT - SOFT * math.tanh((FLOOR + SOFT - y) / SOFT)
    if TUCK > 0 and y < TUCK_Y:
        hr = math.hypot(x, z) or 1
        u = min(1, (TUCK_Y - y) / (TUCK_Y - (FLOOR if FLOOR is not None else -1.2)))
        back = min(1, max(0, (0.35 - z / hr) / 0.35))
        k = 1 - TUCK * u * u * back
        x, z = x * k, z * k
    return [x, y, z]


if FLOOR is not None or TUCK > 0:
    cards = [[[soften(a), soften(b)] for a, b in rows] for rows in cards]

json.dump({
    "cards": cards,
    # mẫu đặt vào hệ đầu rig (nhân SKULL3) để soi: tóc và đầu
    "ref": {"hair": (Hu * SK).round(5).tolist(), "hairF": [[l.vert.index for l in f.loops] for f in bm.faces],
            "head": (Du * SK).round(5).tolist(), "headF": Fd.tolist()},
}, open(out, "w"))
print(f"chuyen: đầu cắt {crop:.4g}, ICP rms {e / rk:.3f} bán kính sọ, cúi {math.degrees(a):.1f}°, "
      f"{said}, {miss} tia trượt đầu mẫu")
