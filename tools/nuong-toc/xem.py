# Bước Blender của `tools/nuong-toc.mjs`: ảnh soi năm góc (trước, ba phần tư phải, nghiêng phải, sau, ba phần tư trái) của
# từng OBJ, cùng máy chiếu song song; tóc màu nâu, đầu mẫu xám đậm, sọ rig màu da. Ra `<tiền tố>_<k>_<góc>.png`.
# blender -b --factory-startup -P xem.py -- <tiền tố> <a.obj> [<b.obj> …]
import bpy, sys, mathutils

argv = sys.argv[sys.argv.index("--") + 1:]
out, objs = argv[0], argv[1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "BLENDER_WORKBENCH"
sc.display.shading.light = "STUDIO"
sc.display.shading.color_type = "OBJECT"
sc.display.shading.show_object_outline = True
sc.render.resolution_x = sc.render.resolution_y = 400
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.type = "ORTHO"
cam.data.ortho_scale = 3.2
HAIR, HEAD, SKIN = (0.55, 0.42, 0.32, 1), (0.2, 0.2, 0.22, 1), (0.95, 0.85, 0.75, 1)
VIEWS = [("truoc", (0, -1, 0.05)), ("q-phai", (-0.64, -0.77, 0.05)), ("nghieng", (-1, 0, 0.05)), ("sau", (0, 1, 0.05)),
         ("q-trai", (0.64, -0.77, 0.05))]
for k, path in enumerate(objs):
    for o in list(sc.objects):
        if o.type == "MESH":
            bpy.data.objects.remove(o)
    bpy.ops.wm.obj_import(filepath=path, forward_axis="NEGATIVE_Z", up_axis="Y")
    for o in sc.objects:
        if o.type == "MESH":
            o.color = HAIR if o.name.startswith(("lock", "hair", "shell")) else HEAD if o.name.startswith("ref_head") else SKIN
    c = mathutils.Vector((0, 0, -0.05))
    for name, d in VIEWS:
        cam.location = c + mathutils.Vector(d).normalized() * 8
        cam.rotation_euler = (c - cam.location).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{out}_{k}_{name}.png"
        bpy.ops.render.render(write_still=True)
