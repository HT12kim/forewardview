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
  const requested = useRef(false);
  const [permissionPrompt, setPermissionPrompt] = useState(false);
  const [signalLost, setSignalLost] = useState(false);
  const pending = useRef(false);
  const watchForSignal = useRef<() => void>(undefined);

  async function requestAccess() {
    if (!sensor?.requestPermission || !window.isSecureContext || (authorized && !signalLost) || pending.current) return;
    pending.current = true;
    try {
      if (await sensor.requestPermission(true) !== 'granted') {
        setAuthorized(false);
        setPermissionPrompt(true);
        setMessage('브라우저에서 동작 및 방향 접근을 허용해 주세요.');
        return;
      }
      requested.current = true;
      setAuthorized(true);
      setSignalLost(false);
      setMessage('나침반 신호 확인 중');
      watchForSignal.current?.();
    } catch {
      setPermissionPrompt(true);
      setMessage('브라우저의 동작 및 방향 접근 설정을 확인해 주세요.');
    } finally {
      pending.current = false;
    }
  }

  useEffect(() => {
    const orientation = sensor;
    if (!active || disabled || authorized || !window.isSecureContext || !orientation?.requestPermission) return;
    const checkPermission = orientation.requestPermission.bind(orientation);
    let cancelled = false;
    // A previously granted permission can be reused on browsers that allow
    // checking it without a gesture. The sensor listener also accepts readings
    // on browsers that require a gesture even for this check.
    async function restoreAccess() {
      try {
        const permission = await checkPermission(true);
        if (cancelled || pending.current) return;
        if (permission === 'granted') {
          setAuthorized(true);
          requested.current = true;
        } else {
          setPermissionPrompt(true);
        }
      } catch {
        if (!cancelled && !pending.current) setPermissionPrompt(true);
      }
    }
    void restoreAccess();
    return () => { cancelled = true; };
  }, [active, authorized, disabled]);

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
      if (last !== undefined && Math.abs((next - last + 540) % 360 - 180) < 2) return;
      last = next;
      setHeading(next);
      setMessage('');
    }
    function unavailable() {
      raw = last = undefined;
      setHeading(undefined);
      if (requested.current) {
        setSignalLost(true);
        setMessage('나침반 신호 없음 · GPS 진행 방향 사용');
      }
    }
    function armTimeout() {
      clearTimeout(stale);
      stale = window.setTimeout(unavailable, 6000);
    }
    function read(event: Event) {
      const value = compassReading(event as Orientation);
      if (value === undefined) return;
      if (raw === undefined) {
        requested.current = true;
        setAuthorized(true);
        setSignalLost(false);
      }
      raw = value;
      armTimeout();
      // Coalesce fast sensor events, keeping the latest reading for each map update.
      if (timer === undefined) timer = window.setTimeout(publish, 32);
    }
    watchForSignal.current = armTimeout;
    armTimeout();
    window.addEventListener('deviceorientation', read);
    window.addEventListener('deviceorientationabsolute', read);
    screen.orientation?.addEventListener('change', publish);
    window.addEventListener('orientationchange', publish);
    return () => {
      watchForSignal.current = undefined;
      clearTimeout(timer);
      clearTimeout(stale);
      window.removeEventListener('deviceorientation', read);
      window.removeEventListener('deviceorientationabsolute', read);
      screen.orientation?.removeEventListener('change', publish);
      window.removeEventListener('orientationchange', publish);
      setHeading(undefined);
    };
  }, [active, disabled]);

  function disable() {
    setDisabled(true);
    setHeading(undefined);
    setSignalLost(false);
    setMessage('');
  }

  function enable() {
    setDisabled(false);
    if (!sensor || !window.isSecureContext) {
      setMessage('이 브라우저에서 나침반을 사용할 수 없습니다.');
    } else if ((!authorized || signalLost) && sensor.requestPermission) {
      void requestAccess();
    }
  }

  const canRequest = !!sensor?.requestPermission && window.isSecureContext && !disabled;
  const needsPermission = canRequest && (!authorized || signalLost);
  return {
    heading:active && !disabled ? heading : undefined,
    enabled:!!sensor && window.isSecureContext && !disabled && !needsPermission,
    enable, disable, message, needsPermission,
    permissionAction: needsPermission && (permissionPrompt || signalLost)
      ? (authorized ? '나침반 다시 연결' : '나침반 사용 허용')
      : undefined,
    requestAccess: () => disabled ? undefined : requestAccess(),
  };
}
