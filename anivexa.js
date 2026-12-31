// Vercel Serverless Proxy for walterwhite-69/Anivexa-API
// Routes supported by Anivexa-API:
//   GET /map/:anilistId
//   GET /episodes/:anilistId  |  GET /episodes/:provider/:anilistId
//   GET /watch/:provider/:anilistId/sub|dub/:provider-:ep

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const { anilistId, ep = 1, lang = 'sub', audio, provider, includeMap } = req.query || {};

  if (!anilistId) {
    return res.status(400).json({ error: 'Missing anilistId parameter', links: [] });
  }

  const base = (process.env.ANIVEXA_BASE_URL || '').trim().replace(/\/$/, '');
  if (!base) {
    return res.status(503).json({ error: 'ANIVEXA_BASE_URL is not configured.', links: [] });
  }

  const rawMode = String(lang || audio || 'sub').toLowerCase();
  const mode = rawMode === 'dub' || rawMode === 'english' ? 'dub' : 'sub';
  const epNum = Math.max(1, Number(ep) || 1);
  const headers = { 'User-Agent': 'AniLive/1.0', Accept: 'application/json' };

  const preferred = [
    'anikoto', 'anihq', 'anizone', 'pahenime', 'animesalt',
    'animegg', 'reanime', 'miruro', 'hianime', 'aniwatch'
  ];
  const skipKeys = new Set(['page', 'type', 'mappings', 'meta', 'cache', 'routes', 'anilistId']);

  try {
    let mappings = null;
    if (String(includeMap) === '1' || String(includeMap).toLowerCase() === 'true') {
      try {
        const mapRes = await fetch(`${base}/map/${encodeURIComponent(anilistId)}`, { headers });
        if (mapRes.ok) mappings = await mapRes.json();
      } catch { /* optional */ }
    }

    const epUrl = provider
      ? `${base}/episodes/${encodeURIComponent(String(provider).toLowerCase())}/${encodeURIComponent(anilistId)}`
      : `${base}/episodes/${encodeURIComponent(anilistId)}`;

    const epRes = await fetch(epUrl, { headers });
    if (!epRes.ok) {
      return res.status(200).json({ error: `Episodes fetch failed (${epRes.status})`, links: [], mappings });
    }
    const epData = await epRes.json();
    if (!mappings && epData && epData.mappings) mappings = epData.mappings;

    const providerKeys = Object.keys(epData || {})
      .filter((k) => !skipKeys.has(k) && epData[k] && typeof epData[k] === 'object')
      .filter((k) => !provider || k.toLowerCase() === String(provider).toLowerCase())
      .sort((a, b) => {
        const ia = preferred.indexOf(a.toLowerCase());
        const ib = preferred.indexOf(b.toLowerCase());
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });

    const candidates = [];
    for (const prov of providerKeys) {
      const entry = epData[prov];
      const epContainer = entry && entry.episodes;
      const list = Array.isArray(epContainer)
        ? epContainer
        : (epContainer?.[mode] || epContainer?.sub || epContainer?.dub || []);

      const match = Array.isArray(list) && list.length
        ? (list.find((x) => Number(x.number ?? x.ep ?? x.episode) === epNum) || list[epNum - 1] || list[0])
        : null;

      candidates.push({
        provider: prov,
        id: match?.id ? String(match.id).replace(/^\/+/, '') : `${prov}-${epNum}`,
      });
    }

    if (!candidates.length && provider) {
      const prov = String(provider).toLowerCase();
      candidates.push({ provider: prov, id: `${prov}-${epNum}` });
    }

    const links = [];
    const subtitles = [];
    const tried = [];
    let activeProvider = null;
    let activeWatchPath = null;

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
            type: item.type || (item.isM3U8 ? 'hls' : fallbackType),
            headers: item.headers || null,
          });
        }
      }
    };

    for (const c of candidates.slice(0, 4)) {
      const primaryWatchUrl = `${base}/watch/${encodeURIComponent(c.provider)}/${encodeURIComponent(anilistId)}/${mode}/${encodeURIComponent(`${c.provider}-${epNum}`)}`;
      const fallbackWatchUrl = c.id.startsWith('watch/') || c.id.startsWith('stream/')
        ? `${base}/${c.id}`
        : `${base}/watch/${encodeURIComponent(c.provider)}/${encodeURIComponent(c.id)}/${mode}/${encodeURIComponent(epNum)}`;

      const urlsToTry = primaryWatchUrl === fallbackWatchUrl ? [primaryWatchUrl] : [primaryWatchUrl, fallbackWatchUrl];

      for (const watchUrl of urlsToTry) {
        try {
          const wr = await fetch(watchUrl, { headers });
          tried.push({ url: watchUrl, status: wr.status });
          if (!wr.ok) continue;
          const wd = await wr.json();
          pushList(
            wd?.streams || wd?.sources || wd?.links || wd?.data?.streams || wd?.data?.sources,
            c.provider,
            'stream'
          );
          pushList(wd?.downloads || wd?.data?.downloads, c.provider, 'download');
          if (Array.isArray(wd?.subtitles)) {
            for (const sub of wd.subtitles) {
              if (sub && (sub.url || sub.file)) {
                subtitles.push({ lang: sub.lang || sub.label || 'Sub', url: sub.url || sub.file });
              }
            }
          }
          if (links.length) {
            activeProvider = c.provider;
            activeWatchPath = watchUrl.replace(base, '');
            break;
          }
        } catch (e) {
          tried.push({ url: watchUrl, error: e.message });
        }
      }
      if (links.length) break;
    }

    return res.status(200).json({
      anilistId: Number(anilistId) || anilistId,
      episode: epNum,
      audio: mode,
      provider: activeProvider || candidates[0]?.provider || null,
      watchPath: activeWatchPath || candidates[0]?.id || null,
      mappings,
      subtitles,
      links,
      debug: { epUrl, providerKeys, candidatesFound: candidates.length, tried }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to fetch from Anivexa', links: [] });
  }
};
