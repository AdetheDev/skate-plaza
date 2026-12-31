"""Recolours the Rocketbox outfit: charcoal hoodie, olive trousers, dark suede shoes. Keeps the photographed cloth detail."""
import sys, cv2, numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
rd = lambda n: np.asarray(Image.open(f'{src}/m022_{n}.tga').convert('RGB'))[..., ::-1].astype(np.float32) / 255  # BGR
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.clip(c, 0, None) ** (1 / 2.4) - .055)
body = rd('body_color'); H = body.shape[0]
yy, xx = np.mgrid[0:H, 0:H]
hsv = cv2.cvtColor(body, cv2.COLOR_BGR2HSV); hue, sat, val = hsv[..., 0], hsv[..., 1], hsv[..., 2]
L = cv2.cvtColor(body, cv2.COLOR_BGR2GRAY)
side = (xx < 625) | (xx > 1425)
trousers = side & (yy < 885)
sleeve = side & (yy >= 885) & (yy < 1722) & ~((xx > 455) & (xx < 660) & (yy > 1430)) & ~((xx > 1390) & (xx < 1600) & (yy > 1430))
torso = (xx >= 640) & (xx <= 1400) & (yy < 1640)
hood = (xx > 755) & (xx < 1310) & (yy >= 1640) & ((sat > .35) | (val < .3) | ((xx > 960) & (xx < 1085)))
anyblue = (hue > 195) & (hue < 235) & (sat > .45) & (yy > 860)
cloth = sleeve | torso | hood | anyblue
blue = cloth & (hue > 195) & (hue < 235) & (sat > .45)
black = cloth & ~blue & (L < .24)
white = cloth & ~blue & ~black
def detail(mask, sig):
    m = mask.astype(np.float32)
    core = cv2.erode(m, np.ones((5, 5)))
    k = cv2.GaussianBlur(L * core, (0, 0), sig) / np.maximum(cv2.GaussianBlur(core, (0, 0), sig), 1e-3)
    d = np.where(core > 0, L / np.maximum(k, .02), np.nan)
    return d
d = np.full((H, H), np.nan, np.float32)
for m, s, g in ((blue, 60, .85), (white, 60, 1.5), (black, 30, .5)):
    q = detail(m, s); ok = ~np.isnan(q); d[ok] = np.clip(q[ok], .3, 1.9) ** g
