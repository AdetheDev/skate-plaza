"""Path-traces the plaza with Cycles.

  export-plaza.ts -> plaza.bin -> this -> public/assets/{plaza.glb, light.webp, sun.webp, probe.hdr, sky.hdr}

light.webp  sky light plus every bounce (sun bounce included), as irradiance: E = 12 * v^2
sun.webp    how much of the sun's disc each point sees (soft, contact-hardening shadows)
probe.hdr   what the skater sees around him, for ambient light and reflections
"""
import bpy, json, sys, os, time, numpy as np, cv2
src, out, hdri = sys.argv[1:4]
QUICK = len(sys.argv) > 4
SUN = np.array([.74, .56, -.66]); SUN /= np.linalg.norm(SUN)
SUN_E = np.array([7.6, 5.95, 3.95])         # perpendicular irradiance
SKY_TINT = np.array([1.12, 1.0, .84]) * 1.0
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles
cy.device = 'CPU'; cy.max_bounces = 5; cy.diffuse_bounces = 4; cy.sample_clamp_indirect = 8; cy.use_adaptive_sampling = False
sc.view_settings.view_transform = 'Raw' if 'Raw' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'

# ---- sky: photographed dome above, warm ground below, sun disc removed (the sun is its own light) ----
h = cv2.imread(hdri, -1)[..., ::-1].astype(np.float32)
H, W = h.shape[:2]
L = h @ [.2126, .7152, .0722]
h *= np.minimum(1, 9 / np.maximum(L, 1e-4))[..., None]
h *= SKY_TINT
# three.js equirect: u = atan2(z, x)/2pi + .5 for a direction; put the photo's sun over ours.
u_sun = np.arctan2(SUN[2], SUN[0]) / (2 * np.pi) + .5
h = np.roll(h, int(round((u_sun - .599) * W)), axis=1)
hor = H // 2 + int(.004 * H)
top = h[:hor].copy()
ground = np.array([.30, .24, .18])
full = np.empty_like(h); full[:hor] = top
full[hor:] = ground * 1.4
def save_hdr(p, a): cv2.imwrite(p, a[..., ::-1].astype(np.float32))
save_hdr(f'{out}/sky.hdr', h[:H // 2 + 16])   # upper half plus a sliver below the horizon
save_hdr('/tmp/world.hdr', full)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load('/tmp/world.hdr')
mp = nt.nodes.new('ShaderNodeMapping'); tc = nt.nodes.new('ShaderNodeTexCoord')
# Blender maps u from atan2(y, -x); three from atan2(z, x) with y_b = -z_t. They differ by half a turn and a mirror that cancels.
nt.links.new(tc.outputs['Generated'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], env.inputs['Vector'])
bg = next(n for n in nt.nodes if n.type == 'BACKGROUND'); nt.links.new(env.outputs['Color'], bg.inputs['Color'])

sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = 1; sd.color = (1, 1, 1); sd.angle = np.radians(1.5)
so = bpy.data.objects.new('sun', sd); sc.collection.objects.link(so)
from mathutils import Vector, Matrix
to_sun = Vector((SUN[0], -SUN[2], SUN[1])); so.rotation_mode = 'QUATERNION'; so.rotation_quaternion = to_sun.to_track_quat('Z', 'Y')

# ---- geometry ----
ALB = dict(concrete=(.42, .375, .315), smoothConcrete=(.40, .355, .30), pavers=(.26, .15, .11), brick=(.30, .155, .10), asphalt=(.11, .105, .10), steel=(.45, .44, .42), darkSteel=(.2, .19, .18),
           iron=(.03, .03, .03), glass=(.05, .06, .07), bark=(.12, .09, .07), foliage=(1, 1, 1), litter=(1, 1, 1))
BAKED = ('concrete', 'smoothConcrete', 'pavers', 'brick')
raw = open(f'{src}/plaza.bin', 'rb').read(); head = json.load(open(f'{src}/plaza.json'))
arr = lambda at, n, k: np.frombuffer(raw, np.float32, n * k, at).reshape(n, k)
groups = {}
for e in head:
    n = e['count']; groups.setdefault(e['name'], []).append((arr(e['pos'], n, 3), arr(e['nor'], n, 3), arr(e['uv'], n, 2), arr(e['col'], n, 3)))
objs = {}
for name, parts in groups.items():
    P, N, U, C = (np.concatenate([p[i] for p in parts]) for i in range(4))
    P = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1); N = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
    t = len(P) // 3
    # Drop degenerate triangles, which upset the unwrap.
    q = P.reshape(t, 3, 3); area = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1); keep = np.repeat(area > 1e-9, 3)
    P, N, U, C = P[keep], N[keep], U[keep], C[keep]; t = len(P) // 3
    # Weld by position so the unwrapper sees connected surfaces; normals stay per corner.
    key = np.round(P * 5000).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    me = bpy.data.meshes.new(name); me.from_pydata(P[first].tolist(), [], inv.reshape(t, 3).tolist())
    good = len(me.polygons) == t
    uv = me.uv_layers.new(name='UVMap'); uv.data.foreach_set('uv', U.ravel())
    if name in ('foliage', 'litter'):
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); ca.data.foreach_set('color', np.hstack([C, np.ones((len(C), 1))]).astype(np.float32).ravel())
    me.normals_split_custom_set(N.tolist())
    m = bpy.data.materials.new(name); m.use_nodes = True; nn = m.node_tree
    for x in list(nn.nodes): nn.nodes.remove(x)
    o_ = nn.nodes.new('ShaderNodeOutputMaterial'); df = nn.nodes.new('ShaderNodeBsdfDiffuse'); df.inputs[0].default_value = (*ALB[name], 1)
    surf = df.outputs[0]
    if name in ('foliage', 'litter'):
        at = nn.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Color'; nn.links.new(at.outputs[0], df.inputs[0])
        if name == 'foliage':
            tr = nn.nodes.new('ShaderNodeBsdfTranslucent'); mx = nn.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .45
            nn.links.new(at.outputs[0], tr.inputs[0]); nn.links.new(df.outputs[0], mx.inputs[1]); nn.links.new(tr.outputs[0], mx.inputs[2]); surf = mx.outputs[0]
    nn.links.new(surf, o_.inputs[0]); me.materials.append(m)
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); objs[name] = ob
    print(name, t, good, flush=True)

