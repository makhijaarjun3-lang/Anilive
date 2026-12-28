// Vercel Serverless Proxy for KozyPy/anime-api
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const base = (process.env.KOZYPY_BASE_URL || '').trim().replace(/\/$/, '');
  if (!base) {
    return res.status(503).json({ error: 'KOZYPY_BASE_URL is not configured.', links: [] });
  }

  const { title = '', id = '', season = 1, ep = 1, kind = 'anime' } = req.query || {};
  const headers = { Accept: 'application/json', 'User-Agent': 'AniLive/1.0' };

  try {
    let slug = String(id || '').trim();
    if (!slug && title) {
      const sr = await fetch(`${base}/api/search?s=${encodeURIComponent(title)}&page=1`, { headers });
      const sd = await sr.json().catch(() => ({}));
      const first = Array.isArray(sd?.results) ? sd.results[0] : null;
      slug = first?.anime_id || first?.id || '';
    }
    if (!slug) {
      return res.status(404).json({ error: 'Could not resolve KozyPy anime_id', links: [] });
    }

    const endpoint = kind === 'movie'
      ? `${base}/api/movie?id=${encodeURIComponent(slug)}`
      : `${base}/api/stream?id=${encodeURIComponent(slug)}&season=${encodeURIComponent(Number(season) || 1)}&ep=${encodeURIComponent(Number(ep) || 1)}`;

    const ur = await fetch(endpoint, { headers });
    const raw = await ur.json().catch(() => ({}));

    const pool = [
      ...(Array.isArray(raw?.stream) ? raw.stream : []),
      ...(Array.isArray(raw?.streams) ? raw.streams : []),
      ...(Array.isArray(raw?.sources) ? raw.sources : []),
      ...(Array.isArray(raw?.links) ? raw.links : []),
    ];

    const links = pool
      .map((item, idx) => {
        if (typeof item === 'string') return { url: item, provider: 'kozypy', quality: 'HINDI/MULTI', type: 'stream' };
        const url = item?.url || item?.file || item?.link || item?.src || '';
        if (!url) return null;
        return {
          url,
          provider: item?.server || item?.provider || item?.name || `KozyPy ${idx + 1}`,
          quality: item?.quality || item?.language || 'HINDI/MULTI',
          type: item?.type || 'stream',
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=600');
    return res.status(200).json({ provider: 'kozypy', slug, links, raw });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'KozyPy proxy failed', links: [] });
  }
};
