# 데이터 출처 및 이용 조건

| 데이터 | 출처와 적용 범위 |
| --- | --- |
| OSM 건물·도로·공원·수역 | [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. `data/seoul.json`, `data/jeonju.json`은 아래 범위를 조회해 렌더링 형태로 변환한 OSM 데이터입니다. 데이터 파일을 공유할 경우 ODbL의 출처표시 및 공유 조건을 적용합니다. |
| 2D 지도 | [NAVER Maps JavaScript API v3](https://navermaps.github.io/maps.js.ncp/docs/), [Style Editor](https://navermaps.github.io/maps.js.ncp/docs/tutorial-2-Style-Editor.html). 지도는 공식 SDK로 렌더링하며 SDK의 로고와 저작권 표기를 사용합니다. |
| 주소·장소 | [NAVER Maps](https://api.ncloud-docs.com/docs/application-maps-overview), [NAVER API HUB 지역 검색](https://api.ncloud-docs.com/docs/en/naver-api-hub-search-local). 검색 결과는 현재 화면에서 사용하며 출처 링크를 제공합니다. |
| 교통 CCTV | [공공데이터포털 CCTV 화상자료](https://www.data.go.kr/data/15040466/openapi.do)에서 제공기관은 국토교통부, 자료 이용허락은 공공누리 제1유형으로 표기합니다. [교환 기술기준](https://www.codil.or.kr/filebank/moct2014/202301/MOCT2998_1.PDF#page=13)에 따라 조회합니다. 개별 피드의 임베드 및 재사용 조건은 제공기관과 확인합니다. |
| CCTV 시험 조회 | [ITS CCTV 화상자료](https://www.its.go.kr/opendata/opendataList?service=cctv)의 시험 응답에서 성남 구간 위치만 표시합니다. 브라우저 재생 테스트의 HLS 파일은 단색 무음 영상입니다. |

## 전국 지도 인덱스

[Geofabrik 대한민국 OSM 추출본](https://download.geofabrik.de/asia/south-korea.html)을 변환한 `data/korea.sqlite`에는 지도 형상과 렌더링용 속성, 조회용 R-tree가 들어 있습니다. 원본 기준 시각은 PBF 헤더에서 읽어 화면 하단에 표시합니다. 이 파생 데이터베이스의 출처는 © OpenStreetMap contributors이며 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 적용합니다. 지역별 형상과 높이의 상세도는 OSM 등록 범위에 따라 달라집니다.

동일한 대한민국 추출본에서 생성한 `data/overview.sqlite`에는 광역 지도용 해안선·하천·주요 도로와 지명, 원본 기준 시각을 저장합니다. 출처와 ODbL 조건은 상세 인덱스와 같습니다. 축소 지도에서는 짧은 구간과 작은 섬, 겹치는 지명이 생략될 수 있습니다.

## OSM 스냅샷

| 지역 | 서·남·동·북 경계 | 원본 기준 시각 UTC |
| --- | --- | --- |
| 서울시청 | `126.9700,37.5600,126.9867,37.5732` | 2026-12-27 04:49:29 |
| 전주시청 | `127.1396,35.8175,127.1564,35.8309` | 2026-12-27 04:50:34 |

건물 높이는 OSM `height` 태그를 우선 사용합니다. 태그가 없으면 층당 3.2m를 적용하며, 층수도 없으면 10m로 표현하고 상세 패널에서 추정 높이로 표시합니다. 지면은 평면이며 도로 폭은 도로 분류별 렌더링 값입니다.

스냅샷 갱신은 `server/osm.ts`의 `osmQuery(bounds)`로 Overpass 쿼리를 생성하고 허용된 인스턴스에서 원본 JSON을 내려받은 뒤 수행합니다.

```sh
node --import tsx server/import-osm.ts raw.json data/seoul.json
```

[공용 Overpass 인스턴스 정책](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html)은 일반 서비스의 상시 백엔드로 공용 인스턴스를 쓰는 방식에 제한을 둡니다. 전국 인덱스가 있으면 Overpass 호출 없이 해당 인덱스를 우선 조회합니다.

## 공개 배포 확인

공개 배포 전 NAVER 사용 도메인·표시 조건, OSM으로부터 파생된 데이터의 ODbL 조건, 실제 ITS 영상별 재사용·임베드 조건을 점검하고 사용자 승인을 받습니다. 제한된 국토지리정보원 원본을 추가할 때는 별도로 이용허락, 간행심사, 국외반출 조건을 확인합니다.

## 지명과 교통 레이어

- `labels.sqlite`는 동일한 Geofabrik 대한민국 OSM 원본에서 지명과 공개 시설명을 변환한 파생 데이터입니다. © OpenStreetMap contributors, ODbL 1.0. 면으로 저장된 장소의 표시는 외접 사각형 중심을 사용합니다.
- [국토교통부 국가교통정보센터 표준노드링크](https://www.its.go.kr/opendata/opendataList?service=nodelink) 2026-12-17 전국 자료에서 도로등급 101~106의 구간 ID와 선형을 로컬 변환했습니다. [ITS 신규 교통소통정보](https://www.its.go.kr/opendata/opendataList?service=newTraffic)의 동일 ID에 한해 최근 15분 내 유효한 양의 속도를 표시합니다. 색상 기준은 README에 기록한 앱의 분류입니다. 외부 배포 전에 별도 데이터의 이용 및 구간 형상 재배포 조건을 확인해야 합니다.
- NAVER 2D는 [공식 TrafficLayer](https://navermaps.github.io/maps.js.ncp/docs/naver.maps.TrafficLayer.html)를 지도 위에만 표시합니다. 해당 데이터를 추출하거나 저장하지 않습니다.

## 로컬 지도 수역

`server/build-water.py`는 동일한 OSM 추출본으로 생성한 `overview.sqlite`의 해안선과 `korea.sqlite`의 내륙 수역에서 `data/water.sqlite`를 만듭니다. © OpenStreetMap contributors, ODbL 1.0. 로컬 지도 바다는 0.0001도 단위 해안선을 사용하며 북쪽 추출 경계와 작은 섬은 실제 지형과 차이가 날 수 있습니다. 광역 지도에서는 축척별로 경계선을 단순화하고 작은 수역은 생략합니다. 두 원본 색인을 교체하면 수역 색인도 다시 생성하고 서버를 재시작합니다.

## 지도 위 CCTV 재생

영상은 제공기관에서 브라우저로 직접 수신합니다. 자동 재생은 현재 화면과 지도 중심까지의 거리를 기준으로 최대 3곳을 선택합니다. 서버에 영상 프레임이나 GPS 이동 이력을 저장하지 않습니다.

## 지도 미리보기의 촬영 방향

경부선 죽전의 ITS 응답에는 방위각, 촬영거리, 화각이 없었습니다. 브라우저가 자막의 위치와 지명으로 방향을 추정합니다. 우측통행에서 오른쪽 차로는 카메라에서 멀어지고 왼쪽 차로는 카메라를 향해 다가오는 것으로 봅니다. 하단 중앙의 카메라 이름은 제외하고 아래쪽 양 끝의 작은 방면 지명은 옆 화살표가 함께 확인될 때만 사용합니다. 영상과 자막 이미지는 저장하거나 외부에 전송하지 않습니다.

고속도로·국도 방향 색인 `data/highways.sqlite`는 같은 대한민국 OSM 추출본(2026-12-26 UTC)과 `overview.sqlite`에서 생성합니다. © OpenStreetMap contributors, ODbL 1.0을 적용합니다. 고속도로의 노선명·구간별 별칭과 국도 번호(OSM KR:national 소속 일방통행 trunk·primary 구간)로 본선을 찾습니다. 60m 이내에서만 위치를 보정합니다. 60~120m 구간에서는 ITS 원래 위치를 유지하고 일치하는 노선의 방향만 참고합니다. 공유 노드를 따라 양방향 거리를 계산하며 연결로를 건너 다른 도로를 따라가지 않습니다.

고속도로는 한글 2~4글자 지명을 대상으로 분기점·나들목(2km 이내), 도시(16km), 읍(6km) 순으로 같은 이름의 기준점을 본선에 대응시킵니다. 도로상 거리가 600m 미만이거나 양방향 거리 차가 1km 미만인 지명은 제외합니다. 이 반경과 거리 차는 앱의 추정 기준입니다. 지명 후보와 도로 방향만 브라우저로 보내며 기기 글꼴과 영상 품질에 따라 판독 결과가 달라집니다.

노선 양 끝 후보는 도로명과 `server/routeEnds.ts`의 방면 대응표를 사용합니다. 같은 노선이라도 구간에 따라 방면이 다를 수 있습니다. 한쪽 끝으로 가는 경로만 확인되면 다른 쪽은 반대로 보고, 둘 다 없으면 두 도시의 방위를 각각 길의 축과 비교해 서로 반대일 때만 채택합니다. 국도에서는 주변 고속도로 나들목을 제외하고 45km 안의 도시와 읍도 비교합니다. 자막의 획이 일부 손상된 경우 방면 후보에 가중치를 주고 유사한 글자 모양을 허용합니다. 서로 다른 진행 방향 후보의 점수가 비슷하거나 양쪽 자막이 같은 방향을 가리키면 미확인으로 남깁니다. 이 추정에는 현장 카메라 회전이나 도로 굴곡으로 인한 오차가 있습니다.

방향 색인을 매칭할 수 없을 때 서울·부산·인천·강릉은 기존 OSM 도시 대표 좌표를 사용합니다. 도로를 찾으면 두 진행 방향 중 하나를 고르고 도로가 없으면 도시 방위를 사용합니다. 도시 기준점까지 2km 미만이거나 도로와 도시 방위가 거의 직각이면 해당 지명을 제외합니다. 근거가 없거나 충돌하면 부채꼴을 표시하지 않습니다. 반경 62 CSS 픽셀은 방향 식별용입니다.

## 회전 시 수평 지명

- NAVER 일반 지도에서 공식 [OverlayType](https://navermaps.github.io/maps.js.ncp/docs/tutorial-StyleMap-2-Custom-OverlayType.html)의 배경·도로·대중교통 요소를 사용하고, 회전 중 지명은 화면 좌표로 따로 배치합니다.
- `data/place-names/*.json`은 © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 조건의 파생 데이터입니다. `python3 scripts/export-labels.py`가 대한민국 OSM 색인인 overview.sqlite, labels.sqlite, korea.sqlite에서 표시 배율, 분류, 명칭, 경도, 위도를 추려 지역별로 생성합니다. 도로명 위치는 도로 선분의 중간 정점을 대표점으로 쓰고, 같은 구역의 중복 명칭은 생략합니다.

## 전방 CCTV 도로 판별

- © OpenStreetMap contributors, ODbL 1.0. `scripts/export-forward-roads.py`는 `server/build-highways.py`가 만든 highways.sqlite에서 고속도로와 국도 중 방향이 확인된 도로의 연결 구간, 도로명, 좌표, 누적 거리를 추출해 `data/forward-roads`에 지역별로 저장합니다. 브라우저에서 해당 지역 도로와 GPS를 대조합니다.
- 35m 이내에서 진행 방향 차이가 45° 이내인 도로를 찾고 연결 구간이 모호하면 자동 재생을 보류합니다. 분기가 끊긴 곳, 양방향이 하나의 선으로 기록된 국도, 도로망에 없는 길은 전방 판별이 제한됩니다.
