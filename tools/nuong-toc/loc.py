# Bước Blender của `tools/nuong-toc.mjs`: lọn nào lộ ra ở hướng nhìn nào. Mỗi đỉnh lọn (một nửa số đỉnh) bắn tia về 50 hướng
# (bỏ hướng nhìn từ dưới cằm); tia không vướng vật khác là lộ. Ra phần lộ của từng lọn `lock_<i>`, `0…1`.
# blender -b --factory-startup -P loc.py -- <lọn.obj> <out.json>
import bpy, sys, json, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

src, out = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src, forward_axis="NEGATIVE_Z", up_axis="Y")
verts, polys, owner, sample = [], [], [], {}
for o in bpy.context.scene.objects:
    if o.type != "MESH":
        continue
    lid = int(o.name.split("_")[1].split(".")[0]) if o.name.startswith("lock_") else -1
    vs = [o.matrix_world @ v.co for v in o.data.vertices]
    base = len(verts)
    verts += vs
    for p in o.data.polygons:
        polys.append([base + i for i in p.vertices])
        owner.append(lid)
    if lid >= 0:
        sample[lid] = vs[::2]
bvh = BVHTree.FromPolygons(verts, polys)
N = 60
dirs = []
for i in range(N):
    z = 1 - 2 * (i + 0.5) / N
    r = math.sqrt(1 - z * z)
    a = i * math.pi * (3 - math.sqrt(5))
    if z > -0.35:
        dirs.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
vis = {}
for lid, pts in sample.items():
    seen = 0
    for p in pts:
        for d in dirs:
            loc, _, idx, _ = bvh.ray_cast(p + d * 1e-4, d)
            while idx is not None and owner[idx] == lid:
                loc, _, idx, _ = bvh.ray_cast(loc + d * 1e-4, d)
            seen += idx is None
    vis[lid] = seen / (len(pts) * len(dirs))
json.dump(vis, open(out, "w"))
print(f"loc: {len(vis)} lọn, {sum(v == 0 for v in vis.values())} khuất hẳn")
