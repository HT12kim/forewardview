# 앞길라이브

수정일 2026-12-30 12:39 KST

동승자가 2D 지도에서 앞쪽 정체 구간과 공개 교통 CCTV를 함께 확인하는 웹앱입니다. 기본 지도는 NAVER Maps이며, 클라이언트 ID가 없으면 OSM 기반 2D 지도를 사용합니다.

## 지도 위 CCTV 빠르게 보기

2D 지도를 움직이면 현재 화면에 들어온 공개 CCTV 중 화면 중심에 가까운 영상 최대 3개가 각 위치에서 무음으로 재생됩니다. 오른쪽 화살표를 누르고 위치 권한을 허용하면 파란 점이 새 GPS 좌표를 받을 때마다 이동합니다. 지도 중심은 최대 초당 한 번 따라갑니다. 지도를 직접 끌면 파란 점만 갱신되며 화살표로 다시 따라갈 수 있습니다. 위치 갱신 중지 버튼을 누르거나 앱이 백그라운드에 있으면 위치 수신을 중지합니다. CCTV 표시는 지도에 보이는 범위를 따릅니다. 넓은 범위에서는 지도를 확대하세요.

영상은 형광 연두색 점 오른쪽에 우선 배치하고 부드러운 곡선으로 연결합니다. 지도를 움직이면 곡선이 점과 영상 테두리를 따라 휘어집니다. 기기의 동작 줄이기 설정을 켜면 영상이 새 위치로 즉시 이동합니다. 화면 가장자리나 다른 영상, 조작 버튼이 가까우면 빈자리로 옮깁니다. ITS 도로명과 일치하는 공개 OSM 도로가 60m 이내에 있을 때 표시점을 도로에 맞춥니다. 다른 경우에는 ITS 원본 위치를 사용합니다.

붉은 반투명 부채꼴은 카메라별 **추정 촬영 방향**을 나타냅니다. 크기는 확대·축소와 관계없이 일정하며 실제 촬영 거리나 화각을 뜻하지 않습니다. 영상 위치는 다른 카메라의 부채꼴까지 고려해 조정합니다.

브라우저가 현재 재생 중인 영상에서 좌우 방면 자막을 따로 읽습니다. 우측통행 기준으로 오른쪽 지명은 그곳으로 가는 방향, 왼쪽 지명만 확인되면 그 반대 방향을 가리킵니다. 예를 들어 중부선 곤지암에서 오른쪽에 ‘남이’가 표시되면 남이분기점으로 이어지는 본선 방향을 표시합니다.

고속도로에서는 노선 양 끝의 방면 지명에 우선순위를 주고, 같은 노선의 일방통행 구간을 연결해 도시·읍·분기점·나들목까지의 순서를 확인합니다. 자막이 일부 뭉개지면 글자 모양과 화살표 위치를 함께 비교합니다. 국도는 노선 번호로 도로를 찾고 구간 주변의 방면 지명도 사용합니다. 순환 구간은 본선을 따라 거리가 짧은 쪽을 택합니다. 양쪽 자막은 두 번, 한쪽 자막은 세 번 연속 일치해야 반영하며 판독 후 약 8초마다 다시 확인합니다. 양쪽이 모순되거나 방향 구분이 어려우면 **방향 미확인**으로 표시합니다. 급커브, 카메라 회전, 화면과 자막의 불일치 등으로 오차가 생길 수 있습니다.

실시간 영상 아래에는 **방향 미확인**과 함께 ‘도로 미매칭’, ‘지명 판독 실패’, ‘영상 읽기 제한’, ‘방향 충돌’ 등 현재 확인이 어려운 이유가 나타납니다. 재생하지 않는 위치 마커에는 ‘방향 미확인’만 표시합니다. 방향 판독용 영상을 추가로 열지 않습니다.

