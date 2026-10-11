// Apply the device preference before CSS and React paint the first screen.
(() => {
  let theme = 'light';
  try {
    if (localStorage.getItem('icit2-theme') === 'dark') theme = 'dark';
  } catch {
    // The toggle still works for this session when storage is unavailable.
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#111916' : '#f4f6f3');
})();
