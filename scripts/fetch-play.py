"""Builds static-data/play.json, the parks, public playgrounds and fitness corners near bus stops and stations.

Run with:  pip install pyarrow shapely && python3 scripts/fetch-play.py
No key or account needed. It joins:
  - NParks "Parks" (data.gov.sg): the names and rough positions of its parks
  - NParks "Park Facilities" (data.gov.sg): playgrounds and fitness areas in parks, updated daily
  - Sport Singapore "Sport Facilities" (data.gov.sg): fitness corners from the 2024 census
  - HDB "HDB Existing Building" (data.gov.sg): where each block is, and that it is public housing
  - OpenStreetMap, through Overture Maps: park outlines and other playgrounds
Each row is ["park", "play" or "fitness", name, place, lat, lng]. Parks are too big to be a point, so most
also have a sixth item: their outlines, each a list of [lat, lng].
"""
import csv
import io
import json
import math
import os
import re
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import pyarrow.dataset as ds
import pyarrow.fs as fs
import shapely

DATA = Path(__file__).resolve().parent.parent / "static-data"
RADIUS_M = 500  # keep in step with NEAR_M in web-app/nearby.js
PARKS = "d_0542d48f0991541706b58059381a6eca"
PARK_FACILITIES = "d_14d807e20158338fd578c2913953516e"
SPORT_FACILITIES = "d_2cfb0867cdeb2b7303068995699dc33b"
HDB_BUILDINGS = "d_16b157c52ed637edd6ba1232e026258d"
BUCKET = "overturemaps-us-west-2/release/"

# The census also lists condos, schools and clubs, so a venue off HDB land counts only if its name
# says it is a public place, or if it matches a park on the map.
PUBLIC = re.compile(r"playground|\bP/?G\b|open ?space|(interim|neighbourhood|linear|town|community) park", re.I)
PLAYGROUND = re.compile(r"playground|\bP/?G\b", re.I)
NOT_PLACE = re.compile(r"\bPC\b|park connector", re.I)  # kilometres long, so one point means little
FITNESS = re.compile(r"(fitness|exercise) (corner|area)", re.I)
NOT_PARK = re.compile(r"guardhouse|heritage trees|domain of the istana|interim boundary|schr.dinger|cultural hub", re.I)
NOT_PUBLIC_LAND = {"school", "kindergarten", "college", "university", "hospital", "military", "base", "clinic", "education"}
SHARED_HOMES = {"hdb", "landed", "terrace", "detached", "single_family", "rural", "urban"}
SMALL = {"of", "the", "at"}


def get(url):
    # data.gov.sg turns away Python's default user agent.
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "open-data-script/1.0"}), timeout=120) as res:
        return res.read()


def dataset(id):
    answer = json.loads(get(f"https://api-open.data.gov.sg/v1/public/api/datasets/{id}/poll-download"))
    return get(answer["data"]["url"]).decode("utf-8-sig")


def metres(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1]) * 111_190  # Singapore is close enough to the equator


def title(text):
    words = re.sub(r"\s+", " ", text.strip()).lower().split(" ")
    return " ".join(w if i and w in SMALL else re.sub(r"(^|[-(@/])([a-z])", lambda m: m[1] + m[2].upper(), w)
                    for i, w in enumerate(words))


def full_name(name):
    """Writes out the short forms: "Chuan Green PG", "Siang Kuang Ave Interim Pk"."""
    name = re.sub(r"\bP/?G\b", "Playground", name, flags=re.I)
    return re.sub(r"\bPk\b", "Park", re.sub(r"\bAve\b", "Avenue", name))


def simple(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


class Grid:
    """Things with a position, in squares of about 1 km."""

    def __init__(self):
        self.cells = defaultdict(list)

    def add(self, at, item=None):
        self.cells[int(at[0] * 100), int(at[1] * 100)].append((at, item))

    def near(self, at, reach):
        row, col = int(at[0] * 100), int(at[1] * 100)
        found = ((metres(at, there), item) for r in (-1, 0, 1) for c in (-1, 0, 1)
                 for there, item in self.cells.get((row + r, col + c), ()))
        return sorted((f for f in found if f[0] <= reach), key=lambda f: f[0])


# ---------- what the places are measured against and named after ----------

starts = Grid()
for _, _, _, lat, lng in json.loads((DATA / "stops.json").read_text()):
    starts.add((lat, lng))
for _, _, exits in json.loads((DATA / "stations.json").read_text()):
    for lat, lng in exits:
        starts.add((lat, lng))

s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"),
                     tls_ca_file_path=os.environ.get("SSL_CERT_FILE"))
