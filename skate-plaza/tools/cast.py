"""Rocketbox characters -> web. Usage: cast.py <rocketbox> <out> ; writes <id>.glb (raw), <id>_<part>_{c,n,d}.webp and motion.json"""
import bpy, sys, json, base64, glob, os, numpy as np, cv2
from PIL import Image
from mathutils import Matrix, Quaternion
rb, out = sys.argv[1:3]
CAST = dict(ines='Adults/Female_Adult_12', dayo='Adults/Male_Adult_18', marcus='Adults/Male_Adult_04',
  bode='Professions/Construction_Male_03', femi='Adults/Male_Adult_12', alhaji='Adults/Male_Adult_15', halima='Adults/Female_Adult_06', chike='Professions/Business_Male_05', ngozi='Professions/Business_Female_01',
  walt='Professions/Security_Male_01', theo='Professions/Delivery_Male_01', sal='Professions/Wood_Male_01', ray='Professions/Construction_Male_08', dot='Adults/Female_Adult_09', june='Adults/Female_Adult_04', gus='Professions/Business_Male_04')
RIDERS = ('ines', 'dayo', 'marcus')
img = lambda p, m='RGB': np.asarray(Image.open(p).convert(m)).astype(np.float32) / 255
def save(name, a, size, q):
    a = (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8); im = Image.fromarray(a)
    if im.size[0] > size: im = im.resize((size, size), Image.LANCZOS)
    im.save(f'{out}/{name}.webp', quality=q, method=5)
parts = {}
for cid, path in CAST.items():
    d = f'{rb}/Assets/Avatars/{path}'; big = cid in RIDERS
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=f"{d}/Export/{path.split('/')[1]}.fbx")
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY': bpy.data.objects.remove(o)
    if arm.animation_data: arm.animation_data_clear()
    bpy.ops.object.select_all(action='DESELECT')
    for o in [arm, *meshes]: o.select_set(True)
    bpy.context.view_layer.objects.active = arm; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for mesh in meshes:
        bpy.context.view_layer.objects.active = mesh
        if big:
            s = mesh.modifiers.new('sub', 'SUBSURF'); s.levels = 1; s.boundary_smooth = 'PRESERVE_CORNERS'
            bpy.ops.object.modifier_move_to_index(modifier='sub', index=0); bpy.ops.object.modifier_apply(modifier='sub')
        for p in mesh.data.polygons: p.use_smooth = True
        for m in mesh.data.materials: m.use_nodes = False; m.name = m.name.split('.')[0].split('_', 1)[-1]
    bpy.ops.export_scene.gltf(filepath=f'{out}/{cid}.glb', export_format='GLB', use_selection=True, export_animations=False, export_yup=True, export_skins=True, export_morph=False, export_image_format='NONE')
    parts[cid] = []
    for f in sorted(glob.glob(f'{d}/Textures/*_color.tga')):
        part = os.path.basename(f).split('_', 1)[1][:-len('_color.tga')]; parts[cid].append(part); base = f[:-len('_color.tga')]
        size = 2048 if big and part in ('body', 'head') else 1024 if part in ('body', 'head') else 512
        if part == 'opacity':
            im = Image.open(f); a = np.asarray(im.convert('RGBA')).astype(np.float32) / 255; save(f'{cid}_{part}_c', a, 1024 if big else 512, 90); continue
        c = img(f); save(f'{cid}_{part}_c', c, size, 90 if big else 86); save(f'{cid}_{part}_n', img(base + '_normal.tga'), 1024 if part in ('body', 'head') else 512, 90)
        sp = img(base + '_specular.tga').mean(-1); hsv = cv2.cvtColor(c, cv2.COLOR_RGB2HSV); h_, s_, v_ = hsv[..., 0], hsv[..., 1], hsv[..., 2]
        H = c.shape[0]; yy, xx = np.mgrid[0:H, 0:H] / H
        warm = ((h_ < 38) | (h_ > 350)) & (s_ > .22) & (s_ < .8) & (v_ > .13)
        skin = warm & (yy < .69) if part == 'head' else warm & (yy > .8) if part == 'body' else warm & False
        skin = cv2.GaussianBlur(skin.astype(np.float32), (0, 0), 4)
        fuzz = (1 - skin) * (part == 'body'); rough = np.clip(.9 - skin * .34 - sp * .5, .2, 1)
        if part == 'head': rough[(yy > .64) & (yy < .79) & (xx > .12) & (xx < .27)] = .14
        save(f'{cid}_{part}_d', np.dstack([skin, rough, fuzz]), 512, 88)
    print(cid, [len(m.data.polygons) for m in meshes], [m.name for o in meshes for m in o.data.materials], parts[cid], flush=True)
json.dump(parts, open(f'{out}/parts.json', 'w'))

# ---- recorded motion, resampled to 15 fps, rotations only plus the pelvis ----
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
CLIPS = dict(walkCool='m_walk_cool_01', walk='m_walk_neutral_01', walkF='f_walk_neutral_01', run='m_run_slow_01', idle='m_idle_neutral_02', breathe='m_idle_breathe_01', look='m_idle_look_around_01', talkA='m_gestic_talk_neutral_01', talkB='m_gestic_talk_neutral_02',
  talkC='m_gestic_talk_relaxed_01', phone='m_cell_phone_talk_01', clap='m_claphands_01', idleF='f_idle_neutral_01', talkF='f_gestic_talk_relaxed_01')
motion = {}
for name, f in CLIPS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=glob.glob(f'{rb}/Assets/Animations/*/{f}.max.fbx')[0])
    arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); sc = bpy.context.scene
    act = arm.animation_data.action; a, b = act.frame_range; fps = sc.render.fps / sc.render.fps_base
    n = max(2, int(round((b - a) / fps * 15)) + 1)
    bones = [x for x in arm.data.bones if x.name == 'Bip01 Pelvis' or (x.name.startswith('Bip01') and x.parent and not any(k in x.name for k in ('Eye', 'Lip', 'Mouth', 'Jaw', 'Cheek', 'Brow', 'brow', 'Nose', 'Tongue', 'Caninus', 'Masseter', 'lip', 'Nub', 'Toe0Nub')))]
    Q = np.zeros((n, len(bones), 4)); P = np.zeros((n, 3))
    for i in range(n):
        t = a + (b - a) * i / (n - 1); sc.frame_set(int(t), subframe=t - int(t)); W = {x.name: arm.matrix_world @ arm.pose.bones[x.name].matrix for x in arm.data.bones}
        for j, x in enumerate(bones):
            m = C @ W[x.name] if x.name == 'Bip01 Pelvis' else W[x.parent.name].inverted() @ W[x.name]
            q = m.to_quaternion().normalized(); Q[i, j] = (q.x, q.y, q.z, q.w)
            if i and np.dot(Q[i, j], Q[i - 1, j]) < 0: Q[i, j] *= -1
            if x.name == 'Bip01 Pelvis': P[i] = m.to_translation()
    enc = lambda v, s: base64.b64encode((np.clip(v / s, -1, 1) * 32767).round().astype('<i2').tobytes()).decode()
    motion[name] = dict(d=round((b - a) / fps, 4), n=n, bones=[x.name.replace(' ', '_') for x in bones], q=enc(Q, 1), p=enc(P, 2))
    print(name, n, round((b - a) / fps, 2), len(bones), 'pelvis', P.min(0).round(2), P.max(0).round(2), flush=True)
json.dump(motion, open(f'{out}/motion.json', 'w'))
