// Compare individual Hangul syllables using a small grid of ink densities.
// Rendering the reachable names locally avoids downloading an OCR model.
const grid=12;
type Box={x:number;y:number;w:number;h:number};
type Sum=(x:number,y:number,w:number,h:number)=>number;
type Shape=Float32Array;
type Letter=Box & {shape:Shape};
type Word={city:string;score:number;y:number;priority:number};

function integrals(bits:Uint8Array,width:number,height:number):Sum {
  const stride=width+1, sums=new Int32Array(stride*(height+1));
  for(let y=0;y<height;y++) {
    let row=0;
    for(let x=0;x<width;x++) {
      row+=bits[y*width+x];
      sums[(y+1)*stride+x+1]=row+sums[y*stride+x+1];
    }
  }
  return (x,y,w,h)=>{
    const i=y*stride+x,j=i+h*stride;
    return sums[j+w]-sums[j]-sums[i+w]+sums[i];
  };
}

function signature(sum:Sum,{x,y,w,h}:Box) {
  const shape=new Float32Array(grid*grid);
  const mean=sum(x,y,w,h)/(w*h);
  let norm=0;
  for(let j=0;j<grid;j++) for(let i=0;i<grid;i++) {
    const l=Math.floor(i*w/grid),t=Math.floor(j*h/grid);
    const dx=Math.ceil((i+1)*w/grid)-l,dy=Math.ceil((j+1)*h/grid)-t;
    const v=sum(x+l,y+t,dx,dy)/(dx*dy)-mean;
    shape[j*grid+i]=v;
    norm+=v*v;
  }
  norm=Math.sqrt(norm)||1;
  for(let i=0;i<shape.length;i++) shape[i]/=norm;
  return shape;
}

function similarity(a:Shape,b:Shape) {
  let dot=0;
  for(let i=0;i<a.length;i++) dot+=a[i]*b[i];
  return dot;
}

function template(ctx:OffscreenCanvasRenderingContext2D,letter:string) {
  ctx.clearRect(0,0,48,48);
  ctx.fillText(letter,3,38);
  const {data}=ctx.getImageData(0,0,48,48);
  const bits=new Uint8Array(48*48);
  let x=48,y=48,right=0,bottom=0;
  for(let i=0;i<bits.length;i++) if(data[i*4+3]>=128) {
    bits[i]=1;
    x=Math.min(x,i%48); y=Math.min(y,Math.floor(i/48));
    right=Math.max(right,i%48); bottom=Math.max(bottom,Math.floor(i/48));
  }
  if (x>=right || y>=bottom) return;
  return signature(integrals(bits,48,48),{x,y,w:right-x+1,h:bottom-y+1});
}

function candidates(sum:Sum,width:number,height:number) {
  const result:Letter[]=[];
  // ITS captions have a dark keyline. Exclude smaller distance/exit annotations.
  for(let y=1;y<height-22;y++) for(let x=1;x<width-17;x++) {
    if(!sum(x,y,1,Math.min(height-y,36)) || sum(x-1,y,1,22)>1 || sum(x,y-1,16,1) || !sum(x,y,Math.min(width-x,34),1)) continue;
    for(let w=16;w<=34 && x+w<width;w++) {
      if(sum(x+w,y,1,22)>1 || !sum(x,y,w,1) || sum(x,y-1,w,1)) continue;
      for(let h=22;h<=36 && y+h<height;h++) {
        if(sum(x,y+h,w,1) || !sum(x,y+h-1,w,1)) continue;
        if(!sum(x,y,1,h) || !sum(x+w-1,y,1,h) || sum(x-1,y,1,h)>1 || sum(x+w,y,1,h)>1) continue;
        const density=sum(x,y,w,h)/(w*h);
        if(density>=.19 && density<=.65) {
          const box={x,y,w,h};
          result.push({...box,shape:signature(sum,box)});
        }
      }
    }
  }
  return result;
}

// Direction arrows have a bright stem extending through the middle of the
// glyph and a wide tip. Smaller labels need this extra evidence.
function hasArrow(sum:Sum,first:Box,last:Box,width:number,height:number,right:boolean) {
  const y=Math.round(first.y+first.h/2);
  const h=Math.min(10,Math.floor(first.h*.35));
  const edge=right?last.x+last.w:first.x;
  for(let gap=8;gap<=32;gap++) {
    const x=edge+(right?gap:-gap);
    if(x<8 || x+9>width || y-h<0 || y+h>=height) continue;
    if(sum(x-2,y-h,5,2*h)<7*h) continue;
    const shoulder=y+(right?-2:2);
    if(sum(x-8,shoulder-1,17,3)>34) return true;
  }
  return false;
}

