import test from 'node:test';
import assert from 'node:assert/strict';
import {matchCameraRoad,snapCameraToNamedRoad,roadDirections} from '../server/cameraRoad';
import type {Camera,Feature} from '../shared/model';

test('camera display snaps to a nearby same-name road and ignores a closer different road',()=>{
  const camera:Camera={id:'sample',name:'[경부선] 죽전',position:[127.104,37.315],
    location:'[경부선] 죽전',agency:'시험',url:null,kind:'unknown',updatedAt:null};
  const road=(name:string,lng:number):Feature=>({id:name,name,kind:'road',
    bounds:[lng,37.314,lng,37.316],geometry:{type:'LineString',coordinates:[[lng,37.314],[lng,37.316]]}});
  const position=snapCameraToNamedRoad(camera,[road('가까운 교차로',127.10401),road('경부고속도로',127.1037)]);
  assert.ok(position && Math.abs(position[0]-127.1037)<1e-7);
  assert.deepEqual(camera.position,[127.104,37.315]);
  assert.equal(snapCameraToNamedRoad(camera,[road('경부고속도로',127.102)]),undefined);
  const diagonal=road('경부고속도로',127.104);
  const points:[number,number][]=[[127.103,37.314],[127.105,37.316]];
  for (const coordinates of [points,points.slice().reverse()]) {
    const match=matchCameraRoad(camera,[{...diagonal,geometry:{type:'LineString',coordinates}}]);
    assert.ok(match && match.roadNorthBearing>37 && match.roadNorthBearing<40);
  }
});

test('shorter direction around a ring and branches, avoiding ties and the junction itself',()=>{
  const places={판교:[3,83],퇴계원:[-42,38],일산:[-20,60],성남:[20.1]};
  assert.deepEqual(roadDirections(places,20,1),{판교:-1,퇴계원:1});
  assert.deepEqual(roadDirections(places,20,-1),{판교:1,퇴계원:-1});
});

test('ITS alias and chain offset select the same destination on opposing carriageways',()=>{
  const camera:Camera={id:'route',name:'[제2영동선] 시험',position:[127.3,37.3],
    location:'시험',agency:'시험',url:null,kind:'unknown',updatedAt:null};
  const points:[number,number][]=[[127.3,37.29],[127.3,37.31]];
  for(const reverse of [false,true]) {
    const match=matchCameraRoad(camera,[{name:'광주원주고속도로',kind:'road',
      geometry:{type:'LineString',coordinates:reverse?[...points].reverse():points},km:[0,2.22],
      places:JSON.stringify({원주:[reverse?-18:20],광주:[reverse?9:-7]})}]);
    assert.deepEqual(match?.roadDirections,{원주:1,광주:-1});
  }
});

test('a disconnected motorway section inherits its opposite terminal and alternate caption',()=>{
  const camera:Camera={id:'branch',name:'[호남선] 시험',position:[127.1,35.8],
    location:'시험',agency:'시험',url:null,kind:'unknown',updatedAt:null};
  const match=matchCameraRoad(camera,[{name:'호남고속도로',kind:'road',
    geometry:{type:'LineString',coordinates:[[127.1,35.79],[127.1,35.81]]},km:[0,2.22],
    places:JSON.stringify({순천:[-15]})}]);
  assert.deepEqual(match?.roadDirections,{순천:-1,논산:1,천안:1});
});

test('the route number selects the national road across differently named interchanges',()=>{
  const camera:Camera={id:'national',name:'[국도 21호선] 시험',position:[127.074,35.8867],
    location:'시험',agency:'시험',url:null,kind:'unknown',updatedAt:null};
  const match=matchCameraRoad(camera,[{name:'국도21호',kind:'road',
    geometry:{type:'LineString',coordinates:[[127.064,35.8867],[127.084,35.8867]]},km:[0,1.8],
    places:JSON.stringify({군산:[-30],전주:[9]})}]);
  assert.equal(match?.roadDirections?.군산,-match!.roadDirections!.전주);
});
