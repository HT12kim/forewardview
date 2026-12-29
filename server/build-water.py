# /// script
# requires-python = ">=3.11"
# dependencies = ["shapely==2.2.0"]
# ///
"""Build clipped sea and overview lake polygons from the Korean OSM indexes."""
import json
import sqlite3
from pathlib import Path

from shapely import MultiLineString, Polygon, clip_by_rect, line_merge, make_valid, union_all
from shapely.affinity import scale
from shapely.geometry import mapping, shape

data = Path(__file__).resolve().parents[1] / 'data'
atlas = sqlite3.connect(data / 'overview.sqlite')
source = sqlite3.connect(data / 'korea.sqlite')
destination = data / 'water.sqlite'
temporary = destination.with_suffix('.sqlite.build')
temporary.unlink(missing_ok=True)
db = sqlite3.connect(temporary)
db.execute('CREATE VIRTUAL TABLE water USING rtree(id,w,e,s,n,lo,hi,+body)')


def polygons(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == 'Polygon':
        yield geometry
    elif hasattr(geometry, 'geoms'):
        for part in geometry.geoms:
            yield from polygons(part)


def sea_surface():
    # The overview's finest grid is 1/10000 degree. OSM coasts have water on the right.
    segments = [json.loads(row[0]) for row in atlas.execute(
        'SELECT body FROM lines WHERE kind=0 AND minLevel=3')]
    coast = line_merge(MultiLineString(segments), directed=True)
    islands = []
    mainland = []
    for line in coast.geoms:
        if line.is_closed:
            islands.append(make_valid(Polygon(line)))
        else:
            mainland.append(line)
    # The South Korea extract ends at the northern border. Leave uncharted
    # territory north of the west and east coast endpoints unfilled.
    mainland.sort(key=lambda line: line.coords[0][0])
    shore = []
    for line in mainland:
        if shore and (abs(shore[-1][0]-line.coords[0][0]) > 500 or
                      abs(shore[-1][1]-line.coords[0][1]) > 500):
            raise ValueError('Unexpected gap in Korean coastline')
        shore.extend(line.coords)
    if not (shore[0][1] > 375000 and shore[-1][1] > 385000):
        raise ValueError('Unexpected northern coast endpoints')
    ocean = make_valid(Polygon(shore + [(1330000, shore[-1][1]), (1330000, 320000),
                                       (1230000, 320000), (1230000, shore[0][1])]))
    return scale(ocean.difference(union_all(islands)), xfact=0.0001, yfact=0.0001, origin=(0, 0))


def store(geometry, level, tolerance, step):
    for part in polygons(geometry):
        if part.area < tolerance**2:
            continue
        simple = part.simplify(tolerance, preserve_topology=False)
        for poly in polygons(make_valid(simple)):
            w, s, e, n = poly.bounds
            for x in range(int(w/step), int(e/step)+1):
                for y in range(int(s/step), int(n/step)+1):
                    bounds = (x*step, y*step, (x+1)*step, (y+1)*step)
                    clipped = clip_by_rect(poly, *bounds)
                    for piece in polygons(clipped):
                        left, bottom, right, top = piece.bounds
                        body = json.dumps(mapping(piece)['coordinates'], separators=(',', ':'))
                        db.execute('INSERT INTO water VALUES(NULL,?,?,?,?,?,?,?)',
                                   (left, right, bottom, top, level, level, body))


sea = sea_surface()
levels = [(0.003, 1), (0.0007, 0.25), (0.0002, 0.125), (0.00006, 0.0625), (0, 0.0625)]
for level, (tolerance, step) in enumerate(levels):
    store(sea, level, tolerance, step)
    print('sea', level, flush=True)

# The detailed map already includes inland water from korea.sqlite.
for body, in source.execute('''SELECT body FROM extent JOIN shapes USING(id)
    WHERE priority=4 AND (east-west)*(north-south)>0.0000001'''):
    item = json.loads(body)
    if item['properties'].get('natural') != 'water':
        continue
    lake = make_valid(shape(item['geometry']))
    for level, (tolerance, step) in enumerate(levels[:-1]):
        if lake.area > 4*tolerance**2:
            store(lake, level, tolerance, step)
db.commit()
db.close()
temporary.replace(destination)
