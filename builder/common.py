"""Shared helpers for the city builder: downloads (OpenStreetMap), geometry and the city boundary.

Only the Python standard library is used, so there is nothing to install.
"""
import json, math, os, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
CACHE = os.path.join(ROOT, "cache")
UA = "calendar-to-open-world-mission-map/1.0 (self-hosted city builder)"

# Public Overpass API servers (free, shared, run by volunteers). Tried in turn when one is busy.
OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- downloads

def http_json(url, data=None, timeout=300):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def overpass(query, tries=12):
    """Ask the public Overpass servers, backing off exponentially when they're busy (as they ask)."""
    data = urllib.parse.urlencode({"data": query}).encode()
    wait = 15
    for attempt in range(tries):
        url = OVERPASS[attempt % len(OVERPASS)]
        try:
            res = http_json(url, data)
            if "error" in res.get("remark", ""):           # a "successful" answer that was cut short: don't keep it
                raise RuntimeError("answer cut short (busy)")
            return res
        except Exception as e:
            reason = "busy" if "502" in str(e) or "504" in str(e) or "429" in str(e) or "Expecting value" in str(e) else str(e)
            if attempt == tries - 1:
                break
            log(f"    {url.split('/')[2]}: {reason}; trying again in {wait}s")
            time.sleep(wait)
            wait = min(wait * 2, 600)
    raise RuntimeError("The free OpenStreetMap servers (Overpass) are too busy right now. Try again in a while.")


def nominatim(q, limit=8):
    """Search OpenStreetMap's place search (Nominatim). Max 1 request a second, per its usage policy."""
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "jsonv2", "limit": limit, "addressdetails": 0, "accept-language": "en"})
    time.sleep(1.1)
    return http_json(url, timeout=60)


def city_boundaries(q, points=False):
    """Boundaries (OpenStreetMap relations) matching a city name. Some cities are only a point, with the boundary
    under another name ("Copenhagen" -> "Copenhagen Municipality"): then the boundary around that point is added.
    With points=True, a city that has no boundary at all is returned as its point (enough for a square map)."""
    hits = nominatim(q)
    found = [h for h in hits if h.get("osm_type") == "relation"]

    def around(h, lat, lon):
        s, n, w, e = (float(x) for x in h["boundingbox"])
        return s <= lat <= n and w <= lon <= e

    point = next((h for h in hits if h.get("osm_type") == "node" and h.get("category") == "place"
                  and h.get("type") in ("city", "town")), None)
    if point:
        lat, lon = float(point["lat"]), float(point["lon"])
        parts = [x.strip() for x in point["display_name"].split(",")]
        if len(parts) > 2 and not any(around(h, lat, lon) for h in found):
            more = [h for h in nominatim(f"{parts[1]}, {parts[-1]}") if h.get("osm_type") == "relation" and around(h, lat, lon)]
            for h in more[:1]:
                h["name"] = point.get("name") or parts[0]            # call it what people call it
                found.insert(0, h)
        for h in found:
            if around(h, lat, lon):
                h["lat"], h["lon"] = point["lat"], point["lon"]      # the city's real centre, not the outline's middle
        if points and not any(around(h, lat, lon) for h in found):
            found.insert(0, point)
    # "Copenhagen, Denmark" also matches a village in the Town of Denmark, New York: if some matches are in the
    # country that was typed, leave out the rest
    country = lambda h: h["display_name"].split(",")[-1].strip().lower()
    typed = q.split(",")[-1].strip().lower()
    return [h for h in found if country(h) == typed] or found


def tiles(bbox, size):
    """Split bbox (w, s, e, n) into roughly size x size degree tiles, as Overpass 's,w,n,e' strings."""
    w, s, e, n = bbox
    rows = max(1, math.ceil((n - s) / size))
    cols = max(1, math.ceil((e - w) / size))
    dy, dx = (n - s) / rows, (e - w) / cols
    for r in range(rows):
        for c in range(cols):
            yield f"{s + r * dy:.5f},{w + c * dx:.5f},{s + (r + 1) * dy:.5f},{w + (c + 1) * dx:.5f}"


ADDRESS_TAGS = ("addr:housenumber", "addr:street", "addr:suburb", "addr:city")


def fetch_layer(cache_dir, name, body, out, bbox, size, before=0, total=0):
    """Download one OpenStreetMap layer tile by tile (resumable: finished tiles are kept in cache/)."""
    tile_dir = os.path.join(cache_dir, "tiles", name)
    os.makedirs(tile_dir, exist_ok=True)
    seen = {}
    parts = list(tiles(bbox, size))
    for i, b in enumerate(parts, 1):
        path = os.path.join(tile_dir, f"{i:03d}.json")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                res = json.load(f)
        else:
            res = overpass(f"[out:json][timeout:240];({body.format(b=b)});{out}")
            with open(path, "w", encoding="utf-8") as f:
                json.dump(res, f, separators=(",", ":"))
            time.sleep(1.5)
        for el in res.get("elements", []):
            if name == "addresses":                 # big cities have millions: keep only what's used, to save memory
                el["tags"] = {k: v for k, v in el.get("tags", {}).items() if k in ADDRESS_TAGS}
            seen[(el["type"], el["id"])] = el
        log(f"  {name}: part {i}/{len(parts)}, {len(seen)} items" + (f" (download {before + i} of {total})" if total else ""))
    return list(seen.values())


# ---------------------------------------------------------------- geometry

