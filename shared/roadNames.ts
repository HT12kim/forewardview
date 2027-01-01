const aliases:Record<string,string> = {
  제2영동:'광주원주', 당진영덕:'서산영덕', 서울외곽순환:'수도권제1순환',
  대전통영:'통영대전', 천안논산:'논산천안', 부산대구:'대구부산', 서울용인:'용인서울',
};
const sections:Record<string,string[]>={
  익산포항:['익산장수','대구포항'], 새만금포항:['새만금전주','익산장수','대구포항'],
  중부:['통영대전'], 중앙:['대구부산'], 동해:['부산포항','포항영덕'],
  호남:['논산천안'], 평택영월:['평택제천'], 영천상주:['상주영천'],
};
export function roadName(label: string) {
  const name = label.replace(/[\s·-]/g,'').replace(/고속국도|고속도로/g,'').replace(/(?<!지)선$/,'');
  return Object.hasOwn(aliases,name) ? aliases[name] : name;
}

export function matchesRoad(label:string, actual:string) {
  const name = roadName(label);
  const key = roadName(actual);
  return name === key || Boolean(sections[name]?.includes(key));
}
