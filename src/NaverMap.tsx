import { positionVideos,watchSectors,type PreviewProps } from './MapVideos';
import { useEffect, useRef, useState } from 'react';
import {type Bounds,type CameraView,type Position } from '../shared/model';
import { clampZoom } from '../shared/geo';
import type { CameraGroup } from './cameras';
import type { MapAction } from '../shared/model';

interface LatLng { lat(): number; lng(): number }
interface Listener { eventName: string }
interface NMap {
  mapTypes: {set(id:string,type:unknown):void};
  setMapTypeId(id:string):void;
  getMapTypeId():string;
  getCenter(): LatLng;
  getZoom(): number;
  getBounds(): { getSW(): LatLng; getNE(): LatLng };
  setCenter(center: LatLng): void;
  setZoom(zoom: number): void;
  setSize(size: unknown): void;
  destroy(): void;
}
interface Marker { setMap(map: NMap | null): void }
interface NaverMaps {
  NaverStyleMapTypeOptions: { getNormalMap(options:{overlayType:string}):unknown };
  TrafficLayer?: new (options: object) => Marker;
  Map: new (el: HTMLElement, options: object) => NMap;
  LatLng: new (lat: number, lng: number) => LatLng;
  Point: new (x: number, y: number) => unknown;
  Size: new (x: number, y: number) => unknown;
  Marker: new (options: object) => Marker;
  Event: { addListener(target: object, event: string, handler: (event: { coord?: LatLng }) => void): Listener;
    removeListener(listener: Listener): void };
}
declare global {
  interface Window {
    naver?: { maps: NaverMaps };
    cityScopeNaverReady?: () => void;
    navermap_authFailure?: () => void;
  }
}

const clientId = import.meta.env.VITE_NAVER_MAP_CLIENT_ID?.trim();
const customStyleId = import.meta.env.VITE_NAVER_MAP_STYLE_ID?.trim();
export const mapConfigured = Boolean(clientId);
const darkStyle = import.meta.env.VITE_NAVER_MAP_DARK_STYLE_ID?.trim();
let loading: Promise<NaverMaps> | undefined;