release = max(f.path for f in s3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory)
x, y = ds.field("bbox", "xmin"), ds.field("bbox", "ymin")
singapore = (x > 103.55) & (x < 104.15) & (y > 1.15) & (y < 1.48)


def overture(kind, columns):
    return ds.dataset(f"{release}/{kind}/", filesystem=s3, format="parquet").to_table(columns=columns, filter=singapore).to_pylist()


streets, addresses, doors = {}, Grid(), {}
for a in overture("theme=addresses/type=address", ["country", "street", "postcode", "bbox"]):
    if a["country"] == "SG" and a["street"]:
        at = (a["bbox"]["ymin"], a["bbox"]["xmin"])
        streets[a["postcode"]] = title(a["street"])
        doors[a["postcode"]] = at
        addresses.add(at, title(a["street"]))

blocks, block_at = Grid(), {}
for b in json.loads(dataset(HDB_BUILDINGS))["features"]:
    p, middle = b["properties"], shapely.from_geojson(json.dumps(b["geometry"])).centroid
    street = streets.get(p["POSTAL_COD"])
    at = (middle.y, middle.x)
    block_at[p["POSTAL_COD"]] = (at, f"Blk {p['BLK_NO']} {street}" if street else f"Blk {p['BLK_NO']}")
    if street:
        blocks.add(at, block_at[p["POSTAL_COD"]][1])
block_points = [shapely.Point(at[1], at[0]) for at, _ in block_at.values()]

osm = overture("theme=base/type=land_use", ["names", "class", "source_tags", "geometry"])
parks, closed, playgrounds = [], [], []
for area in osm:
    area["tags"] = dict(area["source_tags"] or [])
    area["name"] = (area["names"] or {}).get("primary")
    area["shape"] = shapely.from_wkb(area["geometry"])
    if area["class"] == "playground":
        playgrounds.append(area)
    elif area["shape"].geom_type not in ("Polygon", "MultiPolygon"):
        continue
    elif area["class"] == "park" and area["name"]:
        parks.append(area)
    elif area["class"] in NOT_PUBLIC_LAND:
        closed.append(area["shape"])
    elif area["class"] == "residential" and area["tags"].get("residential", "").lower() not in SHARED_HOMES:
        closed.append(area["shape"])
# A housing estate on the map that isn't labelled, but holds HDB blocks, is public.
hdb_tree = shapely.STRtree(block_points)
closed = [shape for shape in closed if not len(hdb_tree.query(shape, predicate="contains"))]
closed_tree = shapely.STRtree(closed)
park_tree = shapely.STRtree([p["shape"] for p in parks])
park_names = defaultdict(list)
for p in parks:
    middle = p["shape"].centroid
    park_names[simple(p["name"])].append((middle.y, middle.x))


def place_of(at):
    """Words that help someone find an unnamed spot."""
    point = shapely.Point(at[1], at[0])
    inside = [parks[i] for i in park_tree.query(point, predicate="within")]
    if inside:
        return min(inside, key=lambda p: p["shape"].area)["name"]
    block = blocks.near(at, 80)
    if block:
        return f"Near {block[0][1]}"
    street = addresses.near(at, 150)
    return f"Near {street[0][1]}" if street else ""


# ---------- parks ----------

corners = []
outlines = defaultdict(list)  # a park is often drawn in several pieces
for p in parks:
    if NOT_PARK.search(p["name"]) or p["tags"].get("access") in ("private", "customers", "no") or len(closed_tree.query(p["shape"].centroid, predicate="within")):
        continue
    # Some playgrounds and fitness corners are drawn as small parks.
    if PLAYGROUND.search(p["name"]):
        playgrounds.append(p)
    if FITNESS.search(p["name"]):
        corners.append(p)
    if not PLAYGROUND.search(p["name"]) and not FITNESS.search(p["name"]):
        outlines[simple(p["name"])].append(p)

