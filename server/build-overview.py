# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.4.0", "orjson==3.13.0"]
# ///
"""Build scale-specific OSM linework in a separate index for wide views."""
from pathlib import Path
import sqlite3
import sys

import orjson
import osmium

destination = Path(__file__).resolve().parents[1] / 'data' / 'overview.sqlite'
temporary = destination.with_suffix('.sqlite.build')
temporary.unlink(missing_ok=True)
db = sqlite3.connect(temporary)
db.executescript("""
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    PRAGMA cache_size=-131072;
    CREATE TABLE towns (name TEXT, x REAL, y REAL, level INTEGER);
    CREATE TABLE metadata (stamp TEXT);
    CREATE VIRTUAL TABLE lines USING rtree(id, w, e, s, n, minLevel, maxLevel, +kind, +body);
""")
with osmium.io.Reader(sys.argv[1]) as reader:
    db.execute("INSERT INTO metadata VALUES (?)", (reader.header().get("osmosis_replication_timestamp"),))

roads = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3,
         'motorway_link': 3, 'trunk_link': 3, 'primary_link': 3}
places = {'city': 0, 'town': 2, 'village': 3}
stream = (osmium.FileProcessor(sys.argv[1]).with_locations("sparse_mem_array")
          .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
          .with_filter(osmium.filter.KeyFilter('highway', 'natural', 'waterway', 'place')))
for obj in stream:
    tags = obj.tags
    if tags.get('military') or tags.get('landuse') == 'military':
        continue
    if obj.is_node():
        place = tags.get('place')
        name = tags.get('name:ko') or tags.get('name')
        if place in places and name and obj.location.valid():
            db.execute('INSERT INTO towns VALUES (?,?,?,?)', (name, obj.location.lon, obj.location.lat, places[place]))
        continue
    if tags.get('tunnel', 'no') != 'no' or tags.get('location') == 'underground':
        continue
    road = tags.get('highway')
    if tags.get('natural') == 'coastline':
        kind, start = 0, 0
    elif tags.get('waterway') == 'river':
        kind, start = 1, 1
    elif road in roads:
        kind, start = 2 if roads[road] == 0 else 3, roads[road]
    else:
        continue
    try:
        points = [(node.lon, node.lat) for node in obj.nodes]
    except osmium.InvalidLocationError:
        continue
    if len(points) < 2:
        continue
    # Snap shared endpoints to the same grid, skipping subpixel edges.
    for level, scale in enumerate((120, 550, 2200, 10000)):
        if level < start:
            continue
        line = []
        for x, y in points:
            p = (round(x * scale), round(y * scale))
            if not line or p != line[-1]:
                line.append(p)
        if len(line) < 2:
            continue
        xs, ys = zip(*line)
        db.execute('INSERT INTO lines VALUES (NULL,?,?,?,?,?,?,?,?)',
                   (min(xs)/scale, max(xs)/scale, min(ys)/scale, max(ys)/scale,
                    level, level, kind, orjson.dumps(line)))
db.commit()
print(db.execute('SELECT minLevel,count(*) FROM lines GROUP BY minLevel').fetchall())
db.close()
temporary.replace(destination)
