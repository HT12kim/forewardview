# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.4.0", "orjson==3.13.0"]
# ///
"""Build an offline spatial index from a Geofabrik South Korea OSM extract."""
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import sys

import orjson
import osmium

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "data" / "korea.sqlite"
FIELDS = ("name", "building", "height", "building:levels", "highway", "natural", "waterway", "leisure")
WATER = {"river", "stream", "canal"}


def records(source):
    factory = osmium.geom.GeoJSONFactory()
    filters = osmium.filter.KeyFilter("building", "highway", "natural", "waterway", "leisure")
    objects = (osmium.FileProcessor(str(source)).with_locations("sparse_mem_array")
               .with_areas().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY | osmium.osm.AREA))
               .with_filter(filters))
    for obj in objects:
        tags = dict(obj.tags)
        if (tags.get("military") or tags.get("landuse") == "military"
                or tags.get("building") in {"military", "bunker"}
                or tags.get("tunnel", "no") != "no" or tags.get("location") == "underground"):
            continue
        try:
            if obj.is_area():
                if not (tags.get("building", "no") != "no" or tags.get("natural") == "water"
                        or tags.get("leisure") in {"park", "garden"}):
                    continue
                geometry = orjson.loads(factory.create_multipolygon(obj))
                points = [point for polygon in geometry["coordinates"] for point in polygon[0]]
                osm_id = ("way/" if obj.from_way() else "relation/") + str(obj.orig_id())
            else:
                if "highway" not in tags and tags.get("waterway") not in WATER:
                    continue
                geometry = orjson.loads(factory.create_linestring(obj))
                points = geometry["coordinates"]
                osm_id = "way/" + str(obj.id)
        except (RuntimeError, osmium.InvalidLocationError):
            continue
        if not points:
            continue
        xs, ys = zip(*points)
        west, east, south, north = min(xs), max(xs), min(ys), max(ys)
        props = {k: tags[k] for k in FIELDS if k in tags}
        # Higher priority keeps major roads and larger footprints at low zoom.
        if geometry["type"] == "LineString":
            priority = {"footway": 0, "path": 0, "steps": 0, "service": 1,
                        "residential": 2, "unclassified": 2}.get(tags.get("highway"), 4)
        elif "building" in tags:
            size = (east - west) * (north - south) * 1e10
            priority = 3 if size >= 1000 else 2 if size >= 300 else 1
        else:
            priority = 4
        yield west, east, south, north, priority, orjson.dumps(
            {"id": osm_id, "properties": props, "geometry": geometry})


def build(source):
    temporary = DESTINATION.with_suffix(".sqlite.build")
    with osmium.io.Reader(str(source)) as reader:
        stamp = reader.header().get("osmosis_replication_timestamp")
    if stamp.isdigit():
        stamp = datetime.fromtimestamp(int(stamp), timezone.utc).isoformat()
    temporary.unlink(missing_ok=True)
    db = sqlite3.connect(temporary)
    try:
        db.executescript("""
            PRAGMA journal_mode=OFF;
            PRAGMA synchronous=OFF;
            PRAGMA cache_size=-196608;
            CREATE TABLE metadata (updated TEXT);
            CREATE TABLE shapes (id INTEGER PRIMARY KEY, body BLOB);
            CREATE VIRTUAL TABLE extent USING rtree(id, west, east, south, north, +priority);
        """)
        db.execute("INSERT INTO metadata VALUES (?)", (stamp or None,))
        count = 0
        for count, (w, e, s, n, priority, body) in enumerate(records(source), 1):
            db.execute("INSERT INTO shapes VALUES (?,?)", (count, body))
            db.execute("INSERT INTO extent VALUES (?,?,?,?,?,?)", (count, w, e, s, n, priority))
            if count % 250000 == 0:
                print(count, "features indexed", flush=True)
        if not count:
            raise ValueError("Empty extract")
        db.commit()
    finally:
        db.close()
    temporary.replace(DESTINATION)
    print(count, "features ready", stamp)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
