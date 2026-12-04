# Convert a BlendSwap car .blend into a light game body (.gltf.json: glTF with the
# buffer embedded, so any static host serves it) + measurements (.meta.json).
# usage: python -I convert.py -- config.json
import bpy, sys, json, re, math, bmesh
from mathutils import Vector, Matrix
cfg = json.load(open(sys.argv[sys.argv.index('--') + 1]))
bpy.ops.wm.open_mainfile(filepath=cfg['blend'])
EX = [re.compile(p) for p in cfg['exclude']]
TY = re.compile(cfg['tyres'])
CATS = {
  'paint':     ((0.8, 0.1, 0.1, 1), 0.3, 0.4),
  'glass':     ((0.02, 0.03, 0.04, 1), 0.05, 0.3),
  'black':     ((0.02, 0.02, 0.02, 1), 0.6, 0.1),
  'trim':      ((0.08, 0.08, 0.09, 1), 0.45, 0.4),
  'chrome':    ((0.9, 0.9, 0.92, 1), 0.08, 1.0),
  'headlight': ((1, 1, 1, 1), 0.1, 0.2),
  'lens':      ((0.9, 0.9, 0.95, 1), 0.05, 0.2),
  'taillight': ((0.8, 0.02, 0.02, 1), 0.1, 0.1),
  'indicator': ((1, 0.5, 0, 1), 0.1, 0.1),
}
cmat = {}
for k, (col, rough, metal) in CATS.items():
    m = bpy.data.materials.new('gs_' + k); m.diffuse_color = col; m.roughness = rough; m.metallic = metal
    cmat[k] = m
# factory spoiler / wing pieces get their own copies of the materials (gs_<cat>__sp), so the game
# can hide them when the player bolts on an aftermarket wing
SP = re.compile(cfg['spoiler']) if cfg.get('spoiler') else None
for k in CATS:
    m2 = cmat[k].copy(); m2.name = 'gs_' + k + '__sp'; cmat[k + '__sp'] = m2
def cat_for(obj, matname):
    for pat, c in cfg.get('objcat', {}).items():
        if re.search(pat, obj): return c
    if matname is None: return cfg.get('default', 'black')
    for pat, c in cfg['matmap'].items():
        if re.fullmatch(pat, matname): return c
    print('UNMAPPED', obj, matname); return cfg.get('default', 'black')

dg = bpy.context.evaluated_depsgraph_get()
# tyre bounds -> wheel centres
wheels = []
for o in bpy.data.objects:
    if o.type == 'MESH' and TY.search(o.name):
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        mn = Vector([min(v[i] for v in bb) for i in range(3)]); mx = Vector([max(v[i] for v in bb) for i in range(3)])
        wheels.append(((mn + mx) / 2, (mx.z - mn.z) / 2, mx.x - mn.x))
if cfg.get('wheelsObj'):  # all four tyres in one object: split its evaluated mesh into quadrants
    o = bpy.data.objects[cfg['wheelsObj']]
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    vs = [o.matrix_world @ v.co for v in me.vertices]
    cx = sum(v.x for v in vs) / len(vs); cy = (min(v.y for v in vs) + max(v.y for v in vs)) / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            q = [v for v in vs if (v.x - cx) * sx > 0 and (v.y - cy) * sy > 0]
            mn = Vector([min(v[i] for v in q) for i in range(3)]); mx = Vector([max(v[i] for v in q) for i in range(3)])
            wheels.append(((mn + mx) / 2, (mx.z - mn.z) / 2, mx.x - mn.x))
assert len(wheels) == 4, wheels
front = sorted(wheels, key=lambda w: w[0].y)[:2]   # model front is -Y
rear = sorted(wheels, key=lambda w: w[0].y)[2:]
yF = sum(w[0].y for w in front) / 2; yR = sum(w[0].y for w in rear) / 2
R = sum(w[1] for w in wheels) / 4
ground = sum(w[0].z for w in wheels) / 4 - R
s = cfg['wheelbase'] / abs(yR - yF)
yc = (yF + yR) / 2
# blender (x, y, z) -> game frame before glTF's Y-up swap: x, (y - yc) * s, (z - ground) * s
M = Matrix.Scale(s, 4) @ Matrix.Translation((0, -yc, -ground))

