// Coordinates are relative to the moving video. Keep both strokes on the
// same cubic, even when the map moves during a change of card placement.
export function linkCurve(x:number,y:number,w:number,h:number) {
  const cx=w/2,cy=h/2;
  // A rounded rectangle just inside the frame gives a continuous endpoint
  // around corners. The video masks the final few pixels of the path.
  const u=(x-cx)/cx,v=(y-cy)/cy;
  const scale=Math.max(1,(u**6+v**6)**(1/6));
  const endX=cx+(cx-1)*u/scale,endY=cy+(cy-1)*v/scale;
  const dx=endX-x,dy=endY-y;
  const distance=Math.max(1,Math.hypot(dx,dy));
  const bend=Math.min(32,distance*.48)/distance;
  const ax=x+dx*.32+dy*bend,ay=y+dy*.32-dx*bend;
  const weight=(u/scale)**6;
  const bx=endX-dx*.42*weight,by=endY-dy*.42*(1-weight);
  return `M${x} ${y} C${ax} ${ay} ${bx} ${by} ${endX} ${endY}`;
}

type Motion={x:number;y:number;left:number;top:number;frame:number;time:number;paths:NodeListOf<SVGPathElement>};
const motions=new WeakMap<HTMLElement,Motion>();

export function stopVideoLink(node:HTMLElement) {
  const motion=motions.get(node);
  if (motion) cancelAnimationFrame(motion.frame);
  motions.delete(node);
}

export function moveVideo(node:HTMLElement,x:number,y:number,left:number,top:number,
  width:number,height:number,w:number,h:number,reduced:boolean) {
  const now=performance.now();
  const state=motions.get(node) ?? {x,y,left,top,time:now,frame:0,paths:node.querySelectorAll<SVGPathElement>('.video-link path')};
  motions.set(node,state);
  cancelAnimationFrame(state.frame);
  // Follow the map immediately, leaving only a few pixels of elastic travel.
  const deltaX=x-state.x,deltaY=y-state.y;
  state.left+=deltaX-Math.max(-5,Math.min(5,deltaX*.22));
  state.top+=deltaY-Math.max(-5,Math.min(5,deltaY*.22));
  state.x=x;
  state.y=y;
  function paint(time:number) {
    if (!node.isConnected) return;
    const dt=Math.min(32,Math.max(0,time-state.time));
    state.time=time;
    const remaining=Math.hypot(left-state.left,top-state.top);
    const step=reduced || remaining<.5 ? 1 : 1-Math.exp(-dt/48);
    state.left=Math.max(5,Math.min(w-width-5,state.left+(left-state.left)*step));
    state.top=Math.max(5,Math.min(h-height-35,state.top+(top-state.top)*step));
    // When the card changes sides, route it around the pin during transit.
    const px=x-state.left;
    let drawTop=state.top;
    const gap=Math.min(26,Math.max(left-x,x-left-width));
    if (step<1 && gap>5 && px>-gap && px<width+gap) {
      const above=y-height-12,below=y+12;
      const target=above>=5 && (below+height>h-35 || top+height/2<y) ? above : below;
      const mix=Math.max(0,Math.min(1,(px+gap)/(gap-3),(width+gap-px)/(gap-3)));
      if (target>=5 && target+height<=h-35) drawTop+=(target-state.top)*mix*mix*(3-2*mix);
    }
    const py=y-drawTop;
    node.style.transform=`translate3d(${state.left}px,${drawTop}px,0)`;
    node.style.setProperty('--pin-x',px+'px');
    node.style.setProperty('--pin-y',py+'px');
    const curve=linkCurve(px,py,width,height);
    state.paths.forEach(path=>path.setAttribute('d',curve));
    state.frame=step<1 ? requestAnimationFrame(paint) : 0;
  }
  paint(now);
}