고속도로와 국도 중 먼저 응답한 카메라 목록부터 재생합니다. 인접한 지도 이동에서는 조회 범위를 재사용하고, 화면 밖으로 이동한 영상은 연결을 해제합니다. 첫 화면이 뜨는 시간은 ITS와 영상 서버 응답, 통신 상태에 따라 달라집니다.

## 로컬 실행

Node.js 22.13 이상이 필요합니다.

```sh
npm ci
cp -n .env.example .env
npm run dev
```

[http://127.0.0.1:5173](http://127.0.0.1:5173)을 엽니다. API 서버는 기본적으로 8787번 포트에서 실행됩니다. 빌드 결과로 실행하려면 `npm run build` 후 `npm start`를 실행하고 [http://127.0.0.1:8787](http://127.0.0.1:8787)을 엽니다.

키 없이 로컬 OSM 2D 지도, 도시 및 좌표 검색, ITS 공식 성남 구간 시험 위치를 확인할 수 있습니다. 검색창에 `서울시청`, `전주시청` 또는 `37.56661, 126.97839`를 입력할 수 있습니다. 드래그로 이동하고 휠이나 두 손가락으로 확대·축소합니다.

## 화면 테마와 초기 축척

상단 달·해 버튼을 누르면 메뉴와 지도의 테마가 함께 바뀝니다. 처음에는 기기 설정을 따르고, 선택한 테마는 브라우저에 저장합니다. NAVER 기본 지도는 추가 키 없이 브라우저에서 배경과 지명의 색을 조정합니다. 교통혼잡도 색상을 구분할 수 있도록 채도가 높은 색을 유지합니다. CCTV 영상에는 필터를 적용하지 않습니다. 로컬 지도는 도로, 건물, 수역, 지명에 야간 색상을 사용합니다.

발행한 야간 스타일이 있으면 `VITE_NAVER_MAP_DARK_STYLE_ID`를 설정하고 다시 빌드하세요. 이 경우 NAVER 스타일을 우선합니다. [NAVER의 커스텀 스타일 안내](https://navermaps.github.io/maps.js.ncp/docs/tutorial-2-Style-Editor.html)에 따라 실시간 교통 레이어를 쓰려면 주간·야간 스타일 ID를 모두 비워 두세요.

서울시청을 중심으로 축척 막대가 500m인 2D 지도를 엽니다. 다른 지역은 상단 검색창에서 찾을 수 있습니다. 내 위치를 처음 불러오면 같은 배율로 이동하며, 이후 위치 갱신 중에는 사용자가 조정한 배율을 유지합니다.

## 외부에서 모바일로 접속

이 Mac과 휴대폰을 같은 Tailscale 네트워크에 연결합니다. 휴대폰 브라우저에서 Tailscale Serve가 출력한 HTTPS 주소를 엽니다. Mac에서 앞길라이브 서버와 Tailscale이 실행 중이어야 합니다.

```sh
npm run build
PORT=8790 npm start
```

서버가 실행 중인 상태에서 다른 터미널에서 연결을 설정합니다. 현재 Mac은 기본 HTTPS 포트를 다른 서비스에 사용하므로 앞길라이브는 8443을 사용합니다.

```sh
/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg --https=8443 http://127.0.0.1:8790
```

[Tailscale Serve 문서](https://tailscale.com/docs/reference/tailscale-cli/serve)

## 전국 지도

로컬 OSM 지도 오른쪽의 지구본 버튼으로 전국을 봅니다. 휠이나 두 손가락으로 축소한 뒤 드래그해도 됩니다. 광역 화면에서 지명을 누르면 해당 위치로 바로 확대합니다. 주요 도로와 해안선은 축척별 4단계로 단순화해 표시하며, 광역 화면에서는 CCTV 조회만 중지합니다. 상세 범위로 돌아오면 건물과 주변 CCTV를 다시 조회합니다.

상세 이동 시 브라우저가 마지막으로 받은 지도 응답의 식별자를 함께 전송합니다. 서버는 최근 24개 범위의 형상 번호와 순서만 메모리에 보관하며 겹치는 형상은 브라우저가 재사용합니다. 식별자가 만료되면 전체 범위를 다시 받습니다. 지도 응답은 브라우저에서 5분간 캐시할 수 있습니다.

`data/korea.sqlite`가 있으면 지도를 드래그하거나 확대할 때 서버가 화면 범위 안의 형상을 읽습니다. 검색창에 부산시청 좌표 `35.1796, 129.0756`를 입력하고 결과를 선택하면 멀리 떨어진 지역도 바로 확인할 수 있습니다. 축소하면 작은 건물과 골목을 생략하며 확대하면 세부 형상이 나타납니다.

이 컴퓨터에 생성된 전국 인덱스는 Git에서 제외합니다. 새 환경에서 설치하거나 데이터를 갱신하려면 [uv](https://docs.astral.sh/uv/)와 curl로 다음 명령을 한 번 실행한 뒤 서버를 재시작합니다. 변환 중에도 기존 파일은 계속 사용할 수 있습니다.

```sh
curl -fL --retry 2 https://download.geofabrik.de/asia/south-korea-latest.osm.pbf -o data/south-korea.osm.pbf
uv run --script server/build-map.py data/south-korea.osm.pbf
uv run --script server/build-overview.py data/south-korea.osm.pbf
uv run --script server/build-highways.py data/south-korea.osm.pbf
uv run --script server/build-water.py
uv run --script server/build-labels.py data/south-korea.osm.pbf
```

광역용 `data/overview.sqlite`, 고속도로·국도 방향용 `data/highways.sqlite`, 상세용 `data/korea.sqlite`는 서버에만 설치합니다. 방향 색인은 같은 원본으로 광역 색인을 생성한 다음 만듭니다. 이전 고속도로 전용 색인을 사용하는 경우 build-highways.py를 다시 실행하고 서버를 재시작하세요. 방향 색인이 없거나 노선이 매칭되지 않으면 기존 서울·부산·인천·강릉 자막과 도시 방위만 사용합니다. 기존 상세 인덱스와 동일한 PBF가 있다면 누락된 색인 변환 명령만 실행한 뒤 서버를 재시작하면 됩니다. 상세 인덱스가 없는 환경에서는 서울시청·전주시청 스냅샷과 선택적으로 설정한 Overpass를 사용합니다.

## 지명과 교통혼잡도

로컬 지도에서 **지명·장소명**을 켜면 확대 수준에 따라 행정동, 역, 주요 시설, 상점과 도로 이름이 추가됩니다. 지명은 `data/labels.sqlite`와 현재 영역의 OSM 형상에서 읽습니다.

1. [ITS 표준노드링크](https://www.its.go.kr/opendata/opendataList?service=nodelink)에서 전국 NODELINKDATA ZIP을 받아 아래 명령으로 서버에 `data/traffic.sqlite`를 만듭니다. 최신 표준 링크의 MOCT_LINK 원본 파일과 좌표계 정보가 필요합니다.
2. [ITS (신)교통소통정보](https://www.its.go.kr/opendata/opendataList?service=newTraffic)에서 인증키 승인 및 사용 권한을 확인합니다. 기본은 서버의 `ITS_API_KEY`이며 별도 키는 `ITS_TRAFFIC_KEY`로 지정합니다. 파일 또는 환경변수 변경 후 서버를 재시작합니다.
3. **교통혼잡도**를 켜면 로컬 지도에서 현재 화면의 구간별 통행속도를 3분마다 조회합니다. 요청 범위가 같으면 서버가 2분간 결과를 재사용합니다. 4005는 인증키 승인·권한 확인, 4001은 호출 한도 확인이 필요합니다. 두 오류는 3분간 재호출을 보류합니다. NAVER 2D는 자체 TrafficLayer를 사용합니다.

```sh
uv run --script server/build-traffic.py data/NODELINKDATA.zip
```

로컬 지도에서 구간별 통행속도(km/h)를 아래 앱 자체 기준으로 분류합니다. 회색은 미수신·미연결 또는 표시 범위 밖 도로입니다. 전국 화면은 고속도로·도시고속도로 위주이며 확대하면 국도, 특별·광역시도, 지방도까지 추가합니다. 지도가 축소되면 양방향 선이 겹칠 수 있습니다.

| 구분 | 초록 원활 | 주황 서행 | 빨강 정체 |
|---|---|---|---|
| 고속도로 | 80 이상 | 40 이상 80 미만 | 40 미만 |
| 도시고속도로 | 60 이상 | 30 이상 60 미만 | 30 미만 |
| 그 외 주요 도로 | 30 이상 | 15 이상 30 미만 | 15 미만 |

## Netlify 배포

Netlify에 이 저장소를 연결하면 `netlify.toml`에서 빌드 명령과 배포 폴더를 읽습니다. Netlify Functions가 같은 사이트의 `/api/*` 요청을 처리합니다. 기존 사이트에 경로를 전부 `/index.html`로 보내는 강제 리디렉션을 추가했다면 `/api/*`에는 적용하지 마세요.

1. 전국 기본 지도를 사용하려면 Netlify의 **Environment variables**에서 `VITE_NAVER_MAP_CLIENT_ID`를 **Builds** 범위에 추가합니다. NAVER Cloud Maps의 허용 웹 서비스 URL에도 실제 Netlify 사이트 주소를 등록합니다. 네이버 교통 레이어를 사용할 때는 지도 스타일 ID를 비워 둡니다.
2. 실제 CCTV 목록을 사용하려면 `ITS_API_KEY`를 **Functions** 범위에 추가합니다. 제공기관에서 웹 재생을 허용한 피드는 `ITS_EMBED_ENABLED=true`를 같은 범위에 추가합니다. ITS 키 이름에 `VITE_`를 붙이지 마세요.
3. 사이트를 다시 배포한 뒤 사이트 주소 끝에 `/api/config`를 붙여 엽니다. HTTP 200과 JSON 응답이 보여야 하며, ITS 키와 재생 설정을 넣었으면 `cctv`와 `embed`가 모두 `true`로 표시됩니다. 이 값은 설정 여부이며 실제 키의 승인 여부는 CCTV 조회 결과에서 확인합니다.

Git에 포함된 서울·전주 스냅샷만 Functions에 들어갑니다. 전국 SQLite 파일 없이 NAVER 키를 설정하지 않으면 로컬 지도는 스냅샷 지역으로 제한됩니다. 로컬 ITS 혼잡도 표시와 노선 기반 CCTV 방향 보정에 사용하는 별도 색인도 기본 배포에는 포함되지 않습니다.

### CCTV 목록 전용 백엔드

Netlify에서 ITS에 직접 연결할 수 없는 경우 ITS 조회가 되는 호스트에서 다음 서버를 실행합니다.

```sh
node --env-file=.env --import tsx server/cctv-bridge-server.ts
```

이 서버는 기본적으로 `127.0.0.1:8791`에서 인증된 `GET /api/cctv` 요청만 받습니다. HTTPS 터널로 이 포트만 연결한 뒤 Netlify의 Functions 환경 변수 `ITS_CCTV_BRIDGE_URL`에 터널의 HTTPS 주소를 등록하고 재배포합니다. 두 서버는 같은 `ITS_API_KEY`를 사용합니다. 영상은 기존과 같이 브라우저에서 제공기관 주소로 재생합니다. 백엔드 호스트와 터널이 실행 중이어야 목록을 조회할 수 있습니다.

### Mac 자동 연결 옵션

`forwardview.netlify.app`에서 고정 주소 `ITS_CCTV_BRIDGE_URL`을 비워 두면 Netlify Blobs에서 Mac이 등록한 임시 주소를 읽습니다. 등록된 주소가 없거나 15분 이상 갱신되지 않으면 연결 오류가 표시됩니다. 기존 고정 주소를 설정하면 해당 주소가 우선합니다.

- Cloudflare Quick Tunnel을 사용하면 임시 공개 주소가 생기며 Cloudflare가 조회 영역과 응답을 처리합니다. 시험용 연결이므로 가용성이 보장되지 않습니다. 운영 전 이 경로 사용 여부를 확인하세요.
- Mac에 Homebrew의 cloudflared와 Node.js, Python 3이 필요합니다. 프로젝트에서 `npm ci` 후 `bash scripts/install-cctv-mac.sh`를 실행하면 로그인 시 자동 시작됩니다. 설치 시 사용자 전용 Application Support에 실행 파일, ITS 설정과 로컬 도로 색인을 복사합니다. 키나 코드 변경 시 다시 설치합니다.
- Mac이 로그인 상태로 깨어 있어야 합니다. 전용 서버는 127.0.0.1:8792에서 30초 이내의 서명된 CCTV 목록 요청만 처리합니다. 임시 주소의 DNS 등록에는 수 분이 걸릴 수 있어 최초 연결은 최대 30분까지 기다립니다. 연결 주소는 5분마다 갱신하며 영상은 브라우저가 직접 재생합니다.
- 상태 확인은 `launchctl print gui/$(id -u)/app.forwardview.cctv`, 중지는 `launchctl bootout gui/$(id -u)/app.forwardview.cctv`입니다. 다음 로그인에서도 중지하려면 ~/Library/LaunchAgents/app.forwardview.cctv.plist를 제거하세요.

## API 설정

| 기능 | 발급 및 설정 |
| --- | --- |
| NAVER 2D 지도 | [NAVER Cloud Console](https://console.ncloud.com/)의 **Application Services → Maps → Application**에서 **Dynamic Map**을 활성화합니다. 클라이언트 ID를 `VITE_NAVER_MAP_CLIENT_ID`에 입력하고 [공식 SDK 가이드](https://navermaps.github.io/maps.js.ncp/docs/tutorial-1-Getting-Client-ID.html)에 따라 허용 웹 서비스 URL에 실제 접속 주소를 등록합니다. 로컬 개발과 빌드 실행에 각각 사용하는 주소를 등록합니다. |
| NAVER 흑백 2D 스타일 | [Style Editor](https://style-editor.map.naver.com/)에서 흑백 스타일을 발행한 후 My Style ID를 `VITE_NAVER_MAP_STYLE_ID`에 입력합니다. 발행 ID가 있으면 공식 GL 서브 모듈을 사용합니다. |
| 주소 검색과 좌표→주소 | Maps 애플리케이션에 **Geocoding**, **Reverse Geocoding**을 추가하고 `NAVER_MAP_CLIENT_ID`, `NAVER_MAP_CLIENT_SECRET`을 입력합니다. |
| 장소 검색 | [NAVER API HUB](https://api.ncloud-docs.com/docs/en/naver-api-hub-overview)에서 지역 검색 애플리케이션을 등록하고 `NAVER_SEARCH_CLIENT_ID`, `NAVER_SEARCH_CLIENT_SECRET`을 입력합니다. |
| ITS 공개 교통 CCTV | [국가교통정보센터 Open API](https://www.its.go.kr/opendata/opendataList?service=cctv)에 가입하고 CCTV 활용 신청 후 발급한 공개키를 `ITS_API_KEY`에 입력합니다. `ITS_ROAD_TYPES=its`는 국도, `ex,its`는 고속도로와 국도를 조회합니다. `ITS_CCTV_TYPE`은 1(HLS), 2(동영상 파일), 3(정지 영상) 또는 4(HTTPS HLS, 기본), 5(HTTPS MP4) 중 선택합니다. 제공기관의 해당 피드 임베드 조건을 확인한 뒤 `ITS_EMBED_ENABLED=true`로 설정합니다. |
| 전국 인덱스 미설치 시 추가 지역 | `OVERPASS_URL`에 자체 운영 또는 이 용도로 승인받은 Overpass 인터프리터 URL을 입력합니다. 내장 영역을 벗어나면 현재 뷰의 범위를 조회합니다. |

환경변수 변경 후 개발 서버를 재시작합니다. 배포용 `VITE_` 값은 빌드 시 적용되므로 값을 바꿀 때 다시 빌드합니다. 실제 인증키는 `.env`에만 입력합니다.

### 교통 CCTV 활성화

1. [국가교통정보센터](https://www.its.go.kr/user/login)에 로그인하고 **오픈데이터 → 오픈데이터 목록 → CCTV 화상자료 → 인증키 신청**에서 사용 목적을 입력합니다.
2. 승인 후 받은 키를 프로젝트 루트의 `.env`에 `ITS_API_KEY`로 저장합니다. 국도와 고속도로를 함께 조회하는 기본 설정은 `ITS_ROAD_TYPES=ex,its`입니다. `ITS_CCTV_TYPE=4`는 HTTPS HLS를 요청합니다.
3. 신청 조건상 웹앱 내 재생이 허용되면 `ITS_EMBED_ENABLED=true`로 저장합니다. 기본값은 공식 영상 링크만 제공합니다.
4. 서버 재시작 후 교통 CCTV 레이어를 켜고 국도나 고속도로 주변으로 이동합니다. 목록을 누르거나 마커를 선택합니다. 위치 목록은 화면을 이동하거나 3분이 지나면 갱신됩니다. 동일 범위의 요청은 30초간 서버에서 재사용합니다. ITS 월간 한도 초과 시 서버는 15분 동안 추가 조회를 보류합니다.

인증키가 없을 때 **성남 구간 공식 시험 조회**를 누르면 공개 시험 응답에서 성남 구간에 포함된 실제 설치 위치만 표시합니다. 시험 응답의 영상 주소는 재생에 사용하지 않습니다. 시·군도와 지방도 등은 ITS 제공 대상에서 제외됩니다.

ITS는 요청 영역 안에 포함된 공개 카메라만 표시합니다. 서울시청 주변의 목록은 발급받은 키의 응답과 국도·고속도로 범위에 따라 달라집니다. 앱은 카메라 위치와 제공기관 링크를 표시하고 허용된 영상은 브라우저에서 직접 재생합니다. 영상 서버의 CORS, HTTP 전용 URL 또는 토큰 만료로 재생에 실패하면 상세 패널에서 실패 사유와 제공기관 링크를 확인할 수 있습니다.

### 지도 위 CCTV 자동 재생

영상 임베드와 교통 CCTV 레이어를 켜고 지도를 이동하면 화면 중심에 가까운 공개 영상 최대 3곳을 해당 위치에 무음으로 재생합니다. 영상을 누르면 상세 화면에서 크게 볼 수 있습니다. 화면 밖으로 나간 자동 재생 영상은 종료합니다. 지도 자동 재생을 중지하려면 **레이어·CCTV → CCTV 자동 재생**을 끕니다. 이 설정은 현재 브라우저에 저장됩니다.

상세 영상을 열면 지도 위에는 다른 카메라를 최대 2곳까지 재생합니다. 영상 주소가 없거나 HTTPS에서 차단되는 카메라는 기존 마커로 남습니다. 영상 연결 실패 시에는 아이콘을 눌러 오류 원인과 제공기관 링크를 확인할 수 있습니다.

## 검증

```sh
npm test
npx playwright install chromium
npm run test:browser
```

[브라우저 테스트 결과](docs/browser-testing.md) · [데이터 출처 및 이용 조건](docs/data-sources.md)
