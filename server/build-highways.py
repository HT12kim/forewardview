# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.4.0", "orjson==3.13.0"]
# ///
"""Build directed, same-road motorway chains and destination offsets from local OSM."""
from collections import defaultdict
from math import hypot, cos, radians
from pathlib import Path
import heapq
import re
import sqlite3
import sys
import osmium
import orjson

data = Path(__file__).resolve().parents[1] / "data"
groups = defaultdict(list)
places = defaultdict(list)


def add_place(name, x, y, radius, priority):
    if re.fullmatch("[가-힣]{2,4}", name):
        places[int(x * 4), int(y * 4)].append((name, x, y, radius, priority))


with sqlite3.connect(f"file:{data}/overview.sqlite?mode=ro", uri=True) as db:
    for name, x, y, level in db.execute("SELECT name,x,y,level FROM towns"):
        if level == 0:
            add_place(re.sub("(특별자치시|광역시|특별시|시)$", "", name), x, y, 16, 1)
        elif name.endswith("읍"):
            add_place(name[:-1], x, y, 6, 2)

# ITS labels national highways by number. Use the Korean national route
# relation, since the same number can also refer to a municipal road.
national = defaultdict(set)
relations = osmium.FileProcessor(sys.argv[1], osmium.osm.RELATION)
for relation in relations.with_filter(osmium.filter.TagFilter(("network", "KR:national"))):
    ref = relation.tags.get("ref", "")
    if ref.isdecimal():
        for member in relation.members:
            if member.type == "w":
                national[member.ref].add("국도" + ref + "호")

source = osmium.FileProcessor(sys.argv[1]).with_locations("sparse_mem_array")
for item in source.with_filter(osmium.filter.TagFilter(("highway", "motorway"), ("highway", "motorway_junction"), ("highway", "trunk"), ("highway", "primary"))):
    tags = item.tags
    name = tags.get("name:ko") or tags.get("name", "")
    if (not name and not (item.is_way() and item.id in national)) or tags.get("access") in ("no", "private") or tags.get("military"):
        continue
    if item.is_node():
        label = re.sub(r"(나들목|분기점|분기점교차로|IC|JC|JCT|교차로|인터체인지)$", "", name.replace(" ", ""))
        add_place(label, item.lon, item.lat, 2, 0)
    elif item.is_way() and (tags.get("highway") == "motorway" or item.id in national):
        motorway = tags.get("highway") == "motorway"
        # A translated tag can describe a tunnel or bridge instead of the highway.
        name = next((part for part in tags.get("name", "").split(";") if "고속도로" in part), name)
        direction = tags.get("oneway", "yes" if motorway else "no")
        if direction not in ("yes", "true", "1", "-1"):
            continue
        try:
            points = [(node.ref, node.lon, node.lat) for node in item.nodes]
        except osmium.InvalidLocationError:
            continue
        if direction == "-1":
            points.reverse()
        if len(points) > 1:
            for route in ([name] if motorway else national[item.id]):
                groups[route].append(points)


def chains(ways):
    # Stop at branches. Road crossings without a shared node are never connections.
    starts, ends = defaultdict(list), defaultdict(list)
    for i, way in enumerate(ways):
        starts[way[0][0]].append(i)
        ends[way[-1][0]].append(i)
    links = {ids[0]: starts[node][0] for node, ids in ends.items()
             if len(ids) == 1 and len(starts[node]) == 1}
    unseen = set(range(len(ways)))
    for i in [*sorted(unseen - set(links.values())), *range(len(ways))]:
        if i not in unseen:
            continue
        points = [ways[i][0]]
        while i in unseen:
            unseen.remove(i)
            points.extend(ways[i][1:])
            i = links.get(i)
        yield points


def measure(nodes, numbered):
    points, nearest = [], {}
    length = 0
    for _, x, y in nodes:
        if points:
            px, py, _ = points[-1]
            length += hypot((x - px) * 111.32 * cos(radians(y)), (y - py) * 111.32)
        points.append((x, y, round(length, 3)))
        gx, gy = int(x * 4), int(y * 4)
        for i in range(gx - 1, gx + 2):
            for j in range(gy - 1, gy + 2):
                for name, lon, lat, radius, rank in places.get((i, j), ()):
                    # A nearby motorway interchange can share the name of a
                    # distant city and lie on the opposite side of a national road.
                    if numbered and rank == 0:
                        continue
                    distance = hypot((x - lon) * 111.32 * cos(radians(y)), (y - lat) * 111.32)
                    if distance <= radius and (rank, distance) < nearest.get(name, (99,)):
                        nearest[name] = (rank, distance, round(length, 3))
    return points, nearest


def distances(graph, seeds):
    # Each edge is a full chain, so a branch which rejoins the road is traversable.
    queue = list(seeds)
    heapq.heapify(queue)
    known = {}
    while queue:
        km, node = heapq.heappop(queue)
        if node in known:
            continue
        known[node] = round(km, 3)
        for other, length in graph[node]:
            if other not in known:
                heapq.heappush(queue, (km + length, other))
    return known


def routes(ways, numbered):
    forward, backward, targets = defaultdict(list), defaultdict(list), defaultdict(list)
    edges = []
    for nodes in chains(ways):
        points, nearest = measure(nodes, numbered)
        start, end, length = nodes[0][0], nodes[-1][0], points[-1][2]
        forward[start].append((end, length))
        backward[end].append((start, length))
        for name, (rank, gap, km) in nearest.items():
            targets[name].append((rank, gap, len(edges), km))
        edges.append((start, end, length, points, {}))

    for name, candidates in targets.items():
        # Attach to both carriageways at the closest interchange or town.
        rank, gap, _, _ = min(candidates)
        ahead, behind = [], []
        for priority, distance, i, km in candidates:
            if priority != rank or distance > gap + (1.2 if rank == 1 else .45):
                continue
            start, end, length, _, offsets = edges[i]
            offsets[name] = [km]
            ahead.append((km, start))
            behind.append((length - km, end))
        to_place = distances(backward, ahead)
        from_place = distances(forward, behind)
        for start, end, length, _, offsets in edges:
            # Virtual offsets outside the chain include the distance via its endpoints.
            if start in from_place:
                offsets.setdefault(name, []).append(-from_place[start])
            if end in to_place:
                offsets.setdefault(name, []).append(round(length + to_place[end], 3))
    for _, _, length, points, offsets in edges:
        # Keep even fragmented sections for matching the local road tangent.
        yield points, offsets


target = data / "highways.sqlite"
temp = target.with_suffix(".sqlite.tmp")
db = sqlite3.connect(temp)
db.executescript("""
DROP TABLE IF EXISTS chains;
DROP TABLE IF EXISTS blocks;
CREATE TABLE chains(id INTEGER PRIMARY KEY, name TEXT, places TEXT);
CREATE VIRTUAL TABLE blocks USING rtree(id, west,east,south,north,+chain,+points);
""")
for name, ways in groups.items():
    for points, offsets in routes(ways, name.startswith("국도")):
        cursor = db.execute("INSERT INTO chains VALUES(NULL,?,?)",
                            (name, orjson.dumps(offsets).decode()))
        for i in range(0, len(points)-1, 48):
            block = points[i:i+49]
            xs, ys, _ = zip(*block)
            db.execute("INSERT INTO blocks VALUES(NULL,?,?,?,?,?,?)",
                       (min(xs), max(xs), min(ys), max(ys), cursor.lastrowid, orjson.dumps(block).decode()))
db.commit()
print(db.execute("SELECT count(distinct name),count(*) FROM chains").fetchone())
db.close()
temp.replace(target)
