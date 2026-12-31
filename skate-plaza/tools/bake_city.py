"""Path-traces a city district with Cycles.

  city/export.ts -> <id>.bin -> this -> public/assets/<id>/{city.bin, light.webp, sun.webp, probe.hdr, grid.json}

Large flat surfaces get light maps (light = sky plus every bounce, E = 12 v^2; sun = visible part of the sun's disc).
Everything small (trim, props, vehicles, leaves) is lit per corner by tiny probe quads, stored in vertex colours.
"""
import bpy, json, sys, os, time, gzip, base64, numpy as np, cv2
from mathutils import Vector
cid, src, out, hdri = sys.argv[1:5]
Q = sys.argv[5] if len(sys.argv) > 5 else 'full'
S1, SPP1, S2, SPP2, SPPV, SPPL = dict(quick=(1024, 12, 2048, 6, 12, 16), full=(2048, 64, 4096, 28, 64, 80))[Q]
os.makedirs(out, exist_ok=True)
SUN = np.array([.74, .56, -.66]); SUN /= np.linalg.norm(SUN); SUN_E = np.array([7.6, 5.95, 3.95])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; cy = sc.cycles
cy.device = 'CPU'; cy.max_bounces = 5; cy.diffuse_bounces = 4; cy.sample_clamp_indirect = 8; cy.use_adaptive_sampling = False; cy.transparent_max_bounces = 12
sc.view_settings.view_transform = 'Raw' if 'Raw' in [i.identifier for i in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'

h = cv2.imread(hdri, -1)[..., ::-1].astype(np.float32); H, W = h.shape[:2]
h *= np.minimum(1, 9 / np.maximum(h @ [.2126, .7152, .0722], 1e-4))[..., None]; h *= np.array([1.12, 1.0, .84])
h = np.roll(h, int(round((np.arctan2(SUN[2], SUN[0]) / (2 * np.pi) + .5 - .599) * W)), axis=1)
h[H // 2 + int(.004 * H):] = np.array([.30, .24, .18]) * 1.4
def save_hdr(p, a): cv2.imwrite(p, a[..., ::-1].astype(np.float32))
wp = f'/tmp/world_{cid}.hdr'; save_hdr(wp, h)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(wp); tc = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tc.outputs['Generated'], env.inputs['Vector'])
bg = next(n for n in nt.nodes if n.type == 'BACKGROUND'); nt.links.new(env.outputs['Color'], bg.inputs['Color'])
sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = 1; sd.angle = np.radians(1.5); so = bpy.data.objects.new('sun', sd); sc.collection.objects.link(so)
to_sun = Vector((SUN[0], -SUN[2], SUN[1])); so.rotation_mode = 'QUATERNION'; so.rotation_quaternion = to_sun.to_track_quat('Z', 'Y')
def sky(on): bg.inputs['Strength'].default_value = 1 if on else 0
def sun(e, white=False): sd.energy = float(SUN_E.max()) * e if not white else e; sd.color = (1, 1, 1) if white else tuple(SUN_E / SUN_E.max())

ALB = dict(road=(.10, .096, .09), walk=(.36, .33, .29), slab=(.33, .30, .26), concrete=(.40, .36, .305), smoothConcrete=(.40, .355, .30), kerb=(.34, .33, .30), granite=(.50, .47, .42), stone=(.8, .78, .74), brick=(.30, .155, .10),
           plaster=(.74, .72, .68), pavers=(.30, .20, .15), court=(.13, .16, .15), wood=(.24, .16, .09), steel=(.45, .44, .42), darkSteel=(.2, .19, .18), iron=(.10, .10, .10), bronze=(.12, .10, .06), glass=(.05, .06, .07), carglass=(.03, .03, .03),
           lens=(.6, .55, .45), shutter=(.6, .6, .6), sign=(.4, .35, .3), poster=(.45, .4, .32), cloth=(.8, .8, .8), paint=(1, 1, 1), carpaint=(1, 1, 1), leaf=(1, 1, 1), rubber=(1, 1, 1), bark=(.12, .09, .07), foliage=(1, 1, 1), water=(.03, .05, .05), far=(1, 1, 1), line=(.8, .8, .8), earth=(.08, .055, .04), lamp=(1, 1, 1), bag=(.03, .03, .03))
raw = open(f'{src}/{cid}.bin', 'rb').read(); head = json.load(open(f'{src}/{cid}.head.json'))
def A(at, n, k, t=np.float32): return np.frombuffer(raw, t, n * k, at).reshape(n, k)
B3 = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)
meshes = []
for e in head['meshes']:
    n = e['count']; m = dict(mat=e['mat'], mapped=e['mapped'], P=A(e['pos'], n, 3).copy(), N=A(e['nor'], n, 3).copy(), U=A(e['uv'], n, 2).copy(), C=A(e['col'], n, 3).copy(), L=A(e['lm'], n, 2).copy(), G=A(e['group'], n, 1, np.int32)[:, 0].copy())
    # Corrected winding is guaranteed by the kit; Blender wants its own axes.
    meshes.append(m)