export function routeReader(names:string[],width:number,height:number,ends:string[]=[],directions:Record<string,number>={}) {
  if(!names.length || typeof OffscreenCanvas==='undefined') return;
  const ctx=new OffscreenCanvas(48,48).getContext('2d',{willReadFrequently:true});
  if(!ctx) return;
  ctx.font='600 34px sans-serif';
  const shapes=new Map<string,Shape>();
  for(const letter of new Set(names.join(''))) {
    const shape=template(ctx,letter);
    if(shape) shapes.set(letter,shape);
  }
  const preferred=new Set(ends);
  return (bits:Uint8Array,right=false)=>{
    const sum=integrals(bits,width,height);
    const boxes=candidates(sum,width,height);
    const scores=boxes.map(box=>{
      const score=new Map<string,number>();
      for(const [letter,shape] of shapes) score.set(letter,similarity(box.shape,shape));
      return score;
    });
    const words:Word[]=[];
    // A lane stripe sometimes touches the first syllable. A strong second
    // syllable and a nearby arrow constrain the search to a small rectangle.
    function recoverFirst(city:string) {
      const shape=shapes.get(city[0]);
      if(!shape || city.length!==2) return;
      let recovered:Word|undefined;
      for(let i=0;i<boxes.length;i++) {
        const last=boxes[i],second=scores[i].get(city[1])??0;
        if(second<.76 || (right ? last.x<width*.48 : last.x>width*.5)) continue;
        if(right && !hasArrow(sum,last,last,width,height,true)) continue;
        for(let gap=0;gap<=10;gap++) for(let w=Math.max(16,last.w-5);w<=Math.min(34,last.w+5);w++) {
          const x=last.x-gap-w;
          if(x<1 || (!right && !hasArrow(sum,{...last,x,w},last,width,height,false))) continue;
          for(let dy=-2;dy<=2;dy++) {
            const y=last.y+dy;
            if(y<0 || y+last.h>height) continue;
            const q=similarity(shape,signature(sum,{x,y,w,h:last.h}));
            if(q<.60) continue;
            const score=(q+second)/2;
            if(!recovered || score>recovered.score) recovered={city,score,y:y+last.h/2,priority:score};
          }
        }
      }
      return recovered;
    }
    for(const city of names) {
      const terminal=preferred.has(city);
      const minLetter=terminal ? .33 : .46;
      let best:Word|undefined;
      for(let i=0;i<boxes.length;i++) {
        const first=boxes[i];
        let total=scores[i].get(city[0])??0;
        if(total<minLetter) continue;
        let last=first,maxHeight=first.h;
        for(let k=1;k<city.length;k++) {
          let next:Letter|undefined,quality=minLetter;
          for(let j=0;j<boxes.length;j++) {
            const box=boxes[j],gap=box.x-last.x-last.w;
            if(gap<0 || gap>15 || Math.abs(box.y-first.y)>4 || Math.abs(box.h-first.h)>7) continue;
            const q=scores[j].get(city[k])??0;
            if(q>quality) {next=box;quality=q;}
          }
          if(!next) {total=0;break;}
          total+=quality;
          last=next;
          maxHeight=Math.max(maxHeight,next.h);
        }
        // Small exit + distance lines can contain the name of another reachable place.
        if(!total) continue;
        const low=first.y+maxHeight>240;
        if(low && (right ? first.x<width*.42 : last.x+last.w>width*.58)) continue;
        const arrow=hasArrow(sum,first,last,width,height,right);
        if((low || maxHeight<26) && !arrow) continue;
        const score=total/city.length;
        // Only relax letter matching for a plausible endpoint beside an arrow.
        if(score<(terminal && arrow ? .54 : .60)) continue;
        const priority=score+(terminal ? .045 : 0)+(arrow ? .055 : 0);
        if(!best || priority>best.priority) best={city,score,y:first.y+first.h/2,priority};
      }
      if(!best && terminal) best=recoverFirst(city);
      if(best) words.push(best);
    }
    words.sort((a,b)=>b.priority-a.priority);
    const best=words[0];
    if(!best) return;
    for(const other of words.slice(1)) {
      if(best.priority-other.priority>=.07) break;
      // Similar aliases are safe only if both imply the same heading.
      if(!directions[best.city] || directions[best.city]!==directions[other.city]) return null;
    }
    return words[0];
  };
}
