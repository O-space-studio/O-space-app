import cv2, numpy as np, json, os
import pymupdf as fitz
os.makedirs('out/textures', exist_ok=True)
doc = fitz.open('cat.pdf'); DPI = 216; S = DPI/72

def boxes(p, min_area=8000):
    im = cv2.imread(f'work/p{p}.png'); h = im.shape[0]
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV); g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    m = (~((g > 238) & (hsv[..., 1] < 20))).astype(np.uint8) * 255
    m[:int(h*0.28)] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    bs = [cv2.boundingRect(c) for c in cs if cv2.contourArea(c) > min_area]
    bs.sort(key=lambda b: b[1]); rows = []
    for b in bs:                       # group into rows by y
        if rows and abs(rows[-1][0][1] - b[1]) < 120: rows[-1].append(b)
        else: rows.append([b])
    return im, [b for r in rows for b in sorted(r)]

def inner(im, b, top_frac=1.0):
    """Find the swatch inside a white card, then inset 6% to drop borders/shadows."""
    x, y, w, h = b; c = im[y:y+int(h*top_frac), x:x+w]
    g = cv2.cvtColor(c, cv2.COLOR_BGR2GRAY); s = cv2.cvtColor(c, cv2.COLOR_BGR2HSV)[..., 1]
    m = (~((g > 228) & (s < 18))).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    if n > 1:
        i = 1 + np.argmax(st[1:, 4]); ix, iy, iw, ih = st[i, :4]
        if iw*ih > 0.3*w*h*top_frac: x, y, w, h = x+ix, y+iy, iw, ih
        else: h = int(h*top_frac)
    else: h = int(h*top_frac)
    dx, dy = int(w*.06), int(h*.06)
    return im[y+dy:y+h-dy, x+dx:x+w-dx]

