import { useEffect, useEffectEvent, useRef } from 'react';

// A submission object for forms, or a key of committed inputs for live results.
// Keep the key across loading states so pagination and sorting cannot re-fire it.
export function useResultTracking(key, ready, send, delay = 0) {
  const last = useRef(null);
  const onResult = useEffectEvent(send);
  useEffect(() => {
    if (key == null) last.current = null;
    if (!ready || last.current === key) return;
    const run = () => {
      last.current = key;
      onResult();
    };
    if (!delay) return run();
    const timer = setTimeout(run, delay);
    return () => clearTimeout(timer);
  }, [key, ready, delay]);
}
