import test from 'node:test';
import assert from 'node:assert/strict';
import {readDestination,sideWidth,stripHeight} from '../src/cameraSector';

import {sectorBearing} from '../src/cameraBearing';
import type {Position} from '../shared/model';

const guseong:Position=[127.123,37.291];
test('traffic on the left approaches the viewer, traffic on the right recedes',()=>{
  for(const [city,angle] of [['강릉',95],['인천',275],['서울',350],['부산',170]] as const) {
    const axis=city==='서울'||city==='부산'?-10:-85;
    assert.equal(sectorBearing({right:city},guseong,axis),angle);
    assert.equal(sectorBearing({left:city},guseong,axis),(angle+180)%360);
  }
  assert.equal(sectorBearing({left:'강릉',right:'인천'},guseong,75),255);
  assert.equal(sectorBearing({left:'인천',right:'강릉'},guseong,75),75);
});

test('use the actual camera location, handle missing roads and reject ambiguous bearings',()=>{
  assert.equal(sectorBearing({right:'서울'},[126.65,37.55],88),88);
  assert.equal(sectorBearing({right:'서울'},[127.25,37.55],88),268);
  assert.equal(sectorBearing({left:'서울'},[127.25,37.55],88),88);
  assert.equal(sectorBearing({right:'서울'},[126.9783,37.5667],0),undefined);
  assert.equal(sectorBearing({right:'서울'},[126.9783,37.3],90),undefined);
  assert.equal(sectorBearing({left:'서울',right:'서울'},guseong,0),undefined);
  assert.equal(sectorBearing({left:'서울',right:'인천'},guseong,-40),undefined);
  const forward=sectorBearing({right:'강릉'},guseong)!;
  assert.ok(forward>60 && forward<90);
  assert.ok(Math.abs(sectorBearing({left:'강릉'},guseong)!-forward-180)<.001);
});

test('blank and bright frames do not produce a camera direction',()=>{
  const blank=new Uint8Array(sideWidth*stripHeight);
  const bright=new Uint8Array(sideWidth*stripHeight).fill(1);
  assert.equal(readDestination(blank,blank),undefined);
  assert.equal(readDestination(bright,bright),undefined);
  assert.equal(readDestination(blank,bright),undefined);
});

test('follow road distance instead of city bearing, reversing a left-only caption',()=>{
  // On a bend, the local road can initially lead away from the city.
  const directions={서울:-1,목포:1,서평택:-1} as const;
  assert.equal(sectorBearing({right:'서울'},guseong,0,directions),180);
  assert.equal(sectorBearing({left:'목포',right:'서울'},guseong,0,directions),180);
  assert.equal(sectorBearing({left:'서울'},guseong,0,directions),0);
  assert.equal(sectorBearing({right:'목포'},guseong,-15,directions),345);
  assert.equal(sectorBearing({right:'서울',left:'서평택'},guseong,0,directions),undefined);
  assert.equal(sectorBearing({right:'강릉'},guseong,0,directions),undefined);
  assert.equal(sectorBearing({right:'판교'},guseong,0),undefined);
});
