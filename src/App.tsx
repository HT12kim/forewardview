import { Moon, Sun, Activity, Building2, Camera as CameraIcon, ChevronRight, Compass, Droplets, Globe2,
  Layers3, MapPin, Minus, PanelsTopLeft, Plus, Navigation, Search, Tally3, Video, X } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { areas, cameraPortal, contains, detailBounds, initialView, type Area, type Bounds, type Camera, type CameraData, type CameraView, type Config,
  trafficColors, type Traffic, type Feature, type Layers, type Place, type Position } from '../shared/model';
import { clampZoom, gpsFollowCenter, mapOffsetPosition, mapPositionOffset, mapWindow, metersPerPixel, rotateMapOffset } from '../shared/geo';
import { clusterCameras, type CameraGroup } from './cameras';
import type { MapAction } from '../shared/model';
import InstallApp from './InstallApp';
import Player, {warmHls} from './Player';
import {cctvWindow} from './cctvWindow';
import NaverMap, { mapConfigured } from './NaverMap';
import { MapVideos, useMapVideos } from './MapVideos';
import {useLiveLocation} from './useLiveLocation';
import {RotatingLabels} from './RotatingLabels';
import {useForwardCameras} from './useForwardCameras';
import {useSmoothHeading} from './useSmoothHeading';
import {useCompass} from './useCompass';
import { fetchCameras, request, useRegion, useMapRegion } from './useRegion';

const LocalMap = lazy(() => import('./LocalMap'));
const dataLayers = [
  { id: 'traffic', name: '교통혼잡도', icon: Activity },
  { id: 'labels', name: '지명·장소명', icon: MapPin },
  { id: 'cctv', name: '교통 CCTV', icon: CameraIcon },
  { id: 'buildings', name: '건물', icon: Building2 },
  { id: 'roads', name: '도로', icon: Tally3 },
  { id: 'water', name: '하천·수역', icon: Droplets },
] satisfies { id: keyof Layers; name: string; icon: typeof CameraIcon }[];

type Selection = { type: 'camera'; camera: Camera } | { type: 'building'; feature: Feature } | { type: 'point'; position: Position; name?: string };
const formatTime = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const EMPTY_FEATURES: Feature[] = [];
const EMPTY_CAMERAS: Camera[] = [];

