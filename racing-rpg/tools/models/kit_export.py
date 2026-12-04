# Export equipment parts from The Breakers Yard kit (CC0, Britdawgmasterfunk) into one GLB:
# python -I kit_export.py -- The_Breakers_yard_1.0.blend kit.glb 5000 '{"Spoiler":"spoiler_gt","body.007":"spoiler_twin","Cube.026":"spoiler_duck","Jeep.021":"spoiler_roof","Doors and roof.057":"bumper_splitter","front_spoiler":"bumper_lip","parchocs1":"bumper_chrome","Plane":"bumper_bull"}'
# then convert the GLB to .gltf.json the same way convert.py does.
# export candidate kit parts, each decimated, centred, as separate objects in one GLB (preview / library)
import bpy, sys, json, bmesh
from mathutils import Vector
args = sys.argv[sys.argv.index('--') + 1:]
src, out, budget = args[0], args[1], int(args[2])
names = json.loads(args[3]) if len(args) > 3 else None
rename = names if isinstance(names, dict) else {}
bpy.ops.wm.open_mainfile(filepath=src)
dg = bpy.context.evaluated_depsgraph_get()
def bbox(o):
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector([min(v[i] for v in bb) for i in range(3)]); mx = Vector([max(v[i] for v in bb) for i in range(3)])
    return mn, mx
picked = []
for o in bpy.data.objects:
    if o.type != 'MESH': continue
    mn, mx = bbox(o); d = mx - mn; c = (mn + mx) / 2
    if names is not None:
        if o.name in names: picked.append(o)
        continue
    wheel = 7.0 < c.z < 10.5 and d.y > 1.0 and abs(d.y - d.z) < 0.15
    kit = (-2.0 < c.z < 3.2) and d.x > 2.3
    if wheel or kit: picked.append(o)
print('picked', len(picked))
coll = bpy.data.collections.new('out'); bpy.context.scene.collection.children.link(coll)
made = []
for o in picked:
    try:
        e = o.evaluated_get(dg); me = bpy.data.meshes.new_from_object(e)
    except Exception as ex:
        print('skip', o.name, ex); continue
    me.transform(o.matrix_world)
    mn = Vector([min(v.co[i] for v in me.vertices) for i in range(3)]) if len(me.vertices) else Vector()
    mx = Vector([max(v.co[i] for v in me.vertices) for i in range(3)]) if len(me.vertices) else Vector()
    me.transform(__import__('mathutils').Matrix.Translation(-(mn + mx) / 2))
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    no = bpy.data.objects.new(rename.get(o.name, 'K_' + o.name), me); coll.objects.link(no)
    t = len(me.polygons)
    if t > budget:
        dm = no.modifiers.new('d', 'DECIMATE'); dm.ratio = budget / t
    made.append(no)
for ob in list(bpy.context.scene.objects): ob.select_set(ob in made)
bpy.context.view_layer.objects.active = made[0]
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_texcoords=False, export_materials='NONE')
print('exported', len(made))
