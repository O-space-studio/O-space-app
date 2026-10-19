"""Vectorise the floor plan PNGs in src/lib/plans into walls, doors and windows.

    pip install opencv-python-headless numpy rapidocr onnxruntime
    python src/features/plan-vectorizer/vectorize.py [--debug DIR]
    npx prettier --write src/features/plan-vectorizer/plans.json

Writes plans.json next to this file (shape: see schema.ts). Coordinates are source-image pixels.
--debug also writes one overlay PNG per plan: walls red, windows blue, doors green (thick = doorway,
thin = leaf as drawn), measured dimension lines magenta. Takes about a minute for the 13 plans.

    python src/features/plan-vectorizer/vectorize.py --image PLAN.png --out RESULT.json

vectorises one image (used by the /plans upload) and writes {plan, scaleNote} to RESULT.json.
rapidocr is optional: without it every plan comes back unscaled and the user sets the scale by hand.

How the three classes are told apart in these plans:
  wall    solid black, at least 3px thick
  window  two or more thin parallel lines that run from one wall end to another
  door    thin quarter-circle arc with a leaf, whose centre (the hinge) sits on a wall end and whose
          other radius crosses a gap in the wall

Scale comes from dimension strings, when the plan has them: OCR finds numbers like "3000", "3000mm"
or "3.0m", and each is paired with the thin line it labels, cut at the ticks either side of the text
(chained dimensions share one line). The scale is accepted when at least two of them agree, or when
the plan has only one.
"""

import glob, json, os, re, sys
import cv2, numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
PLANS = os.path.join(HERE, "../../lib/plans")


def wall_mask(g):
    """Solid black regions, minus specks and anything away from the plan (e.g. the heading rule)."""
    m = cv2.morphologyEx((g < 70).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    t = 2 * np.percentile(cv2.distanceTransform(m, cv2.DIST_L2, 3)[m > 0], 90)  # typical wall thickness
    # plan bodies = the big blobs of anything that isn't paper-white (a PNG can hold more than one flat)
    n, lab, st, _ = cv2.connectedComponentsWithStats((g < 245).astype(np.uint8))
    body = np.isin(lab, 1 + np.flatnonzero(st[1:, cv2.CC_STAT_AREA] > 0.2 * st[1:, cv2.CC_STAT_AREA].max()))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] > t * t / 2 and body[lab == i].any()]
    return np.isin(lab, keep).astype(np.uint8), t


