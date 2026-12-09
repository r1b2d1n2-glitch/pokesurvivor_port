(() => {
  const api = 'https://api.github.com/repos/r1b2d1n2-glitch/pokesurvivor_port/releases/tags/';
  const releases = new Map();
  const format = new Intl.NumberFormat('es');
  const interval = 3 * 60 * 1000;
  let lastRefresh = 0;

  for (const badge of document.querySelectorAll('[data-download-counter]')) {
    const [, tag, filename] = new URL(badge.closest('a').href).pathname.match(/\/releases\/download\/([^/]+)\/([^/]+)$/) || [];
    if (!tag) continue;
    if (!releases.has(tag)) releases.set(tag, new Map());
    releases.get(tag).set(filename, {
      badge,
      initial: Number(badge.dataset.downloadCounter),
      baseline: Number(badge.dataset.githubBaseline)
    });
  }

  async function updateRelease(tag, counters) {
    try {
      const response = await fetch(api + encodeURIComponent(tag));
      if (!response.ok) return;
      const release = await response.json();
      for (const asset of release.assets || []) {
        const counter = counters.get(asset.name);
        if (!counter || !Number.isSafeInteger(asset.download_count)) continue;
        const total = format.format(counter.initial + Math.max(0, asset.download_count - counter.baseline));
        counter.badge.textContent = total;
        counter.badge.setAttribute('aria-label', total + ' en el contador');
      }
    } catch {
      // Una consulta fallida conserva la última cifra visible.
    }
  }

  function refresh() {
    const now = Date.now();
    if (document.hidden || now - lastRefresh < interval) return;
    lastRefresh = now;
    for (const [tag, counters] of releases) updateRelease(tag, counters);
  }

  refresh();
  setInterval(refresh, interval);
  document.addEventListener('visibilitychange', refresh);
})();
