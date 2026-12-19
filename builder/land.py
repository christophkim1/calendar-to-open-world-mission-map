"""Land and water shapes from OpenStreetMap coastlines and lakes.

OpenStreetMap draws every coastline with the land on its LEFT. Inside the map's rectangle we cut the
coastlines where they leave it, then walk round the rectangle's edge (anticlockwise) from each exit
to the next entry, which closes the land into polygons. Lakes and rivers come from natural=water.
"""
from common import dp, signed_area, area_m2, stitch, coords

EPS = 1e-9


def _join(ways):
    """Join coastline ways that continue one another (never flipped: direction tells land from sea)."""
    ways = [list(w) for w in ways if len(w) > 1]
    by_start = {}
    for w in ways:
        by_start.setdefault(w[0], []).append(w)
    used, chains = set(), []
    for w in ways:
        if id(w) in used:
            continue
        used.add(id(w))
        chain = w[:]
        # extend forwards
        while chain[0] != chain[-1]:
            nxt = next((c for c in by_start.get(chain[-1], []) if id(c) not in used), None)
            if not nxt:
                break
            used.add(id(nxt)); chain += nxt[1:]
        chains.append(chain)
    # extend backwards: a chain whose end is another chain's start
    merged = True
    while merged:
        merged = False
        starts = {c[0]: c for c in chains if c[0] != c[-1]}
        for c in chains:
            if c[0] == c[-1]:
                continue
            other = starts.get(c[-1])
            if other is not None and other is not c:
                c += other[1:]
                chains.remove(other)
                merged = True
                break
    return chains


def _clip_pieces(chain, box):
    """Pieces of a chain inside box, as (points, entered_from_edge, left_to_edge)."""
    x0, y0, x1, y1 = box
    inside = lambda p: x0 - EPS <= p[0] <= x1 + EPS and y0 - EPS <= p[1] <= y1 + EPS

    def cross(p, q):
        # Liang-Barsky: where segment p->q crosses the box edge (one crossing assumed)
        (px, py), (qx, qy) = p, q
        dx, dy = qx - px, qy - py
        best = None
        for t in ([(x0 - px) / dx, (x1 - px) / dx] if dx else []) + ([(y0 - py) / dy, (y1 - py) / dy] if dy else []):
            if 0 <= t <= 1:
                x, y = px + t * dx, py + t * dy
                if x0 - 1e-7 <= x <= x1 + 1e-7 and y0 - 1e-7 <= y <= y1 + 1e-7:
                    if best is None or (abs(t - 0.5) < abs(best[0] - 0.5)):
                        best = (t, (min(max(x, x0), x1), min(max(y, y0), y1)))
        return best[1] if best else None

    def through(p, q):
        # segment with both ends outside that still passes through the box: return entry and exit points
        (px, py), (qx, qy) = p, q
        dx, dy = qx - px, qy - py
        t0, t1 = 0.0, 1.0
        for d, lo, hi, s in ((dx, x0, x1, px), (dy, y0, y1, py)):
            if abs(d) < EPS:
                if s < lo or s > hi:
                    return None
            else:
                a, b = (lo - s) / d, (hi - s) / d
                if a > b:
                    a, b = b, a
                t0, t1 = max(t0, a), min(t1, b)
                if t0 > t1:
                    return None
        return (px + t0 * dx, py + t0 * dy), (px + t1 * dx, py + t1 * dy)

    pieces, cur = [], None
    for i, p in enumerate(chain):
        pin = inside(p)
        if i == 0:
            cur = [p] if pin else None
            continue
        prev = chain[i - 1]
        qin = inside(prev)
        if pin and qin:
            cur.append(p)
        elif pin and not qin:
            c = cross(prev, p)
            cur = [c, p] if c else [p]
        elif qin and not pin:
            c = cross(prev, p)
            if c:
                cur.append(c)
            pieces.append(cur); cur = None
        else:
            t = through(prev, p)
            if t:
                pieces.append([t[0], t[1]])
    if cur and len(cur) > 1:
        pieces.append(cur)          # open end inside the box (incomplete data): kept, may not close
    return pieces


