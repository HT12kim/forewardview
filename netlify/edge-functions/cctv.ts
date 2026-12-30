export default async function trial(request: Request) {
  if(request.method !== 'GET') return new Response(null,{status:405});
  const start=Date.now();
  try {
    const r=await fetch('https://openapi.its.go.kr:9443/cctvInfo?apiKey=test&type=ex&cctvType=4&getType=json&minX=127.119&maxX=127.128&minY=37.425&maxY=37.433',{redirect:'error',signal:AbortSignal.timeout(7000)});
    const text=await r.text();
    console.log('ITS trial',r.status,Date.now()-start);
    return Response.json({source:'its',cameras:[],error:'ITS 시험 연결 확인',status:r.status,elapsed:Date.now()-start,received:/cctvname/i.test(text)},{status:503});
  }catch(e){
    return Response.json({error:'ITS 시험 연결 실패',reason:e instanceof Error?e.name:'unknown',elapsed:Date.now()-start},{status:502});
  }
}
export const config={path:'/api/cctv/edge-trial'};
