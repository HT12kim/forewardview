import {useCallback, useEffect, useRef, useState} from 'react';
import type {Position} from '../shared/model';
import {gpsCourse} from '../shared/geo';

type Fix = {point: Position; heading?: number};

export function useLiveLocation(visible: boolean, centerMap: (fix: Fix, initial: boolean) => void) {
  const available = Boolean(navigator.geolocation);
  const [enabled, setEnabled] = useState(available);
  const [following, setFollowing] = useState(available);
  const [position, setPosition] = useState<Position>();
  const [message, setMessage] = useState('');
  const follow = useRef(available);
  const requestedManually = useRef(false);
  const center = useRef(centerMap);
  const lastFix = useRef<Fix | undefined>(undefined);
  const courseOrigin = useRef<{point: Position; accuracy: number; time: number} | undefined>(undefined);
  center.current = centerMap;

  const pause = useCallback(() => {
    follow.current = false;
    setFollowing(false);
  }, []);

  function start() {
    requestedManually.current = true;
    if (!navigator.geolocation) {
      setMessage('이 환경에서는 위치를 사용할 수 없습니다.');
      return;
    }
    follow.current = true;
    setFollowing(true);
    setEnabled(true);
    if (lastFix.current) center.current(lastFix.current, false);
  }

  function stop() {
    pause();
    setEnabled(false);
    lastFix.current = undefined;
    courseOrigin.current = undefined;
    requestedManually.current = false;
    setPosition(undefined);
    setMessage('');
  }

  useEffect(() => {
    if (!enabled || !visible) return;
    let disposed = false;
    let first = !lastFix.current;
    let lastCenter = -Infinity;
    let pendingCenter: number | undefined;
    let staleTimer: number | undefined;
    setMessage('현재 위치 확인 중');

    function updateCenter() {
      pendingCenter = undefined;
      if (!follow.current || !lastFix.current) return;
      const initial = first;
      first = false;
      lastCenter = performance.now();
      center.current(lastFix.current, initial);
    }

    const watch = navigator.geolocation.watchPosition(({coords,timestamp}) => {
      if (disposed) return;
      const point: Position = [coords.longitude, coords.latitude];
      if (!point.every(Number.isFinite) || Math.abs(point[1]) > 85.05 || Math.abs(point[0]) > 180) return;
      let heading = lastFix.current?.heading;
      const origin = courseOrigin.current;
      const native = coords.heading;
      let next: number | undefined;
      if (native != null && Number.isFinite(native) && (coords.speed == null || coords.speed >= 1)) {
        next = (native % 360 + 360) % 360;
      } else if (origin && timestamp - origin.time <= 30000 && coords.accuracy <= 45 && origin.accuracy <= 45
        && (coords.speed == null || coords.speed >= 1)) {
        next = gpsCourse(origin.point, point, Math.max(10, coords.accuracy + origin.accuracy));
      }
      if (!origin || next !== undefined || timestamp - origin.time > 30000 || coords.accuracy < origin.accuracy / 2) {
        courseOrigin.current = {point, accuracy:coords.accuracy, time:timestamp};
      }
      if (next !== undefined && (heading === undefined || Math.abs((next - heading + 540) % 360 - 180) >= 5)) {
        heading = next;
      }
      lastFix.current = {point,heading};
      setPosition(point);
      setMessage('');
      clearTimeout(staleTimer);
      staleTimer = window.setTimeout(() => setMessage('위치 신호 대기 중 · 마지막 위치 표시'), 15000);
      if (!follow.current || pendingCenter !== undefined) return;
      const wait = 1000 - (performance.now() - lastCenter);
      if (wait <= 0) updateCenter();
      else pendingCenter = window.setTimeout(updateCenter, wait);
    }, error => {
      if (disposed) return;
      if (error.code === 1) {
        pause();
        setEnabled(false);
        lastFix.current = undefined;
        courseOrigin.current = undefined;
        setPosition(undefined);
        setMessage(requestedManually.current ? '브라우저에서 위치 권한을 허용해 주세요.' : '');
      } else {
        setMessage(lastFix.current ? '위치 신호 대기 중 · 마지막 위치 표시' : '위치 신호 대기 중');
      }
    }, {enableHighAccuracy:true, maximumAge:0, timeout:10000});

    return () => {
      disposed = true;
      navigator.geolocation.clearWatch(watch);
      clearTimeout(pendingCenter);
      clearTimeout(staleTimer);
    };
  }, [enabled, visible, pause]);

  return {enabled, following, position, message, start, pause, stop};
}