function loadMap() {
  if (!clientId) return Promise.reject(new Error('NAVER 지도 클라이언트 ID 미설정'));
  if (loading) return loading;
  loading = new Promise<NaverMaps>((resolve, reject) => {
    const script = document.createElement('script');
    const url = new URL('https://oapi.map.naver.com/openapi/v3/maps.js');
    url.search = new URLSearchParams({ ncpKeyId: clientId, callback: 'cityScopeNaverReady' }).toString();
    if (customStyleId || darkStyle) url.searchParams.set('submodules', 'gl');
    const fail = (message: string) => {
      clearTimeout(timer);
      script.remove();
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => fail('NAVER 지도 SDK 응답 시간이 초과되었습니다.'), 12000);
    const resolveIfReady = () => {
      const sdk = window.naver?.maps;
      if (typeof sdk?.Map !== 'function') return;
      clearTimeout(timer);
      resolve(sdk);
    };
    window.cityScopeNaverReady = () => {
      // The SDK can call back before publishing its Map constructor.
      queueMicrotask(resolveIfReady);
    };
    window.navermap_authFailure = () => {
      window.dispatchEvent(new Event('cityscope:naver-auth'));
      fail('NAVER 지도 인증 실패. 클라이언트 ID와 허용 URL을 확인하세요.');
    };
    script.onerror = () => fail('NAVER 지도 SDK에 연결하지 못했습니다.');
    script.async = true;
    script.src = url.toString();
    document.head.append(script);
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

type Props = PreviewProps & {
  dark: boolean; traffic: boolean; separateLabels:boolean;
  onRotationReady(ready:boolean):void;
  view: CameraView; groups: CameraGroup[]; selected?: string; pin?: Position; action?: MapAction;
  currentLocation?: Position;
  onDragStart(): void;
  onView(view: CameraView): void; onBounds(bounds: Bounds): void;
  onCamera(group: CameraGroup): void; onPoint(point: Position): void;
};

// The default map combines traffic and cartography. Keep saturated traffic
// colors, and map neutral backgrounds and labels to a cool night palette.
function NightPalette() {
  return <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
    <defs>
      <filter id="naver-night" colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
        <feColorMatrix type="saturate" values="0" result="gray"/>
        <feBlend in="SourceGraphic" in2="gray" mode="difference"/>
        <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.4 1.4 1.4 0 -.25" result="chroma"/>
        <feComposite in="SourceGraphic" in2="chroma" operator="in" result="vivid"/>
        <feColorMatrix in="SourceGraphic" result="night" values="
          .38 -1.02 -.36 0 1.10
          -.72 .18 -.45 0 1.125
          -.72 -.95 .72 0 1.14
          0 0 0 1 0"/>
        <feBlend in="vivid" in2="night" mode="normal"/>
      </filter>
    </defs>
  </svg>;
}

export default function NaverMap(props: Props) {
  const style = props.separateLabels ? undefined : (props.dark && darkStyle) || customStyleId;
  const useGL = Boolean(style);
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<{ sdk: NaverMaps; map: NMap; apply(view: CameraView): void } | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const { view, groups, selected, action, pin } = props;
  const { separateLabels, onRotationReady } = props;

  useEffect(() => {
    const element = container.current!;
    setReady(false);
    setError('');
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    const auth = () => { setError('NAVER 지도 인증 실패. 클라이언트 ID와 허용 URL을 확인하세요.'); };
    window.addEventListener('cityscope:naver-auth', auth);
    loadMap().then(sdk => {
      if (cancelled) return;
      const initial = latest.current.view;
      const zoomOffset = useGL ? 1 : 0;
      const coord = ([lng, lat]: Position) => new sdk.LatLng(lat, lng);
      const map = new sdk.Map(element, {
        center: coord(initial.center), zoom: useGL ? initial.zoom - zoomOffset : Math.round(initial.zoom - zoomOffset),
        minZoom: useGL ? 5.5 : 6, maxZoom: useGL ? 19 : 20, scaleControl: false,
        ...(useGL ? { gl: true, customStyleId: style } : {}),
      });
      if (!useGL && sdk.NaverStyleMapTypeOptions) {
        map.mapTypes.set('roads',sdk.NaverStyleMapTypeOptions.getNormalMap({overlayType:'bg.ol.ts'}));
      }
      // Switching the base map before the SDK has initialized can leave its
      // original tiles visible and detach the location and traffic overlays.
      const initialized = sdk.Event.addListener(map, 'init', () => {
        if (!cancelled) setReady(true);
      });
      let lastNativeView: CameraView | undefined;
      function apply(next: CameraView) {
        if (lastNativeView === next) return;
        const current = map.getCenter();
        if (Math.abs(current.lat() - next.center[1]) > 1e-7 || Math.abs(current.lng() - next.center[0]) > 1e-7) map.setCenter(coord(next.center));
        const zoom = useGL ? next.zoom - zoomOffset : Math.round(next.zoom - zoomOffset);
        if (Math.abs(map.getZoom() - zoom) > 0.02) map.setZoom(zoom);
      }
      const idle = sdk.Event.addListener(map, 'idle', () => {
        const current = map.getCenter();
        const center: Position = [current.lng(), current.lat()];
        const bounds = map.getBounds();
        if (bounds) {
          const sw = bounds.getSW();
          const ne = bounds.getNE();
          latest.current.onBounds([sw.lng(), sw.lat(), ne.lng(), ne.lat()]);
        }
        const next = { center, zoom: clampZoom(map.getZoom() + zoomOffset) };
        lastNativeView = next;
        latest.current.onView(next);
      });
      const drag = sdk.Event.addListener(map, 'dragstart', () => latest.current.onDragStart());
      const click = sdk.Event.addListener(map, 'click', event => {
        if (event.coord) latest.current.onPoint([event.coord.lng(), event.coord.lat()]);
      });
      const observer = new ResizeObserver(() => {
        const width = element.clientWidth;
        const height = element.clientHeight;
        if (width && height) {
          map.setSize(new sdk.Size(width, height));
          const bounds = map.getBounds();
          if (bounds) latest.current.onBounds([
            bounds.getSW().lng(), bounds.getSW().lat(), bounds.getNE().lng(), bounds.getNE().lat(),
          ]);
        }
      });
      observer.observe(element);
      instance.current = { sdk, map, apply };
      cleanup = () => {
        observer.disconnect();
        sdk.Event.removeListener(initialized);
        sdk.Event.removeListener(idle);
        sdk.Event.removeListener(click);
        sdk.Event.removeListener(drag);
        map.destroy();
        instance.current = null;
      };
    }).catch(reason => { if (!cancelled) setError(reason.message || 'NAVER 지도 초기화 실패'); });
    return () => {
      cancelled = true;
      cleanup?.();
      window.removeEventListener('cityscope:naver-auth', auth);
    };
  }, [style,useGL]);

  useEffect(() => {
    if (!ready || !instance.current || useGL) return;
    const {map,sdk} = instance.current;
    if (!sdk.NaverStyleMapTypeOptions) return;
    if (!separateLabels) {
      map.setMapTypeId('normal');
      return;
    }
    // Wait for the replacement tiles before allowing the map pane to rotate.
    const loaded = sdk.Event.addListener(map, 'tilesloaded', () => {
      if (map.getMapTypeId() === 'roads') onRotationReady(true);
    });
    map.setMapTypeId('roads');
    return () => {
      sdk.Event.removeListener(loaded);
      onRotationReady(false);
    };
  },[ready,separateLabels,useGL,onRotationReady]);
  useEffect(() => {
    if (!ready || !props.traffic || !instance.current) return;
    const {sdk,map} = instance.current;
    if (!sdk.TrafficLayer) return;
    const layer = new sdk.TrafficLayer({ interval: 180000 });
    layer.setMap(map);
    return () => layer.setMap(null);
  },[ready,props.traffic]);
  useEffect(() => { instance.current?.apply(view); }, [view, ready]);
  const scheduleVideos = useRef<() => void>(undefined);
  useEffect(() => { scheduleVideos.current?.(); }, [props.heading]);
  const previewKey = JSON.stringify(props.previews.map(c => [c.id, c.roadPosition ?? c.position, c.url]));
  useEffect(()=>{
    if (!ready || !instance.current || !latest.current.previews.length) return;
    const {sdk,map}=instance.current;
    const host = props.previewHost.current;
    if (!host) return;
    host.dataset.nativePins = 'true';
    const anchors = new Map<string, HTMLElement>();
    const markers = latest.current.previews.map(camera => {
      const [lng,lat] = camera.roadPosition ?? camera.position;
      const dot = document.createElement('span');
      dot.className = 'cctv-road-dot';
      dot.setAttribute('aria-hidden','true');
      anchors.set([lng,lat].join(','), dot);
      return new sdk.Marker({map, position:new sdk.LatLng(lat,lng), clickable:false, zIndex:9,
        icon:{content:dot, size:new sdk.Size(12,12), anchor:new sdk.Point(6,6)}});
    });
    let frame = 0;
    function schedule() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        // Native markers move with the SDK's map pane. Read their viewport
        // coordinates before placing our sibling video overlay.
        const origin = host!.getBoundingClientRect();
        positionVideos(host, point => {
          const dot = anchors.get(point.join(','));
          const box = dot?.getBoundingClientRect();
          if (!box?.width) return [NaN,NaN];
          return [box.left+box.width/2-origin.left, box.top+box.height/2-origin.top];
        },latest.current.heading);
      });
    }
    scheduleVideos.current = schedule;
    const events = ['center_changed','bounds_changed','zoom_changed','drag','dragend','idle'];
    const listeners = events.map(event => sdk.Event.addListener(map,event,schedule));
    const observer = new ResizeObserver(schedule);
    const unwatch=watchSectors(host,schedule);
    observer.observe(host);
    schedule();
    return () => {
      scheduleVideos.current = undefined;
      cancelAnimationFrame(frame);
      unwatch();
      observer.disconnect();
      listeners.forEach(listener=>sdk.Event.removeListener(listener));
      markers.forEach(marker=>marker.setMap(null));
      delete host.dataset.nativePins;
    };
  },[ready,previewKey,props.previewHost]);
  useEffect(() => {
    if (!instance.current || !action || (action.type !== 'in' && action.type !== 'out')) return;
    const { map } = instance.current;
    map.setZoom(map.getZoom() + (action.type === 'in' ? 1 : -1));
  }, [action]);
  const markerKey = JSON.stringify(groups.map(group => [
    group.id, group.position, group.cameras.map(camera => camera.id),
  ]));
  useEffect(() => {
    if (!instance.current) return;
    const { sdk, map } = instance.current;
    const overlays = latest.current.groups.map(group => {
      const count = group.cameras.length;
      const active = group.cameras.some(camera => camera.id === selected);
      const content = count > 1 ? String(count) : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="14" height="12" rx="2"/><path d="m17 10 5-3v10l-5-3"/></svg>';
      const marker = new sdk.Marker({
        map, position: new sdk.LatLng(group.position[1], group.position[0]),
        title: count > 1 ? `CCTV ${count}대` : group.cameras[0].name,
        icon: { content: `<span class="camera-marker naver-marker${active ? ' is-active' : ''}">${content}<span class="marker-direction">방향 미확인</span></span>`, anchor: new sdk.Point(17, 34) },
      });
      const listener = sdk.Event.addListener(marker, 'click', () => latest.current.onCamera(latest.current.groups.find(item => item.id === group.id) ?? group));
      return { marker, listener };
    });
    const point = pin ? new sdk.Marker({ map, position: new sdk.LatLng(pin[1], pin[0]) }) : null;
    return () => {
      for (const { marker, listener } of overlays) {
        sdk.Event.removeListener(listener);
        marker.setMap(null);
      }
      point?.setMap(null);
    };
  }, [markerKey, selected, pin, ready]);
  useEffect(()=>{
    if (!ready || !instance.current || !props.currentLocation) return;
    const {sdk,map} = instance.current;
    const [lng,lat] = props.currentLocation;
    const marker = new sdk.Marker({map, position:new sdk.LatLng(lat,lng), title:'내 현재 위치',
      clickable:false, zIndex:10, icon:{content:'<span class="current-location"></span>',size:new sdk.Size(28,42),anchor:new sdk.Point(14,21)},
    });
    return ()=>marker.setMap(null);
  },[props.currentLocation,ready]);
  return <>
    {(!darkStyle || props.separateLabels) && <NightPalette/>}
    <div className="map-canvas naver-map" data-dim={props.dark && (!darkStyle || props.separateLabels)} ref={container} data-ready={ready} />
    {ready && props.traffic && !instance.current?.sdk.TrafficLayer && <div className="geometry-note">NAVER 교통 레이어 미지원</div>}
    {!ready && !error && <div className="map-message">NAVER 지도 연결 중</div>}
    {error && <div className="map-message" role="alert">{error}</div>}
  </>;
}