# lower subdivision so the evaluated meshes stay manageable
for o in bpy.data.objects:
    for m in getattr(o, 'modifiers', []):
        if m.type == 'SUBSURF': m.levels = min(m.levels, cfg.get('maxSub', 1))
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()

bm = bmesh.new()
keep_tris = 0
for o in list(bpy.data.objects):
    if o.type not in ('MESH', 'CURVE', 'FONT') or o.hide_render or o.hide_get(): continue
    if any(p.search(o.name) for p in EX) or TY.search(o.name): continue
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    if not me or not len(me.polygons): continue
    me.transform(M @ o.matrix_world)
    slots = [s.material.name if s.material else None for s in o.material_slots] or [None]
    tmp = bmesh.new(); tmp.from_mesh(me)
    cats = [cat_for(o.name, n) for n in slots]
    spo = len(CATS) if SP and SP.search(o.name) else 0
    for f in tmp.faces: f.material_index = list(CATS).index(cats[min(f.material_index, len(cats) - 1)]) + spo
    ratio = cfg.get('ratio', {}).get(o.name)
    if ratio:
        bmesh.ops.triangulate(tmp, faces=tmp.faces)
        # crude per-object reduction for very dense ornamental meshes (grilles)
        tmpme = bpy.data.meshes.new('t'); tmp.to_mesh(tmpme); tmp.free()
        to = bpy.data.objects.new('t', tmpme); bpy.context.collection.objects.link(to)
        dm = to.modifiers.new('d', 'DECIMATE'); dm.ratio = ratio
        bpy.context.view_layer.update()
        ev = to.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        tmp = bmesh.new(); tmp.from_mesh(ev)
    tme = bpy.data.meshes.new('x'); tmp.to_mesh(tme); tmp.free()
    bm.from_mesh(tme)
    keep_tris += sum(len(p.vertices) - 2 for p in tme.polygons)
    e.to_mesh_clear()
print('collected tris', keep_tris)
mesh = bpy.data.meshes.new(cfg['id'])
bm.to_mesh(mesh); bm.free()
for k in CATS: mesh.materials.append(cmat[k])
for k in CATS: mesh.materials.append(cmat[k + '__sp'])
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
ob = bpy.data.objects.new(cfg['id'], mesh)
bpy.context.scene.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
# merge coincident verts (separate panels / mirror seams), then decimate to the budget
bm = bmesh.new(); bm.from_mesh(mesh)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0015)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(mesh); bm.free()
tris = len(mesh.polygons)
target = cfg.get('target', 40000)
if tris > target:
    d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = target / tris; d.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='dec')
for p in mesh.polygons: p.use_smooth = True
mesh.set_sharp_from_angle(angle=math.radians(cfg.get('smoothAngle', 38)))
print('final tris', len(mesh.polygons))
out = cfg['out']
bpy.ops.export_scene.gltf(filepath=out + '.glb', export_format='GLB', use_selection=True, export_yup=True,
    export_texcoords=False, export_normals=True, export_apply=True, export_materials='EXPORT')
# GLB -> single-file glTF JSON (base64 buffer)
import struct, base64, os
raw = open(out + '.glb', 'rb').read(); off = 12; gl = None; bin_ = b''
while off < len(raw):
    cl, ct = struct.unpack('<II', raw[off:off + 8]); d = raw[off + 8:off + 8 + cl]; off += 8 + cl
    if ct == 0x4E4F534A: gl = json.loads(d)
    elif ct == 0x004E4942: bin_ = d
gl['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(bin_).decode()
json.dump(gl, open(out + '.gltf.json', 'w'), separators=(',', ':'))
os.remove(out + '.glb')
# metadata in game frame (x right, y up, z forward)
bb = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
mn = [min(v[i] for v in bb) for i in range(3)]; mx = [max(v[i] for v in bb) for i in range(3)]
meta = {
  'id': cfg['id'], 'source': cfg['source'], 'tris': len(mesh.polygons),
  'wheelR': R * s, 'axleF': -(yF - yc) * s, 'axleR': -(yR - yc) * s,
  'track': sum(abs(w[0].x) for w in wheels) / 4 * s, 'tireW': sum(w[2] for w in wheels) / 4 * s,
  'length': (mx[1] - mn[1]), 'front': -mn[1], 'rear': -mx[1], 'width': mx[0] - mn[0], 'height': mx[2] - mn[2],
}
json.dump(meta, open(out + '.meta.json', 'w'), indent=1)
print(json.dumps(meta))