def build(m, i):
    n = len(m['P']); t = n // 3; me = bpy.data.meshes.new(f"{m['mat']}{i}"); me.vertices.add(n); me.vertices.foreach_set('co', B3(m['P']).astype(np.float32).ravel())
    me.loops.add(n); me.loops.foreach_set('vertex_index', np.arange(n, dtype=np.int32)); me.polygons.add(t); me.polygons.foreach_set('loop_start', np.arange(0, n, 3, dtype=np.int32)); me.update(calc_edges=True)
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); ca.data.foreach_set('color', np.hstack([m['C'] * np.array(ALB[m['mat']]), np.ones((n, 1))]).astype(np.float32).ravel())
    if m['mapped']: uv = me.uv_layers.new(name='Light'); uv.data.foreach_set('uv', np.stack([m['L'][:, 0], 1 - m['L'][:, 1]], 1).astype(np.float32).ravel())
    mt = bpy.data.materials.new(me.name); mt.use_nodes = True; nn = mt.node_tree
    for x in list(nn.nodes): nn.nodes.remove(x)
    o = nn.nodes.new('ShaderNodeOutputMaterial'); df = nn.nodes.new('ShaderNodeBsdfDiffuse'); at = nn.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Color'; nn.links.new(at.outputs[0], df.inputs[0]); surf = df.outputs[0]
    if m['mat'] in ('foliage', 'cloth'):
        tr = nn.nodes.new('ShaderNodeBsdfTranslucent'); mx = nn.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .45 if m['mat'] == 'foliage' else .25; nn.links.new(at.outputs[0], tr.inputs[0]); nn.links.new(df.outputs[0], mx.inputs[1]); nn.links.new(tr.outputs[0], mx.inputs[2]); surf = mx.outputs[0]
    if m['mat'] == 'leaf':
        uvt = me.uv_layers.new(name='Card'); uvt.data.foreach_set('uv', m['U'].astype(np.float32).ravel()); un_ = nn.nodes.new('ShaderNodeUVMap'); un_.uv_map = 'Card'; im_ = nn.nodes.new('ShaderNodeTexImage'); im_.image = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'city', 'leaf.png')); im_.interpolation = 'Closest'; nn.links.new(un_.outputs[0], im_.inputs[0])
        rgb = nn.nodes.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (.17, .24, .055, 1); nn.links.new(rgb.outputs[0], df.inputs[0]); tr = nn.nodes.new('ShaderNodeBsdfTranslucent'); nn.links.new(rgb.outputs[0], tr.inputs[0]); mx = nn.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .45; nn.links.new(df.outputs[0], mx.inputs[1]); nn.links.new(tr.outputs[0], mx.inputs[2])
        cut = nn.nodes.new('ShaderNodeMath'); cut.operation = 'GREATER_THAN'; cut.inputs[1].default_value = .4; nn.links.new(im_.outputs['Alpha'], cut.inputs[0]); tp = nn.nodes.new('ShaderNodeBsdfTransparent'); m2 = nn.nodes.new('ShaderNodeMixShader'); nn.links.new(cut.outputs[0], m2.inputs[0]); nn.links.new(tp.outputs[0], m2.inputs[1]); nn.links.new(mx.outputs[0], m2.inputs[2]); surf = m2.outputs[0]
    if m['mat'] == 'mesh':
        tp = nn.nodes.new('ShaderNodeBsdfTransparent'); mx = nn.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .8; nn.links.new(df.outputs[0], mx.inputs[1]); nn.links.new(tp.outputs[0], mx.inputs[2]); surf = mx.outputs[0]
    nn.links.new(surf, o.inputs[0]); me.materials.append(mt); ob = bpy.data.objects.new(me.name, me); sc.collection.objects.link(ob); m['ob'] = ob
