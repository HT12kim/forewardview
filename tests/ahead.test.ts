import {forwardCameras,type RoadBlock} from "../src/forwardCameras";
import test from 'node:test';
import assert from 'node:assert/strict';
import {detailBounds,type Camera,type Position,type RoadLink} from '../shared/model';
import {localProjection} from '../shared/geo';
import {forwardRoad,firstJam,forwardFeeds,cameraWindows} from '../src/ahead';

const origin:Position=[127,37];
const local=localProjection(origin);
const point=(offset:number,x=0)=>local.inverse(x,-offset);
const direction={origin,degrees:0};
const now=Date.now();
const road=(id:number,start:number,end:number,grade=0):RoadLink=>({
  id:String(id),from:String(id),to:String(id+1),road:'경부고속도로',time:now,rank:101,
  speed:[90,50,25][grade],grade,path:[point(start),point(end)],
});
const links=[road(1,-500,500),road(2,500,2300,2),road(3,2300,4500,2),road(4,4500,11000)];
test('follows direction from mid-link, clips at 10 km, and distinguishes a known jam end from missing data',()=>{
  const route=forwardRoad([road(6,2000,-10),...links],direction);
  assert.deepEqual(route.map(s=>s.id),['1','2','3','4']);
  assert.ok(Math.abs(route.at(-1)!.end-10000)<1);
  const jam=firstJam(route)!;
  assert.ok(Math.abs(jam.start-500)<1 && Math.abs(jam.end-4500)<1 && !jam.open);
  assert.ok(cameraWindows(route).every(detailBounds));
  assert.ok(firstJam(forwardRoad(links.slice(0,3),direction))!.open);
  assert.equal(forwardRoad(links,{origin,degrees:180}).length,0);
  assert.equal(forwardRoad(links,direction,now+16*60000).length,0);
});
test('stops on forks, discontinuities, and ambiguous parallel roads',()=>{
  assert.equal(forwardRoad([...links,{...links[2],id:'extra',to:'fork'}],direction).length,2);
  assert.equal(forwardRoad([links[0],road(2,570,1000)],direction).length,1);
  assert.equal(forwardRoad([...links,{...links[0],road:'국도1호선'}],direction).length,0);
});
test('selects forward road cameras near the first jam boundaries and rejects other roads',()=>{
  const camera=(offset:number,name='[경부선] 판교'):Camera=>({
    id:String(offset),name,location:name,agency:'시험',kind:'video',position:point(offset),url:'/test',updatedAt:null,
  });
  const feeds=forwardFeeds(forwardRoad(links,direction),[
    camera(-50),camera(5,'[영동선] 다른 도로'),...[100,250,500,800,4450,5000,10500].map(n=>camera(n)),
  ]);
  assert.deepEqual(feeds.map(f=>f.camera.id),['100','500','4450']);
});
test('without a jam, avoids three adjacent feeds and includes the farthest matched point',()=>{
  const route=forwardRoad([road(1,-100,11000)],direction);
  const cameras=[45,46,5100,9080].map(m=>({
    id:String(m),name:'[경부선] 시험',position:point(m),location:'경부고속도로',agency:'시험',kind:'video' as const,url:'/sample',updatedAt:null,
  }));
  assert.deepEqual(forwardFeeds(route,cameras).map(f=>f.camera.id),['45','5100','9080']);
});

test('forward CCTV follows a bend, rejects rear and crossing roads, and stops on uncertain fixes',()=>{
  const blocks:RoadBlock[]=[[1,'경부고속도로',[
    [127,36.99,0],[127,37.01,2220],[127.01,37.01,3110],
  ]]];
  const camera=(id:string,position:Position,name='경부선'):Camera=>({
    id,position,name:'['+name+'] '+id,location:name,agency:'시험',kind:'video',url:'/test',updatedAt:null,
  });
  const cameras=[camera('bend',[127.009,37.01]),camera('behind',[127,36.999]),
    camera('near',[127,37.001]),camera('cross',[127,37.01],'영동선')];
  assert.deepEqual(forwardCameras(blocks,origin,0,cameras)?.map(c=>c.id),['near','bend']);
  assert.equal(forwardCameras(blocks,origin,180,cameras),undefined);
  assert.equal(forwardCameras([...blocks,[2,'영동고속도로',blocks[0][2]]],origin,0,cameras),undefined);
});
