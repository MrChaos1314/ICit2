import { useEffect, useLayoutEffect, useState } from 'react';

export function useTheme() {
  const [theme, setTheme] = useState(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#111916' : '#f4f6f3');
    window.dispatchEvent(new Event('icit2-theme-change'));
  }, [theme]);
  useEffect(() => {
    const sync = (e) => {
      if (e.key === 'icit2-theme' || e.key === null)
        setTheme(e.newValue === 'dark' ? 'dark' : 'light');
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('icit2-theme', next);
    } catch {
      /* Keep the selected theme in memory for this session. */
    }
  };
  return { theme, toggleTheme };
}
