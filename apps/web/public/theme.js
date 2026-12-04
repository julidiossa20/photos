(() => {
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  function apply() {
    let choice;
    try {
      choice = localStorage.getItem('photos-theme');
    } catch {}
    document.documentElement.dataset.theme =
      choice === 'light' || choice === 'dark'
        ? choice
        : scheme.matches
          ? 'dark'
          : 'light';
  }
  apply();
  scheme.addEventListener('change', apply);
  window.addEventListener('storage', apply);
  window.addEventListener('photos-theme-change', apply);
})();
