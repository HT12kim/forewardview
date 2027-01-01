"""Export OSM directed road blocks with their cumulative metre offsets."""
import json
import sqlite3
from collections import defaultdict
from math import floor
from pathlib import Path

data = Path(__file__).resolve().parents[1] / "data"
tiles = defaultdict(list)
with sqlite3.connect((data / "highways.sqlite").as_uri() + "?mode=ro", uri=True) as db:
    for chain, name, west, east, south, north, points in db.execute(
        "SELECT chain,name,west,east,south,north,points FROM blocks "
        "JOIN chains ON chains.id=blocks.chain ORDER BY blocks.id"
    ):
        line = [[round(x, 6), round(y, 6), round(km*1000)] for x,y,km in json.loads(points)]
        # Include the full 10 km horizon near a cell boundary.
        for x in range(floor((west-.13)*2), floor((east+.13)*2)+1):
            for y in range(floor((south-.10)*2), floor((north+.10)*2)+1):
                tiles[x,y].append([chain, name, line])

out = data / "forward-roads"
out.mkdir(exist_ok=True)
for (x,y), rows in tiles.items():
    with (out / f"{x}-{y}.json").open("w") as stream:
        stream.write("[\n")
        stream.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",",":")) for row in rows))
        stream.write("\n]\n")
