"""Packs CC0 scans: <name>_c.webp = colour, <name>_n.webp = normal XY in RG, roughness in B."""
import cv2, numpy as np, glob, sys
root, out = sys.argv[1:3]
def one(d, *pats):
    for p in pats:
        f = [x for x in glob.glob(f'{root}/{d}/{p}') if not x.endswith('.meta')]
        if f: return cv2.imread(f[0], -1)
    return None
for name, d in dict(concrete='PolyHaven/plaster_grey_04', cast='ambientCG/Concrete034', grit='PolyHaven/clean_asphalt', brick='ambientCG/Bricks051', paver='ambientCG/PavingStones038', metal='ambientCG/Metal009', plaster='ambientCG/PaintedPlaster004', wood='ambientCG/Wood048').items():
    c = one(d, '*_diff_*.jpg', '*_Color.jpg'); n = one(d, '*nor_gl*', '*NormalGL*'); r = one(d, '*rough*', '*Roughness*')
    if r is None:
        ms = one(d, f"{d.split('/')[-1]}_MetallicSmoothness.png"); r = 255 - ms[..., 3]
    r = r if r.ndim == 2 else r[..., 0]
    S = 1024; c, n, r = (cv2.resize(x, (S, S), interpolation=cv2.INTER_AREA) for x in (c, n, r))
    lin = ((c[..., ::-1] / 255.) ** 2.2).mean((0, 1)); print(name, 'mean linear', lin.round(3), 'rough', (r.mean() / 255).round(2), 'normal std', (n[..., 1:].std((0, 1)) / 127).round(3))
    cv2.imwrite(f'{out}/{name}_c.webp', c[..., :3], [cv2.IMWRITE_WEBP_QUALITY, 88])
    cv2.imwrite(f'{out}/{name}_n.webp', np.dstack([r, n[..., 1], n[..., 2]]), [cv2.IMWRITE_WEBP_QUALITY, 92])
