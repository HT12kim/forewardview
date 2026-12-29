# /// script
# requires-python = ">=3.11"
# dependencies = ["pyshp==2.3.1", "pyproj>=3.6,<4", "orjson==3.13.0"]
# ///
"""Read the ITS standard link archive locally. Keep only public major road geometry."""
import sqlite3
import sys
import tempfile
import zipfile
import shutil
from pathlib import Path

import orjson
import shapefile
from pyproj import Transformer

dest = Path(__file__).resolve().parents[1] / 'data' / 'traffic.sqlite'
temp = dest.with_suffix('.sqlite.build')
temp.unlink(missing_ok=True)
db = sqlite3.connect(temp)
db.executescript("""
 PRAGMA journal_mode=OFF;
 PRAGMA synchronous=OFF;
 PRAGMA cache_size=-131072;
 CREATE VIRTUAL TABLE roads USING rtree(id,w,e,s,n,+rank,+points);
""")
with tempfile.TemporaryDirectory() as folder, zipfile.ZipFile(sys.argv[1]) as archive:
    base = Path(folder)/'MOCT_LINK'
    for ext in ['.shp','.shx','.dbf','.prj']:
        name = next(s for s in archive.namelist() if Path(s).name.upper()=='MOCT_LINK'+ext.upper())
        with archive.open(name) as source, base.with_suffix(ext).open('wb') as target:
            shutil.copyfileobj(source,target)
    transform = Transformer.from_crs(base.with_suffix('.prj').read_text().strip(),4326,always_xy=True)
    with shapefile.Reader(str(base),encoding='cp949',encodingErrors='replace') as reader:
        for rec in reader.iterRecords(fields=['LINK_ID','ROAD_RANK']):
            rank = int(rec.ROAD_RANK)
            if not 101<=rank<=106:
                continue
            shape = reader.shape(rec.oid)
            if not shape or len(shape.parts)!=1 or len(shape.points)<2:
                continue
            xs,ys = transform.transform(*zip(*shape.points))
            if not (123<=min(xs)<=max(xs)<=133 and 32<=min(ys)<=max(ys)<=40):
                continue
            points = [(round(x,6),round(y,6)) for x,y in zip(xs,ys)]
            db.execute('INSERT INTO roads VALUES(?,?,?,?,?,?,?)',
                       (int(rec.LINK_ID),min(xs),max(xs),min(ys),max(ys),rank,orjson.dumps(points).decode()))
counts = db.execute('SELECT rank,count(*) FROM roads GROUP BY rank').fetchall()
if not counts:
    raise ValueError('No Korean major road links found')
print(counts)
db.commit()
db.close()
temp.replace(dest)