def lines(m, k):
    """Horizontal runs of at least k px in mask m, as (x0, x1, y), endpoints inclusive."""
    n, _, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((1, k), np.uint8)))
    return [(int(x), int(x + w - 1), int(y + h // 2)) for x, y, w, h, _ in st[1:]]


def windows(thin, wall, t):
    """Bundles of parallel thin lines whose two ends both butt into a wall. Horizontal only; caller transposes."""
    H, W = wall.shape
    near = cv2.dilate(wall, np.ones((3, 9), np.uint8))  # wall within 4px left/right
    ls = [l for l in lines(thin, int(2 * t)) if near[l[2], max(l[0] - 1, 0)] and near[l[2], min(l[1] + 1, W - 1)]]
    out, used = [], set()
    for i, (x0, x1, y) in enumerate(ls):
        if i in used:
            continue
        grp = [j for j, (a0, a1, b) in enumerate(ls) if abs(a0 - x0) < t / 2 and abs(a1 - x1) < t / 2 and abs(b - y) <= 0.8 * t]
        used.update(grp)
        ys = [ls[j][2] for j in grp]
        if max(ys) - min(ys) >= 3:  # a lone line is furniture; lines a full wall apart are a doorway threshold
            out.append([x0, min(ys), x1, max(ys)])
    return out


def doors(thin, wall, t):
    """Slide a quarter-circle stencil over the ink, for every radius and quadrant; keep hits hinged on a wall."""
    H, W = wall.shape
    near = cv2.dilate(wall, np.ones((int(t) | 1, int(t) | 1), np.uint8))  # within half a wall thickness of a wall
    band = cv2.dilate(wall, np.ones((int(t / 2) | 1, int(t / 2) | 1), np.uint8))  # so rays can't slip past thin walls
    fat = cv2.dilate(thin, np.ones((3, 3), np.uint8))
    radii = np.arange(int(1.8 * t), int(5 * t), 2)
    ink = thin.astype(np.float32)
    out = []
    # ponytail: assumes axis-aligned walls, so only the four 90-degree swings are tried
    for q in (0, 90, 180, 270):
        sweep = np.radians(q + np.arange(8, 83))  # the arc's ends are hidden where they meet the wall
        best = np.zeros((H, W), np.float32)
        best_r = np.zeros((H, W), np.int32)
        for r in radii:
            # +1 on the arc, -1/2 on rings just inside and outside it: a lone thin curve scores ~1,
            # dense ink (text, hatching, window lines) scores ~0
            k = np.zeros((2 * r + 11, 2 * r + 11), np.float32)
            for rr, w in ((r, 1), (r - 5, -0.5), (r + 5, -0.5)):
                ring = np.zeros_like(k)
                ring[np.round(r + 5 + rr * np.sin(sweep)).astype(int), np.round(r + 5 + rr * np.cos(sweep)).astype(int)] = 1
                k += w * ring / ring.sum()
            score = cv2.filter2D(ink, -1, k, borderType=cv2.BORDER_CONSTANT)
            best_r[score > best] = r
            best = np.maximum(best, score)
        dirs = [(np.cos(np.radians(d)), np.sin(np.radians(d))) for d in (q, q + 90)]

        def along(m, a, b, r, d, s0, s1):  # share of mask m set along the ray from hinge (a, b), between s0*r and s1*r
            xs, ys = (np.clip(np.round(c + d[j] * r * np.linspace(s0, s1, 30)).astype(int), 0, lim - 1) for j, (c, lim) in enumerate(((a, W), (b, H))))
            return m[ys, xs].mean()

        # An arc alone fixes its centre only loosely, so every pixel that could be the hinge is scored again
        # with the leaf: the straight line of ink from hinge to arc. Text and furniture curves have no leaf.
        cands = []
        for b, a in np.argwhere((best > 0.6) & (near > 0)):
            r = int(best_r[b, a])
            leaf = max(along(fat, a, b, r, d, 0.15, 0.9) for d in dirs)
            if leaf > 0.7:
                cands.append((best[b, a] + leaf, int(a), int(b), r))
        kept = []
        for _, a, b, r in sorted(cands, reverse=True):  # best first; drop weaker hits on the same door
            if all(np.hypot(a - a2, b - b2) > r / 2 for a2, b2, _ in kept):
                kept.append((a, b, r))
        for a, b, r in kept:
            # The doorway is the radius that crosses a gap in the wall and then meets the far jamb (up to 1.6r
            # away: entrance gates have a second, smaller leaf). No such radius = not a door. If both radii
            # qualify, the doorway is the one with less ink on it (the leaf is drawn open) and the nearer jamb.
            cand = []
            for j, d in enumerate(dirs):
                hits = np.flatnonzero([along(band, a, b, r, d, s, s) for s in np.arange(1.0, 1.6, 0.05)])
                if len(hits) and along(near, a, b, r, d, 0.3, 0.6) == 0:
                    cand.append((along(fat, a, b, r, d, 0.2, 0.8) + 0.05 * hits[0], j))
            cand.sort()
            if cand:
                c, o = dirs[cand[0][1]], dirs[1 - cand[0][1]]
                closed, opened = ([round(a + d[0] * r), round(b + d[1] * r)] for d in (c, o))
                out.append(dict(hinge=[a, b], radius=r, closed=closed, open=opened))
    return out


DIM = re.compile(r"(\d{3,5})(?:mm)?|(\d+(?:[.,]\d+)?)m", re.I)


def dim_metres(text):
    m = DIM.fullmatch(text.replace(" ", ""))
    return None if not m else int(m[1]) / 1000 if m[1] else float(m[2].replace(",", "."))


def measure(thin, x0, y0, x1, y1):
    """The dimension line labelled by horizontal text in box x0..x1, y0..y1, as (xa, xb, y), or None."""
    H = thin.shape[0]
    h, cx, cy = y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2
    ls = [l for l in lines(thin, max(int(x1 - x0), 20)) if l[0] <= cx <= l[1] and y0 - 1.5 * h <= l[2] <= y1 + 1.5 * h]
    if not ls:
        return None
    xa, xb, y = min(ls, key=lambda l: abs(l[2] - cy))
    # a tick (or extension line) is ink both above and below the line; take the nearest one each side of the text
    tick = thin[max(y - 6, 0) : max(y - 2, 0)].any(0) & thin[min(y + 3, H) : min(y + 7, H)].any(0)
    left = [x for x in range(xa, int(x0)) if tick[x]]
    right = [x for x in range(int(x1) + 1, xb + 1) if tick[x]]
    return (left[-1] if left else xa), (right[0] if right else xb), y


def detect_scale(im, thin):
    """Metres per pixel from the plan's own dimension strings: (scale, None) or (None, why not)."""
    try:
        from rapidocr import RapidOCR
    except ImportError:
        return None, "OCR not installed (pip install rapidocr onnxruntime), so no scale was read from the plan"
    r = RapidOCR()(im)
    samples = []
    for box, text, score in zip(*(() if r.boxes is None else (r.boxes, r.txts, r.scores))):
        metres = dim_metres(text)
        if metres is None or score < 0.8:
            continue
        (x0, y0), (x1, y1) = box.min(0), box.max(0)
        if y1 - y0 > 1.5 * (x1 - x0):  # vertical text labels a vertical line: measure it transposed
            seg = measure(thin.T.copy(), y0, x0, y1, x1)
            a, b = (None, None) if seg is None else ([seg[2], seg[0]], [seg[2], seg[1]])
        else:
            seg = measure(thin, x0, y0, x1, y1)
            a, b = (None, None) if seg is None else ([seg[0], seg[2]], [seg[1], seg[2]])
        if seg and seg[1] - seg[0] >= 20:
            samples.append(dict(text=text, metres=metres, a=a, b=b, mpp=metres / (seg[1] - seg[0])))
    if not samples:
        return None, "no dimension strings found on the plan"
    agree = max(([s for s in samples if abs(s["mpp"] / t["mpp"] - 1) < 0.03] for t in samples), key=len)
    if len(samples) > 1 and len(agree) < 2:
        return None, f"{len(samples)} dimension strings found but their scales disagree"
    mpps = sorted(s.pop("mpp") for s in agree)
    for s in samples:
        s.pop("mpp", None)
    return dict(metresPerPx=mpps[len(mpps) // 2], confidence="high" if len(agree) > 1 else "low", samples=agree), None


def polygons(mask):
    """Outer rings and holes of a mask, simplified. Each polygon is {outer, holes}."""
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    simp = [cv2.approxPolyDP(c, 1.5, True).reshape(-1, 2).tolist() for c in cs]
    return [dict(outer=simp[i], holes=[simp[j] for j in range(len(cs)) if hier[0][j][3] == i]) for i in range(len(cs)) if hier[0][i][3] < 0]


def vectorize(path):
    im = cv2.imread(path)
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    wall, t = wall_mask(g)
    # thin dark ink on any floor colour: local contrast, not absolute darkness
    ink = cv2.morphologyEx(g, cv2.MORPH_BLACKHAT, np.ones((5, 5), np.uint8)) > 30
    thin = (ink & ~cv2.dilate(wall, np.ones((3, 3), np.uint8)).astype(bool)).astype(np.uint8)
    ds = doors(thin, wall, t)
    wins = windows(thin, wall, t) + [[y0, x0, y1, x1] for x0, y0, x1, y1 in windows(thin.T.copy(), wall.T.copy(), t)]
    # a doorway's threshold strip looks just like a window: drop any "window" with a door in it
    mids = [((d["hinge"][0] + d["closed"][0]) / 2, (d["hinge"][1] + d["closed"][1]) / 2) for d in ds]
    wins = [w for w in wins if not any(w[0] - 3 <= x <= w[2] + 3 and w[1] - 3 <= y <= w[3] + 3 for x, y in mids)]
    scale, note = detect_scale(im, thin)
    return im, dict(size=[im.shape[1], im.shape[0]], walls=polygons(wall), windows=wins, doors=ds, scale=scale), note


def overlay(im, plan):
    o = im.copy()
    for p in plan["walls"]:
        cv2.polylines(o, [np.array(r) for r in [p["outer"], *p["holes"]]], True, (0, 0, 255), 2)
    for x0, y0, x1, y1 in plan["windows"]:
        cv2.rectangle(o, (x0 - 1, y0 - 1), (x1 + 1, y1 + 1), (255, 100, 0), 2)
    for d in plan["doors"]:
        cv2.line(o, d["hinge"], d["closed"], (0, 180, 0), 3)
        cv2.line(o, d["hinge"], d["open"], (0, 180, 0), 1)
        cv2.circle(o, d["hinge"], 4, (0, 180, 0), -1)
    for s in (plan["scale"] or {}).get("samples", []):
        cv2.line(o, s["a"], s["b"], (255, 0, 255), 2)
    return o


# Door counts checked by eye against the --debug overlays; the run fails if detection drifts.
DOORS = dict(p6_116=8, p6_123=7, p6_131=4, p6_145=4, p6_174=8, p6_191=5, p6_97=4, p6_99=4, p7_140=8, p7_247=7, p7_264=8, p7_285=8, p7_322=8)

if __name__ == "__main__":
    if "--image" in sys.argv:
        _, plan, note = vectorize(sys.argv[sys.argv.index("--image") + 1])
        with open(sys.argv[sys.argv.index("--out") + 1], "w") as f:
            json.dump(dict(plan=plan, scaleNote=note), f, separators=(",", ":"))
        sys.exit()
    debug = sys.argv[sys.argv.index("--debug") + 1] if "--debug" in sys.argv else None
    out = {}
    for path in sorted(glob.glob(os.path.join(PLANS, "*.png"))):
        name = os.path.splitext(os.path.basename(path))[0]
        im, plan, note = vectorize(path)
        out[name] = plan
        print(name, *(f"{k}={len(plan[k])}" for k in ("walls", "windows", "doors")), note or f"scale={plan['scale']['metresPerPx']:.5f}")
        if debug:
            os.makedirs(debug, exist_ok=True)
            cv2.imwrite(os.path.join(debug, name + ".png"), overlay(im, plan))
        assert plan["walls"] and plan["windows"], name
        assert len(plan["doors"]) == DOORS.get(name, len(plan["doors"])), f"{name}: expected {DOORS[name]} doors"
    with open(os.path.join(HERE, "plans.json"), "w") as f:
        json.dump(out, f, separators=(",", ":"))
