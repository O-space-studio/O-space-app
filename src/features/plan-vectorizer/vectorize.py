"""Vectorise a floor plan image into a FloorplanDraft (src/lib/schema/draft.ts) for the 2D editor.

    pip install opencv-python-headless numpy rapidocr onnxruntime
    python src/features/plan-vectorizer/vectorize.py --image PLAN.png --out DRAFT.json

vectorises one image (the editor's upload, via POST /api/plans/vectorize) and writes the draft, with the
image as its underlay. Coordinates are source-image pixels.

    python src/features/plan-vectorizer/vectorize.py [--debug DIR]

checks every PNG in src/lib/plans (door counts, draft validity). --debug also writes one overlay PNG per
plan: wall outlines red, windows blue, doors green (thick = doorway, thin = leaf as drawn), measured
dimension lines magenta, draft centreline walls and nodes yellow. Takes about a minute for the 13 plans.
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

import base64, glob, json, os, re, sys
import cv2, numpy as np

PLANS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../lib/plans")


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


def to_draft(wall, t, plan, note):
    """Centreline walls between shared nodes, with the doors and windows as openings on them."""
    m = wall.copy()  # bridge each opening so its wall runs straight through it
    for x0, y0, x1, y1 in plan["windows"]:
        cx, cy, r = int((x0 + x1) / 2), int((y0 + y1) / 2), int(t / 2)
        box = (x0 - r, cy - r, x1 + r, cy + r) if x1 - x0 >= y1 - y0 else (cx - r, y0 - r, cx + r, y1 + r)  # glazing stops short of the wall
        cv2.rectangle(m, box[:2], box[2:], 1, -1)
    for d in plan["doors"]:
        cv2.line(m, d["hinge"], d["closed"], 1, max(int(t), 1))
    # [axis, c, a0, a1, thickness]: axis 0 runs east-west along y = c from x = a0 to a1; axis 1 is north-south,
    # stored transposed. Every coordinate is a multiple of 0.5, so the arithmetic below stays exact.
    segs = []
    for axis, mm, ww in ((0, m, wall), (1, m.T.copy(), wall.T.copy())):
        runs = cv2.morphologyEx(mm, cv2.MORPH_OPEN, np.ones((1, max(int(2 * t), 3)), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats(runs)
        for i in range(1, n):
            x, y, w, h, _ = st[i]
            comp = (lab[y : y + h, x : x + w] == i) & (ww[y : y + h, x : x + w] > 0)  # bridges don't count
            cnt = comp.sum(0)
            if not cnt.any():
                continue
            th = float(np.median(cnt[cnt > 0]))
            if w < 1.5 * th:  # a column or blob, not a wall
                continue
            mid = (comp * np.arange(y, y + h)[:, None]).sum(0)[cnt > 0] / cnt[cnt > 0]
            segs.append([axis, round(2 * float(np.median(mid)) + 1) / 2, float(x), float(x + w), round(th, 1)])
    # walls meet on centrelines: pull each end that stops at (or runs into) a crossing wall onto its centreline
    for a in segs:
        for e in (2, 3):
            near = [b for b in segs if b[0] != a[0] and b[2] - t / 2 <= a[1] <= b[3] + t / 2 and abs(a[e] - b[1]) <= (a[4] + b[4] + t) / 2]
            if near:
                a[e] = min(near, key=lambda b: abs(a[e] - b[1]))[1]
    nodes, walls = {}, []

    def node(x, y):
        return nodes.setdefault((x, y), dict(id=f"n{len(nodes) + 1}", x=x, y=y))["id"]

    for axis, c, a0, a1, th in segs:
        cuts = sorted({a0, a1, *(b[1] for b in segs if b[0] != axis and a0 < b[1] < a1 and b[2] <= c <= b[3])})
        pt = (lambda a: (a, c)) if axis == 0 else (lambda a: (c, a))
        for p, q in zip(cuts, cuts[1:]):
            if q - p >= 1:
                walls.append({"id": f"w{len(walls) + 1}", "from": node(*pt(p)), "to": node(*pt(q)), "thickness": th, "axis": axis, "c": c, "a0": p, "a1": q})
    openings, missed = [], []

    def opening(kind, axis, c, a0, a1):
        on = [w for w in walls if w["axis"] == axis and abs(w["c"] - c) <= (w["thickness"] + t) / 2 and w["a0"] <= (a0 + a1) / 2 <= w["a1"]]
        if not on:
            return missed.append(kind)
        w = min(on, key=lambda w: abs(w["c"] - c))
        lo, hi = max(a0, w["a0"]), min(a1, w["a1"])
        openings.append(dict(id=f"o{len(openings) + 1}", wallId=w["id"], type=kind, offset=lo - w["a0"], width=hi - lo, confidence=0.9))

    for x0, y0, x1, y1 in plan["windows"]:
        if x1 - x0 >= y1 - y0:
            opening("window", 0, (y0 + y1 + 1) / 2, x0, x1 + 1)
        else:
            opening("window", 1, (x0 + x1 + 1) / 2, y0, y1 + 1)
    for d in plan["doors"]:
        (hx, hy), (cx, cy) = d["hinge"], d["closed"]
        if abs(cx - hx) >= abs(cy - hy):
            opening("door", 0, (hy + cy + 1) / 2, min(hx, cx), max(hx, cx))
        else:
            opening("door", 1, (hx + cx + 1) / 2, min(hy, cy), max(hy, cy))
    sc = plan["scale"]
    warnings = [f"No scale was read from the plan: {note}. Set it in the side panel."] if note else []
    if missed:
        warnings.append(f"{len(missed)} door(s) or window(s) on the plan didn't line up with a wall, so they were left out.")
    return dict(
        version=1,
        reader="opencv",
        scale=sc and dict(metresPerUnit=sc["metresPerPx"], source="printed-dimension", confidence=0.9 if sc["confidence"] == "high" else 0.6),
        nodes=list(nodes.values()),
        # shortcut: constant confidence, score per item once detection exposes one
        walls=[{k: w[k] for k in ("id", "from", "to", "thickness")} | dict(confidence=0.9) for w in walls],
        openings=openings,
        warnings=warnings,
    )


def check(draft):
    """What Layout.parse would reject when the user confirms the draft."""
    nodes = {n["id"]: n for n in draft["nodes"]}
    length = {}
    for w in draft["walls"]:
        a, b = nodes[w["from"]], nodes[w["to"]]
        assert (a["x"] == b["x"]) != (a["y"] == b["y"]), f"{w['id']} isn't a straight north-south or east-west wall"
        length[w["id"]] = abs(a["x"] - b["x"]) + abs(a["y"] - b["y"])
    for o in draft["openings"]:
        assert 0 < o["width"] and o["offset"] + o["width"] <= length[o["wallId"]], f"{o['id']} doesn't fit on its wall"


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
    plan = dict(walls=polygons(wall), windows=wins, doors=ds, scale=scale)
    return im, plan, to_draft(wall, t, plan, note)


def overlay(im, plan, draft):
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
    nodes = {n["id"]: (round(n["x"]), round(n["y"])) for n in draft["nodes"]}
    for w in draft["walls"]:
        cv2.line(o, nodes[w["from"]], nodes[w["to"]], (0, 200, 255), 1)
    for p in nodes.values():
        cv2.circle(o, p, 2, (0, 200, 255), -1)
    return o


# Door counts checked by eye against the --debug overlays; the run fails if detection drifts.
DOORS = dict(p6_116=8, p6_123=7, p6_131=4, p6_145=4, p6_174=8, p6_191=5, p6_97=4, p6_99=4, p7_140=8, p7_247=7, p7_264=8, p7_285=8, p7_322=8)

if __name__ == "__main__":
    if "--image" in sys.argv:
        path = sys.argv[sys.argv.index("--image") + 1]
        im, _, draft = vectorize(path)
        mime = "image/png" if path.lower().endswith(".png") else "image/jpeg"
        with open(path, "rb") as f:
            src = f"data:{mime};base64,{base64.b64encode(f.read()).decode()}"
        draft["underlay"] = dict(src=src, width=im.shape[1], height=im.shape[0], opacity=0.4)
        with open(sys.argv[sys.argv.index("--out") + 1], "w") as f:
            json.dump(draft, f, separators=(",", ":"))
        sys.exit()
    debug = sys.argv[sys.argv.index("--debug") + 1] if "--debug" in sys.argv else None
    for path in sorted(glob.glob(os.path.join(PLANS, "*.png"))):
        name = os.path.splitext(os.path.basename(path))[0]
        im, plan, draft = vectorize(path)
        print(name, *(f"{k}={len(draft[k])}" for k in ("walls", "openings")), f"doors={len(plan['doors'])}", *draft["warnings"])
        if debug:
            os.makedirs(debug, exist_ok=True)
            cv2.imwrite(os.path.join(debug, name + ".png"), overlay(im, plan, draft))
        assert plan["walls"] and plan["windows"], name
        assert len(plan["doors"]) == DOORS.get(name, len(plan["doors"])), f"{name}: expected {DOORS[name]} doors"
        check(draft)
