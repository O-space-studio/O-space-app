"""Vectorise a floor plan image into a FloorplanDraft (src/lib/schema/draft.ts) for the 2D editor.

    uv venv .venv && uv pip install --python .venv/bin/python opencv-python-headless numpy rapidocr onnxruntime
    .venv/bin/python src/features/plan-vectorizer/vectorize.py --image PLAN.png --out DRAFT.json

vectorises one image (the editor's upload, via POST /api/plans/vectorize) and writes the draft, with the
image as its underlay. Coordinates are source-image pixels.

The API route runs whichever Python PLAN_VECTORIZER_PYTHON names (set it to .venv/bin/python in
.env.local); a Python without rapidocr silently returns every plan unscaled.

    .venv/bin/python src/features/plan-vectorizer/vectorize.py [--debug DIR]

checks every plan in src/lib/plans against EXPECT (style, doors, draft validity). --debug also writes one
overlay PNG per plan: solid walls red, windows blue, doors green (thick = doorway, thin = leaf as drawn),
measured dimension lines magenta, draft centrelines yellow (structural), cyan (non-structural) or magenta
(gable end). Takes about a minute. rapidocr is optional: without it every plan comes back unscaled and
the user sets the scale by hand.

Two styles of plan are read. Simplified plans (the PNGs here) draw every wall solid black:
  wall    solid black, at least 3px thick
  window  two or more thin parallel lines that run from one wall end to another
  door    thin quarter-circle arc with a leaf, whose centre (the hinge) sits on a wall end and whose
          other radius crosses a gap in the wall
Realistic HDB plans draw walls by type, and are recognised by their windows:
  structural wall      solid black
  non-structural wall  two parallel lines
  gable end wall       two parallel lines with a narrower pair inside
  window               three parallel lines (a box with a line along it) split into panes by dividers
Doors are found the same way in both, which misses the dashed arcs and folding doors of realistic plans.

Scale comes from dimension strings, when the plan has them: OCR finds numbers like "3000", "3000mm"
or "3.0m", and each is paired with the thin line it labels, cut at the ticks either side of the text
(chained dimensions share one line). The scale is accepted when at least two of them agree, or when
the plan has only one.
"""

import base64, glob, json, os, re, sys

# A small PNG can unpack to gigabytes (30000 x 30000 px of white) and run the server out of memory.
# Bigger images are refused before they're decoded. Set before cv2 is imported, which is when OpenCV reads it.
MAX_PIXELS = 25_000_000
os.environ["OPENCV_IO_MAX_IMAGE_PIXELS"] = str(MAX_PIXELS)
import cv2, numpy as np

UNREADABLE = 2  # exit code: the upload isn't an image we can read (corrupt, or over MAX_PIXELS)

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


STRUCTURAL, NON_STRUCTURAL, GABLE = 1, 2, 3  # wall labels; 1 is also every wall of a simplified plan
KINDS = {STRUCTURAL: "structural", NON_STRUCTURAL: "non-structural", GABLE: "gable-end"}


