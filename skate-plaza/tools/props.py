"""Prepares the free 3D models for the game (sources and licences are listed in CREDITS.md).

Cars: scaled to life size, nose along +X, paint area made neutral so it can be tinted, wheels split off so they roll.
Props: textures cut to size and converted to WebP. Every model becomes <id>.glb + <id>_c/_n/_r.webp.
"""
import bpy, sys, os, glob, numpy as np, cv2, json
from mathutils import Matrix, Vector
free, out = sys.argv[1:3]
V = f'{free}/auto/05_GLB_ASSETS/Complete_Vehicles'
F, E, P = f'{free}/polyhaven-models-furniture', f'{free}/pm-electronics-and-appliances', f'{free}/phv'
def pick(im): a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(im.size[1], im.size[0], 4)[::-1].copy()
def textures(mat):
    nt = mat.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); r = {}
    def back(s):
        while s.links:
            n = s.links[0].from_node
            if n.type == 'TEX_IMAGE': return n.image
            s = next((i for i in n.inputs if i.links), None)
            if s is None: return None
    r['c'] = back(b.inputs['Base Color']); r['r'] = back(b.inputs['Roughness']); r['n'] = back(b.inputs['Normal']); return r
def srgb(a): return np.where(a <= .0031308, a * 12.92, 1.055 * np.maximum(a, 1e-6) ** (1 / 2.4) - .055)
def save(name, a, size, q=88, alpha=False):
    a = cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA); a = (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
    cv2.imwrite(f'{out}/{name}.webp', cv2.cvtColor(a, cv2.COLOR_RGBA2BGRA) if alpha else a[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, q])
def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=path)
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in ms: o.data.transform(o.matrix_world); o.parent = None; o.matrix_world = Matrix()
    return ms
def bounds(ms): c = np.concatenate([np.array([v.co for v in o.data.vertices]) for o in ms]); return c.min(0), c.max(0)
def export(name): 
    for o in bpy.data.objects:
        if o.type != 'MESH': bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=f'{out}/{name}.glb', export_format='GLB', use_selection=True, export_yup=True, export_image_format='NONE', export_animations=False)
info = {}

for name, path, length, hue in (('sedan', f'{V}/Generic_Sedan_AI/teal-sedan-car.glb', 4.7, (140, 200)), ('suv', f'{V}/Generic_SUV_AI/compact-suv.glb', 4.4, (195, 250))):
    ms = load(path); o = ms[0]; t = textures(o.data.materials[0])
    lo, hi = bounds(ms); k = length / (hi - lo).max(); c = (lo + hi) / 2
    # Imported: length along Y (glTF Z), nose at -Y. Turn the nose to +X.
    o.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-Vector((c[0], c[1], lo[2])))); o.data.transform(Matrix.Rotation(np.pi / 2, 4, 'Z'))
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = .62; bpy.ops.object.modifier_apply(modifier='d')
    co = np.array([v.co for v in o.data.vertices]); W = co[:, 1].max(); centres = []
    for sx in (1, -1):
        for sy in (1, -1):
            low = co[(co[:, 2] < .03) & (np.sign(co[:, 0]) == sx) & (np.sign(co[:, 1]) == sy)]; cx = np.median(low[:, 0])
            near = co[(abs(co[:, 0] - cx) < .5) & (np.sign(co[:, 1]) == sy) & (co[:, 2] < .75) & (abs(co[:, 1]) > W * .62)]
            # Radius: the tyre is the only thing touching the ground, and the hub sits one radius up.
            edge = near[(near[:, 2] < .12)]; r = np.median((edge[:, 0] - cx) ** 2 / (2 * np.maximum(edge[:, 2], .004)) + edge[:, 2] / 2); centres.append((cx, sy, float(np.clip(r, .28, .42))))
    r = dict(sedan=.335, suv=.362)[name]; print(name, 'wheels', centres, 'r', r)
    fc = np.array([np.mean([o.data.vertices[i].co for i in p.vertices], 0) for p in o.data.polygons]); far = np.array([max(np.hypot(o.data.vertices[i].co.x - centres[0][0], o.data.vertices[i].co.z - r) for i in p.vertices) for p in o.data.polygons])
    tag = np.zeros(len(fc), int); vs = np.array([v.co for v in o.data.vertices])
    for w, (cx, sy, _) in enumerate(centres):
        for i, p in enumerate(o.data.polygons):
            q = vs[list(p.vertices)]
            if np.sign(fc[i, 1]) == sy and abs(fc[i, 1]) > W * .52 and np.hypot(q[:, 0] - cx, q[:, 2] - r).max() < r * 1.03: tag[i] = w + 1
    print(name, 'faces', len(tag), 'in wheels', [(tag == i).sum() for i in range(1, 5)])
    import bmesh
    for w in range(5):
        me = o.data.copy(); bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[f for f in bm.faces if tag[f.index] != w], context='FACES'); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new('body' if w == 0 else f'wheel{w}', me); bpy.context.scene.collection.objects.link(ob)
        if w: cx, sy, _ = centres[w - 1]; y0 = np.mean([v.co.y for v in me.vertices]); me.transform(Matrix.Translation((-cx, -y0, -r))); ob.location = (cx, y0, r)
        for pl in me.polygons: pl.use_smooth = True
    bpy.data.objects.remove(o)
    lo, hi = bounds([x for x in bpy.data.objects if x.name == 'body']); info[name] = dict(size=[float(x) for x in (hi - lo)], wheel=r)
    c = pick(t['c'])[..., :3]; c = c if t['c'].colorspace_settings.name != 'Non-Color' else c
    s = c; hsv = cv2.cvtColor(s.astype(np.float32), cv2.COLOR_RGB2HSV); m = ((hsv[..., 0] > hue[0]) & (hsv[..., 0] < hue[1]) & (hsv[..., 1] > .28) & (hsv[..., 2] > .06)).astype(np.float32); m = cv2.GaussianBlur(cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5))), (0, 0), 1.2)
    lum = s @ np.array([.3, .59, .11]); ref = np.percentile(lum[m > .9], 60); print(name, 'paint share', m.mean().round(2), 'ref', ref.round(3))
    grey = np.clip(lum / ref, .3, 1.35)[..., None] * .74; s = s * (1 - m[..., None]) + grey * m[..., None]
    save(f'{name}_c', s, 1024, 88); rr = pick(t['r']); mm = cv2.resize(m, rr.shape[1::-1], interpolation=cv2.INTER_AREA); save(f'{name}_r', np.dstack([mm, rr[..., 1], rr[..., 2]]), 1024, 90)
    if t['n']: save(f'{name}_n', pick(t['n'])[..., :3], 1024, 90)
    export(name)