rows, counts = [], Counter()
for pieces in outlines.values():
    rings = []
    for p in pieces:
        for part in shapely.get_parts(p["shape"]):
            ring = part.exterior.simplify(0.0001)  # about 11 m
            if any(starts.near((lat, lng), RADIUS_M) for lng, lat in ring.segmentize(0.002).coords):
                rings.append([[round(lat, 5), round(lng, 5)] for lng, lat in ring.coords])
    if rings:
        middle = max((p["shape"] for p in pieces), key=lambda shape: shape.area).representative_point()
        rows.append(["park", pieces[0]["name"], "", round(middle.y, 5), round(middle.x, 5), rings])
        counts["park from OpenStreetMap"] += 1
for f in json.loads(dataset(PARKS))["features"]:
    name, (lng, lat) = full_name(title(f["properties"]["NAME"])), f["geometry"]["coordinates"][:2]
    if NOT_PARK.search(name) or NOT_PLACE.search(name) or PLAYGROUND.search(name) or "Connector" in name:
        continue
    drawn = park_tree.query(shapely.Point(lng, lat), predicate="dwithin", distance=0.0005)
    if simple(name) not in park_names and not len(drawn) and starts.near((lat, lng), RADIUS_M):
        rows.append(["park", name, "", round(lat, 5), round(lng, 5)])
        counts["park from NParks"] += 1

# ---------- playgrounds and fitness corners ----------

kept = {"play": Grid(), "fitness": Grid()}


def keep(source, kind, name, place, at, apart):
    """Adds a place unless it is out of reach or already listed within `apart` metres."""
    if starts.near(at, RADIUS_M) and not kept[kind].near(at, apart):
        kept[kind].add(at)
        counts[f"{kind} from {source}"] += 1
        rows.append([kind, name, "" if place == name else place, round(at[0], 5), round(at[1], 5)])


for f in json.loads(dataset(PARK_FACILITIES))["features"]:
    kind = {"PLAYGROUND": "play", "FITNESS AREA": "fitness"}.get(f["properties"]["CLASS"])
    if kind:
        lng, lat = f["geometry"]["coordinates"][:2]
        keep("NParks", kind, "", place_of((lat, lng)), (lat, lng), 15)

for p in playgrounds:
    tags, middle = p["tags"], p["shape"].centroid
    if tags.get("access") in ("private", "customers", "no") or tags.get("indoor") in ("yes", "room") or "construction" in tags:
        continue
    if len(closed_tree.query(middle, predicate="within")):
        continue
    at = (middle.y, middle.x)
    keep("OpenStreetMap", "play", p["name"] or "", place_of(at), at, 40)
for p in corners:
    middle = p["shape"].centroid
    keep("OpenStreetMap", "fitness", p["name"], place_of((middle.y, middle.x)), (middle.y, middle.x), 40)

for venue in csv.DictReader(io.StringIO(dataset(SPORT_FACILITIES))):
    if venue["SportsFacility"] != "Fitness Corner":
        continue
    name, code = re.sub(r"\s+", " ", venue["VenueName"]).strip(" -"), venue["PostalCode"].strip()
    if re.search(r"school|college|centre", name, re.I):
        continue
    if code in block_at:  # the block is exact; the census rounds to about 100 m
        at, block = block_at[code]
        keep("the census", "fitness", "" if NOT_PLACE.search(name) else name, block, at, 40)
        continue
    if not name or NOT_PLACE.search(name) or not venue["Latitude"]:
        continue
    rough = (float(venue["Latitude"]), float(venue["Longitude"]))
    mapped = any(metres(rough, at) < 600 for at in park_names.get(simple(name), ()))
    if not PUBLIC.search(name) and not mapped:
        continue
    at = doors.get(code, rough)
    name = title(full_name(name)) if name.isupper() or PLAYGROUND.search(name) else name
    if PLAYGROUND.search(name):
        # The map often has the playground itself. Use its position, which is better.
        keep("the census", "play", name, streets.get(code, ""), at, 120)
    keep("the census", "fitness", name, streets.get(code, ""), at, 120)

if counts["fitness from the census"] < 1000 or counts["play from OpenStreetMap"] < 800 or counts["fitness from NParks"] < 200 or counts["park from OpenStreetMap"] < 300:
    raise SystemExit(f"Too few places came back ({dict(counts)}), so the existing file was left alone.")
rows.sort(key=lambda r: (r[3], r[4], r[0], r[1]))
(DATA / "play.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n")
print(f"Saved {len(rows)} places, with map data from {release.rsplit('/', 1)[-1]}: {dict(counts)}")
