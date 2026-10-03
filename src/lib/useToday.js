import { useEffect, useState } from 'react';
import { localDate } from './warnings';

// Date reminders only update the local UI. They never request supplier data.
export function useToday() {
  const [today, setToday] = useState(localDate);
  useEffect(() => {
    let timer;
    const update = () => {
      clearTimeout(timer);
      setToday(localDate());
      const next = new Date();
      next.setHours(24, 0, 0, 50);
      timer = setTimeout(update, next.getTime() - Date.now());
    };
    update();
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return today;
}
