# /// script
# requires-python = ">=3.11"
# dependencies = ["osmium==4.4.0"]
# ///
"""Public POIs, neighbourhoods and landmarks from the same OSM extract as the map."""
import sqlite3
import sys
from pathlib import Path
import osmium

dest = Path(__file__).resolve().parents[1] / 'data' / 'labels.sqlite'
temp = dest.with_suffix('.sqlite.build')
temp.unlink(missing_ok=True)
db = sqlite3.connect(temp)
db.execute('CREATE VIRTUAL TABLE labels USING rtree(id,w,e,s,n,+name,+kind,+rank)')
stream = (osmium.FileProcessor(sys.argv[1]).with_locations('sparse_mem_array')
          .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
          .with_filter(osmium.filter.KeyFilter('name', 'name:ko')))

def classify(t):
    if t.get('place') in ('city','town','suburb','quarter','neighbourhood','village'):
        return 'district', 0
    if t.get('railway') in ('station','halt') or t.get('amenity') in ('bus_station','ferry_terminal'):
        return 'station', 1
    if t.get('amenity') in ('townhall','university','hospital') or t.get('tourism') in ('museum','attraction') or t.get('historic') in ('castle','palace','monument'):
        return 'landmark', 2
    if t.get('leisure') in ('park','stadium') or t.get('natural') == 'peak':
        return 'park', 3
    if t.get('amenity') in ('library','school','theatre','arts_centre','cinema','marketplace') or t.get('shop') in ('mall','department_store'):
        return 'landmark', 4
    if t.get('shop') in ('supermarket','convenience') or t.get('amenity') in ('pharmacy','bank','cafe','post_office') or t.get('tourism') == 'hotel':
        return 'shop', 6

for obj in stream:
    t = obj.tags
    name = t.get('name:ko') or t.get('name')
    if not name or len(name)>40 or t.get('military') or t.get('access') in ('private','no') or t.get('landuse')=='military':
        continue
    category = classify(t)
    if not category:
        continue
    try:
        if obj.is_node():
            x,y = obj.location.lon,obj.location.lat
        else:
            if not obj.is_closed() or not obj.nodes:
                continue
            xs,ys = zip(*[(node.lon,node.lat) for node in obj.nodes])
            x,y = (min(xs)+max(xs))/2,(min(ys)+max(ys))/2
        db.execute('INSERT INTO labels VALUES(NULL,?,?,?,?,?,?,?)',(x,x,y,y,name,*category))
    except osmium.InvalidLocationError:
        continue
db.commit()
print(db.execute('SELECT kind,count(*) FROM labels GROUP BY kind').fetchall())
db.close()
temp.replace(dest)
