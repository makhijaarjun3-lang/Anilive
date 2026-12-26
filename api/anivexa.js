// Vercel Serverless Proxy for Anivexa-API (Fixed for epData[provider].episodes[mode])
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const { anilistId, ep = 1, lang = 'sub', provider } = req.query || {};

  if (!anilistId) {
    return res.status(400).json({ error: 'Missing anilistId parameter', links: [] });
  }

  const base = (process.env.ANIVEXA_BASE_URL || '').trim().replace(/\/$/, '');
  if (!base) {
    return res.status(503).json({ error: 'ANIVEXA_BASE_URL is not configured.', links: [] });
  }

  const mode = String(lang).toLowerCase() === 'dub' ? 'dub' : 'sub';
  const epNum = Number(ep) || 1;
  const headers = { 'User-Agent': 'AniLive/1.0' };

  try {
    const epRes = await fetch(`${base}/episodes/${encodeURIComponent(anilistId)}`, { headers });
    if (!epRes.ok) {
      return res.status(200).json({ error: `Episodes fetch failed (${epRes.status})`, links: [] });
    }
    const epData = await epRes.json();

    const preferred = ['pahenime', 'animesalt', 'anihq', 'anikoto', 'anizone', 'animegg', 'reanime'];
    const skipKeys = new Set(['page', 'type', 'mappings', 'meta', 'cache', 'routes']);

    const providerKeys = Object.keys(epData || {})
      .filter((k) => !skipKeys.has(k) && epData[k] && typeof epData[k] === 'object' && epData[k].episodes)
      .filter((k) => !provider || k.toLowerCase() === String(provider).toLowerCase())
      .sort((a, b) => {
        const ia = preferred.indexOf(a.toLowerCase());
        const ib = preferred.indexOf(b.toLowerCase());
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

    const candidates = [];
    for (const prov of providerKeys) {
      const epContainer = epData[prov].episodes;
      const list = Array.isArray(epContainer)
        ? epContainer
        : (epContainer?.[mode] || epContainer?.sub || epContainer?.dub || []);

      if (!Array.isArray(list) || !list.length) continue;
      const match =
        list.find((x) => Number(x.number ?? x.ep ?? x.episode) === epNum) ||
        list[epNum - 1] ||
        list[0];

      if (match?.id) {
        candidates.push({ provider: prov, id: String(match.id).replace(/^\/+/, '') });
      }
    }

    const links = [];
    const tried = [];

    const pushList = (arr, fallbackProvider, fallbackType) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (!item) continue;
        if (typeof item === 'string') {
          links.push({ url: item, provider: fallbackProvider, quality: mode.toUpperCase(), type: fallbackType });
        } else {
          const url = item.url || item.file || item.link || item.download || item.src || '';
          if (!url) continue;
          links.push({
            url,
            provider: item.provider || item.server || item.name || fallbackProvider,
            quality: item.quality || item.resolution || item.label || mode.toUpperCase(),
            type: item.type || fallbackType
          });
        }
      }
    };

    for (const c of candidates.slice(0, 3)) {
      const watchUrl = c.id.startsWith('watch/') || c.id.startsWith('stream/')
        ? `${base}/${c.id}`
        : `${base}/watch/${encodeURIComponent(c.provider)}/${encodeURIComponent(c.id)}/${mode}/${encodeURIComponent(epNum)}`;

      try {
        const wr = await fetch(watchUrl, { headers });
        tried.push({ url: watchUrl, status: wr.status });
        if (!wr.ok) continue;
        const wd = await wr.json();
        pushList(wd?.sources || wd?.streams || wd?.links || wd?.data?.sources || wd?.data?.streams, c.provider, 'stream');
        pushList(wd?.downloads || wd?.data?.downloads, c.provider, 'download');
        if (links.length) break;
      } catch (e) {
        tried.push({ url: watchUrl, error: e.message });
      }
    }

    return res.status(200).json({
      provider: candidates[0]?.provider || null,
      watchPath: candidates[0]?.id || null,
      links,
      debug: { providerKeys, candidatesFound: candidates.length, tried }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to fetch from Anivexa', links: [] });
  }
};
