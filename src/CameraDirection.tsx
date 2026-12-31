import {useEffect, useMemo, useState} from 'react';
import {captionStrips,stripHeight,sideWidth,type Captions,type Reading} from './cameraSector';
import {sectorBearing} from './cameraBearing';
import type {Camera,Position} from '../shared/model';
import type {SourceMedia} from './Player';

type Props={source:SourceMedia|null;origin:Position;north?:number;directions?:Camera['roadDirections'];ends?:string[];mediaReason:string};

export default function CameraDirection({source,origin,north,directions,ends,mediaReason}:Props) {
  const [destination,setDestination]=useState<Captions>();
  const [reason,setReason]=useState('판독 중');
  const config=JSON.stringify({directions:directions??{},ends:ends??[]});
  useEffect(()=>{
    setDestination(undefined);
    setReason('판독 중');
    if (!source) return;
    const media=source;
    const canvas=document.createElement('canvas');
    canvas.width=sideWidth;
    canvas.height=stripHeight;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) {setReason('기기 판독 제한');return;}
    let worker:Worker;
    try {
      worker=new Worker(new URL('./cameraSector.worker.ts',import.meta.url),{type:'module'});
    } catch {setReason('판독 시작 실패');return;}
    let timer=0;
    let attempts=0;
    let lastTime=-1;
    let previous:Captions|undefined;
    let repeats=0;
    function stop() {
      clearTimeout(timer);
      worker.onmessage=null;
      worker.onerror=null;
      worker.terminate();
      canvas.width=0;
    }
    function sample() {
      const video=media instanceof HTMLVideoElement;
      if (video && (media.readyState<2 || media.paused || media.ended || media.currentTime===lastTime)) {
        previous=undefined;
        setReason('영상 대기');
        setDestination(undefined);
        timer=window.setTimeout(sample,2000);
        return;
      }
      if (video) lastTime=media.currentTime;
      try {
        // Send only the monochrome caption strips to the local worker.
        const [left,right]=captionStrips(ctx!,media);
        worker.postMessage([left,right,attempts===0 ? JSON.parse(config) : undefined],[left.buffer,right.buffer]);
      } catch (error) {
        setReason(error instanceof DOMException && error.name==='SecurityError' ? '영상 읽기 제한' : '영상 읽기 실패');
        setDestination(undefined);
        stop();
      }
    }
    worker.onmessage=({data:result}:MessageEvent<Reading>)=>{
      const data=result.captions;
      setReason(result.reason??'판독 중');
      // A changed or unreadable label invalidates the old arrow immediately.
      repeats=data && previous && data.left===previous.left && data.right===previous.right ? repeats+1 : 1;
      const confirmed=data && repeats>=(data.left && data.right ? 2 : 3);
      setDestination(confirmed ? data : undefined);
      previous=data;
      attempts++;
      timer=window.setTimeout(sample,data && !confirmed ? 600 : !data && attempts<4 ? 1200 : 8000);
    };
    worker.onerror=()=>{setReason('판독 오류');setDestination(undefined);stop();};
    timer=window.setTimeout(sample,250);
    return stop;
  },[source,config]);
  const bearing=useMemo(()=>destination && sectorBearing(destination,origin,north,directions),[destination,origin,north,directions]);
  if (!destination || !source || bearing==null) {
    let detail=source ? reason : mediaReason;
    if (source && destination) {
      const {left,right}=destination;
      detail=left && right && directions?.[left] && directions[left]===directions[right]
        ? '방향 충돌' : '도로 방향 불명';
    } else if(source && reason==='지명 판독 실패' && !Object.keys(directions??{}).length) {
      detail=north==null ? '도로 미매칭' : '지명 자료 없음';
    }
    return <span className="direction-estimate unknown">방향 미확인 · {detail}</span>;
  }
  const label=destination.right ? destination.right+' 방면 추정' : destination.left+' 반대쪽 추정';
  return <>
    <svg className="camera-sector" data-bearing={bearing} viewBox="-64 -64 128 128" aria-hidden="true"
      style={{transform:'translate(-50%,-50%) rotate('+bearing+'deg) rotate(var(--map-angle, 0deg))'}}>
      <path d="M0 0 L-31 -53.7 A62 62 0 0 1 31 -53.7 Z" fill="#ff142e" fillOpacity=".31" stroke="#d50926" strokeWidth="1.5"/>
      <path d="M-6 -45 L0 -52 L6 -45" fill="none" stroke="#fff" strokeWidth="5"/>
      <path d="M-6 -45 L0 -52 L6 -45" fill="none" stroke="#cd0022" strokeWidth="2.5"/>
    </svg>
    <span className="direction-estimate">{label}</span>
  </>;
}