# Printed lettering and block seams: fill from the cloth around them.
bad = np.isnan(d) | (np.abs(d - cv2.medianBlur(np.nan_to_num(d, nan=1.).astype(np.float32), 5)) > .22)
bad |= (xx > 1040) & (xx < 1160) & (yy > 1000) & (yy < 1070)
fill = np.nan_to_num(d, nan=1.); good = (~bad).astype(np.float32)
blur = cv2.GaussianBlur(fill * good, (0, 0), 6) / np.maximum(cv2.GaussianBlur(good, (0, 0), 6), 1e-3)
d = np.where(bad, np.clip(blur, .5, 1.5), d)
logo = cv2.GaussianBlur(((xx > 1035) & (xx < 1165) & (yy > 995) & (yy < 1075)).astype(np.float32), (0, 0), 7)
d = d * (1 - logo) + np.clip(cv2.GaussianBlur(d, (0, 0), 30), .92, 1.1) * logo
rng = np.random.default_rng(4)
fleece = 1 + (cv2.GaussianBlur(rng.random((H, H)).astype(np.float32), (0, 0), .8) - .5) * .55
# Cavity from the fold normals, so creases read even in flat light.
nm = rd('body_normal') * 2 - 1
curv = cv2.Sobel(nm[..., 2 - 0], cv2.CV_32F, 1, 0, ksize=5) - cv2.Sobel(nm[..., 1], cv2.CV_32F, 0, 1, ksize=5)
cav = np.clip(1 - cv2.GaussianBlur(curv, (0, 0), 2.5) * .10, .72, 1.22)
col = lin(body).copy()
hoodie = np.array([.0335, .0300, .0290])  # BGR linear, faded black cotton
spec = cv2.cvtColor(rd('body_specular'), cv2.COLOR_BGR2GRAY)
zipm = (spec > .22) & (np.abs(xx - 1012) < 40) & (yy > 855) & (yy < 1640)
c = hoodie[None, None] * (d * fleece * cav)[..., None]
col = np.where((cloth & ~zipm)[..., None], c, col)
col = np.where((cloth & zipm)[..., None], lin(body) * .32, col)
tl = L / np.maximum(cv2.GaussianBlur(L, (0, 0), 120), .05)
olive = np.array([.0360, .0770, .0800])
col = np.where(trousers[..., None], olive[None, None] * (np.clip(tl, .35, 2.) ** .62 * cav * (1 + (fleece - 1) * .5))[..., None], col)
shoe = (yy > 1425) & (((xx > 425) & (xx < 800)) | ((xx > 1250) & (xx < 1625))) & (sat < .3) & ~hood & ~sleeve
upper = shoe & (yy > 1775)
u = np.array([.030, .034, .040])[None, None] * np.clip(L / .62, .3, 1.5)[..., None] ** 1.6
lace = np.clip((L - .80) * 7, 0, 1)[..., None]
col = np.where(upper[..., None], u * (1 - lace) + lin(body) * .55 * lace, col)
hands = (yy >= 1722) & side & (hue < 40) & (sat > .22)
rough = np.full((H, H), .88, np.float32)
rough[trousers] = .82; rough[upper] = .8; rough[shoe & ~upper] = .62
rough[hands] = .52; rough[cloth & zipm] = .4
rough = np.clip(rough - (cv2.cvtColor(rd('body_specular'), cv2.COLOR_BGR2GRAY) * .25), .3, 1)
# Blue channel doubles as a skin mask for the scattering shader.
skin = cv2.GaussianBlur(hands.astype(np.float32), (0, 0), 3)
fuzz = cv2.GaussianBlur((cloth & ~zipm).astype(np.float32), (0, 0), 2)
W = lambda n, im, q=92: cv2.imwrite(f'{out}/{n}.webp', (np.clip(im, 0, 1) * 255 + .5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q])
W('skater_body_color', srgb(col)); W('skater_body_normal', rd('body_normal'), 95)
W('skater_body_data', np.dstack([fuzz, rough, skin]))  # BGR on disk: R=skin, G=rough, B=fuzz
hd = rd('head_color'); hs = cv2.cvtColor(rd('head_specular'), cv2.COLOR_BGR2GRAY)
hh = cv2.cvtColor(hd, cv2.COLOR_BGR2HSV)
face = ((hh[..., 0] < 40) & (hh[..., 1] > .2) & (hh[..., 2] > .16) & (yy < 1420)).astype(np.float32); face = cv2.GaussianBlur(face, (0, 0), 5)
# Whites of the eyes: the photo's red rim is too strong once lit.
eye = cv2.GaussianBlur((((xx - 385) ** 2 + (yy - 1465) ** 2) < 150 ** 2).astype(np.float32), (0, 0), 6)
g_ = cv2.cvtColor(hd, cv2.COLOR_BGR2GRAY)[..., None]
white = np.clip((((xx - 385) ** 2 + (yy - 1465) ** 2) ** .5 - 42) / 12, 0, 1)[..., None]
hd = hd * (1 - eye[..., None]) + eye[..., None] * (hd * (1 - .82 * white) + .82 * white * (g_ * np.array([.93, .97, 1.]) * .8 + .08))
face *= 1 - eye
r = .86 - face * .30 - hs * .55
r[(yy > 1300) & (xx > 250) & (xx < 560) & (yy < 1640)] = .12
W('skater_head_color', hd); W('skater_head_normal', rd('head_normal'), 95)
W('skater_head_data', np.dstack([np.zeros_like(r), np.clip(r, .1, 1), face]))
cv2.imwrite('/home/claude/shots/recol.png', cv2.resize((np.clip(srgb(col), 0, 1) * 255).astype(np.uint8), (1100, 1100), interpolation=cv2.INTER_AREA))