def bands(ink, t):
    """Realistic-plan walls and windows drawn in parallel lines. Horizontal only; caller transposes.
    Returns ([(label, x0, y0, x1, y1)], windows as [x0, y0, x1, y1]), boxes end-exclusive, windows inclusive."""
    long = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, int(2 * t)), np.uint8))  # long lines only, so no text
    n, lab, st, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(long, cv2.MORPH_CLOSE, np.ones((int(0.6 * t) | 1, 1), np.uint8)))
    walls, wins = [], []
    for i in range(1, n):
        x, y, w, h, _ = st[i]
        if w < 2 * t:
            continue
        sub = long[y : y + h, x : x + w] * (lab[y : y + h, x : x + w] == i)
        count = (np.diff(sub, axis=0, prepend=0) == 1).sum(0)  # lines crossing each column
        divider = ink[y : y + h, x : x + w].mean(0) > 0.8  # columns inked across the whole band
        # stretches of equal line count, left to right: [count, x0, y0, x1, y1, dividers]
        runs, s = [], 0
        for j in range(1, w + 1):
            if j == w or count[j] != count[s]:
                rows = np.flatnonzero(sub[:, s:j].any(1))
                if count[s] >= 2 and j - s >= t / 2:
                    d = divider[s:j].astype(int)
                    runs.append([int(count[s]), x + s, y + rows[0], x + j, y + rows[-1] + 1, int((np.diff(d, prepend=0) == 1).sum())])
                s = j
        tall = lambda r: r[4] - r[2]
        glazing = [r[0] >= 3 for r in runs]
        for k in range(1, len(runs) - 1):  # a pane that lost a line between two glazed ones is thinner than them
            if glazing[k - 1] and glazing[k + 1] and tall(runs[k]) <= 0.75 * min(tall(runs[k - 1]), tall(runs[k + 1])):
                glazing[k] = True
        k = 0
        while k < len(runs):
            e = k + 1
            while e < len(runs) and glazing[k] and glazing[e] and runs[e][1] - runs[e - 1][3] <= 2:
                e += 1
            grp = runs[k:e]
            if glazing[k] and sum(r[5] for r in grp) >= 2:
                wins.append([int(v) for v in (grp[0][1], min(r[2] for r in grp), grp[-1][3] - 1, max(r[4] for r in grp) - 1)])
            else:
                for r in grp:
                    gable = any(q[0] == 4 and abs(tall(q) - tall(r)) <= 2 for q in runs if abs(q[1] - r[3]) <= 2 or abs(r[1] - q[3]) <= 2 or q is r)
                    if r[0] <= 4 and tall(r) <= 1.3 * t:  # thicker bundles are fittings, e.g. a drying rack
                        walls.append((GABLE if gable and r[0] >= 3 else NON_STRUCTURAL, *r[1:5]))
            k = e
    return walls, wins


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


def measure(thin, dark, x0, y0, x1, y1):
    """The dimension line labelled by horizontal text in box x0..x1, y0..y1, as (xa, xb, y), or None."""
    H, W = thin.shape
    h, cx, cy = y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2
    ls = [l for l in lines(thin, max(int(x1 - x0), 20)) if l[0] <= cx <= l[1] and y0 - 1.5 * h <= l[2] <= y1 + 1.5 * h]
    if not ls:
        return None
    xa, xb, y = min(ls, key=lambda l: abs(l[2] - cy))
    # a tick (extension line, slash or filled dot) is dark both above and below the line; take the nearest one
    # each side of the text. A dot can sit just past the end of the line, and the cut is at its centre.
    tick = dark[max(y - 6, 0) : max(y - 2, 0)].any(0) & dark[min(y + 3, H) : min(y + 7, H)].any(0)
    left = [x for x in range(max(xa - 10, 0), int(x0)) if tick[x]]
    right = [x for x in range(int(x1) + 1, min(xb + 11, W)) if tick[x]]

    def centre(x, step):
        end = x
        while 0 <= end + step < W and tick[end + step]:
            end += step
        return (x + end) / 2

    return (centre(left[-1], -1) if left else xa), (centre(right[0], 1) if right else xb), y


ROOM_WORDS = re.compile(r"BED|MASTER|STUDY|LIVING|DINING|KITCHEN|BATH|\bWC\b|SHELTER|STORE|YARD|LEDGE|BALCONY|FOYER|UTILITY", re.I)