def _pos(p, box):
    """Position along the box edge, anticlockwise from the bottom-left corner, in [0, 4)."""
    x0, y0, x1, y1 = box
    x, y = p
    w, h = x1 - x0, y1 - y0
    d = [abs(y - y0), abs(x - x1), abs(y - y1), abs(x - x0)]
    side = d.index(min(d))
    if side == 0:
        return (x - x0) / w
    if side == 1:
        return 1 + (y - y0) / h
    if side == 2:
        return 2 + (x1 - x) / w
    return (3 + (y1 - y) / h) % 4


CORNERS = lambda box: [(box[2], box[1]), (box[2], box[3]), (box[0], box[3]), (box[0], box[1])]  # at 1, 2, 3, 4(=0)


def land_polygons(coast_ways, box):
    """Return (land_rings, water_rings) inside box from coastline ways."""
    chains = _join(coast_ways)
    islands, holes, pieces = [], [], []
    x0, y0, x1, y1 = box
    for ch in chains:
        if ch[0] == ch[-1] and all(x0 <= p[0] <= x1 and y0 <= p[1] <= y1 for p in ch):
            (islands if signed_area(ch) > 0 else holes).append(ch)
        else:
            if ch[0] == ch[-1]:
                # a closed coastline that leaves the frame: start it outside so every piece runs edge to edge
                i = next(i for i, p in enumerate(ch) if not (x0 <= p[0] <= x1 and y0 <= p[1] <= y1))
                ch = ch[i:-1] + ch[:i + 1]
            pieces += [pc for pc in _clip_pieces(ch, box) if len(pc) > 1]

    # keep only pieces that start and end on the box edge
    on_edge = lambda p: min(abs(p[0] - x0), abs(p[0] - x1), abs(p[1] - y0), abs(p[1] - y1)) < 1e-6
    pieces = [pc for pc in pieces if on_edge(pc[0]) and on_edge(pc[-1])]
    land = []
    if pieces:
        corners = CORNERS(box)
        entries = [(_pos(pc[0], box), k) for k, pc in enumerate(pieces)]
        done = set()
        for k in range(len(pieces)):
            if k in done:
                continue
            ring, cur, guard = [], k, 0
            while cur not in done and guard < len(pieces) + 2:
                guard += 1
                done.add(cur)
                pc = pieces[cur]
                ring += pc
                sx = _pos(pc[-1], box)
                # next entry going anticlockwise from this exit
                nxt = min(entries, key=lambda e: ((e[0] - sx) % 4) or 4)
                gap = ((nxt[0] - sx) % 4) or 4
                # corners passed on the way
                for j in range(1, 5):
                    corner_s = (int(sx) + j) % 4
                    dist = ((corner_s - sx) % 4) or 4
                    if dist < gap:
                        ring.append(corners[(corner_s - 1) % 4])
                cur = nxt[1]
            if len(ring) > 2:
                ring.append(ring[0])
                land.append(ring)
    elif holes or not islands:
        # no coastline crossing the frame: either all land (inland city, or water bodies inside land)
        if not islands or holes:
            land.append([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)])
    land += islands
    return land, holes


def water_polygons(els, min_m2=2000):
    rings = []
    for el in els:
        if el["type"] == "way":
            pts = coords(el)
            if len(pts) >= 4 and pts[0] == pts[-1]:
                rings.append(pts)
        elif el["type"] == "relation":
            outers = [[(round(g["lon"], 5), round(g["lat"], 5)) for g in m.get("geometry", []) if g]
                      for m in el.get("members", []) if m["type"] == "way" and m.get("role") == "outer"]
            rings += stitch(outers)
    return [r for r in rings if area_m2(r) >= min_m2]


def build(coast_els, water_els, box, tol=0.00003):
    coast_ways = [coords(e) for e in coast_els if e["type"] == "way"]
    land, sea_holes = land_polygons(coast_ways, box)
    lakes = water_polygons(water_els) + sea_holes
    feats = []
    for r in land:
        r = dp(r, tol)
        if len(r) >= 4:
            feats.append({"type": "Feature", "properties": {"k": "land"},
                          "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in r]]}})
    for r in lakes:
        r = dp(r, tol)
        if len(r) >= 4:
            feats.append({"type": "Feature", "properties": {"k": "lake"},
                          "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in r]]}})
    return {"type": "FeatureCollection", "features": feats}, len(land), len(lakes)
