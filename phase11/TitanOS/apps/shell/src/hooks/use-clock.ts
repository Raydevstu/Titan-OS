import { useEffect, useState } from 'react';

/** Ticking clock for the status bar (refresh 1s, 008 section 22). */
export function useClock(): { time: Date; label: string } {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1_000);
    return () => clearInterval(timer);
  }, []);

  return {
    time: now,
    label: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}
