// Highway destination pairs use white, outlined two-syllable captions.
// Coordinates below describe the centre strokes and
// spaces of the Hangul letters on a design grid.
type Stroke = number[];
type Glyph = { ink:Stroke[]; gaps:Stroke[] };
const seoul:Glyph = {
  ink:[
    [10,5,10,13,4,22],[10,13,16,22],[24,2,24,26],[18,12,24,12], // 서
    [37,5,41,2,52,2,56,5,52,8,41,8,37,5],[33,14,57,14],[45,15,45,18],
    [36,19,55,19,55,23,36,23,36,27,56,27], // 울
  ],
  gaps:[[4,5,4,15],[16,4,16,10],[10,19,10,26],[19,17,19,25],
    [41,5,51,5],[35,11,56,11],[39,21,51,21],[40,25,55,25]],
};
const busan:Glyph = {
  ink:[
    [5,2,5,12,22,12,22,2],[6,6,21,6],[1,18,25,18],[13,19,13,27], // 부
    [40,3,40,9,33,15],[40,9,47,15],[53,2,53,18],[53,11,58,11],
    [37,20,37,26,55,26], // 산
  ],
  gaps:[[9,2,18,2],[9,9,18,9],[4,15,23,15],[7,22,7,27],[19,22,19,27],
    [34,2,34,9],[46,2,46,9],[40,13,40,17],[42,22,55,22]],
};

const incheon:Glyph = {
  ink:[
    [5,10,6,6,10,3,14,5,16,10,15,14,11,17,7,16,5,10],[25,3,25,23],
    [7,23,7,30,26,30], // 인
    [42,2,50,2],[39,8,53,8],[46,9,46,13,39,19],[46,13,53,19],
    [60,2,60,23],[55,13,60,13],[42,23,42,30,61,30], // 천
  ],
  gaps:[[10,7,10,13],[20,3,20,23],[11,22,11,27],[14,25,22,25],
    [39,5,54,5],[40,11,40,14],[46,18,46,24],[56,2,56,10],[46,26,58,26]],
};
const gangneung:Glyph = {
  ink:[
    [5,4,16,4,15,9,12,13,5,17],[24,2,24,18],[24,11,29,11],
    [8,26,10,23,16,21,23,23,25,26,23,29,16,30,10,29,8,26], // 강
    [42,3,60,3,60,8,42,8,42,13,61,13],[39,19,63,19],
    [42,27,45,24,52,23,59,24,61,27,59,30,52,31,45,30,42,27], // 릉
  ],
  gaps:[[6,8,10,8],[20,3,20,18],[14,17,20,17],[12,26,21,26],
    [42,6,56,6],[46,11,61,11],[42,16,61,16],[46,27,57,27]],
};
// Some Yeongdong feeds use a taller typeface with a shorter ㄹ and lower
// final consonants. Scaling the whole label also shifts the top strokes.
const tallGangneung:Glyph = {
  ink:[
    [5,4,16,4,15,9,12,13,5,17],[24,2,24,19],[24,11,29,11],
    [8,28,10,25,16,23,23,25,25,28,23,31,16,33,10,31,8,28],
    [41,2,60,2,60,7,41,7,41,12,60,12],[38,19,63,19],
    [41,29,44,26,51,25,58,26,60,29,58,31,51,33,44,31,41,29],
  ],
  gaps:[[6,8,10,8],[20,3,20,18],[14,17,20,17],[12,28,21,28],
    [42,4,56,4],[46,10,61,10],[42,16,61,16],[46,29,57,29]],
};

const glyphs={'서울':seoul,'부산':busan,'인천':incheon,'강릉':gangneung};
export type Destination=keyof typeof glyphs;

export type Captions={left?:string;right?:string};

// Normalise each half separately. Exclude the bottom camera-name banner,
// which can contain the same place name as a legitimate traffic caption.
const scanWidth=720;
const scanHeight=480;
export const sideWidth=scanWidth/2;
const stripTop=120;
// National-road feeds place their direction labels below the motorway band.
export const stripHeight=290;
const legacyHeight=240;

function offsets(lines:Stroke[],sx:number,sy:number) {
  const points=new Set<number>();
  for (const line of lines) {
    for (let i=2;i<line.length;i+=2) {
      const x=line[i-2], y=line[i-1], dx=line[i]-x, dy=line[i+1]-y;
      const n=Math.ceil(Math.hypot(dx,dy)/2);
      for (let j=0;j<=n;j++) {
        points.add(Math.round((y+dy*j/n)*sy)*sideWidth+Math.round((x+dx*j/n)*sx));
      }
    }
  }
  return [...points];
}

