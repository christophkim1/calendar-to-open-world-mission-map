"""Build the map data for one city, from OpenStreetMap (and, in New Zealand, optionally LINZ addresses).

Examples
  python builder/build_city.py --name "Wellington City, New Zealand"
  python builder/build_city.py --name "Bath, England" --slug bath
  python builder/build_city.py --name "Copenhagen, Denmark" --around 40      (a 40 x 40 km square round its centre)
  python builder/build_city.py --relation 4266321            (an OpenStreetMap boundary relation id)
  python builder/build_city.py --name "Auckland" --linz-addresses raw/lds-nz-addresses-SHP.zip

Writes web/cities/<slug>/ and keeps downloads in cache/<slug>/ so a stopped build can resume.
Made for city-sized areas (roughly up to 60 x 60 km). Larger areas are refused unless --force.
"""
import argparse, glob, json, math, os, re, shutil, sys, unicodedata
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import (CACHE, WEB, Region, area_m2, coords, dp, city_boundaries, fetch_layer, log, overpass,
                    square, tiles, write_json)
import land as landmod

MAX_DEG2 = 0.45      # about 60 x 60 km at mid latitudes; bigger needs --force
HARD_DEG2 = 2.5      # never: too big for the browser and for the free download servers
CELL = 0.05          # detail grid (degrees); one file per cell

ROADS = ("motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|"
         "motorway_link|trunk_link|primary_link|secondary_link|tertiary_link")
LAYERS = {   # name: (Overpass query body, output, tile size in degrees)
    "roads":     (f'way["highway"~"^({ROADS})$"]({{b}});', "out tags geom;", 0.15),
    "green":     ('way["leisure"~"^(park|golf_course|nature_reserve|pitch)$"]({b});'
                  'way["landuse"~"^(grass|forest|recreation_ground|cemetery)$"]({b});'
                  'way["natural"~"^(wood|scrub)$"]({b});', "out tags geom;", 0.2),
    "beaches":   ('way["natural"~"^(beach|sand)$"]({b});', "out tags geom;", 0.5),
    "coastline": ('way["natural"="coastline"]({b});', "out geom;", 1.0),
    "water":     ('way["natural"="water"]({b});rel["natural"="water"]({b});'
                  'way["waterway"="riverbank"]({b});', "out geom;", 0.5),
    "places":    ('nwr["name"]["amenity"]({b});nwr["name"]["shop"]({b});nwr["name"]["leisure"]({b});'
                  'nwr["name"]["tourism"]({b});nwr["name"]["office"]({b});nwr["name"]["healthcare"]({b});'
                  'nwr["name"]["aeroway"="aerodrome"]({b});', "out tags center;", 0.25),
    "labels":    ('node["name"]["place"~"^(city|town|suburb|quarter|village|hamlet|island|islet|neighbourhood)$"]({b});'
                  'way["name"]["place"~"^(island|islet)$"]({b});', "out tags center;", 1.0),
    "addresses": ('nwr["addr:housenumber"]["addr:street"]({b});', "out tags center;", 0.1),
}

ROAD_CLASS = {"motorway": 0, "motorway_link": 0, "trunk": 1, "trunk_link": 1, "primary": 2, "primary_link": 2,
              "secondary": 3, "secondary_link": 3, "tertiary": 4, "tertiary_link": 4}
GREEN_CLASS = {"park": "park", "golf_course": "golf", "nature_reserve": "reserve", "pitch": "pitch", "grass": "grass",
               "forest": "forest", "recreation_ground": "park", "cemetery": "cemetery", "wood": "forest", "scrub": "scrub"}
AMENITY = {
    "restaurant": "food", "cafe": "food", "fast_food": "food", "bar": "food", "pub": "food", "food_court": "food",
    "ice_cream": "food", "biergarten": "food", "bank": "money", "atm": "money", "bureau_de_change": "money",
    "fuel": "car", "car_wash": "car", "car_rental": "car", "parking": "car", "charging_station": "car",
    "hospital": "health", "clinic": "health", "doctors": "health", "dentist": "health", "pharmacy": "health",
    "veterinary": "health", "ferry_terminal": "travel", "bus_station": "travel", "cinema": "social",
    "theatre": "social", "nightclub": "social", "community_centre": "social", "events_venue": "social",
    "arts_centre": "social", "school": "work", "university": "work", "college": "work", "library": "work",
}
LEISURE = {"fitness_centre": "gym", "sports_centre": "gym", "swimming_pool": "gym", "stadium": "social",
           "park": "social", "golf_course": "social"}


