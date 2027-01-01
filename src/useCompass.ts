import {useEffect, useRef, useState} from 'react';

type Orientation = DeviceOrientationEvent & {
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
};
const sensor = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & {
  requestPermission?: (absolute?: boolean) => Promise<PermissionState>;
}) | undefined;

function compassReading(event: Orientation) {
  const ios = event.webkitCompassHeading;
  if (ios != null && Number.isFinite(ios) && ios >= 0 && (event.webkitCompassAccuracy ?? 0) >= 0) {
    return ios;
  }
  if ((event.absolute || event.type === 'deviceorientationabsolute') &&
      event.alpha != null && Number.isFinite(event.alpha)) return 360 - event.alpha;
}

export function useCompass(active: boolean) {
  const [disabled, setDisabled] = useState(false);
  const [heading, setHeading] = useState<number>();
  const [message, setMessage] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [requested, setRequested] = useState(false);
  const pending = useRef(false);

  async function requestAccess() {
    if (disabled) return;
    if (!sensor?.requestPermission || !window.isSecureContext || authorized || pending.current) return;
    pending.current = true;
    try {
      if (await sensor.requestPermission(true) !== 'granted') {
        setMessage('나침반을 사용하려면 동작 및 방향 접근을 허용해 주세요.');
        return;
      }
      setRequested(true);
      setAuthorized(true);
      setMessage('나침반 신호 확인 중');
    } catch {
      setMessage('브라우저의 동작 및 방향 접근 설정을 확인해 주세요.');
    } finally {
      pending.current = false;
    }
  }

  useEffect(() => {
    if (!sensor || !window.isSecureContext || !active || disabled) return;
    let last: number | undefined;
    let raw: number | undefined;
    let stale: number | undefined;
    let timer: number | undefined;
    function publish() {
      clearTimeout(timer);
      timer = undefined;
      if (raw === undefined) return;
      const rotation = screen.orientation?.angle ?? window.orientation ?? 0;
      const next = Math.round(raw + rotation + 360) % 360;
      if (last !== undefined && Math.abs((next - last + 540) % 360 - 180) < 3) return;
      last = next;
      setHeading(next);
      setMessage('');
    }
    function unavailable() {
      raw = last = undefined;
      setHeading(undefined);
      if (requested) setMessage('나침반 신호 없음 · GPS 진행 방향 사용');
    }
    function read(event: Event) {
      const value = compassReading(event as Orientation);
      if (value === undefined) return;
      if (raw === undefined) setAuthorized(true);
      raw = value;
      clearTimeout(stale);
      stale = window.setTimeout(unavailable, 6000);
      // Coalesce fast sensor events, keeping the latest reading for each map update.
      if (timer === undefined) timer = window.setTimeout(publish, 100);
    }
    stale = window.setTimeout(unavailable, 6000);
    window.addEventListener('deviceorientation', read);
    window.addEventListener('deviceorientationabsolute', read);
    screen.orientation?.addEventListener('change', publish);
    window.addEventListener('orientationchange', publish);
    return () => {
      clearTimeout(timer);
      clearTimeout(stale);
      window.removeEventListener('deviceorientation', read);
      window.removeEventListener('deviceorientationabsolute', read);
      screen.orientation?.removeEventListener('change', publish);
      window.removeEventListener('orientationchange', publish);
      setHeading(undefined);
    };
  }, [active, requested, disabled]);

  function disable() {
    setDisabled(true);
    setHeading(undefined);
    setMessage('');
  }

  function enable() {
    setDisabled(false);
    if (!sensor || !window.isSecureContext) {
      setMessage('이 브라우저에서 나침반을 사용할 수 없습니다.');
    } else if (!authorized && sensor.requestPermission) {
      void requestAccess();
    }
  }

  const needsPermission = !!sensor?.requestPermission && !authorized;
  return {
    heading:active && !disabled ? heading : undefined,
    enabled:!!sensor && !disabled && !needsPermission,
    enable, disable, message, needsPermission, requestAccess,
  };
}
