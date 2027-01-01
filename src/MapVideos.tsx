import { useMemo, type RefObject } from 'react';
import type { Camera, Position } from '../shared/model';
import { localProjection, locationHeightRatio } from '../shared/geo';
import {moveVideo,stopVideoLink} from './videoLink';
import Player from './Player';

export type PreviewProps = {
  previewHost:RefObject<HTMLDivElement|null>;
  previews:Camera[];
  heading:number;
};

export function useMapVideos(cameras:Camera[], center:Position|undefined, enabled:boolean, panel?:Camera) {
  return useMemo(()=>{
    if (!enabled) return [];
    const playable = cameras.filter(c=>c.url && c.kind!=='unknown' && c.id!==panel?.id &&
      !(location.protocol==='https:' && c.url.startsWith('http:')));
    // Follow mode already supplies cameras in driving order.
    if (center) {
      const local = localProjection(center);
      const distance = (camera:Camera)=>Math.hypot(...local.forward(camera.roadPosition ?? camera.position));
      playable.sort((a,b)=>distance(a)-distance(b));
    }
    return playable.slice(0, panel ? 2 : 3);
  },[enabled,cameras,center,panel]);
}

export function MapVideos({previewHost,previews,onSelect}:Omit<PreviewProps,'heading'> & {
  onSelect(camera:Camera):void;
}) {
  return <div className="map-videos" ref={previewHost}>
    {previews.map(camera=><button key={camera.id+camera.url} type="button"
      className="map-video" aria-label={camera.name+' 영상 확대'} onClick={()=>onSelect(camera)}
      data-x={(camera.roadPosition ?? camera.position)[0]} data-y={(camera.roadPosition ?? camera.position)[1]}>
      <svg className="video-link" aria-hidden="true"><path/><path/></svg>
      <Player camera={camera} embed preview/>
    </button>)}
  </div>;
}

// Captions arrive asynchronously after the map has stopped moving. Reposition
// the same players when a sector appears, disappears or reverses.
export function watchSectors(host:HTMLDivElement|null,place:()=>void) {
  const observer=new MutationObserver(records=>{
    if (records.some(record=>record.type==='attributes' ||
      [...record.addedNodes,...record.removedNodes].some(n=>n instanceof Element && n.matches('.camera-sector')))) place();
  });
  if (host) observer.observe(host,{childList:true,subtree:true,attributeFilter:['data-bearing']});
  const resize = new ResizeObserver(place);
  host?.parentElement?.querySelectorAll('.map-bottom-controls > *').forEach(control=>resize.observe(control));
  return ()=>{
    observer.disconnect();
    resize.disconnect();
  };
}