def seamless(img):
    """Offset by half and feather the seams back in (cheap, good enough for grain/noise)."""
    h, w = img.shape[:2]; f = img.astype(np.float32)
    off = np.roll(np.roll(f, h//2, 0), w//2, 1)
    yy = 1 - np.abs(np.linspace(-1, 1, h))[:, None]; xx = 1 - np.abs(np.linspace(-1, 1, w))[None, :]
    wgt = np.clip(np.minimum(yy, xx) * 3, 0, 1)[..., None]   # 1 in centre, 0 at edges of original
    return (f*wgt + off*(1-wgt)).astype(np.uint8)

def normal_map(img, strength=2.0):
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)/255, (3, 3), 0)
    dx = (np.roll(g, -1, 1) - np.roll(g, 1, 1)) * 0.5 * strength * 4   # wrap-around gradients keep it tileable
    dy = (np.roll(g, -1, 0) - np.roll(g, 1, 0)) * 0.5 * strength * 4
    n = np.dstack([-dx, -dy, np.ones_like(g)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    rgb = ((n*0.5+0.5)*255).astype(np.uint8)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

def hexcol(img):
    b, g, r = np.median(img.reshape(-1, 3), 0).astype(int); return f'#{r:02x}{g:02x}{b:02x}'

# Series = how the finish behaves (PBR), and which price-list line it maps to (SGD/sqm "starting from")
SERIES = {
  'hue':      dict(label='Hue - Solid Colour',        priceFrom=45,  roughness=.55, metalness=0, normal=False),
  'hue-leather': dict(label='Hue - Leather',          priceFrom=45,  roughness=.7,  metalness=0, normal=True, normalScale=.8),
  'hue-metallic': dict(label='Hue - Metallic',        priceFrom=45,  roughness=.38, metalness=.65, normal=False),
  'touch':    dict(label='Touch - Haptic Panel',      priceFrom=275, roughness=.85, metalness=0, normal=False),
  'glossy':   dict(label='Glossy - High Luminance',   priceFrom=320, roughness=.12, metalness=0, clearcoat=1, normal=False),
  'classic':  dict(label='Classic - Wood-look',       priceFrom=None, roughness=.6, metalness=0, normal=True, normalScale=.3),
  'real':     dict(label='Real - Embossed Timber',    priceFrom=165, roughness=.6,  metalness=0, normal=True, normalScale=.9),
  'stone':    dict(label='Stone - Recycled Aggregate',priceFrom=300, roughness=.45, metalness=0, normal=True, normalScale=.25),
  'acoustic-felt':   dict(label='9mm Acoustic Panel (PET felt)', priceFrom=40, roughness=.97, metalness=0, normal=True, normalScale=1.0),
  'acoustic-fabric': dict(label='Acoustic Fabric',    priceFrom=None, roughness=.95, metalness=0, normal=True, normalScale=1.2),
  'acoustic-slat':   dict(label='Timber Slatted Acoustic', priceFrom=60, roughness=.65, metalness=0, normal=True, normalScale=.4, geometry='slats'),
}
def series_of(name):
    n = name.upper()
    if 'LEATHER' in n: return 'hue-leather'
    if 'METALIC' in n: return 'hue-metallic'
    for k in ['HUE', 'TOUCH', 'GLOSSY', 'REAL']:
        if n.startswith(k): return k.lower()
    return 'classic'   # OAK / CHERRY / ASH

out = []
def add(page, name, crop, series, sub=None, display=None):
    sid = name.upper().replace(' ', '-').replace('/', '-')
    sp = SERIES[series]; textured = sp['normal'] or series in ('classic', 'real', 'stone')
    base = cv2.resize(crop, (512, int(512*crop.shape[0]/crop.shape[1])), interpolation=cv2.INTER_AREA)
    entry = dict(id=sid, name=display or name.title(), series=series, seriesLabel=sp['label'],
                 subtype=sub, sourcePage=page, color=hexcol(crop),
                 roughness=sp['roughness'], metalness=sp['metalness'],
                 priceFromSGDperSqm=sp['priceFrom'], sourcePx=list(crop.shape[1::-1]))
    if sp.get('clearcoat'): entry['clearcoat'] = sp['clearcoat']
    if sp.get('geometry'): entry['geometry'] = sp['geometry']
    cv2.imwrite(f'out/textures/{sid}_swatch.jpg', base, [cv2.IMWRITE_JPEG_QUALITY, 90])
    entry['swatch'] = f'textures/{sid}_swatch.jpg'
    if textured or 'leather' in series:
        tile = seamless(base)
        cv2.imwrite(f'out/textures/{sid}_albedo.jpg', tile, [cv2.IMWRITE_JPEG_QUALITY, 90])
        entry['map'] = f'textures/{sid}_albedo.jpg'
        if sp['normal']:
            cv2.imwrite(f'out/textures/{sid}_normal.png', normal_map(tile))
            entry['normalMap'] = f'textures/{sid}_normal.png'; entry['normalScale'] = sp.get('normalScale', .5)
        entry['repeatMeters'] = {'stone': 1.2, 'acoustic-slat': 0.3}.get(series, 0.6)
    out.append(entry)

# ---- p13 Material Palette (24 cards, labels printed under each swatch)
P13 = ['HUE 1-1','TOUCH 03','HUE 4-1','HUE Leather 1-2','HUE 2-4','OAK 06','OAK 05','OAK 04',
       'TOUCH 05','TOUCH 01','HUE Metalic 1-1','HUE Leather 1-1','HUE Metalic 1-2','OAK 03','OAK 02','OAK 01',
       'GLOSSY 06','GLOSSY 05','HUE 5-1','HUE 4-2','HUE 2-5','CHERRY 01','ASH 01','REAL 03']
im, bs = boxes(13); assert len(bs) == 24
for n, b in zip(P13, bs):
    add(13, n, inner(im, b, top_frac=.82), series_of(n), display=n)

# ---- p14 series hero swatches (Touch/Hue/Classic/Glossy/Real) -> series reference only
im, bs = boxes(14); bs = [b for b in bs if b[2] > 300]; series_ref = {}
for n, b in zip(['touch','hue','classic','glossy','real'], bs):
    c = inner(im, b, top_frac=.53); cv2.imwrite(f'out/textures/SERIES-{n.upper()}_swatch.jpg', c)
    series_ref[n] = dict(swatch=f'textures/SERIES-{n.upper()}_swatch.jpg', color=hexcol(c))

# ---- p15 Acoustic (unnamed in the catalogue -> provisional IDs)
im, bs = boxes(15); bs = [b for b in bs if b[2]*b[3] < 600000]   # drop the room photo
felt   = sorted([b for b in bs if b[2] > 380], key=lambda b: (b[1]//150, b[0]))
fabric = sorted([b for b in bs if b[2] < 260], key=lambda b: (b[1]//150, b[0]))
slat   = sorted([b for b in bs if 300 < b[2] < 380], key=lambda b: b[0])
assert (len(felt), len(fabric), len(slat)) == (12, 12, 3), (len(felt), len(fabric), len(slat))
for i, b in enumerate(felt, 1):   add(15, f'ACOUSTIC FELT {i:02d}', inner(im, b), 'acoustic-felt', display=f'Acoustic Felt {i:02d}')
for i, b in enumerate(fabric, 1): add(15, f'ACOUSTIC FABRIC {i:02d}', inner(im, b), 'acoustic-fabric', display=f'Acoustic Fabric {i:02d}')
for i, (b, d) in enumerate(zip(slat, ['Grey', 'Oak', 'Light Oak']), 1):
    add(15, f'SLAT {i:02d}', inner(im, b), 'acoustic-slat', display=f'Timber Slat {d}')

# ---- p16 Stone (names printed under each swatch)
P16 = [('Sardin White','travertine'),('Tremes Yellow','travertine'),('Sardin Yellow','travertine'),('Danish Travertine','travertine'),
       ('Grey White','concrete'),('Lime Grey','concrete'),('Lime Black Grey','concrete'),
       ('Andes Yellow','travertine'),('Lime Yellow','travertine'),('Fantasy Forest','marble'),('Venus Grey','marble'),
       ('Cardozo','concrete'),('Mega','concrete'),('Veil Grey','marble')]
im, bs = boxes(16); bs = [b for b in bs if b[2] < 600]
assert len(bs) == 14
for (n, sub), b in zip(P16, bs): add(16, 'STONE ' + n, inner(im, b), 'stone', sub=sub, display=n)

json.dump(dict(source='ö.Space catalogue & co-profile, pp.13–17', units='repeatMeters = metres per texture tile',
               series={k: {**v, **series_ref.get(k.split('-')[0] if k in series_ref else k, {})} for k, v in SERIES.items()},
               materials=out), open('out/materials.json', 'w'), indent=2, ensure_ascii=False)
print(len(out), 'materials')
