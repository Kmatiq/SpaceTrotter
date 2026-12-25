# Shrinks a big 3D model for the web game. Runs inside Blender, without its window:
#   blender -b --factory-startup -P shrink_glb.py -- in.glb out.glb [--tris 30000] [--tex 512] [--quality 75] [--turn 0] [--png preview.png]
# in: .glb .gltf .obj .fbx .stl .ply .usdz .usdc .blend    out: one .glb with JPEG textures, one mesh per material
import bpy, sys, os, math
a = sys.argv[sys.argv.index('--') + 1:]; src, out = a[0], a[1]
def opt(k, d): return type(d)(a[a.index(k) + 1]) if k in a else d
TRIS, TEX, Q, TURN, PNG = opt('--tris', 30000), opt('--tex', 512), opt('--quality', 75), opt('--turn', 0.0), opt('--png', '')  # --turn: degrees about the up axis, so that the nose points to -Z in the game

ext = os.path.splitext(src)[1].lower()
if ext == '.blend': bpy.ops.wm.open_mainfile(filepath=os.path.abspath(src))
else:
    bpy.ops.wm.read_factory_settings(use_empty=True); p = os.path.abspath(src)
    {'.glb': lambda: bpy.ops.import_scene.gltf(filepath=p), '.gltf': lambda: bpy.ops.import_scene.gltf(filepath=p), '.fbx': lambda: bpy.ops.import_scene.fbx(filepath=p),
     '.obj': lambda: bpy.ops.wm.obj_import(filepath=p), '.stl': lambda: bpy.ops.wm.stl_import(filepath=p), '.ply': lambda: bpy.ops.wm.ply_import(filepath=p),
     '.usdz': lambda: bpy.ops.wm.usd_import(filepath=p), '.usdc': lambda: bpy.ops.wm.usd_import(filepath=p)}[ext]()

meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
def tris(): return sum(len(p.vertices) - 2 for o in bpy.context.scene.objects if o.type == 'MESH' for p in o.data.polygons)
before = tris(); bpy.ops.object.select_all(action='DESELECT')
for o in meshes: # own copy of the data, modifiers and position baked in, then everything can be joined
    o.hide_set(False); o.select_set(True)
    if o.data.users > 1: o.data = o.data.copy()
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
if TURN: ob.rotation_euler = (0, 0, math.radians(TURN)); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(ob.data.materials) > 1: # one mesh per material = one draw call each in the game
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='MATERIAL'); bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']; ratio = min(1.0, TRIS / max(1, before))
if ratio < 1:
    for o in parts:
        n = len(o.data.polygons)
        if n < 60: continue # tiny parts are cheap and break first
        m = o.modifiers.new('fewer', 'DECIMATE'); m.ratio = max(ratio, 40 / n); m.use_collapse_triangulate = True
for im in bpy.data.images: # smaller pictures
    if im.size[0] and max(im.size) > TEX: k = TEX / max(im.size); im.scale(max(1, int(im.size[0] * k)), max(1, int(im.size[1] * k)))
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH': bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.abspath(out), export_format='GLB', export_apply=True, export_yup=True, export_image_format='JPEG', export_image_quality=Q, export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False, export_tangents=False)
lo = [min((o.matrix_world @ v.co)[i] for o in parts for v in o.data.vertices) for i in range(3)]; hi = [max((o.matrix_world @ v.co)[i] for o in parts for v in o.data.vertices) for i in range(3)]
dg = bpy.context.evaluated_depsgraph_get(); after = sum(len(o.evaluated_get(dg).to_mesh().loop_triangles) or sum(len(p.vertices) - 2 for p in o.evaluated_get(dg).to_mesh().polygons) for o in parts)
print('SHRUNK triangles %d -> %d, parts %d, size x %.1f y %.1f z %.1f, file %.2f MB -> %.2f MB' % (before, after, len(parts), *[hi[i] - lo[i] for i in range(3)], os.path.getsize(src) / 1e6, os.path.getsize(out) / 1e6))

if PNG: # quick look: three-quarter view with one sun
    from mathutils import Vector
    c = Vector([(lo[i] + hi[i]) / 2 for i in range(3)]); R = max(hi[i] - lo[i] for i in range(3)); sc = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; d = Vector((0.75, -1.0, 0.55)).normalized(); cam.location = c + d * R * 1.35; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); cam.data.clip_end = R * 10
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (math.radians(50), 0, math.radians(60)); sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.03, 0.035, 0.05); sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.device = 'CPU'; sc.render.resolution_x = 900; sc.render.resolution_y = 560; sc.render.filepath = os.path.abspath(PNG); bpy.ops.render.render(write_still=True)
