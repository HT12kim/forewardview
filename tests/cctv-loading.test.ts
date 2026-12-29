import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchCameras} from '../src/useRegion';
import {cctvWindow} from '../src/cctvWindow';

test('CCTV viewport rounds to a reusable valid query without shrinking the viewport', () => {
  assert.deepEqual(cctvWindow([127.001,37.401,127.008,37.408]),[127,37.4,127.01,37.41]);
  assert.deepEqual(cctvWindow([127.002,37.402,127.009,37.409]),[127,37.4,127.01,37.41]);
  assert.equal(cctvWindow([126,37,128,38]),undefined);
});

test('publishes an early CCTV source before the slower source completes', async t => {
  const first={source:'its', cameras:[{id:'expressway'}]};
  const all={source:'its', cameras:[{id:'expressway'},{id:'national'}]};
  const stream=new TransformStream<string, string>();
  const writer=stream.writable.getWriter();
  t.mock.method(globalThis,'fetch',async ()=>new Response(stream.readable.pipeThrough(new TextEncoderStream()),
    {headers:{'Content-Type':'application/x-ndjson'}}));
  let notifyPublished!: () => void;
  const published = new Promise<void>(resolve => { notifyPublished = resolve; });
  let partial: unknown;
  const result=fetchCameras('/api/cctv',new AbortController().signal,undefined,data=>{
    partial=data;
    notifyPublished();
  });
  await writer.write(JSON.stringify({data:first,done:false})+'\n');
  await published;
  assert.deepEqual(partial,first);
  await writer.write(JSON.stringify({data:all,done:true})+'\n');
  assert.deepEqual(await result,all);
});