// Keep the video DOM node alive while the map moves. Test nearby placements before overlapping a feed.
export function positionVideos(host:HTMLDivElement|null,project:(point:Position)=>Position,heading:number) {
  if (!host?.childElementCount) return;
  const w=host.clientWidth,h=host.clientHeight;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tracking = host.parentElement?.querySelector('.current-location');
  const toolbar=host.parentElement?.querySelector<HTMLElement>('.map-controls');
  const toolbarLeft=toolbar ? toolbar.offsetLeft-5 : w;
  const toolbarEnd=toolbar ? toolbar.offsetTop+toolbar.offsetHeight+5 : 0;
  const origin=host.getBoundingClientRect();
  const bottomControls=Array.from(host.parentElement?.querySelectorAll('.map-bottom-controls > *') ?? [])
    .map(control=>control.getBoundingClientRect()).filter(rect=>rect.width && rect.height)
    .map(rect=>({left:rect.left-origin.left-5,right:rect.right-origin.left+5,
      top:rect.top-origin.top-5,bottom:rect.bottom-origin.top+5}));
  const notices=host.parentElement?.querySelectorAll<HTMLElement>('.geometry-note');
  let topInset=5;
  notices?.forEach(el=>{ topInset=Math.max(topInset,el.offsetTop+el.offsetHeight+5); });
  const width=Math.max(60,Math.min(w<600 ? 132 : 190,Math.floor(w*.36),Math.floor((h-56)*.55)));
  const height=Math.round(width*9/16);
  const pins=Array.from(host.children,child=>{
    const node=child as HTMLElement;
    return project([Number(node.dataset.x),Number(node.dataset.y)]);
  });
  const sectorPoints:Position[]=[];
  Array.from(host.children).forEach((child,index)=>{
    const bearing=child.querySelector<SVGElement>('.camera-sector')?.dataset.bearing;
    if (bearing===undefined) return;
    const [x,y]=pins[index];
    for (const offset of [-28,0,28]) {
      const angle=(Number(bearing)+offset-heading)*Math.PI/180;
      for (const radius of [26,50,62]) {
        sectorPoints.push([x+radius*Math.sin(angle),y-radius*Math.cos(angle)]);
      }
    }
  });
  const occupied:Position[]=[];
  let i=0;
  for (const child of Array.from(host.children)) {
    const node=child as HTMLElement;
    const [x,y]=pins[i++];
    if (!(x>=0 && y>=0 && x<=w && y<=h)) { stopVideoLink(node); node.style.visibility='hidden'; continue; }
    let best=Infinity,left=0,top=0;
    // Prefer a short horizontal leader to the right. Keep alternatives for
    // the map edge, other pins, player collisions and the zoom controls.
    const xs=[x+28,x+70,x-width-28,x-width-70,x-width/2,5,w-width-5,toolbarLeft-width];
    const ys=[y-height/2,y-height-18,y+18,y-height-48,y+48,y-height-70,y+70,topInset,h-height-35,toolbarEnd];
    for (const control of bottomControls) {
      xs.push(control.left-width,control.right);
      ys.push(control.top-height-19);
    }
    for(const [a,b] of occupied) {
      xs.push(a-width-7,a+width+7);
      ys.push(b-height-22,b+height+22);
    }
    for (const rawX of xs) for (const rawY of ys) {
      const l=Math.round(Math.max(5,Math.min(w-width-5,rawX)));
      const t=Math.round(Math.max(5,Math.min(h-height-35,rawY)));
      const overlap=occupied.reduce((sum,[a,b])=>sum+Math.max(0,width+5-Math.abs(l-a))*Math.max(0,height+21-Math.abs(t-b)),0);
      const covers=([px,py]:Position)=>px>=l-9 && px<=l+width+9 && py>=t-9 && py<=t+height+19;
      const blocked=pins.some(covers) || (tracking && covers([w/2,h*locationHeightRatio])) ? 5000:0;
      const obscured=sectorPoints.reduce((cost,p)=>cost+(covers(p)?220:0),0);
      const controls=Math.max(0,l+width-toolbarLeft)*Math.max(0,Math.min(t+height,toolbarEnd)-t);
      const bottom=bottomControls.reduce((area,control)=>area+
        Math.max(0,Math.min(l+width,control.right)-Math.max(l,control.left))*
        Math.max(0,Math.min(t+height+19,control.bottom)-Math.max(t,control.top)),0);
      const gap=Math.hypot(Math.max(l-x,0,x-l-width),Math.max(t-y,0,y-t-height));
      const sideCost=l>=x+12 ? 0 : l+width<=x-12 ? 240 : 400;
      const score=gap*12+overlap*100+blocked+controls+bottom+Math.max(0,topInset-t)*width
        +sideCost+obscured+Math.abs(t+height/2-y)*2+Math.abs(l+width/2-x);
      if(score<best){best=score;left=l;top=t;}
    }
    occupied.push([left,top]);
    node.style.width=width+'px';
    node.style.height=height+'px';
    moveVideo(node,x,y,left,top,width,height,w,h,reduced);
    node.style.visibility='visible';
  }
}
