import { useEffect, useRef } from 'react';
import { positionVideos,watchSectors,type PreviewProps } from './MapVideos';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { trafficColors, type Bounds, type CameraView, type Position, type Traffic } from '../shared/model';
import type { CameraGroup } from './cameras';
import type { MapAction } from '../shared/model';
import { rotateMapOffset } from '../shared/geo';

import {drawBase,latLng,type LocalLayers} from './LocalLayers';

type Props = PreviewProps & LocalLayers & {
  view: CameraView; groups: CameraGroup[]; pin?: Position; action?: MapAction; traffic?: Traffic;
  currentLocation?: Position;
  onDragStart(): void;
  onView(view: CameraView): void; onBounds(bounds: Bounds): void;
  onCamera(group: CameraGroup): void; onPoint(point: Position): void;
};

export default function LocalMap(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<L.Map | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const {view,action,groups,pin,traffic} = props;
  const maxZoom=19.5;
  const zoom=(v:CameraView)=>Math.min(maxZoom,v.zoom);
  useEffect(() => {
    const map = L.map(host.current!, {
      zoomControl:false, zoomAnimation:false, attributionControl:false, zoomSnap:0, minZoom:6.5,maxZoom,inertia:false,
      maxBounds:[[32,123],[40,133]],preferCanvas:true
    });
    ref.current = map;
    function sync() {
      const b = map.getBounds(), c = map.getCenter();
      latest.current.onBounds([b.getWest(),b.getSouth(),b.getEast(),b.getNorth()]);
      latest.current.onView({center:[c.lng,c.lat],zoom:map.getZoom()});
    }
    map.on('moveend',sync);
    map.on('dragstart',()=>latest.current.onDragStart());
    map.on('click',e => latest.current.onPoint([e.latlng.lng,e.latlng.lat]));
    map.setView(latLng(latest.current.view.center),zoom(latest.current.view));
    const observer = new ResizeObserver(()=>map.invalidateSize({animate:false}));
    observer.observe(host.current!);
    return () => { observer.disconnect(); map.off(); map.remove(); ref.current=null; };
  },[]);
  useEffect(()=>{
    const map=ref.current!;
    if (view.zoom > maxZoom) latest.current.onView({...view,zoom:maxZoom});
    if (!map.getCenter().equals(latLng(view.center),1e-7) || Math.abs(map.getZoom()-zoom(view))>0.001) {
      // Avoid Leaflet rounding short GPS pans to whole pixels at overview zooms.
      const options = {animate:false, reset:true};
      map.setView(latLng(view.center),zoom(view),options);
    }
  },[view]);
  useEffect(()=>{
    const map=ref.current!;
    if (!props.previews.length) return;
    const host = props.previewHost.current;
    const place=()=>positionVideos(host,position=>{
      const pixel=map.latLngToContainerPoint(latLng(position));
      const size=map.getSize();
      const [x,y]=rotateMapOffset([pixel.x-size.x/2,pixel.y-size.y/2],-props.heading);
      return [x+(host?.clientWidth ?? size.x)/2,y+(host?.clientHeight ?? size.y)/2];
    },props.heading);
    map.on('move zoom resize',place);
    const unwatch=watchSectors(props.previewHost.current,place);
    place();
    return ()=>{unwatch();map.off('move zoom resize',place);};
  },[props.previews,props.previewHost,props.heading]);
  useEffect(()=>{
    if (action?.type==='country') ref.current?.fitBounds([[33,124.6],[38.9,130.7]]);
    if (action?.type==='in') ref.current?.zoomIn();
    if (action?.type==='out') ref.current?.zoomOut();
  },[action]);
  useEffect(()=>{
    const layer = L.layerGroup().addTo(ref.current!);
    for (const group of groups) {
      const count=group.cameras.length;
      const title=count===1 ? group.cameras[0].name : `CCTV ${count}대 확대`;
      const icon=L.divIcon({className:'camera-marker', iconSize:[36,34],iconAnchor:[18,34],
        html:'<span class="camera-caption">'+(count===1?'CCTV':String(count))+'<span class="marker-direction">방향 미확인</span></span>'});
      const marker=L.marker(latLng(group.position),{icon,title,zIndexOffset:1300}).on('click',()=>latest.current.onCamera(group)).addTo(layer);
      marker.getElement()?.setAttribute('aria-label',title);
    }
    if (pin) L.marker(latLng(pin),{interactive:false,icon:L.divIcon({className:'map-pin',iconSize:[15,15]})}).addTo(layer);
    return ()=>{ layer.remove(); };
  },[groups,pin]);
  useEffect(()=>{
    if (!props.currentLocation || !ref.current) return;
    const marker = L.marker(latLng(props.currentLocation), {
      interactive:false, keyboard:false, title:'내 현재 위치', zIndexOffset:1500,
      icon:L.divIcon({className:'current-location',iconSize:[28,42],iconAnchor:[14,21]}),
    }).addTo(ref.current);
    return ()=>{ marker.remove(); };
  },[props.currentLocation]);
  useEffect(()=>{
    return drawBase(ref.current!,props);
  },[props.features,props.overview,props.labels,props.layers,view,props.dark]);
  useEffect(()=>{
    const layer=L.layerGroup().addTo(ref.current!);
    traffic?.lines.forEach((lines,i)=>{
      if (lines.length) L.polyline(lines.map(line=>line.map(latLng)),{color:trafficColors[i],weight:4,interactive:false}).addTo(layer);
    });
    return ()=>{ layer.remove(); };
  },[traffic,props.features,props.layers,props.dark,view]);
  return <>
    <div className="map-canvas local-map" data-ready="true" ref={host} aria-label="OSM 2D 지도"/>
  </>;
}