ALB['mesh'] = (.4, .4, .4)
for i, m in enumerate(meshes): build(m, i)
for m in meshes:   # the hazy skyline is scenery: it must not shade the street
    if m['mat'] in ('far', 'line'):   # nor may road paint shade the asphalt it sits on
        for a_ in ('visible_diffuse', 'visible_glossy', 'visible_shadow', 'visible_transmission'): setattr(m['ob'], a_, False)
mapped = [m['ob'] for m in meshes if m['mapped']]
# Scanned models are drawn by the game; here they only block and bounce light.
from mathutils import Matrix
lay = json.load(open(f'{src}/{cid}.layout.json')); PR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'props'); shapes = {}
gm = bpy.data.materials.new('prop'); gm.use_nodes = True; props = []
for pr in lay.get('props', []):
    pid = 'sedan' if pr['id'] == 'cab' else pr['id']
    if pid not in shapes:
        before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{PR}/{pid}.glb'); new = [o for o in bpy.data.objects if o not in before]; shapes[pid] = [(o.data, o.matrix_world.copy()) for o in new if o.type == 'MESH']
        for o in new: bpy.data.objects.remove(o)
        for d_, _ in shapes[pid]: d_.materials.clear(); d_.materials.append(gm)
    M = Matrix.Translation((pr['x'], -pr['z'], pr['y'])) @ Matrix.Rotation(pr['yaw'], 4, 'Z') @ (Matrix.Translation((0, 0, .083)) @ Matrix.Rotation(np.pi / 2, 4, 'X') @ Matrix.Translation((0, 0, -.3)) if pr.get('tilt') else Matrix())
    for d_, mw in shapes[pid]: o = bpy.data.objects.new('prop', d_); o.matrix_world = M @ mw; sc.collection.objects.link(o); props.append(o)
print('props', len(lay.get('props', [])), flush=True)
lamps = []
for l in head['lamps']:
    d_ = bpy.data.lights.new('lamp', 'POINT'); d_.energy = l['w']; d_.color = l['c']; d_.shadow_soft_size = l['r']; o = bpy.data.objects.new('lamp', d_); o.location = (l['p'][0], -l['p'][2], l['p'][1]); sc.collection.objects.link(o); o.hide_render = True; lamps.append(o)
def lights(on):
    for o in lamps: o.hide_render = not on
