import { useState, useEffect } from 'react';

const useWaitlistCounter = () => {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let isMounted = true;

    const fetchCount = async () => {
      try {
        const response = await fetch('https://quiet-pup-summary.ngrok-free.app/api/count');
        if (response.ok) {
          const data = await response.json();
          if (isMounted && data.count !== undefined) {
            setCount(data.count);
          }
        }
      } catch (error) {
        console.error('Failed to fetch waitlist count:', error);
      }
    };

    fetchCount();
    const interval = setInterval(fetchCount, 15000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  return count;
};

export { useWaitlistCounter };