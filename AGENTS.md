# 앞길라이브 작업 지침

## Project Context

도시 위치·도로 형상·CCTV는 각각 별도 제공기관에서 온다. 앱의 공통 위치는 WGS84 경도·위도 순서다. 전체 구조와 데이터별 적용 조건은 [README](README.md)와 [데이터 출처](docs/data-sources.md)를 참조한다.

## Operational Commands

| 작업 | 명령 |
| --- | --- |
| 로컬 실행 | `npm run dev` |
| 타입·번들 확인 | `npm run build` |
| 데이터 계약 확인 | `npm test` |
| 사용자 흐름 확인 | `npm run test:browser` |
| 빌드 결과 실행 | `npm start` |

## Golden Rules

1. API 장애, 빈 응답, 키 미설정 및 데모 상태를 각각 식별할 수 있어야 한다. 실패를 데모로 자동 대체하지 않는다.
2. NAVER와 로컬 2D 지도에서 위치를 교환할 때 위경도 순서, 배율, 렌더 좌표 변환의 기준을 확인한다. 도시를 추가할 때 투영 왕복과 두 보기의 선택 동작을 검증한다.
3. 제공기관 추가나 영상 재사용 방식의 변경 시 공개 범위와 이용 근거를 확인한다. 외부 공개 배포는 사용자 승인 후 진행한다.
4. 작업 지침은 실제 의사결정 규칙에 한정한다. 실행 방법, 발급 절차 및 라이선스 근거는 기존 문서를 갱신한다.

## Standards & References

- 공통 계약은 [shared/model.ts](shared/model.ts), 로컬 좌표계 변환은 [shared/geo.ts](shared/geo.ts)를 기준으로 삼는다.
- 연동 변경은 [브라우저 검증 기록](docs/browser-testing.md)에 실제 제공기관 검증, 로컬 테스트 및 미검증 항목을 기록한다.

## Context Map

| 작업 범위 | 위임 지침 |
| --- | --- |
| Leaflet·NAVER 지도·상태 및 재생 UI | [src/AGENTS.md](src/AGENTS.md) |
| 제공기관 연동·공간정보 정규화 | [server/AGENTS.md](server/AGENTS.md) |
