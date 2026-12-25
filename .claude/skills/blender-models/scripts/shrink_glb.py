# Shrinks a big 3D model for the web game. Runs inside Blender, without its window:
#   blender -b --factory-startup -P shrink_glb.py -- in.glb out.glb [--tris 30000] [--tex 512] [--quality 75] [--turn 0] [--tiny 0.003] [--png preview.png]
# in: .glb .gltf .obj .fbx .stl .ply .usdz .usdc .blend    out: one .glb with JPEG textures, one mesh per material
import bpy, sys, os, math
import numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; src, out = a[0], a[1]
def opt(k, d): return type(d)(a[a.index(k) + 1]) if k in a else d
TRIS, TEX, Q, TURN, PNG = opt('--tris', 30000), opt('--tex', 512), opt('--quality', 75), opt('--turn', 0.0), opt('--png', ''); TINY = opt('--tiny', 0.003)  # --tiny: loose bits smaller than this part of the whole model go first (bolts, handles); --turn: degrees about the up axis, so that the nose points to -Z in the game

ext = os.path.splitext(src)[1].lower()
if ext == '.blend': bpy.ops.wm.open_mainfile(filepath=os.path.abspath(src))
else:
    bpy.ops.wm.read_factory_settings(use_empty=True); p = os.path.abspath(src)
    {'.glb': lambda: bpy.ops.import_scene.gltf(filepath=p, merge_vertices=True), '.gltf': lambda: bpy.ops.import_scene.gltf(filepath=p, merge_vertices=True), '.fbx': lambda: bpy.ops.import_scene.fbx(filepath=p),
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
def areas(o): # surface per material
    k = np.empty(len(o.data.polygons), np.int64); a = np.empty(len(k)); o.data.polygons.foreach_get('material_index', k); o.data.polygons.foreach_get('area', a); out = {}
    for i in np.unique(k): nm = o.data.materials[i].name if len(o.data.materials) > i and o.data.materials[i] else '-'; out[nm] = out.get(nm, 0) + a[k == i].sum()
    return out
area0 = areas(ob)
def islands(me): # number of the connected piece each point belongs to
    e = np.empty(len(me.edges) * 2, np.int64); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); lab = np.arange(len(me.vertices))
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]]); new = lab.copy(); np.minimum.at(new, e[:, 0], m); np.minimum.at(new, e[:, 1], m); new = new[new]
        if (new == lab).all(): return lab
        lab = new
m = ob.modifiers.new('flat', 'DECIMATE'); m.decimate_type = 'DISSOLVE'; m.angle_limit = math.radians(1.5); m.delimit = {'MATERIAL', 'UV'}; bpy.ops.object.modifier_apply(modifier='flat') # faces in one plane become one face: costs no shape at all
me = ob.data; lab = islands(me); nv, nf = len(me.vertices), len(me.polygons); co = np.empty(nv * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
mn = np.full((nv, 3), 1e30); mx = -mn; np.minimum.at(mn, lab, co); np.maximum.at(mx, lab, co); size = np.linalg.norm(mx - mn, axis=1); whole = np.linalg.norm(co.max(0) - co.min(0))
start, total = np.empty(nf, np.int64), np.empty(nf, np.int64); me.polygons.foreach_get('loop_start', start); me.polygons.foreach_get('loop_total', total); lv = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', lv)
fl = lab[lv[start]]; ft = total - 2; cnt = np.zeros(nv, np.int64); np.add.at(cnt, fl, ft)
while True: # a flat panel is only a few triangles: "fewer" would mean "none", so these stay as they are. Too little left for the rest? Then drop slightly bigger loose bits too
    gone = size[fl] < TINY * whole; keep = ~gone & (cnt[fl] <= 12); nk, nr = int(ft[keep].sum()), int(ft[~keep & ~gone].sum())
    if TRIS - nk >= 0.2 * nr or TINY > 0.05: break
    TINY *= 1.15
def pick(mask, op):
    if not mask.any(): return
    me.polygons.foreach_set('select', mask); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE'); op(); bpy.ops.object.mode_set(mode='OBJECT')
for o in bpy.context.scene.objects: o.select_set(o == ob)
print('PIECES loose bits under %.2f%% of the size: %d triangles go; flat: %d stay; the rest: %d become fewer' % (TINY * 100, ft[gone].sum(), nk, nr))
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
alive = ~gone; pick(gone, lambda: bpy.ops.mesh.delete(type='FACE')); me = ob.data; pick(keep[alive], lambda: bpy.ops.mesh.separate(type='SELECTED'))
ratio = max(0.02, (TRIS - nk) / max(1, nr))
if ratio < 1: m = ob.modifiers.new('fewer', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True; bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier='fewer')
for o in bpy.context.scene.objects: o.select_set(o.type == 'MESH')
bpy.context.view_layer.objects.active = ob
if len(bpy.context.selected_objects) > 1: bpy.ops.object.join()
if len(ob.data.materials) > 1: # one mesh per material = one draw call each in the game
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='MATERIAL'); bpy.ops.object.mode_set(mode='OBJECT')
parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for im in bpy.data.images: # smaller pictures
    if im.size[0] and max(im.size) > TEX: k = TEX / max(im.size); im.scale(max(1, int(im.size[0] * k)), max(1, int(im.size[1] * k)))
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH': bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.abspath(out), export_format='GLB', export_apply=True, export_yup=True, export_image_format='JPEG', export_image_quality=Q, export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False, export_tangents=False)
lo = [min((o.matrix_world @ v.co)[i] for o in parts for v in o.data.vertices) for i in range(3)]; hi = [max((o.matrix_world @ v.co)[i] for o in parts for v in o.data.vertices) for i in range(3)]
dg = bpy.context.evaluated_depsgraph_get(); after = sum(len(o.evaluated_get(dg).to_mesh().loop_triangles) or sum(len(p.vertices) - 2 for p in o.evaluated_get(dg).to_mesh().polygons) for o in parts)
print('SHRUNK triangles %d -> %d, parts %d, size x %.1f y %.1f z %.1f, file %.2f MB -> %.2f MB' % (before, after, len(parts), *[hi[i] - lo[i] for i in range(3)], os.path.getsize(src) / 1e6, os.path.getsize(out) / 1e6))

area1 = {}
for o in parts:
    for k, v in areas(o).items(): area1[k] = area1.get(k, 0) + v
print('SURFACE kept %.0f %%' % (100 * sum(area1.values()) / sum(area0.values())))
for k, v in area0.items():
    if v > 0.03 * sum(area0.values()) and area1.get(k, 0) < 0.6 * v: print('LOOK: material "%s" kept only %.0f %% of its surface: a visible part may be missing. Allow more triangles.' % (k, 100 * area1.get(k, 0) / v))

if PNG: # quick look: three-quarter view with one sun
    from mathutils import Vector
    c = Vector([(lo[i] + hi[i]) / 2 for i in range(3)]); R = max(hi[i] - lo[i] for i in range(3)); sc = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; d = Vector((0.75, -1.0, 0.55)).normalized(); cam.location = c + d * R * 1.35; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); cam.data.clip_end = R * 10
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (math.radians(50), 0, math.radians(60)); sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('w'); sc.world = w; w.color = (0.03, 0.035, 0.05); sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.device = 'CPU'; sc.render.resolution_x = 900; sc.render.resolution_y = 560; sc.render.filepath = os.path.abspath(PNG); bpy.ops.render.render(write_still=True)
