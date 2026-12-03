import { useEffect, useState } from 'react';

export function useShiftClock(enabled = true) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!enabled) return;
        const interval = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, [enabled]);
    return now;
}
