"""FBX -> GLB: metres, one subdivision for smooth silhouettes, no materials (they are assigned in code)."""
import bpy, sys
src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
for o in list(bpy.data.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
if arm.animation_data: arm.animation_data_clear()
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); mesh.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.view_layer.objects.active = mesh
sub = mesh.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.subdivision_type = 'CATMULL_CLARK'; sub.boundary_smooth = 'PRESERVE_CORNERS'
bpy.ops.object.modifier_move_to_index(modifier='sub', index=0); bpy.ops.object.modifier_apply(modifier='sub')
for p in mesh.data.polygons: p.use_smooth = True
for m in mesh.data.materials: m.use_nodes = False
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_skins=True, export_morph=False, export_image_format='NONE', export_tangents=False)
print('polys', len(mesh.data.polygons))