function patternsFor(city:Destination,width:number,height:number,scales:[number,number][],glyph=glyphs[city]) {
  return scales.map(([sx,sy])=>{
    const ink=offsets(glyph.ink,sx,sy),gaps=offsets(glyph.gaps,sx,sy);
    const probes=(points:number[])=>Array.from({length:8},(_,i)=>points[Math.floor(i*points.length/8)]);
    return {city,width:Math.ceil(width*sx),height:Math.ceil(height*sy),ink,gaps,light:probes(ink),dark:probes(gaps)};
  });
}
const patterns=[
  ...patternsFor('서울',60,30,[[1,1],[.85,.85],[1.15,1.15],[.75,1]]),
  ...patternsFor('부산',60,30,[[1,1],[.85,.85],[1.15,1.15],[.75,1]]),
  ...patternsFor('인천',65,34,[[1,1],[.94,.94],[1.06,1.06],[.85,.85],[.75,.95],[.70,1.02],[.70,.92]]),
  ...patternsFor('강릉',65,34,[[1,1],[.94,.94],[1.06,1.06],[.85,.85],[.75,.95],[.78,1],[.70,.88]]),
  ...patternsFor('강릉',65,34,[[1,1]],tallGangneung),
];

type Hit={city:Destination;quality:number;y:number};
function readSide(strip:Uint8Array):Hit|null|undefined {
  const hits=new Map<Destination,Hit>();
  for (const {city,width,height,ink,gaps,light,dark} of patterns) {
    const limit=Math.floor(ink.length*.23);
    const [a,b,c,d,e,f,g,h]=light;
    const [j,k,l,m,n,o,p,q]=dark;
    for(let y=0;y<=legacyHeight-height;y++) {
      const end=y*sideWidth+sideWidth-width;
      for(let base=y*sideWidth;base<=end;base++) {
        // Skip dark pavement and glare before comparing all the strokes.
        if (strip[base+a]+strip[base+b]+strip[base+c]+strip[base+d]+
            strip[base+e]+strip[base+f]+strip[base+g]+strip[base+h]<4) continue;
        if (strip[base+j]+strip[base+k]+strip[base+l]+strip[base+m]+
            strip[base+n]+strip[base+o]+strip[base+p]+strip[base+q]>6) continue;
        let misses=0;
        for (const delta of ink) {
          if (!strip[base+delta] && ++misses>limit) break;
        }
        if (misses>limit) continue;
        let filled=0;
        for (const delta of gaps) filled+=strip[base+delta];
        if (filled>=gaps.length*.5) continue;
        const quality=1-misses/ink.length-.4*filled/gaps.length;
        if (quality<.68) continue;
        if (quality>(hits.get(city)?.quality??0)) hits.set(city,{city,quality,y:y+height/2});
      }
    }
  }
  // An arrow touching a caption can resemble a weaker second word.
  // Only accept a clear winner, never two strong competing readings.
  const [best,next]=[...hits.values()].sort((a,b)=>b.quality-a.quality);
  if (next && (next.quality>=.78 || best.quality-next.quality<.1)) return null;
  return best;
}

type RouteReader=(strip:Uint8Array,right:boolean)=>{city:string;score:number;y:number}|null|undefined;
export type Reading={captions?:Captions;reason?:string};
export function inspectDestination(left:Uint8Array,right:Uint8Array,readRoute?:RouteReader):Reading {
  function read(strip:Uint8Array) {
    const route=readRoute?.(strip,strip===right);
    if (route===null) return null;
    // Keep the stroke reader for supported legacy caption styles.
    if (route) return {...route,strong:route.score>=.68};
    const legacy=readSide(strip);
    return legacy && {...legacy,strong:legacy.quality>=.78};
  }
  const l=read(left),r=read(right);
  if (l===null || r===null) return {reason:'지명 모호'};
  if (l && r) {
    if (l.city===r.city) return {reason:'같은 지명'};
    if (Math.abs(l.y-r.y)>24) return {reason:'자막 위치'};
    return {captions:{left:l.city,right:r.city}};
  }
  // A single word lacks cross-checking, so require a cleaner match.
  if (l?.strong) return {captions:{left:l.city}};
  if (r?.strong) return {captions:{right:r.city}};
  return {reason:l || r ? '판독 불확실' : '지명 판독 실패'};
}

export function readDestination(left:Uint8Array,right:Uint8Array,readRoute?:RouteReader) {
  return inspectDestination(left,right,readRoute).captions;
}

export function captionStrips(context:CanvasRenderingContext2D,source:HTMLVideoElement|HTMLImageElement) {
  const video=source instanceof HTMLVideoElement;
  const sx=(video ? source.videoWidth : source.naturalWidth)/scanWidth;
  const sy=(video ? source.videoHeight : source.naturalHeight)/scanHeight;
  const strip=(x:number)=>{
    context.drawImage(source,x*sx,stripTop*sy,sideWidth*sx,stripHeight*sy,0,0,sideWidth,stripHeight);
    const {data}=context.getImageData(0,0,sideWidth,stripHeight);
    const bits=new Uint8Array(sideWidth*stripHeight);
    for (let i=0;i<bits.length;i++) {
      const p=i*4;
      if (data[p]>162 && data[p+1]>162 && data[p+2]>162) bits[i]=1;
    }
    return bits;
  };
  const strips=[strip(0),strip(scanWidth-sideWidth)];
  context.clearRect(0,0,sideWidth,stripHeight);
  return strips;
}
