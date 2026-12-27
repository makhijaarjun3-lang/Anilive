// Vercel Serverless Proxy for SH0MIK/Anivault-API
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const base = (process.env.ANIVAULT_BASE_URL || '').trim().replace(/\/$/, '');

  if (!base) {
    return res.status(503).json({ error: 'ANIVAULT_BASE_URL is not configured.', links: [] });
  }

  const { anilistId, malId, ep = 1, lang = 'sub', source = 'anikoto' } = req.query || {};
  if (!anilistId && !malId) {
    return res.status(400).json({ error: 'Missing anilistId or malId parameter', links: [] });
  }

  const mode = String(lang).toLowerCase() === 'dub' ? 'dub' : 'sub';
  const params = new URLSearchParams({
    source: String(source),
    ep: String(Number(ep) || 1),
    type: mode,
  });
  if (anilistId) params.set('anilistId', String(anilistId));
  if (malId) params.set('malId', String(malId));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const upstream = await fetch(`${base}/api/watch?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'AniLive/1.0' },
    });
    const raw = await upstream.json().catch(() => ({}));

    const list = Array.isArray(raw?.sources)
      ? raw.sources
      : Array.isArray(raw?.links)
        ? raw.links
        : Array.isArray(raw?.data?.sources)
          ? raw.data.sources
          : [];

    const links = list
      .map((item, idx) => {
        if (typeof item === 'string') {
          return { url: item, provider: raw?.source || 'anivault', quality: mode.toUpperCase(), type: 'stream' };
        }
        const url = item?.url || item?.file || item?.link || item?.src || '';
        if (!url) return null;
        return {
          url,
          provider: item?.provider || item?.server || item?.name || raw?.source || `Stream ${idx + 1}`,
          quality: item?.quality || item?.resolution || item?.label || mode.toUpperCase(),
          type: item?.type || 'stream',
        };
      })
      .filter(Boolean);

    res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=600');
    return res.status(upstream.status).json({
      provider: raw?.source || 'anivault',
      links,
      servers: Array.isArray(raw?.servers) ? raw.servers : [],
      embedUrl: raw?.embedUrl || raw?.iframe || null,
    });
  } catch (err) {
    return res.status(502).json({ error: 'Anivault upstream failed', detail: err.message, links: [] });
  } finally {
    clearTimeout(timer);
  }
};
