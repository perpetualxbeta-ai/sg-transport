"""Builds static-data/food.json, the food places near bus stops and stations, from Overture Maps.

Run with:  pip install pyarrow && python3 scripts/fetch-food.py
Reads the newest monthly release from Overture's public storage. No key or account needed.
Each row is [name, kind, address, lat, lng].
"""
import json
import math
import os
import re
from collections import defaultdict
from pathlib import Path

import pyarrow.dataset as ds
import pyarrow.fs as fs

DATA = Path(__file__).resolve().parent.parent / "static-data"
BUCKET = "overturemaps-us-west-2/release/"
RADIUS_M = 500  # keep in step with NEAR_M in web-app/nearby.js
MIN_CONFIDENCE = 0.6  # Overture's own score that a place exists; lower ones are often gone
NOT_FOOD = {
    "bar", "lounge", "brewery", "winery", "distillery", "alcoholic_beverage_venue",  # basic categories
    "airport_lounge", "internet_cafe", "candy_store", "chocolatier",  # specific ones
}
WRONG = re.compile(r"7-?eleven|nespresso|kindergarten", re.I)  # shops filed under food by mistake
KIND = {"food_and_drink": "Food place", "food_truck_stand": "Food stall", "texmex_restaurant": "Tex-Mex restaurant",
        "bar_and_grill_restaurant": "Bar and grill", "hong_kong_style_cafe": "Hong Kong style cafe"}


def metres(a_lat, a_lng, b_lat, b_lng):
    return math.hypot(a_lat - b_lat, a_lng - b_lng) * 111_190  # Singapore is close enough to the equator


def kind_of(place):
    kind = (place["taxonomy"] or {}).get("primary") or "food_and_drink"
    return KIND.get(kind, kind.replace("_", " ").capitalize())


def same_name(name):
    short = re.split(r"[@|(（]| - ", name)[0]
    return re.sub(r"[^a-z0-9]", "", short.lower()) or name


s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", proxy_options=os.environ.get("HTTPS_PROXY"),
                     tls_ca_file_path=os.environ.get("SSL_CERT_FILE"))
release = max(f.path for f in s3.get_file_info(fs.FileSelector(BUCKET)) if f.type == fs.FileType.Directory)
places = ds.dataset(f"{release}/theme=places/type=place/", filesystem=s3, format="parquet")
x, y = ds.field("bbox", "xmin"), ds.field("bbox", "ymin")
found = places.to_table(
    columns=["names", "addresses", "taxonomy", "basic_category", "confidence", "operating_status", "bbox"],
    filter=(x > 103.55) & (x < 104.15) & (y > 1.15) & (y < 1.48) & (ds.field("confidence") >= MIN_CONFIDENCE),
).to_pylist()

# Everywhere someone can search from, in a grid of about 1 km squares.
cell = lambda lat, lng: (int(lat * 100), int(lng * 100))
starts = defaultdict(list)
for _, _, _, lat, lng in json.loads((DATA / "stops.json").read_text()):
    starts[cell(lat, lng)].append((lat, lng))
for _, _, exits in json.loads((DATA / "stations.json").read_text()):
    for lat, lng in exits:
        starts[cell(lat, lng)].append((lat, lng))


def around(grid, lat, lng):
    row, col = cell(lat, lng)
    return (item for r in (-1, 0, 1) for c in (-1, 0, 1) for item in grid.get((row + r, col + c), ()))


kept = defaultdict(list)
rows = []
for p in sorted(found, key=lambda p: -p["confidence"]):
    name = ((p["names"] or {}).get("primary") or "").strip()
    address = next((a for a in p["addresses"] or [] if a["country"] == "SG"), None)
    levels = (p["taxonomy"] or {}).get("hierarchy") or [""]
    if not name or not address or levels[0] != "food_and_drink":
        continue
    if NOT_FOOD & {p["basic_category"], levels[-1]} or WRONG.search(name) or "closed" in (p["operating_status"] or ""):
        continue
    lat, lng = round(p["bbox"]["ymin"], 5), round(p["bbox"]["xmin"], 5)
    if not any(metres(lat, lng, *at) <= RADIUS_M for at in around(starts, lat, lng)):
        continue
    # Two sources often list the same place a few metres apart.
    if any(k == same_name(name) and metres(lat, lng, *at) < 120 for k, at in around(kept, lat, lng)):
        continue
    kept[cell(lat, lng)].append((same_name(name), (lat, lng)))
    street = re.sub(r"[\s,]*(Singapore)?[\s,]*$", "", (address.get("freeform") or "").replace("\n", " "))
    rows.append([name, kind_of(p), street, lat, lng])

if len(rows) < 10_000:
    raise SystemExit(f"Only {len(rows)} places came back, so the existing file was left alone.")
rows.sort(key=lambda r: (r[3], r[4], r[0]))
(DATA / "food.json").write_text("[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]\n")
print(f"Saved {len(rows)} places from {release.rsplit('/', 1)[-1]}.")