def slugify(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "city"


# ---------------------------------------------------------------- 1. the city boundary

def find_city(name, pick, points):
    hits = city_boundaries(name, points)
    if not hits:
        sys.exit(f'No city boundary found for "{name}". Try adding the country, e.g. "{name}, Germany", '
                 "or pass --relation with an OpenStreetMap relation id.")
    log("Matches (OpenStreetMap boundaries):")
    for i, h in enumerate(hits, 1):
        log(f"  {i}. {h.get('display_name')}  [{h.get('category')}/{h.get('type')}, {h.get('osm_type')} {h['osm_id']}]")
    h = hits[pick - 1]
    log(f"Using #{pick}. If that's the wrong place, run again with --pick <number> or --relation <id>.")
    return h


def other_city(slug, rel_id):
    """True if the downloads kept under this name are for a different boundary."""
    path = os.path.join(CACHE, slug, "boundary.json")
    if not os.path.exists(path):
        return False
    with open(path, encoding="utf-8") as f:
        return json.load(f).get("id") != rel_id


def load_boundary(rel_id, cache_dir):
    path = os.path.join(cache_dir, "boundary.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    els = overpass(f"[out:json][timeout:180];rel({rel_id});out geom;").get("elements", [])
    if not els:
        sys.exit(f"OpenStreetMap has no relation {rel_id}.")
    write_json(path, els[0])
    return els[0]


# ---------------------------------------------------------------- 2. map layers

def in_ring(x, y, ring):
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside
    return inside


def mostly_sea(pts, land):
    """True if over 30% of a shape is off the coast (marine reserves: painting them would turn the sea green)."""
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    x0, y0, dx, dy = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
    test = [(x0 + dx * (i + 0.5) / 14, y0 + dy * (j + 0.5) / 14) for i in range(14) for j in range(14)]
    test = [p for p in test if in_ring(*p, pts)]
    sea = sum(not any(in_ring(*p, r) for r in land) for p in test)
    return bool(test) and sea > 0.3 * len(test)


def build_map(region, raw, out):
    w, s, e, n = region.bbox
    cells_dir = os.path.join(out, "map", "cells")
    shutil.rmtree(cells_dir, ignore_errors=True)
    os.makedirs(cells_dir)
    overview, cells = [], {}
    cell_of = lambda x, y: (int((y - s) // CELL), int((x - w) // CELL))

    def feat(kind, pts, props):
        if kind == "Polygon":
            g = {"type": "Polygon", "coordinates": [[list(p) for p in pts]]}
        else:
            g = {"type": "LineString", "coordinates": [list(p) for p in pts]}
        return {"type": "Feature", "properties": props, "geometry": g}

    def put(f, pts):
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        cells.setdefault(cell_of((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2), []).append(f)

    count = {"roads": 0, "parks": 0, "beaches": 0, "labels": 0}
    for el in raw["roads"]:
        pts = coords(el)
        if len(pts) < 2:
            continue
        c = ROAD_CLASS.get(el["tags"].get("highway", ""), 5)
        props = {"k": "road", "c": c}
        if el["tags"].get("name"):
            props["n"] = el["tags"]["name"]
        pieces = region.clip_line(pts)
        for p in pieces:
            put(feat("LineString", dp(p, 0.00002), props), p)
            if c <= 3:
                overview.append(feat("LineString", dp(p, 0.0002), props))
        count["roads"] += bool(pieces)

    bw, bs, be, bn = region.bbox
    land, _ = landmod.land_polygons([coords(e) for e in raw["coastline"] if e["type"] == "way"],
                                    (bw - 0.03, bs - 0.03, be + 0.03, bn + 0.03))
    land = [dp(r, 0.0001) for r in land]
    for kind, layer in (("green", "green"), ("beach", "beaches")):
        for el in raw[layer]:
            pts = coords(el)
            if len(pts) < 4 or pts[0] != pts[-1]:
                continue
            a = area_m2(pts)
            if a < 300:
                continue
            cx = sum(p[0] for p in pts[:-1]) / (len(pts) - 1)
            cy = sum(p[1] for p in pts[:-1]) / (len(pts) - 1)
            if not region.contains(cx, cy):
                continue
            t = el["tags"]
            cls = GREEN_CLASS.get(t.get("leisure") or t.get("landuse") or t.get("natural"), "park") if kind == "green" else "sand"
            if cls == "reserve" and mostly_sea(pts, land):
                continue
            props = {"k": kind, "c": cls}
            if t.get("name") and a > 20000:
                props["n"] = t["name"]
            put(feat("Polygon", dp(pts, 0.00002), props), pts)
            if a > 400000:
                overview.append(feat("Polygon", dp(pts, 0.0002), props))
            count["parks" if kind == "green" else "beaches"] += 1

    labels = []
    for el in raw["labels"]:
        x = el.get("lon") or el.get("center", {}).get("lon")
        y = el.get("lat") or el.get("center", {}).get("lat")
        if x is None or not region.contains(x, y):
            continue
        place = el["tags"].get("place")
        place = "suburb" if place == "quarter" else ("village" if place == "hamlet" else place)
        overview.append({"type": "Feature", "properties": {"k": "label", "c": place, "n": el["tags"]["name"]},
                         "geometry": {"type": "Point", "coordinates": [round(x, 5), round(y, 5)]}})
        labels.append((place, el["tags"]["name"], x, y))
        count["labels"] += 1

    mask = {"type": "Feature", "properties": {"k": "mask"},
            "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in dp(r, 0.0001)] for r in region.outside_mask()]}}
    size = write_json(os.path.join(out, "map", "mask.json"), {"type": "FeatureCollection", "features": [mask]})
    size += write_json(os.path.join(out, "map", "overview.json"), {"type": "FeatureCollection", "features": overview})
    names = []
    for (r, c), feats in sorted(cells.items()):
        if r < 0 or c < 0:
            continue
        names.append(f"{r}_{c}")
        size += write_json(os.path.join(cells_dir, f"{r}_{c}.json"), {"type": "FeatureCollection", "features": feats})
    write_json(os.path.join(out, "map", "index.json"), {"bbox": [w, s, e, n], "cell": CELL, "cells": names})
    log(f"  map: {count['roads']} roads, {count['parks']} parks, {count['beaches']} beaches, "
        f"{count['labels']} place names, {len(names)} files, {size / 1e6:.1f} MB")
    return labels


def build_land(region, raw, out):
    w, s, e, n = region.bbox
    box = (w - 0.03, s - 0.03, e + 0.03, n + 0.03)
    fc, nl, nw = landmod.build(raw["coastline"], raw["water"], box)
    size = write_json(os.path.join(out, "map", "land.json"), fc)
    log(f"  land: {nl} land shapes, {nw} lakes/rivers, {size / 1e6:.1f} MB")


# ---------------------------------------------------------------- 3. named places (for name-only locations)

def category(t):
    if t.get("aeroway") == "aerodrome":
        return "travel"
    if t.get("amenity") in AMENITY:
        return AMENITY[t["amenity"]]
    if t.get("leisure") in LEISURE:
        return LEISURE[t["leisure"]]
    if t.get("shop"):
        return "car" if t["shop"] in {"car", "car_repair", "car_parts", "tyres"} else "shopping"
    if t.get("healthcare"):
        return "health"
    if t.get("office"):
        return "work"
    if t.get("tourism"):
        return "social"
    return "other"


def build_places(region, raw, out):
    rows, seen = [], set()
    airport = None
    for el in raw["places"]:
        t = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or not t.get("name") or not region.contains(lon, lat):
            continue
        key = (t["name"].lower(), round(lat, 4), round(lon, 4))
        if key in seen:
            continue
        seen.add(key)
        rows.append([t["name"], category(t), round(lat, 5), round(lon, 5), t.get("addr:suburb") or t.get("addr:city") or ""])
        if t.get("aeroway") == "aerodrome" and t.get("iata") and (airport is None or t.get("aerodrome:type") == "international"):
            airport = {"lat": round(lat, 5), "lon": round(lon, 5), "label": t["name"]}
    rows.sort(key=lambda r: r[0].lower())
    size = write_json(os.path.join(out, "places.json"), {"cols": ["name", "cat", "lat", "lon", "suburb"], "rows": rows})
    log(f"  places: {len(rows)} named places, {size / 1e6:.1f} MB" + (f"; airport: {airport['label']}" if airport else "; no airport inside the boundary"))
    return airport


# ---------------------------------------------------------------- 4. street addresses

def write_addresses(by_suburb, road_suburbs, out):
    adir = os.path.join(out, "addresses")
    shutil.rmtree(adir, ignore_errors=True)
    os.makedirs(adir)
    suburbs = sorted(by_suburb)
    pos = {sb: i for i, sb in enumerate(suburbs)}
    bundles, cur, size = [], {}, 0
    for sb in suburbs:
        est = len(by_suburb[sb]) * 55
        if cur and size + est > 1_000_000:
            bundles.append(cur); cur, size = {}, 0
        cur[sb] = by_suburb[sb]; size += est
    if cur:
        bundles.append(cur)
    total, bundle_of = 0, {}
    for b, group in enumerate(bundles):
        total += write_json(os.path.join(adir, f"b{b}.json"), {str(pos[sb]): rows for sb, rows in group.items()})
        for sb in group:
            bundle_of[pos[sb]] = b
    total += write_json(os.path.join(adir, "index.json"), {
        "suburbs": suburbs, "bundle": [bundle_of[i] for i in range(len(suburbs))],
        "roads": {r: sorted(pos[sb] for sb in ss) for r, ss in road_suburbs.items()}})
    return len(suburbs), total


NUM = re.compile(r"^(?:(?P<unit>[\w]+)\s*/\s*)?(?P<n>\d+)\s*(?P<suf>[A-Za-z]?)(?:\s*[-–]\s*(?P<hi>\d+)[A-Za-z]?)?$")


def nearest_label(labels):
    """Suburb finder: the nearest suburb-type place name, using a coarse grid for speed."""
    pts = [(nm, x, y) for (c, nm, x, y) in labels if c in ("suburb", "neighbourhood", "village", "town", "city")]
    grid = {}
    for p in pts:
        grid.setdefault((int(p[1] // 0.02), int(p[2] // 0.02)), []).append(p)

    def find(x, y):
        gx, gy = int(x // 0.02), int(y // 0.02)
        for r in range(1, 8):
            cand = [p for i in range(gx - r, gx + r + 1) for j in range(gy - r, gy + r + 1) for p in grid.get((i, j), [])]
            if cand:
                k = math.cos(math.radians(y))
                return min(cand, key=lambda p: ((p[1] - x) * k) ** 2 + (p[2] - y) ** 2)[0]
        return ""
    return find


def build_addresses_osm(region, raw, labels, out):
    find = nearest_label(labels)
    by_suburb, road_suburbs, kept = {}, {}, 0
    for el in raw["addresses"]:
        t = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or not region.contains(lon, lat):
            continue
        road = t["addr:street"].strip()
        suburb = (t.get("addr:suburb") or "").strip() or find(lon, lat) or (t.get("addr:city") or "").strip()
        for part in re.split(r"[;,]", t["addr:housenumber"]):
            m = NUM.match(part.strip())
            if not m:
                continue
            row = [m["unit"] or "", int(m["n"]), (m["suf"] or "").upper(), int(m["hi"]) if m["hi"] else None,
                   road, round(lat, 6), round(lon, 6)]
            by_suburb.setdefault(suburb, []).append(row)
            road_suburbs.setdefault(road, set()).add(suburb)
            kept += 1
    nsub, size = write_addresses(by_suburb, road_suburbs, out)
    log(f"  addresses (OpenStreetMap): {kept} addresses in {nsub} suburbs, {size / 1e6:.1f} MB")
    return kept


def build_addresses_linz(region, path, out):
    import linz
    by_suburb, road_suburbs, kept = {}, {}, 0
    for row in linz.rows(path):
        if (row.get("address_lifecycle") or "Current") != "Current":
            continue
        ll = linz.lonlat(row)
        if not ll or not region.contains(*ll):
            continue
        suburb = row.get("suburb_locality_ascii") or row.get("suburb_locality") or ""
        road = row.get("full_road_name_ascii") or row.get("full_road_name") or ""
        by_suburb.setdefault(suburb, []).append([
            row.get("unit") or "", linz.to_int(row.get("address_number")), row.get("address_number_suffix") or "",
            linz.to_int(row.get("address_number_high")), road, round(ll[1], 6), round(ll[0], 6)])
        road_suburbs.setdefault(road, set()).add(suburb)
        kept += 1
    nsub, size = write_addresses(by_suburb, road_suburbs, out)
    log(f"  addresses (LINZ): {kept} addresses in {nsub} suburbs, {size / 1e6:.1f} MB")
    return kept


# ---------------------------------------------------------------- 5. city settings for the page

def write_city(out, slug, name, region, airport, address_source, n_addresses, km):
    w, s, e, n = region.bbox
    # starting view: the centre of the boundary, zoomed so the whole city fits a ~1400 px wide screen
    span = max(e - w, (n - s) * 1.6)
    zoom = round(max(8.5, min(13.5, math.log2(360 * 1400 / 512 / span) - 0.3)), 2)
    pad_x, pad_y = (e - w) * 0.35 + 0.1, (n - s) * 0.35 + 0.1
    city = {
        "name": name, "slug": slug, "area": f"{km[0]:.0f} × {km[1]:.0f} km",
        "center": [round((w + e) / 2, 5), round((s + n) / 2, 5)], "zoom": zoom,
        "minZoom": round(max(6, zoom - 2.5), 2),
        "bounds": [[round(w - pad_x, 4), round(s - pad_y, 4)], [round(e + pad_x, 4), round(n + pad_y, 4)]],
        "airport": airport,
        "suburbAliases": {},
        "addresses": {"source": address_source, "count": n_addresses},
        "credits": [["OpenStreetMap contributors", "https://www.openstreetmap.org/copyright"]] +
                   ([["LINZ (CC BY 4.0)", "https://data.linz.govt.nz/"]] if address_source == "LINZ" else []),
    }
    with open(os.path.join(out, "city.js"), "w", encoding="utf-8") as f:
        f.write("// Made by builder/build_city.py. Safe to edit: name, starting view, airport, suburbAliases.\n")
        f.write("window.CITY = " + json.dumps(city, indent=2, ensure_ascii=False) + ";\n")


# ---------------------------------------------------------------- main

def main():
    ap = argparse.ArgumentParser(description="Build map data for one city (city-sized areas only).")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--name", help='city to search for, e.g. "Wellington City, New Zealand"')
    g.add_argument("--relation", type=int, help="OpenStreetMap boundary relation id")
    g.add_argument("--center", help='build around this point, "lat,lon" (needs --around)')
    ap.add_argument("--around", type=float, metavar="KM",
                    help="map a square this many km wide round the city's centre, instead of its boundary (e.g. 40)")
    ap.add_argument("--pick", type=int, default=1, help="which search match to use (default 1)")
    ap.add_argument("--slug", help="folder name for this city (default: from the name)")
    ap.add_argument("--display-name", help="name shown on the map (default: from OpenStreetMap)")
    ap.add_argument("--linz-addresses", help="New Zealand only: path to the LINZ NZ Addresses export (.zip or .csv)")
    ap.add_argument("--no-addresses", action="store_true", help="skip street addresses (name lookup only)")
    ap.add_argument("--force", action="store_true", help="allow areas larger than city size (slow, big files)")
    a = ap.parse_args()

    if a.center and not a.around:
        ap.error("--center needs --around, e.g. --around 40")
    if a.relation and a.around:
        ap.error("--around works with --name or --center, not --relation")
    if a.around is not None and not 2 <= a.around <= 170:
        ap.error("--around should be between 2 and 170 (km)")
    box_rel = None
    if a.relation:
        rel_id, name = a.relation, None
    elif a.center:
        try:
            lat, lon = (float(x) for x in a.center.split(","))
        except ValueError:
            ap.error('--center should look like "55.687,12.570"')
        name = None
    else:
        h = find_city(a.name, a.pick, bool(a.around))
        rel_id, name = h["osm_id"], h.get("name") or a.name.split(",")[0]
        lat, lon = float(h["lat"]), float(h["lon"])
    if a.around:
        box_rel = square(lat, lon, a.around)
        rel_id = box_rel["id"]
    slug = a.slug or slugify(a.display_name or name or f"city-{rel_id}")
    if not a.slug:                             # one name, two maps (Portland and Portland, or two sizes): keep them apart
        base = slug
        options = [base] + ([f"{base}-{a.around:g}km"] if a.around else []) + [f"{base}-{slugify(str(rel_id))}"]
        slug = next((s for s in options if not other_city(s, rel_id)), options[-1])
    cache_dir = os.path.join(CACHE, slug)
    os.makedirs(cache_dir, exist_ok=True)

    if box_rel:
        log(f"\n1/5  Boundary ({a.around:g} x {a.around:g} km square round the centre)")
        write_json(os.path.join(cache_dir, "boundary.json"), box_rel)
        rel = box_rel
    else:
        log(f"\n1/5  Boundary (OpenStreetMap relation {rel_id})")
        rel = load_boundary(rel_id, cache_dir)
    name = a.display_name or rel.get("tags", {}).get("name:en") or rel.get("tags", {}).get("name") or name
    region = Region(rel)
    w, s, e, n = region.bbox
    deg2 = (e - w) * (n - s) * math.cos(math.radians((s + n) / 2))
    km = (e - w) * 111 * math.cos(math.radians((s + n) / 2)), (n - s) * 111
    log(f"  {name}: about {km[0]:.0f} x {km[1]:.0f} km")
    if deg2 > HARD_DEG2:
        sys.exit("  That's far bigger than a city. Pick a city or district boundary instead.")
    if deg2 > MAX_DEG2 and not a.force:
        sys.exit("  That's bigger than this project is made for (about 60 x 60 km). Pick a smaller boundary,\n"
                 "  or add --force to try anyway (large downloads, slow map).")

    log("\n2/5  Downloading OpenStreetMap data (resumes if stopped; can take 10-60 minutes)")
    box = (w - 0.03, s - 0.03, e + 0.03, n + 0.03)
    want = [k for k in LAYERS if not (k == "addresses" and (a.linz_addresses or a.no_addresses))]
    raw, before = {}, 0
    parts = {k: sum(1 for _ in tiles(box, LAYERS[k][2])) for k in want}
    for k in want:
        body, out, size = LAYERS[k]
        raw[k] = fetch_layer(cache_dir, k, body, out, box, size, before, sum(parts.values()))
        before += parts[k]

    out = os.path.join(WEB, "cities", slug)
    os.makedirs(out, exist_ok=True)
    log("\n3/5  Building the map")
    labels = build_map(region, raw, out)
    build_land(region, raw, out)
    log("\n4/5  Places and addresses")
    airport = build_places(region, raw, out)
    if a.no_addresses:
        shutil.rmtree(os.path.join(out, "addresses"), ignore_errors=True)
        src, count = None, 0
    elif a.linz_addresses:
        src, count = "LINZ", build_addresses_linz(region, a.linz_addresses, out)
    else:
        src, count = "OpenStreetMap", build_addresses_osm(region, raw, labels, out)
        if count < 1000:
            log("  Few addresses in OpenStreetMap here: most events will be placed by place name instead,\n"
                "  and some will need you to drop the pin yourself.")
    log("\n5/5  City settings")
    write_city(out, slug, name, region, airport, src, count, km)
    total = sum(os.path.getsize(p) for p in glob.glob(os.path.join(out, "**", "*"), recursive=True) if os.path.isfile(p))
    log(f"\nDone: web/cities/{slug}/ ({total / 1e6:.0f} MB).")
    log(f'Open the map with  ?city={slug}  on the address, or set it as the default in web/config.js.')


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        sys.exit(f"\n{e}\nNothing is lost: run the same command again and it carries on where it stopped.")
    except KeyboardInterrupt:
        sys.exit("\nStopped. Run the same command again to carry on where it stopped.")
