import {useEffect, useRef, useState} from 'react';

// Take the short arc across north. Keep the last rendered angle when a new
// sensor sample arrives mid-turn, so the next frame continues from there.
export function useSmoothHeading(target: number | undefined) {
  const current = useRef(target);
  const [angle, setAngle] = useState(target);
  useEffect(() => {
    if (target === undefined || current.current === undefined ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = target;
      setAngle(target);
      return;
    }
    const goal = target;
    let previous = performance.now();
    let frame: number;
    function step(now: number) {
      const from = current.current ?? goal;
      const delta = (goal - from + 540) % 360 - 180;
      const weight = 1 - Math.exp(-Math.max(0, now - previous) / 85);
      previous = now;
      const next = Math.abs(delta) < .35 ? goal : (from + delta * weight + 360) % 360;
      current.current = next;
      setAngle(next);
      if (next !== goal) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return target === undefined ? undefined : angle ?? target;
}
