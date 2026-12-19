"""Read the LINZ "NZ Addresses" export (New Zealand only): the Shapefile .zip or a .csv, no libraries needed.

Download it free from https://data.linz.govt.nz/layer/123113 (needs a free LINZ account), as
Shapefile or CSV in WGS 84 (EPSG:4326). Then pass it to build_city.py with --linz-addresses.
"""
import csv, io, re, struct, zipfile

csv.field_size_limit(10 ** 8)

# Shapefile .dbf column names are cut to 10 characters; LINZ keeps the CSV column order.
DBF_NAMES = ["address_id", "road_id", "full_address_number", "full_road_name", "full_address",
             "territorial_authority", "unit", "address_number", "address_number_suffix",
             "address_number_high", "road_name", "road_name_type", "road_name_suffix",
             "suburb_locality", "town_city", "is_land", "address_lifecycle", "full_road_name_ascii",
             "full_address_ascii", "territorial_authority_ascii", "road_name_ascii",
             "suburb_locality_ascii", "town_city_ascii"]


def _shp_rows(z, base):
    shp, dbf = z.open(base + ".shp"), z.open(base + ".dbf")
    shp.read(100)
    hdr = dbf.read(32)
    nrec, hlen, rlen = struct.unpack("<IHH", hdr[4:12])
    desc = dbf.read(hlen - 32)
    fields = []
    for off in range(0, len(desc) - 1, 32):
        if desc[off] == 0x0D:
            break
        fields.append(desc[off + 16])
    names = DBF_NAMES if len(fields) == len(DBF_NAMES) else [f"f{i}" for i in range(len(fields))]
    for _ in range(nrec):
        _, clen = struct.unpack(">ii", shp.read(8))
        content = shp.read(clen * 2)
        rec = dbf.read(rlen)
        if struct.unpack("<i", content[:4])[0] != 1:
            continue
        x, y = struct.unpack("<dd", content[4:20])
        row, pos = {}, 1
        for name, size in zip(names, fields):
            row[name] = rec[pos:pos + size].decode("utf-8", "replace").strip()
            pos += size
        row["_lon"], row["_lat"] = x, y
        yield row


def rows(path):
    print("  reading", path, flush=True)
    if path.lower().endswith(".zip"):
        z = zipfile.ZipFile(path)
        shp = [n for n in z.namelist() if n.lower().endswith(".shp")]
        if shp:
            return _shp_rows(z, shp[0][:-4])
        name = next(n for n in z.namelist() if n.lower().endswith(".csv"))
        return csv.DictReader(io.TextIOWrapper(z.open(name), encoding="utf-8-sig", newline=""))
    return csv.DictReader(open(path, encoding="utf-8-sig", newline=""))


POINT = re.compile(r"POINT\s*\(\s*([-\d.]+)\s+([-\d.]+)\s*\)", re.I)


def lonlat(row):
    if "_lon" in row:
        return row["_lon"], row["_lat"]
    for k in ("WKT", "wkt", "geometry", "shape"):
        if row.get(k):
            m = POINT.search(row[k])
            if m:
                return float(m.group(1)), float(m.group(2))
    for kx, ky in (("gd2000_xcoord", "gd2000_ycoord"), ("x", "y"), ("lon", "lat")):
        if row.get(kx) and row.get(ky):
            return float(row[kx]), float(row[ky])
    return None


def to_int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None
