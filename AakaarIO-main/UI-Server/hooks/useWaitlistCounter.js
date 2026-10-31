import { useState, useEffect } from 'react';

// Waitlist counter. The endpoint is optional: set NEXT_PUBLIC_WAITLIST_COUNT_URL
// to enable it. When unset the hook stays at 0 and makes no network calls —
// the previous hard-coded ngrok tunnel is dead and was retrying every 15s,
// throwing an unhandled TypeError into the console each time.

const COUNT_URL = process.env.NEXT_PUBLIC_WAITLIST_COUNT_URL || '';
const POLL_INTERVAL_MS = 30_000;

const useWaitlistCounter = () => {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!COUNT_URL) return;   // feature off — no fetch, no console noise

    let isMounted = true;
    let failures = 0;
    let interval;

    const fetchCount = async () => {
      try {
        const response = await fetch(COUNT_URL, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (isMounted && typeof data.count === 'number') {
          setCount(data.count);
          failures = 0;
        }
      } catch {
        // Give up after 3 consecutive failures rather than retrying forever.
        if (++failures >= 3 && interval) clearInterval(interval);
      }
    };

    fetchCount();
    interval = setInterval(fetchCount, POLL_INTERVAL_MS);

    return () => {
      isMounted = false;
      if (interval) clearInterval(interval);
    };
  }, []);

  return count;
};

export { useWaitlistCounter };
