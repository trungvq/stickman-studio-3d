# Bước Blender của `tools/nuong-toc.mjs`: đọc lưới tóc mẫu và đầu ma-nơ-canh, tách dải tóc theo đảo UV, căn đầu mẫu vào sọ
# rig, chuyển mép từng dải sang sọ đơn vị (giữ hướng từ tâm sọ và độ cao trên mặt đầu mẫu). Xem README § Nướng tóc.
# blender -b --factory-startup -P chuyen.py -- <mẫu> <skull.json> <out.json> <tóc> <đầu> <crop|auto> <klat> <mirror 0|1>
import bpy, bmesh, sys, json, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, skull, out, HAIR, HEAD, CROP, KLAT, MIRROR = sys.argv[sys.argv.index("--") + 1:]
KLAT = float(KLAT)
MIRROR = MIRROR == "1"

# ---- đọc mẫu
ext = src.lower().rsplit(".", 1)[-1]
if ext == "blend":
    bpy.ops.wm.open_mainfile(filepath=src)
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
islands = {}
for f in bm.faces:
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
r = np.linalg.norm(Hu, axis=1)
d = Hu / r[:, None]
hit = np.array([(bvh.ray_cast(Vector((0, 0, 0)), Vector(x))[3] or np.nan) for x in d])
miss = int(np.isnan(hit).sum())
h = r - np.nan_to_num(hit, nan=1.0)
th = np.minimum(np.pi, np.arccos(np.clip(d[:, 1], -1, 1)) * KLAT)
hz = np.hypot(d[:, 0], d[:, 2])
hz = np.where(hz < 1e-9, 1, hz)
d2 = np.c_[d[:, 0] / hz * np.sin(th), np.cos(th), d[:, 2] / hz * np.sin(th)]
P = d2 * (1 + h[:, None])

# ---- dải: trục dọc là trục UV nhiều giá trị hơn; mỗi giá trị dọc là một hàng, hai đỉnh ngoài cùng theo chiều ngang là hai
# mép của hàng (hàng một đỉnh là mũi). Ghép mép theo cả dải thì dải hình quạt, UV cong ra bề ngang sai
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

json.dump({
    "cards": cards,
    # mẫu đặt vào hệ đầu rig (nhân SKULL3) để soi: tóc và đầu
    "ref": {"hair": (Hu * SK).round(5).tolist(), "hairF": [[l.vert.index for l in f.loops] for f in bm.faces],
            "head": (Du * SK).round(5).tolist(), "headF": Fd.tolist()},
}, open(out, "w"))
print(f"chuyen: đầu cắt {crop:.4g}, ICP rms {e / rk:.3f} bán kính sọ, cúi {math.degrees(a):.1f}°, "
      f"{len(cards)} dải ({skipped} đảo UV không ra dải), {miss} tia trượt đầu mẫu, chiều chân lọn đồng thuận {agree:.0%}")