# ---- lightmap layout: even texel density up close, coarse on the distant buildings ----
bpy.ops.object.select_all(action='DESELECT')
for n in BAKED:
    ob = objs[n]; ob.select_set(True); lm = ob.data.uv_layers.new(name='Light'); ob.data.uv_layers.active = lm
bpy.context.view_layer.objects.active = objs['concrete']
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=np.radians(50), island_margin=0, area_weight=0, correct_aspect=False, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
B = dict(x=(-15.4, 15.4), y=(-24.9, 26.4))
def far_scale(ob):
    me = ob.data; lm = me.uv_layers['Light']; n = len(me.loops)
    uvs = np.empty(n * 2, np.float32); lm.data.foreach_get('uv', uvs); uvs = uvs.reshape(-1, 2)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    vi = np.empty(n, np.int32); me.loops.foreach_get('vertex_index', vi); tri = co[vi].reshape(-1, 3, 3); c = tri.mean(1); topz = tri[:, :, 2].max(1)
    nm = np.empty(len(me.polygons) * 3, np.float32); me.polygons.foreach_get('normal', nm); nm = nm.reshape(-1, 3)
    far = (c[:, 0] < B['x'][0]) | (c[:, 0] > B['x'][1]) | (c[:, 1] < B['y'][0]) | (c[:, 1] > B['y'][1])
    s = np.where(far, .16, 1.)
    # Undersides and buried faces never show.
    s = np.where(nm[:, 2] < -.9, .02, s); s = np.where(topz < .005, np.where(nm[:, 2] > .9, s, .05), s)
    uvs *= np.repeat(s, 3)[:, None]; lm.data.foreach_set('uv', uvs.ravel())
for n in BAKED: far_scale(objs[n])
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', scale=True, margin_method='FRACTION', margin=.0045, shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT')
# Report texel density on the main floor.
me = objs['concrete'].data; k = max(me.polygons, key=lambda p: p.area); uvl = me.uv_layers['Light'].data
a = [np.array(uvl[i].uv) for i in k.loop_indices]; e1, e2 = a[1] - a[0], a[2] - a[0]; ua = abs(e1[0] * e2[1] - e1[1] * e2[0]) / 2
print('cm per texel at 4096:', 100 * np.sqrt(k.area / ua) / 4096, flush=True)

def target(img):
    for n in BAKED:
        nt_ = objs[n].data.materials[0].node_tree; t = nt_.nodes.get('bake') or nt_.nodes.new('ShaderNodeTexImage'); t.name = 'bake'; t.image = img; nt_.nodes.active = t