def room_labels(boxes):
    """Room names printed on the plan, like "MASTER BEDROOM" or "BATH / WC", as [{text, x, y}] at their middle.
    Words stacked on lines just above each other ("HOUSE-" / "HOLD" / "SHELTER") are read as one label."""
    words = []
    for box, text, score in boxes:
        text = text.strip()
        if score < 0.6 or dim_metres(text) is not None or not re.search(r"[A-Za-z]{2}", text):
            continue
        (x0, y0), (x1, y1) = box.min(0), box.max(0)
        words.append(dict(text=text, x0=float(x0), y0=float(y0), x1=float(x1), y1=float(y1)))
    words.sort(key=lambda w: w["y0"])
    merged = []
    for w in words:
        h = w["y1"] - w["y0"]
        above = next((m for m in reversed(merged) if -0.5 * h <= w["y0"] - m["y1"] <= 0.8 * h
                      and min(m["x1"], w["x1"]) - max(m["x0"], w["x0"]) > 0), None)
        if above:
            joint = "" if above["text"].endswith("-") else " "
            above.update(text=above["text"].rstrip("-") + joint + w["text"], x0=min(above["x0"], w["x0"]),
                         x1=max(above["x1"], w["x1"]), y1=w["y1"])
        else:
            merged.append(dict(w))
    return [dict(text=" ".join(m["text"].split())[:60], x=(m["x0"] + m["x1"]) / 2, y=(m["y0"] + m["y1"]) / 2)
            for m in merged if ROOM_WORDS.search(m["text"])]