for name, path, size, keep in (('chair', f'{F}/plastic_monobloc_chair_01', 512, .45), ('bench', f'{F}/painted_wooden_bench', 1024, 1), ('handtruck', f'{F}/hand_truck', 512, .3), ('boombox', f'{E}/boombox', 1024, .5), ('camcorder', f'{E}/vintage_video_camera', 1024, .5), ('tyre', f'{P}/old_tyre', 512, .6), ('covered', f'{P}/covered_car', 1024, 1), ('payphone', f'{E}/korean_public_payphone_01', 1024, .12), ('barber', f'{F}/BarberShopChair_01', 512, 1), ('cafe', f'{F}/outdoor_table_chair_set_01', 512, .7)):
    ms = load(glob.glob(f'{path}/1k/*.gltf')[0])
    # One material per prop keeps it to one draw call; keep the main texture set.
    mats = {}
    for o in ms:
        for p in o.data.polygons: mats[o.data.materials[p.material_index].name] = mats.get(o.data.materials[p.material_index].name, 0) + p.area
    main = max(mats, key=mats.get); t = textures(bpy.data.materials[main])
    for o in ms:
        bpy.context.view_layer.objects.active = o
        if keep < 1: d = o.modifiers.new('d', 'DECIMATE'); d.ratio = keep; bpy.ops.object.modifier_apply(modifier='d')
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = 'body'; lo, hi = bounds([o]); c = (lo + hi) / 2; o.data.transform(Matrix.Translation(-Vector((c[0], c[1], lo[2]))))
    if name == 'covered': o.data.transform(Matrix.Rotation(np.pi / 2, 4, 'Z'))
    lo, hi = bounds([o]); info[name] = dict(size=[float(x) for x in (hi - lo)]); print(name, len(o.data.polygons), info[name], main, {k: bool(v) for k, v in t.items()})
    save(f'{name}_c', pick(t['c'])[..., :3], size); save(f'{name}_r', pick(t['r'])[..., :3], size // 2)
    if t['n']: save(f'{name}_n', pick(t['n'])[..., :3], size, 90)
    export(name)
json.dump(info, open(f'{out}/info.json', 'w'))
