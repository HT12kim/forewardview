import {useEffect, useMemo, useState} from 'react';
import type {Camera,Position} from '../shared/model';
import {request} from './useRegion';
import {forwardCameras,type RoadBlock} from './forwardCameras';

const sources=import.meta.glob<string>('../data/forward-roads/*.json',{
  query:'?url&no-inline', import:'default', eager:true,
});

export function useForwardCameras(position:Position|undefined, degrees:number|undefined, cameras:Camera[]) {
  const tile=position && Math.floor(position[0]*2)+'-'+Math.floor(position[1]*2);
  const url=tile && sources['../data/forward-roads/'+tile+'.json'];
  const [result,setResult]=useState<{url:string; blocks?:RoadBlock[]}>();
  useEffect(()=>{
    if (!url) return;
    const controller=new AbortController();
    request<RoadBlock[]>(url,controller.signal).then(blocks=>{
      if (!controller.signal.aborted) setResult({url,blocks});
    }).catch(()=>{
      if (!controller.signal.aborted) setResult({url});
    });
    return ()=>controller.abort();
  },[url]);
  return useMemo(()=>{
    if (!position) return {notice:'현재 위치 확인 필요'};
    if (degrees===undefined) return {notice:'진행 방향 확인 필요'};
    if (!url) return {notice:'도로 정보 없음'};
    if (result?.url!==url) return {notice:'도로 확인 중'};
    if (!result.blocks) return {notice:'도로 정보 로드 실패'};
    const feeds=forwardCameras(result.blocks,position,degrees,cameras);
    if (!feeds) return {notice:'주행 도로 미확인'};
    return {feeds,notice:feeds.length ? '' : '전방 CCTV 없음'};
  },[position,degrees,result,url,cameras]);
}