def detect_scale(im, thin):
    """Metres per pixel from the plan's own dimension strings, and the room names printed on it:
    (scale, None, labels) or (None, why not, labels)."""
    dark = (cv2.cvtColor(im, cv2.COLOR_BGR2GRAY) < 128).astype(np.uint8)
    try:
        from rapidocr import RapidOCR
    except ImportError:
        return None, "OCR not installed (pip install rapidocr onnxruntime), so no scale was read from the plan", []
    r = RapidOCR()(im)
    boxes = list(zip(*(() if r.boxes is None else (r.boxes, r.txts, r.scores))))
    labels = room_labels(boxes)
    samples = []
    for box, text, score in boxes:
        metres = dim_metres(text)
        if metres is None or score < 0.8:
            continue
        (x0, y0), (x1, y1) = box.min(0), box.max(0)
        if y1 - y0 > 1.5 * (x1 - x0):  # vertical text labels a vertical line: measure it transposed
            seg = measure(thin.T.copy(), dark.T.copy(), y0, x0, y1, x1)
            a, b = (None, None) if seg is None else ([seg[2], seg[0]], [seg[2], seg[1]])
        else:
            seg = measure(thin, dark, x0, y0, x1, y1)
            a, b = (None, None) if seg is None else ([seg[0], seg[2]], [seg[1], seg[2]])
        if seg and seg[1] - seg[0] >= 20:
            samples.append(dict(text=text, metres=metres, a=a, b=b, mpp=metres / (seg[1] - seg[0])))
    if not samples:
        return None, "no dimension strings found on the plan", labels
    agree = max(([s for s in samples if abs(s["mpp"] / t["mpp"] - 1) < 0.03] for t in samples), key=len)
    if len(samples) > 1 and len(agree) < 2:
        return None, f"{len(samples)} dimension strings found but their scales disagree", labels
    mpps = sorted(s.pop("mpp") for s in agree)
    for s in samples:
        s.pop("mpp", None)
    return dict(metresPerPx=mpps[len(mpps) // 2], confidence="high" if len(agree) > 1 else "low", samples=agree), None, labels


def polygons(mask):
    """Outer rings and holes of a mask, simplified. Each polygon is {outer, holes}."""
    cs, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    simp = [cv2.approxPolyDP(c, 1.5, True).reshape(-1, 2).tolist() for c in cs]
    return [dict(outer=simp[i], holes=[simp[j] for j in range(len(cs)) if hier[0][j][3] == i]) for i in range(len(cs)) if hier[0][i][3] < 0]


def kind_changes(kinds, x, a0, a1, t):
    """Where a run's wall kind changes for good, as coordinates between a0 and a1. kinds[j] is the kind in column
    x + j (0 = none). Stretches shorter than 2t are where a crossing wall's pixels sit, not a change of kind."""
    runs = []  # [kind, first column, last column] of each stretch of one kind, gaps (0) absorbed
    for j, k in enumerate(kinds):
        if not k:
            continue
        if runs and runs[-1][0] == k:
            runs[-1][2] = j
        else:
            runs.append([int(k), j, j])
    runs = [r for r in runs if r[2] - r[1] + 1 >= 2 * t] or runs
    merged = [runs[0]]
    for r in runs[1:]:
        if r[0] == merged[-1][0]:
            merged[-1][2] = r[2]
        else:
            merged.append(r)
    return [float(x + r[1]) for r in merged[1:] if a0 < x + r[1] < a1]


def to_draft(labels, t, plan, note):
    """Centreline walls between shared nodes, with the doors and windows as openings on them. labels: wall kind per pixel."""
    m = (labels > 0).astype(np.uint8)  # bridge each opening so its wall runs straight through it
    for x0, y0, x1, y1 in plan["windows"]:
        cx, cy, r = int((x0 + x1) / 2), int((y0 + y1) / 2), int(t / 2)
        box = (x0 - r, cy - r, x1 + r, cy + r) if x1 - x0 >= y1 - y0 else (cx - r, y0 - r, cx + r, y1 + r)  # glazing stops short of the wall
        cv2.rectangle(m, box[:2], box[2:], 1, -1)
    H, W = labels.shape
    for d in plan["doors"]:
        (hx, hy), (cx, cy) = d["hinge"], d["closed"]
        ux, uy = np.sign(cx - hx), np.sign(cy - hy)
        # On realistic plans a misread dashed door can span open floor between two walls and would become a wall,
        # so the wall must carry on past the far jamb. Simplified plans' doorways often end at a corner instead.
        far = [labels[min(max(cy + uy * s, 0), H - 1), min(max(cx + ux * s, 0), W - 1)] > 0 for s in range(int(1.5 * t))]
        if plan["style"] == "simplified" or np.mean(far) >= 0.6:
            cv2.line(m, d["hinge"], d["closed"], 1, max(int(t), 1))
    # [axis, c, a0, a1, thickness, x, kinds]: axis 0 runs east-west along y = c from x = a0 to a1; axis 1 is north-south,
    # stored transposed. kinds[j] is the wall kind drawn in pixel column x + j (0 where a bridge crosses an opening).
    # Every coordinate is a multiple of 0.5, so the arithmetic below stays exact.
    segs = []
    for axis, mm, ll in ((0, m, labels), (1, m.T.copy(), labels.T.copy())):
        runs = cv2.morphologyEx(mm, cv2.MORPH_OPEN, np.ones((1, max(int(2 * t), 3)), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats(runs)
        for i in range(1, n):
            x, y, w, h, _ = st[i]
            comp = (lab[y : y + h, x : x + w] == i) & (ll[y : y + h, x : x + w] > 0)  # bridges don't count
            cnt = comp.sum(0)
            if not cnt.any():
                continue
            th = float(np.median(cnt[cnt > 0]))
            if w < 1.5 * th:  # a column or blob, not a wall
                continue
            mid = (comp * np.arange(y, y + h)[:, None]).sum(0)[cnt > 0] / cnt[cnt > 0]
            # one straight run can be several kinds of wall end to end, e.g. a solid wall carrying on as a double line
            kinds = np.where(comp, ll[y : y + h, x : x + w], 0)
            kinds = np.array([np.bincount(k[k > 0]).argmax() if k.any() else 0 for k in kinds.T])
            segs.append([axis, round(2 * float(np.median(mid)) + 1) / 2, float(x), float(x + w), round(th, 1), x, kinds])
    # walls meet on centrelines: pull each end that stops at (or runs into) a crossing wall onto its centreline
    for a in segs:
        for e in (2, 3):
            near = [b for b in segs if b[0] != a[0] and b[2] - t / 2 <= a[1] <= b[3] + t / 2 and abs(a[e] - b[1]) <= (a[4] + b[4] + t) / 2]
            if near:
                a[e] = min(near, key=lambda b: abs(a[e] - b[1]))[1]
    nodes, walls = {}, []

    def node(x, y):
        return nodes.setdefault((x, y), dict(id=f"n{len(nodes) + 1}", x=x, y=y))["id"]

    for axis, c, a0, a1, th, x, kinds in segs:
        crossings = [b[1] for b in segs if b[0] != axis and a0 < b[1] < a1 and b[2] <= c <= b[3]]
        # a kind usually changes where another wall meets this one: cut there, not a few pixels off it
        changes = [k for k in kind_changes(kinds, x, a0, a1, t) if all(abs(k - q) > t for q in (a0, a1, *crossings))]
        cuts = sorted({a0, a1, *changes, *crossings})
        pt = (lambda a: (a, c)) if axis == 0 else (lambda a: (c, a))
        for p, q in zip(cuts, cuts[1:]):
            if q - p >= 1:
                k = kinds[max(int(p) - x, 0) : max(int(np.ceil(q)) - x, 1)]
                label = int(np.bincount(k[k > 0]).argmax()) if k.any() else int(np.bincount(kinds[kinds > 0]).argmax())
                walls.append({"id": f"w{len(walls) + 1}", "from": node(*pt(p)), "to": node(*pt(q)), "thickness": th, "kind": KINDS[label], "axis": axis, "c": c, "a0": p, "a1": q})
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
        # simplified plans draw every wall solid, so their kind isn't known
        walls=[{k: w[k] for k in ("id", "from", "to", "thickness", *(("kind",) if plan["style"] == "realistic" else ()))} | dict(confidence=0.9) for w in walls],
        openings=openings,
        labels=plan.get("labels", []),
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
    json.dumps(draft)  # fails on numpy numbers, which the upload can't write


def vectorize(path):
    try:
        im = cv2.imread(path)  # None for a file it can't decode
    except cv2.error:  # over MAX_PIXELS
        im = None
    if im is None:
        sys.exit(UNREADABLE)
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    wall, t = wall_mask(g)
    # thin dark ink on any floor colour: local contrast, not absolute darkness
    ink = cv2.morphologyEx(g, cv2.MORPH_BLACKHAT, np.ones((5, 5), np.uint8)) > 30
    thin = (ink & ~cv2.dilate(wall, np.ones((3, 3), np.uint8)).astype(bool)).astype(np.uint8)
    # a realistic window's lines are 2px apart, which the blackhat above fills in: plain darkness keeps them apart
    dark = ((g < 128) & ~cv2.dilate(wall, np.ones((3, 3), np.uint8)).astype(bool)).astype(np.uint8)
    (hw, hwin), (vw, vwin) = bands(dark, t), bands(dark.T.copy(), t)
    style = "realistic" if len(hwin) + len(vwin) >= 2 else "simplified"
    labels = wall.copy()
    if style == "realistic":
        for label, x0, y0, x1, y1 in hw:
            box = labels[y0:y1, x0:x1]
            box[box == 0] = label
        for label, y0, x0, y1, x1 in vw:  # found transposed
            box = labels[y0:y1, x0:x1]
            box[box == 0] = label
        wins = hwin + [[y0, x0, y1, x1] for x0, y0, x1, y1 in vwin]
    else:
        wins = windows(thin, wall, t) + [[y0, x0, y1, x1] for x0, y0, x1, y1 in windows(thin.T.copy(), wall.T.copy(), t)]
    ds = doors(thin, (labels > 0).astype(np.uint8), t)
    # a doorway's threshold strip looks just like a window: drop any "window" with a door in it
    mids = [((d["hinge"][0] + d["closed"][0]) / 2, (d["hinge"][1] + d["closed"][1]) / 2) for d in ds]
    wins = [w for w in wins if not any(w[0] - 3 <= x <= w[2] + 3 and w[1] - 3 <= y <= w[3] + 3 for x, y in mids)]
    scale, note, names = detect_scale(im, thin)
    plan = dict(style=style, walls=polygons(wall), windows=wins, doors=ds, scale=scale, labels=names)
    return im, plan, to_draft(labels, t, plan, note)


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
        cv2.line(o, [round(v) for v in s["a"]], [round(v) for v in s["b"]], (255, 0, 255), 2)
    nodes = {n["id"]: (round(n["x"]), round(n["y"])) for n in draft["nodes"]}
    colour = {"non-structural": (255, 200, 0), "gable-end": (255, 0, 255)}
    for w in draft["walls"]:
        cv2.line(o, nodes[w["from"]], nodes[w["to"]], colour.get(w.get("kind"), (0, 200, 255)), 2 if "kind" in w else 1)
    for p in nodes.values():
        cv2.circle(o, p, 2, (0, 200, 255), -1)
    return o


# Checked by eye against the --debug overlays; the run fails if detection drifts. Simplified plans: door count.
DOORS = dict(p6_116=8, p6_123=7, p6_131=4, p6_145=4, p6_174=8, p6_191=5, p6_97=4, p6_99=4, p7_140=8, p7_247=7, p7_264=8, p7_285=8, p7_322=8)
# Realistic plans: metres per pixel (to 1%), windows, and walls of each kind
REALISTIC = dict(more_real_floorplan_1=dict(scale=0.01852, windows=5, kinds={"structural": 15, "non-structural": 21, "gable-end": 1}))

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
    for path in sorted(glob.glob(os.path.join(PLANS, "*.png")) + glob.glob(os.path.join(PLANS, "*.jpg"))):
        name = os.path.splitext(os.path.basename(path))[0]
        im, plan, draft = vectorize(path)
        kinds = {k: sum(w.get("kind") == k for w in draft["walls"]) for k in KINDS.values()}
        scale = plan["scale"] and round(plan["scale"]["metresPerPx"], 5)
        print(name, plan["style"], *(f"{k}={len(draft[k])}" for k in ("walls", "openings")), f"windows={len(plan['windows'])}", f"doors={len(plan['doors'])}", f"scale={scale}", kinds if plan["style"] == "realistic" else "", *draft["warnings"])
        if debug:
            os.makedirs(debug, exist_ok=True)
            cv2.imwrite(os.path.join(debug, name + ".png"), overlay(im, plan, draft))
        assert plan["style"] == ("realistic" if name in REALISTIC else "simplified"), f"{name}: read as {plan['style']}"
        if name in REALISTIC:
            want = REALISTIC[name]
            assert scale and abs(scale / want["scale"] - 1) < 0.01, f"{name}: scale {scale}, expected {want['scale']}"
            assert len(plan["windows"]) == want["windows"], f"{name}: expected {want['windows']} windows"
            assert all(kinds[k] == n for k, n in want["kinds"].items()), f"{name}: expected walls {want['kinds']}"
            # every wall is structural exactly when its centreline runs through solid black (counts alone can't
            # see one wall read wrong each way)
            solid, _ = wall_mask(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY))
            nodes = {n["id"]: n for n in draft["nodes"]}
            for w in draft["walls"]:
                a, b = nodes[w["from"]], nodes[w["to"]]
                ts = np.linspace(0, 1, 50)
                share = solid[(a["y"] + ts * (b["y"] - a["y"])).round().astype(int), (a["x"] + ts * (b["x"] - a["x"])).round().astype(int)].mean()
                assert (w["kind"] == "structural") == (share >= 0.5), f"{name}: {w['id']} is {w['kind']} but {share:.0%} solid"
        else:
            assert plan["walls"] and plan["windows"], name
            assert len(plan["doors"]) == DOORS[name], f"{name}: expected {DOORS[name]} doors"
        check(draft)
