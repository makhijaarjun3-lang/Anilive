// Vercel Serverless Proxy for KozyPy/anime-api (Node.js Hindi Anime API)
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const base = (process.env.KOZYPY_BASE_URL || '').trim().replace(/\/$/, '');
  if (!base) {
    return res.status(503).json({
      error: 'KOZYPY_BASE_URL is not configured in Vercel Environment Variables.',
      links: [],
    });
  }

  const { title = '', id = '', season = 1, ep = 1, kind = 'anime', mode = 'stream' } = req.query || {};
  const headers = { Accept: 'application/json', 'User-Agent': 'AniLive/1.0' };

  const fetchJson = async (url) => {
    const r = await fetch(url, { headers });
    const text = await r.text();
    try {
      return { ok: r.ok, status: r.status, data: JSON.parse(text) };
    } catch {
      return { ok: false, status: r.status, data: null };
    }
  };

  try {
    let slug = String(id || '').trim();
    let searchItems = [];

    if (!slug && title) {
      const queries = [title];
      const cleaned = String(title).replace(/[:\-–—].*$/, '').trim();
      if (cleaned && cleaned !== title) queries.push(cleaned);

      for (const q of queries) {
        const sr = await fetchJson(`${base}/api/search?s=${encodeURIComponent(q)}&page=1`);
        const sd = sr.data || {};
        const list = Array.isArray(sd?.results)
          ? sd.results
          : Array.isArray(sd?.results?.results)
            ? sd.results.results
            : [];
        if (list.length) {
          searchItems = list;
          slug = list[0]?.anime_id || list[0]?.id || list[0]?.slug || '';
          if (slug) break;
        }
      }
    }

    if (!slug) {
      return res.status(404).json({
        error: 'Could not resolve KozyPy anime_id for this title.',
        links: [],
      });
    }

    const sNum = Math.max(1, Number(season) || 1);
    const eNum = Math.max(1, Number(ep) || 1);

    if (mode === 'info') {
      const infoRes = await fetchJson(`${base}/api/info?id=${encodeURIComponent(slug)}`);
      return res.status(200).json({ provider: 'kozypy', slug, info: infoRes.data || {} });
    }

    if (mode === 'episodes') {
      const epRes = await fetchJson(`${base}/api/episodes?id=${encodeURIComponent(slug)}&season=${sNum}`);
      return res.status(200).json({ provider: 'kozypy', slug, season: sNum, episodes: epRes.data || {} });
    }

    const endpoint = kind === 'movie'
      ? `${base}/api/movie?id=${encodeURIComponent(slug)}`
      : `${base}/api/stream?id=${encodeURIComponent(slug)}&season=${sNum}&ep=${eNum}`;

    const ur = await fetchJson(endpoint);
    const raw = ur.data || {};

    const candidates = [
      ...(Array.isArray(raw?.results) ? raw.results : []),
      ...(Array.isArray(raw?.results?.stream) ? raw.results.stream : []),
      ...(Array.isArray(raw?.stream) ? raw.stream : []),
      ...(Array.isArray(raw?.streams) ? raw.streams : []),
      ...(Array.isArray(raw?.sources) ? raw.sources : []),
      ...(Array.isArray(raw?.links) ? raw.links : []),
    ];

    const seen = new Set();
    const links = [];

    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i];
      if (!item) continue;

      if (typeof item === 'string') {
        if (!seen.has(item)) {
          seen.add(item);
          links.push({ url: item, provider: `KozyPy ${i + 1}`, quality: 'HINDI/MULTI', type: 'embed' });
        }
        continue;
      }

      const url = item?.embed || item?.url || item?.file || item?.link || item?.src || '';
      if (!url || seen.has(url)) continue;
      seen.add(url);

      const serverName = item?.server || item?.provider || item?.name || `KozyPy ${i + 1}`;
      const lang = Array.isArray(item?.languages) ? item.languages.join('/') : (item?.language || item?.quality || 'HINDI/MULTI');

      links.push({
        url,
        provider: String(serverName),
        quality: String(lang),
        type: /\.m3u8|\.mp4/i.test(url) ? 'stream' : 'embed',
      });
    }

    res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=600');
    return res.status(200).json({
      provider: 'kozypy',
      slug,
      links,
      searchMatches: searchItems.slice(0, 5),
    });
  } catch (err) {
    return res.status(502).json({
      error: err?.message || 'KozyPy proxy failed',
      links: [],
    });
  }
};