print(cid, 'triangles', sum(len(m['P']) for m in meshes) // 3, 'atlas metres', head['side'], 'cm per sun texel', 100 * head['side'] / S2, flush=True)

def target(objs, img):
    for ob in objs:
        n_ = ob.data.materials[0].node_tree; t = n_.nodes.get('bake') or n_.nodes.new('ShaderNodeTexImage'); t.name = 'bake'; t.image = img; n_.nodes.active = t
def bake(objs, wd, hg, spp, passes, margin, kind='DIFFUSE'):
    img = bpy.data.images.new('b', wd, hg, float_buffer=True, alpha=True); img.colorspace_settings.name = 'Non-Color'; target(objs, img)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs: ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; cy.samples = spp; t = time.time()
    kw = dict(pass_filter=passes) if kind == 'DIFFUSE' else {}
    bpy.ops.object.bake(type=kind, margin=margin, margin_type='EXTEND', use_clear=True, uv_layer='Light', **kw)
    px = np.empty(wd * hg * 4, np.float32); img.pixels.foreach_get(px); bpy.data.images.remove(img); print('baked', len(objs), wd, hg, spp, passes, round(time.time() - t), 's', flush=True)
    return px.reshape(hg, wd, 4)[::-1].copy()

# ---- light maps ----
sky(1); sun(0); E = bake(mapped, S1, S1, SPP1, {'DIRECT', 'INDIRECT'}, 2)[..., :3] * np.pi
sky(0); sun(1); E += bake(mapped, S1, S1, SPP1, {'INDIRECT'}, 2)[..., :3] * np.pi
E = np.expm1(cv2.bilateralFilter(np.log1p(E).astype(np.float32), 7, .12, 2.2))
v = np.sqrt(np.clip(E, 0, 12) / 12) * 255; v = np.clip(v + np.random.default_rng(1).random(v.shape), 0, 255).astype(np.uint8)
cv2.imwrite(f'{out}/light.webp', v[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 95])
sky(0); sun(0); lights(True); cy.sample_clamp_direct = 4; cy.sample_clamp_indirect = 2; K = bake(mapped, S1, S1, SPPL, {'DIRECT', 'INDIRECT'}, 2)[..., :3] * np.pi; lights(False); cy.sample_clamp_direct = 0; cy.sample_clamp_indirect = 8
K = np.stack([cv2.medianBlur(K[..., i].astype(np.float32), 5) for i in range(3)], -1); K = np.expm1(cv2.bilateralFilter(np.log1p(K).astype(np.float32), 7, .14, 2.2)); print('lamps mean', K.mean((0, 1)), 'p99', np.percentile(K, 99))
v = np.sqrt(np.clip(K, 0, 12) / 12) * 255; v = np.clip(v + np.random.default_rng(2).random(v.shape), 0, 255).astype(np.uint8); cv2.imwrite(f'{out}/lamps.webp', v[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 90])
sun(1, True); D = bake(mapped, S2, S2, SPP2, {'DIRECT'}, 2)[..., 0] * np.pi
# Divide by the cosine, which is constant per flat chart: bake it as emission.
old = {}
for ob in mapped:
    n_ = ob.data.materials[0].node_tree; g = n_.nodes.new('ShaderNodeNewGeometry'); d_ = n_.nodes.new('ShaderNodeVectorMath'); d_.operation = 'DOT_PRODUCT'; d_.inputs[1].default_value = to_sun; em = n_.nodes.new('ShaderNodeEmission')
    n_.links.new(g.outputs['Normal'], d_.inputs[0]); n_.links.new(d_.outputs['Value'], em.inputs['Strength']); ou = next(x for x in n_.nodes if x.type == 'OUTPUT_MATERIAL'); old[ob.name] = ou.inputs[0].links[0].from_socket; n_.links.new(em.outputs[0], ou.inputs[0])
cosn = bake(mapped, S2, S2, 1, None, 2, 'EMIT')[..., 0]
for ob in mapped: n_ = ob.data.materials[0].node_tree; n_.links.new(old[ob.name], next(x for x in n_.nodes if x.type == 'OUTPUT_MATERIAL').inputs[0])
vis = np.where(cosn > .03, D / np.maximum(cosn, .03), 0); vis = cv2.medianBlur(np.clip(vis, 0, 1).astype(np.float32), 3); vis = cv2.bilateralFilter(vis, 5, .25, 1.4)
cv2.imwrite(f'{out}/sun.webp', (np.clip(vis, 0, 1) * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 88])

# ---- probe quads: light at arbitrary points and normals ----
def probes(P, N, spp_sky, spp_sun):
    """P, N in Blender axes. Returns irradiance (n,3) and sun visibility (n)."""
    n = len(P); wd = int(np.ceil(np.sqrt(n))); hg = int(np.ceil(n / wd)); N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-6)
    ref = np.where(np.abs(N[:, 2:3]) < .9, np.array([[0., 0, 1]]), np.array([[1., 0, 0]])); T = np.cross(ref, N); T /= np.linalg.norm(T, axis=1, keepdims=True); K = np.cross(N, T); r = .002
    V = np.stack([P - T * r - K * r, P + T * r - K * r, P + T * r + K * r, P - T * r + K * r], 1).reshape(-1, 3)
    i = np.arange(n); u0 = (i % wd) / wd; v0 = 1 - (i // wd + 1) / hg; du, dv = 1 / wd, 1 / hg
    UV = np.stack([np.stack([u0, v0], 1), np.stack([u0 + du, v0], 1), np.stack([u0 + du, v0 + dv], 1), np.stack([u0, v0 + dv], 1)], 1).reshape(-1, 2)
    me = bpy.data.meshes.new('probes'); me.vertices.add(n * 4); me.vertices.foreach_set('co', V.astype(np.float32).ravel()); me.loops.add(n * 4); me.loops.foreach_set('vertex_index', np.arange(n * 4, dtype=np.int32)); me.polygons.add(n); me.polygons.foreach_set('loop_start', np.arange(0, n * 4, 4, dtype=np.int32)); me.update(calc_edges=True)
    l_ = me.uv_layers.new(name='Light'); l_.data.foreach_set('uv', UV.astype(np.float32).ravel()); mt = bpy.data.materials.new('p'); mt.use_nodes = True
    for x in list(mt.node_tree.nodes): mt.node_tree.nodes.remove(x)
    o = mt.node_tree.nodes.new('ShaderNodeOutputMaterial'); df = mt.node_tree.nodes.new('ShaderNodeBsdfDiffuse'); df.inputs[0].default_value = (1, 1, 1, 1); mt.node_tree.links.new(df.outputs[0], o.inputs[0]); me.materials.append(mt)
    ob = bpy.data.objects.new('probes', me); sc.collection.objects.link(ob)
    for a_ in ('visible_diffuse', 'visible_glossy', 'visible_shadow', 'visible_camera', 'visible_transmission'): setattr(ob, a_, False)
    flat = lambda a_: a_.reshape(-1, 4)[:n, :3] * np.pi
    sky(0); sun(1, True); s = flat(bake([ob], wd, hg, spp_sun, {'DIRECT'}, 0))[:, 0]; cs = N @ np.array(to_sun); s = np.where(cs > .02, np.clip(s / np.maximum(cs, .02), 0, 1), 0)
    sky(1); sun(0); e = flat(bake([ob], wd, hg, spp_sky, {'DIRECT', 'INDIRECT'}, 0)); sky(0); sun(1); e = e + flat(bake([ob], wd, hg, spp_sky, {'INDIRECT'}, 0))
    sun(0); lights(True); k_ = flat(bake([ob], wd, hg, max(16, spp_sky // 2), {'DIRECT', 'INDIRECT'}, 0)); lights(False)
    bpy.data.objects.remove(ob); return e, s, k_

allP, allN, back = [], [], []
for m in meshes:
    if m['mapped']: continue
    P, N = B3(m['P']), B3(m['N']); t = P.reshape(-1, 3, 3); cen = t.mean(1, keepdims=True); face = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); face /= np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-9)
    ins = (t * .72 + cen * .28).reshape(-1, 3) + np.repeat(face, 3, 0) * .004
    if m['mat'] in ('foliage', 'leaf'):   # one sample per leaf
        _, first, inv = np.unique(m['G'][::3], return_index=True, return_inverse=True); p_ = cen[first, 0] + face[first] * .01; n_ = N.reshape(-1, 3, 3)[first, 0]; m['probe'] = np.repeat(inv.reshape(-1), 3)
    else:                       # shared corners share a sample
        key = np.hstack([np.round(P * 500), np.round(N * 20)]).astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); p_ = ins[first]; n_ = N[first]; m['probe'] = inv.reshape(-1)
    m['at'] = sum(len(x) for x in allP); allP.append(p_); allN.append(n_)
P_, N_ = np.concatenate(allP), np.concatenate(allN); print('corner probes', len(P_), flush=True)
e, s, kl = probes(P_, N_, SPPV, max(8, SPPV // 5))
for m in meshes:
    n = len(m['P'])
    if m['mapped']: m['lit'] = np.zeros((n, 4), np.uint8); m['glow'] = np.zeros((n, 4), np.uint8); continue
    k = m['probe'] + m['at']; q = np.sqrt(np.clip(e[k], 0, 12) / 12); m['lit'] = (np.clip(np.hstack([q, s[k][:, None]]), 0, 1) * 255 + .5).astype(np.uint8); m['glow'] = np.hstack([(np.sqrt(np.clip(kl[k], 0, 12) / 12) * 255 + .5).astype(np.uint8), np.full((n, 1), 255, np.uint8)])

# ---- light at chest height every 50 cm, for people and vehicles ----
b = lay['bounds']; CELL = .5; GX = int(round((b['x1'] - b['x0']) / CELL)); GZ = int(round((b['z1'] - b['z0']) / CELL))
hide = props + [m['ob'] for m in meshes if m['mat'] in ('foliage', 'leaf', 'lamp', 'cloth', 'iron', 'bark', 'steel', 'glass', 'paint', 'carpaint', 'carglass', 'mesh', 'wood')]
for o in hide: o.hide_viewport = True
bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); pts = np.zeros((GZ * GX, 3))
for j in range(GZ):
    for i in range(GX):
        x, z = b['x0'] + (i + .5) * CELL, b['z0'] + (j + .5) * CELL; ok, loc, *_ = sc.ray_cast(dg, Vector((x, -z, 4.2)), Vector((0, 0, -1))); pts[j * GX + i] = (x, -z, (loc.z if ok else 0) + 1.0)
for o in hide: o.hide_viewport = False
ge, gs, gk = probes(pts, np.tile([[0., 0, 1]], (len(pts), 1)), 32 if Q == 'quick' else 96, 24)
lum = ge @ [.2126, .7152, .0722]; b64 = lambda a_: base64.b64encode((np.clip(a_, 0, 1) * 255 + .5).astype(np.uint8).tobytes()).decode()
json.dump(dict(x0=b['x0'], z0=b['z0'], cell=CELL, w=GX, h=GZ, sun=b64(gs), ambient=b64(np.sqrt(np.clip(lum, 0, 12) / 12)), lamps=b64(np.sqrt(np.clip(gk @ [.2126, .7152, .0722], 0, 12) / 12))), open(f'{out}/grid.json', 'w')); print('grid sun', gs.mean(), 'ambient', lum.mean(), np.percentile(lum, 90), flush=True)

# ---- probe for reflections and ambient on moving things ----
sky(1); sun(1); at = dict(lagos=(-2, 1.4, 6), newyork=(16, 1.6, -26))[cid]
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.type = 'PANO'
try: cam.panorama_type = 'EQUIRECTANGULAR'
except Exception: cam.cycles.panorama_type = 'EQUIRECTANGULAR'
co.location = (at[0], -at[2], at[1]); co.rotation_euler = (np.pi / 2, 0, -np.pi / 2)
sc.render.resolution_x, sc.render.resolution_y = 1024, 512; sc.render.resolution_percentage = 100; sc.render.image_settings.file_format = 'OPEN_EXR'
sc.render.filepath = f'/tmp/probe_{cid}.exr'; cy.samples = 24 if Q == 'quick' else 160
try: cy.use_denoising = True
except Exception: pass
def shoot(name):
    bpy.ops.render.render(write_still=True); im = bpy.data.images.load(sc.render.filepath); im.reload(); im.colorspace_settings.name = 'Non-Color'; w_, h_ = im.size; px = np.empty(w_ * h_ * im.channels, np.float32); im.pixels.foreach_get(px)
    pr = px.reshape(h_, w_, im.channels)[::-1, :, :3].copy(); bpy.data.images.remove(im); save_hdr(f'{out}/{name}.hdr', cv2.resize(pr, (512, 256), interpolation=cv2.INTER_AREA)); return pr, w_, h_
pr, w_, h_ = shoot('probe')
up = pr[: h_ // 2]; th = (np.arange(h_ // 2) + .5) / h_ * np.pi; amb = (up @ [.2126, .7152, .0722] * (np.sin(th) * np.cos(th))[:, None]).sum() * (np.pi / h_) * (2 * np.pi / w_); print('open ambient at probe', amb)
# The same spot after dark: moonlight from where the sun was, a deep blue sky with the city's glow at its foot, and the lamps.
H2 = 256; el = (.5 - (np.arange(H2) + .5) / H2) * np.pi; ngt = np.zeros((H2, 512, 3), np.float32); up_ = np.clip(np.sin(el), 0, 1)[:, None, None]; ngt[:] = np.array([.020, .032, .075]) * (1 - .55 * up_) + np.array([.16, .085, .04]) * np.exp(-up_ * 9); ngt[el < 0] = (.01, .01, .012)
np_ = f'/tmp/night_{cid}.hdr'; save_hdr(np_, ngt); env.image = bpy.data.images.load(np_); sky(1); sd.color = (.42, .62, 1); sd.energy = .5; lights(True); shoot('night')

# ---- geometry out: indexed, quantised, gzipped ----
blob, hd, at_ = [], [], 0
def put(a):
    global at_
    d = a.tobytes(); d += b'\0' * (-len(d) % 4); blob.append(d); o = at_; at_ += len(d); return o
for m in meshes:
    rows = np.zeros(len(m['P']), dtype=[('p', '<i4', 3), ('n', 'i1', 4), ('u', '<i4', 2), ('c', 'u1', 4), ('l', 'u1', 4), ('g', 'u1', 4), ('m', '<u2', 2)])
    rows['p'] = np.round(m['P'] * 2000); rows['n'][:, :3] = np.round(np.clip(m['N'], -1, 1) * 127); rows['u'] = np.round(m['U'] * 2000); rows['c'][:, :3] = np.round(np.sqrt(np.clip(m['C'], 0, 1)) * 255); rows['c'][:, 3] = 255; rows['l'] = m['lit']; rows['g'] = m['glow']; rows['m'] = np.round(np.clip(m['L'], 0, 1) * 65535)
    if m['mat'] in ('foliage', 'leaf'): rows['c'][:, 3] = (m['G'] * 37) % 255
    un, inv = np.unique(rows, return_inverse=True); inv = inv.reshape(-1); n = len(un)
    hd.append(dict(mat=m['mat'], mapped=m['mapped'], verts=n, index=put(inv.astype('<u4')), count=len(inv), p=put((un['p'] / 2000).astype('<f4')), n=put(un['n']), u=put((un['u'] / 2000).astype('<f4')), c=put(un['c']), l=put(un['l']), g=put(un['g']), m=put(un['m'])))
hj = json.dumps(dict(meshes=hd, ambient=float(amb))).encode(); hj += b' ' * (-len(hj) % 4)
data = np.array([len(hj)], '<u4').tobytes() + hj + b''.join(blob); open(f'{out}/city.bin', 'wb').write(gzip.compress(data, 9)); print('verts', sum(x['verts'] for x in hd), 'raw MB', len(data) / 1e6, 'gz', os.path.getsize(f'{out}/city.bin') / 1e6)
