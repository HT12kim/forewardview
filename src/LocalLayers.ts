import L from 'leaflet';
import {metersPerPixel} from '../shared/geo';
import type {CameraView,Feature,Layers,Overview,PlaceLabel,Position} from '../shared/model';
import {detailLabels} from './placeLabels';

export type LocalLayers = {
  view: CameraView; dark:boolean; layers:Layers; features:Feature[];
  labels?:PlaceLabel[]; overview?:Overview;
  onView(view:CameraView):void; onFeature(feature:Feature):void;
};
export const latLng = ([lng,lat]:Position)=>L.latLng(lat,lng);

const priority=(name:string)=>/특별시|광역시|제주시/.test(name)?1:0;

export function drawBase(map:L.Map, props:LocalLayers) {
  const {layers,features,overview,dark,view} = props;
  const group = L.layerGroup().addTo(map);
  const scale = metersPerPixel(view);
  const colors = dark ? {road:'#46576c',building:'#304155',water:'#214d79',park:'#254b44'}
    : {road:'#ffffff',building:'#d8dde4',water:'#96ccf6',park:'#c9e4ce'};
  const order = {park:0,water:1,building:2,road:3};
  for (const f of [...features].sort((a,b)=>order[a.kind]-order[b.kind])) {
    if (f.kind==='road' && !layers.roads || f.kind==='water' && !layers.water || f.kind==='building' && !layers.buildings) continue;
    const g=f.geometry;
    if (g.type==='LineString') {
      L.polyline(g.coordinates.map(latLng),{color:colors[f.kind],interactive:false,opacity:1,
        weight:Math.max(1,(f.width ?? 5)/scale)}).addTo(group);
    } else {
      const building=f.kind==='building';
      const shape=L.polygon((g.type==='Polygon' ? [g.coordinates] : g.coordinates).map(poly=>poly.map(ring=>ring.map(latLng))),{
        fillColor:colors[f.kind],fillOpacity:1,color:dark?'#526074':'#c2c9d2',weight:building ? .6 : 0,
        interactive:building,bubblingMouseEvents:false,
      }).addTo(group);
      if (building) shape.on('click',()=>props.onFeature(f));
    }
  }
  overview?.lines.forEach((lines,i)=>{
    if (!lines.length || !(i<2 ? layers.water : layers.roads)) return;
    const coords=lines.map(line=>line.map(([x,y])=>L.latLng(y/overview.scale,x/overview.scale)));
    L.polyline(coords,{weight:i===2?2.4:1.2,color:i<2?'#79bce8':dark?'#627389':i===2?'#afbccc':'#d1d9e3',interactive:false}).addTo(group);
  });
  if (layers.labels) {
    const occupied:L.Point[]=[];
    const names=overview?.towns.slice().sort((a,b)=>priority(b.name)-priority(a.name)) ?? detailLabels(props.labels ?? [],features,view.zoom);
    for (const item of names) {
      const point=map.latLngToContainerPoint(latLng(item.position));
      const {x,y}=map.getSize();
      if (point.x<0 || point.x>x || point.y<0 || point.y>y ||
          occupied.some(p=>Math.abs(p.x-point.x)<85 && Math.abs(p.y-point.y)<33)) continue;
      occupied.push(point);
      const title=document.createElement('span');
      title.textContent=item.name;
      const icon=L.divIcon({className:'map-label '+('kind' in item?'poi '+item.kind:'town'),html:title,iconSize:[60,24]});
      const label=L.marker(latLng(item.position),{icon,interactive:!!overview,keyboard:!!overview,
        title:item.name,zIndexOffset:-1000}).addTo(group);
      if (overview) label.on('click',()=>props.onView({center:item.position,zoom:16.25}));
    }
  }
  return ()=>{ group.remove(); };
}