def dp(pts, tol):
    """Douglas-Peucker line simplification."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    t2 = tol * tol
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]; bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L == 0:
                d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
                d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d > best:
                best, idx = d, i
        if best > t2:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def coords(el):
    return [(round(g["lon"], 5), round(g["lat"], 5)) for g in el.get("geometry", []) if g]


def area_m2(ring):
    lat0 = math.radians(ring[0][1])
    kx, ky = 111320 * math.cos(lat0), 110540
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        a += (x1 * kx) * (y2 * ky) - (x2 * kx) * (y1 * ky)
    return abs(a) / 2


def signed_area(r):
    return sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(r, r[1:])) / 2


def stitch(ways):
    """Join way segments end to end into closed rings (direction may be flipped)."""
    ways = [list(w) for w in ways if len(w) > 1]
    rings = []
    while ways:
        ring = ways.pop()
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, w in enumerate(ways):
                if w[0] == ring[-1]:
                    ring += w[1:]
                elif w[-1] == ring[-1]:
                    ring += w[-2::-1]
                elif w[-1] == ring[0]:
                    ring = w[:-1] + ring
                elif w[0] == ring[0]:
                    ring = w[:0:-1] + ring
                else:
                    continue
                ways.pop(i)
                changed = True
                break
        if ring[0] == ring[-1] and len(ring) >= 4:
            rings.append(ring)
    return rings


class Region:
    """The city boundary: test points, clip lines, and the mask that hides everything outside it."""

    def __init__(self, relation):
        ways = [[(round(g["lon"], 6), round(g["lat"], 6)) for g in m["geometry"]]
                for m in relation["members"] if m["type"] == "way" and m.get("role") in ("outer", "")]
        # "inner" outlines are left out on purpose: a separate town surrounded by the city (Frederiksberg in
        # Copenhagen, Vatican City in Rome) belongs on the map, rather than being a hole drawn as sea
        self.rings = stitch(ways)
        if not self.rings:
            raise ValueError("The boundary has no closed outline in OpenStreetMap.")
        self.boxes = [(min(x for x, _ in r), min(y for _, y in r), max(x for x, _ in r), max(y for _, y in r))
                      for r in self.rings]
        self.edges = [list(zip(r, r[1:])) for r in self.rings]
        self.bbox = (min(b[0] for b in self.boxes), min(b[1] for b in self.boxes),
                     max(b[2] for b in self.boxes), max(b[3] for b in self.boxes))
        # edges sorted into thin horizontal bands, so testing a point only looks at the few edges level with it
        self.band = max((self.bbox[3] - self.bbox[1]) / 2000, 1e-9)
        self.bands = {}
        for edges in self.edges:
            for a, b in edges:
                lo, hi = sorted((a[1], b[1]))
                for k in range(self._band(lo), self._band(hi) + 1):
                    self.bands.setdefault(k, []).append((a, b))

    def _band(self, y):
        return math.floor((y - self.bbox[1]) / self.band)

    def contains(self, x, y):
        inside = False
        for (ax, ay), (bx, by) in self.bands.get(self._band(y), ()):
            if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
                inside = not inside
        return inside

    def _crossing(self, p, q):
        best, pt = 2.0, None
        px, py = p; qx, qy = q
        rx, ry = qx - px, qy - py
        for (x0, y0, x1, y1), edges in zip(self.boxes, self.edges):
            if max(px, qx) < x0 or min(px, qx) > x1 or max(py, qy) < y0 or min(py, qy) > y1:
                continue
            for (ax, ay), (bx, by) in edges:
                sx, sy = bx - ax, by - ay
                den = rx * sy - ry * sx
                if den == 0:
                    continue
                t = ((ax - px) * sy - (ay - py) * sx) / den
                u = ((ax - px) * ry - (ay - py) * rx) / den
                if 0 <= t <= 1 and 0 <= u <= 1 and t < best:
                    best, pt = t, (round(px + t * rx, 5), round(py + t * ry, 5))
        return pt

    def clip_line(self, pts):
        """Split a line into the pieces inside the boundary."""
        pieces, cur, prev_in = [], [], None
        for i, p in enumerate(pts):
            now_in = self.contains(*p)
            if i and now_in != prev_in:
                c = self._crossing(pts[i - 1], p)
                if c:
                    cur.append(c)
                if not now_in:
                    if len(cur) > 1:
                        pieces.append(cur)
                    cur = []
            if now_in:
                cur.append(p)
            prev_in = now_in
        if len(cur) > 1:
            pieces.append(cur)
        return pieces

    def outside_mask(self, pad=1.0):
        w, s, e, n = self.bbox
        outer = [(w - pad, s - pad), (e + pad, s - pad), (e + pad, n + pad), (w - pad, n + pad), (w - pad, s - pad)]
        return [outer] + self.rings


def square(lat, lon, km):
    """A boundary that is simply a square, km wide, around a point (same shape as an OpenStreetMap relation)."""
    dy = km / 2 / 110.574
    dx = km / 2 / (111.320 * math.cos(math.radians(lat)))
    corners = [(-dx, -dy), (dx, -dy), (dx, dy), (-dx, dy), (-dx, -dy)]
    return {"type": "square", "id": f"{lat:.3f},{lon:.3f},{km:g}km", "tags": {}, "members": [
        {"type": "way", "role": "outer", "geometry": [{"lon": lon + x, "lat": lat + y} for x, y in corners]}]}


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
    return os.path.getsize(path)
