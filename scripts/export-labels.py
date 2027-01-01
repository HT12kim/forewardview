"""Build independent, north-referenced OSM label anchors from the local ODbL indexes."""
import json
import sqlite3
from collections import defaultdict
from pathlib import Path

data = Path(__file__).resolve().parents[1] / "data"
tiles = defaultdict(list)
seen = set()


def add(name, kind, zoom, x, y):
    if not name or len(name) > 28 or not (123 < x < 133 and 32 < y < 40):
        return
    key = (name, round(x, 4), round(y, 4))
    if key in seen:
        return
    seen.add(key)
    tile = "cities" if zoom < 12 else f"{int(x)}-{int(y)}"
    if zoom >= 15:
        tile += "-detail"
    tiles[tile].append([zoom, kind, name, round(x, 5), round(y, 5)])


with sqlite3.connect((data / "overview.sqlite").as_uri() + "?mode=ro", uri=True) as db:
    for name, x, y, level in db.execute("SELECT name,x,y,level FROM towns WHERE level<=2 ORDER BY level"):
        add(name, "district", 6 if level == 0 else 10, x, y)

with sqlite3.connect((data / "labels.sqlite").as_uri() + "?mode=ro", uri=True) as db:
    for name, kind, rank, x, y in db.execute("SELECT name,kind,rank,(w+e)/2,(s+n)/2 FROM labels"):
        add(name, kind, {0:12, 1:13, 2:15, 3:14, 4:16, 6:17}[rank], x, y)

road_zoom = {"motorway":12, "trunk":13, "primary":14, "secondary":15, "tertiary":16}
road_cells = set()
with sqlite3.connect((data / "korea.sqlite").as_uri() + "?mode=ro", uri=True) as db:
    for (body,) in db.execute("SELECT body FROM shapes WHERE instr(body,'\"highway\":') AND instr(body,'\"name\":')"):
        feature = json.loads(body)
        tags = feature["properties"]
        zoom = road_zoom.get(tags.get("highway"))
        if not zoom or feature["geometry"]["type"] != "LineString":
            continue
        points = feature["geometry"]["coordinates"]
        x, y = points[len(points)//2]
        name = tags["name"]
        # One anchor per road in each local area keeps segmented ways from repeating.
        cell = (name, int(x*125), int(y*125))
        if cell not in road_cells:
            add(name, "road", zoom, x, y)
            road_cells.add(cell)

out = data / "place-names"
out.mkdir(exist_ok=True)
for tile, rows in tiles.items():
    with (out / (tile + ".json")).open("w") as stream:
        stream.write("[\n")
        stream.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",",":")) for row in sorted(rows)))
        stream.write("\n]\n")
print(len(tiles), "files,", len(seen), "public labels")