def bake(size, spp, passes, margin):
    img = bpy.data.images.new('b', size, size, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'; target(img)
    bpy.ops.object.select_all(action='DESELECT')
    for n in BAKED: objs[n].select_set(True)
    bpy.context.view_layer.objects.active = objs['concrete']; cy.samples = spp; t = time.time()
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=margin, margin_type='EXTEND', use_clear=True, uv_layer='Light')
    px = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(px); print('baked', passes, size, spp, round(time.time() - t), 's', flush=True)
    bpy.data.images.remove(img); return px.reshape(size, size, 4)[::-1, :, :3].copy()

def smooth(a, d, sc_, ss):  # edge-preserving clean-up of the last of the noise
    o = np.log1p(a); return np.expm1(cv2.bilateralFilter(o.astype(np.float32), d, sc_, ss))
S1, S2 = (1024, 1024) if QUICK else (1536, 4096)
bg.inputs['Strength'].default_value = 1; sd.energy = 0
E = bake(S1, 16 if QUICK else 160, {'DIRECT', 'INDIRECT'}, 3) * np.pi
bg.inputs['Strength'].default_value = 0; sd.energy = float(SUN_E.max()); sd.color = tuple(SUN_E / SUN_E.max())
E += bake(S1, 16 if QUICK else 160, {'INDIRECT'}, 3) * np.pi
E = smooth(E, 7, .12, 2.2)
v = np.sqrt(np.clip(E, 0, 12) / 12) * 255; v = np.clip(v + np.random.default_rng(1).random(v.shape), 0, 255).astype(np.uint8)
cv2.imwrite(f'{out}/light.webp', v[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 97])
print('irradiance mean', E[E.sum(-1) > 0].mean(0))

# Sun visibility: a white sun, direct only, divided by its cosine.
sd.energy = 1; sd.color = (1, 1, 1)
D = bake(S2, 4 if QUICK else 40, {'DIRECT'}, 4)[..., 0] * np.pi
for n in BAKED:  # shaders that output the shading cosine as emission
    nn = objs[n].data.materials[0].node_tree
    g = nn.nodes.new('ShaderNodeNewGeometry'); dt = nn.nodes.new('ShaderNodeVectorMath'); dt.operation = 'DOT_PRODUCT'; dt.inputs[1].default_value = to_sun
    em = nn.nodes.new('ShaderNodeEmission'); nn.links.new(g.outputs['Normal'], dt.inputs[0]); nn.links.new(dt.outputs['Value'], em.inputs['Strength'])
    ou = next(x for x in nn.nodes if x.type == 'OUTPUT_MATERIAL'); objs[n]['old'] = 1; nn.links.new(em.outputs[0], ou.inputs[0])
img = bpy.data.images.new('c', S2, S2, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'; target(img); cy.samples = 1
bpy.ops.object.bake(type='EMIT', margin=4, use_clear=True, uv_layer='Light')
px = np.empty(S2 * S2 * 4, np.float32); img.pixels.foreach_get(px); cosn = px.reshape(S2, S2, 4)[::-1, :, 0]
vis = np.where(cosn > .03, D / np.maximum(cosn, .03), 0); vis = np.clip(cv2.medianBlur(np.clip(vis, 0, 1).astype(np.float32), 3), 0, 1)
vis = cv2.bilateralFilter(vis, 5, .25, 1.6)
cv2.imwrite(f'{out}/sun.webp', (vis * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 90])
for n in BAKED:
    nn = objs[n].data.materials[0].node_tree; nn.links.new(next(x for x in nn.nodes if x.type == 'BSDF_DIFFUSE').outputs[0], next(x for x in nn.nodes if x.type == 'OUTPUT_MATERIAL').inputs[0])

# ---- light at chest height, every 25 cm, for lighting the skater as he moves ----
GX, GZ, CELL = 120, 202, .25
dg = bpy.context.evaluated_depsgraph_get(); vs, fs, uvs = [], [], []
hide = [objs[k] for k in ('foliage', 'litter', 'iron', 'glass', 'bark') if k in objs]
for o_ in hide: o_.hide_viewport = True
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
for j in range(GZ):
    for i in range(GX):
        x, z = -15 + (i + .5) * CELL, -26 + (j + .5) * CELL
        ok, loc, *_ = sc.ray_cast(dg, Vector((x, -z, 2.6)), Vector((0, 0, -1)))
        y = (loc.z if ok else 0) + .95; k = len(vs); r = .02
        vs += [(x - r, -z - r, y), (x + r, -z - r, y), (x + r, -z + r, y), (x - r, -z + r, y)]; fs.append((k, k + 1, k + 2, k + 3))
        u0, v0 = i / GX, 1 - (j + 1) / GZ; du, dv = 1 / GX, 1 / GZ
        uvs += [(u0, v0), (u0 + du, v0), (u0 + du, v0 + dv), (u0, v0 + dv)]
for o_ in hide: o_.hide_viewport = False
pm = bpy.data.meshes.new('grid'); pm.from_pydata(vs, [], fs); l_ = pm.uv_layers.new(name='Light'); l_.data.foreach_set('uv', np.array(uvs, np.float32).ravel())
mt = bpy.data.materials.new('grid'); mt.use_nodes = True; pm.materials.append(mt); po = bpy.data.objects.new('grid', pm); sc.collection.objects.link(po)
for a_ in ('visible_diffuse', 'visible_glossy', 'visible_shadow', 'visible_camera', 'visible_transmission'): setattr(po, a_, False)
def grid_bake(spp, passes):
    im_ = bpy.data.images.new('g', GX, GZ, float_buffer=True); im_.colorspace_settings.name = 'Non-Color'
    t_ = mt.node_tree.nodes.get('bake') or mt.node_tree.nodes.new('ShaderNodeTexImage'); t_.name = 'bake'; t_.image = im_; mt.node_tree.nodes.active = t_
    bpy.ops.object.select_all(action='DESELECT'); po.select_set(True); bpy.context.view_layer.objects.active = po; cy.samples = spp
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=0, use_clear=True, uv_layer='Light')
    q_ = np.empty(GX * GZ * 4, np.float32); im_.pixels.foreach_get(q_); return q_.reshape(GZ, GX, 4)[::-1, :, :3] * np.pi