export default function App() {
  const [area, setArea] = useState<Area>(areas[0]);
  const [view, setView] = useState<CameraView>(initialView);
  const [extent, setExtent] = useState<{ area: Area; bounds: Bounds }>();
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const localMap = !mapConfigured;
  const [dark,setDark] = useState(() => {
    try {
      const saved = localStorage.getItem('cityscope.theme');
      if (saved) return saved === 'dark';
    } catch { /* Storage may be blocked in private browsing. */ }
    return matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark ? '#161f2c' : '#f5f6f8');
  },[dark]);
  function toggleTheme() {
    setDark(!dark);
    try { localStorage.setItem('cityscope.theme',dark ? 'light' : 'dark'); } catch { /* Session only. */ }
  }
  const [layers, setLayers] = useState<Layers>({ traffic:true, labels:true, buildings: true, roads: true, water: true, cctv: true });
  const [config, setConfig] = useState<Config>();
  const [configError, setConfigError] = useState('');
  const [trial, setTrial] = useState<CameraData>();
  const [trialStatus, setTrialStatus] = useState('');
  const trialRequest = useRef<AbortController | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState<Selection>();
  const [mobilePanel, setMobilePanel] = useState<'layers' | 'detail' | null>(null);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const screen = window.matchMedia('(max-width: 900px)');
    const resize = () => setCompact(screen.matches);
    screen.addEventListener('change', resize);
    return () => screen.removeEventListener('change', resize);
  }, []);
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'place' | 'address'>('place');
  const [search, setSearch] = useState<{ places: Place[]; note?: string; active: boolean }>({ places: [], active: false });
  const searchRequest = useRef<AbortController | null>(null);
  const [address, setAddress] = useState('');
  const [action, setAction] = useState<MapAction>();
  const position = selection?.type === 'point' ? selection.position : selection?.type === 'camera' ? selection.camera.position
    : selection?.type === 'building' ? featurePosition(selection.feature) : undefined;
  const selectedCamera = selection?.type === 'camera' ? selection.camera : undefined;

  useEffect(() => {
    const controller = new AbortController();
    request<Config>('/api/config', controller.signal).then(result => {
      setConfig(result);
    }).catch(error => { if (!controller.signal.aborted) setConfigError(error.message); });
    return () => { controller.abort(); searchRequest.current?.abort(); trialRequest.current?.abort(); };
  }, []);

  const previewHost = useRef<HTMLDivElement>(null);
  const [autoplay,setAutoplay] = useState(()=>{
    try { return localStorage.getItem('cityscope.mapVideos')!=='off'; } catch { return true; }
  });
  const canPreview = !!(config?.cctv && config.embed && layers.cctv && !trial);
  function changeAutoplay(value:boolean) {
    setAutoplay(value);
    try { localStorage.setItem('cityscope.mapVideos',value?'on':'off'); } catch { /* Session only */ }
  }
  useEffect(() => {
    if (canPreview && autoplay && pageVisible) warmHls();
  }, [canPreview, autoplay, pageVisible]);
  const mapStage = useRef<HTMLElement>(null);
  const [mapSize, setMapSize] = useState({width:0,height:0});
  const [trackingFix, setTrackingFix] = useState<{point:Position; heading?:number}>();
  const lastMapPointer = useRef<Position | undefined>(undefined);
  useEffect(() => {
    const element = mapStage.current!;
    const measure = () => setMapSize({width:element.clientWidth,height:element.clientHeight});
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const liveLocation = useLiveLocation(pageVisible, (fix, initial) => {
    setTrackingFix(fix);
    if (initial) setView(current => ({...current, zoom:initialView.zoom}));
  });
  const tracking = liveLocation.following && liveLocation.position && trackingFix;
  const compass = useCompass(pageVisible && liveLocation.following);
  const requestedCourse = compass.heading ?? (tracking ? tracking.heading : undefined);
  const [rotationReady, setRotationReady] = useState(false);
  const useUprightLabels = mapConfigured && requestedCourse !== undefined;
  const course = useSmoothHeading(!mapConfigured || rotationReady ? requestedCourse : undefined);
  const heading = course ?? 0;
  // A drag pauses tracking. Resizing the SDK mid-gesture would shift the map.
  const expanded = course !== undefined || Boolean(liveLocation.position);
  const {width:mapWidth,height:mapHeight} = mapSize;
  const trackingView = useMemo(() => tracking
    ? { center:gpsFollowCenter(tracking.point, view.zoom, mapHeight, heading), zoom:view.zoom }
    : undefined, [tracking, view.zoom, mapHeight, heading]);
  const mapView = trackingView ?? view;
  const compassOn = liveLocation.following && compass.enabled;
  const compassTitle = compassOn ? '나침반 끄기' : '나침반 켜기';
  const locationStatus = liveLocation.message || (liveLocation.following && compass.message);
  const bounds = useMemo<Bounds | undefined>(() => {
    if (!expanded || !mapWidth || !mapHeight) return extent?.area === area ? extent.bounds : undefined;
    const corners = [-1,1].flatMap(x => [-1,1].map(y => mapOffsetPosition(mapView,
      rotateMapOffset([x * mapWidth / 2,y * mapHeight / 2], heading))));
    return [Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),
      Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
  }, [extent, area, expanded, heading, mapWidth, mapHeight, mapView]);
  const region = bounds && mapWindow(bounds);
  const wide = !!region?.wide && localMap;
  const cctvBounds = bounds && cctvWindow(bounds);
  const pauseCctv = !pageVisible || !cctvBounds;
  const geometry = useMapRegion(wide ? 'overview' : 'geometry', region?.bounds, localMap);
  const mapFeatures = useMemo(() => {
    const data = geometry.data;
    if (!data) return EMPTY_FEATURES;
    return data.surfaces?.length ? data.features.concat(data.surfaces) : data.features;
  }, [geometry.data]);
  const [trafficTick, setTrafficTick] = useState(0);
  const showFlow = pageVisible && !mapConfigured && layers.traffic;
  const flow = useRegion<Traffic>('traffic', region?.bounds, showFlow && !!config?.traffic, trafficTick);
  useEffect(() => {
    if (!showFlow) return;
    const tick = () => { if (!document.hidden) setTrafficTick(t => t+1); };
    const timer = window.setInterval(tick, 180000);
    document.addEventListener('visibilitychange',tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange',tick); };
  },[showFlow]);
  const flowError = config && !config.traffic ? 'ITS 소통정보 키 미설정' : flow.error;
  const cctv = useRegion<CameraData>('cctv', cctvBounds, Boolean(config?.cctv) && layers.cctv && !pauseCctv, refresh, fetchCameras);
  useEffect(() => {
    if (pauseCctv || !config?.cctv || !layers.cctv || cctv.errorCode === 'ITS_QUOTA') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setRefresh(current => current + 1);
    }, 180_000);
    return () => clearInterval(timer);
  }, [config?.cctv, layers.cctv, cctv.errorCode, pauseCctv]);

  useEffect(() => {
    const feed = cctv.data;
    if (!feed) return;
    setSelection(previous => {
      if (previous?.type !== 'camera') return previous;
      const camera = feed.cameras.find(item => item.id === previous.camera.id);
      return camera ? { type: 'camera', camera } : previous;
    });
  }, [cctv.data]);
  const cameras = useMemo(() => {
    const candidates = cctv.data?.cameras ?? trial?.cameras ?? EMPTY_CAMERAS;
    if (!bounds) return candidates;
    return candidates.filter(camera => {
      const point = camera.roadPosition ?? camera.position;
      if (!contains(bounds,point)) return false;
      if (!heading) return true;
      const [x,y] = rotateMapOffset(mapPositionOffset(mapView,point),-heading);
      return Math.abs(x) <= mapWidth / 2 && Math.abs(y) <= mapHeight / 2;
    });
  }, [bounds, trial, cctv.data, heading, mapView, mapWidth, mapHeight]);
  const previewEnabled = canPreview && autoplay && !pauseCctv;
  const followRoad = liveLocation.following && previewEnabled;
  const forward = useForwardCameras(followRoad ? liveLocation.position : undefined,
    trackingFix?.heading ?? compass.heading, cctv.data?.cameras ?? EMPTY_CAMERAS);
  const forwardVisible = useMemo(() => forward.feeds?.filter(camera=>cameras.includes(camera)) ?? EMPTY_CAMERAS,
    [forward.feeds, cameras]);
  const previewStatus = followRoad
    ? forward.notice || (forwardVisible.length ? 'ITS 목록 수신' : '화면 내 전방 CCTV 없음')
    : 'ITS 목록 수신';
  const cctvStatus = configError || (!layers.cctv ? 'CCTV 꺼짐' : trial ? 'ITS 시험 응답'
    : !config ? '연결 확인 중' : !config.cctv ? 'ITS 키 미설정'
    : bounds && !cctvBounds ? '확대하면 CCTV 조회' : cctv.errorCode === 'ITS_QUOTA' ? 'ITS 월간 한도 초과' : cctv.error ? 'ITS 조회 오류' : cctv.loading ? 'ITS 갱신 중' : cctv.data?.warning || (cctv.data ? previewStatus : 'ITS 대기 중'));

  const updateBounds = useCallback((next: Bounds) => {
    setExtent(previous => previous?.area === area
      && next.every((coordinate, i) => Math.abs(previous.bounds[i] - coordinate) < 1e-8)
      ? previous : { area, bounds: next });
  }, [area]);
  const updateView = useCallback((next: CameraView) => {
    setView(previous => Math.abs(previous.center[0] - next.center[0]) < 1e-8 && Math.abs(previous.center[1] - next.center[1]) < 1e-8
      && Math.abs(previous.zoom - next.zoom) < 0.001 ? previous : next);
  }, []);
  const command = (type: MapAction['type']) => setAction(previous => ({ id: (previous?.id ?? 0) + 1, type }));

  function closeSearch() {
    searchRequest.current?.abort();
    setSearch({ places: [], active: false });
  }

  function selectCamera(camera: Camera) {
    liveLocation.pause();
    setSelection({ type: 'camera', camera });
    setView(current => ({ center: camera.roadPosition ?? camera.position, zoom: Math.max(current.zoom, 16.25) }));
    setMobilePanel('detail');
  }

  function onCamera(group: CameraGroup) {
    if (group.cameras.length === 1) selectCamera(group.cameras[0]);
    else setView({ center: group.position, zoom: clampZoom(view.zoom + 1) });
  }

  function selectBuilding(feature: Feature) {
    setSelection({ type: 'building', feature });
    setMobilePanel('detail');
  }

  function selectPoint(point: Position, name?: string) {
    setSelection({ type: 'point', position: point, name });
    setMobilePanel('detail');
  }

  function selectPlace(place: Place) {
    liveLocation.pause();
    const closest = [...areas].sort((a, b) => distance(a.center, place.position) - distance(b.center, place.position))[0];
    if (closest !== area) {
      setArea(closest);
      setAction(undefined);
    }
    setView({ center: place.position, zoom: 17 });
    selectPoint(place.position, place.name);
  }

  useEffect(() => {
    setAddress('');
    if (!config?.geocode || !position) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request<{ address: string }>(`/api/reverse?position=${position.join(',')}`, controller.signal)
        .then(result => setAddress(result.address || '등록된 주소 없음'))
        .catch(error => { if (!controller.signal.aborted) setAddress(error.message); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [config?.geocode, position?.[0], position?.[1]]);

  async function submitSearch(event: FormEvent) {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setMobilePanel('layers');
    const parts = term.split(',').map(value => Number(value.trim()));
    if (parts.length === 2 && parts[0] >= 32 && parts[0] <= 40 && parts[1] >= 123 && parts[1] <= 133) {
      setSearch({ active: true, places: [{ name: term, address: 'WGS84 위도, 경도', position: [parts[1], parts[0]] }] });
      return;
    }
    const local = areas.filter(item => `${item.name} ${item.district}`.replaceAll(' ', '').includes(term.replaceAll(' ', '')))
      .map(item => ({ name: item.name, address: item.district, position: item.center }));
    if (!(searchMode === 'address' ? config?.geocode : config?.places)) {
      setSearch({ places: local, active: true, note: 'NAVER 검색 키 미설정 · 기본 지역과 위도, 경도 검색 가능' });
      return;
    }
    setSearch({ places: [], active: true, note: '검색 중…' });
    try {
      const result = await request<{ places: Place[] }>(`/api/search?${new URLSearchParams({ q: term, mode: searchMode })}`, controller.signal);
      if (!controller.signal.aborted) setSearch({ places: result.places, active: true });
    } catch (error) {
      if (!controller.signal.aborted) setSearch({ places: local, active: true, note: (error as Error).message });
    }
  }

  function toggleLayer(id: keyof Layers) {
    setLayers(current => ({ ...current, [id]: !current[id] }));
    if (id === 'cctv') {
      trialRequest.current?.abort();
      setTrialStatus('');
      if (selectedCamera) setSelection(undefined);
    }
    if (id === 'buildings' && selection?.type === 'building') setSelection(undefined);
  }

  async function testSource() {
    const controller = new AbortController();
    trialRequest.current?.abort();
    trialRequest.current = controller;
    setTrialStatus('시험 조회 중');
    try {
      const feed = await request<CameraData>('/api/cctv/trial', controller.signal);
      if (controller.signal.aborted) return;
      const camera = feed.cameras[0];
      if (!camera) {
        setTrialStatus('성남 구간의 시험 응답이 없습니다.');
        return;
      }
      setTrial(feed);
      setTrialStatus('');
      setArea(areas[0]);
      setAction(undefined);
      selectCamera(camera);
    } catch (error) {
      if (!controller.signal.aborted) setTrialStatus((error as Error).message);
    }
  }

  const stamp = cctv.data?.updatedAt ? formatTime.format(new Date(cctv.data.updatedAt)) : null;
  const mapStamp = geometry.data?.updatedAt ? formatTime.format(new Date(geometry.data.updatedAt)) : null;
  const scaleMeters = metersPerPixel(view) * 90;
  const unit = 10 ** Math.floor(Math.log10(scaleMeters));
  const scale = unit * (scaleMeters >= unit*5 ? 5 : scaleMeters >= unit*2 ? 2 : 1);
  const panelOpen = !compact || mobilePanel === 'detail';
  const previews = useMapVideos(followRoad ? forwardVisible : cameras, followRoad ? undefined : mapView.center, previewEnabled,
    panelOpen ? selectedCamera : undefined);
  const groups = useMemo(() => layers.cctv ? clusterCameras(cameras.filter(c=>!previews.includes(c)), mapView, selectedCamera?.id) : [],
    [layers.cctv, cameras, previews, mapView, selectedCamera?.id]);
  const mapProps = {
    previewHost,previews,heading,
    currentLocation:liveLocation.position, onDragStart:liveLocation.pause,
    pin:selection?.type==='point'?position:undefined,
    view:mapView, groups,
    action, onView:updateView, onBounds:updateBounds, onCamera,
    onPoint:(point:Position) => {
      const pixel = lastMapPointer.current;
      lastMapPointer.current = undefined;
      selectPoint(heading && pixel ? mapOffsetPosition(mapView,rotateMapOffset(pixel,heading)) : point);
    },
  };
  const frameSize = Math.ceil(Math.hypot(mapWidth,mapHeight)) + 2;
  const rotationStyle = expanded ? {
    '--map-angle': `${-heading}deg`,
    '--map-frame-size': `${frameSize}px`,
    '--map-frame-bottom': `${(frameSize - mapHeight) / 2}px`,
    '--map-frame-side': `${(frameSize - mapWidth) / 2}px`,
  } as CSSProperties : undefined;
  const mapNotice = geometry.error || (geometry.loading ? '지도 불러오는 중'
    : geometry.data?.limited ? '표시 영역 일부에만 OSM 스냅샷이 있습니다.'
    : geometry.data?.overview ? (mapFeatures.length || geometry.data.overview.lines.some(lines => lines.length) ? '' : '이 범위에 표시할 주요 도로가 없습니다. 확대해 보세요.')
    : geometry.data && !mapFeatures.length ? '이 영역에 표시할 OSM 데이터가 없습니다.' : '');
  const connected = Boolean(cctv.data) && !cctv.error && layers.cctv;

  return <div className="shell" data-theme={dark ? "dark" : "light"}
    data-netlify-host={location.hostname.endsWith('.netlify.app')}>
    <header className="top-bar">
      <div className="brand"><img className="brand-icon" src="/icons/aheadcam-192.png" alt="" />
        <span>AheadCam</span>
      </div>
      <form className="search-box" onSubmit={submitSearch}>
        <Search size={17} />
        <input aria-label="주소 또는 장소 검색" placeholder="주소 또는 장소 검색" value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="검색 유형" value={searchMode} onChange={event => setSearchMode(event.target.value as typeof searchMode)}>
          <option value="place">장소</option><option value="address">주소</option>
        </select>
        <button className="search-submit" type="submit" aria-label="검색"><ChevronRight size={17} /></button>
      </form>
      <div className="top-actions">
        <InstallApp />
        <button className="theme-button utility" type="button" onClick={toggleTheme} aria-label="다크 모드"
          aria-pressed={dark} title={dark ? '라이트 모드로 전환' : '다크 모드로 전환'}>
          {dark ? <Sun size={17}/> : <Moon size={17}/>}
        </button>
      </div>
    </header>

    <main className="workspace">
      <aside className={`sidebar left-panel ${mobilePanel === 'layers' ? 'mobile-open' : ''}`} aria-label="지도 레이어 및 CCTV 목록">
        <div className="section-heading"><Layers3 size={18} /><h2>지도 레이어</h2>
          <button className="icon-button mobile-close" onClick={() => setMobilePanel(null)} aria-label="레이어 닫기"><X size={17} /></button>
        </div>
        <div className="layer-list">
          {dataLayers.filter(({id})=>localMap || !['buildings','roads','water','labels'].includes(id)).map(({ id, name, icon: Icon }) => <label className="layer-row" key={id}>
            <span className={`layer-icon ${id === 'cctv' ? 'layer-blue' : ''}`}><Icon size={17} /></span><span>{name}</span>
            <input type="checkbox" checked={layers[id]} onChange={() => toggleLayer(id)} />
            <span className="switch" aria-hidden="true" />
          </label>)}
          <label className="layer-row">
            <span className="layer-icon"><Navigation size={17}/></span><span>내 위치 갱신</span>
            <input type="checkbox" checked={liveLocation.enabled}
              onChange={event => event.target.checked ? liveLocation.start() : liveLocation.stop()} />
            <span className="switch" aria-hidden="true"/>
          </label>
          {canPreview && <label className="layer-row">
            <span className="layer-icon"><Video size={17}/></span><span>CCTV 자동 재생</span>
            <input type="checkbox" checked={autoplay} onChange={e=>changeAutoplay(e.target.checked)}/>
            <span className="switch" aria-hidden="true"/>
          </label>}
          {showFlow && <div className="flow-info">
            <div className="flow-key">{['원활','서행','정체'].map((name,i) =>
              <span key={name}><i style={{background:trafficColors[i]}}/>{name}</span>)}<span>회색 · 정보 없음</span></div>
            <div role="status">{flowError || (flow.loading ? 'ITS 소통정보 조회 중' : flow.data?.updatedAt ?
              `ITS ${formatTime.format(new Date(flow.data.updatedAt))} KST${flow.data.partial ? ' · 일부 구간' : ''}` :
              '현재 영역에 연결된 소통정보 없음')}</div>
          </div>}
        </div>

        {search.active ? <div className="side-results">
          <div className="section-heading subsection"><Search size={17} /><h2>검색 결과</h2>
            <button className="icon-button" onClick={closeSearch} aria-label="검색 결과 닫기"><X size={16} /></button>
          </div>
          {search.note && <p className="muted small" role="status">{search.note}</p>}
          {!search.places.length && !search.note && <p className="muted small">검색 결과가 없습니다.</p>}
          {search.places.map((place, index) => <div className="place-result" key={`${place.name}-${index}`}>
            <button className="list-item" onClick={() => selectPlace(place)}><MapPin size={17} />
              <span><strong>{place.name}</strong><small>{place.address}</small></span><ChevronRight size={15} />
            </button>
            {place.link && <a className="small place-source" href={place.link} target="_blank" rel="noreferrer">NAVER 검색 원본</a>}
          </div>)}
        </div> : <div className="side-results">
          <div className="section-heading subsection"><Video size={18} /><h2>교통 CCTV</h2>
            <span className="counter">{layers.cctv ? cameras.length : 0}</span>
          </div>
          <div className="camera-source"><span className={`status-dot ${connected ? 'green' : ''}`} />{cctvStatus}
            {config?.cctv && layers.cctv && !pauseCctv && <button onClick={() => setRefresh(value => value + 1)} disabled={cctv.loading}>새로고침</button>}
          </div>
          {config && !config.cctv && layers.cctv && <div className="small muted">
            <p>국도·고속도로 조회에는 ITS 인증키가 필요합니다.</p>
            <a className="external-button" href="https://www.its.go.kr/opendata/opendataList?service=cctv" target="_blank" rel="noreferrer">ITS 인증키 신청</a>
            <button className="link-button" type="button" disabled={trialStatus === '시험 조회 중'} onClick={testSource}>성남 구간 공식 시험 조회</button>
            <p role="status">{trialStatus || '시험 조회는 위치만 표시합니다.'}</p>
          </div>}
          {layers.cctv && cctv.error && <p className="muted small" role="alert">{cctv.error}
            {cctv.errorCode === 'ITS_QUOTA'
              ? <a className="link-button" href="https://www.its.go.kr/user/login" target="_blank" rel="noreferrer">ITS 로그인</a>
              : <button className="link-button" onClick={() => setRefresh(value => value + 1)}>다시 조회</button>}</p>}
          {layers.cctv && !cameras.length && cctv.data && !cctv.data.warning && !cctv.loading && !cctv.error && <p className="muted small">현재 영역에 ITS 조회 결과가 없습니다. 국도·고속도로 주변으로 이동하세요.</p>}
          {!layers.cctv && <p className="muted small">CCTV 레이어가 꺼져 있습니다.</p>}
          {layers.cctv && cameras.map(camera => <button type="button"
            className={`list-item ${camera.id === selectedCamera?.id ? 'selected' : ''}`}
            onClick={() => selectCamera(camera)} key={camera.id}>
            <span className="list-camera"><Video size={16} /></span>
            <span><strong>{camera.name}</strong><small>{camera.agency}</small></span>
            <ChevronRight size={15} />
          </button>)}
        </div>}
      </aside>

      <section className="map-stage" ref={mapStage} aria-label="도시 지도" style={{...rotationStyle, '--vehicle-bearing': `${trackingFix?.heading ?? heading}deg`} as CSSProperties}>
        <div className="map-frame" data-expanded={expanded} data-heading={course} onPointerUpCapture={event => {
          const rect = mapStage.current!.getBoundingClientRect();
          lastMapPointer.current = [event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2];
        }}>
          {!mapConfigured ? <Suspense fallback={<div className="map-message">지도 준비 중</div>}>
            <LocalMap {...mapProps} dark={dark} layers={layers}
              features={mapFeatures} labels={geometry.data?.labels} overview={geometry.data?.overview} onFeature={selectBuilding}
              traffic={showFlow ? flow.data : undefined}/>
          </Suspense>
            : <NaverMap separateLabels={useUprightLabels} onRotationReady={setRotationReady}
              dark={dark} traffic={layers.traffic} {...mapProps} selected={selectedCamera?.id} />}
        </div>
        {useUprightLabels && rotationReady && bounds && <RotatingLabels bounds={bounds} view={mapView}
          heading={heading} width={mapWidth} height={mapHeight}/>}
        <MapVideos previewHost={previewHost} previews={previews} onSelect={selectCamera}/>
        {showFlow && <div className="flow-badge">{flowError || (flow.loading ? '교통정보 조회 중' :
          flow.data?.updatedAt ? <span className="flow-key">{['원활','서행','정체'].map((name,i) =>
            <span key={name}><i style={{background:trafficColors[i]}}/>{name}</span>)}</span> : '교통정보 없음')}</div>}
        {liveLocation.following && compass.permissionAction
          ? <div className="geometry-note compass-permission">
              {compass.message && <span role="status">{compass.message}</span>}
              <button className="utility" type="button" onClick={compass.enable}>
                <Compass size={15} aria-hidden="true"/> {compass.permissionAction}
              </button>
            </div>
          : (locationStatus || (localMap && mapNotice)) &&
            <div className="geometry-note" role="status">{locationStatus || mapNotice}</div>}
        <div className="map-controls map-controls-2d">
          <div className="utility control-stack">
            <button onClick={() => command('in')} aria-label="지도 확대" title="확대"><Plus size={20} /></button>
            <button onClick={() => command('out')} aria-label="지도 축소" title="축소"><Minus size={20} /></button>
          </div>
          <button className="utility locate gps" aria-label="내 위치로 이동" aria-pressed={liveLocation.following}
            title={compass.needsPermission ? "내 위치로 이동 및 나침반 권한 요청" : "내 위치로 이동"}
            onClick={() => {
              setAction(undefined);
              liveLocation.start();
              void compass.requestAccess();
            }}>
            <Navigation size={18} fill={liveLocation.following ? 'currentColor' : 'none'}/></button>
          <button className="utility locate gps" aria-label={compassTitle}
            title={compassTitle} aria-pressed={compassOn}
            onClick={() => {
              if (compassOn) compass.disable();
              else {
                if (!liveLocation.following) liveLocation.start();
                void compass.enable();
              }
            }}>
            <Compass size={19}/>
          </button>
          {localMap && config?.overview && <button className="utility locate" aria-label="전국 보기"
            title="전국 보기" onClick={() => {liveLocation.pause(); command('country');}}><Globe2 size={19} /></button>}
        </div>
        <div className="map-bottom-controls">
          <div className="mobile-map-actions">
            <button className="utility map-layer-toggle" onClick={() => setMobilePanel(mobilePanel === 'layers' ? null : 'layers')}><Layers3 size={17} />레이어·CCTV</button>
            {selection && <button className="utility" onClick={() => setMobilePanel(mobilePanel === 'detail' ? null : 'detail')}><PanelsTopLeft size={17} />상세</button>}
          </div>
          <div className="map-scale"><span style={{ width: scale / metersPerPixel(view) }} />{scale >= 1000 ? `${scale/1000} km` : `${scale} m`}</div>
        </div>
      </section>

      <aside className={`sidebar right-panel ${mobilePanel === 'detail' ? 'mobile-open' : ''}`} aria-label="선택한 위치 상세정보">
        <div className="section-heading"><PanelsTopLeft size={18} /><h2>상세 정보</h2>
          {selection && <button className="icon-button" aria-label="상세 닫기" onClick={() => { setSelection(undefined); setMobilePanel(null); }}><X size={17} /></button>}
        </div>
        {!selection && <div className="empty-detail"><MapPin size={27} /><strong>선택한 위치가 없습니다</strong>
          <span>지도에서 위치 또는 CCTV를 선택하세요.</span></div>}
        {selectedCamera && <div className="details">
          <div className="detail-type"><Video size={14} />교통 CCTV{trial && <span>ITS 시험 응답</span>}</div>
          <h1>{selectedCamera.name}</h1>
          <p className="location"><MapPin size={15} />{selectedCamera.location}</p>
          {trial ? <>
            <p className="muted small">ITS 시험 응답의 실제 설치 위치입니다. 실시간 재생에는 발급받은 인증키가 필요합니다.</p>
            <a className="external-button" href={cameraPortal} target="_blank" rel="noreferrer">ITS CCTV 지도 열기</a>
          </> : panelOpen &&
            <Player key={selectedCamera.id+selectedCamera.url} camera={selectedCamera} embed={Boolean(config?.embed)}/>}
          <dl className="metadata">
            <div><dt>제공기관</dt><dd>{selectedCamera.agency}</dd></div>
            <div><dt>영상 시각</dt><dd>{selectedCamera.updatedAt || '미제공'}</dd></div>
            <div><dt>위도 / 경도</dt><dd>{showPosition(selectedCamera.position)}</dd></div>
            {address && <div><dt>주소</dt><dd>{address}</dd></div>}
          </dl>
        </div>}
        {selection && selection.type !== 'camera' && position && <div className="details">
          <div className="detail-type">{selection.type === 'building' ? <Building2 size={14} /> : <MapPin size={14} />}
            {selection.type === 'building' ? '건물' : '지도 위치'}</div>
          <h1>{selection.type === 'building' ? selection.feature.name || '이름 없는 건물' : selection.name || '선택한 위치'}</h1>
          <dl className="metadata">
            <div><dt>위도 / 경도</dt><dd>{showPosition(position)}</dd></div>
            <div><dt>주소</dt><dd>{address || (config?.geocode ? '주소 확인 중' : 'NAVER 주소 변환 키 미설정')}</dd></div>
            {selection.type === 'building' && <>
              <div><dt>건물 높이</dt><dd>{selection.feature.height?.toFixed(1)} m {selection.feature.estimated ? '(추정)' : '(OSM 높이 태그)'}</dd></div>
              <div><dt>출처</dt><dd><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></dd></div>
            </>}
          </dl>
        </div>}
      </aside>
    </main>

    <footer className="status-bar">
      <span className="credits"><Globe2 size={14} />
        {(useUprightLabels || (mapConfigured && layers.cctv && cameras.some(camera=>camera.roadPosition))) && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OSM</a>}
        {localMap ? <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a> :
          <a href="https://map.naver.com/" target="_blank" rel="noreferrer">NAVER 지도</a>}
        <i /> <a href="https://www.data.go.kr/data/15040466/openapi.do" target="_blank" rel="noreferrer">국토교통부 ITS</a>
      </span>
      <span className="footer-center">{showPosition(mapView.center)}</span>
      <span className="connection"><Activity size={14} />{stamp ? `ITS ${stamp} KST` : mapStamp && localMap ? `OSM ${mapStamp} KST` : '갱신 시각 없음'}
        <i /><span className={`status-dot ${connected ? 'green' : ''}`} />{cctvStatus}</span>
    </footer>
  </div>;
}

function showPosition([lng, lat]: Position) {
  return `${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E`;
}

function distance(a: Position, b: Position) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }

function featurePosition(feature: Feature): Position {
  const [west, south, east, north] = feature.bounds;
  return [(west + east) / 2, (south + north) / 2];
}
