import {inspectDestination,sideWidth,stripHeight} from './cameraSector';
import {routeReader} from './routeCaptions';

let reader:ReturnType<typeof routeReader>;
let unavailable=false;
type Config={directions:Record<string,number>;ends:string[]};
self.onmessage=({data:[left,right,config]}:MessageEvent<[Uint8Array,Uint8Array,Config?]>)=>{
  if(config) {
    const names=Object.keys(config.directions);
    reader=routeReader(names,sideWidth,stripHeight,config.ends,config.directions);
    unavailable=names.length>0 && !reader;
  }
  const result=inspectDestination(left,right,reader);
  if(unavailable && !result.captions) result.reason='기기 판독 제한';
  self.postMessage(result);
};