bg.inputs['Strength'].default_value = 0; sd.energy = 1; sd.color = (1, 1, 1)
gs = np.clip(grid_bake(64, {'DIRECT'})[..., 0] / to_sun.z, 0, 1)
bg.inputs['Strength'].default_value = 1; sd.energy = 0; ge = grid_bake(128, {'DIRECT', 'INDIRECT'})
sd.energy = float(SUN_E.max()); sd.color = tuple(SUN_E / SUN_E.max()); bg.inputs['Strength'].default_value = 0; ge = ge + grid_bake(128, {'INDIRECT'})
gl = ge @ [.2126, .7152, .0722]; print('grid', gs.mean(), gl.mean(), np.percentile(gl, 90))
import base64
b64 = lambda a_: base64.b64encode((np.clip(a_, 0, 1) * 255 + .5).astype(np.uint8).tobytes()).decode()
json.dump(dict(w=GX, h=GZ, sun=b64(gs), ambient=b64(np.sqrt(np.clip(gl, 0, 12) / 12))), open(f'{out}/grid.json', 'w'))
bpy.data.objects.remove(po)

# ---- probe from skater height ----
bg.inputs['Strength'].default_value = 1; sd.energy = float(SUN_E.max()); sd.color = tuple(SUN_E / SUN_E.max())
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
cam.type = 'PANO'
try: cam.panorama_type = 'EQUIRECTANGULAR'
except Exception: cam.cycles.panorama_type = 'EQUIRECTANGULAR'
co.location = (-1.5, -6.5, 1.25); co.rotation_euler = (np.pi / 2, 0, -np.pi / 2)  # looks along +X, matching three's u = .5
sc.render.resolution_x, sc.render.resolution_y = 1024, 512; sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32' if '32' in [i.identifier for i in sc.render.image_settings.bl_rna.properties['color_depth'].enum_items] else '16'
sc.render.filepath = '/tmp/probe.exr'; cy.samples = 16 if QUICK else 192
try: cy.use_denoising = True
except Exception as ex: print('no denoise', ex)
os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
bpy.ops.render.render(write_still=True)
im = bpy.data.images.load('/tmp/probe.exr'); im.colorspace_settings.name = 'Non-Color'; w_, h_ = im.size; px = np.empty(w_ * h_ * im.channels, np.float32); im.pixels.foreach_get(px)
pr = px.reshape(h_, w_, im.channels)[::-1, :, :3]; save_hdr(f'{out}/probe.hdr', cv2.resize(pr, (512, 256), interpolation=cv2.INTER_AREA))

# ---- geometry out ----
bpy.ops.object.select_all(action='DESELECT')
for n, ob in objs.items():
    ob.select_set(True); m = ob.data.materials[0]; m.use_nodes = False
    if 'Light' in ob.data.uv_layers: ob.data.uv_layers['UVMap'].active_render = True; ob.data.uv_layers.active = ob.data.uv_layers['UVMap']
bpy.ops.export_scene.gltf(filepath=f'{out}/plaza.glb', export_format='GLB', use_selection=True, export_yup=True, export_image_format='NONE', export_animations=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
print('done')
